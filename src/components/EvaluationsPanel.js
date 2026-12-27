'use client';

import { useState } from 'react';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import { Alert, EmptyState, Input, Select, Textarea } from './ui/FormControls.js';
import JalaliDateInput from './ui/JalaliDateInput.js';
import { IconAward, IconRefresh } from './ui/Icons.js';
import { formatDurationSeconds, formatPersianDateOnly, formatToman } from '@/lib/utils/date.js';

export default function EvaluationsPanel({
  initialEvaluations = [],
  agents = [],
  defaultStart = '',
  defaultEnd = '',
}) {
  const [evaluations, setEvaluations] = useState(initialEvaluations);
  const [agentId, setAgentId] = useState(agents[0]?.id || '');
  const [periodStart, setPeriodStart] = useState(defaultStart);
  const [periodEnd, setPeriodEnd] = useState(defaultEnd);
  const [snapshot, setSnapshot] = useState(null);
  const [strengthsText, setStrengthsText] = useState('');
  const [improvementsText, setImprovementsText] = useState('');
  const [privateManagerNotes, setPrivateManagerNotes] = useState('');
  const [visibleSummary, setVisibleSummary] = useState('');
  const [visibleToAgent, setVisibleToAgent] = useState(false);

  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  async function refreshList() {
    const res = await fetch('/api/evaluations', { cache: 'no-store' });
    if (res.ok) setEvaluations((await res.json()).evaluations || []);
  }

  async function loadSnapshot() {
    if (!agentId || !periodStart || !periodEnd) return;
    setLoading(true);
    setFeedback(null);
    try {
      const qs = new URLSearchParams({ previewAgentId: agentId, periodStart, periodEnd });
      const res = await fetch(`/api/evaluations?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'دریافت شاخص‌ها انجام نشد.' });
      setSnapshot(data.snapshot);
    } finally {
      setLoading(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!agentId || !periodStart || !periodEnd) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/evaluations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agentId,
          periodStart,
          periodEnd,
          strengths: strengthsText.split('\n').map((s) => s.trim()).filter(Boolean),
          improvements: improvementsText.split('\n').map((s) => s.trim()).filter(Boolean),
          privateManagerNotes,
          visibleSummary,
          visibleToAgent,
        }),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'ثبت ارزیابی انجام نشد.' });
      setStrengthsText('');
      setImprovementsText('');
      setPrivateManagerNotes('');
      setVisibleSummary('');
      setVisibleToAgent(false);
      setFeedback({ tone: 'ok', text: data.message });
      await refreshList();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="surface-card p-5 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">ارزیابی عملکرد کارشناسان</h2>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            بدون امتیاز ترکیبی غیرشفاف • یادداشت‌های خصوصی مدیر هرگز برای کارشناسان نمایش داده نمی‌شوند.
          </p>
        </div>

        {feedback && <Alert tone={feedback.tone}>{feedback.text}</Alert>}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">کارشناس</label>
            <Select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
              <option value="">انتخاب کارشناس...</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">از تاریخ</label>
            <JalaliDateInput value={periodStart} onChange={(val) => setPeriodStart(val)} />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">تا تاریخ</label>
            <JalaliDateInput value={periodEnd} onChange={(val) => setPeriodEnd(val)} />
          </div>
          <Button variant="dark" loading={loading} disabled={!agentId} onClick={loadSnapshot}>
            {!loading && <IconRefresh size={15} />}
            بارگذاری عملکرد بازه
          </Button>
        </div>

        {snapshot && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="surface-subtle p-3.5 space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">عملکرد فروش</div>
              <div>مجموع: <strong className="tabular-nums">{formatToman(snapshot.sales.totalSalesAmountToman)}</strong></div>
              <div>تعداد: <strong className="tabular-nums">{snapshot.sales.totalSalesCount}</strong></div>
              <div>میانگین روزانه: <strong className="tabular-nums">{snapshot.sales.avgDailySalesAmountToman !== null ? formatToman(snapshot.sales.avgDailySalesAmountToman) : '—'}</strong></div>
            </div>
            <div className="surface-subtle p-3.5 space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">عملکرد فعالیت</div>
              <div>تماس‌ها: <strong className="tabular-nums">{snapshot.activity.totalCalls}</strong></div>
              <div>مدت: <strong className="tabular-nums">{formatDurationSeconds(snapshot.activity.totalCallDurationSeconds)}</strong></div>
              <div>معرفی: <strong className="tabular-nums">{snapshot.activity.totalPresentations}</strong></div>
            </div>
            <div className="surface-subtle p-3.5 space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">نرخ‌های تبدیل</div>
              <div>تماس→معرفی: <strong className="tabular-nums">{snapshot.conversion.callsToPresentations ?? '—'}%</strong></div>
              <div>معرفی→فروش: <strong className="tabular-nums">{snapshot.conversion.presentationsToSales ?? '—'}%</strong></div>
              <div>تماس→فروش: <strong className="tabular-nums">{snapshot.conversion.callsToSales ?? '—'}%</strong></div>
            </div>
            <div className="surface-subtle p-3.5 space-y-1">
              <div className="font-semibold text-[var(--text-primary)]">پایداری عملکرد</div>
              <div>روزهای گزارش: <strong className="tabular-nums">{snapshot.consistency.reportingDays}</strong></div>
              <div>وضعیت: <strong>{snapshot.consistency.label}</strong></div>
            </div>
          </div>
        )}

        <form onSubmit={handleSave} className="surface-subtle p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">نقاط قوت (هر مورد در یک خط)</label>
              <Textarea rows={3} value={strengthsText} onChange={(e) => setStrengthsText(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">موارد نیازمند بهبود (هر مورد در یک خط)</label>
              <Textarea rows={3} value={improvementsText} onChange={(e) => setImprovementsText(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--status-warning-text)] mb-1">یادداشت خصوصی مدیر (مخفی از کارشناس)</label>
              <Textarea rows={3} value={privateManagerNotes} onChange={(e) => setPrivateManagerNotes(e.target.value)} />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">خلاصه قابل نمایش به کارشناس</label>
              <Textarea rows={3} value={visibleSummary} onChange={(e) => setVisibleSummary(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={visibleToAgent}
                onChange={(e) => setVisibleToAgent(e.target.checked)}
                className="h-4 w-4 accent-[var(--brand)]"
              />
              نمایش خلاصه، نقاط قوت و بهبود به خود کارشناس (یادداشت خصوصی همچنان مخفی می‌ماند)
            </label>
            <Button type="submit" loading={submitting} disabled={!agentId}>ثبت ارزیابی جدید</Button>
          </div>
        </form>
      </section>

      <section className="surface-card p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">تاریخچه ارزیابی‌ها</h3>
        {evaluations.length === 0 ? (
          <EmptyState icon={<IconAward size={18} />} title="هنوز ارزیابی ثبت نشده است" />
        ) : (
          <div className="space-y-3">
            {evaluations.map((ev) => (
              <article key={ev.id} className="rounded-[var(--radius-md)] border border-[var(--border-subtle)] p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-sm text-[var(--text-primary)]">
                    {ev.agentName} ({formatPersianDateOnly(ev.periodStart)} تا {formatPersianDateOnly(ev.periodEnd)})
                  </div>
                  <StatusBadge tone={ev.visibleToAgent ? 'ok' : 'neutral'}>
                    {ev.visibleToAgent ? 'قابل مشاهده برای کارشناس' : 'فقط مدیر'}
                  </StatusBadge>
                </div>
                <div className="text-[var(--text-secondary)]">
                  فروش ثبت‌شده: <strong className="tabular-nums">{formatToman(ev.metricsSnapshot?.sales?.totalSalesAmountToman || 0)}</strong>
                  {' • '}تماس‌ها: <strong className="tabular-nums">{ev.metricsSnapshot?.activity?.totalCalls ?? 0}</strong>
                </div>
                {ev.privateManagerNotes && (
                  <div className="rounded border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                    <strong>یادداشت خصوصی مدیر:</strong> {ev.privateManagerNotes}
                  </div>
                )}
                {ev.visibleSummary && (
                  <div className="text-[var(--text-secondary)]">
                    <strong>خلاصه:</strong> {ev.visibleSummary}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
