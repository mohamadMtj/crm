'use client';

import { useState } from 'react';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import ConfirmDialog from './ui/ConfirmDialog.js';
import { Alert, EmptyState, Input, Select } from './ui/FormControls.js';
import JalaliDateInput from './ui/JalaliDateInput.js';
import { IconClose, IconEdit, IconPlus, IconRefresh, IconTarget } from './ui/Icons.js';
import { formatPersianDateOnly, formatToman } from '@/lib/utils/date.js';

const METRIC_OPTIONS = [
  { key: 'salesAmountToman', label: 'مبلغ فروش (تومان)' },
  { key: 'salesCount', label: 'تعداد فروش' },
  { key: 'totalCalls', label: 'تعداد تماس' },
  { key: 'presentations', label: 'تعداد معرفی / پرزنت' },
  { key: 'followUps', label: 'کل پیگیری‌ها' },
  { key: 'completedFollowUps', label: 'پیگیری‌های انجام‌شده' },
];

const PERIOD_OPTIONS = [
  { key: 'daily', label: 'روزانه' },
  { key: 'weekly', label: 'هفتگی' },
  { key: 'monthly', label: 'ماهانه' },
  { key: 'custom', label: 'بازه دلخواه' },
];

const PROGRESS_META = {
  achieved: { label: 'محقق‌شده', tone: 'ok', bar: 'bg-emerald-600' },
  in_progress: { label: 'در حال اجرا', tone: 'info', bar: 'bg-[var(--brand)]' },
  behind_target: { label: 'عقب‌تر از برنامه', tone: 'warn', bar: 'bg-amber-500' },
  not_started: { label: 'شروع‌نشده', tone: 'neutral', bar: 'bg-slate-400' },
  completed_period: { label: 'پایان بازه (تحقق‌نیافته)', tone: 'error', bar: 'bg-red-500' },
};

function fmtVal(value, metric) {
  if (value === null || value === undefined) return 'نامشخص';
  if (metric === 'salesAmountToman') return formatToman(value);
  return new Intl.NumberFormat('fa-IR').format(value);
}

