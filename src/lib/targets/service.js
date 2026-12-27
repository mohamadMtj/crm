import { ROLES } from '../config.js';
import { appendAuditLog, mutateStore, readStore } from '../storage/json-store.js';
import { sanitizeUser } from '../storage/validators.js';
import {
  DEFAULT_TIMEZONE,
  compareDateOnly,
  getTodayInTimezone,
  isValidDateOnly,
} from '../utils/date.js';
import { AppError } from '../utils/errors.js';
import { generateId, nowIso } from '../utils/id.js';

export const TARGET_METRICS = {
  salesAmountToman: { label: 'مبلغ فروش', unit: 'تومان' },
  salesCount: { label: 'تعداد فروش', unit: 'فروش' },
  totalCalls: { label: 'تعداد تماس', unit: 'تماس' },
  presentations: { label: 'تعداد معرفی', unit: 'معرفی' },
  followUps: { label: 'کل پیگیری‌ها', unit: 'پیگیری' },
  completedFollowUps: { label: 'پیگیری‌های انجام‌شده', unit: 'پیگیری' },
};

export const TARGET_PERIOD_TYPES = {
  daily: 'روزانه',
  weekly: 'هفتگی',
  monthly: 'ماهانه',
  custom: 'بازه دلخواه',
};

function diffDaysInclusive(start, end) {
  const [y1, m1, d1] = start.split('-').map(Number);
  const [y2, m2, d2] = end.split('-').map(Number);
  return Math.floor((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) + 1;
}

function parsePositiveInt(raw, label) {
  const num = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    throw new AppError(
      'INVALID_TARGET_VALUE',
      `Target value for ${label} must be a positive integer.`,
      400,
      `مقدار «${label}» باید یک عدد صحیح بزرگ‌تر از صفر باشد.`
    );
  }
  return num;
}

function extractMetricFromReports(reports, metric) {
  if (reports.length === 0) {
    return { actual: null, hasData: false, knownReportsCount: 0 };
  }

  let sum = 0;
  let knownCount = 0;

  for (const r of reports) {
    if (metric === 'salesAmountToman') {
      const amt = Array.isArray(r.sales)
        ? r.sales.reduce((s, x) => s + (Number(x.amountToman) || 0), 0)
        : Number(r.salesAmountToman || 0);
      sum += amt;
      knownCount += 1;
    } else if (metric === 'salesCount') {
      sum += Array.isArray(r.sales) ? r.sales.length : Number(r.salesCount || 0);
      knownCount += 1;
    } else if (metric === 'totalCalls') {
      sum += Number(r.totalCalls || 0);
      knownCount += 1;
    } else if (metric === 'presentations') {
      sum += Number(r.presentations || 0);
      knownCount += 1;
    } else if (metric === 'followUps') {
      if (typeof r.followUps === 'number') {
        sum += r.followUps;
        knownCount += 1;
      }
    } else if (metric === 'completedFollowUps') {
      if (typeof r.completedFollowUps === 'number') {
        sum += r.completedFollowUps;
        knownCount += 1;
      }
    }
  }

  if (knownCount === 0) {
    return { actual: null, hasData: false, knownReportsCount: 0 };
  }
  return { actual: sum, hasData: true, knownReportsCount: knownCount };
}

export function computeTargetProgress(target, approvedReports, todayDate) {
  const matchingReports = approvedReports.filter((r) => {
    if (target.scope === 'agent' && r.agentId !== target.agentId) return false;
    return (
      compareDateOnly(r.reportDate, target.startDate) >= 0 &&
      compareDateOnly(r.reportDate, target.endDate) <= 0
    );
  });

  const { actual, hasData, knownReportsCount } = extractMetricFromReports(matchingReports, target.metric);
  const totalDays = Math.max(1, diffDaysInclusive(target.startDate, target.endDate));

  const isNotStarted = compareDateOnly(todayDate, target.startDate) < 0;
  const isCompletedPeriod = compareDateOnly(todayDate, target.endDate) > 0;
  const daysRemaining = isCompletedPeriod
    ? 0
    : isNotStarted
    ? totalDays
    : diffDaysInclusive(todayDate, target.endDate);

  const elapsedDays = isNotStarted
    ? 0
    : isCompletedPeriod
    ? totalDays
    : diffDaysInclusive(target.startDate, todayDate);

  const achievementPercent =
    hasData && target.targetValue > 0
      ? Math.round((actual / target.targetValue) * 1000) / 10
      : null;

  const remaining = hasData ? Math.max(0, target.targetValue - actual) : target.targetValue;
  const requiredDailyAverage =
    !isCompletedPeriod && daysRemaining > 0 && remaining > 0
      ? Math.ceil(remaining / daysRemaining)
      : remaining === 0
      ? 0
      : null;

  // Distinguish clearly between achieved, behind_target, in_progress, not_started, and completed_period!
  let progressStatus;
  if (hasData && actual >= target.targetValue) {
    progressStatus = 'achieved';
  } else if (isNotStarted) {
    progressStatus = 'not_started';
  } else if (isCompletedPeriod) {
    // Expired period WITHOUT achieving target — never labeled as achieved!
    progressStatus = 'completed_period';
  } else if (hasData && elapsedDays > 0) {
    const expectedRatio = elapsedDays / totalDays;
    const actualRatio = actual / target.targetValue;
    progressStatus = actualRatio < expectedRatio * 0.85 ? 'behind_target' : 'in_progress';
  } else {
    progressStatus = 'in_progress';
  }

  return {
    actual,
    hasData,
    reportCount: matchingReports.length,
    knownReportsCount,
    remaining,
    achievementPercent,
    totalDays,
    elapsedDays,
    daysRemaining,
    requiredDailyAverage,
    progressStatus,
  };
}

