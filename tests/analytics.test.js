import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import {
  chooseChartInterval,
  computeConversionRates,
  computePercentChange,
  getAgentOwnAnalytics,
  getAnalyticsReport,
  resolveDateRange,
  safeAverage,
} from '../src/lib/analytics/service.js';
import { generateAnalyticsExcelBuffer } from '../src/lib/analytics/excel.js';
import { createAgent } from '../src/lib/agents/service.js';
import { createDailyReport } from '../src/lib/reports/service.js';
import { createAndProcessImportBatch } from '../src/lib/imports/service.js';
import { hashPassword } from '../src/lib/auth/password.js';
import { initializeAllStores } from '../src/lib/storage/json-store.js';
import { createRepositories } from '../src/lib/storage/repositories.js';
import { ROLES } from '../src/lib/config.js';

async function setupEnv() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-analytics-'));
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
    username: 'mgr_an',
    passwordHash: await hashPassword('ManagerPass#123'),
    role: ROLES.MANAGER,
    status: 'active',
  });
  const agent1 = await createAgent(
    { name: 'سارا احمدی', username: 'sara_an', password: 'AgentPassword#1', confirmPassword: 'AgentPassword#1' },
    manager.id,
    env
  );
  const agent2 = await createAgent(
    { name: 'علی کریمی', username: 'ali_an', password: 'AgentPassword#2', confirmPassword: 'AgentPassword#2' },
    manager.id,
    env
  );
  const agent3 = await createAgent(
    { name: 'مریم نوری', username: 'maryam_an', password: 'AgentPassword#3', confirmPassword: 'AgentPassword#3' },
    manager.id,
    env
  );
  return { env, manager, agent1, agent2, agent3 };
}

test('Phase 4: KPI aggregation, sales averages, follow-ups null honesty, and unapproved drafts exclusion', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-20',
        totalCalls: 40,
        totalCallDurationSeconds: 3600,
        presentations: 10,
        sales: [{ amountToman: 6000000 }, { amountToman: 4000000 }],
        followUps: 8,
        completedFollowUps: 5,
        pendingFollowUps: 3,
      },
      manager.id,
      env
    );

    // Add an UNAPPROVED import draft in the same range — must NOT be included in analytics!
    await createAndProcessImportBatch(
      {
        text: `کارشناس: sara_an\nتاریخ: 2026-12-21\nتماس: 999\nمدت مکالمه: 60 دقیقه\nمعرفی: 100\nفروش:\n- 99,000,000 تومان`,
      },
      manager.id,
      env
    );

    const analytics = await getAnalyticsReport(
      { period: 'custom', dateFrom: '2026-12-20', dateTo: '2026-12-25' },
      env
    );

    assert.equal(analytics.kpis.totalSalesAmountToman, 10000000);
    assert.equal(analytics.kpis.totalSalesCount, 2);
    assert.equal(analytics.kpis.averageSaleAmountToman, 5000000);
    assert.equal(analytics.kpis.totalCalls, 40);
    assert.equal(analytics.kpis.totalCallDurationSeconds, 3600);
    assert.equal(analytics.kpis.totalPresentations, 10);
    assert.equal(analytics.kpis.totalFollowUps, 8);
    assert.equal(analytics.kpis.totalCompletedFollowUps, 5);
    assert.equal(analytics.kpis.totalPendingFollowUps, 3);
    assert.equal(analytics.kpis.activeReportingDays, 1);

    // Verify drafts with null follow-ups stay null when no report records follow-ups
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-22',
        totalCalls: 10,
        totalCallDurationSeconds: 600,
        presentations: 2,
        sales: [],
        followUps: null,
        completedFollowUps: null,
        pendingFollowUps: null,
      },
      manager.id,
      env
    );
    const nullDay = await getAnalyticsReport(
      { period: 'custom', dateFrom: '2026-12-22', dateTo: '2026-12-22' },
      env
    );
    assert.strictEqual(nullDay.kpis.totalFollowUps, null);
    assert.strictEqual(nullDay.kpis.totalCompletedFollowUps, null);
    assert.strictEqual(nullDay.kpis.totalPendingFollowUps, null);
  } finally {
    await env.cleanup();
  }
});

test('Phase 4: Conversion rates handle zero denominators without NaN or Infinity', () => {
  const normal = computeConversionRates({ totalCalls: 40, totalPresentations: 10, totalSalesCount: 2 });
  assert.equal(normal.callsToPresentations, 25);
  assert.equal(normal.presentationsToSales, 20);
  assert.equal(normal.callsToSales, 5);

  const zeros = computeConversionRates({ totalCalls: 0, totalPresentations: 0, totalSalesCount: 0 });
  assert.strictEqual(zeros.callsToPresentations, null);
  assert.strictEqual(zeros.presentationsToSales, null);
  assert.strictEqual(zeros.callsToSales, null);

  assert.strictEqual(safeAverage(100, 0), null);
  assert.strictEqual(computePercentChange(10, 0), null);
  assert.equal(computePercentChange(150, 100), 50);
  assert.equal(computePercentChange(50, 100), -50);
});

