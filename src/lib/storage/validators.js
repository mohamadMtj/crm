import { SCHEMA_VERSION, ROLES, DEFAULT_BACKUP_RETENTION } from '../config.js';
import { AppError } from '../utils/errors.js';
import { nowIso } from '../utils/id.js';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
const DAY_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,40}$/;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/;

const FORBIDDEN_PII_KEYS = new Set([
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

function assert(condition, message, publicMessage = 'ساختار داده‌ها نامعتبر است.') {
  if (!condition) {
    throw new AppError('INVALID_SCHEMA', message, 400, publicMessage);
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isIsoDate(value) {
  return typeof value === 'string' && ISO_DATE_REGEX.test(value) && !Number.isNaN(Date.parse(value));
}

function isDayDate(value) {
  if (typeof value !== 'string' || !DAY_DATE_REGEX.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isNonNegativeInt(value) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function validateEnvelope(data, storeName) {
  assert(isPlainObject(data), `${storeName}: Root value must be an object.`);
  assert(
    data.schemaVersion === SCHEMA_VERSION,
    `${storeName}: Unsupported schemaVersion "${data.schemaVersion}".`
  );
  assert(isIsoDate(data.updatedAt), `${storeName}: updatedAt must be a valid ISO timestamp.`);
}

function validateCollectionEnvelope(data, storeName) {
  validateEnvelope(data, storeName);
  assert(Array.isArray(data.items), `${storeName}: items must be an array.`);
}

function checkNoForbiddenPiiKeys(obj, storeName) {
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_PII_KEYS.has(key.toLowerCase())) {
      throw new AppError(
        'FORBIDDEN_PII_FIELD',
        `${storeName}: Personal customer field "${key}" is not permitted.`,
        400,
        'ذخیره اطلاعات شخصی مشتریان مجاز نیست.'
      );
    }
  }
}

export function createDefaultStoreData(storeKey) {
  const updatedAt = nowIso();
  if (storeKey === 'settings') {
    return {
      schemaVersion: SCHEMA_VERSION,
      updatedAt,
      organizationName: 'مدیریت عملکرد فروش',
      currency: 'TOMAN',
      timezone: 'Asia/Tehran',
      network: {
        host: '0.0.0.0',
        port: 3000,
        lanOnly: true,
      },
      backup: {
        autoDailyEnabled: true,
        retentionDays: DEFAULT_BACKUP_RETENTION,
        lastDailyBackupAt: null,
      },
    };
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt,
    items: [],
  };
}

export const VALID_USER_STATUSES = ['active', 'suspended'];

export function normalizeUserStatus(status) {
  // Backward-compatible mapping for legacy Phase 0 records/backups that used "inactive".
  if (status === 'inactive') {
    return 'suspended';
  }
  return status;
}

export function validateUserRecord(item, index = 0) {
  const prefix = `users[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(isNonEmptyString(item.name), `${prefix}.name is required.`);
  assert(
    typeof item.username === 'string' && USERNAME_REGEX.test(item.username),
    `${prefix}.username must be 3-40 alphanumeric/dot/underscore/hyphen characters.`,
    'نام کاربری باید بین ۳ تا ۴۰ کاراکتر انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.'
  );
  assert(isNonEmptyString(item.passwordHash), `${prefix}.passwordHash is required.`);
  assert(
    item.role === ROLES.MANAGER || item.role === ROLES.AGENT,
    `${prefix}.role must be "manager" or "agent".`
  );
  const normalizedStatus = normalizeUserStatus(item.status);
  assert(
    normalizedStatus === 'active' || normalizedStatus === 'suspended',
    `${prefix}.status must be "active" or "suspended".`
  );
  assert(isIsoDate(item.createdAt), `${prefix}.createdAt must be an ISO timestamp.`);
  assert(isIsoDate(item.updatedAt), `${prefix}.updatedAt must be an ISO timestamp.`);
}

export function validateSessionRecord(item, index = 0) {
  const prefix = `sessions[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(isNonEmptyString(item.userId), `${prefix}.userId is required.`);
  assert(isNonEmptyString(item.tokenHash), `${prefix}.tokenHash is required.`);
  assert(
    item.role === ROLES.MANAGER || item.role === ROLES.AGENT,
    `${prefix}.role must be "manager" or "agent".`
  );
  assert(isIsoDate(item.createdAt), `${prefix}.createdAt must be an ISO timestamp.`);
  assert(isIsoDate(item.expiresAt), `${prefix}.expiresAt must be an ISO timestamp.`);
  assert(isIsoDate(item.lastSeenAt), `${prefix}.lastSeenAt must be an ISO timestamp.`);
}

function isNullableNonNegativeInt(value) {
  return value === null || isNonNegativeInt(value);
}

export function validateSaleEntry(sale, prefix) {
  assert(isPlainObject(sale), `${prefix} must be an object.`);
  checkNoForbiddenPiiKeys(sale, prefix);
  assert(isNonEmptyString(sale.id), `${prefix}.id is required.`);
  assert(
    isNonNegativeInt(sale.amountToman),
    `${prefix}.amountToman must be a non-negative integer.`,
    'مبلغ هر فروش باید یک عدد صحیح نامنفی (به تومان) باشد.'
  );
}

export function validateDailyReportRecord(item, index = 0) {
  const prefix = `dailyReports[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  checkNoForbiddenPiiKeys(item, prefix);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(isNonEmptyString(item.agentId), `${prefix}.agentId is required.`);
  assert(isDayDate(item.reportDate), `${prefix}.reportDate must be YYYY-MM-DD.`);
  assert(isNonNegativeInt(item.totalCalls), `${prefix}.totalCalls must be a non-negative integer.`);
  assert(
    isNonNegativeInt(item.totalCallDurationSeconds),
    `${prefix}.totalCallDurationSeconds must be a non-negative integer.`
  );
  assert(isNonNegativeInt(item.presentations), `${prefix}.presentations must be a non-negative integer.`);
  assert(isNonNegativeInt(item.salesCount), `${prefix}.salesCount must be a non-negative integer.`);
  assert(
    isNonNegativeInt(item.salesAmountToman),
    `${prefix}.salesAmountToman must be a non-negative integer.`
  );

  // Phase 2 supports individual sale entries; keep legacy Phase 0 records without `sales` readable.
  if (item.sales !== undefined) {
    assert(Array.isArray(item.sales), `${prefix}.sales must be an array.`);
    const saleIds = new Set();
    let computedSum = 0;
    item.sales.forEach((sale, saleIdx) => {
      validateSaleEntry(sale, `${prefix}.sales[${saleIdx}]`);
      assert(!saleIds.has(sale.id), `${prefix}.sales: Duplicate sale id "${sale.id}".`);
      saleIds.add(sale.id);
      computedSum += sale.amountToman;
    });
    assert(
      item.salesCount === item.sales.length,
      `${prefix}.salesCount (${item.salesCount}) does not match sales.length (${item.sales.length}).`,
      'تعداد فروش با تعداد اقلام فروش هم‌خوانی ندارد.'
    );
    assert(
      item.salesAmountToman === computedSum,
      `${prefix}.salesAmountToman (${item.salesAmountToman}) does not match sum of sales (${computedSum}).`,
      'مجموع مبلغ فروش با جمع اقلام فروش هم‌خوانی ندارد.'
    );
  }

  assert(
    isNullableNonNegativeInt(item.followUps),
    `${prefix}.followUps must be a non-negative integer or null.`
  );
  assert(
    isNullableNonNegativeInt(item.completedFollowUps),
    `${prefix}.completedFollowUps must be a non-negative integer or null.`
  );
  assert(
    isNullableNonNegativeInt(item.pendingFollowUps),
    `${prefix}.pendingFollowUps must be a non-negative integer or null.`
  );
  assert(typeof item.notes === 'string', `${prefix}.notes must be a string.`);
  assert(
    Array.isArray(item.sourceImportIds) && item.sourceImportIds.every((id) => isNonEmptyString(id)),
    `${prefix}.sourceImportIds must be an array of non-empty strings.`
  );
  assert(isIsoDate(item.createdAt), `${prefix}.createdAt must be an ISO timestamp.`);
  assert(isIsoDate(item.updatedAt), `${prefix}.updatedAt must be an ISO timestamp.`);
  if (item.createdBy !== undefined) {
    assert(item.createdBy === null || isNonEmptyString(item.createdBy), `${prefix}.createdBy must be string or null.`);
  }
  if (item.updatedBy !== undefined) {
    assert(item.updatedBy === null || isNonEmptyString(item.updatedBy), `${prefix}.updatedBy must be string or null.`);
  }
  if (item.originalSnapshot !== undefined) {
    assert(item.originalSnapshot === null || isPlainObject(item.originalSnapshot), `${prefix}.originalSnapshot must be an object or null.`);
  }
  if (item.correctionHistory !== undefined) {
    assert(Array.isArray(item.correctionHistory), `${prefix}.correctionHistory must be an array.`);
    item.correctionHistory.forEach((entry, cIdx) => {
      const cPrefix = `${prefix}.correctionHistory[${cIdx}]`;
      assert(isPlainObject(entry), `${cPrefix} must be an object.`);
      assert(isNonEmptyString(entry.id), `${cPrefix}.id is required.`);
      assert(isNonEmptyString(entry.archiveId), `${cPrefix}.archiveId is required.`);
      assert(isNonEmptyString(entry.reason), `${cPrefix}.reason is required.`);
      assert(isIsoDate(entry.correctedAt), `${cPrefix}.correctedAt must be an ISO timestamp.`);
      assert(isPlainObject(entry.previousValues), `${cPrefix}.previousValues must be an object.`);
      assert(isPlainObject(entry.newValues), `${cPrefix}.newValues must be an object.`);
    });
  }
}

export function validateReportImportRecord(item, index = 0) {
  const prefix = `reportImports[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(
    ['text', 'image', 'mixed'].includes(item.sourceType),
    `${prefix}.sourceType must be "text", "image", or "mixed".`
  );
  assert(
    item.originalText === null || typeof item.originalText === 'string',
    `${prefix}.originalText must be string or null.`
  );
  assert(
    item.originalFilePath === null || typeof item.originalFilePath === 'string',
    `${prefix}.originalFilePath must be string or null.`
  );
  assert(isIsoDate(item.importedAt), `${prefix}.importedAt must be an ISO timestamp.`);
  assert(
    ['pending', 'parsed', 'processing', 'needs_review', 'partially_approved', 'approved', 'failed', 'archived'].includes(item.status),
    `${prefix}.status is invalid.`
  );
  if (item.createdBy !== undefined) {
    assert(item.createdBy === null || isNonEmptyString(item.createdBy), `${prefix}.createdBy must be string or null.`);
  }
  if (item.draftIds !== undefined) {
    assert(
      Array.isArray(item.draftIds) && item.draftIds.every((id) => isNonEmptyString(id)),
      `${prefix}.draftIds must be an array of strings.`
    );
  }
  if (item.warnings !== undefined) {
    assert(Array.isArray(item.warnings), `${prefix}.warnings must be an array.`);
  }
  if (item.errors !== undefined) {
    assert(Array.isArray(item.errors), `${prefix}.errors must be an array.`);
  }
  if (item.updatedAt !== undefined) {
    assert(isIsoDate(item.updatedAt), `${prefix}.updatedAt must be an ISO timestamp.`);
  }
}

export function validateReportDraftRecord(item, index = 0) {
  const prefix = `reportDrafts[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(isNonEmptyString(item.importId), `${prefix}.importId is required.`);
  assert(
    item.extractedData === null || isPlainObject(item.extractedData),
    `${prefix}.extractedData must be an object or null.`
  );
  if (isPlainObject(item.extractedData)) {
    checkNoForbiddenPiiKeys(item.extractedData, `${prefix}.extractedData`);
    if (Array.isArray(item.extractedData.sales)) {
      item.extractedData.sales.forEach((sale, sIdx) => {
        if (isPlainObject(sale)) {
          checkNoForbiddenPiiKeys(sale, `${prefix}.extractedData.sales[${sIdx}]`);
        }
      });
    }
  }
  assert(
    Array.isArray(item.validationErrors),
    `${prefix}.validationErrors must be an array.`
  );
  assert(
    ['draft', 'needs_review', 'approved', 'rejected'].includes(item.status),
    `${prefix}.status is invalid.`
  );
  assert(isIsoDate(item.createdAt), `${prefix}.createdAt must be an ISO timestamp.`);
  assert(isIsoDate(item.updatedAt), `${prefix}.updatedAt must be an ISO timestamp.`);
  if (item.sourceType !== undefined) {
    assert(
      item.sourceType === 'text' || item.sourceType === 'image',
      `${prefix}.sourceType must be "text" or "image".`
    );
  }
  if (item.approvedReportId !== undefined) {
    assert(
      item.approvedReportId === null || isNonEmptyString(item.approvedReportId),
      `${prefix}.approvedReportId must be string or null.`
    );
  }
}

export function validateSalesTargetRecord(item, index = 0) {
  const prefix = `salesTargets[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(item.scope === 'agent' || item.scope === 'team', `${prefix}.scope must be "agent" or "team".`);
  assert(
    item.scope === 'team' ? item.agentId === null : isNonEmptyString(item.agentId),
    `${prefix}.agentId invalid for scope "${item.scope}".`
  );
  assert(isNonEmptyString(item.name), `${prefix}.name is required.`);
  assert(['daily', 'weekly', 'monthly', 'custom'].includes(item.periodType), `${prefix}.periodType is invalid.`);
  assert(
    ['salesAmountToman', 'salesCount', 'totalCalls', 'presentations', 'followUps', 'completedFollowUps'].includes(item.metric),
    `${prefix}.metric is invalid.`
  );
  assert(typeof item.targetValue === 'number' && Number.isInteger(item.targetValue) && item.targetValue > 0, `${prefix}.targetValue must be a positive integer.`);
  assert(isDayDate(item.startDate), `${prefix}.startDate must be YYYY-MM-DD.`);
  assert(isDayDate(item.endDate), `${prefix}.endDate must be YYYY-MM-DD.`);
  assert(item.startDate <= item.endDate, `${prefix}.startDate must not exceed endDate.`);
  assert(item.status === 'active' || item.status === 'inactive', `${prefix}.status must be "active" or "inactive".`);
  assert(isNonEmptyString(item.unit), `${prefix}.unit is required.`);
  assert(Array.isArray(item.history), `${prefix}.history must be an array.`);
  assert(isIsoDate(item.createdAt), `${prefix}.createdAt must be ISO timestamp.`);
  assert(isIsoDate(item.updatedAt), `${prefix}.updatedAt must be ISO timestamp.`);
}

export function validateCommissionPolicyRecord(item, index = 0) {
  const prefix = `commissionPolicies[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(isNonEmptyString(item.name), `${prefix}.name is required.`);
  assert(['fixed_per_sale', 'percentage', 'tiered', 'manual'].includes(item.method), `${prefix}.method is invalid.`);
  assert(item.scope === 'agent' || item.scope === 'team', `${prefix}.scope must be "agent" or "team".`);
  assert(
    item.scope === 'team' ? item.agentId === null : isNonEmptyString(item.agentId),
    `${prefix}.agentId invalid for scope "${item.scope}".`
  );
  assert(isDayDate(item.effectiveFrom), `${prefix}.effectiveFrom must be YYYY-MM-DD.`);
  assert(item.effectiveTo === null || isDayDate(item.effectiveTo), `${prefix}.effectiveTo must be YYYY-MM-DD or null.`);
  assert(['draft', 'active', 'inactive'].includes(item.status), `${prefix}.status must be draft/active/inactive.`);
  if (item.fixedAmountToman !== null) {
    assert(isNonNegativeInt(item.fixedAmountToman), `${prefix}.fixedAmountToman must be non-negative integer or null.`);
  }
  if (item.ratePercent !== null) {
    assert(typeof item.ratePercent === 'number' && Number.isFinite(item.ratePercent) && item.ratePercent >= 0 && item.ratePercent <= 100, `${prefix}.ratePercent invalid.`);
  }
  assert(Array.isArray(item.tiers), `${prefix}.tiers must be an array.`);
  assert(isIsoDate(item.createdAt), `${prefix}.createdAt must be ISO timestamp.`);
  assert(isIsoDate(item.updatedAt), `${prefix}.updatedAt must be ISO timestamp.`);
}

export function validateCommissionRecord(item, index = 0) {
  const prefix = `commissionRecords[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(isNonEmptyString(item.agentId), `${prefix}.agentId is required.`);
  assert(item.policyId === null || isNonEmptyString(item.policyId), `${prefix}.policyId must be string or null.`);
  assert(['fixed_per_sale', 'percentage', 'tiered', 'manual'].includes(item.method), `${prefix}.method is invalid.`);
  assert(isNonNegativeInt(item.baseSalesAmountToman), `${prefix}.baseSalesAmountToman must be non-negative integer.`);
  assert(isNonNegativeInt(item.commissionAmountToman), `${prefix}.commissionAmountToman must be non-negative integer.`);
  assert(
    ['pending_calculation', 'calculated', 'awaiting_approval', 'approved', 'paid', 'cancelled'].includes(item.status),
    `${prefix}.status is invalid.`
  );
  assert(isDayDate(item.periodDate), `${prefix}.periodDate must be YYYY-MM-DD.`);
  assert(Array.isArray(item.adjustmentHistory), `${prefix}.adjustmentHistory must be an array.`);
  assert(isIsoDate(item.createdAt), `${prefix}.createdAt must be ISO timestamp.`);
  assert(isIsoDate(item.updatedAt), `${prefix}.updatedAt must be ISO timestamp.`);
}

export function validateAgentEvaluationRecord(item, index = 0) {
  const prefix = `agentEvaluations[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(isNonEmptyString(item.agentId), `${prefix}.agentId is required.`);
  assert(isDayDate(item.periodStart), `${prefix}.periodStart must be YYYY-MM-DD.`);
  assert(isDayDate(item.periodEnd), `${prefix}.periodEnd must be YYYY-MM-DD.`);
  assert(typeof item.visibleToAgent === 'boolean', `${prefix}.visibleToAgent must be boolean.`);
  assert(typeof item.privateManagerNotes === 'string', `${prefix}.privateManagerNotes must be string.`);
  assert(typeof item.visibleSummary === 'string', `${prefix}.visibleSummary must be string.`);
  assert(Array.isArray(item.strengths), `${prefix}.strengths must be an array.`);
  assert(Array.isArray(item.improvements), `${prefix}.improvements must be an array.`);
  assert(isPlainObject(item.metricsSnapshot), `${prefix}.metricsSnapshot must be an object.`);
  assert(isIsoDate(item.createdAt), `${prefix}.createdAt must be ISO timestamp.`);
  assert(isIsoDate(item.updatedAt), `${prefix}.updatedAt must be ISO timestamp.`);
}

export function validateMonthlySalesArchiveRecord(item, index = 0) {
  const prefix = `monthlySalesArchives[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(
    Number.isInteger(item.periodNumber) && item.periodNumber >= 1,
    `${prefix}.periodNumber must be a positive integer.`
  );
  assert(isDayDate(item.startDate), `${prefix}.startDate must be YYYY-MM-DD.`);
  assert(isDayDate(item.endDate), `${prefix}.endDate must be YYYY-MM-DD.`);
  assert(item.startDate <= item.endDate, `${prefix}.startDate must not exceed endDate.`);
  assert(isDayDate(item.nextPeriodStartDate), `${prefix}.nextPeriodStartDate must be YYYY-MM-DD.`);
  assert(item.nextPeriodStartDate > item.endDate, `${prefix}.nextPeriodStartDate must be after endDate.`);
  assert(isIsoDate(item.closedAt), `${prefix}.closedAt must be an ISO timestamp.`);
  assert(isNonEmptyString(item.closedBy), `${prefix}.closedBy is required.`);
  assert(typeof item.notes === 'string', `${prefix}.notes must be a string.`);
  if (item.integrityVersion !== undefined) {
    assert(
      item.integrityVersion === 1 || item.integrityVersion === 2,
      `${prefix}.integrityVersion must be 1 or 2.`
    );
  }
  assert(
    typeof item.integrityHash === 'string' && SHA256_HEX_REGEX.test(item.integrityHash),
    `${prefix}.integrityHash must be a valid SHA-256 hex digest.`
  );
  assert(isPlainObject(item.teamTotals), `${prefix}.teamTotals must be an object.`);
  assert(isNonNegativeInt(item.teamTotals.totalSalesAmountToman), `${prefix}.teamTotals.totalSalesAmountToman invalid.`);
  assert(isNonNegativeInt(item.teamTotals.totalSalesCount), `${prefix}.teamTotals.totalSalesCount invalid.`);
  assert(isNonNegativeInt(item.teamTotals.totalCalls), `${prefix}.teamTotals.totalCalls invalid.`);
  assert(isNonNegativeInt(item.teamTotals.totalPresentations), `${prefix}.teamTotals.totalPresentations invalid.`);
  assert(isPlainObject(item.financialSummary), `${prefix}.financialSummary must be an object.`);
  assert(Array.isArray(item.agentsSnapshot), `${prefix}.agentsSnapshot must be an array.`);
  item.agentsSnapshot.forEach((agentRow, aIdx) => {
    const aPrefix = `${prefix}.agentsSnapshot[${aIdx}]`;
    assert(isPlainObject(agentRow), `${aPrefix} must be an object.`);
    assert(isNonEmptyString(agentRow.agentId), `${aPrefix}.agentId is required.`);
    assert(isNonNegativeInt(agentRow.totalSalesAmountToman), `${aPrefix}.totalSalesAmountToman invalid.`);
    assert(isNonNegativeInt(agentRow.salesCount), `${aPrefix}.salesCount invalid.`);
  });
  assert(
    Array.isArray(item.reportIds) && item.reportIds.every((id) => isNonEmptyString(id)),
    `${prefix}.reportIds must be an array of non-empty strings.`
  );
  assert(isIsoDate(item.createdAt), `${prefix}.createdAt must be an ISO timestamp.`);
}

export function validateAuditLogRecord(item, index = 0) {
  const prefix = `auditLogs[${index}]`;
  assert(isPlainObject(item), `${prefix} must be an object.`);
  assert(isNonEmptyString(item.id), `${prefix}.id is required.`);
  assert(item.actorId === null || isNonEmptyString(item.actorId), `${prefix}.actorId must be string or null.`);
  assert(isNonEmptyString(item.action), `${prefix}.action is required.`);
  assert(isNonEmptyString(item.entityType), `${prefix}.entityType is required.`);
  assert(item.entityId === null || isNonEmptyString(item.entityId), `${prefix}.entityId must be string or null.`);
  assert(isIsoDate(item.timestamp), `${prefix}.timestamp must be an ISO timestamp.`);
  assert(isPlainObject(item.details), `${prefix}.details must be an object.`);
}

function assertUniqueIds(items, storeName) {
  const seen = new Set();
  for (const item of items) {
    assert(!seen.has(item.id), `${storeName}: Duplicate id "${item.id}".`);
    seen.add(item.id);
  }
}

export function validateStoreData(storeKey, data) {
  switch (storeKey) {
    case 'users': {
      validateCollectionEnvelope(data, 'users');
      const usernames = new Set();
      data.items.forEach((item, idx) => {
        validateUserRecord(item, idx);
        const normalized = item.username.toLowerCase();
        assert(
          !usernames.has(normalized),
          `users: Duplicate username "${item.username}".`,
          'این نام کاربری قبلاً ثبت شده است.'
        );
        usernames.add(normalized);
      });
      assertUniqueIds(data.items, 'users');
      return true;
    }

    case 'sessions': {
      validateCollectionEnvelope(data, 'sessions');
      data.items.forEach((item, idx) => validateSessionRecord(item, idx));
      assertUniqueIds(data.items, 'sessions');
      return true;
    }

    case 'dailyReports': {
      validateCollectionEnvelope(data, 'dailyReports');
      const agentDates = new Set();
      data.items.forEach((item, idx) => {
        validateDailyReportRecord(item, idx);
        const key = `${item.agentId}::${item.reportDate}`;
        assert(
          !agentDates.has(key),
          `dailyReports: Duplicate report for agent "${item.agentId}" on ${item.reportDate}.`,
          'برای هر کارشناس در هر تاریخ فقط یک گزارش نهایی مجاز است.'
        );
        agentDates.add(key);
      });
      assertUniqueIds(data.items, 'dailyReports');
      return true;
    }

    case 'reportImports': {
      validateCollectionEnvelope(data, 'reportImports');
      data.items.forEach((item, idx) => validateReportImportRecord(item, idx));
      assertUniqueIds(data.items, 'reportImports');
      return true;
    }

    case 'reportDrafts': {
      validateCollectionEnvelope(data, 'reportDrafts');
      data.items.forEach((item, idx) => validateReportDraftRecord(item, idx));
      assertUniqueIds(data.items, 'reportDrafts');
      return true;
    }

    case 'salesTargets': {
      validateCollectionEnvelope(data, 'salesTargets');
      data.items.forEach((item, idx) => validateSalesTargetRecord(item, idx));
      assertUniqueIds(data.items, 'salesTargets');
      return true;
    }

    case 'commissionPolicies': {
      validateCollectionEnvelope(data, 'commissionPolicies');
      data.items.forEach((item, idx) => validateCommissionPolicyRecord(item, idx));
      assertUniqueIds(data.items, 'commissionPolicies');
      return true;
    }

    case 'commissionRecords': {
      validateCollectionEnvelope(data, 'commissionRecords');
      data.items.forEach((item, idx) => validateCommissionRecord(item, idx));
      assertUniqueIds(data.items, 'commissionRecords');
      return true;
    }

    case 'agentEvaluations': {
      validateCollectionEnvelope(data, 'agentEvaluations');
      data.items.forEach((item, idx) => validateAgentEvaluationRecord(item, idx));
      assertUniqueIds(data.items, 'agentEvaluations');
      return true;
    }

    case 'monthlySalesArchives': {
      validateCollectionEnvelope(data, 'monthlySalesArchives');
      data.items.forEach((item, idx) => validateMonthlySalesArchiveRecord(item, idx));
      assertUniqueIds(data.items, 'monthlySalesArchives');
      const sorted = [...data.items].sort((a, b) => a.startDate.localeCompare(b.startDate));
      for (let i = 1; i < sorted.length; i += 1) {
        const prev = sorted[i - 1];
        const curr = sorted[i];
        assert(
          curr.startDate > prev.endDate,
          `monthlySalesArchives: Overlapping periods (${prev.startDate}..${prev.endDate} and ${curr.startDate}..${curr.endDate}).`,
          'بازه‌های زمانی دوره‌های بسته‌شده نباید هم‌پوشانی داشته باشند.'
        );
      }
      return true;
    }

    case 'auditLogs': {
      validateCollectionEnvelope(data, 'auditLogs');
      data.items.forEach((item, idx) => validateAuditLogRecord(item, idx));
      assertUniqueIds(data.items, 'auditLogs');
      return true;
    }

    case 'settings': {
      validateEnvelope(data, 'settings');
      assert(isNonEmptyString(data.organizationName), 'settings.organizationName is required.');
      assert(data.currency === 'TOMAN', 'settings.currency must be "TOMAN".');
      assert(isNonEmptyString(data.timezone), 'settings.timezone is required.');
      assert(isPlainObject(data.network), 'settings.network must be an object.');
      assert(isNonEmptyString(data.network.host), 'settings.network.host is required.');
      assert(
        Number.isInteger(data.network.port) && data.network.port > 0 && data.network.port <= 65535,
        'settings.network.port must be a valid TCP port.'
      );
      assert(typeof data.network.lanOnly === 'boolean', 'settings.network.lanOnly must be boolean.');
      assert(isPlainObject(data.backup), 'settings.backup must be an object.');
      assert(
        typeof data.backup.autoDailyEnabled === 'boolean',
        'settings.backup.autoDailyEnabled must be boolean.'
      );
      assert(
        Number.isInteger(data.backup.retentionDays) && data.backup.retentionDays >= 1,
        'settings.backup.retentionDays must be a positive integer.'
      );
      assert(
        data.backup.lastDailyBackupAt === null || isIsoDate(data.backup.lastDailyBackupAt),
        'settings.backup.lastDailyBackupAt must be ISO timestamp or null.'
      );
      return true;
    }

    default:
      throw new AppError('UNKNOWN_STORE', `Unknown store key "${storeKey}".`, 500, 'مخزن داده ناشناخته است.');
  }
}

export function sanitizeUser(user) {
  if (!user) return null;
  const { passwordHash, ...safe } = user;
  return {
    ...safe,
    status: normalizeUserStatus(safe.status),
  };
}
