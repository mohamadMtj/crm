import { ROLES } from '../config.js';
import { appendAuditLog, mutateStore, readStore } from '../storage/json-store.js';
import { sanitizeUser } from '../storage/validators.js';
import { compareDateOnly, isValidDateOnly } from '../utils/date.js';
import { AppError } from '../utils/errors.js';
import { generateId, nowIso } from '../utils/id.js';

export const COMMISSION_METHODS = {
  fixed_per_sale: 'مبلغ ثابت به ازای هر فروش تأییدشده',
  percentage: 'درصدی از مبلغ فروش تأییدشده',
  tiered: 'پلکانی بر اساس حجم فروش بازه',
  manual: 'ثبت دستی توسط مدیر',
};

export const COMMISSION_STATUS_LABELS = {
  pending_calculation: 'در انتظار محاسبه',
  calculated: 'محاسبه‌شده',
  awaiting_approval: 'در انتظار تأیید مدیر',
  approved: 'تأییدشده',
  paid: 'پرداخت‌شده',
  cancelled: 'لغوشده',
};

function parseNonNegInt(raw, label) {
  const num = typeof raw === 'number' ? raw : Number(String(raw ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
    throw new AppError(
      'INVALID_AMOUNT',
      `Invalid non-negative integer for ${label}.`,
      400,
      `مقدار «${label}» باید یک عدد صحیح نامنفی (به تومان) باشد.`
    );
  }
  return num;
}

function parseRatePercent(raw, label = 'درصد پورسانت') {
  const num = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim());
  if (!Number.isFinite(num) || num < 0 || num > 100) {
    throw new AppError(
      'INVALID_RATE',
      `Invalid percentage for ${label}.`,
      400,
      `مقدار «${label}» باید بین ۰ تا ۱۰۰ باشد.`
    );
  }
  return Math.round(num * 100) / 100;
}

function validateTiers(rawTiers) {
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) {
    throw new AppError(
      'INVALID_TIERS',
      'Tiered policy requires at least one tier.',
      400,
      'برای روش پلکانی، ثبت حداقل یک پله فروش الزامی است.'
    );
  }

  return rawTiers
    .map((t, idx) => ({
      minSalesToman: parseNonNegInt(t?.minSalesToman, `حداقل فروش پله ${idx + 1}`),
      ratePercent: parseRatePercent(t?.ratePercent, `درصد پله ${idx + 1}`),
    }))
    .sort((a, b) => a.minSalesToman - b.minSalesToman);
}

export function calculateCommissionAmountByPolicy(policy, baseSalesAmountToman, cumulativeSalesToman = null) {
  if (!policy) {
    throw new AppError('POLICY_NOT_FOUND', 'Policy missing.', 404, 'سیاست پورسانت یافت نشد.');
  }
  if (policy.status !== 'active') {
    throw new AppError(
      'POLICY_INACTIVE',
      'Cannot calculate commission under an inactive or draft policy.',
      400,
      'امکان محاسبه پورسانت با سیاست غیرفعال یا پیش‌نویس وجود ندارد. ابتدا سیاست را فعال کنید.'
    );
  }

  const base = parseNonNegInt(baseSalesAmountToman, 'مبلغ فروش پایه');

  switch (policy.method) {
    case 'fixed_per_sale':
      return parseNonNegInt(policy.fixedAmountToman, 'مبلغ ثابت هر فروش');

    case 'percentage': {
      const rate = parseRatePercent(policy.ratePercent, 'درصد پورسانت');
      return Math.round((base * rate) / 100);
    }

    case 'tiered': {
      const tiers = validateTiers(policy.tiers);
      const referenceAmount =
        typeof cumulativeSalesToman === 'number' && Number.isFinite(cumulativeSalesToman)
          ? cumulativeSalesToman
          : base;
      let matchedTier = null;
      for (const tier of tiers) {
        if (referenceAmount >= tier.minSalesToman) {
          matchedTier = tier;
        }
      }
      if (!matchedTier) return 0;
      return Math.round((base * matchedTier.ratePercent) / 100);
    }

    case 'manual':
      throw new AppError(
        'MANUAL_METHOD',
        'Manual policy requires explicit commissionAmountToman.',
        400,
        'در روش دستی، مبلغ پورسانت باید صراحتاً توسط مدیر وارد شود.'
      );

    default:
      throw new AppError('INVALID_METHOD', 'Unsupported commission method.', 400, 'روش محاسبه پورسانت نامعتبر است.');
  }
}

