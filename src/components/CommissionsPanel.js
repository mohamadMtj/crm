'use client';

import { useState } from 'react';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import ConfirmDialog from './ui/ConfirmDialog.js';
import { Alert, EmptyState, Input, Select } from './ui/FormControls.js';
import JalaliDateInput from './ui/JalaliDateInput.js';
import { IconCheck, IconClose, IconCoins, IconPlus, IconRefresh } from './ui/Icons.js';
import { formatPersianDateOnly, formatToman } from '@/lib/utils/date.js';

const METHOD_OPTIONS = [
  { key: 'fixed_per_sale', label: 'مبلغ ثابت به ازای هر فروش تأییدشده' },
  { key: 'percentage', label: 'درصدی از مبلغ فروش تأییدشده' },
  { key: 'tiered', label: 'پلکانی بر اساس حجم فروش بازه' },
  { key: 'manual', label: 'ثبت دستی توسط مدیر' },
];

const STATUS_TONE = {
  pending_calculation: 'neutral',
  calculated: 'info',
  awaiting_approval: 'warn',
  approved: 'ok',
  paid: 'ok',
  cancelled: 'neutral',
};

export default function CommissionsPanel({
  initialPolicies = [],
  initialRecords = [],
  initialTotals = null,
  agents = [],
  defaultDate = '',
}) {
  const [policies, setPolicies] = useState(initialPolicies);
  const [records, setRecords] = useState(initialRecords);
  const [totals, setTotals] = useState(
    initialTotals || {
      calculatedCommissionToman: 0,
      awaitingApprovalToman: 0,
      approvedCommissionToman: 0,
      paidCommissionToman: 0,
      outstandingApprovedToman: 0,
      affectedCount: 0,
    }
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [showPolicyForm, setShowPolicyForm] = useState(false);
  const [policyForm, setPolicyForm] = useState({
    name: '',
    method: 'percentage',
    scope: 'team',
    agentId: agents[0]?.id || '',
    effectiveFrom: defaultDate,
    effectiveTo: '',
    fixedAmountToman: '',
    ratePercent: '',
    tiers: [{ minSalesToman: '0', ratePercent: '' }],
  });

  const [calcForm, setCalcForm] = useState({
    policyId: initialPolicies.find((p) => p.status === 'active')?.id || '',
    dateFrom: defaultDate,
    dateTo: defaultDate,
    agentId: 'all',
  });

  const [showManualForm, setShowManualForm] = useState(false);
  const [manualForm, setManualForm] = useState({
    agentId: agents[0]?.id || '',
    periodDate: defaultDate,
    baseSalesAmountToman: '0',
    commissionAmountToman: '',
    notes: '',
  });

  const [pendingAction, setPendingAction] = useState(null);

  const activePolicies = policies.filter((p) => p.status === 'active' && p.method !== 'manual');

  async function refreshAll() {
    setBusy(true);
    try {
      const [pRes, rRes] = await Promise.all([
        fetch('/api/commissions/policies', { cache: 'no-store' }),
        fetch('/api/commissions/records', { cache: 'no-store' }),
      ]);
      if (pRes.ok) {
        const pd = await pRes.json();
        setPolicies(pd.policies || []);
      }
      if (rRes.ok) {
        const rd = await rRes.json();
        setRecords(rd.records || []);
        setTotals(rd.totals || totals);
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleCreatePolicy(e) {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const payload = {
        name: policyForm.name,
        method: policyForm.method,
        scope: policyForm.scope,
        agentId: policyForm.scope === 'agent' ? policyForm.agentId : null,
        effectiveFrom: policyForm.effectiveFrom,
        effectiveTo: policyForm.effectiveTo || null,
        fixedAmountToman: policyForm.method === 'fixed_per_sale' ? Number(policyForm.fixedAmountToman) : null,
        ratePercent: policyForm.method === 'percentage' ? Number(policyForm.ratePercent) : null,
        tiers: policyForm.method === 'tiered' ? policyForm.tiers.map((t) => ({ minSalesToman: Number(t.minSalesToman), ratePercent: Number(t.ratePercent) })) : [],
      };
      const res = await fetch('/api/commissions/policies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'ایجاد سیاست انجام نشد.' });
      setShowPolicyForm(false);
      setPolicyForm({
        name: '',
        method: 'percentage',
        scope: 'team',
        agentId: agents[0]?.id || '',
        effectiveFrom: defaultDate,
        effectiveTo: '',
        fixedAmountToman: '',
        ratePercent: '',
        tiers: [{ minSalesToman: '0', ratePercent: '' }],
      });
      setFeedback({ tone: 'ok', text: data.message });
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePolicy(policy) {
    setBusy(true);
    setFeedback(null);
    try {
      const nextStatus = policy.status === 'active' ? 'inactive' : 'active';
      const res = await fetch(`/api/commissions/policies/${encodeURIComponent(policy.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'تغییر وضعیت انجام نشد.' });
      setFeedback({ tone: 'ok', text: data.message });
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleCalculate(e) {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch('/api/commissions/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(calcForm),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'محاسبه پورسانت انجام نشد.' });
      setFeedback({ tone: 'ok', text: data.message });
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function handleManualSubmit(e) {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const res = await fetch('/api/commissions/calculate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          manualEntry: {
            agentId: manualForm.agentId,
            periodDate: manualForm.periodDate,
            baseSalesAmountToman: Number(manualForm.baseSalesAmountToman || 0),
            commissionAmountToman: Number(manualForm.commissionAmountToman),
            notes: manualForm.notes,
          },
        }),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'ثبت دستی انجام نشد.' });
      setShowManualForm(false);
      setFeedback({ tone: 'ok', text: 'پورسانت دستی در انتظار تأیید مدیر ثبت شد.' });
      await refreshAll();
    } finally {
      setBusy(false);
    }
  }

  async function confirmRecordAction() {
    if (!pendingAction) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/commissions/records/${encodeURIComponent(pendingAction.record.id)}/action`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: pendingAction.action }),
      });
      const data = await res.json();
      if (!res.ok) return setFeedback({ tone: 'error', text: data?.message || 'به‌روزرسانی وضعیت انجام نشد.' });
      setFeedback({ tone: 'ok', text: data.message });
      await refreshAll();
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  }

  return (
    <div className="space-y-5">
      <Alert tone="info">
        <strong>یادآوری مهم مالی:</strong> هیچ درصد یا مبلغ پورسانت پیش‌فرضی در سیستم تعریف نشده است. پورسانت فقط پس از تعریف و فعال‌سازی صریح سیاست توسط مدیر محاسبه می‌شود و هرگز معادل تسویه نقدی مشتری یا پرداخت‌شده فرض نمی‌گردد.
      </Alert>

      {/* Distinct financial buckets */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--text-muted)]">محاسبه‌شده</div>
          <div className="text-sm font-bold text-[var(--text-primary)] mt-1 tabular-nums">{formatToman(totals.calculatedCommissionToman)}</div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--status-warning-text)]">در انتظار تأیید</div>
          <div className="text-sm font-bold text-amber-800 mt-1 tabular-nums">{formatToman(totals.awaitingApprovalToman)}</div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--brand-hover)]">مجموع تأییدشده</div>
          <div className="text-sm font-bold text-[var(--brand-hover)] mt-1 tabular-nums">{formatToman(totals.approvedCommissionToman)}</div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] text-[var(--status-success-text)]">پرداخت‌شده</div>
          <div className="text-sm font-bold text-emerald-700 mt-1 tabular-nums">{formatToman(totals.paidCommissionToman)}</div>
        </div>
        <div className="surface-card p-4 col-span-2 lg:col-span-1 border-r-4 border-r-[var(--brand)]">
          <div className="text-[11px] text-[var(--text-muted)]">مانده پرداخت‌نشده تأییدشده</div>
          <div className="text-sm font-bold text-[var(--text-primary)] mt-1 tabular-nums">{formatToman(totals.outstandingApprovedToman)}</div>
        </div>
      </div>

      {feedback && <Alert tone={feedback.tone}>{feedback.text}</Alert>}

      {/* Policies management */}
      <section className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">سیاست‌های پورسانت</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              سیاست جدید به‌صورت پیش‌نویس ایجاد می‌شود و تا تأیید فعال‌سازی توسط مدیر استفاده نخواهد شد.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" loading={busy} onClick={refreshAll}>
              {!busy && <IconRefresh size={15} />}
              به‌روزرسانی
            </Button>
            <Button variant="primary" onClick={() => setShowPolicyForm((p) => !p)}>
              {showPolicyForm ? <IconClose size={15} /> : <IconPlus size={15} />}
              {showPolicyForm ? 'بستن فرم' : 'تعریف سیاست'}
            </Button>
          </div>
        </div>

        {showPolicyForm && (
          <form onSubmit={handleCreatePolicy} className="surface-subtle p-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">نام سیاست</label>
                <Input required value={policyForm.name} onChange={(e) => setPolicyForm({ ...policyForm, name: e.target.value })} placeholder="مثال: سیاست پورسانت فروش ۱۴۰۵" />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">روش محاسبه</label>
                <Select value={policyForm.method} onChange={(e) => setPolicyForm({ ...policyForm, method: e.target.value })}>
                  {METHOD_OPTIONS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">محدوده</label>
                <Select value={policyForm.scope} onChange={(e) => setPolicyForm({ ...policyForm, scope: e.target.value })}>
                  <option value="team">کل تیم</option>
                  <option value="agent">کارشناس مشخص</option>
                </Select>
              </div>
              {policyForm.scope === 'agent' && (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">کارشناس</label>
                  <Select value={policyForm.agentId} onChange={(e) => setPolicyForm({ ...policyForm, agentId: e.target.value })}>
                    {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </Select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">شروع اعتبار</label>
                <JalaliDateInput required value={policyForm.effectiveFrom} onChange={(val) => setPolicyForm({ ...policyForm, effectiveFrom: val })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">پایان اعتبار (اختیاری)</label>
                <JalaliDateInput value={policyForm.effectiveTo} onChange={(val) => setPolicyForm({ ...policyForm, effectiveTo: val })} />
              </div>
              {policyForm.method === 'fixed_per_sale' && (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">مبلغ ثابت هر فروش (تومان)</label>
                  <Input type="number" min={0} step={1} dir="ltr" required value={policyForm.fixedAmountToman} onChange={(e) => setPolicyForm({ ...policyForm, fixedAmountToman: e.target.value })} />
                </div>
              )}
              {policyForm.method === 'percentage' && (
                <div>
                  <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">درصد پورسانت (۰ تا ۱۰۰)</label>
                  <Input type="number" min={0} max={100} step="0.01" dir="ltr" required value={policyForm.ratePercent} onChange={(e) => setPolicyForm({ ...policyForm, ratePercent: e.target.value })} />
                </div>
              )}
            </div>

            {policyForm.method === 'tiered' && (
              <div className="space-y-2 border-t border-[var(--border-subtle)] pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">پله‌های فروش</span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setPolicyForm({ ...policyForm, tiers: [...policyForm.tiers, { minSalesToman: '', ratePercent: '' }] })}
                  >
                    + افزودن پله
                  </Button>
                </div>
                {policyForm.tiers.map((tier, idx) => (
                  <div key={idx} className="grid grid-cols-2 gap-2.5">
                    <Input type="number" min={0} step={1} dir="ltr" required placeholder="حداقل فروش بازه (تومان)" value={tier.minSalesToman} onChange={(e) => setPolicyForm({ ...policyForm, tiers: policyForm.tiers.map((t, i) => (i === idx ? { ...t, minSalesToman: e.target.value } : t)) })} />
                    <Input type="number" min={0} max={100} step="0.01" dir="ltr" required placeholder="درصد پورسانت" value={tier.ratePercent} onChange={(e) => setPolicyForm({ ...policyForm, tiers: policyForm.tiers.map((t, i) => (i === idx ? { ...t, ratePercent: e.target.value } : t)) })} />
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2">
              <Button type="submit" loading={busy}>ثبت سیاست به‌صورت پیش‌نویس</Button>
              <Button variant="secondary" onClick={() => setShowPolicyForm(false)}>انصراف</Button>
            </div>
          </form>
        )}

        {policies.length === 0 ? (
          <EmptyState icon={<IconCoins size={20} />} title="هیچ سیاست پورسانتی تعریف نشده است" description="پیش از محاسبه خودکار پورسانت، ابتدا سیاست سازمان را تعریف و فعال کنید." />
        ) : (
          <div className="overflow-x-auto thin-scroll -mx-5 px-5">
            <table className="w-full text-xs text-right min-w-[660px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">نام سیاست</th>
                  <th className="py-2.5 px-3 font-medium">روش</th>
                  <th className="py-2.5 px-3 font-medium">محدوده</th>
                  <th className="py-2.5 px-3 font-medium">اعتبار</th>
                  <th className="py-2.5 px-3 font-medium">وضعیت</th>
                  <th className="py-2.5 px-3 font-medium text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {policies.map((p) => (
                  <tr key={p.id}>
                    <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">{p.name}</td>
                    <td className="py-2.5 px-3">{p.methodLabel}</td>
                    <td className="py-2.5 px-3">{p.agentName}</td>
                    <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                      {formatPersianDateOnly(p.effectiveFrom)} تا {p.effectiveTo ? formatPersianDateOnly(p.effectiveTo) : 'نامحدود'}
                    </td>
                    <td className="py-2.5 px-3">
                      <StatusBadge tone={p.status === 'active' ? 'ok' : p.status === 'draft' ? 'warn' : 'neutral'}>
                        {p.status === 'active' ? 'فعال' : p.status === 'draft' ? 'پیش‌نویس' : 'غیرفعال'}
                      </StatusBadge>
                    </td>
                    <td className="py-2.5 px-3 text-left">
                      <Button variant={p.status === 'active' ? 'warning' : 'success'} size="sm" disabled={busy} onClick={() => handleTogglePolicy(p)}>
                        {p.status === 'active' ? 'غیرفعال‌سازی' : 'فعال‌سازی'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Calculate / Manual entry */}
      <section className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">محاسبه و ثبت رکورد پورسانت</h3>
          <Button variant="secondary" size="sm" onClick={() => setShowManualForm((p) => !p)}>
            {showManualForm ? 'بستن ثبت دستی' : 'ثبت دستی پورسانت'}
          </Button>
        </div>

        {showManualForm && (
          <form onSubmit={handleManualSubmit} className="surface-subtle p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">کارشناس</label>
              <Select required value={manualForm.agentId} onChange={(e) => setManualForm({ ...manualForm, agentId: e.target.value })}>
                {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </Select>
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">تاریخ</label>
              <JalaliDateInput required value={manualForm.periodDate} onChange={(val) => setManualForm({ ...manualForm, periodDate: val })} />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">مبلغ فروش پایه</label>
              <Input type="number" min={0} step={1} dir="ltr" value={manualForm.baseSalesAmountToman} onChange={(e) => setManualForm({ ...manualForm, baseSalesAmountToman: e.target.value })} />
            </div>
            <div>
              <label className="block text-xs text-[var(--text-secondary)] mb-1">پورسانت (تومان)</label>
              <Input type="number" min={0} step={1} dir="ltr" required value={manualForm.commissionAmountToman} onChange={(e) => setManualForm({ ...manualForm, commissionAmountToman: e.target.value })} />
            </div>
            <Button type="submit" loading={busy}>ثبت دستی</Button>
          </form>
        )}

        <form onSubmit={handleCalculate} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">سیاست فعال</label>
            <Select required value={calcForm.policyId} onChange={(e) => setCalcForm({ ...calcForm, policyId: e.target.value })}>
              <option value="">انتخاب سیاست فعال...</option>
              {activePolicies.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">کارشناس</label>
            <Select value={calcForm.agentId} onChange={(e) => setCalcForm({ ...calcForm, agentId: e.target.value })}>
              <option value="all">همه کارشناسان مجاز</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </Select>
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">از تاریخ</label>
            <JalaliDateInput required value={calcForm.dateFrom} onChange={(val) => setCalcForm({ ...calcForm, dateFrom: val })} />
          </div>
          <div>
            <label className="block text-xs text-[var(--text-muted)] mb-1">تا تاریخ</label>
            <JalaliDateInput required value={calcForm.dateTo} onChange={(val) => setCalcForm({ ...calcForm, dateTo: val })} />
          </div>
          <Button type="submit" variant="dark" loading={busy} disabled={activePolicies.length === 0}>
            محاسبه از فروش‌های تأییدشده
          </Button>
        </form>
      </section>

      {/* Ledger */}
      <section className="surface-card p-5 space-y-3">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">دفتر پورسانت</h3>
        {totals.affectedCount > 0 && (
          <Alert tone="warn">
            {totals.affectedCount} رکورد پورسانت تحت تأثیر تغییر یا حذف فروش پایه قرار گرفته است و نیاز به بازبینی مدیر دارد.
          </Alert>
        )}

        {records.length === 0 ? (
          <EmptyState icon={<IconCoins size={18} />} title="رکورد پورسانتی ثبت نشده است" />
        ) : (
          <div className="overflow-x-auto thin-scroll -mx-5 px-5">
            <table className="w-full text-xs text-right min-w-[780px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">تاریخ</th>
                  <th className="py-2.5 px-3 font-medium">کارشناس</th>
                  <th className="py-2.5 px-3 font-medium">سیاست</th>
                  <th className="py-2.5 px-3 font-medium">فروش پایه</th>
                  <th className="py-2.5 px-3 font-medium">پورسانت</th>
                  <th className="py-2.5 px-3 font-medium">وضعیت</th>
                  <th className="py-2.5 px-3 font-medium text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {records.map((r) => (
                  <tr key={r.id} className={r.affectedBySaleChange ? 'bg-amber-50/40' : ''}>
                    <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">{formatPersianDateOnly(r.periodDate)}</td>
                    <td className="py-2.5 px-3 font-medium text-[var(--text-primary)]">{r.agentName}</td>
                    <td className="py-2.5 px-3">{r.policyName}</td>
                    <td className="py-2.5 px-3 tabular-nums whitespace-nowrap">
                      {formatToman(r.baseSalesAmountToman)}
                      {r.affectedBySaleChange && (
                        <div className="text-[10px] text-amber-800 font-medium">تغییر فروش پایه شناسایی شد</div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-bold tabular-nums whitespace-nowrap">{formatToman(r.commissionAmountToman)}</td>
                    <td className="py-2.5 px-3"><StatusBadge tone={STATUS_TONE[r.status] || 'neutral'}>{r.statusLabel}</StatusBadge></td>
                    <td className="py-2.5 px-3 text-left whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        {(r.status === 'calculated' || r.status === 'awaiting_approval') && (
                          <Button variant="primary" size="sm" disabled={busy} onClick={() => setPendingAction({ record: r, action: 'approve', title: 'تأیید پورسانت', desc: `آیا مبلغ ${formatToman(r.commissionAmountToman)} برای «${r.agentName}» تأیید شود؟` })}>
                            <IconCheck size={13} />
                            تأیید
                          </Button>
                        )}
                        {r.status === 'approved' && (
                          <Button variant="success" size="sm" disabled={busy} onClick={() => setPendingAction({ record: r, action: 'mark_paid', title: 'ثبت پرداخت پورسانت', desc: `آیا پرداخت مبلغ ${formatToman(r.commissionAmountToman)} به «${r.agentName}» ثبت شود؟` })}>
                            ثبت پرداخت
                          </Button>
                        )}
                        {r.status !== 'paid' && r.status !== 'cancelled' && (
                          <Button variant="danger" size="sm" disabled={busy} onClick={() => setPendingAction({ record: r, action: 'cancel', title: 'لغو رکورد پورسانت', desc: 'آیا این رکورد پورسانت لغو شود؟' })}>
                            لغو
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.title || 'تأیید'}
        description={pendingAction?.desc || ''}
        confirmLabel="تأیید"
        variant={pendingAction?.action === 'cancel' ? 'danger' : 'primary'}
        loading={busy}
        onConfirm={confirmRecordAction}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
}
