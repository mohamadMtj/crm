import path from 'node:path';
import { ROLES, getPaths } from '../config.js';
import { findClosedArchiveInList } from '../period-closing/service.js';
import { withFileLock } from '../storage/file-lock.js';
import { appendAuditLog, mutateStore, readStore } from '../storage/json-store.js';
import { sanitizeUser } from '../storage/validators.js';
import { createDailyReport } from '../reports/service.js';
import { AppError } from '../utils/errors.js';
import { isValidDateOnly } from '../utils/date.js';
import { generateId, nowIso } from '../utils/id.js';
import { matchAgentByText } from './agent-matcher.js';
import { computeDraftValidationErrors, parseBulkReportText } from './parser.js';
import { runLocalPersianOcr } from './ocr.js';
import { MAX_IMPORT_IMAGES, validateAndStageUploadedImage } from './upload.js';

function parseNullableIntField(raw, fieldLabel) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return null;
  }
  const num = typeof raw === 'number' ? raw : Number(String(raw).replace(/,/g, '').trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
    throw new AppError(
      'INVALID_METRIC',
      `Invalid non-negative integer for ${fieldLabel}.`,
      400,
      `مقدار «${fieldLabel}» باید یک عدد صحیح نامنفی یا خالی باشد.`
    );
  }
  return num;
}

function normalizeDraftSales(rawSales) {
  if (!Array.isArray(rawSales)) return [];
  const normalized = [];

  for (let i = 0; i < rawSales.length; i += 1) {
    const entry = rawSales[i];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new AppError(
        'INVALID_SALE_AMOUNT',
        `Invalid sale entry at index ${i}.`,
        400,
        `ساختار فروش ${i + 1} نامعتبر است.`
      );
    }

    const rawAmount = entry.amountToman;
    if (
      rawAmount === null ||
      rawAmount === undefined ||
      (typeof rawAmount === 'string' && rawAmount.trim() === '')
    ) {
      normalized.push({
        id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : generateId('sal'),
        amountToman: null,
        raw: typeof entry.raw === 'string' ? entry.raw : '',
        status: 'ambiguous',
        warning: `مبلغ فروش ${i + 1} وارد نشده یا مبهم است.`,
      });
      continue;
    }

    const amount =
      typeof rawAmount === 'number'
        ? rawAmount
        : Number(String(rawAmount).replace(/,/g, '').trim());

    if (!Number.isFinite(amount) || !Number.isInteger(amount) || amount < 0) {
      throw new AppError(
        'INVALID_SALE_AMOUNT',
        `Invalid sale amount at index ${i}.`,
        400,
        `مبلغ فروش ${i + 1} باید یک عدد صحیح نامنفی (به تومان) باشد.`
      );
    }

    normalized.push({
      id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : generateId('sal'),
      amountToman: amount,
      raw: typeof entry.raw === 'string' ? entry.raw : String(amount),
      status: entry.status === 'manual' ? 'manual' : 'extracted',
      warning: null,
    });
  }

  return normalized;
}

function recomputeSalesSummary(extractedData) {
  const sales = Array.isArray(extractedData.sales) ? extractedData.sales : [];
  const hasAmbiguous = sales.some(
    (s) => typeof s.amountToman !== 'number' || !Number.isInteger(s.amountToman) || s.amountToman < 0
  );
  extractedData.salesCount = sales.length;
  extractedData.salesTotalAmbiguous = hasAmbiguous;
  extractedData.salesAmountToman = hasAmbiguous
    ? null
    : sales.reduce((sum, s) => sum + s.amountToman, 0);
}

function getBatchOpLockPath(options = {}) {
  return path.join(getPaths(options).dataDir, '.import-batch-op');
}

function isBatchEligibleForDeletion(batch, batchDrafts = []) {
  if (!batch) return false;
  if (batch.status === 'approved' || batch.status === 'partially_approved') return false;
  if (batch.approvalStatus === 'approved' || batch.approvalStatus === 'partially_approved') return false;
  return !batchDrafts.some((d) => d.status === 'approved' || Boolean(d.approvedReportId));
}

function computeBatchApprovalStatus(drafts) {
  const activeDrafts = drafts.filter((d) => d.status !== 'rejected');
  if (activeDrafts.length === 0) return 'needs_review';
  const approvedCount = activeDrafts.filter((d) => d.status === 'approved').length;
  if (approvedCount === 0) return 'needs_review';
  if (approvedCount === activeDrafts.length) return 'approved';
  return 'partially_approved';
}

