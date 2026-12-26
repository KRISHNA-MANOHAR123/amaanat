

/**
 * Item 6 regression test — Ensure package.json has no unused eslint/typescript-eslint
 * peer-dependency conflict with typescript@^7 so `npm install` / `npm ci` resolve cleanly.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Item 6: Clean npm dependency graph without eslint/typescript-eslint ERESOLVE conflict', () => {
  const rootDir = path.resolve(process.cwd());
  const pkgPath = path.join(rootDir, 'package.json');

  it('removes unused eslint, @eslint/js, and typescript-eslint devDependencies incompatible with TypeScript 7', () => {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
      devDependencies?: Record<string, string>;
      dependencies?: Record<string, string>;
      scripts?: Record<string, string>;
    };
    const allDeps = { ...pkg.dependencies, ...pkg.devDependencies };

    assert.equal(
      allDeps['typescript-eslint'],
      undefined,
      'Unused typescript-eslint causes ERESOLVE against typescript@^7'
    );
    assert.equal(allDeps.eslint, undefined, 'Unused eslint should be removed from package.json');
    assert.equal(
      allDeps['@eslint/js'],
      undefined,
      'Unused @eslint/js should be removed from package.json'
    );
    assert.ok(
      pkg.scripts?.['lint:code']?.includes('oxlint'),
      'lint:code script must continue using oxlint'
    );
  });

  it('keeps bun.lock in sync as the single authoritative lockfile matching CI', () => {
    const lockPath = path.join(rootDir, 'bun.lock');
    assert.equal(
      fs.existsSync(lockPath),
      true,
      'bun.lock must exist so bun install --frozen-lockfile works deterministically in CI'
    );
    const lockRaw = fs.readFileSync(lockPath, 'utf8');
    assert.ok(lockRaw.length > 0, 'bun.lock must be non-empty');
    assert.ok(
      !lockRaw.includes('"typescript-eslint"'),
      'bun.lock must not pull incompatible typescript-eslint against TypeScript 7'
    );
  });
});

