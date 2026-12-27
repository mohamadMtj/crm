'use client';

import { useState } from 'react';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import { Alert, EmptyState } from './ui/FormControls.js';
import JalaliDateInput from './ui/JalaliDateInput.js';
import { IconReports } from './ui/Icons.js';
import { formatDurationSeconds, formatPersianDateOnly, formatToman } from '@/lib/utils/date.js';

function formatNullableMetric(value) {
  return value === null || value === undefined ? 'نامشخص' : String(value);
}

export default function AgentReportsView({ initialReports = [], initialSummary = null }) {
  const [reports, setReports] = useState(initialReports);
  const [summary, setSummary] = useState(
    initialSummary || { reportCount: 0, totalCalls: 0, totalCallDurationSeconds: 0, totalPresentations: 0, totalSalesCount: 0, totalSalesAmountToman: 0 }
  );
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function loadReports(nextFrom = dateFrom, nextTo = dateTo) {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (nextFrom) params.set('dateFrom', nextFrom);
      if (nextTo) params.set('dateTo', nextTo);
      const response = await fetch(`/api/agent/reports?${params.toString()}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) return setError(data?.message || 'امکان دریافت گزارش‌ها وجود ندارد.');
      setReports(data.reports || []);
      setSummary(data.summary || summary);
    } catch {
      setError('خطا در ارتباط با سرور.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="surface-card p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">گزارش‌های روزانه تأییدشده من</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            مجموع بازه فیلترشده: {summary.reportCount} گزارش • {summary.totalSalesCount} فروش • {formatToman(summary.totalSalesAmountToman)}
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadReports(dateFrom, dateTo);
        }}
        className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
      >
        <div>
          <label htmlFor="agent-date-from" className="block text-xs text-[var(--text-muted)] mb-1">از تاریخ</label>
          <JalaliDateInput id="agent-date-from" value={dateFrom} onChange={(val) => setDateFrom(val)} />
        </div>
        <div>
          <label htmlFor="agent-date-to" className="block text-xs text-[var(--text-muted)] mb-1">تا تاریخ</label>
          <JalaliDateInput id="agent-date-to" value={dateTo} onChange={(val) => setDateTo(val)} />
        </div>
        <div className="flex items-center gap-2">
          <Button type="submit" variant="dark" loading={loading} className="flex-1">اعمال فیلتر</Button>
          <Button
            variant="secondary"
            onClick={() => {
              setDateFrom('');
              setDateTo('');
              loadReports('', '');
            }}
          >
            پاک‌کردن
          </Button>
        </div>
      </form>

      {error && <Alert tone="error">{error}</Alert>}

      {reports.length === 0 ? (
        <EmptyState
          icon={<IconReports size={20} />}
          title="گزارشی در این بازه ثبت نشده است"
          description="پس از تأیید گزارش روزانه شما توسط مدیر، جزئیات در این بخش نمایش داده می‌شود."
        />
      ) : (
        <div className="divide-y divide-[var(--border-subtle)] border-t border-[var(--border-subtle)]">
          {reports.map((report) => (
            <article key={report.id} className="py-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-[var(--text-primary)] tabular-nums">
                    {formatPersianDateOnly(report.reportDate)}
                  </span>
                  {report.isClosed && (
                    <StatusBadge tone="warn">
                      دوره بسته‌شده {report.closedPeriodNumber ? `(دوره ${report.closedPeriodNumber})` : ''} • قفل‌شده
                    </StatusBadge>
                  )}
                  {report.isClosed && report.correctionCount > 0 && (
                    <StatusBadge tone="info">
                      اصلاح‌شده توسط مدیر
                    </StatusBadge>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge tone={report.salesCount > 0 ? 'ok' : 'neutral'}>{report.salesCount} فروش</StatusBadge>
                  <span className="text-sm font-bold text-[var(--brand-hover)] tabular-nums">
                    {formatToman(report.salesAmountToman)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                <div>
                  <span className="text-[var(--text-muted)]">تماس: </span>
                  <strong className="tabular-nums text-[var(--text-primary)]">{report.totalCalls}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">مدت: </span>
                  <strong className="tabular-nums text-[var(--text-primary)]">{formatDurationSeconds(report.totalCallDurationSeconds)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">معرفی: </span>
                  <strong className="tabular-nums text-[var(--text-primary)]">{report.presentations}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">کل پیگیری: </span>
                  <strong className="tabular-nums text-[var(--text-primary)]">{formatNullableMetric(report.followUps)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">انجام‌شده: </span>
                  <strong className="tabular-nums text-[var(--text-primary)]">{formatNullableMetric(report.completedFollowUps)}</strong>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">باقی‌مانده: </span>
                  <strong className="tabular-nums text-[var(--text-primary)]">{formatNullableMetric(report.pendingFollowUps)}</strong>
                </div>
              </div>

              {Array.isArray(report.sales) && report.sales.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-[var(--text-muted)]">اقلام فروش:</span>
                  {report.sales.map((sale, idx) => (
                    <span
                      key={sale.id}
                      className="inline-flex rounded-[var(--radius-sm)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] px-2 py-0.5 text-xs text-[var(--status-success-text)] tabular-nums"
                    >
                      فروش {idx + 1}: {formatToman(sale.amountToman)}
                    </span>
                  ))}
                </div>
              )}

              {report.notes && (
                <p className="text-xs text-[var(--text-secondary)] leading-6">
                  <strong>یادداشت:</strong> {report.notes}
                </p>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
