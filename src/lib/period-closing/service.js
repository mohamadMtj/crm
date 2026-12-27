import crypto from 'node:crypto';
import { ROLES } from '../config.js';
import {
  aggregateKpis,
  safeAverage,
  safePercentage,
} from '../analytics/service.js';
import { computeTargetProgress, TARGET_METRICS } from '../targets/service.js';
import { appendAuditLog, mutateStore, readStore } from '../storage/json-store.js';
import { sanitizeUser } from '../storage/validators.js';
import {
  DEFAULT_TIMEZONE,
  addDaysToDateOnly,
  compareDateOnly,
  formatPersianDateOnly,
  getTodayInTimezone,
  isValidDateOnly,
} from '../utils/date.js';
import { AppError } from '../utils/errors.js';
import { generateId, nowIso } from '../utils/id.js';

export const CURRENT_INTEGRITY_VERSION = 2;

function canonicalJson(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

function buildIntegrityPayloadV1(archive) {
  return {
    id: archive.id,
    periodNumber: archive.periodNumber,
    startDate: archive.startDate,
    endDate: archive.endDate,
    nextPeriodStartDate: archive.nextPeriodStartDate,
    closedAt: archive.closedAt,
    closedBy: archive.closedBy,
    teamTotals: archive.teamTotals,
    financialSummary: archive.financialSummary,
    targetsSummary: archive.targetsSummary,
    evaluationsCount: archive.evaluationsCount,
    agentsSnapshot: archive.agentsSnapshot,
    rankingMethod: archive.rankingMethod,
    reportIds: [...(archive.reportIds || [])].sort(),
  };
}

function buildIntegrityPayloadV2(archive) {
  return {
    integrityVersion: 2,
    id: archive.id,
    periodNumber: archive.periodNumber,
    periodLabel: archive.periodLabel ?? '',
    startDate: archive.startDate,
    endDate: archive.endDate,
    nextPeriodStartDate: archive.nextPeriodStartDate,
    closedAt: archive.closedAt,
    closedBy: archive.closedBy,
    closedByName: archive.closedByName ?? '',
    notes: archive.notes ?? '',
    teamTotals: archive.teamTotals,
    financialSummary: archive.financialSummary,
    targetsSummary: archive.targetsSummary,
    evaluationsCount: archive.evaluationsCount,
    agentsSnapshot: archive.agentsSnapshot,
    rankingMethod: archive.rankingMethod,
    reportIds: [...(archive.reportIds || [])].sort(),
    createdAt: archive.createdAt,
  };
}

/**
 * Computes a deterministic canonical SHA-256 digest for an archive snapshot.
 * Note: Storing an unkeyed SHA-256 hash alongside the JSON record detects
 * accidental corruption and naive edits, NOT deliberate tampering by an actor
 * with write access to data/monthly-sales-archives.json.
 */
export function computeArchiveIntegrityHash(archive, version = archive?.integrityVersion ?? CURRENT_INTEGRITY_VERSION) {
  const payload =
    version === 1
      ? buildIntegrityPayloadV1(archive)
      : version === 2
      ? buildIntegrityPayloadV2(archive)
      : null;

  if (!payload) {
    throw new AppError(
      'UNSUPPORTED_INTEGRITY_VERSION',
      `Unsupported archive integrityVersion: ${version}`,
      400,
      'نسخه هش اصالت آرشیو پشتیبانی نمی‌شود.'
    );
  }

  return crypto.createHash('sha256').update(canonicalJson(payload), 'utf8').digest('hex');
}

export function verifyArchiveIntegrity(archive) {
  if (!archive || typeof archive.integrityHash !== 'string') {
    return { valid: false, version: null, expected: null, actual: null };
  }
  const version = archive.integrityVersion === undefined ? 1 : archive.integrityVersion;
  if (version !== 1 && version !== 2) {
    return { valid: false, version, expected: archive.integrityHash, actual: null };
  }
  const actual = computeArchiveIntegrityHash(archive, version);
  return {
    valid: actual === archive.integrityHash,
    version,
    expected: archive.integrityHash,
    actual,
  };
}

export function findClosedArchiveInList(dateStr, archives = []) {
  if (!dateStr || !Array.isArray(archives) || archives.length === 0) return null;
  for (const arc of archives) {
    if (
      compareDateOnly(dateStr, arc.startDate) >= 0 &&
      compareDateOnly(dateStr, arc.endDate) <= 0
    ) {
      return arc;
    }
  }
  // Any date on or before the latest archive's endDate is also treated as locked
  // so no backdated report can slip into gaps before/between closed periods.
  const latestEnd = archives.reduce(
    (max, arc) => (!max || compareDateOnly(arc.endDate, max) > 0 ? arc.endDate : max),
    null
  );
  if (latestEnd && compareDateOnly(dateStr, latestEnd) <= 0) {
    return archives.find((a) => a.endDate === latestEnd) || archives[0];
  }
  return null;
}

export function computeBoundaryFromArchives(archives = []) {
  if (!Array.isArray(archives) || archives.length === 0) {
    return {
      hasArchives: false,
      archiveCount: 0,
      latestArchive: null,
      lastClosedDate: null,
      activePeriodStartDate: null,
      nextPeriodNumber: 1,
    };
  }
  const sorted = [...archives].sort((a, b) => compareDateOnly(b.endDate, a.endDate));
  const latest = sorted[0];
  const maxPeriodNumber = archives.reduce(
    (max, a) => (Number(a.periodNumber) > max ? Number(a.periodNumber) : max),
    0
  );
  return {
    hasArchives: true,
    archiveCount: archives.length,
    latestArchive: {
      id: latest.id,
      periodNumber: latest.periodNumber,
      periodLabel: latest.periodLabel,
      startDate: latest.startDate,
      endDate: latest.endDate,
      nextPeriodStartDate: latest.nextPeriodStartDate,
      closedAt: latest.closedAt,
    },
    lastClosedDate: latest.endDate,
    activePeriodStartDate: latest.nextPeriodStartDate,
    nextPeriodNumber: maxPeriodNumber + 1,
  };
}

export async function getActivePeriodBoundary(options = {}) {
  const store = await readStore('monthlySalesArchives', options);
  return computeBoundaryFromArchives(store.items);
}

export async function findClosedArchiveForDate(dateStr, options = {}) {
  if (!isValidDateOnly(dateStr)) return null;
  const store = await readStore('monthlySalesArchives', options);
  return findClosedArchiveInList(dateStr, store.items);
}

function normalizeReportForArchive(report) {
  const hasSalesArray = Array.isArray(report.sales);
  const salesCount = hasSalesArray ? report.sales.length : Number(report.salesCount || 0);
  const salesAmountToman = hasSalesArray
    ? report.sales.reduce((sum, s) => sum + (Number(s.amountToman) || 0), 0)
    : Number(report.salesAmountToman || 0);

  return {
    id: report.id,
    agentId: report.agentId,
    reportDate: report.reportDate,
    totalCalls: Number(report.totalCalls || 0),
    totalCallDurationSeconds: Number(report.totalCallDurationSeconds || 0),
    presentations: Number(report.presentations || 0),
    sales: hasSalesArray ? report.sales : [],
    salesCount,
    salesAmountToman,
    followUps: typeof report.followUps === 'number' ? report.followUps : null,
    completedFollowUps: typeof report.completedFollowUps === 'number' ? report.completedFollowUps : null,
    pendingFollowUps: typeof report.pendingFollowUps === 'number' ? report.pendingFollowUps : null,
    notes: report.notes || '',
  };
}

function computePeriodStartDate(endDate, boundary, allReports) {
  if (boundary.hasArchives && boundary.activePeriodStartDate) {
    return boundary.activePeriodStartDate;
  }
  const onOrBeforeEnd = allReports
    .filter((r) => compareDateOnly(r.reportDate, endDate) <= 0)
    .sort((a, b) => compareDateOnly(a.reportDate, b.reportDate));
  if (onOrBeforeEnd.length > 0) {
    return onOrBeforeEnd[0].reportDate;
  }
  return `${endDate.slice(0, 7)}-01`;
}

function buildPeriodLabel(startDate, endDate, timeZone) {
  return `${formatPersianDateOnly(startDate, timeZone)} تا ${formatPersianDateOnly(endDate, timeZone)}`;
}

function buildFinancialSummary(commissionRecordsInPeriod) {
  const summary = {
    commissionRecordCount: 0,
    calculatedCommissionToman: 0,
    awaitingApprovalCommissionToman: 0,
    approvedCommissionToman: 0,
    paidCommissionToman: 0,
    outstandingApprovedToman: 0,
    cancelledCommissionCount: 0,
  };

  for (const rec of commissionRecordsInPeriod) {
    if (rec.status === 'cancelled') {
      summary.cancelledCommissionCount += 1;
      continue;
    }
    summary.commissionRecordCount += 1;
    const amt = Number(rec.commissionAmountToman || 0);
    if (rec.status === 'calculated') summary.calculatedCommissionToman += amt;
    if (rec.status === 'awaiting_approval') summary.awaitingApprovalCommissionToman += amt;
    if (rec.status === 'approved') {
      summary.approvedCommissionToman += amt;
      summary.outstandingApprovedToman += amt;
    }
    if (rec.status === 'paid') {
      summary.approvedCommissionToman += amt;
      summary.paidCommissionToman += amt;
    }
  }

  return summary;
}

function buildAgentCommissionBreakdown(agentId, commissionRecordsInPeriod) {
  const breakdown = {
    calculatedToman: 0,
    awaitingApprovalToman: 0,
    approvedToman: 0,
    paidToman: 0,
  };

  for (const rec of commissionRecordsInPeriod) {
    if (rec.agentId !== agentId || rec.status === 'cancelled') continue;
    const amt = Number(rec.commissionAmountToman || 0);
    if (rec.status === 'calculated') breakdown.calculatedToman += amt;
    if (rec.status === 'awaiting_approval') breakdown.awaitingApprovalToman += amt;
    if (rec.status === 'approved') breakdown.approvedToman += amt;
    if (rec.status === 'paid') {
      breakdown.approvedToman += amt;
      breakdown.paidToman += amt;
    }
  }

  return breakdown;
}

function buildSnapshotPayload({
  endDate,
  archives,
  allReportsRaw,
  allUsersRaw,
  allCommissionsRaw,
  allTargetsRaw,
  allEvaluationsRaw,
  allDraftsRaw,
  timeZone,
}) {
  const boundary = computeBoundaryFromArchives(archives);
  const startDate = computePeriodStartDate(endDate, boundary, allReportsRaw);

  let canClose = true;
  let blockerCode = null;
  let blockerReason = null;

  if (boundary.hasArchives && compareDateOnly(endDate, boundary.lastClosedDate) <= 0) {
    canClose = false;
    blockerCode = 'PERIOD_ALREADY_CLOSED';
    blockerReason = `تاریخ پایان (${formatPersianDateOnly(endDate, timeZone)}) قبلاً بسته شده است. تاریخ پایان دوره جدید باید بعد از ${formatPersianDateOnly(boundary.lastClosedDate, timeZone)} (از ${formatPersianDateOnly(boundary.activePeriodStartDate, timeZone)} به بعد) باشد.`;
  } else if (compareDateOnly(startDate, endDate) > 0) {
    canClose = false;
    blockerCode = 'INVALID_PERIOD_RANGE';
    blockerReason = `تاریخ شروع دوره (${formatPersianDateOnly(startDate, timeZone)}) از تاریخ پایان (${formatPersianDateOnly(endDate, timeZone)}) بزرگ‌تر است.`;
  }

  const allAgents = allUsersRaw
    .filter((u) => u.role === ROLES.AGENT)
    .map(sanitizeUser);

  const normalizedReports = allReportsRaw.map(normalizeReportForArchive);
  const periodReports = canClose
    ? normalizedReports.filter(
        (r) =>
          compareDateOnly(r.reportDate, startDate) >= 0 &&
          compareDateOnly(r.reportDate, endDate) <= 0
      )
    : [];

  const futureReportsCount = normalizedReports.filter(
    (r) => compareDateOnly(r.reportDate, endDate) > 0
  ).length;

  const pendingDraftsCount = (allDraftsRaw || []).filter((d) => {
    if (d.status === 'approved' || d.status === 'rejected') return false;
    const dt = d.extractedData?.reportDate;
    if (!dt || !isValidDateOnly(dt)) return true;
    return compareDateOnly(dt, startDate) >= 0 && compareDateOnly(dt, endDate) <= 0;
  }).length;

  const kpis = aggregateKpis(periodReports);
  const commissionsInPeriod = canClose
    ? (allCommissionsRaw || []).filter(
        (rec) =>
          compareDateOnly(rec.periodDate, startDate) >= 0 &&
          compareDateOnly(rec.periodDate, endDate) <= 0
      )
    : [];

  const financialSummary = buildFinancialSummary(commissionsInPeriod);

  const reportsByAgent = new Map();
  for (const r of periodReports) {
    if (!reportsByAgent.has(r.agentId)) reportsByAgent.set(r.agentId, []);
    reportsByAgent.get(r.agentId).push(r);
  }

  // Every agent is included in snapshot, including agents with zero sales / zero reports.
  const agentRows = allAgents.map((agent) => {
    const agentReports = reportsByAgent.get(agent.id) || [];
    const agentKpis = aggregateKpis(agentReports);
    const reportingDays = agentKpis.activeReportingDays;

    return {
      agentId: agent.id,
      agentName: agent.name,
      agentUsername: agent.username,
      agentStatus: agent.status,
      reportingDays,
      totalCalls: agentKpis.totalCalls,
      totalCallDurationSeconds: agentKpis.totalCallDurationSeconds,
      totalPresentations: agentKpis.totalPresentations,
      salesCount: agentKpis.totalSalesCount,
      totalSalesAmountToman: agentKpis.totalSalesAmountToman,
      averageSaleAmountToman: agentKpis.averageSaleAmountToman,
      avgDailySalesAmountToman: safeAverage(agentKpis.totalSalesAmountToman, reportingDays, 0),
      avgDailySalesCount: safeAverage(agentKpis.totalSalesCount, reportingDays, 2),
      avgDailyCalls: safeAverage(agentKpis.totalCalls, reportingDays, 1),
      totalFollowUps: agentKpis.totalFollowUps,
      totalCompletedFollowUps: agentKpis.totalCompletedFollowUps,
      totalPendingFollowUps: agentKpis.totalPendingFollowUps,
      callsToPresentations: agentKpis.conversionRates.callsToPresentations,
      presentationsToSales: agentKpis.conversionRates.presentationsToSales,
      callsToSales: agentKpis.conversionRates.callsToSales,
      salesSharePercent: safePercentage(agentKpis.totalSalesAmountToman, kpis.totalSalesAmountToman),
      commissions: buildAgentCommissionBreakdown(agent.id, commissionsInPeriod),
    };
  });

  // Sort deterministically: highest sales amount -> sales count -> calls -> Persian name.
  agentRows.sort((a, b) => {
    if (b.totalSalesAmountToman !== a.totalSalesAmountToman) {
      return b.totalSalesAmountToman - a.totalSalesAmountToman;
    }
    if (b.salesCount !== a.salesCount) return b.salesCount - a.salesCount;
    if (b.totalCalls !== a.totalCalls) return b.totalCalls - a.totalCalls;
    return a.agentName.localeCompare(b.agentName, 'fa');
  });

  let rankCursor = 1;
  const agentsSnapshot = agentRows.map((row) => ({
    ...row,
    rank: row.totalSalesAmountToman > 0 || row.salesCount > 0 ? rankCursor++ : null,
  }));

  const overlappingTargets = canClose
    ? (allTargetsRaw || []).filter(
        (t) =>
          compareDateOnly(t.startDate, endDate) <= 0 &&
          compareDateOnly(t.endDate, startDate) >= 0
      )
    : [];

  const targetSnapshotItems = overlappingTargets.map((t) => {
    const progress = computeTargetProgress(t, allReportsRaw, endDate);
    return {
      id: t.id,
      scope: t.scope,
      agentId: t.agentId,
      name: t.name,
      metric: t.metric,
      metricLabel: TARGET_METRICS[t.metric]?.label || t.metric,
      unit: t.unit,
      targetValue: t.targetValue,
      startDate: t.startDate,
      endDate: t.endDate,
      status: t.status,
      actual: progress.actual,
      achievementPercent: progress.achievementPercent,
      progressStatus: progress.progressStatus,
    };
  });

  const targetsSummary = {
    targetCount: targetSnapshotItems.length,
    achievedCount: targetSnapshotItems.filter((t) => t.progressStatus === 'achieved').length,
    items: targetSnapshotItems,
  };

  const evaluationsCount = canClose
    ? (allEvaluationsRaw || []).filter(
        (ev) =>
          compareDateOnly(ev.periodStart, endDate) <= 0 &&
          compareDateOnly(ev.periodEnd, startDate) >= 0
      ).length
    : 0;

  const teamTotals = {
    agentCount: allAgents.length,
    activeAgentCount: agentsSnapshot.filter((a) => a.reportingDays > 0).length,
    agentsWithSalesCount: agentsSnapshot.filter((a) => a.salesCount > 0).length,
    reportCount: kpis.reportCount,
    activeReportingDays: kpis.activeReportingDays,
    totalSalesAmountToman: kpis.totalSalesAmountToman,
    totalSalesCount: kpis.totalSalesCount,
    averageSaleAmountToman: kpis.averageSaleAmountToman,
    totalCalls: kpis.totalCalls,
    totalCallDurationSeconds: kpis.totalCallDurationSeconds,
    totalPresentations: kpis.totalPresentations,
    totalFollowUps: kpis.totalFollowUps,
    totalCompletedFollowUps: kpis.totalCompletedFollowUps,
    totalPendingFollowUps: kpis.totalPendingFollowUps,
    followUpsKnownCount: kpis.followUpsKnownCount,
    completedKnownCount: kpis.completedKnownCount,
    pendingKnownCount: kpis.pendingKnownCount,
    conversionRates: kpis.conversionRates,
  };

  const warnings = [];
  if (pendingDraftsCount > 0) {
    warnings.push(
      `${pendingDraftsCount} پیش‌نویس تأییدنشده در بخش ورود گروهی وجود دارد که در محاسبات دوره بسته‌شده لحاظ نمی‌شود.`
    );
  }
  if (futureReportsCount > 0) {
    warnings.push(
      `${futureReportsCount} گزارش رسمی با تاریخ بعد از ${formatPersianDateOnly(endDate, timeZone)} وجود دارد که در این دوره بسته نمی‌شود و در دوره بعدی باقی می‌ماند.`
    );
  }
  if (canClose && periodReports.length === 0) {
    warnings.push(
      'در این بازه زمانی هیچ گزارش رسمی تأییدشده‌ای ثبت نشده است؛ دوره با مقادیر صفر بسته خواهد شد.'
    );
  }

  return {
    canClose,
    blockerCode,
    blockerReason,
    warnings,
    periodNumber: boundary.nextPeriodNumber,
    startDate,
    endDate,
    nextPeriodStartDate: addDaysToDateOnly(endDate, 1),
    periodLabel: buildPeriodLabel(startDate, endDate, timeZone),
    teamTotals,
    financialSummary,
    targetsSummary,
    evaluationsCount,
    agentsSnapshot,
    rankingMethod: 'totalSalesAmountToman',
    reportIds: periodReports.map((r) => r.id).sort(),
    meta: {
      timezone: timeZone,
      pendingDraftsCount,
      futureReportsCount,
      lastClosedDate: boundary.lastClosedDate,
      activePeriodStartDate: boundary.activePeriodStartDate,
      hasArchives: boundary.hasArchives,
    },
  };
}

export async function previewPeriodClose(endDateInput, options = {}) {
  const settings = await readStore('settings', options);
  const timeZone = settings?.timezone || DEFAULT_TIMEZONE;
  const endDate = endDateInput ? String(endDateInput).trim() : getTodayInTimezone(timeZone);

  if (!isValidDateOnly(endDate)) {
    throw new AppError(
      'INVALID_DATE',
      `Invalid endDate "${endDate}".`,
      400,
      'تاریخ پایان دوره نامعتبر است (قالب YYYY-MM-DD).'
    );
  }

  const [archivesStore, reportsStore, usersStore, commissionsStore, targetsStore, evaluationsStore, draftsStore] =
    await Promise.all([
      readStore('monthlySalesArchives', options),
      readStore('dailyReports', options),
      readStore('users', options),
      readStore('commissionRecords', options),
      readStore('salesTargets', options),
      readStore('agentEvaluations', options),
      readStore('reportDrafts', options),
    ]);

  return buildSnapshotPayload({
    endDate,
    archives: archivesStore.items,
    allReportsRaw: reportsStore.items,
    allUsersRaw: usersStore.items,
    allCommissionsRaw: commissionsStore.items,
    allTargetsRaw: targetsStore.items,
    allEvaluationsRaw: evaluationsStore.items,
    allDraftsRaw: draftsStore.items,
    timeZone,
  });
}

export async function closeSalesPeriod({ endDate: rawEndDate, notes = '', confirmed = false }, actorId, options = {}) {
  if (confirmed !== true) {
    throw new AppError(
      'CONFIRMATION_REQUIRED',
      'Explicit confirmation is required to close a sales period.',
      400,
      'برای بستن نهایی دوره فروش، تأیید صریح مدیر الزامی است.'
    );
  }

  if (!actorId || typeof actorId !== 'string') {
    throw new AppError('UNAUTHORIZED', 'Manager actorId is required.', 401, 'هویت مدیر تأیید نشد.');
  }

  const endDate = String(rawEndDate || '').trim();
  if (!isValidDateOnly(endDate)) {
    throw new AppError(
      'INVALID_DATE',
      `Invalid endDate "${endDate}".`,
      400,
      'تاریخ پایان دوره نامعتبر است (قالب YYYY-MM-DD).'
    );
  }

  // Read supporting stores first (read-only), then serialize duplicate/overlap checks & archive append
  // inside the exclusive lock on monthly-sales-archives.json!
  const [settings, reportsStore, usersStore, commissionsStore, targetsStore, evaluationsStore, draftsStore] =
    await Promise.all([
      readStore('settings', options),
      readStore('dailyReports', options),
      readStore('users', options),
      readStore('commissionRecords', options),
      readStore('salesTargets', options),
      readStore('agentEvaluations', options),
      readStore('reportDrafts', options),
    ]);

  const timeZone = settings?.timezone || DEFAULT_TIMEZONE;
  const actor = usersStore.items.find((u) => u.id === actorId);
  if (!actor || actor.role !== ROLES.MANAGER) {
    throw new AppError(
      'FORBIDDEN',
      'Only managers can close a sales period.',
      403,
      'فقط مدیر سیستم مجاز به بستن دوره فروش است.'
    );
  }

  const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 1000) : '';
  let createdArchive = null;
  let updatedBoundary = null;

  await mutateStore(
    'monthlySalesArchives',
    (store) => {
      const snapshot = buildSnapshotPayload({
        endDate,
        archives: store.items,
        allReportsRaw: reportsStore.items,
        allUsersRaw: usersStore.items,
        allCommissionsRaw: commissionsStore.items,
        allTargetsRaw: targetsStore.items,
        allEvaluationsRaw: evaluationsStore.items,
        allDraftsRaw: draftsStore.items,
        timeZone,
      });

      if (!snapshot.canClose) {
        throw new AppError(
          snapshot.blockerCode || 'PERIOD_ALREADY_CLOSED',
          snapshot.blockerReason || 'Period cannot be closed.',
          409,
          snapshot.blockerReason || 'امکان بستن این بازه زمانی وجود ندارد.'
        );
      }

      // Defensive explicit overlap check inside the lock
      const overlap = store.items.find(
        (existing) =>
          compareDateOnly(snapshot.startDate, existing.endDate) <= 0 &&
          compareDateOnly(snapshot.endDate, existing.startDate) >= 0
      );
      if (overlap) {
        throw new AppError(
          'PERIOD_ALREADY_CLOSED',
          `Period overlaps existing archive ${overlap.id}.`,
          409,
          `این بازه با دوره بسته‌شده قبلی (${formatPersianDateOnly(overlap.startDate, timeZone)} تا ${formatPersianDateOnly(overlap.endDate, timeZone)}) هم‌پوشانی دارد.`
        );
      }

      const timestamp = nowIso();
      const archiveRecord = {
        id: generateId('arc'),
        periodNumber: snapshot.periodNumber,
        periodLabel: snapshot.periodLabel,
        startDate: snapshot.startDate,
        endDate: snapshot.endDate,
        nextPeriodStartDate: snapshot.nextPeriodStartDate,
        closedAt: timestamp,
        closedBy: actor.id,
        closedByName: actor.name,
        notes: cleanNotes,
        teamTotals: snapshot.teamTotals,
        financialSummary: snapshot.financialSummary,
        targetsSummary: snapshot.targetsSummary,
        evaluationsCount: snapshot.evaluationsCount,
        agentsSnapshot: snapshot.agentsSnapshot,
        rankingMethod: snapshot.rankingMethod,
        reportIds: snapshot.reportIds,
        createdAt: timestamp,
        integrityVersion: CURRENT_INTEGRITY_VERSION,
      };

      archiveRecord.integrityHash = computeArchiveIntegrityHash(archiveRecord, CURRENT_INTEGRITY_VERSION);
      store.items.push(archiveRecord);

      createdArchive = archiveRecord;
      updatedBoundary = computeBoundaryFromArchives(store.items);
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actor.id,
      action: 'SALES_PERIOD_CLOSED',
      entityType: 'monthlySalesArchive',
      entityId: createdArchive.id,
      details: {
        periodNumber: createdArchive.periodNumber,
        startDate: createdArchive.startDate,
        endDate: createdArchive.endDate,
        nextPeriodStartDate: createdArchive.nextPeriodStartDate,
        reportCount: createdArchive.teamTotals.reportCount,
        totalSalesAmountToman: createdArchive.teamTotals.totalSalesAmountToman,
        totalSalesCount: createdArchive.teamTotals.totalSalesCount,
        integrityVersion: createdArchive.integrityVersion,
        integrityHash: createdArchive.integrityHash,
      },
    },
    options
  );

  return {
    archive: createdArchive,
    boundary: updatedBoundary,
  };
}

