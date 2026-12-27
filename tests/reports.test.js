import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createDailyReport,
  getDailyReportById,
  listAgentOwnReports,
  listDailyReports,
  updateDailyReport,
} from '../src/lib/reports/service.js';
import { createAgent } from '../src/lib/agents/service.js';
import { hashPassword } from '../src/lib/auth/password.js';
import { createBackup, restoreBackup } from '../src/lib/storage/backup.js';
import { initializeAllStores, readStore, writeStore } from '../src/lib/storage/json-store.js';
import { createRepositories } from '../src/lib/storage/repositories.js';
import { ROLES, SCHEMA_VERSION } from '../src/lib/config.js';
import {
  formatPersianDateOnly,
  getTodayInTimezone,
  isValidDateOnly,
} from '../src/lib/utils/date.js';
import { nowIso } from '../src/lib/utils/id.js';

async function setupEnv() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-reports-'));
  const env = {
    rootDir,
    dataDir: path.join(rootDir, 'data'),
    uploadsDir: path.join(rootDir, 'uploads'),
    backupsDir: path.join(rootDir, 'backups'),
    async cleanup() {
      await fs.rm(rootDir, { recursive: true, force: true });
    },
  };
  await initializeAllStores(env);
  const repos = createRepositories(env);
  const manager = await repos.users.create({
    name: 'مدیر فروش',
    username: 'sales_mgr',
    passwordHash: await hashPassword('ManagerPass#123'),
    role: ROLES.MANAGER,
    status: 'active',
  });
  const agent1 = await createAgent(
    {
      name: 'سارا احمدی',
      username: 'sara_a',
      password: 'AgentPassword#1',
      confirmPassword: 'AgentPassword#1',
    },
    manager.id,
    env
  );
  const agent2 = await createAgent(
    {
      name: 'علی رضایی',
      username: 'ali_r',
      password: 'AgentPassword#2',
      confirmPassword: 'AgentPassword#2',
    },
    manager.id,
    env
  );
  return { env, manager, agent1, agent2 };
}

test('Phase 2: Create report, calculate multiple sale amounts, ignore spoofed totals, store audit log', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    const created = await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-25',
        totalCalls: 35,
        totalCallDurationSeconds: 5400,
        presentations: 5,
        // Intentionally supply spoofed totals to verify server recalculates strictly from `sales`
        salesCount: 99,
        salesAmountToman: 1,
        sales: [{ amountToman: 6000000 }, { amountToman: 4000000 }],
        followUps: 8,
        completedFollowUps: 5,
        pendingFollowUps: 3,
        notes: 'عملکرد خوب',
      },
      manager.id,
      env
    );

    assert.equal(created.sales.length, 2);
    assert.equal(created.salesCount, 2);
    assert.equal(created.salesAmountToman, 10000000);
    assert.equal(created.createdBy, manager.id);
    assert.equal(created.updatedBy, manager.id);
    assert.equal(created.followUps, 8);
    assert.equal(created.completedFollowUps, 5);
    assert.equal(created.pendingFollowUps, 3);

    const audits = await readStore('auditLogs', env);
    assert.ok(audits.items.some((a) => a.action === 'DAILY_REPORT_CREATED' && a.entityId === created.id));
  } finally {
    await env.cleanup();
  }
});

test('Phase 2: Edit sale amounts and recalculate totals; reject negative/invalid/PII sale inputs', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    const created = await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-24',
        totalCalls: 20,
        totalCallDurationSeconds: 1800,
        presentations: 3,
        sales: [{ amountToman: 6000000 }, { amountToman: 4000000 }],
      },
      manager.id,
      env
    );

    // Edit sales: keep 6M, remove 4M, add 2.5M and 1.5M => 3 sales, 10M total
    const updated = await updateDailyReport(
      created.id,
      {
        sales: [
          created.sales[0],
          { amountToman: 2500000 },
          { amountToman: 1500000 },
        ],
      },
      manager.id,
      env
    );

    assert.equal(updated.salesCount, 3);
    assert.equal(updated.salesAmountToman, 10000000);
    assert.equal(updated.createdAt, created.createdAt);
    assert.equal(updated.updatedBy, manager.id);

    // Reject negative sale amount
    await assert.rejects(
      () =>
        updateDailyReport(
          created.id,
          { sales: [{ amountToman: -5000 }] },
          manager.id,
          env
        ),
      (err) => err.code === 'INVALID_SALE_AMOUNT'
    );

    // Reject float / non-integer sale amount
    await assert.rejects(
      () =>
        updateDailyReport(
          created.id,
          { sales: [{ amountToman: 1000.5 }] },
          manager.id,
          env
        ),
      (err) => err.code === 'INVALID_SALE_AMOUNT'
    );

    // Reject PII inside sale entry
    await assert.rejects(
      () =>
        updateDailyReport(
          created.id,
          { sales: [{ amountToman: 1000000, customerName: 'نباید ذخیره شود' }] },
          manager.id,
          env
        ),
      (err) => err.code === 'FORBIDDEN_PII_FIELD'
    );

    // Audit log recorded update
    const audits = await readStore('auditLogs', env);
    assert.ok(audits.items.some((a) => a.action === 'DAILY_REPORT_UPDATED' && a.entityId === created.id));
  } finally {
    await env.cleanup();
  }
});

