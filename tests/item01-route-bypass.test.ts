

import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createApiApp } from '../server.ts';
import { closeDbPool } from '../src/db/index.ts';
import { MemoryRateLimitStore } from '../src/lib/rate-limit.ts';

describe('Item 1: Case-sensitive & trailing-slash route bypass and dev proxy trust', () => {
  let server: http.Server;
  let baseUrl: string;
  let store: MemoryRateLimitStore;

  before(async () => {
    delete process.env.TRUST_PROXY_HOPS;
    store = new MemoryRateLimitStore();
    const app = createApiApp({ rateLimitStore: store, isProductionEnv: false });
    server = http.createServer(app);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await closeDbPool();
  });

  it('blocks XSS query payloads on /API/health and /api/health/ just like /api/health', async () => {
    const rLower = await fetch(`${baseUrl}/api/health?x=<script>alert(1)</script>`);
    const rUpper = await fetch(`${baseUrl}/API/health?x=<script>alert(1)</script>`);
    const rSlash = await fetch(`${baseUrl}/api/health/?x=<script>alert(1)</script>`);

    assert.equal(rLower.status, 403);
    assert.equal(rUpper.status, 403, '/API/health must not bypass WAF');
    assert.equal(rSlash.status, 403, '/api/health/ must not bypass WAF');
  });

  it('enforces CSRF header check on POST /API/session/logout and POST /api/session/logout/', async () => {
    const rUpper = await fetch(`${baseUrl}/API/session/logout`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const rSlash = await fetch(`${baseUrl}/api/session/logout/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });

    assert.equal(rUpper.status, 403, 'POST /API/session/logout without X-Requested-With must be 403');
    assert.equal(rSlash.status, 403, 'POST /api/session/logout/ without X-Requested-With must be 403');
  });

  it('enforces strict auth rate limit on /API/session/login and /api/session/login/ AND ignores spoofed X-Forwarded-For in non-production', async () => {
    store.reset();
    let got429Upper = false;
    for (let i = 0; i < 16; i++) {
      const res = await fetch(`${baseUrl}/API/session/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'Amaanat-Client',
          'X-Forwarded-For': `198.51.100.${i + 1}`,
        },
        body: JSON.stringify({ idToken: 'invalid' }),
      });
      if (res.status === 429) {
        got429Upper = true;
        break;
      }
    }
    assert.equal(
      got429Upper,
      true,
      '/API/session/login with rotating X-Forwarded-For in dev must hit 429 after 15 requests'
    );

    store.reset();
    let got429Slash = false;
    for (let i = 0; i < 16; i++) {
      const res = await fetch(`${baseUrl}/api/session/login/`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'Amaanat-Client',
        },
        body: JSON.stringify({ idToken: 'invalid' }),
      });
      if (res.status === 429) {
        got429Slash = true;
        break;
      }
    }
    assert.equal(got429Slash, true, '/api/session/login/ must hit 429 after 15 requests');
  });

  it('enforces case-sensitive and strict routing so /API/health and /api/health/ do not match /api/health', async () => {
    store.reset();
    const rUpper = await fetch(`${baseUrl}/API/health`);
    const rSlash = await fetch(`${baseUrl}/api/health/`);
    assert.equal(rUpper.status, 404, 'uppercase /API/health must not route to /api/health');
    assert.equal(rSlash.status, 404, 'trailing-slash /api/health/ must not route to /api/health');
  });
});

