import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {
  CURRENT_INTEGRITY_VERSION,
  closeSalesPeriod,
  computeArchiveIntegrityHash,
  getActivePeriodBoundary,
  getPeriodArchiveById,
  listPeriodArchives,
  previewPeriodClose,
  verifyArchiveIntegrity,
} from '../src/lib/period-closing/service.js';
import { generateArchiveExcelBuffer } from '../src/lib/period-closing/excel.js';
import {
  correctClosedPeriodReport,
  createDailyReport,
  listAgentOwnReports,
  listDailyReports,
  updateDailyReport,
} from '../src/lib/reports/service.js';
import { getAgentOwnAnalytics, getAnalyticsReport } from '../src/lib/analytics/service.js';
import { createAgent } from '../src/lib/agents/service.js';
import {
  calculateCommissionsForPeriod,
  createCommissionPolicy,
  listCommissionRecords,
  performCommissionAction,
  updateCommissionPolicyStatus,
} from '../src/lib/commissions/service.js';
import { createTarget } from '../src/lib/targets/service.js';
import { createEvaluation } from '../src/lib/evaluations/service.js';
import { approveImportDrafts, createAndProcessImportBatch } from '../src/lib/imports/service.js';
import { createBackup, restoreBackup } from '../src/lib/storage/backup.js';
import { initializeAllStores, readStore, writeStore } from '../src/lib/storage/json-store.js';
import { createRepositories } from '../src/lib/storage/repositories.js';
import { hashPassword } from '../src/lib/auth/password.js';
import { ROLES } from '../src/lib/config.js';

async function setupEnv() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-phase6-'));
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
    name: 'مدیر سیستم',
    username: 'mgr_p6',
    passwordHash: await hashPassword('ManagerPass#123'),
    role: ROLES.MANAGER,
    status: 'active',
  });
  const agent1 = await createAgent(
    { name: 'سارا احمدی', username: 'sara_p6', password: 'AgentPassword#1', confirmPassword: 'AgentPassword#1' },
    manager.id,
    env
  );
  const agent2 = await createAgent(
    { name: 'علی کریمی', username: 'ali_p6', password: 'AgentPassword#2', confirmPassword: 'AgentPassword#2' },
    manager.id,
    env
  );
  const agentZero = await createAgent(
    { name: 'مریم رضایی', username: 'maryam_p6', password: 'AgentPassword#3', confirmPassword: 'AgentPassword#3' },
    manager.id,
    env
  );
  return { env, manager, agent1, agent2, agentZero };
}

