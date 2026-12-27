import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createBackup,
  ensureDailyBackupIfDue,
  listBackups,
  pruneDailyBackups,
  restoreBackup,
} from '../src/lib/storage/backup.js';
import { initializeAllStores, mutateStore, readStore } from '../src/lib/storage/json-store.js';
import { generateId, nowIso } from '../src/lib/utils/id.js';

async function createTempEnv() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-backup-'));
  return {
    rootDir,
    dataDir: path.join(rootDir, 'data'),
    uploadsDir: path.join(rootDir, 'uploads'),
    backupsDir: path.join(rootDir, 'backups'),
    async cleanup() {
      await fs.rm(rootDir, { recursive: true, force: true });
    },
  };
}

test('7. Backup creation builds valid manual/daily backups and prunes daily retention to 30', async () => {
  const env = await createTempEnv();
  try {
    await initializeAllStores(env);

    const manual = await createBackup('manual', env);
    assert.equal(manual.type, 'manual');
    assert.ok(manual.fileCount >= 6);

    const dailyCheck1 = await ensureDailyBackupIfDue(env);
    assert.equal(dailyCheck1.created, true);

    const dailyCheck2 = await ensureDailyBackupIfDue(env);
    assert.equal(dailyCheck2.created, false);
    assert.equal(dailyCheck2.reason, 'already_exists');

    // Create 33 fake daily backup directories and verify retention keeps latest 30
    const dailyDir = path.join(env.backupsDir, 'daily');
    for (let i = 1; i <= 33; i += 1) {
      const name = `2026-01-${String(i).padStart(2, '0')}_00-00-00-000_test${i}`;
      await fs.mkdir(path.join(dailyDir, name), { recursive: true });
    }
    await pruneDailyBackups(30, env);
    const remaining = (await fs.readdir(dailyDir, { withFileTypes: true })).filter((d) => d.isDirectory());
    assert.equal(remaining.length, 30);

    const listed = await listBackups(env);
    assert.ok(listed.some((b) => b.backupId === manual.backupId && b.valid));
  } finally {
    await env.cleanup();
  }
});

test('8. Backup restoration restores valid state and rejects tampered/path-traversal inputs', async () => {
  const env = await createTempEnv();
  try {
    await initializeAllStores(env);

    await mutateStore(
      'settings',
      (store) => ({ ...store, organizationName: 'نام اولیه' }),
      env
    );

    const backup = await createBackup('manual', env);

    await mutateStore(
      'settings',
      (store) => ({ ...store, organizationName: 'نام تغییر یافته' }),
      env
    );

    // Reject path traversal restore attempts
    await assert.rejects(
      () => restoreBackup('manual', '..\\..\\data', env),
      (err) => err.code === 'INVALID_PATH_SEGMENT' || err.code === 'PATH_TRAVERSAL_DETECTED'
    );

    // Restore valid backup
    const restoreResult = await restoreBackup('manual', backup.backupId, env);
    assert.equal(restoreResult.restoredBackupId, backup.backupId);
    assert.ok(restoreResult.safetyBackupId);

    const restoredSettings = await readStore('settings', env);
    assert.equal(restoredSettings.organizationName, 'نام اولیه');

    // Tamper with backup file and ensure checksum check blocks restoration
    const tamperedPath = path.join(env.backupsDir, 'manual', backup.backupId, 'settings.json');
    await fs.appendFile(tamperedPath, ' ', 'utf8');

    await assert.rejects(
      () => restoreBackup('manual', backup.backupId, env),
      (err) => err.code === 'BACKUP_CHECKSUM_MISMATCH'
    );

    // Ensure original live data remained intact after failed restore
    const stillValid = await readStore('settings', env);
    assert.equal(stillValid.organizationName, 'نام اولیه');

    // Ensure restoring also works with non-empty record lists
    await mutateStore(
      'reportImports',
      (store) => {
        store.items.push({
          id: generateId('imp'),
          sourceType: 'text',
          originalText: 'رکورد جدید',
          originalFilePath: null,
          importedAt: nowIso(),
          status: 'pending',
        });
        return store;
      },
      env
    );
    const backup2 = await createBackup('manual', env);
    await mutateStore('reportImports', (store) => ({ ...store, items: [] }), env);
    await restoreBackup('manual', backup2.backupId, env);
    const restoredImports = await readStore('reportImports', env);
    assert.equal(restoredImports.items.length, 1);
  } finally {
    await env.cleanup();
  }
});
