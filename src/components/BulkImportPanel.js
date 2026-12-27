'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import ConfirmDialog from './ui/ConfirmDialog.js';
import { Alert, EmptyState, Input, Select, Textarea } from './ui/FormControls.js';
import JalaliDateInput from './ui/JalaliDateInput.js';
import { IconCheck, IconImport, IconPlus, IconTrash } from './ui/Icons.js';
import { formatPersianDateOnly, formatPersianDateTime, formatToman } from '@/lib/utils/date.js';

const FIELD_STATUS_META = {
  extracted: { label: 'استخراج‌شده', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  missing: { label: 'نامشخص', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  ambiguous: { label: 'مبهم', cls: 'bg-amber-50 text-amber-800 border-amber-200' },
  manual: { label: 'اصلاح دستی', cls: 'bg-sky-50 text-sky-800 border-sky-200' },
};

const BATCH_STATUS_META = {
  processing: { label: 'در حال پردازش', tone: 'neutral' },
  needs_review: { label: 'نیاز به بررسی', tone: 'warn' },
  partially_approved: { label: 'تأیید جزئی', tone: 'warn' },
  approved: { label: 'تأییدشده', tone: 'ok' },
  failed: { label: 'ناموفق', tone: 'error' },
};

const SOURCE_TYPE_LABELS = { text: 'متن', image: 'تصویر', mixed: 'ترکیبی' };

function formatDateTime(iso) {
  return formatPersianDateTime(iso);
}

function parseIntOrNull(raw) {
  const cleaned = String(raw ?? '').replace(/,/g, '').trim();
  if (cleaned === '') return null;
  if (!/^\d+$/.test(cleaned)) return NaN;
  const num = Number(cleaned);
  return Number.isSafeInteger(num) && num >= 0 ? num : NaN;
}

function draftToFormState(draft) {
  const d = draft.extractedData || {};
  const totalSec = typeof d.totalCallDurationSeconds === 'number' ? d.totalCallDurationSeconds : null;
  return {
    agentId: d.agentId || '',
    reportDate: d.reportDate || '',
    totalCalls: d.totalCalls === null || d.totalCalls === undefined ? '' : String(d.totalCalls),
    durationMinutes: totalSec === null ? '' : String(Math.floor(totalSec / 60)),
    durationSeconds: totalSec === null ? '' : String(totalSec % 60),
    presentations: d.presentations === null || d.presentations === undefined ? '' : String(d.presentations),
    salesCountHint: d.salesCountHint === null || d.salesCountHint === undefined ? '' : String(d.salesCountHint),
    sales: Array.isArray(d.sales)
      ? d.sales.map((s, idx) => ({
          localKey: s.id || `${draft.id}_s_${idx}`,
          id: s.id,
          amountInput: s.amountToman === null || s.amountToman === undefined ? '' : String(s.amountToman),
          raw: s.raw || '',
          status: s.status || 'extracted',
          warning: s.warning || null,
        }))
      : [],
    notes: d.notes || '',
    rawText: draft.rawText || '',
  };
}

function FieldChip({ status }) {
  const meta = FIELD_STATUS_META[status] || FIELD_STATUS_META.missing;
  return (
    <span className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-medium ${meta.cls}`}>
      {meta.label}
    </span>
  );
}

function DraftReviewCard({ draft, agents, selected, onToggleSelect, onSaveDraft, onApproveDraft, onRemoveDraft, busy }) {
  const [form, setForm] = useState(() => draftToFormState(draft));
  const [showRawText, setShowRawText] = useState(draft.sourceType === 'image');
  const [dirty, setDirty] = useState(false);
  const [localError, setLocalError] = useState('');

  useEffect(() => {
    setForm(draftToFormState(draft));
    setDirty(false);
    setLocalError('');
  }, [draft.updatedAt, draft.status, draft.id]);

  const liveSales = useMemo(() => {
    let sum = 0;
    let hasInvalid = false;
    for (const s of form.sales) {
      const parsed = parseIntOrNull(s.amountInput);
      if (parsed === null || Number.isNaN(parsed)) hasInvalid = true;
      else sum += parsed;
    }
    const declaredCount = parseIntOrNull(form.salesCountHint);
    const hasDeclaredInvalid = Number.isNaN(declaredCount);
    const hasDeclaredMismatch =
      !hasDeclaredInvalid && declaredCount !== null && declaredCount !== form.sales.length;
    return {
      count: form.sales.length,
      sum,
      hasInvalid,
      declaredCount: hasDeclaredInvalid ? null : declaredCount,
      hasDeclaredInvalid,
      hasDeclaredMismatch,
    };
  }, [form.sales, form.salesCountHint]);

  const canSelect =
    draft.status !== 'approved' &&
    draft.status !== 'rejected' &&
    !dirty &&
    (!draft.validationErrors || draft.validationErrors.length === 0) &&
    !draft.duplicateExisting &&
    !draft.duplicateInBatch &&
    !draft.isClosedPeriod;

  const isLocked = draft.status === 'approved' || draft.status === 'rejected';
  const hasBlockingWarning = Boolean(
    draft.duplicateExisting || draft.duplicateInBatch || draft.isClosedPeriod || (draft.validationErrors || []).length > 0
  );
  const fs = draft.fieldStatus || {};

  function patchForm(updates) {
    setDirty(true);
    setLocalError('');
    setForm((prev) => ({ ...prev, ...updates }));
  }

  function buildPatchPayload() {
    const calls = parseIntOrNull(form.totalCalls);
    const durMin = parseIntOrNull(form.durationMinutes);
    const durSec = parseIntOrNull(form.durationSeconds);
    const pres = parseIntOrNull(form.presentations);
    const salesCountHint = parseIntOrNull(form.salesCountHint);
    if (Number.isNaN(salesCountHint)) {
      setLocalError('تعداد فروش اعلام‌شده باید یک عدد صحیح نامنفی یا خالی باشد.');
      return null;
    }
    if ([calls, durMin, durSec, pres].some(Number.isNaN)) {
      setLocalError('مقادیر عددی باید عدد صحیح نامنفی یا خالی باشند.');
      return null;
    }

    const salesPayload = [];
    for (let i = 0; i < form.sales.length; i += 1) {
      const val = parseIntOrNull(form.sales[i].amountInput);
      if (Number.isNaN(val)) {
        setLocalError(`مبلغ فروش ${i + 1} نامعتبر است.`);
        return null;
      }
      salesPayload.push({
        ...(form.sales[i].id ? { id: form.sales[i].id } : {}),
        amountToman: val,
        raw: form.sales[i].raw || form.sales[i].amountInput,
        status: form.sales[i].status === 'manual' ? 'manual' : 'extracted',
      });
    }

    return {
      agentId: form.agentId || null,
      reportDate: form.reportDate || null,
      totalCalls: calls,
      totalCallDurationSeconds: durMin === null && durSec === null ? null : (durMin || 0) * 60 + (durSec || 0),
      presentations: pres,
      salesCountHint,
      sales: salesPayload,
      notes: form.notes,
      rawText: form.rawText,
    };
  }

  const accentBorder =
    draft.status === 'approved'
      ? 'border-r-4 border-r-emerald-600 bg-emerald-50/25'
      : draft.status === 'rejected'
      ? 'border-r-4 border-r-slate-300 bg-slate-50 opacity-75'
      : draft.duplicateInBatch
      ? 'border-r-4 border-r-red-500 bg-red-50/20'
      : hasBlockingWarning
      ? 'border-r-4 border-r-amber-500 bg-amber-50/20'
      : 'border-r-4 border-r-[var(--brand)] bg-white';

  return (
    <article className={`rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-4 ${accentBorder}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {!isLocked && (
            <input
              type="checkbox"
              checked={selected}
              disabled={!canSelect || busy}
              onChange={(e) => onToggleSelect(draft.id, e.target.checked)}
              aria-label="انتخاب برای تأیید گروهی"
              className="h-4 w-4 accent-[var(--brand)] cursor-pointer disabled:cursor-not-allowed"
            />
          )}
          <span className="text-sm font-semibold text-[var(--text-primary)]">{draft.sourceLabel || 'پیش‌نویس گزارش'}</span>
          <StatusBadge tone={draft.status === 'approved' ? 'ok' : draft.status === 'rejected' ? 'neutral' : hasBlockingWarning ? 'warn' : 'info'}>
            {draft.status === 'approved'
              ? 'ثبت رسمی شده'
              : draft.status === 'rejected'
              ? 'حذف‌شده'
              : canSelect
              ? 'آماده تأیید'
              : 'نیاز به اصلاح'}
          </StatusBadge>
          {dirty && !isLocked && <StatusBadge tone="warn">ذخیره‌نشده</StatusBadge>}
        </div>

        <button type="button" onClick={() => setShowRawText((p) => !p)} className="text-xs text-[var(--brand)] hover:underline cursor-pointer">
          {showRawText ? 'پنهان‌کردن متن خام' : 'مشاهده / ویرایش متن خام'}
        </button>
      </div>

      {draft.isClosedPeriod && (
        <Alert tone="error">
          <strong>دوره بسته‌شده:</strong> تاریخ این گزارش متعلق به دوره فروش بسته‌شده (شماره {draft.closedPeriodNumber}) است و امکان ثبت رسمی آن از طریق ورود گروهی وجود ندارد.
        </Alert>
      )}

      {draft.duplicateExisting && (
        <Alert tone="warn">
          <strong>گزارش تکراری:</strong> برای این کارشناس در تاریخ{' '}
          {formatPersianDateOnly(draft.duplicateExisting.reportDate)} قبلاً گزارش رسمی با{' '}
          {draft.duplicateExisting.totalCalls} تماس، {draft.duplicateExisting.salesCount} فروش و{' '}
          {formatToman(draft.duplicateExisting.salesAmountToman)} ثبت شده است. سیستم آن را بازنویسی نمی‌کند.
        </Alert>
      )}

      {draft.duplicateInBatch && (
        <Alert tone="error">
          <strong>تداخل داخل دسته:</strong> بیش از یک پیش‌نویس برای همین کارشناس و همین تاریخ وجود دارد. پیش از تأیید، یکی را اصلاح یا حذف کنید.
        </Alert>
      )}

      {Array.isArray(draft.warnings) && draft.warnings.length > 0 && !isLocked && (
        <ul className="rounded-[var(--radius-sm)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-3.5 py-2 text-xs text-[var(--status-warning-text)] space-y-1 list-disc list-inside">
          {draft.warnings.map((w, i) => <li key={i}>{w}</li>)}
        </ul>
      )}

      {Array.isArray(draft.validationErrors) && draft.validationErrors.length > 0 && !isLocked && (
        <Alert tone="error">
          <strong>نیاز به تکمیل پیش از تأیید:</strong> {draft.validationErrors.join(' • ')}
        </Alert>
      )}

      {localError && <Alert tone="error">{localError}</Alert>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] mb-1">
            <span>کارشناس</span><FieldChip status={fs.agent} />
          </label>
          <Select disabled={isLocked || busy} value={form.agentId} onChange={(e) => patchForm({ agentId: e.target.value })}>
            <option value="">انتخاب دستی کارشناس...</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.username}){a.status === 'suspended' ? ' - تعلیق‌شده' : ''}</option>
            ))}
          </Select>
          {draft.extractedData?.rawAgentName && (
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">تشخیص اولیه: «{draft.extractedData.rawAgentName}»</div>
          )}
        </div>

        <div>
          <label className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] mb-1">
            <span>تاریخ گزارش</span><FieldChip status={fs.reportDate} />
          </label>
          <JalaliDateInput disabled={isLocked || busy} value={form.reportDate} onChange={(val) => patchForm({ reportDate: val })} />
          {draft.extractedData?.rawDate && (
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">متن تاریخ: «{draft.extractedData.rawDate}»</div>
          )}
        </div>

        <div>
          <label className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] mb-1">
            <span>تعداد تماس</span><FieldChip status={fs.totalCalls} />
          </label>
          <Input type="number" min={0} dir="ltr" disabled={isLocked || busy} value={form.totalCalls} onChange={(e) => patchForm({ totalCalls: e.target.value })} placeholder="نامشخص" />
        </div>

        <div>
          <label className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] mb-1">
            <span>معرفی / پرزنت</span><FieldChip status={fs.presentations} />
          </label>
          <Input type="number" min={0} dir="ltr" disabled={isLocked || busy} value={form.presentations} onChange={(e) => patchForm({ presentations: e.target.value })} placeholder="نامشخص" />
        </div>

        <div>
          <label className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] mb-1">
            <span>مدت مکالمه (دقیقه)</span><FieldChip status={fs.totalCallDurationSeconds} />
          </label>
          <Input type="number" min={0} dir="ltr" disabled={isLocked || busy} value={form.durationMinutes} onChange={(e) => patchForm({ durationMinutes: e.target.value })} placeholder="نامشخص" />
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">مدت مکالمه (ثانیه)</label>
          <Input type="number" min={0} max={59} dir="ltr" disabled={isLocked || busy} value={form.durationSeconds} onChange={(e) => patchForm({ durationSeconds: e.target.value })} placeholder="0" />
        </div>

        <div>
          <label className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)] mb-1">
            <span>تعداد فروش اعلام‌شده</span>
            <FieldChip status={liveSales.hasDeclaredMismatch ? 'ambiguous' : draft.extractedData?.salesCountHint !== null && draft.extractedData?.salesCountHint !== undefined ? 'extracted' : 'missing'} />
          </label>
          <Input
            type="number"
            min={0}
            step={1}
            dir="ltr"
            error={liveSales.hasDeclaredInvalid || liveSales.hasDeclaredMismatch}
            disabled={isLocked || busy}
            value={form.salesCountHint}
            onChange={(e) => patchForm({ salesCountHint: e.target.value })}
            placeholder="نامشخص"
          />
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
            اقلام استخراج‌شده: {liveSales.count}
          </div>
        </div>
      </div>

      <div className="border-t border-[var(--border-subtle)] pt-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">اقلام فروش (تومان)</span>
            <FieldChip status={fs.sales} />
          </div>
          {!isLocked && (
            <Button
              variant="success"
              size="sm"
              disabled={busy}
              onClick={() =>
                patchForm({
                  sales: [...form.sales, { localKey: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, amountInput: '', raw: '', status: 'manual', warning: null }],
                })
              }
            >
              <IconPlus size={13} />
              افزودن فروش
            </Button>
          )}
        </div>

        {form.sales.length === 0 ? (
          <div className="text-xs text-[var(--text-muted)]">فروشی ثبت نشده است.</div>
        ) : (
          <div className="space-y-2">
            {form.sales.map((sale, idx) => {
              const parsed = parseIntOrNull(sale.amountInput);
              const isAmbiguous = parsed === null || Number.isNaN(parsed);
              return (
                <div key={sale.localKey} className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="w-14 font-medium text-[var(--text-secondary)]">فروش {idx + 1}:</span>
                  <Input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    error={isAmbiguous}
                    disabled={isLocked || busy}
                    value={sale.amountInput}
                    onChange={(e) =>
                      patchForm({
                        sales: form.sales.map((s) => (s.localKey === sale.localKey ? { ...s, amountInput: e.target.value, status: 'manual', warning: null } : s)),
                      })
                    }
                    placeholder="مبلغ دقیق به تومان"
                    className="w-44 min-h-[36px]"
                  />
                  <span className={isAmbiguous ? 'text-[var(--status-warning-text)] font-medium' : 'text-[var(--text-secondary)] tabular-nums'}>
                    {isAmbiguous ? (sale.raw ? `مبهم («${sale.raw}»)` : 'مبلغ نامشخص') : formatToman(parsed)}
                  </span>
                  {!isLocked && (
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={busy}
                      onClick={() => patchForm({ sales: form.sales.filter((s) => s.localKey !== sale.localKey) })}
                    >
                      <IconTrash size={12} />
                      حذف
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {liveSales.hasDeclaredMismatch && !isLocked && (
          <Alert tone="warn">
            تعداد فروش اعلام‌شده (<strong className="tabular-nums">{liveSales.declaredCount}</strong>) با تعداد اقلام فروش ثبت‌شده (<strong className="tabular-nums">{liveSales.count}</strong>) مغایرت دارد. برای رفع مغایرت، تعداد اعلام‌شده یا اقلام فروش را اصلاح و ذخیره کنید.
          </Alert>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-1">
          <div className="flex flex-wrap items-center gap-3 text-[var(--text-secondary)]">
            <span>تعداد فروش اعلام‌شده: <strong className="tabular-nums text-[var(--text-primary)]">{liveSales.declaredCount === null ? 'نامشخص' : liveSales.declaredCount}</strong></span>
            <span>تعداد اقلام فروش: <strong className="tabular-nums text-[var(--text-primary)]">{liveSales.count}</strong></span>
          </div>
          <span className="text-[var(--brand-hover)]">
            مجموع مبلغ فروش: <strong className="tabular-nums">{liveSales.hasInvalid ? 'نیاز به تکمیل مبالغ' : formatToman(liveSales.sum)}</strong>
          </span>
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">یادداشت</label>
        <Input disabled={isLocked || busy} value={form.notes} onChange={(e) => patchForm({ notes: e.target.value })} />
      </div>

      {showRawText && (
        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">متن خام گزارش (قابل اصلاح)</label>
          <Textarea rows={4} disabled={isLocked || busy} value={form.rawText} onChange={(e) => patchForm({ rawText: e.target.value })} className="text-xs bg-[var(--bg-surface-subtle)]" />
        </div>
      )}

      {!isLocked && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={async () => {
                const payload = buildPatchPayload();
                if (payload) await onSaveDraft(draft.id, payload);
              }}
            >
              ذخیره اصلاحات
            </Button>
            <Button variant="primary" size="sm" disabled={busy || !canSelect} onClick={() => onApproveDraft(draft)}>
              <IconCheck size={14} />
              تأیید و ثبت رسمی
            </Button>
          </div>
          <Button variant="danger" size="sm" disabled={busy} onClick={() => onRemoveDraft(draft)}>
            <IconTrash size={13} />
            حذف پیش‌نویس
          </Button>
        </div>
      )}
    </article>
  );
}

export default function BulkImportPanel({ agents = [], initialBatches = [] }) {
  const router = useRouter();
  const [textInput, setTextInput] = useState('');
  const [processing, setProcessing] = useState(false);
  const [busyDraft, setBusyDraft] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [batches, setBatches] = useState(initialBatches);
  const [activeBatch, setActiveBatch] = useState(null);
  const [activeDrafts, setActiveDrafts] = useState([]);
  const [selectedDraftIds, setSelectedDraftIds] = useState([]);
  const [approvalSummary, setApprovalSummary] = useState(null);

  const [pendingApproveIds, setPendingApproveIds] = useState(null);
  const [pendingDeleteDraft, setPendingDeleteDraft] = useState(null);
  const [pendingDeleteBatch, setPendingDeleteBatch] = useState(null);

  const currentStep = activeBatch ? (activeBatch.status === 'approved' ? 3 : 2) : 1;

  async function refreshBatches() {
    const res = await fetch('/api/imports', { cache: 'no-store' });
    if (res.ok) setBatches((await res.json()).batches || []);
  }

  async function openBatch(batchId) {
    setFeedback(null);
    setApprovalSummary(null);
    setBusyDraft(true);
    try {
      const res = await fetch(`/api/imports/${encodeURIComponent(batchId)}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'دریافت جزئیات دسته انجام نشد.' });
      setActiveBatch(data.batch);
      setActiveDrafts(data.drafts || []);
      setSelectedDraftIds([]);
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setBusyDraft(false);
    }
  }

  async function handleProcessImport(event) {
    event.preventDefault();
    setFeedback(null);
    setApprovalSummary(null);
    if (!textInput.trim()) {
      return setFeedback({ tone: 'error', text: 'متن گزارش را وارد کنید.' });
    }
    setProcessing(true);
    try {
      const res = await fetch('/api/imports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: textInput }),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'پردازش ورود گروهی ناموفق بود.' });
      setTextInput('');
      setActiveBatch(data.batch);
      setActiveDrafts(data.drafts || []);
      setSelectedDraftIds([]);
      setFeedback({ tone: data.batch?.status === 'failed' ? 'error' : 'ok', text: data.message });
      await refreshBatches();
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setProcessing(false);
    }
  }

  async function handleSaveDraft(draftId, patchPayload) {
    if (!activeBatch) return;
    setBusyDraft(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/imports/${encodeURIComponent(activeBatch.id)}/drafts/${encodeURIComponent(draftId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patchPayload),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'ذخیره پیش‌نویس انجام نشد.' });
      setActiveBatch(data.batch);
      setActiveDrafts(data.drafts || []);
      setFeedback({ tone: 'ok', text: data.message });
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setBusyDraft(false);
    }
  }

  async function confirmRemoveDraft() {
    if (!activeBatch || !pendingDeleteDraft) return;
    setBusyDraft(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/imports/${encodeURIComponent(activeBatch.id)}/drafts/${encodeURIComponent(pendingDeleteDraft.id)}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'حذف پیش‌نویس انجام نشد.' });
      setActiveBatch(data.batch);
      setActiveDrafts(data.drafts || []);
      setSelectedDraftIds((prev) => prev.filter((id) => id !== pendingDeleteDraft.id));
      await refreshBatches();
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setBusyDraft(false);
      setPendingDeleteDraft(null);
    }
  }

  async function confirmApproveIds() {
    if (!activeBatch || !pendingApproveIds?.length) return;
    setBusyDraft(true);
    setFeedback(null);
    setApprovalSummary(null);
    try {
      const res = await fetch(`/api/imports/${encodeURIComponent(activeBatch.id)}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftIds: pendingApproveIds }),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'تأیید گزارش‌ها انجام نشد.' });
      setActiveBatch(data.batch);
      setActiveDrafts(data.drafts || []);
      setSelectedDraftIds([]);
      setApprovalSummary({ approved: data.approved || [], skipped: data.skipped || [] });
      setFeedback({ tone: (data.approved || []).length > 0 ? 'ok' : 'error', text: data.message });
      await refreshBatches();
      router.refresh();
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setBusyDraft(false);
      setPendingApproveIds(null);
    }
  }

  async function confirmDeleteBatch() {
    if (!pendingDeleteBatch) return;
    setBusyDraft(true);
    setFeedback(null);
    setApprovalSummary(null);
    try {
      const res = await fetch(`/api/imports/${encodeURIComponent(pendingDeleteBatch.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        return setFeedback({ tone: 'error', text: data?.message || 'حذف دسته ورود گروهی انجام نشد.' });
      }
      if (activeBatch?.id === pendingDeleteBatch.id) {
        setActiveBatch(null);
        setActiveDrafts([]);
        setSelectedDraftIds([]);
      }
      setFeedback({ tone: 'ok', text: data?.message || 'دسته ورود گروهی با موفقیت حذف شد.' });
      await refreshBatches();
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setBusyDraft(false);
      setPendingDeleteBatch(null);
    }
  }

  const approvableDraftIds = activeDrafts
    .filter((d) => d.status !== 'approved' && d.status !== 'rejected' && !(d.validationErrors || []).length && !d.duplicateExisting && !d.duplicateInBatch && !d.isClosedPeriod)
    .map((d) => d.id);

  return (
    <div className="space-y-5">
      {/* 3-step visual workflow indicator */}
      <div className="surface-card p-4">
        <div className="grid grid-cols-3 gap-2 sm:gap-4 text-xs">
          {[
            { num: 1, label: 'ورود متن گزارش‌ها' },
            { num: 2, label: 'بررسی و اصلاح پیش‌نویس' },
            { num: 3, label: 'تأیید و ثبت رسمی' },
          ].map((step) => {
            const done = currentStep > step.num;
            const active = currentStep === step.num;
            return (
              <div key={step.num} className="flex items-center gap-2 min-w-0">
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold tabular-nums ${
                    done
                      ? 'bg-emerald-600 text-white'
                      : active
                      ? 'bg-[var(--brand)] text-white'
                      : 'bg-[var(--bg-surface-muted)] text-[var(--text-muted)]'
                  }`}
                >
                  {done ? <IconCheck size={14} /> : step.num}
                </span>
                <span className={`truncate font-medium ${active || done ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}`}>
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Input form */}
      <section className="surface-card p-5 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">ورود گروهی گزارش‌های روزانه (متنی)</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-5">
            متن یک یا چند گزارش روزانه کارشناسان را در کادر زیر وارد کنید. هیچ گزارشی بدون بررسی و تأیید صریح مدیر به‌عنوان گزارش رسمی ثبت نمی‌شود.
          </p>
        </div>

        <form onSubmit={handleProcessImport} className="space-y-4">
          <div>
            <label htmlFor="bulk-import-text" className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              متن گزارش‌ها (برای تفکیک چند گزارش از <code className="rounded bg-[var(--bg-surface-muted)] px-1 font-mono" dir="ltr">---</code> استفاده کنید)
            </label>
            <Textarea
              id="bulk-import-text"
              rows={8}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={`کارشناس: سارا احمدی\nتاریخ: ۱۴۰۵/۱۰/۰۱\nتماس: ۳۵\nمدت مکالمه: ۱ ساعت و ۲۰ دقیقه\nمعرفی: ۶\nفروش:\n- ۶٬۰۰۰٬۰۰۰ تومان\n- ۴٬۰۰۰٬۰۰۰ تومان\n---`}
            />
          </div>

          <Button type="submit" size="lg" loading={processing}>
            {!processing && <IconImport size={16} />}
            {processing ? 'در حال استخراج پیش‌نویس‌ها...' : 'پردازش و استخراج پیش‌نویس‌ها'}
          </Button>
        </form>

        {feedback && <Alert tone={feedback.tone}>{feedback.text}</Alert>}

        {approvalSummary && (
          <Alert tone="neutral">
            <div>
              تأیید و ثبت رسمی: <strong>{approvalSummary.approved.length}</strong> • باقی‌مانده: <strong>{approvalSummary.skipped.length}</strong>
            </div>
            {approvalSummary.skipped.length > 0 && (
              <ul className="list-disc list-inside text-[var(--status-warning-text)] mt-1 space-y-0.5 text-xs">
                {approvalSummary.skipped.map((s) => <li key={s.draftId}>{s.reason}</li>)}
              </ul>
            )}
          </Alert>
        )}
      </section>

      {/* Active batch review */}
      {activeBatch && (
        <section className="surface-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-semibold text-[var(--text-primary)]">بررسی پیش‌نویس‌های دسته</h3>
                <StatusBadge tone={(BATCH_STATUS_META[activeBatch.status] || BATCH_STATUS_META.needs_review).tone}>
                  {(BATCH_STATUS_META[activeBatch.status] || BATCH_STATUS_META.needs_review).label}
                </StatusBadge>
              </div>
              <div className="text-xs text-[var(--text-muted)] mt-0.5">
                منبع: {SOURCE_TYPE_LABELS[activeBatch.sourceType] || activeBatch.sourceType} • {formatDateTime(activeBatch.importedAt)}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {approvableDraftIds.length > 0 && (
                <>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={busyDraft}
                    onClick={() =>
                      setSelectedDraftIds(selectedDraftIds.length === approvableDraftIds.length ? [] : approvableDraftIds)
                    }
                  >
                    {selectedDraftIds.length === approvableDraftIds.length ? 'لغو انتخاب' : `انتخاب موارد معتبر (${approvableDraftIds.length})`}
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busyDraft || selectedDraftIds.length === 0}
                    onClick={() => setPendingApproveIds(selectedDraftIds)}
                  >
                    <IconCheck size={14} />
                    تأیید گروهی ({selectedDraftIds.length})
                  </Button>
                </>
              )}
              {activeBatch.canDelete && (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={busyDraft}
                  onClick={() => setPendingDeleteBatch({
                    ...activeBatch,
                    counts: {
                      total: activeDrafts.length,
                      approved: activeDrafts.filter((d) => d.status === 'approved').length,
                    },
                  })}
                >
                  <IconTrash size={13} />
                  حذف دسته
                </Button>
              )}
            </div>
          </div>

          {Array.isArray(activeBatch.errors) && activeBatch.errors.length > 0 && (
            <Alert tone="error">{activeBatch.errors.map((err, i) => <div key={i}>{err}</div>)}</Alert>
          )}
          {Array.isArray(activeBatch.warnings) && activeBatch.warnings.length > 0 && (
            <Alert tone="warn">{activeBatch.warnings.map((w, i) => <div key={i}>{w}</div>)}</Alert>
          )}

          {activeDrafts.length === 0 ? (
            <EmptyState title="پیش‌نویسی در این دسته وجود ندارد" />
          ) : (
            <div className="space-y-3">
              {activeDrafts.map((draft) => (
                <DraftReviewCard
                  key={draft.id}
                  draft={draft}
                  agents={agents}
                  selected={selectedDraftIds.includes(draft.id)}
                  onToggleSelect={(id, checked) =>
                    setSelectedDraftIds((prev) => (checked ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)))
                  }
                  onSaveDraft={handleSaveDraft}
                  onApproveDraft={(d) => setPendingApproveIds([d.id])}
                  onRemoveDraft={(d) => setPendingDeleteDraft(d)}
                  busy={busyDraft}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Recent batches history */}
      <section className="surface-card p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">تاریخچه دسته‌های ورود گروهی</h3>
        {batches.length === 0 ? (
          <EmptyState icon={<IconImport size={18} />} title="هنوز دسته ورود گروهی ثبت نشده است" />
        ) : (
          <div className="overflow-x-auto thin-scroll -mx-5 px-5">
            <table className="w-full text-xs text-right min-w-[540px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">زمان ثبت</th>
                  <th className="py-2.5 px-3 font-medium">منبع</th>
                  <th className="py-2.5 px-3 font-medium">وضعیت</th>
                  <th className="py-2.5 px-3 font-medium">پیش‌نویس / تأییدشده</th>
                  <th className="py-2.5 px-3 font-medium text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {batches.slice(0, 12).map((b) => {
                  const meta = BATCH_STATUS_META[b.status] || BATCH_STATUS_META.needs_review;
                  return (
                    <tr key={b.id} className="hover:bg-[var(--bg-surface-subtle)] transition-colors">
                      <td className="py-2.5 px-3 text-[var(--text-primary)] tabular-nums whitespace-nowrap">{formatDateTime(b.importedAt)}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">{SOURCE_TYPE_LABELS[b.sourceType] || b.sourceType}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap"><StatusBadge tone={meta.tone}>{meta.label}</StatusBadge></td>
                      <td className="py-2.5 px-3 tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                        {b.counts?.total ?? 0} مورد ({b.counts?.approved ?? 0} تأییدشده)
                      </td>
                      <td className="py-2.5 px-3 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button variant="secondary" size="sm" disabled={busyDraft} onClick={() => openBatch(b.id)}>بررسی</Button>
                          {b.canDelete && (
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={busyDraft}
                              onClick={() => setPendingDeleteBatch(b)}
                            >
                              <IconTrash size={13} />
                              حذف دسته
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingApproveIds?.length)}
        title="تأیید نهایی و ثبت رسمی"
        description={
          pendingApproveIds
            ? `آیا از تأیید نهایی و ثبت رسمی ${pendingApproveIds.length} گزارش انتخاب‌شده اطمینان دارید؟ مبالغ فروش مجدداً در سرور محاسبه می‌شوند.`
            : ''
        }
        confirmLabel="تأیید و ثبت رسمی"
        variant="primary"
        loading={busyDraft}
        onConfirm={confirmApproveIds}
        onCancel={() => setPendingApproveIds(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteDraft)}
        title="حذف پیش‌نویس"
        description="آیا از حذف این پیش‌نویس از صف بررسی مطمئن هستید؟"
        confirmLabel="حذف پیش‌نویس"
        variant="danger"
        loading={busyDraft}
        onConfirm={confirmRemoveDraft}
        onCancel={() => setPendingDeleteDraft(null)}
      />

      <ConfirmDialog
        open={Boolean(pendingDeleteBatch)}
        title="حذف دائمی دسته ورود گروهی"
        description={
          pendingDeleteBatch
            ? `آیا از حذف دائمی این دسته و ${pendingDeleteBatch.counts?.total ?? 0} پیش‌نویس تأییدنشده مرتبط با آن مطمئن هستید؟ این عملیات قابل بازگشت نیست و هیچ تأثیری روی سایر دسته‌ها یا گزارش‌های رسمی ثبت‌شده ندارد.`
            : ''
        }
        confirmLabel="حذف دائمی دسته"
        variant="danger"
        loading={busyDraft}
        onConfirm={confirmDeleteBatch}
        onCancel={() => setPendingDeleteBatch(null)}
      />
    </div>
  );
}