test('Phase 6: Preview & Close snapshot includes zero-sales agents, excludes drafts, preserves real records & commissions', async () => {
  const { env, manager, agent1, agent2, agentZero } = await setupEnv();
  try {
    const r1 = await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-11-10',
        totalCalls: 30,
        totalCallDurationSeconds: 5400,
        presentations: 6,
        sales: [{ amountToman: 10000000 }, { amountToman: 5000000 }],
        followUps: 8,
        completedFollowUps: 5,
        pendingFollowUps: 3,
      },
      manager.id,
      env
    );
    await createDailyReport(
      {
        agentId: agent2.id,
        reportDate: '2026-11-20',
        totalCalls: 15,
        totalCallDurationSeconds: 1800,
        presentations: 2,
        sales: [{ amountToman: 4000000 }],
        followUps: null,
        completedFollowUps: null,
        pendingFollowUps: null,
      },
      manager.id,
      env
    );
    // Future report outside closing period
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-05',
        totalCalls: 10,
        totalCallDurationSeconds: 900,
        presentations: 1,
        sales: [{ amountToman: 2000000 }],
      },
      manager.id,
      env
    );

    // Unapproved draft in November (MUST be excluded from snapshot)
    await createAndProcessImportBatch(
      { text: 'کارشناس: مریم رضایی\nتاریخ: 2026-11-15\nتعداد تماس: 99\nفروش: 90000000 تومان' },
      manager.id,
      env
    );

    // Create target & evaluation & approved/paid commission
    await createTarget(
      {
        scope: 'team',
        name: 'هدف آبان',
        periodType: 'monthly',
        metric: 'salesAmountToman',
        targetValue: 20000000,
        startDate: '2026-11-01',
        endDate: '2026-11-30',
      },
      manager.id,
      env
    );
    await createEvaluation(
      {
        agentId: agent1.id,
        periodStart: '2026-11-01',
        periodEnd: '2026-11-30',
        visibleSummary: 'عملکرد خوب',
        visibleToAgent: true,
      },
      manager.id,
      env
    );
    const policy = await createCommissionPolicy(
      {
        name: 'سیاست ۱۰ درصد',
        method: 'percentage',
        scope: 'team',
        effectiveFrom: '2026-11-01',
        ratePercent: 10,
      },
      manager.id,
      env
    );
    await updateCommissionPolicyStatus(policy.id, 'active', manager.id, env);
    const calc = await calculateCommissionsForPeriod(
      { policyId: policy.id, dateFrom: '2026-11-01', dateTo: '2026-11-30' },
      manager.id,
      env
    );
    // Approve and mark first commission paid
    await performCommissionAction(calc.created[0].id, { action: 'approve' }, manager.id, env);
    await performCommissionAction(calc.created[0].id, { action: 'mark_paid' }, manager.id, env);

    const preview = await previewPeriodClose('2026-11-30', env);
    assert.equal(preview.canClose, true);
    assert.equal(preview.startDate, '2026-11-10');
    assert.equal(preview.endDate, '2026-11-30');
    assert.equal(preview.nextPeriodStartDate, '2026-12-01');
    assert.equal(preview.teamTotals.totalSalesAmountToman, 19000000);
    assert.equal(preview.teamTotals.totalSalesCount, 3);
    assert.equal(preview.teamTotals.totalCalls, 45);
    assert.equal(preview.teamTotals.totalPresentations, 8);
    assert.equal(preview.teamTotals.totalFollowUps, 8);
    assert.equal(preview.teamTotals.agentCount, 3);
    assert.equal(preview.meta.pendingDraftsCount, 1);
    assert.equal(preview.meta.futureReportsCount, 1);

    // Zero-sales agent must be included with rank null
    const zeroRow = preview.agentsSnapshot.find((a) => a.agentId === agentZero.id);
    assert.ok(zeroRow);
    assert.equal(zeroRow.salesCount, 0);
    assert.equal(zeroRow.totalSalesAmountToman, 0);
    assert.equal(zeroRow.rank, null);

    // Must require explicit confirmation
    await assert.rejects(
      () => closeSalesPeriod({ endDate: '2026-11-30', confirmed: false }, manager.id, env),
      (err) => err.code === 'CONFIRMATION_REQUIRED'
    );

    // Must reject non-manager
    await assert.rejects(
      () => closeSalesPeriod({ endDate: '2026-11-30', confirmed: true }, agent1.id, env),
      (err) => err.code === 'FORBIDDEN'
    );

    const { archive, boundary } = await closeSalesPeriod(
      { endDate: '2026-11-30', notes: 'بستن دوره آبان', confirmed: true },
      manager.id,
      env
    );

    assert.equal(archive.periodNumber, 1);
    assert.equal(archive.closedBy, manager.id);
    assert.equal(archive.nextPeriodStartDate, '2026-12-01');
    assert.equal(archive.financialSummary.paidCommissionToman, 1000000);
    assert.equal(archive.financialSummary.approvedCommissionToman, 1000000);
    assert.equal(archive.targetsSummary.targetCount, 1);
    assert.equal(archive.evaluationsCount, 1);
    assert.ok(archive.reportIds.includes(r1.id));
    assert.equal(verifyArchiveIntegrity(archive).valid, true);
    assert.equal(boundary.activePeriodStartDate, '2026-12-01');

    // Daily reports must NOT be deleted or duplicated
    const allReportsAfter = await readStore('dailyReports', env);
    assert.equal(allReportsAfter.items.length, 3);

    // Commissions must NOT be overwritten or duplicated
    const commAfter = await listCommissionRecords({}, env);
    assert.equal(commAfter.records.length, 3);
    assert.equal(commAfter.totals.paidCommissionToman, 1000000);
  } finally {
    await env.cleanup();
  }
});

