'use client';

import { useState } from 'react';
import AnalyticsCharts from './AnalyticsCharts.js';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import { Alert, Input, Select } from './ui/FormControls.js';
import JalaliDateInput from './ui/JalaliDateInput.js';
import { IconDownload, IconRefresh } from './ui/Icons.js';
import {
  formatDurationSeconds,
  formatPersianDateOnly,
  formatToman,
} from '@/lib/utils/date.js';

const RANKING_OPTIONS = [
  { key: 'avgDailySalesAmountToman', label: 'میانگین فروش روزانه (مبلغ)' },
  { key: 'totalSalesAmountToman', label: 'مجموع مبلغ فروش' },
  { key: 'salesCount', label: 'تعداد فروش' },
  { key: 'avgDailySalesCount', label: 'میانگین فروش روزانه (تعداد)' },
  { key: 'totalCalls', label: 'تعداد تماس' },
  { key: 'totalPresentations', label: 'تعداد معرفی' },
  { key: 'callsToSales', label: 'نرخ تبدیل تماس به فروش' },
  { key: 'presentationsToSales', label: 'نرخ تبدیل معرفی به فروش' },
  { key: 'callsToPresentations', label: 'نرخ تبدیل تماس به معرفی' },
];

const COMPARISON_METRIC_LABELS = [
  { key: 'salesAmountToman', label: 'مجموع مبلغ فروش', fmt: 'toman' },
  { key: 'salesCount', label: 'تعداد فروش', fmt: 'number' },
  { key: 'totalCalls', label: 'تعداد تماس‌ها', fmt: 'number' },
  { key: 'totalPresentations', label: 'معرفی‌ها', fmt: 'number' },
  { key: 'totalFollowUps', label: 'کل پیگیری‌ها', fmt: 'nullable' },
  { key: 'callsToPresentations', label: 'تبدیل تماس به معرفی', fmt: 'percent' },
  { key: 'presentationsToSales', label: 'تبدیل معرفی به فروش', fmt: 'percent' },
  { key: 'callsToSales', label: 'تبدیل تماس به فروش', fmt: 'percent' },
];

function fmtPercent(value) {
  return typeof value === 'number' && Number.isFinite(value) ? `${value}%` : '—';
}

function fmtNullable(value) {
  return value === null || value === undefined ? 'نامشخص' : String(value);
}

function fmtMetricValue(val, fmt, emptyAsDash = false) {
  if (val === null || val === undefined) {
    if (emptyAsDash) return '—';
    return fmt === 'nullable' ? 'نامشخص' : '—';
  }
  if (fmt === 'toman') return formatToman(val);
  if (fmt === 'percent') return `${val}%`;
  return new Intl.NumberFormat('fa-IR').format(val);
}

function fmtSignedAbsolute(val, fmt) {
  if (val === null || val === undefined) return '—';
  const sign = val > 0 ? '+' : '';
  if (fmt === 'toman') return `${sign}${formatToman(val)}`;
  if (fmt === 'percent') return `${sign}${val} واحد٪`;
  return `${sign}${new Intl.NumberFormat('fa-IR').format(val)}`;
}