export async function listCommissionPolicies(options = {}) {
  const [policiesStore, usersStore] = await Promise.all([
    readStore('commissionPolicies', options),
    readStore('users', options),
  ]);
  const usersMap = new Map(usersStore.items.map((u) => [u.id, sanitizeUser(u)]));

  return policiesStore.items
    .map((p) => {
      const agent = p.agentId ? usersMap.get(p.agentId) : null;
      return {
        ...p,
        methodLabel: COMMISSION_METHODS[p.method] || p.method,
        agentName: p.scope === 'team' ? 'کل تیم' : agent ? agent.name : 'کارشناس نامشخص',
      };
    })
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

export async function createCommissionPolicy(input, actorId, options = {}) {
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  if (name.length < 2 || name.length > 100) {
    throw new AppError('INVALID_NAME', 'Invalid policy name.', 400, 'نام سیاست پورسانت باید بین ۲ تا ۱۰۰ کاراکتر باشد.');
  }

  const method = input?.method;
  if (!COMMISSION_METHODS[method]) {
    throw new AppError('INVALID_METHOD', 'Invalid commission method.', 400, 'روش محاسبه پورسانت نامعتبر است.');
  }

  const scope = input?.scope === 'agent' ? 'agent' : 'team';
  const agentId = scope === 'team' ? null : String(input?.agentId || '').trim();
  if (scope === 'agent') {
    const usersStore = await readStore('users', options);
    if (!usersStore.items.some((u) => u.id === agentId && u.role === ROLES.AGENT)) {
      throw new AppError('AGENT_NOT_FOUND', 'Agent not found.', 404, 'کارشناس انتخاب‌شده یافت نشد.');
    }
  }

  const effectiveFrom = String(input?.effectiveFrom || '').trim();
  const effectiveTo = input?.effectiveTo ? String(input.effectiveTo).trim() : null;
  if (!isValidDateOnly(effectiveFrom)) {
    throw new AppError('INVALID_DATE', 'Invalid effectiveFrom.', 400, 'تاریخ شروع اعتبار نامعتبر است.');
  }
  if (effectiveTo && (!isValidDateOnly(effectiveTo) || compareDateOnly(effectiveFrom, effectiveTo) > 0)) {
    throw new AppError('INVALID_DATE_RANGE', 'Invalid effective date range.', 400, 'تاریخ پایان اعتبار نامعتبر است.');
  }

  const fixedAmountToman =
    method === 'fixed_per_sale' ? parseNonNegInt(input?.fixedAmountToman, 'مبلغ ثابت هر فروش') : null;
  const ratePercent =
    method === 'percentage' ? parseRatePercent(input?.ratePercent, 'درصد پورسانت') : null;
  const tiers = method === 'tiered' ? validateTiers(input?.tiers) : [];

  const timestamp = nowIso();
  // Policies are ALWAYS created as `draft` (inactive) until manager explicitly activates them!
  const policy = {
    id: generateId('cpl'),
    name,
    method,
    scope,
    agentId,
    effectiveFrom,
    effectiveTo,
    fixedAmountToman,
    ratePercent,
    tiers,
    status: 'draft',
    notes: typeof input?.notes === 'string' ? input.notes.trim() : '',
    createdAt: timestamp,
    updatedAt: timestamp,
    createdBy: actorId || null,
    activatedAt: null,
    activatedBy: null,
  };

  await mutateStore(
    'commissionPolicies',
    (store) => {
      store.items.push(policy);
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'COMMISSION_POLICY_CREATED',
      entityType: 'commissionPolicy',
      entityId: policy.id,
      details: { name: policy.name, method: policy.method, scope: policy.scope, status: policy.status },
    },
    options
  );

  return policy;
}

export async function updateCommissionPolicyStatus(policyId, nextStatus, actorId, options = {}) {
  if (!['active', 'inactive'].includes(nextStatus)) {
    throw new AppError('INVALID_STATUS', 'Invalid policy status.', 400, 'وضعیت سیاست باید فعال یا غیرفعال باشد.');
  }

  let updated = null;
  await mutateStore(
    'commissionPolicies',
    (store) => {
      const idx = store.items.findIndex((p) => p.id === policyId);
      if (idx < 0) {
        throw new AppError('POLICY_NOT_FOUND', 'Policy not found.', 404, 'سیاست پورسانت یافت نشد.');
      }
      const existing = store.items[idx];
      const timestamp = nowIso();
      updated = {
        ...existing,
        status: nextStatus,
        updatedAt: timestamp,
        ...(nextStatus === 'active' ? { activatedAt: timestamp, activatedBy: actorId || null } : {}),
      };
      store.items[idx] = updated;
      return store;
    },
    options
  );

  if (nextStatus === 'active') {
    await appendAuditLog(
      {
        actorId: actorId || null,
        action: 'COMMISSION_POLICY_ACTIVATED',
        entityType: 'commissionPolicy',
        entityId: updated.id,
        details: { name: updated.name, method: updated.method },
      },
      options
    );
  }

  return updated;
}

function isDateWithinPolicy(dateStr, policy) {
  if (compareDateOnly(dateStr, policy.effectiveFrom) < 0) return false;
  if (policy.effectiveTo && compareDateOnly(dateStr, policy.effectiveTo) > 0) return false;
  return true;
}

export async function calculateCommissionsForPeriod(
  { policyId, dateFrom, dateTo, agentId = 'all', manualEntry = null },
  actorId,
  options = {}
) {
  // Handle manual commission entry explicitly
  if (manualEntry) {
    const targetAgentId = String(manualEntry.agentId || '').trim();
    const periodDate = String(manualEntry.periodDate || '').trim();
    const baseSalesAmountToman = parseNonNegInt(manualEntry.baseSalesAmountToman ?? 0, 'مبلغ فروش پایه');
    const commissionAmountToman = parseNonNegInt(manualEntry.commissionAmountToman, 'مبلغ پورسانت دستی');

    if (!isValidDateOnly(periodDate)) {
      throw new AppError('INVALID_DATE', 'Invalid periodDate.', 400, 'تاریخ پورسانت دستی نامعتبر است.');
    }

    const usersStore = await readStore('users', options);
    if (!usersStore.items.some((u) => u.id === targetAgentId && u.role === ROLES.AGENT)) {
      throw new AppError('AGENT_NOT_FOUND', 'Agent not found.', 404, 'کارشناس انتخاب‌شده یافت نشد.');
    }

    const timestamp = nowIso();
    const record = {
      id: generateId('cmr'),
      agentId: targetAgentId,
      reportId: manualEntry.reportId || null,
      saleId: manualEntry.saleId || null,
      policyId: null,
      method: 'manual',
      baseSalesAmountToman,
      commissionAmountToman,
      periodDate,
      status: 'awaiting_approval',
      notes: typeof manualEntry.notes === 'string' ? manualEntry.notes.trim() : '',
      adjustmentHistory: [],
      createdAt: timestamp,
      updatedAt: timestamp,
      approvedAt: null,
      approvedBy: null,
      paidAt: null,
      paidBy: null,
    };

    await mutateStore(
      'commissionRecords',
      (store) => {
        store.items.push(record);
        return store;
      },
      options
    );

    await appendAuditLog(
      {
        actorId: actorId || null,
        action: 'COMMISSION_CALCULATED',
        entityType: 'commissionRecord',
        entityId: record.id,
        details: { method: 'manual', agentId: record.agentId, commissionAmountToman },
      },
      options
    );

    return { created: [record], skippedDuplicates: 0, skippedMissingSaleId: 0 };
  }

  // Policy-based calculation requires an explicitly ACTIVE policy!
  const [policiesStore, reportsStore] = await Promise.all([
    readStore('commissionPolicies', options),
    readStore('dailyReports', options),
  ]);

  const policy = policiesStore.items.find((p) => p.id === policyId);
  if (!policy) {
    throw new AppError('POLICY_NOT_FOUND', 'Policy not found.', 404, 'سیاست پورسانت انتخاب‌شده یافت نشد.');
  }
  if (policy.status !== 'active') {
    throw new AppError(
      'POLICY_INACTIVE',
      'Policy is not active.',
      400,
      'این سیاست پورسانت هنوز فعال نشده است. محاسبه پورسانت فقط با سیاست فعال مجاز است.'
    );
  }
  if (policy.method === 'manual') {
    throw new AppError(
      'MANUAL_METHOD',
      'Use manualEntry for manual policies.',
      400,
      'برای سیاست دستی، مبلغ پورسانت را از بخش ثبت دستی وارد کنید.'
    );
  }

  if (!isValidDateOnly(dateFrom) || !isValidDateOnly(dateTo) || compareDateOnly(dateFrom, dateTo) > 0) {
    throw new AppError('INVALID_DATE_RANGE', 'Invalid date range.', 400, 'بازه تاریخ محاسبه نامعتبر است.');
  }

  const eligibleReports = reportsStore.items.filter((r) => {
    if (agentId && agentId !== 'all' && r.agentId !== agentId) return false;
    if (policy.scope === 'agent' && r.agentId !== policy.agentId) return false;
    if (compareDateOnly(r.reportDate, dateFrom) < 0 || compareDateOnly(r.reportDate, dateTo) > 0) return false;
    return isDateWithinPolicy(r.reportDate, policy);
  });

  // Compute cumulative sales per agent in this calculation window for tiered policies
  const cumulativeByAgent = new Map();
  for (const r of eligibleReports) {
    const sum = Array.isArray(r.sales)
      ? r.sales.reduce((s, x) => s + (Number(x.amountToman) || 0), 0)
      : Number(r.salesAmountToman || 0);
    cumulativeByAgent.set(r.agentId, (cumulativeByAgent.get(r.agentId) || 0) + sum);
  }

  let created = [];
  let skippedDuplicates = 0;
  let skippedMissingSaleId = 0;

  await mutateStore(
    'commissionRecords',
    (store) => {
      const existingKeys = new Set(
        store.items
          .filter((rec) => rec.status !== 'cancelled' && rec.reportId && rec.saleId && rec.policyId)
          .map((rec) => `${rec.reportId}::${rec.saleId}::${rec.policyId}`)
      );

      for (const report of eligibleReports) {
        if (!Array.isArray(report.sales) || report.sales.length === 0) continue;

        for (const sale of report.sales) {
          if (!sale || !sale.id) {
            skippedMissingSaleId += 1;
            continue;
          }
          const key = `${report.id}::${sale.id}::${policy.id}`;
          if (existingKeys.has(key)) {
            skippedDuplicates += 1;
            continue;
          }

          const amount = calculateCommissionAmountByPolicy(
            policy,
            sale.amountToman,
            cumulativeByAgent.get(report.agentId) || 0
          );

          const timestamp = nowIso();
          const newRecord = {
            id: generateId('cmr'),
            agentId: report.agentId,
            reportId: report.id,
            saleId: sale.id,
            policyId: policy.id,
            method: policy.method,
            baseSalesAmountToman: sale.amountToman,
            commissionAmountToman: amount,
            periodDate: report.reportDate,
            status: 'calculated',
            notes: '',
            adjustmentHistory: [],
            createdAt: timestamp,
            updatedAt: timestamp,
            approvedAt: null,
            approvedBy: null,
            paidAt: null,
            paidBy: null,
          };

          store.items.push(newRecord);
          existingKeys.add(key);
          created.push(newRecord);
        }
      }

      return store;
    },
    options
  );

  if (created.length > 0) {
    await appendAuditLog(
      {
        actorId: actorId || null,
        action: 'COMMISSION_CALCULATED',
        entityType: 'commissionPolicy',
        entityId: policy.id,
        details: {
          createdCount: created.length,
          skippedDuplicates,
          dateFrom,
          dateTo,
          totalCalculatedToman: created.reduce((s, r) => s + r.commissionAmountToman, 0),
        },
      },
      options
    );
  }

  return { created, skippedDuplicates, skippedMissingSaleId };
}

export async function listCommissionRecords(filters = {}, options = {}) {
  const [recordsStore, reportsStore, policiesStore, usersStore] = await Promise.all([
    readStore('commissionRecords', options),
    readStore('dailyReports', options),
    readStore('commissionPolicies', options),
    readStore('users', options),
  ]);

  const usersMap = new Map(usersStore.items.map((u) => [u.id, sanitizeUser(u)]));
  const policiesMap = new Map(policiesStore.items.map((p) => [p.id, p]));
  const salesLookup = new Map();
  for (const r of reportsStore.items) {
    for (const s of r.sales || []) {
      salesLookup.set(`${r.id}::${s.id}`, s.amountToman);
    }
  }

  const enriched = recordsStore.items
    .filter((rec) => {
      if (filters.agentId && filters.agentId !== 'all' && rec.agentId !== filters.agentId) return false;
      if (filters.status && filters.status !== 'all' && rec.status !== filters.status) return false;
      return true;
    })
    .map((rec) => {
      const agent = usersMap.get(rec.agentId);
      const policy = rec.policyId ? policiesMap.get(rec.policyId) : null;

      // Detect if underlying sale amount changed OR was removed after commission calculation!
      let affectedBySaleChange = false;
      let currentSaleAmountToman = null;
      if (rec.reportId && rec.saleId) {
        const key = `${rec.reportId}::${rec.saleId}`;
        if (!salesLookup.has(key)) {
          affectedBySaleChange = true;
        } else {
          currentSaleAmountToman = salesLookup.get(key);
          if (currentSaleAmountToman !== rec.baseSalesAmountToman) {
            affectedBySaleChange = true;
          }
        }
      }

      return {
        ...rec,
        agentName: agent ? agent.name : 'کارشناس نامشخص',
        agentUsername: agent ? agent.username : '',
        policyName: policy ? policy.name : rec.method === 'manual' ? 'ثبت دستی' : 'نامشخص',
        methodLabel: COMMISSION_METHODS[rec.method] || rec.method,
        statusLabel: COMMISSION_STATUS_LABELS[rec.status] || rec.status,
        affectedBySaleChange,
        currentSaleAmountToman,
      };
    })
    .sort((a, b) => String(b.periodDate).localeCompare(String(a.periodDate)));

  // Separate financial totals clearly!
  const totals = {
    calculatedCommissionToman: 0,
    awaitingApprovalToman: 0,
    approvedCommissionToman: 0,
    paidCommissionToman: 0,
    outstandingApprovedToman: 0,
    affectedCount: 0,
  };

  for (const r of enriched) {
    if (r.status === 'cancelled') continue;
    if (r.affectedBySaleChange) totals.affectedCount += 1;
    if (r.status === 'calculated') totals.calculatedCommissionToman += r.commissionAmountToman;
    if (r.status === 'awaiting_approval') totals.awaitingApprovalToman += r.commissionAmountToman;
    if (r.status === 'approved') {
      totals.approvedCommissionToman += r.commissionAmountToman;
      totals.outstandingApprovedToman += r.commissionAmountToman;
    }
    if (r.status === 'paid') {
      totals.approvedCommissionToman += r.commissionAmountToman;
      totals.paidCommissionToman += r.commissionAmountToman;
    }
  }

  return { records: enriched, totals };
}

export async function performCommissionAction(recordId, { action, newAmountToman, reason = '' }, actorId, options = {}) {
  let updated = null;
  let auditAction = null;

  await mutateStore(
    'commissionRecords',
    (store) => {
      const idx = store.items.findIndex((r) => r.id === recordId);
      if (idx < 0) {
        throw new AppError('RECORD_NOT_FOUND', 'Commission record not found.', 404, 'رکورد پورسانت یافت نشد.');
      }

      const rec = store.items[idx];
      const timestamp = nowIso();

      if (action === 'submit_approval') {
        if (rec.status !== 'calculated') {
          throw new AppError('INVALID_TRANSITION', 'Invalid transition.', 400, 'فقط رکورد محاسبه‌شده قابل ارسال برای تأیید است.');
        }
        updated = { ...rec, status: 'awaiting_approval', updatedAt: timestamp };
        auditAction = 'COMMISSION_ADJUSTED';
      } else if (action === 'approve') {
        if (rec.status !== 'calculated' && rec.status !== 'awaiting_approval') {
          throw new AppError('INVALID_TRANSITION', 'Invalid transition.', 400, 'این رکورد در وضعیت قابل تأیید نیست.');
        }
        updated = { ...rec, status: 'approved', approvedAt: timestamp, approvedBy: actorId || null, updatedAt: timestamp };
        auditAction = 'COMMISSION_APPROVED';
      } else if (action === 'mark_paid') {
        if (rec.status !== 'approved') {
          throw new AppError('INVALID_TRANSITION', 'Only approved commissions can be marked paid.', 400, 'فقط پورسانت تأییدشده می‌تواند به عنوان پرداخت‌شده ثبت شود.');
        }
        updated = { ...rec, status: 'paid', paidAt: timestamp, paidBy: actorId || null, updatedAt: timestamp };
        auditAction = 'COMMISSION_PAID';
      } else if (action === 'cancel') {
        if (rec.status === 'paid') {
          throw new AppError('CANNOT_CANCEL_PAID', 'Paid record cannot be cancelled.', 400, 'رکورد پرداخت‌شده قابل لغو نیست؛ از تعدیل مالی استفاده کنید.');
        }
        updated = { ...rec, status: 'cancelled', notes: reason || rec.notes, updatedAt: timestamp };
        auditAction = 'COMMISSION_ADJUSTED';
      } else if (action === 'adjust') {
        const nextAmt = parseNonNegInt(newAmountToman, 'مبلغ تعدیل‌شده');
        const noteText = String(reason || '').trim();
        if (!noteText) {
          throw new AppError('REASON_REQUIRED', 'Adjustment reason required.', 400, 'ثبت دلیل تعدیل پورسانت الزامی است.');
        }
        const entry = {
          previousAmountToman: rec.commissionAmountToman,
          nextAmountToman: nextAmt,
          previousStatus: rec.status,
          reason: noteText,
          adjustedAt: timestamp,
          adjustedBy: actorId || null,
        };
        updated = {
          ...rec,
          commissionAmountToman: nextAmt,
          // Never silently keep old approval after financial adjustment; require review!
          status: rec.status === 'paid' ? 'paid' : 'awaiting_approval',
          notes: noteText,
          adjustmentHistory: [...(rec.adjustmentHistory || []), entry],
          updatedAt: timestamp,
        };
        auditAction = 'COMMISSION_ADJUSTED';
      } else {
        throw new AppError('UNKNOWN_ACTION', 'Unknown commission action.', 400, 'عملیات درخواستی نامعتبر است.');
      }

      store.items[idx] = updated;
      return store;
    },
    options
  );

  if (auditAction) {
    await appendAuditLog(
      {
        actorId: actorId || null,
        action: auditAction,
        entityType: 'commissionRecord',
        entityId: updated.id,
        details: { action, status: updated.status, commissionAmountToman: updated.commissionAmountToman },
      },
      options
    );
  }

  return updated;
}

export async function listAgentOwnCommissions(agentUserId, options = {}) {
  const { records, totals } = await listCommissionRecords({ agentId: agentUserId }, options);
  // Strip internal policy identifiers and adjustment notes for agent privacy
  const safeRecords = records
    .filter((r) => r.status !== 'cancelled')
    .map((r) => ({
      id: r.id,
      periodDate: r.periodDate,
      baseSalesAmountToman: r.baseSalesAmountToman,
      commissionAmountToman: r.commissionAmountToman,
      status: r.status,
      statusLabel: r.statusLabel,
      approvedAt: r.approvedAt,
      paidAt: r.paidAt,
    }));

  return {
    records: safeRecords,
    totals: {
      calculatedCommissionToman: totals.calculatedCommissionToman,
      awaitingApprovalToman: totals.awaitingApprovalToman,
      approvedCommissionToman: totals.approvedCommissionToman,
      paidCommissionToman: totals.paidCommissionToman,
      outstandingApprovedToman: totals.outstandingApprovedToman,
    },
  };
}
