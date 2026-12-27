import { ROLES } from '../config.js';
import { readStore } from '../storage/json-store.js';
import { sanitizeUser } from '../storage/validators.js';
import {
  DEFAULT_TIMEZONE,
  compareDateOnly,
  formatPersianDateOnly,
  formatPersianMonthKey,
  getTodayInTimezone,
  isValidDateOnly,
} from '../utils/date.js';
import { AppError } from '../utils/errors.js';

export const RANKING_METRICS = {
  totalSalesAmountToman: { label: 'مجموع مبلغ فروش', unit: 'toman' },
  salesCount: { label: 'تعداد فروش', unit: 'count' },
  avgDailySalesAmountToman: { label: 'میانگین فروش روزانه (مبلغ)', unit: 'toman' },
  avgDailySalesCount: { label: 'میانگین فروش روزانه (تعداد)', unit: 'decimal' },
  totalCalls: { label: 'تعداد تماس', unit: 'count' },
  totalPresentations: { label: 'تعداد معرفی', unit: 'count' },
  callsToSales: { label: 'نرخ تبدیل تماس به فروش', unit: 'percent' },
  presentationsToSales: { label: 'نرخ تبدیل معرفی به فروش', unit: 'percent' },
  callsToPresentations: { label: 'نرخ تبدیل تماس به معرفی', unit: 'percent' },
};