export default function AnalyticsDashboard({ initialAnalytics }) {
  const [analytics, setAnalytics] = useState(initialAnalytics);
  const [period, setPeriod] = useState(initialAnalytics?.meta?.period || 'monthly');
  const [periodMode, setPeriodMode] = useState(initialAnalytics?.meta?.periodScope === 'historical' ? 'all' : 'active');
  const [dateFrom, setDateFrom] = useState(initialAnalytics?.meta?.dateFrom || '');
  const [dateTo, setDateTo] = useState(initialAnalytics?.meta?.dateTo || '');
  const [agentId, setAgentId] = useState(initialAnalytics?.meta?.agentId || 'all');
  const [rankBy, setRankBy] = useState(initialAnalytics?.agentComparison?.rankBy || 'avgDailySalesAmountToman');
  const [compareFrom, setCompareFrom] = useState('');
  const [compareTo, setCompareTo] = useState('');
  const [showCompareInputs, setShowCompareInputs] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  function buildQueryParams(overrides = {}) {
    const params = new URLSearchParams();
    const p = overrides.period ?? period;
    const pm = overrides.periodMode ?? periodMode;
    const df = overrides.dateFrom ?? dateFrom;
    const dt = overrides.dateTo ?? dateTo;
    const ag = overrides.agentId ?? agentId;
    const rb = overrides.rankBy ?? rankBy;
    const cf = overrides.compareFrom ?? compareFrom;
    const ct = overrides.compareTo ?? compareTo;

    params.set('period', p);
    if (pm) params.set('periodMode', pm);
    if (p === 'custom' || df) params.set('dateFrom', df);
    if (p === 'custom' || dt) params.set('dateTo', dt);
    params.set('agentId', ag || 'all');
    params.set('rankBy', rb);
    if (cf && ct) {
      params.set('compareFrom', cf);
      params.set('compareTo', ct);
    }
    return params;
  }

  async function loadAnalytics(overrides = {}) {
    setLoading(true);
    setError('');
    try {
      const params = buildQueryParams(overrides);
      const res = await fetch(`/api/analytics?${params.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.message || 'دریافت تحلیل‌ها انجام نشد.');
        return;
      }
      setAnalytics(data);
      if (overrides.period !== undefined) setPeriod(overrides.period);
      if (overrides.periodMode !== undefined) setPeriodMode(overrides.periodMode);
      if (overrides.agentId !== undefined) setAgentId(overrides.agentId);
      if (overrides.rankBy !== undefined) setRankBy(overrides.rankBy);
      setDateFrom(data.meta.dateFrom);
      setDateTo(data.meta.dateTo);
    } catch {
      setError('خطا در ارتباط با سرور.');
    } finally {
      setLoading(false);
    }
  }

  function handleExportExcel() {
    window.location.href = `/api/analytics/export?${buildQueryParams().toString()}`;
  }

  const k = analytics.kpis;
  const cmp = analytics.periodComparison;

  return (
    <div className="space-y-5">
      {/* Control bar */}
      <section className="surface-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'daily', label: 'روزانه' },
                { key: 'weekly', label: 'هفتگی' },
                { key: 'monthly', label: 'ماهانه (۳۰ روز)' },
                { key: 'custom', label: 'بازه دلخواه' },
              ].map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    if (tab.key === 'custom') setPeriod('custom');
                    else loadAnalytics({ period: tab.key, dateFrom: '', dateTo: '' });
                  }}
                  className={`min-h-[36px] rounded-full border px-3.5 py-1 text-xs font-medium transition-colors cursor-pointer ${
                    period === tab.key
                      ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-hover)]'
                      : 'border-[var(--border-subtle)] bg-white text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-[var(--text-muted)]">
              {analytics.meta.isActivePeriodEmpty && analytics.meta.activePeriodStartDate ? (
                <>
                  شروع دوره فعال:{' '}
                  <span className="tabular-nums font-medium text-[var(--text-secondary)]">
                    {formatPersianDateOnly(analytics.meta.effectiveDateFrom)}
                  </span>{' '}
                  • هنوز گزارشی در دوره جدید ثبت نشده است • فقط گزارش‌های رسمی تأییدشده
                </>
              ) : (
                <>
                  بازه انتخابی:{' '}
                  <span className="tabular-nums font-medium text-[var(--text-secondary)]">
                    {formatPersianDateOnly(analytics.meta.effectiveDateFrom || analytics.meta.dateFrom)}
                  </span>{' '}
                  تا{' '}
                  <span className="tabular-nums font-medium text-[var(--text-secondary)]">
                    {formatPersianDateOnly(analytics.meta.dateTo)}
                  </span>{' '}
                  • فقط گزارش‌های رسمی تأییدشده
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {analytics.meta.hasArchives && (
              <div className="inline-flex rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-0.5 text-xs">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => loadAnalytics({ periodMode: 'active' })}
                  className={`rounded-full px-3 py-1 font-medium cursor-pointer transition-colors ${
                    analytics.meta.periodScope === 'active'
                      ? 'bg-[var(--brand)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  دوره فعال
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => loadAnalytics({ periodMode: 'all' })}
                  className={`rounded-full px-3 py-1 font-medium cursor-pointer transition-colors ${
                    analytics.meta.periodScope !== 'active'
                      ? 'bg-[var(--text-primary)] text-white'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  کل تاریخچه
                </button>
              </div>
            )}
            <Button variant="secondary" size="sm" onClick={() => setShowCompareInputs((p) => !p)}>
              {showCompareInputs ? 'بستن مقایسه دلخواه' : 'مقایسه بازه دلخواه'}
            </Button>
            <Button variant="primary" size="md" onClick={handleExportExcel}>
              <IconDownload size={16} />
              خروجی اکسل
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end pt-3 border-t border-[var(--border-subtle)]">
          <div>
            <label htmlFor="an-date-from" className="block text-xs text-[var(--text-muted)] mb-1">از تاریخ</label>
            <JalaliDateInput
              id="an-date-from"
              value={dateFrom}
              onChange={(val) => {
                setPeriod('custom');
                setDateFrom(val);
              }}
            />
          </div>
          <div>
            <label htmlFor="an-date-to" className="block text-xs text-[var(--text-muted)] mb-1">تا تاریخ</label>
            <JalaliDateInput
              id="an-date-to"
              value={dateTo}
              onChange={(val) => {
                setPeriod('custom');
                setDateTo(val);
              }}
            />
          </div>
          <div>
            <label htmlFor="an-agent" className="block text-xs text-[var(--text-muted)] mb-1">کارشناس</label>
            <Select id="an-agent" value={agentId} onChange={(e) => loadAnalytics({ agentId: e.target.value })}>
              <option value="all">همه کارشناسان</option>
              {(analytics.agents || []).map((a) => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor="an-rank" className="block text-xs text-[var(--text-muted)] mb-1">معیار رتبه‌بندی</label>
            <Select id="an-rank" value={rankBy} onChange={(e) => loadAnalytics({ rankBy: e.target.value })}>
              {RANKING_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>{opt.label}</option>
              ))}
            </Select>
          </div>
          <Button variant="dark" loading={loading} onClick={() => loadAnalytics({ period, dateFrom, dateTo })}>
            {!loading && <IconRefresh size={15} />}
            به‌روزرسانی
          </Button>
        </div>

        {showCompareInputs && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end pt-3 border-t border-[var(--border-subtle)]">
            <div>
              <label htmlFor="cmp-from" className="block text-xs text-[var(--text-muted)] mb-1">مقایسه با از تاریخ</label>
              <JalaliDateInput id="cmp-from" value={compareFrom} onChange={(val) => setCompareFrom(val)} />
            </div>
            <div>
              <label htmlFor="cmp-to" className="block text-xs text-[var(--text-muted)] mb-1">مقایسه با تا تاریخ</label>
              <JalaliDateInput id="cmp-to" value={compareTo} onChange={(val) => setCompareTo(val)} />
            </div>
            <div className="flex items-center gap-2">
              <Button variant="dark" loading={loading} onClick={() => loadAnalytics({ compareFrom, compareTo })} className="flex-1">
                اعمال مقایسه
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setCompareFrom('');
                  setCompareTo('');
                  loadAnalytics({ compareFrom: '', compareTo: '' });
                }}
              >
                خودکار
              </Button>
            </div>
          </div>
        )}
      </section>

      {error && <Alert tone="error">{error}</Alert>}

      {analytics.meta.hasArchives && analytics.meta.periodScope === 'active' && (
        <Alert tone="info">
          <strong>نمای دوره فعال:</strong> آخرین دوره بسته‌شده تا{' '}
          <span className="tabular-nums">{formatPersianDateOnly(analytics.meta.lastClosedDate)}</span> است. آمار این داشبورد صرفاً از{' '}
          <strong className="tabular-nums">{formatPersianDateOnly(analytics.meta.activePeriodStartDate)}</strong> محاسبه می‌شود.
          {analytics.meta.isActivePeriodEmpty &&
            ' هنوز گزارشی در دوره جدید ثبت نشده است و شاخص‌ها از صفر شروع شده‌اند.'}
        </Alert>
      )}

      {analytics.meta.hasArchives && analytics.meta.periodScope === 'historical' && (
        <Alert tone="neutral">
          <strong>نمای تاریخی:</strong> این گزارش شامل داده‌های دوره‌های بسته‌شده و فعال با هم است. برای مشاهده صرفاً دوره جاری روی «دوره فعال» و برای آرشیوهای نهایی روی بخش «بستن دوره فروش» بروید.
        </Alert>
      )}

      {/* Primary Executive KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="surface-card p-5 border-r-4 border-r-[var(--brand)]">
          <div className="text-xs font-medium text-[var(--text-muted)]">مجموع مبلغ فروش</div>
          <div className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums tracking-tight">
            {formatToman(k.totalSalesAmountToman)}
          </div>
          <div className="text-[11px] text-[var(--text-muted)] mt-2">
            بر اساس تاریخ ثبت فروش (نه الزاماً تاریخ تسویه)
          </div>
        </div>

        <div className="surface-card p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-[var(--text-muted)]">تعداد فروش</div>
            <div className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
              {k.totalSalesCount}
            </div>
          </div>
          <div className="border-r border-[var(--border-subtle)] pr-4 text-right">
            <div className="text-xs font-medium text-[var(--text-muted)]">میانگین هر فروش</div>
            <div className="text-base sm:text-lg font-bold text-[var(--brand-hover)] mt-1.5 tabular-nums">
              {k.averageSaleAmountToman !== null ? formatToman(k.averageSaleAmountToman) : '—'}
            </div>
          </div>
        </div>

        <div className="surface-card p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-medium text-[var(--text-muted)]">روزهای گزارش‌دهی فعال</div>
            <div className="text-2xl sm:text-3xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
              {k.activeReportingDays}
            </div>
          </div>
          <div className="border-r border-[var(--border-subtle)] pr-4 text-right">
            <div className="text-xs font-medium text-[var(--text-muted)]">مجموع مدت مکالمه</div>
            <div className="text-base sm:text-lg font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
              {formatDurationSeconds(k.totalCallDurationSeconds)}
            </div>
          </div>
        </div>
      </div>

      {/* Secondary Operational Metrics Strip (single clean surface with dividers) */}
      <section className="surface-card p-4 sm:p-5">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-y-4 gap-x-6">
          <div>
            <div className="text-xs text-[var(--text-muted)]">مجموع تماس‌ها</div>
            <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">{k.totalCalls}</div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">مجموع معرفی‌ها</div>
            <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">{k.totalPresentations}</div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">کل پیگیری‌ها</div>
            <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">{fmtNullable(k.totalFollowUps)}</div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">پیگیری انجام‌شده</div>
            <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">{fmtNullable(k.totalCompletedFollowUps)}</div>
          </div>
          <div>
            <div className="text-xs text-[var(--text-muted)]">پیگیری باقی‌مانده</div>
            <div className="text-xl font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">{fmtNullable(k.totalPendingFollowUps)}</div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="flex items-center justify-between rounded-[var(--radius-sm)] bg-[var(--status-info-bg)] border border-[var(--status-info-border)] px-3.5 py-2.5" title="معرفی ÷ تماس × ۱۰۰">
            <div>
              <div className="text-xs font-medium text-[var(--status-info-text)]">تماس → معرفی</div>
              <div className="text-[11px] text-sky-700/80">معرفی ÷ تماس × ۱۰۰</div>
            </div>
            <span className="text-lg font-bold text-[var(--status-info-text)] tabular-nums">
              {fmtPercent(k.conversionRates.callsToPresentations)}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-[var(--radius-sm)] bg-[var(--status-info-bg)] border border-[var(--status-info-border)] px-3.5 py-2.5" title="تعداد فروش ÷ معرفی × ۱۰۰">
            <div>
              <div className="text-xs font-medium text-[var(--status-info-text)]">معرفی → فروش</div>
              <div className="text-[11px] text-sky-700/80">فروش ÷ معرفی × ۱۰۰</div>
            </div>
            <span className="text-lg font-bold text-[var(--status-info-text)] tabular-nums">
              {fmtPercent(k.conversionRates.presentationsToSales)}
            </span>
          </div>
          <div className="flex items-center justify-between rounded-[var(--radius-sm)] bg-[var(--status-info-bg)] border border-[var(--status-info-border)] px-3.5 py-2.5" title="تعداد فروش ÷ تماس × ۱۰۰">
            <div>
              <div className="text-xs font-medium text-[var(--status-info-text)]">تماس → فروش</div>
              <div className="text-[11px] text-sky-700/80">فروش ÷ تماس × ۱۰۰</div>
            </div>
            <span className="text-lg font-bold text-[var(--status-info-text)] tabular-nums">
              {fmtPercent(k.conversionRates.callsToSales)}
            </span>
          </div>
        </div>
        <p className="mt-2.5 text-[11px] text-[var(--text-muted)]">
          نسبت‌های فوق عملیاتی هستند و لزوماً نرخ تبدیل مشتریان یکتا را نشان نمی‌دهند.
        </p>
      </section>

      {/* Charts */}
      <AnalyticsCharts
        trends={analytics.trends}
        salesDistribution={analytics.salesDistribution}
        dailyAgentComparison={analytics.dailyAgentComparison}
      />

      {/* Period Comparison */}
      {cmp && (
        <section className="surface-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">مقایسه دو بازه زمانی</h3>
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {formatPersianDateOnly(cmp.currentRange.dateFrom)} تا {formatPersianDateOnly(cmp.currentRange.dateTo)} در برابر {formatPersianDateOnly(cmp.previousRange.dateFrom)} تا {formatPersianDateOnly(cmp.previousRange.dateTo)}
            </span>
          </div>

          {!cmp.hasPreviousData && (
            <Alert tone="warn">
              در بازه مقایسه‌ای قبلی گزارش تأییدشده‌ای ثبت نشده است؛ بنابراین درصد تغییر با «—» نمایش داده می‌شود.
            </Alert>
          )}

          <div className="overflow-x-auto thin-scroll -mx-5 px-5">
            <table className="w-full text-xs text-right min-w-[560px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">شاخص</th>
                  <th className="py-2.5 px-3 font-medium">بازه فعلی</th>
                  <th className="py-2.5 px-3 font-medium">بازه قبلی</th>
                  <th className="py-2.5 px-3 font-medium">تغییر مطلق</th>
                  <th className="py-2.5 px-3 font-medium text-left">تغییر درصدی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {COMPARISON_METRIC_LABELS.map((item) => {
                  const m = cmp.metrics[item.key];
                  return (
                    <tr key={item.key} className="hover:bg-[var(--bg-surface-subtle)]">
                      <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">{item.label}</td>
                      <td className="py-2.5 px-3 tabular-nums">{fmtMetricValue(m?.current, item.fmt)}</td>
                      <td className="py-2.5 px-3 tabular-nums text-[var(--text-muted)]">
                        {fmtMetricValue(m?.previous, item.fmt, !cmp.hasPreviousData)}
                      </td>
                      <td className="py-2.5 px-3 tabular-nums font-medium">{fmtSignedAbsolute(m?.absolute, item.fmt)}</td>
                      <td className="py-2.5 px-3 text-left tabular-nums">
                        {m?.percent === null || m?.percent === undefined ? (
                          '—'
                        ) : (
                          <StatusBadge tone={m.percent > 0 ? 'ok' : m.percent < 0 ? 'error' : 'neutral'}>
                            {m.percent > 0 ? `+${m.percent}%` : `${m.percent}%`}
                          </StatusBadge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Fair Agent Comparison & Ranking Table */}
      <section className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">مقایسه و رتبه‌بندی منصفانه کارشناسان</h3>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              نمایش هم‌زمان مجموع و میانگین روزانه بر اساس روزهای دارای گزارش تأییدشده
            </p>
          </div>
          <StatusBadge tone="info">معیار: {analytics.agentComparison.rankByLabel}</StatusBadge>
        </div>

        {analytics.agentComparison.insufficientDataWarning && (
          <Alert tone="warn">{analytics.agentComparison.insufficientDataWarning}</Alert>
        )}

        <div className="overflow-x-auto thin-scroll -mx-5 px-5">
          <table className="w-full text-xs text-right min-w-[920px]">
            <thead>
              <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]">
                <th className="py-2.5 px-3 font-medium">رتبه</th>
                <th className="py-2.5 px-3 font-medium">کارشناس</th>
                <th className="py-2.5 px-3 font-medium">روز گزارش</th>
                <th className="py-2.5 px-3 font-medium">تماس (کل / روزانه)</th>
                <th className="py-2.5 px-3 font-medium">معرفی</th>
                <th className="py-2.5 px-3 font-medium">فروش (کل / روزانه)</th>
                <th className="py-2.5 px-3 font-medium">مجموع فروش</th>
                <th className="py-2.5 px-3 font-medium">میانگین فروش روزانه</th>
                <th className="py-2.5 px-3 font-medium">میانگین هر فروش</th>
                <th className="py-2.5 px-3 font-medium">پیگیری (کل / انجام)</th>
                <th className="py-2.5 px-3 font-medium">تبدیل (ت→م / م→ف / ت→ف)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {analytics.agentComparison.rows.map((row) => (
                <tr key={row.agentId} className="hover:bg-[var(--bg-surface-subtle)] transition-colors">
                  <td className="py-3 px-3 font-bold tabular-nums text-[var(--text-primary)]">{row.rank ?? '—'}</td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <div className="font-medium text-[var(--text-primary)]">{row.agentName}</div>
                    <div className="text-[11px] font-mono text-[var(--text-muted)]" dir="ltr">{row.agentUsername}</div>
                  </td>
                  <td className="py-3 px-3 tabular-nums">{row.reportingDays}</td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap">{row.totalCalls} / {row.avgDailyCalls ?? '—'}</td>
                  <td className="py-3 px-3 tabular-nums">{row.totalPresentations}</td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap">{row.salesCount} / {row.avgDailySalesCount ?? '—'}</td>
                  <td className="py-3 px-3 tabular-nums font-medium whitespace-nowrap">
                    {row.reportingDays > 0 ? formatToman(row.totalSalesAmountToman) : '—'}
                  </td>
                  <td className="py-3 px-3 tabular-nums text-[var(--brand-hover)] font-semibold whitespace-nowrap">
                    {row.avgDailySalesAmountToman !== null ? formatToman(row.avgDailySalesAmountToman) : '—'}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                    {row.averageSaleAmountToman !== null ? formatToman(row.averageSaleAmountToman) : '—'}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                    {fmtNullable(row.totalFollowUps)} / {fmtNullable(row.totalCompletedFollowUps)}
                  </td>
                  <td className="py-3 px-3 tabular-nums whitespace-nowrap">
                    {fmtPercent(row.callsToPresentations)} / {fmtPercent(row.presentationsToSales)} / {fmtPercent(row.callsToSales)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