export async function listTargets(filters = {}, options = {}) {
  const [targetsStore, reportsStore, usersStore, settings] = await Promise.all([
    readStore('salesTargets', options),
    readStore('dailyReports', options),
    readStore('users', options),
    readStore('settings', options),
  ]);

  const timeZone = settings?.timezone || DEFAULT_TIMEZONE;
  const todayDate = filters.todayDate && isValidDateOnly(filters.todayDate)
    ? filters.todayDate
    : getTodayInTimezone(timeZone);

  const usersMap = new Map(usersStore.items.map((u) => [u.id, sanitizeUser(u)]));

  const enriched = targetsStore.items
    .filter((t) => {
      if (filters.scope && filters.scope !== 'all' && t.scope !== filters.scope) return false;
      if (filters.agentId && filters.agentId !== 'all') {
        if (t.scope === 'agent' && t.agentId !== filters.agentId) return false;
        if (t.scope === 'team' && !filters.includeTeamForAgent) return false;
      }
      if (filters.status && filters.status !== 'all' && t.status !== filters.status) return false;
      if (filters.dateFrom && compareDateOnly(t.endDate, filters.dateFrom) < 0) return false;
      if (filters.dateTo && compareDateOnly(t.startDate, filters.dateTo) > 0) return false;
      return true;
    })
    .map((target) => {
      const agent = target.agentId ? usersMap.get(target.agentId) : null;
      const progress = computeTargetProgress(target, reportsStore.items, todayDate);
      return {
        ...target,
        metricLabel: TARGET_METRICS[target.metric]?.label || target.metric,
        periodLabel: TARGET_PERIOD_TYPES[target.periodType] || target.periodType,
        agentName: target.scope === 'team' ? 'کل تیم' : agent ? agent.name : 'کارشناس نامشخص',
        agentUsername: target.scope === 'team' ? null : agent ? agent.username : '',
        progress,
      };
    })
    .sort((a, b) => String(b.startDate).localeCompare(String(a.startDate)));

  const activeTargets = enriched.filter((t) => t.status === 'active');
  const achievedCount = activeTargets.filter((t) => t.progress.progressStatus === 'achieved').length;
  const behindCount = activeTargets.filter(
    (t) => t.progress.progressStatus === 'behind_target' || t.progress.progressStatus === 'completed_period'
  ).length;

  return {
    targets: enriched,
    summary: {
      totalCount: enriched.length,
      activeCount: activeTargets.length,
      achievedCount,
      behindCount,
      todayDate,
    },
  };
}

