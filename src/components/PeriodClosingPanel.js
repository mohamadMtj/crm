'use client';

import { useState } from 'react';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import { Alert, EmptyState, Input, Textarea } from './ui/FormControls.js';
import JalaliDateInput from './ui/JalaliDateInput.js';
import {
  IconArchive,
  IconCheck,
  IconClose,
  IconDownload,
  IconEye,
  IconLock,
  IconRefresh,
  IconSearch,
  IconShield,
} from './ui/Icons.js';
import {
  formatDurationSeconds,
  formatPersianDateOnly,
  formatPersianDateRange,
  formatPersianDateTime,
  formatToman,
} from '@/lib/utils/date.js';

function fmtPercent(value) {
  return typeof value === 'number' && Number.isFinite(value) ? `${value}%` : '—';
}

function fmtNullable(value) {
  return value === null || value === undefined ? 'نامشخص' : new Intl.NumberFormat('fa-IR').format(value);
}

function fmtDateTime(iso) {
  return formatPersianDateTime(iso);
}

export default function PeriodClosingPanel({
  initialArchives = [],
  initialBoundary = null,
  defaultEndDate = '',
}) {
  const [archives, setArchives] = useState(initialArchives);
  const [boundary, setBoundary] = useState(
    initialBoundary || {
      hasArchives: false,
      archiveCount: 0,
      lastClosedDate: null,
      activePeriodStartDate: null,
      nextPeriodNumber: 1,
    }
  );

  const [endDate, setEndDate] = useState(defaultEndDate);
  const [notes, setNotes] = useState('');
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [closing, setClosing] = useState(false);

  const [filters, setFilters] = useState({ dateFrom: '', dateTo: '', search: '' });
  const [loadingList, setLoadingList] = useState(false);

  const [detailState, setDetailState] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [feedback, setFeedback] = useState(null);

  async function refreshArchives(activeFilters = filters) {
    setLoadingList(true);
    try {
      const params = new URLSearchParams();
      if (activeFilters.dateFrom) params.set('dateFrom', activeFilters.dateFrom);
      if (activeFilters.dateTo) params.set('dateTo', activeFilters.dateTo);
      if (activeFilters.search.trim()) params.set('search', activeFilters.search.trim());

      const res = await fetch(`/api/period-closings?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'دریافت آرشیو دوره‌ها انجام نشد.' });
        return;
      }
      setArchives(data.archives || []);
      if (data.boundary) setBoundary(data.boundary);
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setLoadingList(false);
    }
  }

  async function handlePreview(e) {
    if (e) e.preventDefault();
    if (!endDate) {
      setFeedback({ tone: 'error', text: 'لطفاً تاریخ پایان دوره را انتخاب کنید.' });
      return;
    }
    setLoadingPreview(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/period-closings/preview?endDate=${encodeURIComponent(endDate)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'دریافت پیش‌نمایش دوره انجام نشد.' });
        setPreview(null);
        return;
      }
      setPreview(data.preview || null);
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setLoadingPreview(false);
    }
  }

  async function handleConfirmClose() {
    if (!preview || !preview.canClose || !confirmChecked) return;
    setClosing(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/period-closings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          endDate: preview.endDate,
          notes: notes.trim(),
          confirmed: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'بستن دوره فروش انجام نشد.' });
        return;
      }

      setConfirmOpen(false);
      setConfirmChecked(false);
      setPreview(null);
      setNotes('');
      setFeedback({
        tone: 'ok',
        text: `${data?.message || 'دوره فروش بسته شد.'} دوره جدید از ${formatPersianDateOnly(data.archive.nextPeriodStartDate)} آغاز می‌شود.`,
      });
      await refreshArchives(filters);
      if (data.archive?.id) {
        openArchiveDetail(data.archive.id);
      }
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setClosing(false);
    }
  }

  async function openArchiveDetail(archiveId) {
    setLoadingDetail(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/period-closings/${encodeURIComponent(archiveId)}`, {
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'دریافت جزئیات آرشیو انجام نشد.' });
        return;
      }
      setDetailState(data);
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setLoadingDetail(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Active Period Status Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="surface-card p-4 border-r-4 border-r-[var(--brand)]">
          <div className="text-xs text-[var(--text-muted)]">دوره بعدی برای بستن</div>
          <div className="text-xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">
            دوره شماره {boundary.nextPeriodNumber || 1}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
            {boundary.hasArchives ? 'ادامه پس از آخرین دوره بسته‌شده' : 'هنوز دوره‌ای بسته نشده است'}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">شروع دوره فعال فعلی</div>
          <div className="text-lg font-bold text-[var(--text-primary)] mt-1 tabular-nums">
            {boundary.activePeriodStartDate ? formatPersianDateOnly(boundary.activePeriodStartDate) : 'باز (بدون محدودیت)'}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">آخرین تاریخ بسته‌شده</div>
          <div className="text-lg font-bold text-[var(--text-primary)] mt-1 tabular-nums">
            {boundary.lastClosedDate ? formatPersianDateOnly(boundary.lastClosedDate) : '—'}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">تعداد آرشیوهای ثبت‌شده</div>
          <div className="text-2xl font-bold text-[var(--brand-hover)] mt-0.5 tabular-nums">
            {boundary.archiveCount ?? archives.length}
          </div>
          <div className="text-[11px] text-[var(--text-muted)]">تغییرناپذیر و دارای هش SHA-256</div>
        </div>
      </section>

      {feedback && <Alert tone={feedback.tone}>{feedback.text}</Alert>}

      {/* Close New Period Card */}
      <section className="surface-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <IconLock size={18} className="text-[var(--brand)]" />
              بستن دوره فروش ماهانه
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-1 leading-6">
              پس از بستن دوره، عملکرد کل تیم و تک‌تک کارشناسان در یک فایل آرشیو جداگانه و تغییرناپذیر ذخیره می‌شود،
              گزارش‌های آن دوره قفل می‌شوند و داشبورد دوره جدید از روز بعد از صفر آغاز می‌گردد. گزارش‌های روزانه قبلی حذف یا بازنویسی نمی‌شوند.
            </p>
          </div>
        </div>

        <form onSubmit={handlePreview} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-3">
            <label htmlFor="close-end-date" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              تاریخ پایان دوره (شمسی)
            </label>
            <JalaliDateInput
              id="close-end-date"
              value={endDate}
              onChange={(val) => {
                setEndDate(val);
                setPreview(null);
              }}
              required
            />
          </div>
          <div className="md:col-span-6">
            <label htmlFor="close-notes" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              یادداشت بستن دوره (اختیاری)
            </label>
            <Input
              id="close-notes"
              type="text"
              maxLength={500}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="مثال: پایان دوره فروش دی‌ماه"
            />
          </div>
          <div className="md:col-span-3">
            <Button type="submit" variant="dark" loading={loadingPreview} className="w-full">
              {!loadingPreview && <IconEye size={16} />}
              پیش‌نمایش عملکرد
            </Button>
          </div>
        </form>

        {/* Preview Content */}
        {preview && (
          <div className="rounded-[var(--radius-md)] border border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] p-4 sm:p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-3">
              <div>
                <div className="text-sm font-bold text-[var(--text-primary)]">
                  پیش‌نمایش دوره شماره {preview.periodNumber}:{' '}
                  <span className="tabular-nums">{preview.periodLabel}</span>
                </div>
                <div className="text-xs text-[var(--text-muted)] mt-0.5 tabular-nums">
                  {formatPersianDateRange(preview.startDate, preview.endDate)} • شروع دوره بعدی: {formatPersianDateOnly(preview.nextPeriodStartDate)}
                </div>
              </div>
              <StatusBadge tone={preview.canClose ? 'ok' : 'error'}>
                {preview.canClose ? 'آماده برای بستن' : 'غیرقابل بستن'}
              </StatusBadge>
            </div>

            {!preview.canClose && preview.blockerReason && (
              <Alert tone="error">{preview.blockerReason}</Alert>
            )}

            {(preview.warnings || []).map((w, idx) => (
              <Alert key={idx} tone="warn">{w}</Alert>
            ))}

            {/* Preview KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <div className="surface-card p-3">
                <div className="text-[11px] text-[var(--text-muted)]">مجموع فروش</div>
                <div className="text-sm font-bold text-[var(--brand-hover)] mt-1 tabular-nums">
                  {formatToman(preview.teamTotals.totalSalesAmountToman)}
                </div>
              </div>
              <div className="surface-card p-3">
                <div className="text-[11px] text-[var(--text-muted)]">تعداد فروش</div>
                <div className="text-lg font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                  {preview.teamTotals.totalSalesCount}
                </div>
              </div>
              <div className="surface-card p-3">
                <div className="text-[11px] text-[var(--text-muted)]">تماس / مدت</div>
                <div className="text-sm font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                  {preview.teamTotals.totalCalls} تماس
                </div>
                <div className="text-[10px] text-[var(--text-muted)] tabular-nums">
                  {formatDurationSeconds(preview.teamTotals.totalCallDurationSeconds)}
                </div>
              </div>
              <div className="surface-card p-3">
                <div className="text-[11px] text-[var(--text-muted)]">معرفی / پرزنت</div>
                <div className="text-lg font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                  {preview.teamTotals.totalPresentations}
                </div>
              </div>
              <div className="surface-card p-3">
                <div className="text-[11px] text-[var(--text-muted)]">کل پیگیری</div>
                <div className="text-lg font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                  {fmtNullable(preview.teamTotals.totalFollowUps)}
                </div>
              </div>
              <div className="surface-card p-3">
                <div className="text-[11px] text-[var(--text-muted)]">گزارش‌های رسمی</div>
                <div className="text-lg font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                  {preview.teamTotals.reportCount}
                </div>
              </div>
            </div>

            {/* Financial Commission Summary (Read-only snapshot) */}
            <div className="surface-card p-3.5 space-y-2">
              <div className="text-xs font-semibold text-[var(--text-primary)]">
                خلاصه مالی پورسانت‌های ثبت‌شده در دوره (بدون محاسبه مجدد یا بازنویسی)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-[var(--text-muted)]">محاسبه‌شده: </span>
                  <strong className="tabular-nums">{formatToman(preview.financialSummary.calculatedCommissionToman)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">در انتظار تأیید: </span>
                  <strong className="tabular-nums">{formatToman(preview.financialSummary.awaitingApprovalCommissionToman)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">تأییدشده: </span>
                  <strong className="tabular-nums text-emerald-700">{formatToman(preview.financialSummary.approvedCommissionToman)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">پرداخت‌شده: </span>
                  <strong className="tabular-nums text-[var(--brand-hover)]">{formatToman(preview.financialSummary.paidCommissionToman)}</strong>
                </div>
              </div>
            </div>

            {/* Preview Agents Table (includes zero-sales agents) */}
            <div className="overflow-x-auto thin-scroll">
              <table className="w-full text-xs sm:text-sm text-right min-w-[760px] bg-white rounded-[var(--radius-sm)] border border-[var(--border-subtle)] overflow-hidden">
                <thead>
                  <tr className="bg-[var(--bg-surface-muted)] text-xs text-[var(--text-secondary)]">
                    <th className="py-2.5 px-3 font-medium">رتبه</th>
                    <th className="py-2.5 px-3 font-medium">کارشناس</th>
                    <th className="py-2.5 px-3 font-medium">روز گزارش</th>
                    <th className="py-2.5 px-3 font-medium">تماس</th>
                    <th className="py-2.5 px-3 font-medium">معرفی</th>
                    <th className="py-2.5 px-3 font-medium">تعداد فروش</th>
                    <th className="py-2.5 px-3 font-medium">مبلغ فروش</th>
                    <th className="py-2.5 px-3 font-medium">سهم٪</th>
                    <th className="py-2.5 px-3 font-medium">پیگیری</th>
                    <th className="py-2.5 px-3 font-medium">تبدیل تماس→فروش</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {preview.agentsSnapshot.map((ag) => (
                    <tr key={ag.agentId} className="hover:bg-[var(--bg-surface-subtle)]">
                      <td className="py-2.5 px-3 tabular-nums font-semibold">{ag.rank ?? '—'}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[var(--text-primary)]">{ag.agentName}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]" dir="ltr">{ag.agentUsername}</div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums">{ag.reportingDays}</td>
                      <td className="py-2.5 px-3 tabular-nums">{ag.totalCalls}</td>
                      <td className="py-2.5 px-3 tabular-nums">{ag.totalPresentations}</td>
                      <td className="py-2.5 px-3 tabular-nums">{ag.salesCount}</td>
                      <td className="py-2.5 px-3 tabular-nums font-semibold">{formatToman(ag.totalSalesAmountToman)}</td>
                      <td className="py-2.5 px-3 tabular-nums">{fmtPercent(ag.salesSharePercent)}</td>
                      <td className="py-2.5 px-3 tabular-nums">{fmtNullable(ag.totalFollowUps)}</td>
                      <td className="py-2.5 px-3 tabular-nums">{fmtPercent(ag.callsToSales)}</td>
                    </tr>
                  ))}
                  {preview.agentsSnapshot.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-6 text-center text-xs text-[var(--text-muted)]">
                        هیچ کارشناسی ثبت نشده است.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
              <div className="text-xs text-[var(--text-muted)]">
                با تأیید نهایی، تمام گزارش‌های بازه <strong className="tabular-nums">{formatPersianDateOnly(preview.startDate)}</strong> تا{' '}
                <strong className="tabular-nums">{formatPersianDateOnly(preview.endDate)}</strong> قفل می‌شوند.
              </div>
              <Button
                variant="primary"
                size="lg"
                disabled={!preview.canClose}
                onClick={() => {
                  setConfirmChecked(false);
                  setConfirmOpen(true);
                }}
              >
                <IconLock size={16} />
                بستن نهایی دوره فروش
              </Button>
            </div>
          </div>
        )}
      </section>

      {/* Archive History */}
      <section className="surface-card p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
              <IconArchive size={18} className="text-[var(--brand)]" />
              تاریخچه آرشیو دوره‌های فروش
            </h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              هر آرشیو در فایل جداگانه نگهداری می‌شود و از طریق عملیات عادی قابل ویرایش یا حذف نیست.
            </p>
          </div>
          <Button variant="secondary" size="sm" loading={loadingList} onClick={() => refreshArchives(filters)}>
            {!loadingList && <IconRefresh size={14} />}
            به‌روزرسانی
          </Button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            refreshArchives(filters);
          }}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end"
        >
          <div>
            <label htmlFor="arc-filter-from" className="block text-xs text-[var(--text-muted)] mb-1">از تاریخ</label>
            <JalaliDateInput
              id="arc-filter-from"
              value={filters.dateFrom}
              onChange={(val) => setFilters({ ...filters, dateFrom: val })}
            />
          </div>
          <div>
            <label htmlFor="arc-filter-to" className="block text-xs text-[var(--text-muted)] mb-1">تا تاریخ</label>
            <JalaliDateInput
              id="arc-filter-to"
              value={filters.dateTo}
              onChange={(val) => setFilters({ ...filters, dateTo: val })}
            />
          </div>
          <div className="relative">
            <label htmlFor="arc-filter-search" className="block text-xs text-[var(--text-muted)] mb-1">جست‌وجو</label>
            <IconSearch size={14} className="absolute right-3 bottom-[13px] text-[var(--text-muted)] pointer-events-none" />
            <Input
              id="arc-filter-search"
              type="search"
              value={filters.search}
              onChange={(e) => setFilters({ ...filters, search: e.target.value })}
              placeholder="شماره دوره، مدیر، یادداشت..."
              className="pr-8"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <Button type="submit" variant="dark" loading={loadingList} className="flex-1">فیلتر</Button>
            <Button
              variant="secondary"
              onClick={() => {
                const cleared = { dateFrom: '', dateTo: '', search: '' };
                setFilters(cleared);
                refreshArchives(cleared);
              }}
            >
              پاک‌کردن
            </Button>
          </div>
        </form>

        {archives.length === 0 ? (
          <EmptyState
            icon={<IconArchive size={20} />}
            title="هنوز هیچ دوره فروشی بسته و آرشیو نشده است"
            description="برای ایجاد اولین آرشیو ماهانه، تاریخ پایان دوره را در بخش بالا انتخاب و پیش‌نمایش را بررسی کنید."
          />
        ) : (
          <div className="overflow-x-auto thin-scroll -mx-5 px-5">
            <table className="w-full text-sm text-right min-w-[780px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">دوره</th>
                  <th className="py-2.5 px-3 font-medium">بازه زمانی</th>
                  <th className="py-2.5 px-3 font-medium">زمان و مدیر بستن</th>
                  <th className="py-2.5 px-3 font-medium">فروش تیم</th>
                  <th className="py-2.5 px-3 font-medium">گزارش / کارشناس</th>
                  <th className="py-2.5 px-3 font-medium">اصالت</th>
                  <th className="py-2.5 px-3 font-medium text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {archives.map((arc) => (
                  <tr key={arc.id} className="hover:bg-[var(--bg-surface-subtle)] transition-colors">
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-bold text-[var(--text-primary)] tabular-nums">دوره {arc.periodNumber}</div>
                      <div className="text-[10px] font-mono text-[var(--text-muted)]" dir="ltr">{arc.id.slice(0, 14)}…</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="text-xs font-medium text-[var(--text-primary)] tabular-nums">
                        {formatPersianDateRange(arc.startDate, arc.endDate)}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-xs">
                      <div className="text-[var(--text-primary)]">{arc.closedByName || arc.closedBy}</div>
                      <div className="text-[11px] text-[var(--text-muted)] tabular-nums">{fmtDateTime(arc.closedAt)}</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="font-bold text-[var(--brand-hover)] tabular-nums">
                        {formatToman(arc.teamTotals.totalSalesAmountToman)}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                        {arc.teamTotals.totalSalesCount} فروش
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap text-xs tabular-nums">
                      <div>{arc.teamTotals.reportCount} گزارش</div>
                      <div className="text-[var(--text-muted)]">{arc.teamTotals.agentCount} کارشناس</div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusBadge tone={arc.integrityValid !== false ? 'ok' : 'error'}>
                        {arc.integrityValid !== false ? 'تأییدشده' : 'مخدوش'}
                      </StatusBadge>
                    </td>
                    <td className="py-3 px-3 text-left whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          loading={loadingDetail && detailState?.archive?.id === arc.id}
                          onClick={() => openArchiveDetail(arc.id)}
                        >
                          <IconEye size={13} />
                          جزئیات
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => {
                            window.location.href = `/api/period-closings/${encodeURIComponent(arc.id)}/export`;
                          }}
                        >
                          <IconDownload size={13} />
                          اکسل
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Archive Detail Section */}
      {detailState && detailState.archive && (
        <section className="surface-card p-5 sm:p-6 space-y-5 border-2 border-[var(--brand-border)]">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[var(--text-primary)]">
                  جزئیات آرشیو دوره شماره {detailState.archive.periodNumber}
                </h3>
                <StatusBadge tone={detailState.integrity?.valid ? 'ok' : 'error'}>
                  <IconShield size={12} />
                  {detailState.integrity?.valid ? 'اصالت آرشیو تأیید شد' : 'هشدار دستکاری آرشیو'}
                </StatusBadge>
              </div>
              <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                بازه: {formatPersianDateRange(detailState.archive.startDate, detailState.archive.endDate)} •
                بسته‌شده توسط: {detailState.archive.closedByName || detailState.archive.closedBy} •{' '}
                زمان: {fmtDateTime(detailState.archive.closedAt)}
              </p>
              <p className="text-[11px] font-mono text-[var(--text-muted)] break-all" dir="ltr">
                ID: {detailState.archive.id} | SHA-256: {detailState.archive.integrityHash}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  window.location.href = `/api/period-closings/${encodeURIComponent(detailState.archive.id)}/export`;
                }}
              >
                <IconDownload size={14} />
                خروجی اکسل
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setDetailState(null)}>
                <IconClose size={15} />
                بستن
              </Button>
            </div>
          </div>

          {detailState.archive.notes && (
            <Alert tone="info">
              <strong>یادداشت مدیر در زمان بستن دوره:</strong> {detailState.archive.notes}
            </Alert>
          )}

          {/* Team Summary KPIs */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="surface-subtle p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">مجموع فروش دوره</div>
              <div className="text-base font-bold text-[var(--brand-hover)] mt-1 tabular-nums">
                {formatToman(detailState.archive.teamTotals.totalSalesAmountToman)}
              </div>
            </div>
            <div className="surface-subtle p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">تعداد فروش</div>
              <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                {detailState.archive.teamTotals.totalSalesCount}
              </div>
            </div>
            <div className="surface-subtle p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">تماس / معرفی</div>
              <div className="text-base font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                {detailState.archive.teamTotals.totalCalls} / {detailState.archive.teamTotals.totalPresentations}
              </div>
            </div>
            <div className="surface-subtle p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">پورسانت تأییدشده</div>
              <div className="text-base font-bold text-emerald-700 mt-1 tabular-nums">
                {formatToman(detailState.archive.financialSummary?.approvedCommissionToman ?? 0)}
              </div>
            </div>
            <div className="surface-subtle p-3.5">
              <div className="text-[11px] text-[var(--text-muted)]">پورسانت پرداخت‌شده</div>
              <div className="text-base font-bold text-[var(--text-primary)] mt-1 tabular-nums">
                {formatToman(detailState.archive.financialSummary?.paidCommissionToman ?? 0)}
              </div>
            </div>
          </div>

          {/* Individual Agent Snapshot Table */}
          <div className="space-y-2">
            <h4 className="text-sm font-semibold text-[var(--text-primary)]">
              عملکرد کارشناسان در این آرشیو ({detailState.archive.agentsSnapshot.length} نفر — شامل فروش صفر)
            </h4>
            <div className="overflow-x-auto thin-scroll">
              <table className="w-full text-xs sm:text-sm text-right min-w-[820px] border border-[var(--border-subtle)] rounded-[var(--radius-sm)] overflow-hidden">
                <thead>
                  <tr className="bg-[var(--bg-surface-muted)] text-xs text-[var(--text-secondary)]">
                    <th className="py-2.5 px-3 font-medium">رتبه</th>
                    <th className="py-2.5 px-3 font-medium">کارشناس</th>
                    <th className="py-2.5 px-3 font-medium">روز گزارش</th>
                    <th className="py-2.5 px-3 font-medium">تماس / مدت</th>
                    <th className="py-2.5 px-3 font-medium">معرفی</th>
                    <th className="py-2.5 px-3 font-medium">تعداد فروش</th>
                    <th className="py-2.5 px-3 font-medium">مبلغ فروش</th>
                    <th className="py-2.5 px-3 font-medium">سهم٪</th>
                    <th className="py-2.5 px-3 font-medium">تماس→فروش</th>
                    <th className="py-2.5 px-3 font-medium">پورسانت تأیید/پرداخت</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)] bg-white">
                  {detailState.archive.agentsSnapshot.map((ag) => (
                    <tr key={ag.agentId}>
                      <td className="py-2.5 px-3 tabular-nums font-bold">{ag.rank ?? '—'}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-[var(--text-primary)]">{ag.agentName}</div>
                        <div className="text-[11px] font-mono text-[var(--text-muted)]" dir="ltr">{ag.agentUsername}</div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums">{ag.reportingDays}</td>
                      <td className="py-2.5 px-3 tabular-nums">
                        <div>{ag.totalCalls}</div>
                        <div className="text-[11px] text-[var(--text-muted)]">{formatDurationSeconds(ag.totalCallDurationSeconds)}</div>
                      </td>
                      <td className="py-2.5 px-3 tabular-nums">{ag.totalPresentations}</td>
                      <td className="py-2.5 px-3 tabular-nums">{ag.salesCount}</td>
                      <td className="py-2.5 px-3 tabular-nums font-semibold">{formatToman(ag.totalSalesAmountToman)}</td>
                      <td className="py-2.5 px-3 tabular-nums">{fmtPercent(ag.salesSharePercent)}</td>
                      <td className="py-2.5 px-3 tabular-nums">{fmtPercent(ag.callsToSales)}</td>
                      <td className="py-2.5 px-3 text-[11px] tabular-nums">
                        <div>تأیید: {formatToman(ag.commissions?.approvedToman ?? 0)}</div>
                        <div className="text-[var(--text-muted)]">پرداخت: {formatToman(ag.commissions?.paidToman ?? 0)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Post-close authorized corrections transparency notice */}
          {Array.isArray(detailState.correctionsAfterClose) && detailState.correctionsAfterClose.length > 0 && (
            <div className="rounded-[var(--radius-md)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 space-y-3">
              <div className="text-xs font-bold text-[var(--status-warning-text)]">
                توجه: {detailState.correctionsAfterClose.length} اصلاح مجاز توسط مدیر پس از بستن این دوره ثبت شده است
                (اعداد آرشیو بالا تغییرناپذیر باقی مانده‌اند).
              </div>
              <div className="space-y-2">
                {detailState.correctionsAfterClose.map((c) => (
                  <div key={c.id} className="rounded-[var(--radius-sm)] bg-white/80 border border-[var(--status-warning-border)] p-3 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong>
                        اصلاح #{c.correctionNumber} — {c.agentName} ({formatPersianDateOnly(c.reportDate)})
                      </strong>
                      <span className="text-[var(--text-muted)] tabular-nums">{fmtDateTime(c.correctedAt)}</span>
                    </div>
                    <div>دلیل: {c.reason}</div>
                    <div className="tabular-nums text-[var(--text-secondary)]">
                      فروش: {formatToman(c.previousValues?.salesAmountToman ?? 0)} →{' '}
                      <strong>{formatToman(c.newValues?.salesAmountToman ?? 0)}</strong>
                      {' • '}تماس: {c.previousValues?.totalCalls ?? 0} → <strong>{c.newValues?.totalCalls ?? 0}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Explicit Confirmation Modal */}
      {confirmOpen && preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="close-period-confirm-title"
          onClick={(e) => {
            if (e.target === e.currentTarget && !closing) setConfirmOpen(false);
          }}
        >
          <div className="w-full max-w-lg rounded-[var(--radius-lg)] border border-[var(--border-subtle)] bg-white p-5 sm:p-6 shadow-[var(--shadow-md)] space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h3 id="close-period-confirm-title" className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                <IconLock size={18} className="text-amber-600" />
                تأیید نهایی بستن دوره فروش شماره {preview.periodNumber}
              </h3>
              <button
                type="button"
                disabled={closing}
                onClick={() => setConfirmOpen(false)}
                aria-label="بستن"
                className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
              >
                <IconClose size={18} />
              </button>
            </div>

            <div className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5 text-xs sm:text-sm space-y-1.5 leading-6">
              <div>بازه دوره: <strong className="tabular-nums">{formatPersianDateOnly(preview.startDate)}</strong> تا <strong className="tabular-nums">{formatPersianDateOnly(preview.endDate)}</strong></div>
              <div>تعداد گزارش‌های قفل‌شونده: <strong className="tabular-nums">{preview.teamTotals.reportCount} گزارش</strong></div>
              <div>مجموع فروش دوره: <strong className="tabular-nums text-[var(--brand-hover)]">{formatToman(preview.teamTotals.totalSalesAmountToman)}</strong> ({preview.teamTotals.totalSalesCount} فروش)</div>
              <div>شروع دوره جدید: <strong className="tabular-nums">{formatPersianDateOnly(preview.nextPeriodStartDate)}</strong></div>
            </div>

            <Alert tone="warn">
              این عملیات قابل بازگشت نیست. فایل آرشیو تغییرناپذیر خواهد بود و گزارش‌های این بازه دیگر از طریق ویرایش عادی قابل تغییر نخواهند بود.
              گزارش‌های روزانه و پورسانت‌های تأییدشده یا پرداخت‌شده حذف یا بازنویسی نمی‌شوند.
            </Alert>

            <label className="flex items-start gap-2.5 text-xs sm:text-sm text-[var(--text-primary)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={confirmChecked}
                onChange={(e) => setConfirmChecked(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--brand)]"
              />
              <span>عملکرد همه کارشناسان و مجموع فروش را بررسی کردم و بستن نهایی این دوره را تأیید می‌کنم.</span>
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <Button variant="secondary" disabled={closing} onClick={() => setConfirmOpen(false)}>
                انصراف
              </Button>
              <Button
                variant="dangerSolid"
                loading={closing}
                disabled={!confirmChecked || closing}
                onClick={handleConfirmClose}
              >
                <IconCheck size={15} />
                تأیید و بستن نهایی دوره
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
