'use client';

import { useMemo, useState } from 'react';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import { Alert, EmptyState, Input, Select, Textarea } from './ui/FormControls.js';
import JalaliDateInput from './ui/JalaliDateInput.js';
import { IconClose, IconEdit, IconLock, IconPlus, IconRefresh, IconReports, IconSearch, IconTrash } from './ui/Icons.js';
import { formatDurationSeconds, formatPersianDateOnly, formatToman } from '@/lib/utils/date.js';

function createEmptySaleRow() {
  return {
    localKey: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    amountInput: '',
  };
}

function parseNonNegativeIntInput(raw) {
  const cleaned = String(raw ?? '').replace(/,/g, '').trim();
  if (cleaned === '') return { valid: true, empty: true, value: null };
  if (!/^\d+$/.test(cleaned)) return { valid: false, empty: false, value: null };
  const num = Number(cleaned);
  if (!Number.isSafeInteger(num) || num < 0) return { valid: false, empty: false, value: null };
  return { valid: true, empty: false, value: num };
}

function formatNullableMetric(value) {
  return value === null || value === undefined ? 'نامشخص' : String(value);
}

function buildEmptyForm(defaultAgentId = '', defaultDate = '') {
  return {
    agentId: defaultAgentId,
    reportDate: defaultDate,
    totalCalls: '',
    durationMinutes: '',
    durationSeconds: '',
    presentations: '',
    sales: [],
    followUps: '',
    completedFollowUps: '',
    pendingFollowUps: '',
    notes: '',
  };
}