export async function createTarget(input, actorId, options = {}) {
  const scope = input?.scope === 'team' ? 'team' : 'agent';
  const agentId = scope === 'team' ? null : String(input?.agentId || '').trim();
  if (scope === 'agent' && !agentId) {
    throw new AppError('INVALID_AGENT', 'agentId is required for individual target.', 400, 'انتخاب کارشناس الزامی است.');
  }

  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (name.length < 2 || name.length > 100) {
    throw new AppError('INVALID_NAME', 'Target name length invalid.', 400, 'عنوان هدف باید بین ۲ تا ۱۰۰ کاراکتر باشد.');
  }

  const periodType = input?.periodType;
  if (!TARGET_PERIOD_TYPES[periodType]) {
    throw new AppError('INVALID_PERIOD', 'Invalid target periodType.', 400, 'نوع بازه هدف نامعتبر است.');
  }

  const metric = input?.metric;
  if (!TARGET_METRICS[metric]) {
    throw new AppError('INVALID_METRIC', 'Invalid target metric.', 400, 'شاخص هدف نامعتبر است.');
  }

  const targetValue = parsePositiveInt(input?.targetValue, 'مقدار هدف');
  const startDate = String(input?.startDate || '').trim();
  const endDate = String(input?.endDate || '').trim();

  if (!isValidDateOnly(startDate) || !isValidDateOnly(endDate)) {
    throw new AppError('INVALID_DATE', 'Invalid start/end date.', 400, 'تاریخ شروع و پایان باید با قالب YYYY-MM-DD معتبر باشند.');
  }
  if (compareDateOnly(startDate, endDate) > 0) {
    throw new AppError('INVALID_DATE_RANGE', 'startDate > endDate.', 400, 'تاریخ شروع نباید بعد از تاریخ پایان باشد.');
  }

  if (scope === 'agent') {
    const usersStore = await readStore('users', options);
    const agent = usersStore.items.find((u) => u.id === agentId && u.role === ROLES.AGENT);
    if (!agent) {
      throw new AppError('AGENT_NOT_FOUND', 'Agent not found.', 404, 'کارشناس انتخاب‌شده یافت نشد.');
    }
  }

  const timestamp = nowIso();
  const record = {
    id: generateId('tgt'),
    scope,
    agentId,
    name,
    periodType,
    metric,
    targetValue,
    unit: TARGET_METRICS[metric].unit,
    startDate,
    endDate,
    status: 'active',
    version: 1,
    history: [],
    createdAt: timestamp,
    updatedAt: timestamp,
    createdBy: actorId || null,
    updatedBy: actorId || null,
  };

  await mutateStore(
    'salesTargets',
    (store) => {
      store.items.push(record);
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'SALES_TARGET_CREATED',
      entityType: 'salesTarget',
      entityId: record.id,
      details: {
        scope: record.scope,
        agentId: record.agentId,
        metric: record.metric,
        targetValue: record.targetValue,
        startDate: record.startDate,
        endDate: record.endDate,
      },
    },
    options
  );

  return record;
}

export async function updateTarget(targetId, input, actorId, options = {}) {
  let updated = null;
  let actionType = 'SALES_TARGET_UPDATED';

  await mutateStore(
    'salesTargets',
    (store) => {
      const idx = store.items.findIndex((t) => t.id === targetId);
      if (idx < 0) {
        throw new AppError('TARGET_NOT_FOUND', 'Target not found.', 404, 'هدف موردنظر یافت نشد.');
      }

      const existing = store.items[idx];
      const nextName = input?.name !== undefined ? String(input.name).trim() : existing.name;
      if (nextName.length < 2 || nextName.length > 100) {
        throw new AppError('INVALID_NAME', 'Invalid target name.', 400, 'عنوان هدف باید بین ۲ تا ۱۰۰ کاراکتر باشد.');
      }

      const nextValue =
        input?.targetValue !== undefined
          ? parsePositiveInt(input.targetValue, 'مقدار هدف')
          : existing.targetValue;

      const nextStart = input?.startDate !== undefined ? String(input.startDate).trim() : existing.startDate;
      const nextEnd = input?.endDate !== undefined ? String(input.endDate).trim() : existing.endDate;
      if (!isValidDateOnly(nextStart) || !isValidDateOnly(nextEnd) || compareDateOnly(nextStart, nextEnd) > 0) {
        throw new AppError('INVALID_DATE_RANGE', 'Invalid target date range.', 400, 'بازه تاریخ هدف نامعتبر است.');
      }

      const nextStatus =
        input?.status !== undefined
          ? input.status === 'active' || input.status === 'inactive'
            ? input.status
            : (() => {
                throw new AppError('INVALID_STATUS', 'Invalid target status.', 400, 'وضعیت هدف نامعتبر است.');
              })()
          : existing.status;

      if (existing.status === 'active' && nextStatus === 'inactive') {
        actionType = 'SALES_TARGET_DEACTIVATED';
      }

      const timestamp = nowIso();
      // Preserve historical version snapshot whenever target is modified!
      const historySnapshot = {
        version: existing.version || 1,
        name: existing.name,
        targetValue: existing.targetValue,
        startDate: existing.startDate,
        endDate: existing.endDate,
        status: existing.status,
        savedAt: timestamp,
        savedBy: actorId || null,
      };

      updated = {
        ...existing,
        name: nextName,
        targetValue: nextValue,
        startDate: nextStart,
        endDate: nextEnd,
        status: nextStatus,
        version: (existing.version || 1) + 1,
        history: [...(existing.history || []), historySnapshot],
        updatedAt: timestamp,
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
      action: actionType,
      entityType: 'salesTarget',
      entityId: updated.id,
      details: {
        version: updated.version,
        targetValue: updated.targetValue,
        status: updated.status,
      },
    },
    options
  );

  return updated;
}

export async function listAgentOwnTargets(agentUserId, options = {}) {
  const result = await listTargets(
    {
      agentId: agentUserId,
      includeTeamForAgent: true,
      status: 'active',
    },
    options
  );

  return result.targets;
}
