import { ROLES } from '../config.js';
import { getAnalyticsReport } from '../analytics/service.js';
import { listTargets } from '../targets/service.js';
import { appendAuditLog, mutateStore, readStore } from '../storage/json-store.js';
import { sanitizeUser } from '../storage/validators.js';
import { isValidDateOnly, compareDateOnly } from '../utils/date.js';
import { AppError } from '../utils/errors.js';
import { generateId, nowIso } from '../utils/id.js';

function computeSalesConsistency(dailyReports) {
  if (dailyReports.length <= 1) {
    return { reportingDays: dailyReports.length, label: 'داده کافی نیست', avgDailySalesToman: dailyReports[0]?.salesAmountToman ?? null };
  }
  const values = dailyReports.map((r) => r.salesAmountToman || 0);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  if (mean === 0) {
    return { reportingDays: dailyReports.length, label: 'بدون فروش در بازه', avgDailySalesToman: 0 };
  }
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  const cv = Math.sqrt(variance) / mean;
  return {
    reportingDays: dailyReports.length,
    avgDailySalesToman: Math.round(mean),
    coefficientOfVariation: Math.round(cv * 100) / 100,
    label: cv <= 0.4 ? 'ثابت و پایدار' : cv <= 0.8 ? 'نوسان متوسط' : 'نوسان بالا',
  };
}

export async function buildEvaluationSnapshot({ agentId, periodStart, periodEnd }, options = {}) {
  const analytics = await getAnalyticsReport(
    {
      period: 'custom',
      dateFrom: periodStart,
      dateTo: periodEnd,
      agentId,
      includePrevious: false,
    },
    options
  );

  const targetsData = await listTargets(
    {
      agentId,
      includeTeamForAgent: true,
      dateFrom: periodStart,
      dateTo: periodEnd,
      status: 'active',
    },
    options
  );

  const k = analytics.kpis;
  const avgDailySales = k.activeReportingDays > 0 ? Math.round(k.totalSalesAmountToman / k.activeReportingDays) : null;
  const consistency = computeSalesConsistency(analytics.dailyReports);

  return {
    sales: {
      totalSalesAmountToman: k.totalSalesAmountToman,
      totalSalesCount: k.totalSalesCount,
      averageSaleAmountToman: k.averageSaleAmountToman,
      avgDailySalesAmountToman: avgDailySales,
    },
    activity: {
      totalCalls: k.totalCalls,
      totalCallDurationSeconds: k.totalCallDurationSeconds,
      totalPresentations: k.totalPresentations,
      totalFollowUps: k.totalFollowUps,
      totalCompletedFollowUps: k.totalCompletedFollowUps,
    },
    conversion: k.conversionRates,
    consistency,
    targets: targetsData.targets.map((t) => ({
      id: t.id,
      name: t.name,
      metricLabel: t.metricLabel,
      targetValue: t.targetValue,
      unit: t.unit,
      actual: t.progress.actual,
      achievementPercent: t.progress.achievementPercent,
      progressStatus: t.progress.progressStatus,
    })),
  };
}