export async function attachDuplicateChecksToDrafts(drafts, options = {}, preloadedStores = null) {
  const [reportsStore, usersStore, archivesStore] = preloadedStores
    ? [preloadedStores.reportsStore, preloadedStores.usersStore, preloadedStores.archivesStore]
    : await Promise.all([
        readStore('dailyReports', options),
        readStore('users', options),
        readStore('monthlySalesArchives', options),
      ]);

  const usersById = new Map(usersStore.items.map((u) => [u.id, sanitizeUser(u)]));
  const existingByKey = new Map();
  for (const r of reportsStore.items) {
    existingByKey.set(`${r.agentId}::${r.reportDate}`, r);
  }

  // Detect duplicates inside the same batch (ignoring already approved/rejected drafts)
  const batchGroups = new Map();
  for (const d of drafts) {
    if (d.status === 'rejected' || d.status === 'approved') continue;
    const aid = d.extractedData?.agentId;
    const dt = d.extractedData?.reportDate;
    if (!aid || !dt) continue;
    const key = `${aid}::${dt}`;
    if (!batchGroups.has(key)) batchGroups.set(key, []);
    batchGroups.get(key).push(d.id);
  }

  return drafts.map((draft) => {
    const aid = draft.extractedData?.agentId || null;
    const dt = draft.extractedData?.reportDate || null;
    const key = aid && dt ? `${aid}::${dt}` : null;
    const agent = aid ? usersById.get(aid) : null;

    let duplicateExisting = null;
    if (key && draft.status !== 'approved' && existingByKey.has(key)) {
      const existing = existingByKey.get(key);
      duplicateExisting = {
        id: existing.id,
        agentId: existing.agentId,
        agentName: agent ? agent.name : '',
        reportDate: existing.reportDate,
        totalCalls: existing.totalCalls,
        presentations: existing.presentations,
        salesCount: existing.salesCount,
        salesAmountToman: existing.salesAmountToman,
      };
    }

    const groupIds = key ? batchGroups.get(key) || [] : [];
    const conflictingDraftIds =
      draft.status !== 'approved' && draft.status !== 'rejected' && groupIds.length > 1
        ? groupIds.filter((id) => id !== draft.id)
        : [];

    const validationErrors =
      draft.status === 'approved' || draft.status === 'rejected'
        ? []
        : computeDraftValidationErrors(draft.extractedData || {});

    const closedArchive =
      dt && draft.status !== 'approved' ? findClosedArchiveInList(dt, archivesStore.items) : null;

    return {
      ...draft,
      agentName: agent ? agent.name : null,
      agentUsername: agent ? agent.username : null,
      validationErrors,
      duplicateExisting,
      duplicateInBatch: conflictingDraftIds.length > 0,
      conflictingDraftIds,
      isClosedPeriod: Boolean(closedArchive),
      closedArchiveId: closedArchive ? closedArchive.id : null,
      closedPeriodNumber: closedArchive ? closedArchive.periodNumber : null,
    };
  });
}