export async function listPeriodArchives(filters = {}, options = {}) {
  const store = await readStore('monthlySalesArchives', options);
  const boundary = computeBoundaryFromArchives(store.items);
  const search = String(filters.search || '').trim().toLowerCase();

  if (filters.dateFrom && !isValidDateOnly(filters.dateFrom)) {
    throw new AppError('INVALID_DATE_FILTER', 'Invalid dateFrom filter.', 400, 'تاریخ شروع فیلتر نامعتبر است.');
  }
  if (filters.dateTo && !isValidDateOnly(filters.dateTo)) {
    throw new AppError('INVALID_DATE_FILTER', 'Invalid dateTo filter.', 400, 'تاریخ پایان فیلتر نامعتبر است.');
  }

  const archives = store.items
    .filter((arc) => {
      if (filters.dateFrom && compareDateOnly(arc.endDate, filters.dateFrom) < 0) return false;
      if (filters.dateTo && compareDateOnly(arc.startDate, filters.dateTo) > 0) return false;
      if (search) {
        const hay = [
          arc.id,
          arc.periodLabel,
          arc.startDate,
          arc.endDate,
          arc.closedByName || '',
          arc.notes || '',
          `دوره ${arc.periodNumber}`,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .map((arc) => ({
      ...arc,
      integrityValid: verifyArchiveIntegrity(arc).valid,
    }))
    .sort((a, b) => compareDateOnly(b.endDate, a.endDate));

  return {
    archives,
    boundary,
  };
}

export async function getPeriodArchiveById(archiveId, options = {}) {
  if (typeof archiveId !== 'string' || !archiveId.trim()) {
    throw new AppError('INVALID_ARCHIVE_ID', 'Invalid archive ID.', 400, 'شناسه آرشیو نامعتبر است.');
  }

  const [archivesStore, reportsStore, usersStore] = await Promise.all([
    readStore('monthlySalesArchives', options),
    readStore('dailyReports', options),
    readStore('users', options),
  ]);

  const archive = archivesStore.items.find((a) => a.id === archiveId);
  if (!archive) {
    throw new AppError('ARCHIVE_NOT_FOUND', 'Sales archive not found.', 404, 'آرشیو دوره موردنظر یافت نشد.');
  }

  const integrity = verifyArchiveIntegrity(archive);
  const usersMap = new Map(usersStore.items.map((u) => [u.id, sanitizeUser(u)]));

  // Collect post-close authorized corrections for read-only transparency WITHOUT mutating the archive.
  const correctionsAfterClose = [];
  for (const report of reportsStore.items) {
    if (!Array.isArray(report.correctionHistory) || report.correctionHistory.length === 0) continue;
    const relevant = report.correctionHistory.filter((c) => c.archiveId === archive.id);
    if (relevant.length === 0) continue;
    const agent = usersMap.get(report.agentId);
    for (const c of relevant) {
      correctionsAfterClose.push({
        reportId: report.id,
        reportDate: report.reportDate,
        agentId: report.agentId,
        agentName: agent ? agent.name : 'کارشناس نامشخص',
        ...c,
      });
    }
  }

  correctionsAfterClose.sort((a, b) => String(b.correctedAt).localeCompare(String(a.correctedAt)));

  return {
    archive: {
      ...archive,
      integrityValid: integrity.valid,
    },
    integrity,
    correctionsAfterClose,
  };
}