export default function DailyReportsPanel({
  initialReports = [],
  initialSummary = null,
  agents = [],
  defaultDate = '',
}) {
  const [reports, setReports] = useState(initialReports);
  const [summary, setSummary] = useState(initialSummary);
  const [filters, setFilters] = useState({ agentId: 'all', dateFrom: '', dateTo: '', search: '', periodFilter: 'all' });
  const [loadingList, setLoadingList] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [duplicateNotice, setDuplicateNotice] = useState(null);
  const [expandedSalesReportId, setExpandedSalesReportId] = useState(null);
  const [expandedHistoryReportId, setExpandedHistoryReportId] = useState(null);

  const [correctionTarget, setCorrectionTarget] = useState(null);
  const [correctionForm, setCorrectionForm] = useState(null);
  const [correcting, setCorrecting] = useState(false);
  const [correctionError, setCorrectionError] = useState('');

  const [showForm, setShowForm] = useState(false);
  const [editingReportId, setEditingReportId] = useState(null);
  const [form, setForm] = useState(() => buildEmptyForm(agents[0]?.id || '', defaultDate));

  const liveSalesStats = useMemo(() => {
    let validSum = 0;
    let hasInvalid = false;
    for (const row of form.sales) {
      const parsed = parseNonNegativeIntInput(row.amountInput);
      if (!parsed.valid || parsed.empty) hasInvalid = true;
      else validSum += parsed.value;
    }
    return { count: form.sales.length, sum: validSum, hasInvalid };
  }, [form.sales]);

  const computedSummary = useMemo(() => {
    if (summary) return summary;
    return reports.reduce(
      (acc, r) => ({
        reportCount: acc.reportCount + 1,
        totalCalls: acc.totalCalls + (r.totalCalls || 0),
        totalCallDurationSeconds: acc.totalCallDurationSeconds + (r.totalCallDurationSeconds || 0),
        totalPresentations: acc.totalPresentations + (r.presentations || 0),
        totalSalesCount: acc.totalSalesCount + (r.salesCount || 0),
        totalSalesAmountToman: acc.totalSalesAmountToman + (r.salesAmountToman || 0),
      }),
      { reportCount: 0, totalCalls: 0, totalCallDurationSeconds: 0, totalPresentations: 0, totalSalesCount: 0, totalSalesAmountToman: 0 }
    );
  }, [reports, summary]);

  async function fetchReports(activeFilters = filters) {
    setLoadingList(true);
    try {
      const params = new URLSearchParams();
      if (activeFilters.agentId && activeFilters.agentId !== 'all') params.set('agentId', activeFilters.agentId);
      if (activeFilters.dateFrom) params.set('dateFrom', activeFilters.dateFrom);
      if (activeFilters.dateTo) params.set('dateTo', activeFilters.dateTo);
      if (activeFilters.periodFilter && activeFilters.periodFilter !== 'all') params.set('periodFilter', activeFilters.periodFilter);
      if (activeFilters.search.trim()) params.set('search', activeFilters.search.trim());

      const response = await fetch(`/api/reports?${params.toString()}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'دریافت گزارش‌ها انجام نشد.' });
        return;
      }
      setReports(data.reports || []);
      setSummary(data.summary || null);
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setLoadingList(false);
    }
  }

  function openCreateForm() {
    setDuplicateNotice(null);
    setFeedback(null);
    setEditingReportId(null);
    setForm(buildEmptyForm(agents[0]?.id || '', defaultDate));
    setShowForm(true);
  }

  function openEditForm(report) {
    setDuplicateNotice(null);
    setFeedback(null);
    setEditingReportId(report.id);
    const totalSec = Number(report.totalCallDurationSeconds) || 0;
    setForm({
      agentId: report.agentId,
      reportDate: report.reportDate,
      totalCalls: String(report.totalCalls ?? 0),
      durationMinutes: String(Math.floor(totalSec / 60)),
      durationSeconds: String(totalSec % 60),
      presentations: String(report.presentations ?? 0),
      sales: (report.sales || []).map((s, idx) => ({
        localKey: s.id || `${report.id}_${idx}`,
        id: s.id,
        amountInput: String(s.amountToman),
      })),
      followUps: report.followUps === null || report.followUps === undefined ? '' : String(report.followUps),
      completedFollowUps: report.completedFollowUps === null || report.completedFollowUps === undefined ? '' : String(report.completedFollowUps),
      pendingFollowUps: report.pendingFollowUps === null || report.pendingFollowUps === undefined ? '' : String(report.pendingFollowUps),
      notes: report.notes || '',
    });
    setShowForm(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setFeedback(null);
    setDuplicateNotice(null);
    if (!editingReportId && !form.agentId) return setFeedback({ tone: 'error', text: 'انتخاب کارشناس الزامی است.' });
    if (!form.reportDate) return setFeedback({ tone: 'error', text: 'انتخاب تاریخ گزارش الزامی است.' });

    const totalCallsParsed = parseNonNegativeIntInput(form.totalCalls);
    const minParsed = parseNonNegativeIntInput(form.durationMinutes);
    const secParsed = parseNonNegativeIntInput(form.durationSeconds);
    const presentationsParsed = parseNonNegativeIntInput(form.presentations);
    const followUpsParsed = parseNonNegativeIntInput(form.followUps);
    const completedParsed = parseNonNegativeIntInput(form.completedFollowUps);
    const pendingParsed = parseNonNegativeIntInput(form.pendingFollowUps);

    if (
      !totalCallsParsed.valid || !minParsed.valid || !secParsed.valid ||
      !presentationsParsed.valid || !followUpsParsed.valid || !completedParsed.valid || !pendingParsed.valid
    ) {
      return setFeedback({ tone: 'error', text: 'تمامی مقادیر عددی باید عدد صحیح نامنفی باشند.' });
    }

    const salesPayload = [];
    for (let i = 0; i < form.sales.length; i += 1) {
      const parsedAmount = parseNonNegativeIntInput(form.sales[i].amountInput);
      if (!parsedAmount.valid || parsedAmount.empty) {
        return setFeedback({ tone: 'error', text: `مبلغ فروش ${i + 1} باید یک عدد صحیح نامنفی به تومان باشد.` });
      }
      salesPayload.push({ ...(form.sales[i].id ? { id: form.sales[i].id } : {}), amountToman: parsedAmount.value });
    }

    const payload = {
      ...(editingReportId ? {} : { agentId: form.agentId }),
      reportDate: form.reportDate,
      totalCalls: totalCallsParsed.value || 0,
      totalCallDurationSeconds: (minParsed.value || 0) * 60 + (secParsed.value || 0),
      presentations: presentationsParsed.value || 0,
      sales: salesPayload,
      followUps: followUpsParsed.empty ? null : followUpsParsed.value,
      completedFollowUps: completedParsed.empty ? null : completedParsed.value,
      pendingFollowUps: pendingParsed.empty ? null : pendingParsed.value,
      notes: form.notes,
    };

    setSubmitting(true);
    try {
      const response = await fetch(
        editingReportId ? `/api/reports/${encodeURIComponent(editingReportId)}` : '/api/reports',
        {
          method: editingReportId ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await response.json();

      if (response.status === 409 && data?.existingReport) {
        setDuplicateNotice(data.existingReport);
        setFeedback({ tone: 'error', text: data.message || 'برای این کارشناس در این تاریخ قبلاً گزارش ثبت شده است.' });
        return;
      }
      if (!response.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'ذخیره گزارش انجام نشد.' });
        return;
      }
      setShowForm(false);
      setEditingReportId(null);
      setForm(buildEmptyForm(agents[0]?.id || '', defaultDate));
      setFeedback({ tone: 'ok', text: data?.message || 'گزارش با موفقیت ذخیره شد.' });
      await fetchReports(filters);
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Executive summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="surface-card p-4 col-span-2 sm:col-span-1 border-r-4 border-r-[var(--brand)]">
          <div className="text-xs text-[var(--text-muted)]">مجموع فروش فیلترشده</div>
          <div className="text-base sm:text-lg font-bold text-[var(--text-primary)] mt-1 tabular-nums">
            {formatToman(computedSummary.totalSalesAmountToman)}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">تعداد گزارش‌ها</div>
          <div className="text-2xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
            {computedSummary.reportCount}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">مجموع تماس‌ها</div>
          <div className="text-2xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
            {computedSummary.totalCalls}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">مجموع معرفی‌ها</div>
          <div className="text-2xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
            {computedSummary.totalPresentations}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">تعداد فروش</div>
          <div className="text-2xl font-bold text-emerald-700 mt-0.5 tabular-nums">
            {computedSummary.totalSalesCount}
          </div>
        </div>
      </div>

      <section className="surface-card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">مدیریت گزارش‌های روزانه</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              تعداد و مجموع فروش به‌صورت خودکار از اقلام فروش محاسبه می‌شوند (بدون ثبت اطلاعات مشتری)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" loading={loadingList} disabled={submitting} onClick={() => fetchReports(filters)}>
              {!loadingList && <IconRefresh size={15} />}
              به‌روزرسانی
            </Button>
            <Button
              variant="primary"
              disabled={submitting || agents.length === 0}
              onClick={() => (showForm && !editingReportId ? setShowForm(false) : openCreateForm())}
            >
              {showForm && !editingReportId ? <IconClose size={15} /> : <IconPlus size={15} />}
              {showForm && !editingReportId ? 'بستن فرم' : 'ثبت گزارش جدید'}
            </Button>
          </div>
        </div>

        {agents.length === 0 && (
          <Alert tone="warn">
            برای ثبت گزارش روزانه، ابتدا حداقل یک کارشناس در بخش «مدیریت کارشناسان» ایجاد کنید.
          </Alert>
        )}

        {feedback && <Alert tone={feedback.tone}>{feedback.text}</Alert>}

        {duplicateNotice && (
          <div className="rounded-[var(--radius-md)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 space-y-2.5 text-sm text-[var(--status-warning-text)]">
            <div className="font-semibold">گزارش موجود شناسایی شد (جلوگیری از ثبت تکراری)</div>
            <p className="text-xs leading-6">
              برای <strong>{duplicateNotice.agentName}</strong> در تاریخ{' '}
              <span className="tabular-nums">{formatPersianDateOnly(duplicateNotice.reportDate)}</span>{' '}
              گزارشی با {duplicateNotice.totalCalls} تماس،{' '}
              {duplicateNotice.salesCount} فروش و مجموع{' '}
              <strong>{formatToman(duplicateNotice.salesAmountToman)}</strong> ثبت شده است.
            </p>
            <Button variant="warning" size="sm" onClick={() => openEditForm(duplicateNotice)}>
              بارگذاری و ویرایش گزارش موجود
            </Button>
          </div>
        )}

        {showForm && (
          <form onSubmit={handleSubmit} className="surface-subtle p-4 sm:p-5 space-y-5">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--border-subtle)]">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                {editingReportId ? 'ویرایش گزارش روزانه' : 'ثبت گزارش روزانه جدید'}
              </h3>
              <Button variant="ghost" size="sm" onClick={() => { setShowForm(false); setEditingReportId(null); setDuplicateNotice(null); }}>
                بستن
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label htmlFor="report-agent" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">کارشناس</label>
                <Select
                  id="report-agent"
                  required
                  disabled={Boolean(editingReportId)}
                  value={form.agentId}
                  onChange={(e) => setForm({ ...form, agentId: e.target.value })}
                >
                  <option value="">انتخاب کارشناس...</option>
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name} ({agent.username}){agent.status === 'suspended' ? ' - تعلیق‌شده' : ''}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor="report-date" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">تاریخ گزارش (YYYY-MM-DD)</label>
                <JalaliDateInput id="report-date" required value={form.reportDate} onChange={(val) => setForm({ ...form, reportDate: val })} />
              </div>
              <div>
                <label htmlFor="report-calls" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">تعداد تماس</label>
                <Input id="report-calls" type="number" min={0} step={1} dir="ltr" value={form.totalCalls} onChange={(e) => setForm({ ...form, totalCalls: e.target.value })} placeholder="0" />
              </div>
              <div>
                <label htmlFor="report-presentations" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">معرفی / پرزنت</label>
                <Input id="report-presentations" type="number" min={0} step={1} dir="ltr" value={form.presentations} onChange={(e) => setForm({ ...form, presentations: e.target.value })} placeholder="0" />
              </div>
              <div>
                <label htmlFor="report-dur-min" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">مدت مکالمه — دقیقه</label>
                <Input id="report-dur-min" type="number" min={0} step={1} dir="ltr" value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })} placeholder="0" />
              </div>
              <div>
                <label htmlFor="report-dur-sec" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">مدت مکالمه — ثانیه</label>
                <Input id="report-dur-sec" type="number" min={0} max={59} step={1} dir="ltr" value={form.durationSeconds} onChange={(e) => setForm({ ...form, durationSeconds: e.target.value })} placeholder="0" />
              </div>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--brand-border)] bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-[var(--text-primary)]">اقلام فروش (به تومان)</h4>
                  <p className="text-xs text-[var(--text-muted)]">هر فروش را در یک ردیف جداگانه ثبت کنید (بدون نام یا شماره مشتری).</p>
                </div>
                <Button variant="success" size="sm" onClick={() => setForm((p) => ({ ...p, sales: [...p.sales, createEmptySaleRow()] }))}>
                  <IconPlus size={14} />
                  افزودن فروش
                </Button>
              </div>

              {form.sales.length === 0 ? (
                <p className="text-xs text-[var(--text-muted)] py-1">هنوز فروشی ثبت نشده است.</p>
              ) : (
                <div className="space-y-2">
                  {form.sales.map((row, index) => {
                    const parsed = parseNonNegativeIntInput(row.amountInput);
                    return (
                      <div key={row.localKey} className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                        <span className="text-xs font-medium text-[var(--text-secondary)] w-16 shrink-0">فروش {index + 1}:</span>
                        <Input
                          type="text"
                          inputMode="numeric"
                          dir="ltr"
                          required
                          error={!parsed.valid}
                          value={row.amountInput}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              sales: prev.sales.map((r) => (r.localKey === row.localKey ? { ...r, amountInput: e.target.value } : r)),
                            }))
                          }
                          placeholder="مثلاً 6000000"
                          className="w-full sm:w-52"
                        />
                        <span className={`text-xs tabular-nums min-w-[120px] ${!parsed.valid ? 'text-red-700' : 'text-[var(--text-secondary)]'}`}>
                          {parsed.valid && !parsed.empty ? formatToman(parsed.value) : parsed.empty ? 'مبلغ وارد کنید' : 'مقدار نامعتبر'}
                        </span>
                        <Button
                          variant="danger"
                          size="sm"
                          onClick={() => setForm((prev) => ({ ...prev, sales: prev.sales.filter((r) => r.localKey !== row.localKey) }))}
                        >
                          <IconTrash size={13} />
                          حذف
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-sm">
                <span className="text-[var(--text-secondary)]">
                  تعداد فروش: <strong className="tabular-nums text-[var(--text-primary)]">{liveSalesStats.count}</strong>
                </span>
                <span className="text-[var(--brand-hover)]">
                  مجموع مبلغ فروش: <strong className="tabular-nums">{formatToman(liveSalesStats.sum)}</strong>
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                آمار پیگیری‌ها <span className="text-[var(--text-muted)] font-normal">(در صورت نامشخص بودن خالی بگذارید تا «نامشخص» ذخیره شود)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label htmlFor="report-followups" className="block text-xs text-[var(--text-muted)] mb-1">کل پیگیری‌ها</label>
                  <Input id="report-followups" type="number" min={0} step={1} dir="ltr" value={form.followUps} onChange={(e) => setForm({ ...form, followUps: e.target.value })} placeholder="نامشخص" />
                </div>
                <div>
                  <label htmlFor="report-completed" className="block text-xs text-[var(--text-muted)] mb-1">انجام‌شده</label>
                  <Input id="report-completed" type="number" min={0} step={1} dir="ltr" value={form.completedFollowUps} onChange={(e) => setForm({ ...form, completedFollowUps: e.target.value })} placeholder="نامشخص" />
                </div>
                <div>
                  <label htmlFor="report-pending" className="block text-xs text-[var(--text-muted)] mb-1">باقی‌مانده</label>
                  <Input id="report-pending" type="number" min={0} step={1} dir="ltr" value={form.pendingFollowUps} onChange={(e) => setForm({ ...form, pendingFollowUps: e.target.value })} placeholder="نامشخص" />
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="report-notes" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">یادداشت (اختیاری)</label>
              <Textarea id="report-notes" rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" loading={submitting}>
                {editingReportId ? 'ذخیره تغییرات گزارش' : 'ثبت گزارش روزانه'}
              </Button>
              <Button variant="secondary" disabled={submitting} onClick={() => { setShowForm(false); setEditingReportId(null); setDuplicateNotice(null); }}>
                انصراف
              </Button>
            </div>
          </form>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetchReports(filters);
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end"
        >
          <div>
            <label htmlFor="filter-period" className="block text-xs text-[var(--text-muted)] mb-1">وضعیت دوره</label>
            <Select id="filter-period" value={filters.periodFilter} onChange={(e) => setFilters({ ...filters, periodFilter: e.target.value })}>
              <option value="all">همه دوره‌ها</option>
              <option value="active">دوره فعال</option>
              <option value="closed">دوره‌های بسته‌شده</option>
            </Select>
          </div>
          <div>
            <label htmlFor="filter-agent" className="block text-xs text-[var(--text-muted)] mb-1">کارشناس</label>
            <Select id="filter-agent" value={filters.agentId} onChange={(e) => setFilters({ ...filters, agentId: e.target.value })}>
              <option value="all">همه کارشناسان</option>
              {agents.map((agent) => (
                <option key={agent.id} value={agent.id}>{agent.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="filter-date-from" className="block text-xs text-[var(--text-muted)] mb-1">از تاریخ</label>
            <JalaliDateInput id="filter-date-from" value={filters.dateFrom} onChange={(val) => setFilters({ ...filters, dateFrom: val })} />
          </div>
          <div>
            <label htmlFor="filter-date-to" className="block text-xs text-[var(--text-muted)] mb-1">تا تاریخ</label>
            <JalaliDateInput id="filter-date-to" value={filters.dateTo} onChange={(val) => setFilters({ ...filters, dateTo: val })} />
          </div>
          <div className="relative">
            <label htmlFor="filter-search" className="block text-xs text-[var(--text-muted)] mb-1">جست‌وجو</label>
            <IconSearch size={14} className="absolute right-3 bottom-[13px] text-[var(--text-muted)] pointer-events-none" />
            <Input id="filter-search" type="search" value={filters.search} onChange={(e) => setFilters({ ...filters, search: e.target.value })} placeholder="نام، یادداشت..." className="pr-8" />
          </div>
          <div className="flex items-center gap-1.5">
            <Button type="submit" variant="dark" loading={loadingList} className="flex-1">اعمال</Button>
            <Button
              variant="secondary"
              onClick={() => {
                const cleared = { agentId: 'all', dateFrom: '', dateTo: '', search: '', periodFilter: 'all' };
                setFilters(cleared);
                fetchReports(cleared);
              }}
            >
              پاک‌کردن
            </Button>
          </div>
        </form>

        {reports.length === 0 ? (
          <EmptyState
            icon={<IconReports size={20} />}
            title="گزارشی مطابق شرایط انتخاب‌شده یافت نشد"
            description="برای ثبت نخستین گزارش روزانه، روی دکمه «ثبت گزارش جدید» کلیک کنید."
          />
        ) : (
          <div className="overflow-x-auto thin-scroll -mx-5 px-5">
            <table className="w-full text-sm text-right min-w-[780px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">تاریخ</th>
                  <th className="py-2.5 px-3 font-medium">کارشناس</th>
                  <th className="py-2.5 px-3 font-medium">تماس / مدت</th>
                  <th className="py-2.5 px-3 font-medium">معرفی</th>
                  <th className="py-2.5 px-3 font-medium">فروش (تعداد / مبلغ)</th>
                  <th className="py-2.5 px-3 font-medium">پیگیری‌ها</th>
                  <th className="py-2.5 px-3 font-medium text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {reports.map((report) => {
                  const isExpanded = expandedSalesReportId === report.id;
                  return (
                    <tr key={report.id} className="align-top hover:bg-[var(--bg-surface-subtle)] transition-colors">
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-[var(--text-primary)] tabular-nums">{formatPersianDateOnly(report.reportDate)}</div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {report.isClosed && (
                            <StatusBadge tone="warn">
                              قفل‌شده (دوره {report.closedPeriodNumber || '—'})
                            </StatusBadge>
                          )}
                          {report.correctionCount > 0 && (
                            <StatusBadge tone="info">
                              {report.correctionCount} اصلاح
                            </StatusBadge>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-medium text-[var(--text-primary)]">{report.agentName}</div>
                        <div className="text-xs font-mono text-[var(--text-muted)]" dir="ltr">{report.agentUsername}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap tabular-nums">
                        <div className="text-[var(--text-primary)]">{report.totalCalls} تماس</div>
                        <div className="text-xs text-[var(--text-muted)]">{formatDurationSeconds(report.totalCallDurationSeconds)}</div>
                      </td>
                      <td className="py-3 px-3 tabular-nums text-[var(--text-primary)]">{report.presentations}</td>
                      <td className="py-3 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <StatusBadge tone={report.salesCount > 0 ? 'ok' : 'neutral'}>{report.salesCount} فروش</StatusBadge>
                          <span className="font-semibold text-[var(--text-primary)] tabular-nums text-xs sm:text-sm">
                            {formatToman(report.salesAmountToman)}
                          </span>
                        </div>
                        {Array.isArray(report.sales) && report.sales.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedSalesReportId(isExpanded ? null : report.id)}
                            className="mt-1 text-[11px] text-[var(--brand)] hover:underline cursor-pointer"
                          >
                            {isExpanded ? 'بستن جزئیات فروش' : 'نمایش اقلام فروش'}
                          </button>
                        )}
                        {isExpanded && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {report.sales.map((sale, idx) => (
                              <span
                                key={sale.id}
                                className="inline-flex rounded-[var(--radius-sm)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-0.5 text-[11px] text-[var(--status-success-text)] tabular-nums"
                              >
                                فروش {idx + 1}: {formatToman(sale.amountToman)}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-[var(--text-secondary)] whitespace-nowrap tabular-nums space-y-0.5">
                        <div>کل: {formatNullableMetric(report.followUps)}</div>
                        <div>انجام‌شده: {formatNullableMetric(report.completedFollowUps)}</div>
                        <div>باقی‌مانده: {formatNullableMetric(report.pendingFollowUps)}</div>
                      </td>
                      <td className="py-3 px-3 text-left whitespace-nowrap">
                        <div className="inline-flex flex-col items-end gap-1.5">
                          {report.isClosed ? (
                            <Button
                              variant="warning"
                              size="sm"
                              disabled={submitting || correcting}
                              onClick={() => {
                                setCorrectionError('');
                                setCorrectionTarget(report);
                                setCorrectionForm({
                                  totalCalls: String(report.totalCalls ?? 0),
                                  durationMinutes: String(Math.floor((report.totalCallDurationSeconds || 0) / 60)),
                                  durationSeconds: String((report.totalCallDurationSeconds || 0) % 60),
                                  presentations: String(report.presentations ?? 0),
                                  sales: (report.sales || []).map((s) => ({
                                    id: s.id,
                                    localKey: s.id,
                                    amountInput: String(s.amountToman),
                                  })),
                                  followUps: report.followUps === null ? '' : String(report.followUps),
                                  completedFollowUps: report.completedFollowUps === null ? '' : String(report.completedFollowUps),
                                  pendingFollowUps: report.pendingFollowUps === null ? '' : String(report.pendingFollowUps),
                                  notes: report.notes || '',
                                  reason: '',
                                });
                              }}
                            >
                              <IconLock size={13} />
                              اصلاح مجاز مدیر
                            </Button>
                          ) : (
                            <Button variant="secondary" size="sm" disabled={submitting} onClick={() => openEditForm(report)}>
                              <IconEdit size={13} />
                              ویرایش
                            </Button>
                          )}
                          {report.correctionCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setExpandedHistoryReportId(expandedHistoryReportId === report.id ? null : report.id)}
                              className="text-[11px] text-[var(--brand)] hover:underline cursor-pointer"
                            >
                              {expandedHistoryReportId === report.id ? 'بستن تاریخچه' : `تاریخچه اصلاحات (${report.correctionCount})`}
                            </button>
                          )}
                        </div>
                        {expandedHistoryReportId === report.id && Array.isArray(report.correctionHistory) && report.correctionHistory.length > 0 && (
                          <div className="mt-2 w-72 max-w-[80vw] text-right whitespace-normal rounded-[var(--radius-sm)] border border-[var(--status-info-border)] bg-[var(--status-info-bg)] p-2.5 text-[11px] space-y-2">
                            {report.originalSnapshot && (
                              <div className="border-b border-[var(--status-info-border)] pb-1.5 text-[var(--status-info-text)]">
                                <strong>مقدار اولیه (قبل از اصلاح):</strong>{' '}
                                {report.originalSnapshot.totalCalls} تماس • {report.originalSnapshot.salesCount} فروش • {formatToman(report.originalSnapshot.salesAmountToman)}
                              </div>
                            )}
                            {report.correctionHistory.map((ch) => (
                              <div key={ch.id} className="space-y-0.5 text-[var(--text-secondary)]">
                                <div className="font-semibold text-[var(--text-primary)]">
                                  اصلاح #{ch.correctionNumber} — {ch.correctedByName}
                                </div>
                                <div>دلیل: {ch.reason}</div>
                                <div className="tabular-nums">
                                  فروش: {formatToman(ch.previousValues?.salesAmountToman ?? 0)} → <strong>{formatToman(ch.newValues?.salesAmountToman ?? 0)}</strong>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Authorized Closed-Period Correction Modal */}
      {correctionTarget && correctionForm && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px] overflow-y-auto"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !correcting) setCorrectionTarget(null);
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setCorrectionError('');
              if (correctionForm.reason.trim().length < 5) {
                setCorrectionError('ثبت دلیل اصلاح (حداقل ۵ کاراکتر) الزامی است.');
                return;
              }
              const callsParsed = parseNonNegativeIntInput(correctionForm.totalCalls);
              const presParsed = parseNonNegativeIntInput(correctionForm.presentations);
              const minParsed = parseNonNegativeIntInput(correctionForm.durationMinutes);
              const secParsed = parseNonNegativeIntInput(correctionForm.durationSeconds);
              if (!callsParsed.valid || !presParsed.valid || !minParsed.valid || !secParsed.valid) {
                setCorrectionError('مقادیر تماس، مدت و معرفی باید عدد صحیح نامنفی باشند.');
                return;
              }
              const salesPayload = [];
              for (const row of correctionForm.sales) {
                const amt = parseNonNegativeIntInput(row.amountInput);
                if (!amt.valid || amt.empty) {
                  setCorrectionError('مبلغ تمام اقلام فروش باید عدد صحیح نامنفی باشد.');
                  return;
                }
                salesPayload.push({ ...(row.id ? { id: row.id } : {}), amountToman: amt.value });
              }
              const fUp = parseNonNegativeIntInput(correctionForm.followUps);
              const cUp = parseNonNegativeIntInput(correctionForm.completedFollowUps);
              const pUp = parseNonNegativeIntInput(correctionForm.pendingFollowUps);
              if (!fUp.valid || !cUp.valid || !pUp.valid) {
                setCorrectionError('مقادیر پیگیری باید عدد صحیح نامنفی یا خالی باشند.');
                return;
              }

              setCorrecting(true);
              try {
                const res = await fetch(`/api/reports/${encodeURIComponent(correctionTarget.id)}/correct`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({
                    reason: correctionForm.reason.trim(),
                    totalCalls: callsParsed.empty ? 0 : callsParsed.value,
                    totalCallDurationSeconds: (minParsed.empty ? 0 : minParsed.value) * 60 + (secParsed.empty ? 0 : secParsed.value),
                    presentations: presParsed.empty ? 0 : presParsed.value,
                    sales: salesPayload,
                    followUps: fUp.empty ? null : fUp.value,
                    completedFollowUps: cUp.empty ? null : cUp.value,
                    pendingFollowUps: pUp.empty ? null : pUp.value,
                    notes: correctionForm.notes,
                  }),
                });
                const data = await res.json();
                if (!res.ok) {
                  setCorrectionError(data?.message || 'ثبت اصلاح مجاز انجام نشد.');
                  return;
                }
                setCorrectionTarget(null);
                setCorrectionForm(null);
                setFeedback({
                  tone: data.affectedCommissions?.length > 0 ? 'warn' : 'ok',
                  text: data?.message || 'اصلاح مجاز گزارش با موفقیت ثبت شد.',
                });
                await fetchReports(filters);
              } catch {
                setCorrectionError('خطا در ارتباط با سرور.');
              } finally {
                setCorrecting(false);
              }
            }}
            className="w-full max-w-2xl rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-white p-5 sm:p-6 shadow-[var(--shadow-md)] space-y-4 my-8"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <h3 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                  <IconLock size={17} className="text-amber-600" />
                  اصلاح مجاز گزارش دوره بسته‌شده (دوره {correctionTarget.closedPeriodNumber})
                </h3>
                <p className="text-xs text-[var(--text-muted)] mt-0.5">
                  {correctionTarget.agentName} • {formatPersianDateOnly(correctionTarget.reportDate)}
                </p>
              </div>
              <button
                type="button"
                disabled={correcting}
                onClick={() => setCorrectionTarget(null)}
                aria-label="بستن"
                className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                <IconClose size={18} />
              </button>
            </div>

            <Alert tone="warn">
              این گزارش قفل شده است. با ثبت اصلاح مجاز، <strong>مقادیر اولیه و تاریخچه اصلاحات</strong> در گزارش و لاگ ممیزی ثبت می‌شود،
              اما <strong>آرشیو دوره بسته‌شده تغییر نمی‌کند</strong> و پورسانت‌های تأییدشده یا پرداخت‌شده به‌صورت خودکار بازمحاسبه نمی‌شوند.
            </Alert>

            {correctionError && <Alert tone="error">{correctionError}</Alert>}

            <div>
              <label htmlFor="corr-reason" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                دلیل اصلاح (الزامی — حداقل ۵ کاراکتر)
              </label>
              <Textarea
                id="corr-reason"
                rows={2}
                required
                value={correctionForm.reason}
                onChange={(e) => setCorrectionForm({ ...correctionForm, reason: e.target.value })}
                placeholder="علت دقیق اصلاح این گزارش دوره بسته‌شده را بنویسید..."
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">تعداد تماس</label>
                <Input type="number" min="0" value={correctionForm.totalCalls} onChange={(e) => setCorrectionForm({ ...correctionForm, totalCalls: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">دقیقه تماس</label>
                <Input type="number" min="0" value={correctionForm.durationMinutes} onChange={(e) => setCorrectionForm({ ...correctionForm, durationMinutes: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">ثانیه تماس</label>
                <Input type="number" min="0" max="59" value={correctionForm.durationSeconds} onChange={(e) => setCorrectionForm({ ...correctionForm, durationSeconds: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">معرفی</label>
                <Input type="number" min="0" value={correctionForm.presentations} onChange={(e) => setCorrectionForm({ ...correctionForm, presentations: e.target.value })} />
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[var(--text-primary)]">اقلام فروش (تومان)</span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    setCorrectionForm({
                      ...correctionForm,
                      sales: [...correctionForm.sales, createEmptySaleRow()],
                    })
                  }
                >
                  <IconPlus size={13} /> افزودن فروش
                </Button>
              </div>
              {correctionForm.sales.map((s, idx) => (
                <div key={s.localKey} className="flex items-center gap-2">
                  <Input
                    type="number"
                    min="0"
                    dir="ltr"
                    placeholder={`مبلغ فروش ${idx + 1}`}
                    value={s.amountInput}
                    onChange={(e) => {
                      const next = [...correctionForm.sales];
                      next[idx] = { ...next[idx], amountInput: e.target.value };
                      setCorrectionForm({ ...correctionForm, sales: next });
                    }}
                  />
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() =>
                      setCorrectionForm({
                        ...correctionForm,
                        sales: correctionForm.sales.filter((_, i) => i !== idx),
                      })
                    }
                  >
                    <IconTrash size={14} />
                  </Button>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">کل پیگیری</label>
                <Input type="number" min="0" value={correctionForm.followUps} onChange={(e) => setCorrectionForm({ ...correctionForm, followUps: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">انجام‌شده</label>
                <Input type="number" min="0" value={correctionForm.completedFollowUps} onChange={(e) => setCorrectionForm({ ...correctionForm, completedFollowUps: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs text-[var(--text-muted)] mb-1">باقی‌مانده</label>
                <Input type="number" min="0" value={correctionForm.pendingFollowUps} onChange={(e) => setCorrectionForm({ ...correctionForm, pendingFollowUps: e.target.value })} />
              </div>
            </div>

            <div>
              <label className="block text-xs text-[var(--text-muted)] mb-1">یادداشت</label>
              <Textarea rows={2} value={correctionForm.notes} onChange={(e) => setCorrectionForm({ ...correctionForm, notes: e.target.value })} />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <Button variant="secondary" disabled={correcting} onClick={() => setCorrectionTarget(null)}>
                انصراف
              </Button>
              <Button type="submit" variant="warning" loading={correcting}>
                <IconLock size={14} />
                ثبت اصلاح مجاز و ذخیره تاریخچه
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
