'use client';

import { formatDurationSeconds, formatPersianDateOnly, formatToman } from '@/lib/utils/date.js';

function fmtPercent(v) {
  return typeof v === 'number' && Number.isFinite(v) ? `${v}%` : '—';
}

export default function AgentAnalyticsSummary({ analytics }) {
  if (!analytics || !analytics.kpis) return null;
  const k = analytics.kpis;
  const meta = analytics.meta || {};

  return (
    <section className="space-y-4">
      {meta.hasArchives && meta.periodScope === 'active' && (
        <div className="rounded-[var(--radius-md)] border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-4 py-2.5 text-xs text-[var(--status-info-text)] leading-6">
          <strong>دوره فروش فعال:</strong> از{' '}
          <span className="tabular-nums font-semibold">{formatPersianDateOnly(meta.activePeriodStartDate)}</span>.
          {meta.isActivePeriodEmpty
            ? ' دوره قبلی بسته شده است و آمار دوره جدید شما از صفر آغاز می‌شود. گزارش‌های قبلی در پایین صفحه قابل مشاهده‌اند.'
            : ' آمار این بخش صرفاً مربوط به دوره فعال است.'}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="surface-card p-5 border-r-4 border-r-[var(--brand)]">
          <div className="text-xs font-medium text-[var(--text-muted)]">
            {meta.hasArchives && meta.periodScope === 'active' ? 'مجموع فروش دوره فعال' : 'مجموع فروش ۳۰ روز اخیر'}
          </div>
          <div className="text-2xl font-bold text-[var(--text-primary)] mt-1.5 tabular-nums">
            {formatToman(k.totalSalesAmountToman)}
          </div>
        </div>
        <div className="surface-card p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs text-[var(--text-muted)]">تعداد فروش</div>
            <div className="text-2xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">{k.totalSalesCount}</div>
          </div>
          <div className="border-r border-[var(--border-subtle)] pr-4">
            <div className="text-xs text-[var(--text-muted)]">میانگین هر فروش</div>
            <div className="text-base font-bold text-[var(--brand-hover)] mt-1 tabular-nums">
              {k.averageSaleAmountToman !== null ? formatToman(k.averageSaleAmountToman) : '—'}
            </div>
          </div>
        </div>
        <div className="surface-card p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-xs text-[var(--text-muted)]">روزهای گزارش‌دهی</div>
            <div className="text-2xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">{k.activeReportingDays}</div>
          </div>
          <div className="border-r border-[var(--border-subtle)] pr-4">
            <div className="text-xs text-[var(--text-muted)]">مدت مکالمه</div>
            <div className="text-base font-bold text-[var(--text-primary)] mt-1 tabular-nums">
              {formatDurationSeconds(k.totalCallDurationSeconds)}
            </div>
          </div>
        </div>
      </div>

      <div className="surface-card p-4 sm:p-5 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        <div>
          <div className="text-[var(--text-muted)]">مجموع تماس‌ها / معرفی‌ها</div>
          <div className="text-base font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
            {k.totalCalls} / {k.totalPresentations}
          </div>
        </div>
        <div>
          <div className="text-[var(--text-muted)]">تماس → معرفی</div>
          <div className="text-base font-bold text-[var(--status-info-text)] mt-0.5 tabular-nums">
            {fmtPercent(k.conversionRates.callsToPresentations)}
          </div>
        </div>
        <div>
          <div className="text-[var(--text-muted)]">معرفی → فروش</div>
          <div className="text-base font-bold text-[var(--status-info-text)] mt-0.5 tabular-nums">
            {fmtPercent(k.conversionRates.presentationsToSales)}
          </div>
        </div>
        <div>
          <div className="text-[var(--text-muted)]">تماس → فروش</div>
          <div className="text-base font-bold text-[var(--status-info-text)] mt-0.5 tabular-nums">
            {fmtPercent(k.conversionRates.callsToSales)}
          </div>
        </div>
      </div>
    </section>
  );
}
