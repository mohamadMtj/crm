import { ROLES } from '../config.js';
import { findClosedArchiveForDate, findClosedArchiveInList } from '../period-closing/service.js';
import { appendAuditLog, mutateStore, readStore } from '../storage/json-store.js';
import { sanitizeUser } from '../storage/validators.js';
import { AppError } from '../utils/errors.js';
import { compareDateOnly, formatPersianDateOnly, isValidDateOnly } from '../utils/date.js';
import { generateId, nowIso } from '../utils/id.js';

const FORBIDDEN_SALE_KEYS = new Set([
  'customername',
  'customerphone',
  'phonenumber',
  'phone',
  'mobile',
  'email',
  'nationalid',
  'nationalcode',
  'address',
  'customerinfo',
  'personaldata',
]);

function parseRequiredNonNegativeInt(value, fieldLabel) {
  if (value === undefined || value === null || value === '') {
    return 0;
  }
  const num = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
    throw new AppError(
      'INVALID_METRIC',
      `Invalid non-negative integer for ${fieldLabel}.`,
      400,
      `مقدار «${fieldLabel}» باید یک عدد صحیح نامنفی باشد.`
    );
  }
  return num;
}

function parseNullableNonNegativeInt(value, fieldLabel) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return null;
  }
  const num = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
    throw new AppError(
      'INVALID_METRIC',
      `Invalid nullable non-negative integer for ${fieldLabel}.`,
      400,
      `مقدار «${fieldLabel}» باید یک عدد صحیح نامنفی یا خالی (نامشخص) باشد.`
    );
  }
  return num;
}

function assertValidReportDate(reportDate) {
  if (!isValidDateOnly(reportDate)) {
    throw new AppError(
      'INVALID_REPORT_DATE',
      `Invalid reportDate "${reportDate}".`,
      400,
      'تاریخ گزارش نامعتبر است. قالب مجاز YYYY-MM-DD می‌باشد.'
    );
  }
  return reportDate;
}

export function normalizeAndCalculateSales(rawSales) {
  if (rawSales === undefined || rawSales === null) {
    return { sales: [], salesCount: 0, salesAmountToman: 0 };
  }
  if (!Array.isArray(rawSales)) {
    throw new AppError(
      'INVALID_SALES',
      'sales must be an array.',
      400,
      'فهرست فروش‌ها باید به‌صورت آرایه ارسال شود.'
    );
  }

  const seenIds = new Set();
  const normalizedSales = [];
  let salesAmountToman = 0;

  for (let idx = 0; idx < rawSales.length; idx += 1) {
    const entry = rawSales[idx];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new AppError(
        'INVALID_SALE_AMOUNT',
        `Sale entry at index ${idx} must be an object.`,
        400,
        `ساختار ردیف فروش ${idx + 1} نامعتبر است.`
      );
    }

    for (const key of Object.keys(entry)) {
      if (FORBIDDEN_SALE_KEYS.has(key.toLowerCase())) {
        throw new AppError(
          'FORBIDDEN_PII_FIELD',
          `Personal customer field "${key}" is forbidden in sale entry.`,
          400,
          'ثبت اطلاعات شخصی مشتری در فروش مجاز نیست.'
        );
      }
    }

    const rawAmount = entry.amountToman;
    if (
      rawAmount === undefined ||
      rawAmount === null ||
      (typeof rawAmount === 'string' && rawAmount.trim() === '')
    ) {
      throw new AppError(
        'INVALID_SALE_AMOUNT',
        `Sale entry ${idx + 1} is missing amountToman.`,
        400,
        `مبلغ ردیف فروش ${idx + 1} الزامی است.`
      );
    }

    const amount =
      typeof rawAmount === 'number'
        ? rawAmount
        : Number(String(rawAmount).replace(/,/g, '').trim());

    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount < 0) {
      throw new AppError(
        'INVALID_SALE_AMOUNT',
        `Sale entry ${idx + 1} has invalid amountToman.`,
        400,
        `مبلغ ردیف فروش ${idx + 1} باید یک عدد صحیح نامنفی (به تومان) باشد.`
      );
    }

    let id = typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : generateId('sal');
    if (seenIds.has(id)) {
      id = generateId('sal');
    }
    seenIds.add(id);

    normalizedSales.push({ id, amountToman: amount });
    salesAmountToman += amount;
  }

  return {
    sales: normalizedSales,
    salesCount: normalizedSales.length,
    salesAmountToman,
  };
}

