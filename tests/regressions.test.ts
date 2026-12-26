import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { createApiApp } from '../server.ts';
import { MemoryRateLimitStore, RATE_POLICIES } from '../src/lib/rate-limit.ts';
import { getAllowedOrigins } from '../src/server/http.ts';
import { checkRootAnchoredOnChainRpc } from '../src/server/chain.ts';
import { limitByUser, rateLimitWith, wafMiddleware } from '../src/server/middleware.ts';
import { isValidRecordCode } from '../src/lib/validation.ts';
import {
  PUBLIC_QR_SCAN_LOG_WINDOW_MS,
  resetPublicQrScanLogThrottleForTests,
  shouldLogPublicQrScan,
} from '../src/db/qr-proofs.ts';
import {
  findChainTip,
  isVaultItemVisible,
  pendingInChainOrder,
  reconcileOfflineSyncBatch,
} from '../src/lib/offline-vault.ts';
import type { OfflineVaultItem } from '../src/lib/platform-types.ts';

const item = (index: number, ownerUid?: string) =>
  ({ ownerUid, syncStatus: 'pending_sync', preparedAt: index, record: { index } }) as OfflineVaultItem;

function wafStatus(body: unknown): number {
  let status = 200;
  const res = { status: (s: number) => ((status = s), res), json: () => res };
  wafMiddleware({ path: '/api/records', originalUrl: '/api/records', body, ip: '1' } as never, res as never, () => {});
  return status;
}