function buildDraftFromParsed(batchId, sourceType, parsed, sourceLabel = null) {
  const timestamp = nowIso();
  return {
    id: generateId('drf'),
    importId: batchId,
    sourceType,
    sourceLabel: sourceLabel || null,
    rawText: parsed.rawText || '',
    extractedData: parsed.extractedData,
    fieldStatus: parsed.fieldStatus,
    warnings: parsed.warnings || [],
    validationErrors: parsed.validationErrors || [],
    status: 'needs_review',
    approvedReportId: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

export async function createAndProcessImportBatch(
  { text = '', files = [] },
  actorId,
  options = {}
) {
  const trimmedText = typeof text === 'string' ? text.trim() : '';
  const imageFiles = Array.isArray(files) ? files.filter(Boolean) : [];

  if (!trimmedText && imageFiles.length === 0) {
    throw new AppError(
      'EMPTY_IMPORT',
      'No text or images provided for import.',
      400,
      'حداقل یک متن گزارش یا تصویر برای ورود گروهی لازم است.'
    );
  }

  if (imageFiles.length > MAX_IMPORT_IMAGES) {
    throw new AppError(
      'TOO_MANY_FILES',
      `Exceeded max import image limit (${MAX_IMPORT_IMAGES}).`,
      400,
      `حداکثر ${MAX_IMPORT_IMAGES} تصویر در هر نوبت مجاز است.`
    );
  }

  const usersStore = await readStore('users', options);
  const usersList = usersStore.items.map(sanitizeUser);

  const batchId = generateId('imp');
  const timestamp = nowIso();
  const sourceType =
    trimmedText && imageFiles.length > 0 ? 'mixed' : imageFiles.length > 0 ? 'image' : 'text';

  const batchWarnings = [];
  const batchErrors = [];
  const createdDrafts = [];

  // 1. Parse text reports (NEVER saved directly to daily-reports.json!)
  if (trimmedText) {
    const parsedReports = parseBulkReportText(trimmedText, usersList);
    if (parsedReports.length === 0) {
      batchWarnings.push('متن واردشده حاوی گزارش قابل تفکیک نبود.');
    } else {
      parsedReports.forEach((parsed, idx) => {
        createdDrafts.push(
          buildDraftFromParsed(batchId, 'text', parsed, `متن #${idx + 1}`)
        );
      });
    }
  }

  // 2. Validate, stage temporarily, run local OCR, and clean up every uploaded image
  const ocrRunner = options.ocrRunner || runLocalPersianOcr;

  for (let i = 0; i < imageFiles.length; i += 1) {
    const file = imageFiles[i];
    let staged = null;
    try {
      staged = await validateAndStageUploadedImage(file, options);
      const ocrResult = await ocrRunner(staged.stagedPath);
      const ocrText = ocrResult?.text ? String(ocrResult.text).trim() : '';

      if (!ocrText) {
        batchWarnings.push(`تصویر شماره ${i + 1}: متنی با OCR تشخیص داده نشد. می‌توانید متن را دستی وارد کنید.`);
        createdDrafts.push(
          buildDraftFromParsed(
            batchId,
            'image',
            parseBulkReportText('', usersList)[0] || {
              rawText: '',
              extractedData: {
                agentId: null,
                rawAgentName: '',
                reportDate: null,
                rawDate: '',
                totalCalls: null,
                totalCallDurationSeconds: null,
                presentations: null,
                sales: [],
                salesCount: 0,
                salesAmountToman: 0,
                salesTotalAmbiguous: false,
                followUps: null,
                completedFollowUps: null,
                pendingFollowUps: null,
                notes: '',
              },
              fieldStatus: {
                agent: 'missing',
                reportDate: 'missing',
                totalCalls: 'missing',
                totalCallDurationSeconds: 'missing',
                presentations: 'missing',
                sales: 'missing',
                followUps: 'missing',
                completedFollowUps: 'missing',
                pendingFollowUps: 'missing',
                notes: 'missing',
              },
              warnings: ['متنی از این تصویر استخراج نشد؛ لطفاً متن یا مقادیر را دستی وارد کنید.'],
              validationErrors: ['کارشناس مشخص نشده است.', 'تاریخ گزارش مشخص یا معتبر نیست.'],
            },
            `تصویر #${i + 1}`
          )
        );
      } else {
        const parsedFromImage = parseBulkReportText(ocrText, usersList);
        if (parsedFromImage.length === 0) {
          batchWarnings.push(`تصویر شماره ${i + 1}: متن OCR به قالب گزارش تجزیه نشد.`);
        } else {
          parsedFromImage.forEach((parsed, pIdx) => {
            createdDrafts.push(
              buildDraftFromParsed(
                batchId,
                'image',
                parsed,
                parsedFromImage.length > 1 ? `تصویر #${i + 1}-${pIdx + 1}` : `تصویر #${i + 1}`
              )
            );
          });
        }
      }
    } catch (error) {
      batchErrors.push(
        `تصویر شماره ${i + 1}: ${error.publicMessage || 'خطا در پردازش تصویر.'}`
      );
    } finally {
      if (staged) {
        await staged.cleanup();
      }
    }
  }

  const finalBatchStatus =
    createdDrafts.length === 0 && batchErrors.length > 0 ? 'failed' : 'needs_review';

  const batchRecord = {
    id: batchId,
    sourceType,
    originalText: trimmedText || null,
    originalFilePath: null, // Temporary image files are cleaned up after OCR
    importedAt: timestamp,
    updatedAt: timestamp,
    createdBy: actorId || null,
    status: finalBatchStatus,
    approvalStatus: finalBatchStatus,
    sourceCount: (trimmedText ? 1 : 0) + imageFiles.length,
    draftIds: createdDrafts.map((d) => d.id),
    warnings: batchWarnings,
    errors: batchErrors,
  };

  // Preflight: read and validate all stores required for duplicate/closed-period checks
  // BEFORE writing any import batch or draft so storage failures leave zero partial records.
  const [reportsStore, archivesStore] = await Promise.all([
    readStore('dailyReports', options),
    readStore('monthlySalesArchives', options),
  ]);
  const preloadedStores = { reportsStore, usersStore, archivesStore };
  const enrichedDrafts = await attachDuplicateChecksToDrafts(createdDrafts, options, preloadedStores);

  await mutateStore(
    'reportImports',
    (store) => {
      store.items.push(batchRecord);
      return store;
    },
    options
  );

  if (createdDrafts.length > 0) {
    await mutateStore(
      'reportDrafts',
      (store) => {
        store.items.push(...createdDrafts);
        return store;
      },
      options
    );
  }

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'IMPORT_BATCH_CREATED',
      entityType: 'reportImport',
      entityId: batchId,
      details: {
        sourceType,
        draftCount: createdDrafts.length,
        imageCount: imageFiles.length,
        status: finalBatchStatus,
        errorCount: batchErrors.length,
      },
    },
    options
  );

  return {
    batch: batchRecord,
    drafts: enrichedDrafts,
  };
}