function addDaysToDateOnly(dateOnlyStr, deltaDays) {
  const [y, m, d] = dateOnlyStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function diffDaysInclusive(dateFrom, dateTo) {
  const [y1, m1, d1] = dateFrom.split('-').map(Number);
  const [y2, m2, d2] = dateTo.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.floor((t2 - t1) / 86400000) + 1;
}

function getWeekStartMonday(dateOnlyStr) {
  const [y, m, d] = dateOnlyStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  // Use Saturday as start of Iranian sales week!
  const offsetToSaturday = (day + 1) % 7;
  return addDaysToDateOnly(dateOnlyStr, -offsetToSaturday);
}

function getMonthKey(dateOnlyStr) {
  return dateOnlyStr.slice(0, 7); // YYYY-MM
}

function roundRatio(num, digits = 1) {
  if (typeof num !== 'number' || !Number.isFinite(num)) return null;
  const factor = 10 ** digits;
  return Math.round(num * factor) / factor;
}

export function safePercentage(numerator, denominator) {
  if (
    typeof numerator !== 'number' ||
    typeof denominator !== 'number' ||
    !Number.isFinite(numerator) ||
    !Number.isFinite(denominator) ||
    denominator <= 0
  ) {
    return null;
  }
  const value = (numerator / denominator) * 100;
  return Number.isFinite(value) ? roundRatio(value, 1) : null;
}

export function safeAverage(total, count, digits = 0) {
  if (
    typeof total !== 'number' ||
    typeof count !== 'number' ||
    !Number.isFinite(total) ||
    !Number.isFinite(count) ||
    count <= 0
  ) {
    return null;
  }
  const val = total / count;
  if (!Number.isFinite(val)) return null;
  return digits === 0 ? Math.round(val) : roundRatio(val, digits);
}

export function computePercentChange(current, previous) {
  if (
    typeof current !== 'number' ||
    typeof previous !== 'number' ||
    !Number.isFinite(current) ||
    !Number.isFinite(previous) ||
    previous === 0
  ) {
    return null;
  }
  const pct = ((current - previous) / Math.abs(previous)) * 100;
  return Number.isFinite(pct) ? roundRatio(pct, 1) : null;
}

export function computeConversionRates({ totalCalls, totalPresentations, totalSalesCount }) {
  return {
    callsToPresentations: safePercentage(totalPresentations, totalCalls),
    presentationsToSales: safePercentage(totalSalesCount, totalPresentations),
    callsToSales: safePercentage(totalSalesCount, totalCalls),
  };
}

export function resolveDateRange({ period = 'monthly', dateFrom = '', dateTo = '', timeZone = DEFAULT_TIMEZONE } = {}) {
  const today = getTodayInTimezone(timeZone);
  const mode = ['daily', 'weekly', 'monthly', 'custom'].includes(period) ? period : 'monthly';

  if (mode === 'custom' && (dateFrom || dateTo)) {
    const start = dateFrom || dateTo;
    const end = dateTo || dateFrom;
    if (!isValidDateOnly(start) || !isValidDateOnly(end)) {
      throw new AppError(
        'INVALID_DATE_RANGE',
        'Invalid custom date range.',
        400,
        'بازه تاریخ انتخاب‌شده نامعتبر است (قالب YYYY-MM-DD).'
      );
    }
    if (compareDateOnly(start, end) > 0) {
      throw new AppError(
        'INVALID_DATE_RANGE',
        'dateFrom must not be after dateTo.',
        400,
        'تاریخ شروع نباید بعد از تاریخ پایان باشد.'
      );
    }
    return { period: 'custom', dateFrom: start, dateTo: end };
  }

  if (mode === 'daily') {
    const target = dateFrom && isValidDateOnly(dateFrom) ? dateFrom : today;
    return { period: 'daily', dateFrom: target, dateTo: target };
  }

  if (mode === 'weekly') {
    const end = dateTo && isValidDateOnly(dateTo) ? dateTo : today;
    const start = addDaysToDateOnly(end, -6);
    return { period: 'weekly', dateFrom: start, dateTo: end };
  }

  // monthly (last 30 calendar days ending at dateTo or today)
  const end = dateTo && isValidDateOnly(dateTo) ? dateTo : today;
  const start = addDaysToDateOnly(end, -29);
  return { period: mode === 'custom' ? 'monthly' : 'monthly', dateFrom: start, dateTo: end };
}

function normalizeApprovedReport(report) {
  // Always compute authoritative sales totals from individual `sales` array when present.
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

export function aggregateKpis(reports) {
  const uniqueDates = new Set();
  let totalCalls = 0;
  let totalCallDurationSeconds = 0;
  let totalPresentations = 0;
  let totalSalesCount = 0;
  let totalSalesAmountToman = 0;

  let followUpsSum = 0;
  let followUpsKnownCount = 0;
  let completedFollowUpsSum = 0;
  let completedKnownCount = 0;
  let pendingFollowUpsSum = 0;
  let pendingKnownCount = 0;

  for (const r of reports) {
    uniqueDates.add(r.reportDate);
    totalCalls += r.totalCalls;
    totalCallDurationSeconds += r.totalCallDurationSeconds;
    totalPresentations += r.presentations;
    totalSalesCount += r.salesCount;
    totalSalesAmountToman += r.salesAmountToman;

    if (typeof r.followUps === 'number') {
      followUpsSum += r.followUps;
      followUpsKnownCount += 1;
    }
    if (typeof r.completedFollowUps === 'number') {
      completedFollowUpsSum += r.completedFollowUps;
      completedKnownCount += 1;
    }
    if (typeof r.pendingFollowUps === 'number') {
      pendingFollowUpsSum += r.pendingFollowUps;
      pendingKnownCount += 1;
    }
  }

  const conversionRates = computeConversionRates({
    totalCalls,
    totalPresentations,
    totalSalesCount,
  });

  return {
    reportCount: reports.length,
    activeReportingDays: uniqueDates.size,
    totalSalesAmountToman,
    totalSalesCount,
    averageSaleAmountToman: safeAverage(totalSalesAmountToman, totalSalesCount, 0),
    totalCalls,
    totalCallDurationSeconds,
    totalPresentations,
    // Keep null when NO reports in range recorded follow-up data (never falsely show 0).
    totalFollowUps: followUpsKnownCount > 0 ? followUpsSum : null,
    totalCompletedFollowUps: completedKnownCount > 0 ? completedFollowUpsSum : null,
    totalPendingFollowUps: pendingKnownCount > 0 ? pendingFollowUpsSum : null,
    followUpsKnownCount,
    completedKnownCount,
    pendingKnownCount,
    conversionRates,
  };
}

export function chooseChartInterval(dateFrom, dateTo) {
  const spanDays = diffDaysInclusive(dateFrom, dateTo);
  if (spanDays <= 31) return 'daily';
  if (spanDays <= 120) return 'weekly';
  return 'monthly';
}

export function buildTrendSeries(reports, dateFrom, dateTo, timeZone = DEFAULT_TIMEZONE) {
  const interval = chooseChartInterval(dateFrom, dateTo);
  const buckets = new Map();

  for (const r of reports) {
    let key;
    let label;
    if (interval === 'daily') {
      key = r.reportDate;
      label = formatPersianDateOnly(r.reportDate, timeZone);
    } else if (interval === 'weekly') {
      key = getWeekStartMonday(r.reportDate);
      label = `هفته ${formatPersianDateOnly(key, timeZone)}`;
    } else {
      key = getMonthKey(r.reportDate);
      label = formatPersianMonthKey(key, timeZone);
    }

    if (!buckets.has(key)) {
      buckets.set(key, {
        key,
        label,
        salesAmountToman: 0,
        salesCount: 0,
        totalCalls: 0,
        totalPresentations: 0,
        reportCount: 0,
      });
    }

    const bucket = buckets.get(key);
    bucket.salesAmountToman += r.salesAmountToman;
    bucket.salesCount += r.salesCount;
    bucket.totalCalls += r.totalCalls;
    bucket.totalPresentations += r.presentations;
    bucket.reportCount += 1;
  }

  const points = [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key));
  return { interval, points };
}

export function buildDailyAgentComparison(reports, agentsMap, timeZone = DEFAULT_TIMEZONE) {
  const byDate = new Map();
  for (const r of reports) {
    if (!byDate.has(r.reportDate)) {
      byDate.set(r.reportDate, {
        date: r.reportDate,
        label: formatPersianDateOnly(r.reportDate, timeZone),
        entries: [],
      });
    }
    const agent = agentsMap.get(r.agentId);
    byDate.get(r.reportDate).entries.push({
      agentId: r.agentId,
      agentName: agent ? agent.name : 'نامشخص',
      salesAmountToman: r.salesAmountToman,
      salesCount: r.salesCount,
      totalCalls: r.totalCalls,
    });
  }

  return [...byDate.values()]
    .sort((a, b) => compareDateOnly(a.date, b.date))
    .map((day) => ({
      ...day,
      entries: day.entries.sort((a, b) => b.salesAmountToman - a.salesAmountToman),
    }));
}

export function buildAgentComparison(reports, agents, rankBy = 'avgDailySalesAmountToman') {
  const validRankMetric = RANKING_METRICS[rankBy] ? rankBy : 'avgDailySalesAmountToman';
  const reportsByAgent = new Map();

  for (const r of reports) {
    if (!reportsByAgent.has(r.agentId)) reportsByAgent.set(r.agentId, []);
    reportsByAgent.get(r.agentId).push(r);
  }

  const rows = agents.map((agent) => {
    const agentReports = reportsByAgent.get(agent.id) || [];
    const kpis = aggregateKpis(agentReports);
    const reportingDays = kpis.activeReportingDays;

    return {
      agentId: agent.id,
      agentName: agent.name,
      agentUsername: agent.username,
      agentStatus: agent.status,
      reportingDays,
      totalCalls: kpis.totalCalls,
      totalCallDurationSeconds: kpis.totalCallDurationSeconds,
      totalPresentations: kpis.totalPresentations,
      salesCount: kpis.totalSalesCount,
      totalSalesAmountToman: kpis.totalSalesAmountToman,
      averageSaleAmountToman: kpis.averageSaleAmountToman,
      totalFollowUps: kpis.totalFollowUps,
      totalCompletedFollowUps: kpis.totalCompletedFollowUps,
      totalPendingFollowUps: kpis.totalPendingFollowUps,
      avgDailySalesAmountToman: safeAverage(kpis.totalSalesAmountToman, reportingDays, 0),
      avgDailySalesCount: safeAverage(kpis.totalSalesCount, reportingDays, 2),
      avgDailyCalls: safeAverage(kpis.totalCalls, reportingDays, 1),
      callsToPresentations: kpis.conversionRates.callsToPresentations,
      presentationsToSales: kpis.conversionRates.presentationsToSales,
      callsToSales: kpis.conversionRates.callsToSales,
    };
  });

  // Fair ranking sort: agents with null metric values go to the bottom.
  rows.sort((a, b) => {
    const valA = a[validRankMetric];
    const valB = b[validRankMetric];
    const aMissing = valA === null || valA === undefined || a.reportingDays === 0;
    const bMissing = valB === null || valB === undefined || b.reportingDays === 0;
    if (aMissing && bMissing) return a.agentName.localeCompare(b.agentName, 'fa');
    if (aMissing) return 1;
    if (bMissing) return -1;
    if (valB !== valA) return valB - valA;
    return b.totalSalesAmountToman - a.totalSalesAmountToman;
  });

  let rankCursor = 1;
  const rankedRows = rows.map((row) => ({
    ...row,
    rank: row.reportingDays > 0 && row[validRankMetric] !== null ? rankCursor++ : null,
  }));

  const activeRows = rankedRows.filter((r) => r.reportingDays > 0);
  const reportingDayCounts = activeRows.map((r) => r.reportingDays);
  const minDays = reportingDayCounts.length > 0 ? Math.min(...reportingDayCounts) : 0;
  const maxDays = reportingDayCounts.length > 0 ? Math.max(...reportingDayCounts) : 0;

  let insufficientDataWarning = null;
  if (activeRows.length === 0) {
    insufficientDataWarning = 'در این بازه زمانی هیچ گزارش تأییدشده‌ای برای مقایسه کارشناسان ثبت نشده است.';
  } else if (activeRows.length === 1) {
    insufficientDataWarning = 'فقط یک کارشناس در این بازه گزارش تأییدشده دارد؛ رتبه‌بندی مقایسه‌ای امکان‌پذیر نیست.';
  } else if (maxDays > minDays && (minDays === 1 || maxDays >= minDays * 2)) {
    insufficientDataWarning = `تعداد روزهای گزارش‌دهی کارشناسان نابرابر است (بین ${minDays} تا ${maxDays} روز). برای مقایسه منصفانه‌تر از «میانگین روزانه» استفاده کنید.`;
  }

  return {
    rankBy: validRankMetric,
    rankByLabel: RANKING_METRICS[validRankMetric].label,
    rows: rankedRows,
    insufficientDataWarning,
  };
}

export function buildSalesDistribution(agentRows) {
  const totalSales = agentRows.reduce((sum, r) => sum + (r.totalSalesAmountToman || 0), 0);
  return agentRows
    .filter((r) => r.totalSalesAmountToman > 0)
    .map((r) => ({
      agentId: r.agentId,
      agentName: r.agentName,
      salesAmountToman: r.totalSalesAmountToman,
      salesCount: r.salesCount,
      sharePercent: safePercentage(r.totalSalesAmountToman, totalSales),
    }))
    .sort((a, b) => b.salesAmountToman - a.salesAmountToman);
}

function deltaMetric(current, previous) {
  const hasCurrent = typeof current === 'number' && Number.isFinite(current);
  const hasPrev = typeof previous === 'number' && Number.isFinite(previous);
  if (!hasCurrent || !hasPrev) {
    return { current: hasCurrent ? current : null, previous: hasPrev ? previous : null, absolute: null, percent: null };
  }
  return {
    current,
    previous,
    absolute: roundRatio(current - previous, 1),
    percent: computePercentChange(current, previous),
  };
}

export function buildPeriodComparison(currentKpis, currentRange, prevReports, prevRange) {
  if (!prevRange) return null;
  const previousKpis = aggregateKpis(prevReports);
  const hasPreviousData = previousKpis.reportCount > 0;

  return {
    currentRange,
    previousRange: prevRange,
    hasPreviousData,
    metrics: {
      salesAmountToman: deltaMetric(
        currentKpis.totalSalesAmountToman,
        hasPreviousData ? previousKpis.totalSalesAmountToman : null
      ),
      salesCount: deltaMetric(
        currentKpis.totalSalesCount,
        hasPreviousData ? previousKpis.totalSalesCount : null
      ),
      totalCalls: deltaMetric(
        currentKpis.totalCalls,
        hasPreviousData ? previousKpis.totalCalls : null
      ),
      totalPresentations: deltaMetric(
        currentKpis.totalPresentations,
        hasPreviousData ? previousKpis.totalPresentations : null
      ),
      totalFollowUps: deltaMetric(
        currentKpis.totalFollowUps,
        hasPreviousData ? previousKpis.totalFollowUps : null
      ),
      callsToPresentations: deltaMetric(
        currentKpis.conversionRates.callsToPresentations,
        hasPreviousData ? previousKpis.conversionRates.callsToPresentations : null
      ),
      presentationsToSales: deltaMetric(
        currentKpis.conversionRates.presentationsToSales,
        hasPreviousData ? previousKpis.conversionRates.presentationsToSales : null
      ),
      callsToSales: deltaMetric(
        currentKpis.conversionRates.callsToSales,
        hasPreviousData ? previousKpis.conversionRates.callsToSales : null
      ),
    },
  };
}

function filterByRangeAndAgent(reports, dateFrom, dateTo, agentId = 'all') {
  return reports.filter((r) => {
    if (agentId && agentId !== 'all' && r.agentId !== agentId) return false;
    if (compareDateOnly(r.reportDate, dateFrom) < 0) return false;
    if (compareDateOnly(r.reportDate, dateTo) > 0) return false;
    return true;
  });
}

export async function getAnalyticsReport(params = {}, options = {}) {
  const [reportsStore, usersStore, settings, archivesStore] = await Promise.all([
    readStore('dailyReports', options),
    readStore('users', options),
    readStore('settings', options),
    readStore('monthlySalesArchives', options),
  ]);

  const timeZone = settings?.timezone || DEFAULT_TIMEZONE;
  const range = resolveDateRange({
    period: params.period,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    timeZone,
  });

  // Compute active period boundary directly from archives (single source of truth, no circular import).
  const archives = archivesStore.items || [];
  const sortedArchives = [...archives].sort((a, b) => compareDateOnly(b.endDate, a.endDate));
  const latestArchive = sortedArchives[0] || null;
  const hasArchives = Boolean(latestArchive);
  const lastClosedDate = latestArchive ? latestArchive.endDate : null;
  const activePeriodStartDate = latestArchive ? latestArchive.nextPeriodStartDate : null;

  const requestedMode = params.periodMode;
  const isActiveScoped =
    hasArchives &&
    (requestedMode === 'active' || (!requestedMode && range.period !== 'custom'));

  const periodScope = !hasArchives
    ? 'all_open'
    : isActiveScoped
    ? 'active'
    : 'historical';

  let effectiveDateFrom = range.dateFrom;
  let isActivePeriodEmpty = false;
  if (isActiveScoped && activePeriodStartDate) {
    if (compareDateOnly(range.dateTo, activePeriodStartDate) < 0) {
      isActivePeriodEmpty = true;
      effectiveDateFrom = activePeriodStartDate;
    } else if (compareDateOnly(effectiveDateFrom, activePeriodStartDate) < 0) {
      effectiveDateFrom = activePeriodStartDate;
    }
  }

  const allAgents = usersStore.items
    .filter((u) => u.role === ROLES.AGENT)
    .map(sanitizeUser);
  const agentsMap = new Map(allAgents.map((a) => [a.id, a]));

  const selectedAgentId =
    params.agentId && params.agentId !== 'all' ? String(params.agentId).trim() : 'all';

  // Approved official daily reports ONLY — never reads report-drafts.json!
  const allApprovedReports = reportsStore.items.map(normalizeApprovedReport);
  const currentReports = isActivePeriodEmpty
    ? []
    : filterByRangeAndAgent(
        allApprovedReports,
        effectiveDateFrom,
        range.dateTo,
        selectedAgentId
      ).sort((a, b) => compareDateOnly(b.reportDate, a.reportDate));

  const kpis = aggregateKpis(currentReports);
  const trends = buildTrendSeries(currentReports, range.dateFrom, range.dateTo, timeZone);

  const agentsForComparison =
    selectedAgentId !== 'all'
      ? allAgents.filter((a) => a.id === selectedAgentId)
      : allAgents;

  const comparison = buildAgentComparison(
    currentReports,
    agentsForComparison,
    params.rankBy || 'avgDailySalesAmountToman'
  );
  const salesDistribution = buildSalesDistribution(comparison.rows);
  const dailyAgentComparison = buildDailyAgentComparison(currentReports, agentsMap, timeZone);

  // Period comparison (custom compareFrom/compareTo, OR automatic previous period of equal length)
  let prevRange = null;
  if (params.compareFrom && params.compareTo) {
    if (!isValidDateOnly(params.compareFrom) || !isValidDateOnly(params.compareTo)) {
      throw new AppError(
        'INVALID_COMPARE_RANGE',
        'Invalid comparison date range.',
        400,
        'بازه تاریخ مقایسه نامعتبر است.'
      );
    }
    if (compareDateOnly(params.compareFrom, params.compareTo) > 0) {
      throw new AppError(
        'INVALID_COMPARE_RANGE',
        'compareFrom must not be after compareTo.',
        400,
        'تاریخ شروع بازه مقایسه نباید بعد از تاریخ پایان آن باشد.'
      );
    }
    prevRange = { dateFrom: params.compareFrom, dateTo: params.compareTo };
  } else if (params.includePrevious !== false) {
    const spanDays = diffDaysInclusive(range.dateFrom, range.dateTo);
    const prevEnd = addDaysToDateOnly(range.dateFrom, -1);
    const prevStart = addDaysToDateOnly(prevEnd, -(spanDays - 1));
    prevRange = { dateFrom: prevStart, dateTo: prevEnd };
  }

  const prevReports =
    prevRange && !isActiveScoped
      ? filterByRangeAndAgent(allApprovedReports, prevRange.dateFrom, prevRange.dateTo, selectedAgentId)
      : prevRange && isActiveScoped && !isActivePeriodEmpty
      ? filterByRangeAndAgent(allApprovedReports, prevRange.dateFrom, prevRange.dateTo, selectedAgentId).filter(
          (r) => !activePeriodStartDate || compareDateOnly(r.reportDate, activePeriodStartDate) >= 0
        )
      : [];
  const periodComparison = buildPeriodComparison(
    kpis,
    { ...range, dateFrom: effectiveDateFrom },
    prevReports,
    prevRange
  );

  const enrichedDailyReports = currentReports.map((r) => {
    const agent = agentsMap.get(r.agentId);
    const closedArchive =
      lastClosedDate && compareDateOnly(r.reportDate, lastClosedDate) <= 0
        ? sortedArchives.find(
            (a) => compareDateOnly(r.reportDate, a.startDate) >= 0 && compareDateOnly(r.reportDate, a.endDate) <= 0
          ) || latestArchive
        : null;
    return {
      ...r,
      agentName: agent ? agent.name : 'کارشناس نامشخص',
      agentUsername: agent ? agent.username : '',
      isClosed: Boolean(closedArchive),
      closedArchiveId: closedArchive ? closedArchive.id : null,
      closedPeriodNumber: closedArchive ? closedArchive.periodNumber : null,
    };
  });

  return {
    meta: {
      timezone: timeZone,
      currency: 'TOMAN',
      period: range.period,
      dateFrom: range.dateFrom,
      dateTo: range.dateTo,
      effectiveDateFrom,
      agentId: selectedAgentId,
      generatedAt: new Date().toISOString(),
      source: 'approved_daily_reports_only',
      periodScope,
      hasArchives,
      archiveCount: archives.length,
      lastClosedDate,
      activePeriodStartDate,
      isActivePeriodEmpty,
    },
    kpis,
    trends,
    agentComparison: comparison,
    salesDistribution,
    dailyAgentComparison,
    periodComparison,
    dailyReports: enrichedDailyReports,
    agents: allAgents.map((a) => ({ id: a.id, name: a.name, username: a.username, status: a.status })),
  };
}

export async function getAgentOwnAnalytics(agentUserId, params = {}, options = {}) {
  // Strictly lock agentId to the authenticated session user ID!
  const result = await getAnalyticsReport(
    {
      period: params.period,
      dateFrom: params.dateFrom,
      dateTo: params.dateTo,
      compareFrom: params.compareFrom,
      compareTo: params.compareTo,
      periodMode: params.periodMode || 'active',
      agentId: agentUserId,
    },
    options
  );

  // Strip other agents list and comparison data so zero cross-agent info is leaked.
  return {
    meta: result.meta,
    kpis: result.kpis,
    trends: result.trends,
    periodComparison: result.periodComparison,
  };
}