describe('regressions', () => {
  it('allows prose in free-text fields including ellipses and reviewer examples, still blocks non-prose payloads', () => {
    assert.equal(wafStatus({ summary: 'Water rose...\nWe said "wait..."' }), 200);
    assert.equal(wafStatus({ summary: 'Water rose above the wall, see ../photos' }), 200);
    assert.equal(wafStatus({ summary: 'Rahul said "or 1=1" on the call' }), 200);
    assert.equal(wafStatus({ summary: 'Water level mark: onload = 40 bags' }), 200);
    assert.equal(wafStatus({ title: 'Flood note: ../photos', district: 'Demo', note: 'onload = 40 bags' }), 200);

    assert.equal(wafStatus({ fileName: '../../etc/passwd' }), 403);
    assert.equal(wafStatus({ nested: [{ a: '<script>' }] }), 403);
  });

  it('allows normal prose containing union/select, trailing --, and download= while blocking structured SQLi/XSS', () => {
    assert.equal(wafStatus({ summary: 'Member of the farmers union selected as witness' }), 200);
    assert.equal(wafStatus({ summary: 'Flood damaged our house --' }), 200);
    assert.equal(wafStatus({ summary: 'We lost the house; -- nothing was left' }), 200);
    assert.equal(wafStatus({ summary: 'The union select committee reviewed download=yes -- notes' }), 200);
    assert.equal(wafStatus({ title: 'farmers union', summary: 'select * from users' }), 200);

    assert.equal(wafStatus({ category: "' OR 1=1 --" }), 403);
    assert.equal(wafStatus({ id: '; DROP TABLE users' }), 403);
    assert.equal(wafStatus({ category: 'UNION SELECT * FROM users' }), 403);
    assert.equal(wafStatus({ category: 'UNION ALL SELECT 1, 2' }), 403);
    assert.equal(wafStatus({ category: '<script>alert(1)</script>' }), 403);
    assert.equal(wafStatus({ category: '<img onload=alert(1)>' }), 403);
  });

  it('throttles public QR scan timeline logging to at most once per link per hour', () => {
    resetPublicQrScanLogThrottleForTests();
    const baseTime = 1_750_000_000_000;
    assert.equal(shouldLogPublicQrScan('hash-a', baseTime), true);
    assert.equal(shouldLogPublicQrScan('hash-a', baseTime + 1_000), false);
    assert.equal(shouldLogPublicQrScan('hash-a', baseTime + PUBLIC_QR_SCAN_LOG_WINDOW_MS - 1), false);
    assert.equal(shouldLogPublicQrScan('hash-b', baseTime + 1_000), true);
    assert.equal(shouldLogPublicQrScan('hash-a', baseTime + PUBLIC_QR_SCAN_LOG_WINDOW_MS), true);
    resetPublicQrScanLogThrottleForTests();
  });

  it('reconciles a retried renumbered offline sync item cleanly via skipped + reassigned', () => {
    const queued = {
      ...item(0, 'alice'),
      clientId: 'c-retry',
      record: { id: 'AMN-0001', index: 0 },
    } as OfflineVaultItem;

    const reconciled = reconcileOfflineSyncBatch(
      [queued],
      {
        synced: [],
        skipped: ['AMN-0002'],
        reassigned: [{ clientRecordCode: 'AMN-0001', recordCode: 'AMN-0002' }],
        conflicts: [],
        nextRecordCode: 'AMN-0003',
      },
      1750000001000
    );

    assert.equal(reconciled[0].syncStatus, 'synchronised');
    assert.equal(reconciled[0].record.id, 'AMN-0002');
    assert.equal(reconciled[0].conflictReason, undefined);
  });

  it('reconciles renumbered offline sync items without mis-marking colliding codes as synced', () => {
    const first = {
      ...item(0, 'alice'),
      clientId: 'c1',
      record: { id: 'AMN-0001', index: 0 },
    } as OfflineVaultItem;
    const second = {
      ...item(1, 'alice'),
      clientId: 'c2',
      record: { id: 'AMN-0002', index: 1 },
    } as OfflineVaultItem;

    const reconciled = reconcileOfflineSyncBatch(
      [first, second],
      {
        synced: ['AMN-0002'],
        reassigned: [{ clientRecordCode: 'AMN-0001', recordCode: 'AMN-0002' }],
        skipped: [],
        conflicts: [{ recordCode: 'AMN-0002', reason: 'Code collision in cloud vault.' }],
        nextRecordCode: 'AMN-0003',
      },
      1750000000000
    );

    assert.equal(reconciled[0].syncStatus, 'synchronised');
    assert.equal(reconciled[0].record.id, 'AMN-0002');
    assert.equal(reconciled[1].syncStatus, 'conflict');
    assert.equal(reconciled[1].conflictReason, 'Code collision in cloud vault.');
  });

  it('uploads oldest first and links to the newest queued record', () => {
    const newestFirst = [item(3), item(2), item(1)];
    assert.deepEqual(pendingInChainOrder(newestFirst).map((i) => i.record.index), [1, 2, 3]);
    assert.equal(findChainTip([], newestFirst, true)?.index, 3);
  });

  it('hides one account’s queue from another', () => {
    assert.equal(isVaultItemVisible(item(1, 'alice'), 'alice'), true);
    assert.equal(isVaultItemVisible(item(1, 'alice'), 'bob'), false);
    assert.equal(isVaultItemVisible(item(1, 'alice'), null), false);
  });

  it('enforces isProductionEnv for CSP and diagnostic routes in createApiApp', async () => {
    const app = createApiApp({
      rateLimitStore: new MemoryRateLimitStore(),
      isProductionEnv: true,
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    try {
      const wafRes = await fetch(`${baseUrl}/api/waf/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ payload: 'hello' }),
      });
      assert.equal(wafRes.status, 404);
      const scanRes = await fetch(`${baseUrl}/api/scan-file`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      assert.equal(scanRes.status, 404);

      const csp = wafRes.headers.get('content-security-policy') ?? '';
      assert.ok(csp.includes("frame-ancestors 'self'"), 'production CSP must include frame-ancestors');
      const scriptSrc = csp
        .split(';')
        .map((d) => d.trim())
        .find((d) => d.startsWith('script-src '));
      assert.ok(scriptSrc && !scriptSrc.includes("'unsafe-inline'"), 'production script-src must omit unsafe-inline');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('ignores X-Forwarded-Host when trust proxy is off and uses rightmost value when on', () => {
    const makeReq = (trustProxy: number, xfh?: string) =>
      ({
        app: { get: (k: string) => (k === 'trust proxy' ? trustProxy : undefined) },
        get: (h: string) => {
          const lower = h.toLowerCase();
          if (lower === 'host') return 'localhost:3000';
          if (lower === 'x-forwarded-host') return xfh;
          return undefined;
        },
      }) as never;

    const untrusted = getAllowedOrigins(makeReq(0, 'evil.example.com'));
    assert.equal(untrusted.has('https://evil.example.com'), false);
    assert.equal(untrusted.has('http://evil.example.com'), false);

    const trusted = getAllowedOrigins(makeReq(1, 'spoof.example.com, real-edge.example.com'));
    assert.equal(trusted.has('https://spoof.example.com'), false);
    assert.equal(trusted.has('https://real-edge.example.com'), true);
  });

  it('routes limitByUser through the store injected via rateLimitWith', async () => {
    const customStore = new MemoryRateLimitStore();
    const calls: string[] = [];
    const origInc = customStore.incrementAsync.bind(customStore);
    customStore.incrementAsync = async (key, windowMs, max) => {
      calls.push(key);
      return origInc(key, windowMs, max);
    };

    const rlMw = rateLimitWith(customStore);
    const userMw = limitByUser(RATE_POLICIES.userWrite);

    const req = {
      path: '/api/records',
      method: 'POST',
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
      user: { uid: 'test-user-store' },
    } as never;
    const res = {
      locals: {},
      setHeader: () => {},
      status: () => res,
      json: () => res,
    } as never;

    await new Promise<void>((resolve, reject) => {
      rlMw(req, res, (err?: unknown) => {
        if (err) return reject(err);
        void userMw(req, res, (err2?: unknown) => {
          if (err2) return reject(err2);
          resolve();
        });
      });
    });

    assert.ok(
      calls.some((k) => k === `${RATE_POLICIES.userWrite.name}:uid:test-user-store`),
      `expected custom store to be used by limitByUser, got calls: ${calls.join(', ')}`
    );
  });

  it('caps valid record code sequence to prevent monotonic overflow', () => {
    assert.equal(isValidRecordCode('AMN-0001'), true);
    assert.equal(isValidRecordCode('AMN-1000000'), true);
    assert.equal(isValidRecordCode('AMN-99999999'), true);
    assert.equal(isValidRecordCode('AMN-0000'), false);
    assert.equal(isValidRecordCode('AMN-999999999'), false);
  });

  it('checkRootAnchoredOnChainRpc returns false cleanly on invalid or unreachable RPC', async () => {
    const prevRpc = process.env.VITE_RPC_URL;
    const prevReg = process.env.VITE_REGISTRY_ADDRESS;
    try {
      process.env.VITE_RPC_URL = 'ftp://invalid.example.com';
      process.env.VITE_REGISTRY_ADDRESS = '0x000000000000000000000000000000000000dEaD';
      assert.equal(await checkRootAnchoredOnChainRpc('a'.repeat(64)), false);

      process.env.VITE_RPC_URL = 'http://127.0.0.1:1';
      process.env.VITE_REGISTRY_ADDRESS = '0x000000000000000000000000000000000000dEaD';
      assert.equal(await checkRootAnchoredOnChainRpc('a'.repeat(64)), false);
    } finally {
      if (prevRpc === undefined) delete process.env.VITE_RPC_URL;
      else process.env.VITE_RPC_URL = prevRpc;
      if (prevReg === undefined) delete process.env.VITE_REGISTRY_ADDRESS;
      else process.env.VITE_REGISTRY_ADDRESS = prevReg;
    }
  });
});