export async function listImportBatches(options = {}) {
  const [importsStore, draftsStore] = await Promise.all([
    readStore('reportImports', options),
    readStore('reportDrafts', options),
  ]);

  const draftsByImport = new Map();
  for (const d of draftsStore.items) {
    if (!draftsByImport.has(d.importId)) draftsByImport.set(d.importId, []);
    draftsByImport.get(d.importId).push(d);
  }

  const batches = importsStore.items
    .map((batch) => {
      const batchDrafts = draftsByImport.get(batch.id) || [];
      const approvedCount = batchDrafts.filter((d) => d.status === 'approved' || Boolean(d.approvedReportId)).length;
      return {
        ...batch,
        counts: {
          total: batchDrafts.length,
          needsReview: batchDrafts.filter((d) => d.status === 'needs_review' || d.status === 'draft').length,
          approved: approvedCount,
          rejected: batchDrafts.filter((d) => d.status === 'rejected').length,
        },
        canDelete: isBatchEligibleForDeletion(batch, batchDrafts),
      };
    })
    .sort((a, b) => String(b.importedAt || '').localeCompare(String(a.importedAt || '')));

  return batches;
}

export async function getImportBatch(batchId, options = {}) {
  const importsStore = await readStore('reportImports', options);
  const batch = importsStore.items.find((b) => b.id === batchId);
  if (!batch) {
    throw new AppError('IMPORT_BATCH_NOT_FOUND', 'Import batch not found.', 404, 'دسته ورود گروهی یافت نشد.');
  }

  const draftsStore = await readStore('reportDrafts', options);
  const batchDrafts = draftsStore.items.filter((d) => d.importId === batchId);
  const enrichedDrafts = await attachDuplicateChecksToDrafts(batchDrafts, options);

  return {
    batch: {
      ...batch,
      canDelete: isBatchEligibleForDeletion(batch, batchDrafts),
    },
    drafts: enrichedDrafts,
  };
}

