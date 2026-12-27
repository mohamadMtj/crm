import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  atomicWriteFile,
  getStoreFilePath,
  initializeAllStores,
  mutateStore,
  readStore,
  writeStore,
} from '../src/lib/storage/json-store.js';
import { DATA_FILES, SCHEMA_VERSION } from '../src/lib/config.js';
import { generateId, nowIso } from '../src/lib/utils/id.js';

async function createTempEnv() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-storage-'));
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

test('1. Initial JSON file creation initializes all stores with valid schema', async () => {
  const env = await createTempEnv();
  try {
    await initializeAllStores(env);

    for (const [key, filename] of Object.entries(DATA_FILES)) {
      const fullPath = path.join(env.dataDir, filename);
      const raw = await fs.readFile(fullPath, 'utf8');
      const parsed = JSON.parse(raw);

      assert.equal(parsed.schemaVersion, SCHEMA_VERSION, `${key} should have schemaVersion ${SCHEMA_VERSION}`);
      assert.ok(typeof parsed.updatedAt === 'string' && !Number.isNaN(Date.parse(parsed.updatedAt)));

      if (key === 'settings') {
        assert.equal(parsed.currency, 'TOMAN');
        assert.equal(parsed.timezone, 'Asia/Tehran');
        assert.equal(parsed.network.host, '0.0.0.0');
        assert.equal(parsed.backup.retentionDays, 30);
      } else {
        assert.ok(Array.isArray(parsed.items), `${key} should have items array`);
      }
    }
  } finally {
    await env.cleanup();
  }
});

test('2. Reading existing JSON data preserves records', async () => {
  const env = await createTempEnv();
  try {
    const timestamp = nowIso();
    const record = {
      id: generateId('imp'),
      sourceType: 'text',
      originalText: 'گزارش تستی',
      originalFilePath: null,
      importedAt: timestamp,
      status: 'pending',
    };

    await writeStore(
      'reportImports',
      {
        schemaVersion: SCHEMA_VERSION,
        updatedAt: timestamp,
        items: [record],
      },
      env
    );

    const loaded = await readStore('reportImports', env);
    assert.equal(loaded.items.length, 1);
    assert.equal(loaded.items[0].id, record.id);
    assert.equal(loaded.items[0].originalText, 'گزارش تستی');
  } finally {
    await env.cleanup();
  }
});

test('3. Writing valid data enforces schema and rejects PII / duplicate daily reports', async () => {
  const env = await createTempEnv();
  try {
    const timestamp = nowIso();
    const baseReport = {
      id: generateId('rep'),
      agentId: 'usr_agent_1',
      reportDate: '2026-12-25',
      totalCalls: 40,
      totalCallDurationSeconds: 7200,
      presentations: 6,
      salesCount: 2,
      salesAmountToman: 15000000,
      followUps: 8,
      completedFollowUps: 5,
      pendingFollowUps: 3,
      notes: 'عملکرد عادی',
      sourceImportIds: [],
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    await writeStore(
      'dailyReports',
      { schemaVersion: SCHEMA_VERSION, updatedAt: timestamp, items: [baseReport] },
      env
    );

    // Reject duplicate (agentId, reportDate)
    await assert.rejects(
      () =>
        writeStore(
          'dailyReports',
          {
            schemaVersion: SCHEMA_VERSION,
            updatedAt: timestamp,
            items: [baseReport, { ...baseReport, id: generateId('rep') }],
          },
          env
        ),
      (err) => err.code === 'INVALID_SCHEMA'
    );

    // Reject customer personal data fields
    await assert.rejects(
      () =>
        writeStore(
          'dailyReports',
          {
            schemaVersion: SCHEMA_VERSION,
            updatedAt: timestamp,
            items: [{ ...baseReport, customerPhone: '09120000000' }],
          },
          env
        ),
      (err) => err.code === 'FORBIDDEN_PII_FIELD'
    );
  } finally {
    await env.cleanup();
  }
});

test('4. Invalid JSON detection fails safely without overwriting corrupted file', async () => {
  const env = await createTempEnv();
  try {
    await initializeAllStores(env);
    const filePath = getStoreFilePath('reportImports', env);
    const corruptedPayload = '{ "schemaVersion": 1, "items": [ BROKEN JSON';
    await fs.writeFile(filePath, corruptedPayload, 'utf8');

    await assert.rejects(
      () => readStore('reportImports', env),
      (err) => err.code === 'CORRUPTED_DATA'
    );

    // Ensure original corrupted content was NOT silently overwritten
    const afterAttempt = await fs.readFile(filePath, 'utf8');
    assert.equal(afterAttempt, corruptedPayload);
  } finally {
    await env.cleanup();
  }
});

test('5. Concurrent write handling serializes parallel mutations without lost updates', async () => {
  const env = await createTempEnv();
  try {
    await initializeAllStores(env);
    const count = 25;

    await Promise.all(
      Array.from({ length: count }, (_, index) =>
        mutateStore(
          'auditLogs',
          (store) => {
            store.items.push({
              id: generateId('aud'),
              actorId: null,
              action: `CONCURRENT_${index}`,
              entityType: 'test',
              entityId: String(index),
              timestamp: nowIso(),
              details: { index },
            });
            return store;
          },
          env
        )
      )
    );

    const finalStore = await readStore('auditLogs', env);
    assert.equal(finalStore.items.length, count);
    const actions = new Set(finalStore.items.map((item) => item.action));
    assert.equal(actions.size, count);
  } finally {
    await env.cleanup();
  }
});

test('6. Atomic write behavior replaces cleanly and leaves no temporary or lock files', async () => {
  const env = await createTempEnv();
  try {
    await initializeAllStores(env);
    const targetPath = getStoreFilePath('settings', env);

    await atomicWriteFile(
      targetPath,
      JSON.stringify(
        {
          schemaVersion: SCHEMA_VERSION,
          updatedAt: nowIso(),
          organizationName: 'سازمان تست',
          currency: 'TOMAN',
          timezone: 'Asia/Tehran',
          network: { host: '0.0.0.0', port: 3000, lanOnly: true },
          backup: { autoDailyEnabled: true, retentionDays: 30, lastDailyBackupAt: null },
        },
        null,
        2
      )
    );

    const loaded = await readStore('settings', env);
    assert.equal(loaded.organizationName, 'سازمان تست');

    const entries = await fs.readdir(env.dataDir);
    const leftovers = entries.filter((name) => name.endsWith('.tmp') || name.endsWith('.lock'));
    assert.deepEqual(leftovers, []);
  } finally {
    await env.cleanup();
  }
});