test('Phase 6: Duplicate closing, concurrent closing race, and year-end date boundaries', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-30',
        totalCalls: 12,
        totalCallDurationSeconds: 1200,
        presentations: 3,
        sales: [{ amountToman: 3000000 }],
      },
      manager.id,
      env
    );
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2027-01-02',
        totalCalls: 8,
        totalCallDurationSeconds: 600,
        presentations: 2,
        sales: [{ amountToman: 1500000 }],
      },
      manager.id,
      env
    );

    // Concurrent closing requests for the exact same period: strictly ONE must succeed!
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        closeSalesPeriod({ endDate: '2026-12-31', confirmed: true }, manager.id, env)
      )
    );
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    assert.equal(fulfilled.length, 1);
    assert.equal(rejected.length, 4);
    for (const rej of rejected) {
      assert.equal(rej.reason.code, 'PERIOD_ALREADY_CLOSED');
    }

    const firstArchive = fulfilled[0].value.archive;
    assert.equal(firstArchive.endDate, '2026-12-31');
    assert.equal(firstArchive.nextPeriodStartDate, '2027-01-01');

    // Duplicate or earlier dates must be rejected
    await assert.rejects(
      () => closeSalesPeriod({ endDate: '2026-12-31', confirmed: true }, manager.id, env),
      (err) => err.code === 'PERIOD_ALREADY_CLOSED'
    );
    await assert.rejects(
      () => closeSalesPeriod({ endDate: '2026-12-15', confirmed: true }, manager.id, env),
      (err) => err.code === 'PERIOD_ALREADY_CLOSED'
    );

    // Active period analytics starts strictly at 2027-01-01 (no double counting of 2026-12-30!)
    const activeAnalytics = await getAnalyticsReport(
      { period: 'monthly', periodMode: 'active', dateTo: '2027-01-10' },
      env
    );
    assert.equal(activeAnalytics.meta.periodScope, 'active');
    assert.equal(activeAnalytics.meta.activePeriodStartDate, '2027-01-01');
    assert.equal(activeAnalytics.kpis.totalSalesAmountToman, 1500000);
    assert.equal(activeAnalytics.kpis.totalSalesCount, 1);

    // If querying before next period start, active dashboard starts at zero!
    const zeroActive = await getAnalyticsReport(
      { period: 'monthly', periodMode: 'active', dateTo: '2026-12-31' },
      env
    );
    assert.equal(zeroActive.meta.isActivePeriodEmpty, true);
    assert.equal(zeroActive.kpis.totalSalesAmountToman, 0);
    assert.equal(zeroActive.kpis.totalSalesCount, 0);

    // Agent own analytics also respects active period boundary!
    const agentZeroActive = await getAgentOwnAnalytics(
      agent1.id,
      { period: 'monthly', dateTo: '2026-12-31' },
      env
    );
    assert.equal(agentZeroActive.kpis.totalSalesAmountToman, 0);

    // Historical analytics clearly distinguishes archived vs active
    const histAnalytics = await getAnalyticsReport(
      { period: 'custom', periodMode: 'all', dateFrom: '2026-12-01', dateTo: '2027-01-10' },
      env
    );
    assert.equal(histAnalytics.meta.periodScope, 'historical');
    assert.equal(histAnalytics.kpis.totalSalesAmountToman, 4500000);

    // Close period #2: must ONLY include 2027-01-02 (1,500,000), never 2026-12-30!
    const p2 = await closeSalesPeriod({ endDate: '2027-01-31', confirmed: true }, manager.id, env);
    assert.equal(p2.archive.periodNumber, 2);
    assert.equal(p2.archive.startDate, '2027-01-01');
    assert.equal(p2.archive.teamTotals.totalSalesAmountToman, 1500000);
    const listed = await listPeriodArchives({}, env);
    assert.equal(listed.archives.length, 2);
  } finally {
    await env.cleanup();
  }
});