export async function updateImportDraft(batchId, draftId, patch, actorId, options = {}) {
  const usersStore = await readStore('users', options);
  const usersList = usersStore.items.map(sanitizeUser);
  let updatedDraft = null;

  await mutateStore(
    'reportDrafts',
    (store) => {
      const index = store.items.findIndex((d) => d.id === draftId && d.importId === batchId);
      if (index < 0) {
        throw new AppError('DRAFT_NOT_FOUND', 'Import draft not found.', 404, 'پیش‌نویس گزارش یافت نشد.');
      }

      const existing = store.items[index];
      if (existing.status === 'approved') {
        throw new AppError(
          'DRAFT_ALREADY_APPROVED',
          'Approved draft cannot be edited here.',
          409,
          'این پیش‌نویس قبلاً تأیید و ثبت رسمی شده است.'
        );
      }

      const nextData = structuredClone(existing.extractedData || {});
      const nextStatusMap = { ...(existing.fieldStatus || {}) };

      if (patch?.rawText !== undefined) {
        if (typeof patch.rawText !== 'string') {
          throw new AppError('INVALID_TEXT', 'rawText must be a string.', 400, 'متن گزارش نامعتبر است.');
        }
        existing.rawText = patch.rawText;
      }

      if (patch?.agentId !== undefined) {
        if (patch.agentId === null || patch.agentId === '') {
          nextData.agentId = null;
          nextStatusMap.agent = 'missing';
        } else {
          const targetAgent = usersList.find((u) => u.id === patch.agentId && u.role === ROLES.AGENT);
          if (!targetAgent) {
            throw new AppError('AGENT_NOT_FOUND', 'Invalid agentId.', 400, 'کارشناس انتخاب‌شده معتبر نیست.');
          }
          nextData.agentId = targetAgent.id;
          nextStatusMap.agent = 'manual';
        }
      }

      if (patch?.reportDate !== undefined) {
        if (patch.reportDate === null || patch.reportDate === '') {
          nextData.reportDate = null;
          nextStatusMap.reportDate = 'missing';
        } else if (!isValidDateOnly(patch.reportDate)) {
          throw new AppError(
            'INVALID_REPORT_DATE',
            'Invalid reportDate format.',
            400,
            'تاریخ گزارش نامعتبر است (YYYY-MM-DD).'
          );
        } else {
          nextData.reportDate = patch.reportDate;
          nextStatusMap.reportDate = 'manual';
        }
      }

      if (patch?.totalCalls !== undefined) {
        nextData.totalCalls = parseNullableIntField(patch.totalCalls, 'تعداد تماس');
        nextStatusMap.totalCalls = nextData.totalCalls === null ? 'missing' : 'manual';
      }

      if (patch?.totalCallDurationSeconds !== undefined) {
        nextData.totalCallDurationSeconds = parseNullableIntField(
          patch.totalCallDurationSeconds,
          'مدت مکالمه (ثانیه)'
        );
        nextStatusMap.totalCallDurationSeconds =
          nextData.totalCallDurationSeconds === null ? 'missing' : 'manual';
      }

      if (patch?.presentations !== undefined) {
        nextData.presentations = parseNullableIntField(patch.presentations, 'معرفی / پرزنت');
        nextStatusMap.presentations = nextData.presentations === null ? 'missing' : 'manual';
      }

      const salesCountHintEdited = patch?.salesCountHint !== undefined;
      if (salesCountHintEdited) {
        nextData.salesCountHint = parseNullableIntField(
          patch.salesCountHint,
          'تعداد فروش اعلام‌شده'
        );
      }

      if (patch?.sales !== undefined) {
        nextData.sales = normalizeDraftSales(patch.sales);
        recomputeSalesSummary(nextData);
      } else {
        recomputeSalesSummary(nextData);
      }

      // Recalculate declared-vs-extracted sales count conflict strictly;
      // NEVER silently alter or remove individual sale entries!
      const hasCountHint =
        typeof nextData.salesCountHint === 'number' && Number.isInteger(nextData.salesCountHint);
      const hasCountMismatch = hasCountHint && nextData.salesCountHint !== nextData.sales.length;
      nextData.salesCountConflict = hasCountMismatch;

      // Keep salesCountConflict warning in sync with actual mismatch state.
      const prevWarnings = Array.isArray(existing.warnings) ? existing.warnings : [];
      const nextWarnings = prevWarnings.filter(
        (w) => !String(w).startsWith('تعداد فروش ذکرشده در متن')
      );
      if (hasCountMismatch) {
        nextWarnings.push(
          `تعداد فروش ذکرشده در متن (${nextData.salesCountHint}) با تعداد اقلام استخراج‌شده (${nextData.sales.length}) متفاوت است.`
        );
      }

      if (patch?.sales !== undefined || salesCountHintEdited) {
        nextStatusMap.sales =
          nextData.salesTotalAmbiguous || nextData.salesCountConflict ? 'ambiguous' : 'manual';
      }

      if (patch?.followUps !== undefined) {
        nextData.followUps = parseNullableIntField(patch.followUps, 'کل پیگیری‌ها');
        nextStatusMap.followUps = nextData.followUps === null ? 'missing' : 'manual';
      }

      if (patch?.completedFollowUps !== undefined) {
        nextData.completedFollowUps = parseNullableIntField(
          patch.completedFollowUps,
          'پیگیری‌های انجام‌شده'
        );
        nextStatusMap.completedFollowUps =
          nextData.completedFollowUps === null ? 'missing' : 'manual';
      }

      if (patch?.pendingFollowUps !== undefined) {
        nextData.pendingFollowUps = parseNullableIntField(
          patch.pendingFollowUps,
          'پیگیری‌های باقی‌مانده'
        );
        nextStatusMap.pendingFollowUps =
          nextData.pendingFollowUps === null ? 'missing' : 'manual';
      }

      if (patch?.notes !== undefined) {
        nextData.notes = typeof patch.notes === 'string' ? patch.notes.trim() : '';
        nextStatusMap.notes = nextData.notes ? 'manual' : 'missing';
      }

      // If manager re-runs match from edited rawAgentName
      if (patch?.rawAgentName !== undefined && patch?.agentId === undefined) {
        const match = matchAgentByText(patch.rawAgentName, usersList);
        nextData.rawAgentName = String(patch.rawAgentName || '').trim();
        nextData.agentId = match.agentId;
        nextStatusMap.agent = match.status === 'matched' ? 'manual' : match.status;
      }

      const validationErrors = computeDraftValidationErrors(nextData);
      updatedDraft = {
        ...existing,
        rawText: existing.rawText,
        extractedData: nextData,
        fieldStatus: nextStatusMap,
        warnings: nextWarnings,
        validationErrors,
        status: existing.status === 'rejected' ? 'needs_review' : existing.status,
        updatedAt: nowIso(),
      };
      store.items[index] = updatedDraft;
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'IMPORT_DRAFT_UPDATED',
      entityType: 'reportDraft',
      entityId: draftId,
      details: {
        importId: batchId,
        agentId: updatedDraft.extractedData?.agentId || null,
        reportDate: updatedDraft.extractedData?.reportDate || null,
        salesCount: updatedDraft.extractedData?.salesCount ?? 0,
        salesCountHint: updatedDraft.extractedData?.salesCountHint ?? null,
        salesCountConflict: updatedDraft.extractedData?.salesCountConflict === true,
      },
    },
    options
  );

  const fullBatch = await getImportBatch(batchId, options);
  const enriched = fullBatch.drafts.find((d) => d.id === draftId);
  return { draft: enriched, batch: fullBatch.batch, drafts: fullBatch.drafts };
}

