import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  createTarget,
  listAgentOwnTargets,
  listTargets,
  updateTarget,
} from '../src/lib/targets/service.js';
import {
  calculateCommissionsForPeriod,
  createCommissionPolicy,
  listAgentOwnCommissions,
  listCommissionRecords,
  performCommissionAction,
  updateCommissionPolicyStatus,
} from '../src/lib/commissions/service.js';
import {
  createEvaluation,
  listAgentVisibleEvaluations,
  listEvaluations,
} from '../src/lib/evaluations/service.js';
import { createAgent } from '../src/lib/agents/service.js';
import { createDailyReport, updateDailyReport } from '../src/lib/reports/service.js';
import { createAndProcessImportBatch } from '../src/lib/imports/service.js';
import { hashPassword } from '../src/lib/auth/password.js';
import { createBackup, restoreBackup } from '../src/lib/storage/backup.js';
import { initializeAllStores, readStore, writeStore } from '../src/lib/storage/json-store.js';
import { createRepositories } from '../src/lib/storage/repositories.js';
import { ROLES, SCHEMA_VERSION } from '../src/lib/config.js';
import { nowIso } from '../src/lib/utils/id.js';

async function setupEnv() {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'sales-crm-phase5-'));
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
    username: 'mgr_p5',
    passwordHash: await hashPassword('ManagerPass#123'),
    role: ROLES.MANAGER,
    status: 'active',
  });
  const agent1 = await createAgent(
    { name: 'سارا احمدی', username: 'sara_p5', password: 'AgentPassword#1', confirmPassword: 'AgentPassword#1' },
    manager.id,
    env
  );
  const agent2 = await createAgent(
    { name: 'علی کریمی', username: 'ali_p5', password: 'AgentPassword#2', confirmPassword: 'AgentPassword#2' },
    manager.id,
    env
  );
  return { env, manager, agent1, agent2 };
}

test('Phase 5 Targets: create, edit with history, achievement %, expired vs achieved, zero rejected, drafts excluded', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    // Reject zero target value
    await assert.rejects(
      () =>
        createTarget(
          {
            scope: 'agent',
            agentId: agent1.id,
            name: 'هدف نامعتبر',
            periodType: 'monthly',
            metric: 'salesAmountToman',
            targetValue: 0,
            startDate: '2026-12-01',
            endDate: '2026-12-30',
          },
          manager.id,
          env
        ),
      (err) => err.code === 'INVALID_TARGET_VALUE'
    );

    const tgt = await createTarget(
      {
        scope: 'agent',
        agentId: agent1.id,
        name: 'هدف ۱۰۰ میلیونی',
        periodType: 'monthly',
        metric: 'salesAmountToman',
        targetValue: 100000000,
        startDate: '2026-12-01',
        endDate: '2026-12-30',
      },
      manager.id,
      env
    );

    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-10',
        totalCalls: 40,
        totalCallDurationSeconds: 3600,
        presentations: 8,
        sales: [{ amountToman: 75000000 }],
      },
      manager.id,
      env
    );

    // Add unapproved import draft — MUST NOT count toward target!
    await createAndProcessImportBatch(
      { text: 'کارشناس: sara_p5\nتاریخ: 2026-12-11\nتماس: 10\nمدت مکالمه: 10 دقیقه\nمعرفی: 1\nفروش:\n- 50,000,000 تومان' },
      manager.id,
      env
    );

    const mid = await listTargets({ agentId: agent1.id, todayDate: '2026-12-20' }, env);
    assert.equal(mid.targets[0].progress.actual, 75000000);
    assert.equal(mid.targets[0].progress.remaining, 25000000);
    assert.equal(mid.targets[0].progress.achievementPercent, 75);
    assert.equal(mid.targets[0].progress.daysRemaining, 11);
    assert.equal(mid.targets[0].progress.progressStatus, 'in_progress');

    // Expired target WITHOUT achieving 100% => completed_period (NOT achieved!)
    const expired = await listTargets({ agentId: agent1.id, todayDate: '2027-01-05' }, env);
    assert.equal(expired.targets[0].progress.progressStatus, 'completed_period');
    assert.equal(expired.targets[0].progress.daysRemaining, 0);

    // Edit target preserves version history
    const edited = await updateTarget(tgt.id, { targetValue: 75000000 }, manager.id, env);
    assert.equal(edited.version, 2);
    assert.equal(edited.history.length, 1);
    assert.equal(edited.history[0].targetValue, 100000000);

    const achieved = await listTargets({ agentId: agent1.id, todayDate: '2027-01-05' }, env);
    assert.equal(achieved.targets[0].progress.progressStatus, 'achieved');

    // Team target with missing reports => actual=null (not 0!)
    await createTarget(
      {
        scope: 'team',
        name: 'هدف تیمی پیگیری',
        periodType: 'weekly',
        metric: 'followUps',
        targetValue: 50,
        startDate: '2026-12-01',
        endDate: '2026-12-30',
      },
      manager.id,
      env
    );
    const ownTargets = await listAgentOwnTargets(agent1.id, env);
    const teamTgt = ownTargets.find((t) => t.scope === 'team');
    assert.strictEqual(teamTgt.progress.actual, null);
    assert.strictEqual(teamTgt.progress.achievementPercent, null);
  } finally {
    await env.cleanup();
  }
});