function normalizeReportForOutput(report, usersById = null, archives = [], options = {}) {
  const { includeCorrectionDetails = true } = options;
  const sales = Array.isArray(report.sales) ? report.sales : [];
  const salesCount = Array.isArray(report.sales) ? sales.length : report.salesCount;
  const salesAmountToman = Array.isArray(report.sales)
    ? sales.reduce((sum, s) => sum + s.amountToman, 0)
    : report.salesAmountToman;

  const closedArchive = findClosedArchiveInList(report.reportDate, archives);
  const correctionHistory = Array.isArray(report.correctionHistory) ? report.correctionHistory : [];

  const base = {
    ...report,
    sales,
    salesCount,
    salesAmountToman,
    createdBy: report.createdBy ?? null,
    updatedBy: report.updatedBy ?? null,
    isClosed: Boolean(closedArchive),
    closedArchiveId: closedArchive ? closedArchive.id : null,
    closedPeriodNumber: closedArchive ? closedArchive.periodNumber : null,
    closedPeriodEndDate: closedArchive ? closedArchive.endDate : null,
    closedPeriodLabel: closedArchive ? closedArchive.periodLabel : null,
    correctionCount: correctionHistory.length,
  };

  if (includeCorrectionDetails) {
    base.originalSnapshot = report.originalSnapshot ?? null;
    base.correctionHistory = correctionHistory;
  } else {
    delete base.originalSnapshot;
    delete base.correctionHistory;
  }

  if (usersById) {
    const agent = usersById.get(report.agentId);
    base.agentName = agent ? agent.name : 'کارشناس حذف‌شده/نامشخص';
    base.agentUsername = agent ? agent.username : '';
    base.agentStatus = agent ? agent.status : 'unknown';
  }

  return base;
}

function summarizeReports(reports) {
  return reports.reduce(
    (acc, r) => ({
      reportCount: acc.reportCount + 1,
      totalCalls: acc.totalCalls + (r.totalCalls || 0),
      totalCallDurationSeconds: acc.totalCallDurationSeconds + (r.totalCallDurationSeconds || 0),
      totalPresentations: acc.totalPresentations + (r.presentations || 0),
      totalSalesCount: acc.totalSalesCount + (r.salesCount || 0),
      totalSalesAmountToman: acc.totalSalesAmountToman + (r.salesAmountToman || 0),
    }),
    {
      reportCount: 0,
      totalCalls: 0,
      totalCallDurationSeconds: 0,
      totalPresentations: 0,
      totalSalesCount: 0,
      totalSalesAmountToman: 0,
    }
  );
}

function filterReports(reports, { agentId, date, dateFrom, dateTo, search, periodFilter } = {}) {
  const normalizedSearch = String(search || '').trim().toLowerCase();

  if (date && !isValidDateOnly(date)) {
    throw new AppError('INVALID_DATE_FILTER', 'Invalid date filter.', 400, 'فیلتر تاریخ نامعتبر است.');
  }
  if (dateFrom && !isValidDateOnly(dateFrom)) {
    throw new AppError('INVALID_DATE_FILTER', 'Invalid dateFrom filter.', 400, 'تاریخ شروع نامعتبر است.');
  }
  if (dateTo && !isValidDateOnly(dateTo)) {
    throw new AppError('INVALID_DATE_FILTER', 'Invalid dateTo filter.', 400, 'تاریخ پایان نامعتبر است.');
  }

  return reports
    .filter((report) => {
      if (periodFilter === 'active' && report.isClosed) return false;
      if (periodFilter === 'closed' && !report.isClosed) return false;
      if (agentId && agentId !== 'all' && report.agentId !== agentId) return false;
      if (date && report.reportDate !== date) return false;
      if (dateFrom && compareDateOnly(report.reportDate, dateFrom) < 0) return false;
      if (dateTo && compareDateOnly(report.reportDate, dateTo) > 0) return false;
      if (normalizedSearch) {
        const hay = [
          report.agentName || '',
          report.agentUsername || '',
          report.reportDate || '',
          report.notes || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(normalizedSearch)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const dateCmp = compareDateOnly(b.reportDate, a.reportDate);
      if (dateCmp !== 0) return dateCmp;
      return String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''));
    });
}