export async function removeImportDraft(batchId, draftId, actorId, options = {}) {
  await mutateStore(
    'reportDrafts',
    (store) => {
      const index = store.items.findIndex((d) => d.id === draftId && d.importId === batchId);
      if (index < 0) {
        throw new AppError('DRAFT_NOT_FOUND', 'Draft not found.', 404, 'پیش‌نویس گزارش یافت نشد.');
      }
      if (store.items[index].status === 'approved') {
        throw new AppError(
          'DRAFT_ALREADY_APPROVED',
          'Cannot remove an approved draft.',
          409,
          'پیش‌نویس تأییدشده قابل حذف نیست.'
        );
      }
      store.items[index] = {
        ...store.items[index],
        status: 'rejected',
        updatedAt: nowIso(),
      };
      return store;
    },
    options
  );

  await appendAuditLog(
    {
      actorId: actorId || null,
      action: 'IMPORT_DRAFT_REMOVED',
      entityType: 'reportDraft',
      entityId: draftId,
      details: { importId: batchId },
    },
    options
  );

  return getImportBatch(batchId, options);
}

/**
 * Safely deletes an unapproved bulk import batch and its associated drafts.
 * - Serialized with approveImportDrafts via the shared `.import-batch-op` lock.
 * - Strictly rejects deletion if ANY draft is approved or linked to an official report.
 * - Rolls back batch removal if draft removal fails.
 * - Logs minimal audit metadata (NO sensitive report contents).
 */