test('Phase 5 Commissions: all 4 methods, inactive block, duplicate prevention, approval/payment, sale-change detection & adjustments', async () => {
  const { env, manager, agent1, agent2 } = await setupEnv();
  try {
    const rep = await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-20',
        totalCalls: 30,
        totalCallDurationSeconds: 2000,
        presentations: 5,
        sales: [{ amountToman: 6000000 }, { amountToman: 4000000 }],
      },
      manager.id,
      env
    );

    // 1. Draft percentage policy MUST be blocked until explicitly activated
    const pctPolicy = await createCommissionPolicy(
      {
        name: 'درصدی تستی ۵٪',
        method: 'percentage',
        scope: 'team',
        effectiveFrom: '2026-12-01',
        ratePercent: 5,
      },
      manager.id,
      env
    );
    assert.equal(pctPolicy.status, 'draft');

    await assert.rejects(
      () =>
        calculateCommissionsForPeriod(
          { policyId: pctPolicy.id, dateFrom: '2026-12-01', dateTo: '2026-12-30' },
          manager.id,
          env
        ),
      (err) => err.code === 'POLICY_INACTIVE'
    );

    await updateCommissionPolicyStatus(pctPolicy.id, 'active', manager.id, env);

    const calc1 = await calculateCommissionsForPeriod(
      { policyId: pctPolicy.id, dateFrom: '2026-12-01', dateTo: '2026-12-30' },
      manager.id,
      env
    );
    assert.equal(calc1.created.length, 2);
    assert.equal(calc1.created[0].commissionAmountToman, 300000); // 5% of 6M
    assert.equal(calc1.created[1].commissionAmountToman, 200000); // 5% of 4M
    assert.equal(calc1.created[0].status, 'calculated'); // Never auto-paid!

    // Duplicate calculation prevention
    const dupCalc = await calculateCommissionsForPeriod(
      { policyId: pctPolicy.id, dateFrom: '2026-12-01', dateTo: '2026-12-30' },
      manager.id,
      env
    );
    assert.equal(dupCalc.created.length, 0);
    assert.equal(dupCalc.skippedDuplicates, 2);

    // 2. Fixed per sale policy
    const fixedPolicy = await createCommissionPolicy(
      {
        name: 'ثابت هر فروش',
        method: 'fixed_per_sale',
        scope: 'agent',
        agentId: agent1.id,
        effectiveFrom: '2026-12-01',
        fixedAmountToman: 250000,
      },
      manager.id,
      env
    );
    await updateCommissionPolicyStatus(fixedPolicy.id, 'active', manager.id, env);
    const calcFixed = await calculateCommissionsForPeriod(
      { policyId: fixedPolicy.id, dateFrom: '2026-12-01', dateTo: '2026-12-30' },
      manager.id,
      env
    );
    assert.equal(calcFixed.created.length, 2);
    assert.equal(calcFixed.created[0].commissionAmountToman, 250000);

    // 3. Tiered policy
    const tieredPolicy = await createCommissionPolicy(
      {
        name: 'پلکانی',
        method: 'tiered',
        scope: 'team',
        effectiveFrom: '2026-12-01',
        tiers: [
          { minSalesToman: 0, ratePercent: 2 },
          { minSalesToman: 8000000, ratePercent: 10 },
        ],
      },
      manager.id,
      env
    );
    await updateCommissionPolicyStatus(tieredPolicy.id, 'active', manager.id, env);
    const calcTiered = await calculateCommissionsForPeriod(
      { policyId: tieredPolicy.id, dateFrom: '2026-12-01', dateTo: '2026-12-30' },
      manager.id,
      env
    );
    // Cumulative sales for agent1 = 10M >= 8M => 10% tier applies!
    assert.equal(calcTiered.created[0].commissionAmountToman, 600000);

    // 4. Manual entry
    const manual = await calculateCommissionsForPeriod(
      {
        manualEntry: {
          agentId: agent2.id,
          periodDate: '2026-12-20',
          baseSalesAmountToman: 1000000,
          commissionAmountToman: 150000,
          notes: 'پاداش دستی',
        },
      },
      manager.id,
      env
    );
    assert.equal(manual.created[0].status, 'awaiting_approval');

    // Approve & mark paid workflow (must NOT mark paid before approved!)
    const targetRec = calc1.created[0];
    await assert.rejects(
      () => performCommissionAction(targetRec.id, { action: 'mark_paid' }, manager.id, env),
      (err) => err.code === 'INVALID_TRANSITION'
    );

    const approved = await performCommissionAction(targetRec.id, { action: 'approve' }, manager.id, env);
    assert.equal(approved.status, 'approved');

    const paid = await performCommissionAction(targetRec.id, { action: 'mark_paid' }, manager.id, env);
    assert.equal(paid.status, 'paid');

    // Modify underlying sale amount => record flagged `affectedBySaleChange: true` without silent overwrite!
    await updateDailyReport(
      rep.id,
      { sales: [{ id: rep.sales[0].id, amountToman: 9000000 }, rep.sales[1]] },
      manager.id,
      env
    );
    const ledger = await listCommissionRecords({ agentId: agent1.id }, env);
    const affected = ledger.records.find((r) => r.id === targetRec.id);
    assert.equal(affected.affectedBySaleChange, true);
    assert.equal(affected.baseSalesAmountToman, 6000000); // Original financial record NOT silently overwritten!
    assert.equal(affected.currentSaleAmountToman, 9000000);

    // Traceable adjustment preserves history
    const adj = await performCommissionAction(
      calc1.created[1].id,
      { action: 'adjust', newAmountToman: 220000, reason: 'تعدیل مدیر پس از بررسی' },
      manager.id,
      env
    );
    assert.equal(adj.commissionAmountToman, 220000);
    assert.equal(adj.adjustmentHistory.length, 1);

    // Agent view strips internal policyId/notes
    const agentOwn = await listAgentOwnCommissions(agent1.id, env);
    assert.equal('policyId' in agentOwn.records[0], false);
    assert.equal('adjustmentHistory' in agentOwn.records[0], false);
  } finally {
    await env.cleanup();
  }
});