async function loadUsersMap(options = {}) {
  const usersStore = await readStore('users', options);
  const map = new Map();
  for (const user of usersStore.items) {
    map.set(user.id, sanitizeUser(user));
  }
  return map;
}

export async function listDailyReports(filters = {}, options = {}) {
  const [reportsStore, usersMap, archivesStore] = await Promise.all([
    readStore('dailyReports', options),
    loadUsersMap(options),
    readStore('monthlySalesArchives', options),
  ]);

  const enriched = reportsStore.items.map((r) =>
    normalizeReportForOutput(r, usersMap, archivesStore.items, { includeCorrectionDetails: true })
  );
  const filtered = filterReports(enriched, filters);

  return {
    reports: filtered,
    summary: summarizeReports(filtered),
  };
}

export async function listAgentOwnReports(agentUserId, filters = {}, options = {}) {
  const [reportsStore, archivesStore] = await Promise.all([
    readStore('dailyReports', options),
    readStore('monthlySalesArchives', options),
  ]);
  const own = reportsStore.items
    .filter((r) => r.agentId === agentUserId)
    .map((r) =>
      normalizeReportForOutput(r, null, archivesStore.items, { includeCorrectionDetails: false })
    );

  const filtered = filterReports(own, {
    date: filters.date,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    periodFilter: filters.periodFilter,
  });

  return {
    reports: filtered,
    summary: summarizeReports(filtered),
  };
}

export async function getDailyReportById(reportId, options = {}) {
  if (typeof reportId !== 'string' || !reportId.trim()) {
    throw new AppError('INVALID_REPORT_ID', 'Invalid report ID.', 400, 'شناسه گزارش نامعتبر است.');
  }

  const [reportsStore, usersMap, archivesStore] = await Promise.all([
    readStore('dailyReports', options),
    loadUsersMap(options),
    readStore('monthlySalesArchives', options),
  ]);

  const found = reportsStore.items.find((r) => r.id === reportId);
  if (!found) {
    throw new AppError('REPORT_NOT_FOUND', 'Daily report not found.', 404, 'گزارش موردنظر یافت نشد.');
  }

  return normalizeReportForOutput(found, usersMap, archivesStore.items, { includeCorrectionDetails: true });
}

export async function createDailyReport(input, actorId, options = {}) {
  const agentId = typeof input?.agentId === 'string' ? input.agentId.trim() : '';
  if (!agentId) {
    throw new AppError('INVALID_AGENT', 'agentId is required.', 400, 'انتخاب کارشناس الزامی است.');
  }

  const reportDate = assertValidReportDate(input?.reportDate);

  // Enforce closed-period lock: no new reports may be inserted into a closed period.
  const closedArchive = await findClosedArchiveForDate(reportDate, options);
  if (closedArchive) {
    throw new AppError(
      'PERIOD_LOCKED',
      `Date ${reportDate} belongs to closed archive ${closedArchive.id}.`,
      423,
      `تاریخ ${formatPersianDateOnly(reportDate)} متعلق به دوره فروش بسته‌شده (شماره ${closedArchive.periodNumber}) است و امکان ثبت گزارش جدید در آن وجود ندارد.`
    );
  }

  const totalCalls = parseRequiredNonNegativeInt(input?.totalCalls, 'تعداد تماس');
  const totalCallDurationSeconds = parseRequiredNonNegativeInt(
    input?.totalCallDurationSeconds,
    'مدت تماس (ثانیه)'
  );
  const presentations = parseRequiredNonNegativeInt(input?.presentations, 'معرفی / پرزنت');
  const { sales, salesCount, salesAmountToman } = normalizeAndCalculateSales(input?.sales);

  const followUps = parseNullableNonNegativeInt(input?.followUps, 'پیگیری‌ها');
  const completedFollowUps = parseNullableNonNegativeInt(
    input?.completedFollowUps,
    'پیگیری‌های انجام‌شده'
  );
  const pendingFollowUps = parseNullableNonNegativeInt(
    input?.pendingFollowUps,
    'پیگیری‌های باقی‌مانده'
  );
  const notes = typeof input?.notes === 'string' ? input.notes.trim() : '';

  const usersMap = await loadUsersMap(options);
  const agent = usersMap.get(agentId);
  if (!agent || agent.role !== ROLES.AGENT) {
    throw new AppError(
      'AGENT_NOT_FOUND',
      'Target user must be an existing agent.',
      400,
      'کارشناس انتخاب‌شده معتبر نیست.'
    );
  }

  const timestamp = nowIso();
  let createdReport = null;

  await mutateStore(
    'dailyReports',
    (store) => {
      const existing = store.items.find(
        (r) => r.agentId === agentId && r.reportDate === reportDate
      );
      if (existing) {
        const error = new AppError(
          'DUPLICATE_REPORT',
          `A daily report already exists for agent ${agentId} on ${reportDate}.`,
          409,
          `برای «${agent.name}» در تاریخ ${formatPersianDateOnly(reportDate)} قبلاً گزارش ثبت شده است.`
        );
        error.existingReport = normalizeReportForOutput(existing, usersMap);
        throw error;
      }

      createdReport = {
        id: generateId('rep'),
        agentId,
        reportDate,
        totalCalls,
        totalCallDurationSeconds,
        presentations,
        sales,
        salesCount,
        salesAmountToman,
        followUps,
        completedFollowUps,
        pendingFollowUps,
        notes,
        sourceImportIds: [],
        createdAt: timestamp,
        updatedAt: timestamp,
        createdBy: actorId || null,
        updatedBy: actorId || null,
      };

      store.items.push(createdReport);
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'DAILY_REPORT_CREATED',
      entityType: 'dailyReport',
      entityId: createdReport.id,
      details: {
        agentId: createdReport.agentId,
        reportDate: createdReport.reportDate,
        totalCalls: createdReport.totalCalls,
        salesCount: createdReport.salesCount,
        salesAmountToman: createdReport.salesAmountToman,
      },
    },
    options
  );

  return normalizeReportForOutput(createdReport, usersMap);
}