export async function deleteUnapprovedImportBatch(batchId, actorId, options = {}) {
  if (typeof batchId !== 'string' || !batchId.trim()) {
    throw new AppError(
      'INVALID_BATCH_ID',
      'Invalid import batch ID.',
      400,
      'شناسه دسته ورود گروهی نامعتبر است.'
    );
  }

  const cleanBatchId = batchId.trim();
  const usersStore = await readStore('users', options);
  const actor = usersStore.items.find((u) => u.id === actorId);
  if (!actor || actor.role !== ROLES.MANAGER) {
    throw new AppError(
      'FORBIDDEN',
      'Only managers can delete import batches.',
      403,
      'فقط مدیر سیستم مجاز به حذف دسته‌های ورود گروهی است.'
    );
  }

  const deletedAt = nowIso();
  let removedBatch = null;
  let removedDrafts = [];

  await withFileLock(getBatchOpLockPath(options), async () => {
    const [importsStore, draftsStore] = await Promise.all([
      readStore('reportImports', options),
      readStore('reportDrafts', options),
    ]);

    const batch = importsStore.items.find((b) => b.id === cleanBatchId);
    if (!batch) {
      throw new AppError(
        'IMPORT_BATCH_NOT_FOUND',
        `Import batch "${cleanBatchId}" not found.`,
        404,
        'دسته ورود گروهی موردنظر یافت نشد.'
      );
    }

    const batchDraftIdSet = new Set(Array.isArray(batch.draftIds) ? batch.draftIds : []);
    const associatedDrafts = draftsStore.items.filter(
      (d) => d.importId === cleanBatchId || batchDraftIdSet.has(d.id)
    );

    if (!isBatchEligibleForDeletion(batch, associatedDrafts)) {
      throw new AppError(
        'BATCH_HAS_APPROVED_DRAFTS',
        `Cannot delete import batch "${cleanBatchId}" because it contains approved drafts.`,
        409,
        'امکان حذف این دسته وجود ندارد زیرا یک یا چند پیش‌نویس آن تأیید و ثبت رسمی شده است.'
      );
    }

    const associatedIds = new Set(associatedDrafts.map((d) => d.id));
    removedBatch = batch;
    removedDrafts = associatedDrafts;

    await mutateStore(
      'reportImports',
      (store) => {
        store.items = store.items.filter((b) => b.id !== cleanBatchId);
        return store;
      },
      options
    );

    try {
      await mutateStore(
        'reportDrafts',
        (store) => {
          store.items = store.items.filter(
            (d) => d.importId !== cleanBatchId && !associatedIds.has(d.id)
          );
          return store;
        },
        options
      );
    } catch (error) {
      // Best-effort rollback so reportImports stays consistent with reportDrafts.
      try {
        await mutateStore(
          'reportImports',
          (store) => {
            if (!store.items.some((b) => b.id === removedBatch.id)) {
              store.items.push(removedBatch);
            }
            return store;
          },
          options
        );
      } catch {
        // Ignore rollback failure and rethrow original error.
      }
      throw error;
    }
  });

  await appendAuditLog(
    {
      actorId: actor.id,
      action: 'IMPORT_BATCH_DELETED',
      entityType: 'reportImport',
      entityId: cleanBatchId,
      details: {
        batchId: cleanBatchId,
        deletedDraftCount: removedDrafts.length,
        managerId: actor.id,
        timestamp: deletedAt,
      },
    },
    options
  );

  return {
    deletedBatchId: cleanBatchId,
    deletedDraftCount: removedDrafts.length,
    deletedAt,
  };
}

