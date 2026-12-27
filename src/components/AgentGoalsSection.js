'use client';

import StatusBadge from './StatusBadge.js';
import { formatPersianDateOnly, formatToman } from '@/lib/utils/date.js';

const PROGRESS_META = {
  achieved: { label: 'محقق‌شده', tone: 'ok', bar: 'bg-emerald-600' },
  in_progress: { label: 'در حال اجرا', tone: 'info', bar: 'bg-[var(--brand)]' },
  behind_target: { label: 'نیاز به تلاش بیشتر', tone: 'warn', bar: 'bg-amber-500' },
  not_started: { label: 'شروع‌نشده', tone: 'neutral', bar: 'bg-slate-400' },
  completed_period: { label: 'پایان بازه', tone: 'neutral', bar: 'bg-slate-400' },
};

function fmtVal(value, metric) {
  if (value === null || value === undefined) return 'نامشخص';
  if (metric === 'salesAmountToman') return formatToman(value);
  return new Intl.NumberFormat('fa-IR').format(value);
}

export default function AgentGoalsSection({
  targets = [],
  commissions = { records: [], totals: null },
  evaluations = [],
}) {
  const hasAnyContent =
    targets.length > 0 || (commissions?.records || []).length > 0 || evaluations.length > 0;

  if (!hasAnyContent) return null;

  return (
    <div className="space-y-5">
      {targets.length > 0 && (
        <section className="surface-card p-5 space-y-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">اهداف فعال من</h2>
          <div className="space-y-3">
            {targets.map((t) => {
              const p = t.progress;
              const pm = PROGRESS_META[p.progressStatus] || PROGRESS_META.in_progress;
              const pct = p.achievementPercent === null ? 0 : Math.min(100, Math.max(0, p.achievementPercent));
              return (
                <div key={t.id} className="surface-subtle p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[var(--text-primary)]">{t.name}</span>
                    <StatusBadge tone={pm.tone}>{pm.label}</StatusBadge>
                  </div>
                  <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] tabular-nums">
                    <span>{fmtVal(p.actual, t.metric)} از {fmtVal(t.targetValue, t.metric)}</span>
                    <strong>{p.achievementPercent !== null ? `${p.achievementPercent}%` : '—'}</strong>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                    <div className={`h-full rounded-full ${pm.bar}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {(commissions?.records || []).length > 0 && (
        <section className="surface-card p-5 space-y-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">وضعیت پورسانت‌های من</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div className="surface-subtle p-3">
              <div className="text-[var(--text-muted)]">تأییدشده</div>
              <div className="font-bold text-[var(--brand-hover)] mt-0.5 tabular-nums">
                {formatToman(commissions.totals?.approvedCommissionToman || 0)}
              </div>
            </div>
            <div className="surface-subtle p-3">
              <div className="text-[var(--text-muted)]">پرداخت‌شده</div>
              <div className="font-bold text-emerald-700 mt-0.5 tabular-nums">
                {formatToman(commissions.totals?.paidCommissionToman || 0)}
              </div>
            </div>
            <div className="surface-subtle p-3 col-span-2 sm:col-span-1">
              <div className="text-[var(--text-muted)]">مانده پرداخت‌نشده</div>
              <div className="font-bold text-[var(--text-primary)] mt-0.5 tabular-nums">
                {formatToman(commissions.totals?.outstandingApprovedToman || 0)}
              </div>
            </div>
          </div>
        </section>
      )}

      {evaluations.length > 0 && (
        <section className="surface-card p-5 space-y-3">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">بازخوردها و ارزیابی‌های اشتراک‌گذاری‌شده</h2>
          <div className="space-y-3">
            {evaluations.map((ev) => (
              <div key={ev.id} className="surface-subtle p-4 space-y-2 text-xs">
                <div className="font-semibold text-[var(--text-primary)]">
                  بازه {formatPersianDateOnly(ev.periodStart)} تا {formatPersianDateOnly(ev.periodEnd)}
                </div>
                {ev.visibleSummary && <p className="text-[var(--text-secondary)] leading-6">{ev.visibleSummary}</p>}
                {ev.strengths?.length > 0 && (
                  <div className="text-emerald-800">
                    <strong>نقاط قوت:</strong> {ev.strengths.join(' • ')}
                  </div>
                )}
                {ev.improvements?.length > 0 && (
                  <div className="text-amber-800">
                    <strong>فرصت‌های بهبود:</strong> {ev.improvements.join(' • ')}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