test('Phase 6: Report locking, authorized corrections, commission safety, archive immutability, Excel & backup/restore', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    const closedReport = await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-10-15',
        totalCalls: 20,
        totalCallDurationSeconds: 3600,
        presentations: 4,
        sales: [{ amountToman: 5000000 }],
      },
      manager.id,
      env
    );
    const activeReport = await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-11-05',
        totalCalls: 5,
        totalCallDurationSeconds: 600,
        presentations: 1,
        sales: [{ amountToman: 1000000 }],
      },
      manager.id,
      env
    );

    const policy = await createCommissionPolicy(
      {
        name: 'پورسانت ثابت',
        method: 'percentage',
        scope: 'team',
        effectiveFrom: '2026-10-01',
        ratePercent: 10,
      },
      manager.id,
      env
    );
    await updateCommissionPolicyStatus(policy.id, 'active', manager.id, env);
    const calc = await calculateCommissionsForPeriod(
      { policyId: policy.id, dateFrom: '2026-10-01', dateTo: '2026-10-31' },
      manager.id,
      env
    );
    await performCommissionAction(calc.created[0].id, { action: 'approve' }, manager.id, env);
    await performCommissionAction(calc.created[0].id, { action: 'mark_paid' }, manager.id, env);

    const { archive } = await closeSalesPeriod({ endDate: '2026-10-31', confirmed: true }, manager.id, env);
    const originalHash = archive.integrityHash;

    // 1. Normal create in closed period blocked
    await assert.rejects(
      () =>
        createDailyReport(
          { agentId: agent1.id, reportDate: '2026-10-20', totalCalls: 1, presentations: 0, sales: [] },
          manager.id,
          env
        ),
      (err) => err.code === 'PERIOD_LOCKED' && err.statusCode === 423
    );

    // 2. Normal update on closed report blocked
    await assert.rejects(
      () => updateDailyReport(closedReport.id, { totalCalls: 99 }, manager.id, env),
      (err) => err.code === 'PERIOD_LOCKED' && err.statusCode === 423
    );

    // 3. Moving active report into closed period blocked
    await assert.rejects(
      () => updateDailyReport(activeReport.id, { reportDate: '2026-10-25' }, manager.id, env),
      (err) => err.code === 'PERIOD_LOCKED' && err.statusCode === 423
    );

    // 4. Bulk import draft targeting closed period flagged & skipped
    const imp = await createAndProcessImportBatch(
      {
        text: 'کارشناس: سارا احمدی\nتاریخ: 2026-10-22\nتعداد تماس: 10\nمدت مکالمه: 30 دقیقه\nمعرفی: 2\nفروش: 500000 تومان',
      },
      manager.id,
      env
    );
    assert.equal(imp.drafts[0].isClosedPeriod, true);
    const appRes = await approveImportDrafts(imp.batch.id, [imp.drafts[0].id], manager.id, env);
    assert.equal(appRes.approved.length, 0);
    assert.equal(appRes.skipped[0].code, 'PERIOD_LOCKED');

    // 5. Authorized correction checks
    await assert.rejects(
      () =>
        correctClosedPeriodReport(
          closedReport.id,
          { reason: 'اصلاح غیرمجاز کارشناس', totalCalls: 25 },
          agent1.id,
          env
        ),
      (err) => err.code === 'FORBIDDEN'
    );
    await assert.rejects(
      () => correctClosedPeriodReport(closedReport.id, { reason: 'کم', totalCalls: 25 }, manager.id, env),
      (err) => err.code === 'CORRECTION_REASON_REQUIRED'
    );
    await assert.rejects(
      () =>
        correctClosedPeriodReport(
          closedReport.id,
          { reason: 'تلاش برای تغییر تاریخ', reportDate: '2026-11-01' },
          manager.id,
          env
        ),
      (err) => err.code === 'DATE_CHANGE_NOT_ALLOWED'
    );

    // Perform first authorized correction
    const corr1 = await correctClosedPeriodReport(
      closedReport.id,
      {
        reason: 'اشتباه تایپی در مبلغ فروش روز ۱۵ مهر',
        totalCalls: 22,
        sales: [{ id: closedReport.sales[0].id, amountToman: 6000000 }],
      },
      manager.id,
      env
    );
    assert.equal(corr1.report.salesAmountToman, 6000000);
    assert.equal(corr1.report.originalSnapshot.salesAmountToman, 5000000);
    assert.equal(corr1.report.correctionHistory.length, 1);
    assert.equal(corr1.affectedCommissions.length, 1);

    // Perform second correction — originalSnapshot MUST remain 5,000,000!
    const corr2 = await correctClosedPeriodReport(
      closedReport.id,
      {
        reason: 'تکمیل تعداد تماس پس از بررسی سیستم تلفن',
        totalCalls: 24,
      },
      manager.id,
      env
    );
    assert.equal(corr2.report.originalSnapshot.salesAmountToman, 5000000);
    assert.equal(corr2.report.originalSnapshot.totalCalls, 20);
    assert.equal(corr2.report.correctionHistory.length, 2);

    // Paid commission MUST NOT be recalculated or overwritten!
    const commAfterCorr = await listCommissionRecords({}, env);
    assert.equal(commAfterCorr.records[0].status, 'paid');
    assert.equal(commAfterCorr.records[0].commissionAmountToman, 500000);
    assert.equal(commAfterCorr.records[0].affectedBySaleChange, true);

    // Archive snapshot MUST remain completely immutable with intact hash!
    const detail = await getPeriodArchiveById(archive.id, env);
    assert.equal(detail.integrity.valid, true);
    assert.equal(detail.archive.integrityHash, originalHash);
    assert.equal(detail.archive.teamTotals.totalSalesAmountToman, 5000000);
    assert.equal(detail.correctionsAfterClose.length, 2);

    // Agent own reports show closed lock badge WITHOUT leaking manager correction details
    const agentOwn = await listAgentOwnReports(agent1.id, {}, env);
    const agentClosed = agentOwn.reports.find((r) => r.id === closedReport.id);
    assert.equal(agentClosed.isClosed, true);
    assert.equal(agentClosed.correctionHistory, undefined);
    assert.equal(agentClosed.originalSnapshot, undefined);

    // Manager report list supports periodFilter
    const onlyClosed = await listDailyReports({ periodFilter: 'closed' }, env);
    assert.equal(onlyClosed.reports.length, 1);
    const onlyActive = await listDailyReports({ periodFilter: 'active' }, env);
    assert.equal(onlyActive.reports.length, 1);

    // Excel export includes 4 sheets (summary, agents, targets, post-close corrections)
    const excelBuf = await generateArchiveExcelBuffer(detail);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(excelBuf);
    assert.equal(wb.worksheets.length, 4);
    assert.equal(wb.worksheets[0].views[0].rightToLeft, true);

    // Audit log captured closing and corrections
    const audit = await readStore('auditLogs', env);
    assert.ok(audit.items.some((a) => a.action === 'SALES_PERIOD_CLOSED'));
    assert.ok(audit.items.some((a) => a.action === 'PERIOD_REPORT_CORRECTED'));

    // Backup & restore includes monthly-sales-archives.json
    const backup = await createBackup('manual', env);
    await writeStore('monthlySalesArchives', { schemaVersion: 1, updatedAt: new Date().toISOString(), items: [] }, env);
    assert.equal((await getActivePeriodBoundary(env)).hasArchives, false);

    await restoreBackup('manual', backup.backupId, env);
    assert.equal((await getActivePeriodBoundary(env)).hasArchives, true);
    const restoredDetail = await getPeriodArchiveById(archive.id, env);
    assert.equal(restoredDetail.integrity.valid, true);
    assert.equal(restoredDetail.archive.integrityHash, originalHash);

    // Tamper detection check
    const rawArchiveStore = await readStore('monthlySalesArchives', env);
    rawArchiveStore.items[0].teamTotals.totalSalesAmountToman = 999999999;
    await writeStore('monthlySalesArchives', rawArchiveStore, env);
    const tampered = await getPeriodArchiveById(archive.id, env);
    assert.equal(tampered.integrity.valid, false);
  } finally {
    await env.cleanup();
  }
});