export async function updateDailyReport(reportId, input, actorId, options = {}) {
  if (typeof reportId !== 'string' || !reportId.trim()) {
    throw new AppError('INVALID_REPORT_ID', 'Invalid report ID.', 400, 'شناسه گزارش نامعتبر است.');
  }

  const usersMap = await loadUsersMap(options);
  const archivesStore = await readStore('monthlySalesArchives', options);
  let updatedReport = null;
  let previousSnapshot = null;

  await mutateStore(
    'dailyReports',
    (store) => {
      const index = store.items.findIndex((r) => r.id === reportId);
      if (index < 0) {
        throw new AppError('REPORT_NOT_FOUND', 'Daily report not found.', 404, 'گزارش موردنظر یافت نشد.');
      }

      const existing = store.items[index];

      // Enforce closed-period lock: closed reports CANNOT be edited via the normal endpoint.
      const existingClosed = findClosedArchiveInList(existing.reportDate, archivesStore.items);
      if (existingClosed) {
        throw new AppError(
          'PERIOD_LOCKED',
          `Report ${reportId} on ${existing.reportDate} belongs to closed archive ${existingClosed.id}.`,
          423,
          `این گزارش متعلق به دوره فروش بسته‌شده (شماره ${existingClosed.periodNumber}) است و از طریق ویرایش عادی قابل تغییر نیست. در صورت نیاز از فرآیند «اصلاح مجاز مدیر» استفاده کنید.`
        );
      }

      const nextReportDate =
        input?.reportDate !== undefined ? assertValidReportDate(input.reportDate) : existing.reportDate;

      // Also block moving an active report into a closed period!
      if (nextReportDate !== existing.reportDate) {
        const targetClosed = findClosedArchiveInList(nextReportDate, archivesStore.items);
        if (targetClosed) {
          throw new AppError(
            'PERIOD_LOCKED',
            `Target date ${nextReportDate} belongs to closed archive ${targetClosed.id}.`,
            423,
            `تاریخ مقصد (${formatPersianDateOnly(nextReportDate)}) متعلق به دوره بسته‌شده (شماره ${targetClosed.periodNumber}) است.`
          );
        }
      }

      if (nextReportDate !== existing.reportDate) {
        const collision = store.items.find(
          (r) => r.id !== reportId && r.agentId === existing.agentId && r.reportDate === nextReportDate
        );
        if (collision) {
          const error = new AppError(
            'DUPLICATE_REPORT',
            `A report already exists for agent ${existing.agentId} on ${nextReportDate}.`,
            409,
            `برای این کارشناس در تاریخ ${formatPersianDateOnly(nextReportDate)} قبلاً گزارش دیگری ثبت شده است.`
          );
          error.existingReport = normalizeReportForOutput(collision, usersMap);
          throw error;
        }
      }

      const nextTotalCalls =
        input?.totalCalls !== undefined
          ? parseRequiredNonNegativeInt(input.totalCalls, 'تعداد تماس')
          : existing.totalCalls;
      const nextDuration =
        input?.totalCallDurationSeconds !== undefined
          ? parseRequiredNonNegativeInt(input.totalCallDurationSeconds, 'مدت تماس (ثانیه)')
          : existing.totalCallDurationSeconds;
      const nextPresentations =
        input?.presentations !== undefined
          ? parseRequiredNonNegativeInt(input.presentations, 'معرفی / پرزنت')
          : existing.presentations;

      const salesPayload =
        input?.sales !== undefined
          ? normalizeAndCalculateSales(input.sales)
          : normalizeAndCalculateSales(existing.sales || []);

      const nextFollowUps =
        input?.followUps !== undefined
          ? parseNullableNonNegativeInt(input.followUps, 'پیگیری‌ها')
          : existing.followUps;
      const nextCompletedFollowUps =
        input?.completedFollowUps !== undefined
          ? parseNullableNonNegativeInt(input.completedFollowUps, 'پیگیری‌های انجام‌شده')
          : existing.completedFollowUps;
      const nextPendingFollowUps =
        input?.pendingFollowUps !== undefined
          ? parseNullableNonNegativeInt(input.pendingFollowUps, 'پیگیری‌های باقی‌مانده')
          : existing.pendingFollowUps;
      const nextNotes =
        input?.notes !== undefined
          ? typeof input.notes === 'string'
            ? input.notes.trim()
            : ''
          : existing.notes;

      previousSnapshot = {
        reportDate: existing.reportDate,
        totalCalls: existing.totalCalls,
        salesCount: existing.salesCount,
        salesAmountToman: existing.salesAmountToman,
      };

      updatedReport = {
        ...existing,
        reportDate: nextReportDate,
        totalCalls: nextTotalCalls,
        totalCallDurationSeconds: nextDuration,
        presentations: nextPresentations,
        sales: salesPayload.sales,
        salesCount: salesPayload.salesCount,
        salesAmountToman: salesPayload.salesAmountToman,
        followUps: nextFollowUps,
        completedFollowUps: nextCompletedFollowUps,
        pendingFollowUps: nextPendingFollowUps,
        notes: nextNotes,
        updatedAt: nowIso(),
        updatedBy: actorId || null,
      };

      store.items[index] = updatedReport;
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'DAILY_REPORT_UPDATED',
      entityType: 'dailyReport',
      entityId: updatedReport.id,
      details: {
        agentId: updatedReport.agentId,
        previous: previousSnapshot,
        next: {
          reportDate: updatedReport.reportDate,
          totalCalls: updatedReport.totalCalls,
          salesCount: updatedReport.salesCount,
          salesAmountToman: updatedReport.salesAmountToman,
        },
      },
    },
    options
  );

  return normalizeReportForOutput(updatedReport, usersMap, archivesStore.items, {
    includeCorrectionDetails: true,
  });
}