export default function TargetsPanel({
  initialTargets = [],
  initialSummary = null,
  agents = [],
  defaultDate = '',
}) {
  const [targets, setTargets] = useState(initialTargets);
  const [summary, setSummary] = useState(initialSummary || { totalCount: 0, activeCount: 0, achievedCount: 0, behindCount: 0 });
  const [filterAgent, setFilterAgent] = useState('all');
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [showForm, setShowForm] = useState(false);
  const [editingTarget, setEditingTarget] = useState(null);
  const [pendingToggle, setPendingToggle] = useState(null);

  const [form, setForm] = useState({
    scope: 'agent',
    agentId: agents[0]?.id || '',
    name: '',
    periodType: 'monthly',
    metric: 'salesAmountToman',
    targetValue: '',
    startDate: defaultDate,
    endDate: defaultDate,
  });

  async function refresh(agentFilter = filterAgent) {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (agentFilter && agentFilter !== 'all') qs.set('agentId', agentFilter);
      const res = await fetch(`/api/targets?${qs.toString()}`, { cache: 'no-store' });
      const data = await res.json();
      if (res.ok) {
        setTargets(data.targets || []);
        setSummary(data.summary || summary);
      }
    } finally {
      setLoading(false);
    }
  }

  function openCreate() {
    setEditingTarget(null);
    setFeedback(null);
    setForm({
      scope: 'agent',
      agentId: agents[0]?.id || '',
      name: '',
      periodType: 'monthly',
      metric: 'salesAmountToman',
      targetValue: '',
      startDate: defaultDate,
      endDate: defaultDate,
    });
    setShowForm(true);
  }

  function openEdit(target) {
    setEditingTarget(target);
    setFeedback(null);
    setForm({
      scope: target.scope,
      agentId: target.agentId || '',
      name: target.name,
      periodType: target.periodType,
      metric: target.metric,
      targetValue: String(target.targetValue),
      startDate: target.startDate,
      endDate: target.endDate,
    });
    setShowForm(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const payload = editingTarget
        ? {
            name: form.name,
            targetValue: Number(String(form.targetValue).replace(/,/g, '')),
            startDate: form.startDate,
            endDate: form.endDate,
          }
        : {
            scope: form.scope,
            agentId: form.scope === 'team' ? null : form.agentId,
            name: form.name,
            periodType: form.periodType,
            metric: form.metric,
            targetValue: Number(String(form.targetValue).replace(/,/g, '')),
            startDate: form.startDate,
            endDate: form.endDate,
          };

      const res = await fetch(
        editingTarget ? `/api/targets/${encodeURIComponent(editingTarget.id)}` : '/api/targets',
        {
          method: editingTarget ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'ذخیره هدف انجام نشد.' });

      setShowForm(false);
      setEditingTarget(null);
      setFeedback({ tone: 'ok', text: data.message });
      await refresh(filterAgent);
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function confirmToggleStatus() {
    if (!pendingToggle) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const nextStatus = pendingToggle.status === 'active' ? 'inactive' : 'active';
      const res = await fetch(`/api/targets/${encodeURIComponent(pendingToggle.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'تغییر وضعیت انجام نشد.' });
      setFeedback({ tone: 'ok', text: nextStatus === 'inactive' ? 'هدف غیرفعال شد (تاریخچه حفظ شده است).' : 'هدف مجدداً فعال شد.' });
      await refresh(filterAgent);
    } finally {
      setSubmitting(false);
      setPendingToggle(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">اهداف فعال</div>
          <div className="text-2xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">{summary.activeCount}</div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--status-success-text)]">محقق‌شده</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{summary.achievedCount}</div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--status-warning-text)]">عقب‌تر / پایان بازه</div>
          <div className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">{summary.behindCount}</div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">کل اهداف ثبت‌شده</div>
          <div className="text-2xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">{summary.totalCount}</div>
        </div>
      </div>

      <section className="surface-card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">مدیریت اهداف فروش</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              محاسبه تحقق صرفاً از گزارش‌های رسمی تأییدشده • نسخه‌های قبلی هدف پس از ویرایش حفظ می‌شوند
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" loading={loading} onClick={() => refresh(filterAgent)}>
              {!loading && <IconRefresh size={15} />}
              به‌روزرسانی
            </Button>
            <Button variant="primary" onClick={() => (showForm && !editingTarget ? setShowForm(false) : openCreate())}>
              {showForm && !editingTarget ? <IconClose size={15} /> : <IconPlus size={15} />}
              {showForm && !editingTarget ? 'بستن فرم' : 'تعریف هدف جدید'}
            </Button>
          </div>
        </div>

        {feedback && <Alert tone={feedback.tone}>{feedback.text}</Alert>}

        {showForm && (
          <form onSubmit={handleSubmit} className="surface-subtle p-4 sm:p-5 space-y-4">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              {editingTarget ? `ویرایش هدف: ${editingTarget.name} (نسخه جدید ثبت می‌شود)` : 'تعریف هدف جدید'}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">عنوان هدف</label>
                <Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="مثال: هدف فروش دی‌ماه" />
              </div>

              {!editingTarget && (
                <>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">محدوده هدف</label>
                    <Select value={form.scope} onChange={(e) => setForm({ ...form, scope: e.target.value })}>
                      <option value="agent">کارشناس مشخص</option>
                      <option value="team">کل تیم</option>
                    </Select>
                  </div>
                  {form.scope === 'agent' && (
                    <div>
                      <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">کارشناس</label>
                      <Select required value={form.agentId} onChange={(e) => setForm({ ...form, agentId: e.target.value })}>
                        <option value="">انتخاب کارشناس...</option>
                        {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </Select>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">نوع بازه</label>
                    <Select value={form.periodType} onChange={(e) => setForm({ ...form, periodType: e.target.value })}>
                      {PERIOD_OPTIONS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">شاخص اندازه‌گیری</label>
                    <Select value={form.metric} onChange={(e) => setForm({ ...form, metric: e.target.value })}>
                      {METRIC_OPTIONS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                    </Select>
                  </div>
                </>
              )}

              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">مقدار هدف (عدد صحیح مثبت)</label>
                <Input type="number" min={1} step={1} dir="ltr" required value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })} placeholder="مثلاً 100000000" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">تاریخ شروع</label>
                <JalaliDateInput required value={form.startDate} onChange={(val) => setForm({ ...form, startDate: val })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">تاریخ پایان</label>
                <JalaliDateInput required value={form.endDate} onChange={(val) => setForm({ ...form, endDate: val })} />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" loading={submitting}>{editingTarget ? 'ذخیره نسخه جدید' : 'ثبت هدف'}</Button>
              <Button variant="secondary" disabled={submitting} onClick={() => { setShowForm(false); setEditingTarget(null); }}>انصراف</Button>
            </div>
          </form>
        )}

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-full sm:w-56">
            <Select
              value={filterAgent}
              onChange={(e) => {
                setFilterAgent(e.target.value);
                refresh(e.target.value);
              }}
            >
              <option value="all">همه (تیم + کارشناسان)</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </div>
        </div>

        {targets.length === 0 ? (
          <EmptyState
            icon={<IconTarget size={20} />}
            title="هنوز هدفی تعریف نشده است"
            description="برای پیگیری عملکرد تیم یا کارشناسان، نخستین هدف فروش را ثبت کنید."
          />
        ) : (
          <div className="space-y-3">
            {targets.map((t) => {
              const p = t.progress;
              const pm = PROGRESS_META[p.progressStatus] || PROGRESS_META.in_progress;
              const pctClamped = p.achievementPercent === null ? 0 : Math.min(100, Math.max(0, p.achievementPercent));

              return (
                <article
                  key={t.id}
                  className={`rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-white p-4 space-y-3 ${
                    t.status === 'inactive' ? 'opacity-65 bg-[var(--bg-surface-subtle)]' : ''
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{t.name}</h3>
                        <StatusBadge tone={pm.tone}>{pm.label}</StatusBadge>
                        {t.status === 'inactive' && <StatusBadge tone="neutral">غیرفعال</StatusBadge>}
                        <span className="text-[11px] text-[var(--text-muted)]">نسخه {t.version || 1}</span>
                      </div>
                      <p className="text-xs text-[var(--text-muted)] mt-1 tabular-nums">
                        {t.agentName} • {t.metricLabel} • {t.periodLabel} ({formatPersianDateOnly(t.startDate)} تا {formatPersianDateOnly(t.endDate)})
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <Button variant="secondary" size="sm" onClick={() => openEdit(t)}>
                        <IconEdit size={13} />
                        ویرایش
                      </Button>
                      <Button
                        variant={t.status === 'active' ? 'warning' : 'success'}
                        size="sm"
                        onClick={() => setPendingToggle(t)}
                      >
                        {t.status === 'active' ? 'غیرفعال‌سازی' : 'فعال‌سازی'}
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-secondary)] tabular-nums">
                        محقق‌شده: <strong>{fmtVal(p.actual, t.metric)}</strong> از <strong>{fmtVal(t.targetValue, t.metric)}</strong>
                      </span>
                      <span className="font-bold tabular-nums text-[var(--text-primary)]">
                        {p.achievementPercent !== null ? `${p.achievementPercent}%` : 'بدون داده'}
                      </span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-[var(--bg-surface-muted)] overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${pm.bar}`} style={{ width: `${pctClamped}%` }} />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
                    <span>باقیمانده: <strong>{fmtVal(p.remaining, t.metric)}</strong></span>
                    <span>روزهای باقیمانده: <strong>{p.daysRemaining}</strong></span>
                    <span>
                      نیاز روزانه:{' '}
                      <strong>{p.requiredDailyAverage !== null ? fmtVal(p.requiredDailyAverage, t.metric) : '—'}</strong>
                    </span>
                    {Array.isArray(t.history) && t.history.length > 0 && (
                      <span className="text-[var(--text-muted)]">({t.history.length} تغییر قبلی ثبت‌شده)</span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingToggle)}
        title={pendingToggle?.status === 'active' ? 'غیرفعال‌سازی هدف' : 'فعال‌سازی مجدد هدف'}
        description={
          pendingToggle
            ? `آیا از تغییر وضعیت هدف «${pendingToggle.name}» مطمئن هستید؟ تاریخچه و گزارش‌های عملکرد حفظ می‌شوند.`
            : ''
        }
        confirmLabel="تأیید"
        variant={pendingToggle?.status === 'active' ? 'danger' : 'primary'}
        loading={submitting}
        onConfirm={confirmToggleStatus}
        onCancel={() => setPendingToggle(null)}
      />
    </div>
  );
}