test('Phase 6.1: Integrity v2 covers all metadata fields, preserves v1 compatibility, and rejects downgrades', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-11-10',
        totalCalls: 12,
        totalCallDurationSeconds: 1800,
        presentations: 3,
        sales: [{ amountToman: 7500000 }],
      },
      manager.id,
      env
    );

    const { archive } = await closeSalesPeriod(
      { endDate: '2026-11-30', notes: 'یادداشت اصلی دوره', confirmed: true },
      manager.id,
      env
    );

    assert.equal(archive.integrityVersion, CURRENT_INTEGRITY_VERSION);
    assert.equal(archive.integrityVersion, 2);
    assert.equal(verifyArchiveIntegrity(archive).valid, true);
    assert.equal(verifyArchiveIntegrity(archive).version, 2);

    // Every meaningful field mutation without updating hash MUST fail v2 verification
    const mutations = [
      (a) => { a.notes = 'یادداشت تغییریافته'; },
      (a) => { a.closedByName = 'مدیر جعلی'; },
      (a) => { a.periodLabel = 'برچسب جعلی'; },
      (a) => { a.createdAt = '2026-12-01T00:00:00.000Z'; },
      (a) => { a.closedAt = '2026-12-01T00:00:00.000Z'; },
      (a) => { a.closedBy = 'usr_fake'; },
      (a) => { a.periodNumber = 99; },
      (a) => { a.startDate = '2026-11-01'; },
      (a) => { a.endDate = '2026-11-29'; },
      (a) => { a.nextPeriodStartDate = '2026-12-02'; },
      (a) => { a.rankingMethod = 'salesCount'; },
      (a) => { a.evaluationsCount = 5; },
      (a) => { a.teamTotals.totalSalesAmountToman += 1; },
      (a) => { a.financialSummary.paidCommissionToman += 1; },
      (a) => { a.targetsSummary.achievedCount += 1; },
      (a) => { a.agentsSnapshot[0].totalCalls += 1; },
      (a) => { a.reportIds.push('rep_fake'); },
      (a) => { a.integrityVersion = 1; },
      (a) => { delete a.integrityVersion; },
      (a) => { a.integrityVersion = 99; },
    ];

    for (const mutate of mutations) {
      const clone = structuredClone(archive);
      mutate(clone);
      assert.equal(verifyArchiveIntegrity(clone).valid, false);
    }

    // Legacy v1 archive (no integrityVersion, v1 hash) MUST remain backward-compatible
    const legacyV1 = structuredClone(archive);
    delete legacyV1.integrityVersion;
    legacyV1.integrityHash = computeArchiveIntegrityHash(legacyV1, 1);
    const v1Check = verifyArchiveIntegrity(legacyV1);
    assert.equal(v1Check.valid, true);
    assert.equal(v1Check.version, 1);
  } finally {
    await env.cleanup();
  }
});