export async function approveImportDrafts(batchId, requestedDraftIds, actorId, options = {}) {
  if (!Array.isArray(requestedDraftIds) || requestedDraftIds.length === 0) {
    throw new AppError(
      'NO_DRAFTS_SELECTED',
      'No draftIds supplied for approval.',
      400,
      'حداقل یک پیش‌نویس برای تأیید انتخاب کنید.'
    );
  }

  return withFileLock(getBatchOpLockPath(options), async () => {
    const uniqueRequested = [...new Set(requestedDraftIds.filter((id) => typeof id === 'string' && id.trim()))];
    const initialBatch = await getImportBatch(batchId, options);
    const selectedDrafts = initialBatch.drafts.filter((d) => uniqueRequested.includes(d.id));

    if (selectedDrafts.length === 0) {
      throw new AppError('DRAFT_NOT_FOUND', 'No matching drafts found.', 404, 'پیش‌نویس انتخاب‌شده یافت نشد.');
    }

    // Track duplicates inside the selected approval set itself
    const selectedKeyCounts = new Map();
    for (const draft of selectedDrafts) {
      if (draft.status === 'approved' || draft.status === 'rejected') continue;
      const aid = draft.extractedData?.agentId;
      const dt = draft.extractedData?.reportDate;
      if (aid && dt) {
        const k = `${aid}::${dt}`;
        selectedKeyCounts.set(k, (selectedKeyCounts.get(k) || 0) + 1);
      }
    }

    const approved = [];
    const skipped = [];

    for (const draft of selectedDrafts) {
      if (draft.status === 'approved') {
        skipped.push({ draftId: draft.id, reason: 'قبلاً تأیید شده است.', code: 'ALREADY_APPROVED' });
        continue;
      }
      if (draft.status === 'rejected') {
        skipped.push({ draftId: draft.id, reason: 'این پیش‌نویس حذف شده است.', code: 'REJECTED' });
        continue;
      }

      const data = draft.extractedData || {};
      const errors = computeDraftValidationErrors(data);
      if (errors.length > 0) {
        skipped.push({
          draftId: draft.id,
          reason: errors.join(' '),
          code: 'VALIDATION_FAILED',
        });
        continue;
      }

      const key = `${data.agentId}::${data.reportDate}`;
      if ((selectedKeyCounts.get(key) || 0) > 1) {
        skipped.push({
          draftId: draft.id,
          reason: 'دو پیش‌نویس هم‌نام و هم‌تاریخ در این دسته وجود دارد. یکی را اصلاح یا حذف کنید.',
          code: 'DUPLICATE_IN_BATCH',
        });
        continue;
      }

      // Server-side authoritative creation & recalculation (Phase 2 service + lock!)
      try {
        const cleanSales = (data.sales || []).map((s) => ({
          id: s.id || generateId('sal'),
          amountToman: s.amountToman,
        }));

        const officialReport = await createDailyReport(
          {
            agentId: data.agentId,
            reportDate: data.reportDate,
            totalCalls: data.totalCalls,
            totalCallDurationSeconds: data.totalCallDurationSeconds,
            presentations: data.presentations,
            // Deliberately pass ONLY individual sales; createDailyReport recalculates totals!
            sales: cleanSales,
            followUps: data.followUps ?? null,
            completedFollowUps: data.completedFollowUps ?? null,
            pendingFollowUps: data.pendingFollowUps ?? null,
            notes: data.notes || '',
          },
          actorId,
          options
        );

        // Attach sourceImportIds on the newly saved official report
        await mutateStore(
          'dailyReports',
          (store) => {
            const rIdx = store.items.findIndex((r) => r.id === officialReport.id);
            if (rIdx >= 0) {
              const ids = new Set(store.items[rIdx].sourceImportIds || []);
              ids.add(batchId);
              store.items[rIdx] = {
                ...store.items[rIdx],
                sourceImportIds: [...ids],
              };
            }
            return store;
          },
          options
        );

        await mutateStore(
          'reportDrafts',
          (store) => {
            const dIdx = store.items.findIndex((d) => d.id === draft.id && d.importId === batchId);
            if (dIdx >= 0) {
              store.items[dIdx] = {
                ...store.items[dIdx],
                status: 'approved',
                approvedReportId: officialReport.id,
                validationErrors: [],
                updatedAt: nowIso(),
              };
            }
            return store;
          },
          options
        );

        approved.push({ draftId: draft.id, report: officialReport });
      } catch (error) {
        if (error && error.code === 'DUPLICATE_REPORT') {
          skipped.push({
            draftId: draft.id,
            reason: error.publicMessage || 'گزارش رسمی برای این کارشناس و تاریخ قبلاً ثبت شده است.',
            code: 'DUPLICATE_REPORT',
            existingReport: error.existingReport || null,
          });
        } else {
          skipped.push({
            draftId: draft.id,
            reason: error.publicMessage || 'خطا در ثبت گزارش رسمی.',
            code: error.code || 'APPROVAL_FAILED',
          });
        }
      }
    }

    // Recompute batch approval status from persisted drafts
    const draftsAfter = (await readStore('reportDrafts', options)).items.filter(
      (d) => d.importId === batchId
    );
    const nextBatchStatus = computeBatchApprovalStatus(draftsAfter);

    await mutateStore(
      'reportImports',
      (store) => {
        const idx = store.items.findIndex((b) => b.id === batchId);
        if (idx >= 0) {
          store.items[idx] = {
            ...store.items[idx],
            status: nextBatchStatus,
            approvalStatus: nextBatchStatus,
            updatedAt: nowIso(),
          };
        }
        return store;
      },
      options
    );

    await appendAuditLog(
      {
        actorId: actorId || null,
        action: 'IMPORT_DRAFTS_APPROVED',
        entityType: 'reportImport',
        entityId: batchId,
        details: {
          approvedCount: approved.length,
          skippedCount: skipped.length,
          nextBatchStatus,
          approvedReportIds: approved.map((a) => a.report.id),
        },
      },
      options
    );

    const refreshed = await getImportBatch(batchId, options);
    return {
      approved,
      skipped,
      batch: refreshed.batch,
      drafts: refreshed.drafts,
    };
  });
}