function buildReportValueSnapshot(report) {
  const sales = Array.isArray(report.sales)
    ? report.sales.map((s) => ({ id: s.id, amountToman: s.amountToman }))
    : [];
  return {
    reportDate: report.reportDate,
    totalCalls: report.totalCalls,
    totalCallDurationSeconds: report.totalCallDurationSeconds,
    presentations: report.presentations,
    sales,
    salesCount: Array.isArray(report.sales) ? sales.length : report.salesCount,
    salesAmountToman: Array.isArray(report.sales)
      ? sales.reduce((sum, s) => sum + s.amountToman, 0)
      : report.salesAmountToman,
    followUps: report.followUps ?? null,
    completedFollowUps: report.completedFollowUps ?? null,
    pendingFollowUps: report.pendingFollowUps ?? null,
    notes: report.notes || '',
  };
}

function computeChangedFields(prev, next) {
  const fields = [];
  const keys = [
    'totalCalls',
    'totalCallDurationSeconds',
    'presentations',
    'salesCount',
    'salesAmountToman',
    'followUps',
    'completedFollowUps',
    'pendingFollowUps',
    'notes',
  ];
  for (const key of keys) {
    if (prev[key] !== next[key]) fields.push(key);
  }
  if (JSON.stringify(prev.sales) !== JSON.stringify(next.sales) && !fields.includes('salesAmountToman')) {
    fields.push('sales');
  }
  return fields;
}