export async function listEvaluations(filters = {}, options = {}) {
  const [evalsStore, usersStore] = await Promise.all([
    readStore('agentEvaluations', options),
    readStore('users', options),
  ]);
  const usersMap = new Map(usersStore.items.map((u) => [u.id, sanitizeUser(u)]));

  return evalsStore.items
    .filter((ev) => {
      if (filters.agentId && filters.agentId !== 'all' && ev.agentId !== filters.agentId) return false;
      return true;
    })
    .map((ev) => {
      const agent = usersMap.get(ev.agentId);
      return {
        ...ev,
        agentName: agent ? agent.name : 'کارشناس نامشخص',
        agentUsername: agent ? agent.username : '',
      };
    })
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function createEvaluation(input, actorId, options = {}) {
  const agentId = String(input?.agentId || '').trim();
  const periodStart = String(input?.periodStart || '').trim();
  const periodEnd = String(input?.periodEnd || '').trim();

  if (!isValidDateOnly(periodStart) || !isValidDateOnly(periodEnd) || compareDateOnly(periodStart, periodEnd) > 0) {
    throw new AppError('INVALID_DATE_RANGE', 'Invalid evaluation period.', 400, 'بازه ارزیابی نامعتبر است.');
  }

  const usersStore = await readStore('users', options);
  if (!usersStore.items.some((u) => u.id === agentId && u.role === ROLES.AGENT)) {
    throw new AppError('AGENT_NOT_FOUND', 'Agent not found.', 404, 'کارشناس انتخاب‌شده یافت نشد.');
  }

  const metricsSnapshot = await buildEvaluationSnapshot({ agentId, periodStart, periodEnd }, options);
  const timestamp = nowIso();

  const record = {
    id: generateId('evl'),
    agentId,
    periodStart,
    periodEnd,
    metricsSnapshot,
    strengths: Array.isArray(input?.strengths) ? input.strengths.map((s) => String(s).trim()).filter(Boolean) : [],
    improvements: Array.isArray(input?.improvements) ? input.improvements.map((s) => String(s).trim()).filter(Boolean) : [],
    privateManagerNotes: typeof input?.privateManagerNotes === 'string' ? input.privateManagerNotes.trim() : '',
    visibleSummary: typeof input?.visibleSummary === 'string' ? input.visibleSummary.trim() : '',
    visibleToAgent: input?.visibleToAgent === true,
    createdAt: timestamp,
    updatedAt: timestamp,
    createdBy: actorId || null,
    updatedBy: actorId || null,
  };

  await mutateStore(
    'agentEvaluations',
    (store) => {
      store.items.push(record);
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'AGENT_EVALUATION_CREATED',
      entityType: 'agentEvaluation',
      entityId: record.id,
      details: {
        agentId: record.agentId,
        periodStart: record.periodStart,
        periodEnd: record.periodEnd,
        visibleToAgent: record.visibleToAgent,
      },
    },
    options
  );

  return record;
}

export async function updateEvaluation(evaluationId, patch, actorId, options = {}) {
  let updated = null;
  await mutateStore(
    'agentEvaluations',
    (store) => {
      const idx = store.items.findIndex((e) => e.id === evaluationId);
      if (idx < 0) {
        throw new AppError('EVALUATION_NOT_FOUND', 'Evaluation not found.', 404, 'ارزیابی موردنظر یافت نشد.');
      }
      const existing = store.items[idx];
      updated = {
        ...existing,
        strengths: Array.isArray(patch?.strengths)
          ? patch.strengths.map((s) => String(s).trim()).filter(Boolean)
          : existing.strengths,
        improvements: Array.isArray(patch?.improvements)
          ? patch.improvements.map((s) => String(s).trim()).filter(Boolean)
          : existing.improvements,
        privateManagerNotes:
          patch?.privateManagerNotes !== undefined
            ? String(patch.privateManagerNotes).trim()
            : existing.privateManagerNotes,
        visibleSummary:
          patch?.visibleSummary !== undefined
            ? String(patch.visibleSummary).trim()
            : existing.visibleSummary,
        visibleToAgent:
          patch?.visibleToAgent !== undefined
            ? patch.visibleToAgent === true
            : existing.visibleToAgent,
        updatedAt: nowIso(),
        updatedBy: actorId || null,
      };
      store.items[idx] = updated;
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'AGENT_EVALUATION_UPDATED',
      entityType: 'agentEvaluation',
      entityId: updated.id,
      details: { agentId: updated.agentId, visibleToAgent: updated.visibleToAgent },
    },
    options
  );

  return updated;
}

export async function listAgentVisibleEvaluations(agentUserId, options = {}) {
  const store = await readStore('agentEvaluations', options);
  // STRICT PRIVACY: ONLY return evaluations marked visibleToAgent AND strip privateManagerNotes completely!
  return store.items
    .filter((ev) => ev.agentId === agentUserId && ev.visibleToAgent === true)
    .map((ev) => ({
      id: ev.id,
      periodStart: ev.periodStart,
      periodEnd: ev.periodEnd,
      visibleSummary: ev.visibleSummary,
      strengths: ev.strengths,
      improvements: ev.improvements,
      metricsSnapshot: ev.metricsSnapshot,
      updatedAt: ev.updatedAt,
    }))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
