import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assertSafeSegment, resolveSafeChildPath } from '../src/lib/utils/path-safety.js';
import {
  acquireServerInstanceLock,
  releaseServerInstanceLock,
} from '../src/lib/storage/file-lock.js';

test('11. Windows path handling blocks traversal, slashes, and reserved device names', () => {
  const baseDir = path.resolve(os.tmpdir(), 'safe-base');

  const safe = resolveSafeChildPath(baseDir, '2026-12-25_10-00-00-000_abcd1234');
  assert.equal(path.dirname(safe), baseDir);

  assert.throws(() => assertSafeSegment('../secret'), (err) => err.code === 'INVALID_PATH_SEGMENT');
  assert.throws(() => assertSafeSegment('..\\secret'), (err) => err.code === 'INVALID_PATH_SEGMENT');
  assert.throws(() => assertSafeSegment('C:\\Windows\\System32'), (err) => err.code === 'INVALID_PATH_SEGMENT');
  assert.throws(() => assertSafeSegment('CON'), (err) => err.code === 'RESERVED_FILENAME');
  assert.throws(() => assertSafeSegment('nul.json'), (err) => err.code === 'RESERVED_FILENAME');
  assert.throws(() => assertSafeSegment('folder/file'), (err) => err.code === 'INVALID_PATH_SEGMENT');
});

test('12. LAN startup configuration binds 0.0.0.0 and single-instance lock recovers stale locks', async () => {
  const pkgRaw = await fs.readFile(path.resolve(process.cwd(), 'package.json'), 'utf8');
  const pkg = JSON.parse(pkgRaw);

  assert.ok(pkg.scripts.dev.includes('0.0.0.0'), 'dev script should bind to 0.0.0.0');
  assert.ok(pkg.scripts.start.includes('0.0.0.0'), 'start script should bind to 0.0.0.0');

  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-lock-'));
  const lockFile = path.join(tempDir, '.server.lock');

  try {
    // Simulate a stale lock left behind by a dead process PID
    await fs.writeFile(
      lockFile,
      JSON.stringify({ pid: 999999, token: 'old', startedAt: new Date().toISOString() }),
      'utf8'
    );

    const acquired = acquireServerInstanceLock(lockFile);
    assert.equal(acquired.pid, process.pid);

    // Calling again from the same process is idempotent
    const same = acquireServerInstanceLock(lockFile);
    assert.equal(same.token, acquired.token);

    releaseServerInstanceLock(lockFile);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