/**
 * Manager-only authorized correction workflow for closed-period reports.
 * - Never modifies monthly-sales-archives.json (archived snapshots remain immutable).
 * - Permanently preserves originalSnapshot (set once on first correction).
 * - Appends full auditable entry to report.correctionHistory and audit-logs.json.
 * - Detects affected commission records without recalculating or overwriting them.
 */
export async function correctClosedPeriodReport(reportId, input, actorId, options = {}) {
  if (typeof reportId !== 'string' || !reportId.trim()) {
    throw new AppError('INVALID_REPORT_ID', 'Invalid report ID.', 400, 'شناسه گزارش نامعتبر است.');
  }

  const reason = typeof input?.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 5) {
    throw new AppError(
      'CORRECTION_REASON_REQUIRED',
      'A correction reason of at least 5 characters is required.',
      400,
      'ثبت دلیل اصلاح (حداقل ۵ کاراکتر) الزامی است.'
    );
  }

  const [usersMap, archivesStore, commissionsStore] = await Promise.all([
    loadUsersMap(options),
    readStore('monthlySalesArchives', options),
    readStore('commissionRecords', options),
  ]);

  const actor = usersMap.get(actorId);
  if (!actor || actor.role !== ROLES.MANAGER) {
    throw new AppError(
      'FORBIDDEN',
      'Only managers may perform authorized corrections.',
      403,
      'فقط مدیر سیستم مجاز به انجام اصلاحات در گزارش‌های دوره‌های بسته‌شده است.'
    );
  }

  let updatedReport = null;
  let correctionEntry = null;
  let affectedCommissions = [];
  let closedArchive = null;

  await mutateStore(
    'dailyReports',
    (store) => {
      const index = store.items.findIndex((r) => r.id === reportId);
      if (index < 0) {
        throw new AppError('REPORT_NOT_FOUND', 'Daily report not found.', 404, 'گزارش موردنظر یافت نشد.');
      }

      const existing = store.items[index];
      closedArchive = findClosedArchiveInList(existing.reportDate, archivesStore.items);
      if (!closedArchive) {
        throw new AppError(
          'REPORT_NOT_IN_CLOSED_PERIOD',
          'Report does not belong to a closed period.',
          400,
          'این گزارش متعلق به دوره بسته‌شده نیست؛ از ویرایش عادی استفاده کنید.'
        );
      }

      // Disallow changing reportDate during a closed-period correction to protect period boundaries.
      if (input?.reportDate !== undefined && input.reportDate !== existing.reportDate) {
        throw new AppError(
          'DATE_CHANGE_NOT_ALLOWED',
          'Changing reportDate is forbidden in closed-period correction.',
          400,
          'تغییر تاریخ گزارش در فرآیند اصلاح دوره بسته‌شده مجاز نیست.'
        );
      }

      const prevValues = buildReportValueSnapshot(existing);

      const nextTotalCalls =
        input?.totalCalls !== undefined
          ? parseRequiredNonNegativeInt(input.totalCalls, 'تعداد تماس')
          : existing.totalCalls;
      const nextDuration =
        input?.totalCallDurationSeconds !== undefined
          ? parseRequiredNonNegativeInt(input.totalCallDurationSeconds, 'مدت تماس (ثانیه)')
          : existing.totalCallDurationSeconds;
      const nextPresentations =
        input?.presentations !== undefined
          ? parseRequiredNonNegativeInt(input.presentations, 'معرفی / پرزنت')
          : existing.presentations;

      const salesPayload =
        input?.sales !== undefined
          ? normalizeAndCalculateSales(input.sales)
          : normalizeAndCalculateSales(existing.sales || []);

      const nextFollowUps =
        input?.followUps !== undefined
          ? parseNullableNonNegativeInt(input.followUps, 'پیگیری‌ها')
          : existing.followUps;
      const nextCompletedFollowUps =
        input?.completedFollowUps !== undefined
          ? parseNullableNonNegativeInt(input.completedFollowUps, 'پیگیری‌های انجام‌شده')
          : existing.completedFollowUps;
      const nextPendingFollowUps =
        input?.pendingFollowUps !== undefined
          ? parseNullableNonNegativeInt(input.pendingFollowUps, 'پیگیری‌های باقی‌مانده')
          : existing.pendingFollowUps;
      const nextNotes =
        input?.notes !== undefined
          ? typeof input.notes === 'string'
            ? input.notes.trim()
            : ''
          : existing.notes;

      const nextValues = {
        reportDate: existing.reportDate,
        totalCalls: nextTotalCalls,
        totalCallDurationSeconds: nextDuration,
        presentations: nextPresentations,
        sales: salesPayload.sales,
        salesCount: salesPayload.salesCount,
        salesAmountToman: salesPayload.salesAmountToman,
        followUps: nextFollowUps,
        completedFollowUps: nextCompletedFollowUps,
        pendingFollowUps: nextPendingFollowUps,
        notes: nextNotes,
      };

      const changedFields = computeChangedFields(prevValues, nextValues);
      if (changedFields.length === 0) {
        throw new AppError(
          'NO_CHANGES_DETECTED',
          'No field values changed.',
          400,
          'هیچ تغییری نسبت به مقدار فعلی گزارش ثبت نشده است.'
        );
      }

      // Flag any commission records referencing this report (NEVER recalculate or overwrite them!).
      affectedCommissions = commissionsStore.items
        .filter((rec) => rec.reportId === existing.id && rec.status !== 'cancelled')
        .map((rec) => ({
          id: rec.id,
          saleId: rec.saleId,
          status: rec.status,
          baseSalesAmountToman: rec.baseSalesAmountToman,
          commissionAmountToman: rec.commissionAmountToman,
        }));

      const timestamp = nowIso();
      const existingHistory = Array.isArray(existing.correctionHistory) ? existing.correctionHistory : [];
      const originalSnapshot = existing.originalSnapshot || prevValues;

      correctionEntry = {
        id: generateId('cor'),
        correctionNumber: existingHistory.length + 1,
        archiveId: closedArchive.id,
        archivePeriodNumber: closedArchive.periodNumber,
        archivePeriodLabel: closedArchive.periodLabel,
        correctedAt: timestamp,
        correctedBy: actor.id,
        correctedByName: actor.name,
        reason,
        previousValues: prevValues,
        newValues: nextValues,
        changedFields,
        affectedCommissionIds: affectedCommissions.map((c) => c.id),
      };

      updatedReport = {
        ...existing,
        totalCalls: nextTotalCalls,
        totalCallDurationSeconds: nextDuration,
        presentations: nextPresentations,
        sales: salesPayload.sales,
        salesCount: salesPayload.salesCount,
        salesAmountToman: salesPayload.salesAmountToman,
        followUps: nextFollowUps,
        completedFollowUps: nextCompletedFollowUps,
        pendingFollowUps: nextPendingFollowUps,
        notes: nextNotes,
        originalSnapshot,
        correctionHistory: [...existingHistory, correctionEntry],
        updatedAt: timestamp,
        updatedBy: actor.id,
      };

      store.items[index] = updatedReport;
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actor.id,
      action: 'PERIOD_REPORT_CORRECTED',
      entityType: 'dailyReport',
      entityId: updatedReport.id,
      details: {
        archiveId: closedArchive.id,
        archivePeriodNumber: closedArchive.periodNumber,
        correctionId: correctionEntry.id,
        correctionNumber: correctionEntry.correctionNumber,
        reason,
        changedFields: correctionEntry.changedFields,
        previousSalesAmountToman: correctionEntry.previousValues.salesAmountToman,
        newSalesAmountToman: correctionEntry.newValues.salesAmountToman,
        affectedCommissionIds: correctionEntry.affectedCommissionIds,
      },
    },
    options
  );

  return {
    report: normalizeReportForOutput(updatedReport, usersMap, archivesStore.items, {
      includeCorrectionDetails: true,
    }),
    correction: correctionEntry,
    affectedCommissions,
  };
}