test('Phase 2: Duplicate agent/date report rejection including concurrent race & existingReport attachment', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    const payload = {
      agentId: agent1.id,
      reportDate: '2026-12-23',
      totalCalls: 15,
      totalCallDurationSeconds: 900,
      presentations: 2,
      sales: [{ amountToman: 3000000 }],
    };

    const results = await Promise.allSettled([
      createDailyReport(payload, manager.id, env),
      createDailyReport(payload, manager.id, env),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 1);
    assert.equal(rejected[0].reason.code, 'DUPLICATE_REPORT');
    assert.equal(rejected[0].reason.statusCode, 409);
    assert.equal(rejected[0].reason.existingReport.id, fulfilled[0].value.id);
    assert.equal(rejected[0].reason.existingReport.salesAmountToman, 3000000);
  } finally {
    await env.cleanup();
  }
});

test('Phase 2: Follow-up unknown/null values are preserved (not coerced to zero)', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    const created = await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-22',
        totalCalls: 10,
        totalCallDurationSeconds: 600,
        presentations: 1,
        sales: [],
        followUps: null,
        completedFollowUps: '',
        // pendingFollowUps omitted
      },
      manager.id,
      env
    );

    assert.strictEqual(created.followUps, null);
    assert.strictEqual(created.completedFollowUps, null);
    assert.strictEqual(created.pendingFollowUps, null);

    // Reload from disk and verify nulls persist
    const reloaded = await getDailyReportById(created.id, env);
    assert.strictEqual(reloaded.followUps, null);
    assert.strictEqual(reloaded.completedFollowUps, null);
    assert.strictEqual(reloaded.pendingFollowUps, null);
  } finally {
    await env.cleanup();
  }
});

test('Phase 2: Agent isolation, backup/restore of daily reports, and timezone boundary handling', async () => {
  const { env, manager, agent1, agent2 } = await setupEnv();
  try {
    const rep1 = await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-20',
        totalCalls: 25,
        totalCallDurationSeconds: 3000,
        presentations: 4,
        sales: [{ amountToman: 5000000 }],
      },
      manager.id,
      env
    );
    await createDailyReport(
      {
        agentId: agent2.id,
        reportDate: '2026-12-20',
        totalCalls: 30,
        totalCallDurationSeconds: 4000,
        presentations: 6,
        sales: [{ amountToman: 7000000 }],
      },
      manager.id,
      env
    );

    // Agent 1 only sees own report
    const own1 = await listAgentOwnReports(agent1.id, {}, env);
    assert.equal(own1.reports.length, 1);
    assert.equal(own1.reports[0].id, rep1.id);
    assert.equal(own1.summary.totalSalesAmountToman, 5000000);

    // Manager sees both reports with combined summary
    const all = await listDailyReports({}, env);
    assert.equal(all.reports.length, 2);
    assert.equal(all.summary.totalSalesAmountToman, 12000000);

    // Backup & restore daily reports (with individual sales preserved)
    const backup = await createBackup('manual', env);
    await writeStore(
      'dailyReports',
      { schemaVersion: SCHEMA_VERSION, updatedAt: nowIso(), items: [] },
      env
    );
    assert.equal((await listDailyReports({}, env)).reports.length, 0);

    await restoreBackup('manual', backup.backupId, env);
    const afterRestore = await listDailyReports({}, env);
    assert.equal(afterRestore.reports.length, 2);
    assert.equal(afterRestore.summary.totalSalesAmountToman, 12000000);
    const restoredRep1 = afterRestore.reports.find((r) => r.id === rep1.id);
    assert.equal(restoredRep1.sales.length, 1);
    assert.equal(restoredRep1.sales[0].amountToman, 5000000);

    // Date & timezone boundary check:
    // 2026-12-24T21:00:00Z is 2026-12-25 00:30:00 in Asia/Tehran (+03:30)!
    const boundaryInstant = new Date('2026-12-24T21:00:00.000Z');
    assert.equal(getTodayInTimezone('Asia/Tehran', boundaryInstant), '2026-12-25');
    assert.equal(getTodayInTimezone('UTC', boundaryInstant), '2026-12-24');

    // Invalid calendar dates rejected
    assert.equal(isValidDateOnly('2026-02-29'), false);
    assert.equal(isValidDateOnly('2026-13-01'), false);
    assert.equal(isValidDateOnly('2026-12-25'), true);

    // Persian formatting preserves exact calendar day
    const formatted = formatPersianDateOnly('2026-12-25', 'Asia/Tehran');
    assert.ok(formatted.includes('۱۴۰۵'));
  } finally {
    await env.cleanup();
  }
});

test('Phase 2: Reject tampered inconsistent salesCount / salesAmountToman in storage validator', async () => {
  const { env, agent1 } = await setupEnv();
  try {
    const timestamp = nowIso();
    await assert.rejects(
      () =>
        writeStore(
          'dailyReports',
          {
            schemaVersion: SCHEMA_VERSION,
            updatedAt: timestamp,
            items: [
              {
                id: 'rep_bad_sum',
                agentId: agent1.id,
                reportDate: '2026-12-25',
                totalCalls: 5,
                totalCallDurationSeconds: 100,
                presentations: 1,
                sales: [{ id: 'sal_1', amountToman: 6000000 }, { id: 'sal_2', amountToman: 4000000 }],
                salesCount: 2,
                salesAmountToman: 9999999, // mismatch!
                followUps: null,
                completedFollowUps: null,
                pendingFollowUps: null,
                notes: '',
                sourceImportIds: [],
                createdAt: timestamp,
                updatedAt: timestamp,
              },
            ],
          },
          env
        ),
      (err) => err.code === 'INVALID_SCHEMA'
    );
  } finally {
    await env.cleanup();
  }
});