test('Phase 6.1: Empty active-period effectiveDateFrom metadata & Excel RTL programmatic validation', async () => {
  const { env, manager, agent1, agentZero } = await setupEnv();
  try {
    // Future-dated report on 2026-12-31
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-31',
        totalCalls: 14,
        totalCallDurationSeconds: 2100,
        presentations: 4,
        sales: [{ amountToman: 4900000 }],
      },
      manager.id,
      env
    );

    // Closed-period report on 2026-12-15 + evaluation with privateManagerNotes + unapproved draft
    const repClosed = await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-15',
        totalCalls: 20,
        totalCallDurationSeconds: 3000,
        presentations: 5,
        sales: [{ amountToman: 12000000 }],
      },
      manager.id,
      env
    );
    await createEvaluation(
      {
        agentId: agent1.id,
        periodStart: '2026-12-01',
        periodEnd: '2026-12-27',
        privateManagerNotes: 'SECRET_MANAGER_NOTE_DO_NOT_EXPORT',
        visibleSummary: 'خلاصه عادی',
        visibleToAgent: false,
      },
      manager.id,
      env
    );
    await createAndProcessImportBatch(
      { text: 'کارشناس: مریم رضایی\nتاریخ: 2026-12-18\nتعداد تماس: 99\nفروش: 77700000 تومان' },
      manager.id,
      env
    );
    await createTarget(
      {
        scope: 'team',
        name: 'هدف آذر',
        periodType: 'monthly',
        metric: 'salesAmountToman',
        targetValue: 15000000,
        startDate: '2026-12-01',
        endDate: '2026-12-27',
      },
      manager.id,
      env
    );

    const { archive } = await closeSalesPeriod(
      { endDate: '2026-12-27', notes: 'بستن تا ۲۷ دسامبر', confirmed: true },
      manager.id,
      env
    );

    // 1. Empty active period (dateTo < activePeriodStartDate = 2026-12-28)
    const emptyActive = await getAnalyticsReport(
      { period: 'monthly', periodMode: 'active', dateTo: '2026-12-27' },
      env
    );
    assert.equal(emptyActive.meta.isActivePeriodEmpty, true);
    assert.equal(emptyActive.meta.activePeriodStartDate, '2026-12-28');
    assert.equal(emptyActive.meta.effectiveDateFrom, '2026-12-28');
    assert.equal(emptyActive.kpis.totalSalesAmountToman, 0);
    assert.equal(emptyActive.kpis.reportCount, 0);

    // 2. Period immediately following a closed period (dateTo === activePeriodStartDate, zero reports yet)
    const dayAfter = await getAnalyticsReport(
      { period: 'monthly', periodMode: 'active', dateTo: '2026-12-28' },
      env
    );
    assert.equal(dayAfter.meta.isActivePeriodEmpty, false);
    assert.equal(dayAfter.meta.effectiveDateFrom, '2026-12-28');
    assert.equal(dayAfter.kpis.totalSalesAmountToman, 0);

    // 3. Non-empty active period including future-dated report on 2026-12-31
    const nonEmptyFuture = await getAnalyticsReport(
      { period: 'monthly', periodMode: 'active', dateTo: '2026-12-31' },
      env
    );
    assert.equal(nonEmptyFuture.meta.isActivePeriodEmpty, false);
    assert.equal(nonEmptyFuture.meta.effectiveDateFrom, '2026-12-28');
    assert.equal(nonEmptyFuture.kpis.totalSalesAmountToman, 4900000);
    assert.equal(nonEmptyFuture.kpis.reportCount, 1);

    // 4. Manager performs correction -> agent sees correctionCount=1 (without history)
    await correctClosedPeriodReport(
      repClosed.id,
      { reason: 'تصحیح مبلغ پس از تطبیق بانکی', totalCalls: 22 },
      manager.id,
      env
    );
    const agentOwn = await listAgentOwnReports(agent1.id, {}, env);
    const ownClosed = agentOwn.reports.find((r) => r.id === repClosed.id);
    assert.equal(ownClosed.isClosed, true);
    assert.equal(ownClosed.correctionCount, 1);
    assert.equal(ownClosed.correctionHistory, undefined);
    assert.equal(ownClosed.originalSnapshot, undefined);

    // 5. Excel archive XLSX programmatic compatibility & privacy verification
    const detail = await getPeriodArchiveById(archive.id, env);
    const buf = await generateArchiveExcelBuffer(detail);
    assert.ok(buf[0] === 0x50 && buf[1] === 0x4b, 'XLSX must be a valid ZIP container');

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const names = wb.worksheets.map((ws) => ws.name);
    assert.deepEqual(names, ['خلاصه دوره', 'عملکرد کارشناسان', 'اهداف دوره', 'اصلاحات مجاز پس از بستن']);

    let allText = '';
    for (const ws of wb.worksheets) {
      assert.equal(ws.views[0].rightToLeft, true, `Sheet ${ws.name} must be RTL`);
      assert.ok(ws.autoFilter, `Sheet ${ws.name} must define autoFilter`);
      ws.eachRow((row) => {
        row.eachCell((cell) => {
          allText += ` ${String(cell.value ?? '')}`;
        });
      });
    }

    // Verify numeric Toman values are real numbers with #,##0 formatting
    const summarySalesCell = wb.getWorksheet('خلاصه دوره').getCell('B7');
    assert.equal(typeof summarySalesCell.value, 'number');
    assert.equal(summarySalesCell.value, 12000000);
    assert.equal(summarySalesCell.numFmt, '#,##0');

    // Verify zero-sales agent is included in Excel agents sheet
    assert.ok(allText.includes(agentZero.name));

    // Verify no unapproved drafts (77700000) or privateManagerNotes leak into Excel
    assert.ok(!allText.includes('77700000'));
    assert.ok(!allText.includes('SECRET_MANAGER_NOTE_DO_NOT_EXPORT'));
  } finally {
    await env.cleanup();
  }
});