test('Phase 4: Date ranges, adaptive chart intervals, fair agent comparison, and period comparison', async () => {
  const { env, manager, agent1, agent2, agent3 } = await setupEnv();
  try {
    // Adaptive chart intervals
    assert.equal(chooseChartInterval('2026-12-01', '2026-12-15'), 'daily');
    assert.equal(chooseChartInterval('2026-10-01', '2026-12-15'), 'weekly');
    assert.equal(chooseChartInterval('2026-01-01', '2026-12-25'), 'monthly');

    const weeklyRange = resolveDateRange({ period: 'weekly', dateTo: '2026-12-25' });
    assert.equal(weeklyRange.dateFrom, '2026-12-19');
    assert.equal(weeklyRange.dateTo, '2026-12-25');

    // Agent 1 reports 1 day with 10M; Agent 2 reports 4 days with 5M/day (20M total)
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-20',
        totalCalls: 20,
        totalCallDurationSeconds: 1800,
        presentations: 4,
        sales: [{ amountToman: 10000000 }],
      },
      manager.id,
      env
    );

    for (const day of ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']) {
      await createDailyReport(
        {
          agentId: agent2.id,
          reportDate: day,
          totalCalls: 25,
          totalCallDurationSeconds: 2000,
          presentations: 5,
          sales: [{ amountToman: 5000000 }],
        },
        manager.id,
        env
      );
    }

    // Rank by TOTAL sales => Agent 2 first (20M vs 10M)
    const byTotal = await getAnalyticsReport(
      { period: 'custom', dateFrom: '2026-12-20', dateTo: '2026-12-25', rankBy: 'totalSalesAmountToman' },
      env
    );
    assert.equal(byTotal.agentComparison.rows[0].agentId, agent2.id);
    assert.equal(byTotal.agentComparison.rows[2].agentId, agent3.id);
    assert.strictEqual(byTotal.agentComparison.rows[2].rank, null);
    assert.ok(byTotal.agentComparison.insufficientDataWarning);

    // Rank by AVG DAILY sales => Agent 1 first (10M/day vs 5M/day)
    const byDailyAvg = await getAnalyticsReport(
      { period: 'custom', dateFrom: '2026-12-20', dateTo: '2026-12-25', rankBy: 'avgDailySalesAmountToman' },
      env
    );
    assert.equal(byDailyAvg.agentComparison.rows[0].agentId, agent1.id);
    assert.equal(byDailyAvg.agentComparison.rows[0].avgDailySalesAmountToman, 10000000);
    assert.equal(byDailyAvg.agentComparison.rows[1].avgDailySalesAmountToman, 5000000);

    // Previous period has NO data => hasPreviousData=false, percent change=null
    assert.equal(byDailyAvg.periodComparison.hasPreviousData, false);
    assert.strictEqual(byDailyAvg.periodComparison.metrics.salesAmountToman.percent, null);

    // Add previous period data and compare explicitly
    await createDailyReport(
      {
        agentId: agent2.id,
        reportDate: '2026-12-10',
        totalCalls: 50,
        totalCallDurationSeconds: 4000,
        presentations: 10,
        sales: [{ amountToman: 15000000 }],
      },
      manager.id,
      env
    );
    const compared = await getAnalyticsReport(
      {
        period: 'custom',
        dateFrom: '2026-12-20',
        dateTo: '2026-12-25',
        compareFrom: '2026-12-10',
        compareTo: '2026-12-15',
      },
      env
    );
    assert.equal(compared.periodComparison.hasPreviousData, true);
    assert.equal(compared.periodComparison.metrics.salesAmountToman.absolute, 15000000);
    assert.equal(compared.periodComparison.metrics.salesAmountToman.percent, 100);

    // Agent own analytics never leaks other agents
    const ownAgent1 = await getAgentOwnAnalytics(
      agent1.id,
      { period: 'custom', dateFrom: '2026-12-20', dateTo: '2026-12-25' },
      env
    );
    assert.equal(ownAgent1.kpis.totalSalesAmountToman, 10000000);
    assert.equal('agentComparison' in ownAgent1, false);
    assert.equal('agents' in ownAgent1, false);
  } finally {
    await env.cleanup();
  }
});

test('Phase 4: Excel export generates valid RTL XLSX with 3 sheets, numeric Toman amounts, and no PII/drafts', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-24',
        totalCalls: 30,
        totalCallDurationSeconds: 3000,
        presentations: 6,
        sales: [{ amountToman: 6000000 }, { amountToman: 4000000 }],
        notes: 'گزارش رسمی تأییدشده',
      },
      manager.id,
      env
    );

    const analytics = await getAnalyticsReport(
      { period: 'custom', dateFrom: '2026-12-20', dateTo: '2026-12-25' },
      env
    );
    const buffer = await generateAnalyticsExcelBuffer(analytics);
    assert.ok(Buffer.isBuffer(buffer) && buffer.length > 1000);

    // Parse generated XLSX back with ExcelJS to verify structure & numeric types
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer);

    const sheetNames = wb.worksheets.map((ws) => ws.name);
    assert.deepEqual(sheetNames, ['خلاصه عملکرد', 'عملکرد کارشناسان', 'گزارش‌های روزانه']);

    // Verify RTL views enabled
    assert.equal(wb.getWorksheet('خلاصه عملکرد').views[0].rightToLeft, true);

    // Verify Summary sheet numeric total sales = 10000000 (number, not text!)
    const summarySheet = wb.getWorksheet('خلاصه عملکرد');
    assert.equal(summarySheet.getCell('B6').value, 10000000);
    assert.equal(typeof summarySheet.getCell('B6').value, 'number');

    // Verify Daily Reports sheet numeric total = 10000000
    const reportsSheet = wb.getWorksheet('گزارش‌های روزانه');
    assert.equal(reportsSheet.getCell('H4').value, 10000000);
    assert.equal(typeof reportsSheet.getCell('H4').value, 'number');
    assert.ok(!JSON.stringify(reportsSheet.getSheetValues()).includes('passwordHash'));
    assert.ok(!JSON.stringify(reportsSheet.getSheetValues()).includes('scrypt$'));
  } finally {
    await env.cleanup();
  }
});