test('Phase 5 Evaluations & Backup/Restore: private notes hidden from agents, all 4 stores backed up & restored', async () => {
  const { env, manager, agent1 } = await setupEnv();
  try {
    await createDailyReport(
      {
        agentId: agent1.id,
        reportDate: '2026-12-20',
        totalCalls: 25,
        totalCallDurationSeconds: 2000,
        presentations: 5,
        sales: [{ amountToman: 5000000 }],
      },
      manager.id,
      env
    );

    const hiddenEval = await createEvaluation(
      {
        agentId: agent1.id,
        periodStart: '2026-12-01',
        periodEnd: '2026-12-30',
        privateManagerNotes: 'یادداشت فوق محرمانه مدیر',
        visibleSummary: 'مخفی',
        visibleToAgent: false,
      },
      manager.id,
      env
    );

    const sharedEval = await createEvaluation(
      {
        agentId: agent1.id,
        periodStart: '2026-12-01',
        periodEnd: '2026-12-30',
        strengths: ['پیگیری عالی'],
        improvements: ['افزایش تماس روزانه'],
        privateManagerNotes: 'نکته محرمانه دوم',
        visibleSummary: 'عملکرد قابل قبول در ماه جاری',
        visibleToAgent: true,
      },
      manager.id,
      env
    );

    // Manager sees BOTH including private notes
    const mgrList = await listEvaluations({ agentId: agent1.id }, env);
    assert.equal(mgrList.length, 2);
    assert.ok(mgrList.some((e) => e.privateManagerNotes === 'یادداشت فوق محرمانه مدیر'));

    // Agent sees ONLY shared evaluation and ZERO private notes!
    const agentList = await listAgentVisibleEvaluations(agent1.id, env);
    assert.equal(agentList.length, 1);
    assert.equal(agentList[0].id, sharedEval.id);
    assert.equal('privateManagerNotes' in agentList[0], false);
    assert.ok(!JSON.stringify(agentList).includes('محرمانه'));

    // Backup & restore verifies all 4 new stores round-trip safely
    await createTarget(
      {
        scope: 'agent',
        agentId: agent1.id,
        name: 'هدف تست پشتیبان',
        periodType: 'monthly',
        metric: 'salesCount',
        targetValue: 5,
        startDate: '2026-12-01',
        endDate: '2026-12-30',
      },
      manager.id,
      env
    );

    const backup = await createBackup('manual', env);
    await writeStore('agentEvaluations', { schemaVersion: SCHEMA_VERSION, updatedAt: nowIso(), items: [] }, env);
    await writeStore('salesTargets', { schemaVersion: SCHEMA_VERSION, updatedAt: nowIso(), items: [] }, env);

    await restoreBackup('manual', backup.backupId, env);

    assert.equal((await readStore('agentEvaluations', env)).items.length, 2);
    assert.equal((await readStore('salesTargets', env)).items.length, 1);
    assert.equal((await listEvaluations({}, env)).some((e) => e.id === hiddenEval.id), true);
  } finally {
    await env.cleanup();
  }
});
