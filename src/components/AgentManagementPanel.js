'use client';

import { useMemo, useState } from 'react';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import ConfirmDialog from './ui/ConfirmDialog.js';
import { Alert, EmptyState, Input } from './ui/FormControls.js';
import { IconClose, IconEdit, IconKey, IconPlus, IconRefresh, IconSearch, IconUsers } from './ui/Icons.js';
import { formatPersianDateTime } from '@/lib/utils/date.js';

function formatPersianDate(iso) {
  return formatPersianDateTime(iso);
}

export default function AgentManagementPanel({ initialAgents = [] }) {
  const [agents, setAgents] = useState(initialAgents);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [loadingList, setLoadingList] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [createForm, setCreateForm] = useState({ name: '', username: '', password: '', confirmPassword: '' });

  const [editingAgent, setEditingAgent] = useState(null);
  const [editForm, setEditForm] = useState({ name: '', username: '' });

  const [resettingAgent, setResettingAgent] = useState(null);
  const [resetForm, setResetForm] = useState({ password: '', confirmPassword: '' });

  const [pendingSuspend, setPendingSuspend] = useState(null);

  const counts = useMemo(
    () => ({
      all: agents.length,
      active: agents.filter((a) => a.status === 'active').length,
      suspended: agents.filter((a) => a.status === 'suspended').length,
    }),
    [agents]
  );

  const filteredAgents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agents.filter((agent) => {
      if ((statusFilter === 'active' || statusFilter === 'suspended') && agent.status !== statusFilter) {
        return false;
      }
      if (q) {
        return agent.name.toLowerCase().includes(q) || agent.username.toLowerCase().includes(q);
      }
      return true;
    });
  }, [agents, search, statusFilter]);

  async function refreshAgents() {
    setLoadingList(true);
    try {
      const response = await fetch('/api/agents', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'به‌روزرسانی فهرست کارشناسان انجام نشد.' });
        return;
      }
      setAgents(data.agents || []);
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setLoadingList(false);
    }
  }

  async function handleCreateSubmit(event) {
    event.preventDefault();
    setFeedback(null);
    const name = createForm.name.trim();
    const username = createForm.username.trim();
    if (name.length < 2) return setFeedback({ tone: 'error', text: 'نام کامل کارشناس باید حداقل ۲ کاراکتر باشد.' });
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
      return setFeedback({ tone: 'error', text: 'نام کاربری باید بین ۳ تا ۴۰ کاراکتر انگلیسی، عدد، نقطه، خط تیره یا زیرخط باشد.' });
    }
    if (createForm.password.length < 8) return setFeedback({ tone: 'error', text: 'رمز عبور باید حداقل ۸ کاراکتر باشد.' });
    if (createForm.password !== createForm.confirmPassword) {
      return setFeedback({ tone: 'error', text: 'رمز عبور و تکرار آن یکسان نیستند.' });
    }

    setSubmitting(true);
    try {
      const response = await fetch('/api/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, username, password: createForm.password, confirmPassword: createForm.confirmPassword }),
      });
      const data = await response.json();
      if (!response.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'ایجاد حساب کارشناس انجام نشد.' });
        return;
      }
      setCreateForm({ name: '', username: '', password: '', confirmPassword: '' });
      setShowCreateForm(false);
      setFeedback({ tone: 'ok', text: data?.message || 'حساب کارشناس با موفقیت ایجاد شد.' });
      await refreshAgents();
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEditSubmit(event) {
    event.preventDefault();
    if (!editingAgent) return;
    setFeedback(null);
    const name = editForm.name.trim();
    const username = editForm.username.trim();
    if (name.length < 2) return setFeedback({ tone: 'error', text: 'نام کامل کارشناس باید حداقل ۲ کاراکتر باشد.' });
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username)) {
      return setFeedback({ tone: 'error', text: 'فرمت نام کاربری نامعتبر است.' });
    }

    setSubmitting(true);
    try {
      const response = await fetch(`/api/agents/${encodeURIComponent(editingAgent.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, username }),
      });
      const data = await response.json();
      if (!response.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'ویرایش اطلاعات انجام نشد.' });
        return;
      }
      setEditingAgent(null);
      setFeedback({ tone: 'ok', text: data?.message || 'اطلاعات کارشناس با موفقیت ذخیره شد.' });
      await refreshAgents();
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResetPasswordSubmit(event) {
    event.preventDefault();
    if (!resettingAgent) return;
    setFeedback(null);
    if (resetForm.password.length < 8) return setFeedback({ tone: 'error', text: 'رمز عبور جدید باید حداقل ۸ کاراکتر باشد.' });
    if (resetForm.password !== resetForm.confirmPassword) {
      return setFeedback({ tone: 'error', text: 'رمز عبور جدید و تکرار آن یکسان نیستند.' });
    }

    setSubmitting(true);
    try {
      const response = await fetch(`/api/agents/${encodeURIComponent(resettingAgent.id)}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: resetForm.password, confirmPassword: resetForm.confirmPassword }),
      });
      const data = await response.json();
      if (!response.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'بازنشانی رمز عبور انجام نشد.' });
        return;
      }
      setResettingAgent(null);
      setResetForm({ password: '', confirmPassword: '' });
      setFeedback({ tone: 'ok', text: data?.message || 'رمز عبور کارشناس با موفقیت بازنشانی شد.' });
      await refreshAgents();
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setSubmitting(false);
    }
  }

  async function applyStatusChange(agent, nextStatus) {
    setSubmitting(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/agents/${encodeURIComponent(agent.id)}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await response.json();
      if (!response.ok) {
        setFeedback({ tone: 'error', text: data?.message || 'تغییر وضعیت انجام نشد.' });
        return;
      }
      setFeedback({ tone: 'ok', text: data?.message || 'وضعیت حساب به‌روزرسانی شد.' });
      await refreshAgents();
    } catch {
      setFeedback({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setSubmitting(false);
      setPendingSuspend(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Compact metrics row */}
      <div className="grid grid-cols-3 gap-3">
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">کل کارشناسان</div>
          <div className="text-2xl font-bold text-[var(--text-primary)] mt-1 tabular-nums">{counts.all}</div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--status-success-text)]">کارشناسان فعال</div>
          <div className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">{counts.active}</div>
        </div>
        <div className="surface-card p-4">
          <div className="text-xs text-[var(--status-warning-text)]">تعلیق‌شده</div>
          <div className="text-2xl font-bold text-amber-700 mt-1 tabular-nums">{counts.suspended}</div>
        </div>
      </div>

      <section className="surface-card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">فهرست و مدیریت کارشناسان</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              ایجاد حساب، ویرایش مشخصات، تعلیق یا بازنشانی رمز عبور با ابطال نشست‌های فعال
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" loading={loadingList} disabled={submitting} onClick={refreshAgents}>
              {!loadingList && <IconRefresh size={15} />}
              به‌روزرسانی
            </Button>
            <Button
              variant="primary"
              disabled={submitting}
              onClick={() => {
                setEditingAgent(null);
                setResettingAgent(null);
                setFeedback(null);
                setShowCreateForm((prev) => !prev);
              }}
            >
              {showCreateForm ? <IconClose size={15} /> : <IconPlus size={15} />}
              {showCreateForm ? 'بستن فرم' : 'افزودن کارشناس'}
            </Button>
          </div>
        </div>

        {feedback && <Alert tone={feedback.tone}>{feedback.text}</Alert>}

        {showCreateForm && (
          <form onSubmit={handleCreateSubmit} className="surface-subtle p-4 space-y-4">
            <div className="text-sm font-semibold text-[var(--text-primary)]">ثبت کارشناس جدید</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="agent-create-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  نام و نام خانوادگی
                </label>
                <Input
                  id="agent-create-name"
                  required
                  minLength={2}
                  maxLength={80}
                  value={createForm.name}
                  onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                  placeholder="مثال: سارا احمدی"
                />
              </div>
              <div>
                <label htmlFor="agent-create-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  نام کاربری (انگلیسی)
                </label>
                <Input
                  id="agent-create-username"
                  dir="ltr"
                  required
                  minLength={3}
                  maxLength={40}
                  value={createForm.username}
                  onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
                  placeholder="sara.ahmadi"
                />
              </div>
              <div>
                <label htmlFor="agent-create-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  رمز عبور اولیه (حداقل ۸ کاراکتر)
                </label>
                <Input
                  id="agent-create-password"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="agent-create-confirm" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  تکرار رمز عبور
                </label>
                <Input
                  id="agent-create-confirm"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={createForm.confirmPassword}
                  onChange={(e) => setCreateForm({ ...createForm, confirmPassword: e.target.value })}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" loading={submitting}>ایجاد حساب کارشناس</Button>
              <Button variant="secondary" disabled={submitting} onClick={() => setShowCreateForm(false)}>انصراف</Button>
            </div>
          </form>
        )}

        {editingAgent && (
          <form onSubmit={handleEditSubmit} className="surface-subtle p-4 space-y-4 border-teal-200 bg-teal-50/30">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              ویرایش اطلاعات: {editingAgent.name}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="agent-edit-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  نام و نام خانوادگی
                </label>
                <Input
                  id="agent-edit-name"
                  required
                  minLength={2}
                  maxLength={80}
                  value={editForm.name}
                  onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="agent-edit-username" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  نام کاربری (انگلیسی)
                </label>
                <Input
                  id="agent-edit-username"
                  dir="ltr"
                  required
                  minLength={3}
                  maxLength={40}
                  value={editForm.username}
                  onChange={(e) => setEditForm({ ...editForm, username: e.target.value })}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" loading={submitting}>ذخیره تغییرات</Button>
              <Button variant="secondary" disabled={submitting} onClick={() => setEditingAgent(null)}>انصراف</Button>
            </div>
          </form>
        )}

        {resettingAgent && (
          <form
            onSubmit={handleResetPasswordSubmit}
            className="rounded-[var(--radius-md)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-4 space-y-4"
          >
            <div>
              <div className="text-sm font-semibold text-[var(--text-primary)]">
                بازنشانی رمز عبور: {resettingAgent.name} ({resettingAgent.username})
              </div>
              <p className="text-xs text-[var(--status-warning-text)] mt-0.5">
                پس از ثبت رمز جدید، تمامی نشست‌های فعال قبلی این کارشناس باطل خواهند شد.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="agent-reset-password" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  رمز عبور جدید (حداقل ۸ کاراکتر)
                </label>
                <Input
                  id="agent-reset-password"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={resetForm.password}
                  onChange={(e) => setResetForm({ ...resetForm, password: e.target.value })}
                />
              </div>
              <div>
                <label htmlFor="agent-reset-confirm" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  تکرار رمز عبور جدید
                </label>
                <Input
                  id="agent-reset-confirm"
                  type="password"
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={resetForm.confirmPassword}
                  onChange={(e) => setResetForm({ ...resetForm, confirmPassword: e.target.value })}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant="dark" loading={submitting}>ثبت رمز عبور جدید</Button>
              <Button variant="secondary" disabled={submitting} onClick={() => setResettingAgent(null)}>انصراف</Button>
            </div>
          </form>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="فیلتر وضعیت">
            {[
              { key: 'all', label: `همه (${counts.all})` },
              { key: 'active', label: `فعال (${counts.active})` },
              { key: 'suspended', label: `تعلیق‌شده (${counts.suspended})` },
            ].map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`min-h-[34px] rounded-full border px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                  statusFilter === tab.key
                    ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-hover)]'
                    : 'border-[var(--border-subtle)] bg-white text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <IconSearch size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] pointer-events-none" />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جست‌وجوی نام یا نام کاربری..."
              aria-label="جست‌وجوی کارشناسان"
              className="pr-9"
            />
          </div>
        </div>

        {filteredAgents.length === 0 ? (
          <EmptyState
            icon={<IconUsers size={20} />}
            title={agents.length === 0 ? 'هنوز کارشناسی ثبت نشده است' : 'کارشناسی مطابق جست‌وجو یافت نشد'}
            description={
              agents.length === 0
                ? 'با دکمه «افزودن کارشناس» نخستین حساب کارشناس فروش را بسازید.'
                : 'عبارت جست‌وجو یا فیلتر وضعیت را تغییر دهید.'
            }
          />
        ) : (
          <div className="overflow-x-auto thin-scroll -mx-5 px-5">
            <table className="w-full text-sm text-right min-w-[700px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">نام و نام خانوادگی</th>
                  <th className="py-2.5 px-3 font-medium">نام کاربری</th>
                  <th className="py-2.5 px-3 font-medium">وضعیت</th>
                  <th className="py-2.5 px-3 font-medium">تاریخ ثبت</th>
                  <th className="py-2.5 px-3 font-medium">آخرین تغییر</th>
                  <th className="py-2.5 px-3 font-medium text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredAgents.map((agent) => (
                  <tr key={agent.id} className="hover:bg-[var(--bg-surface-subtle)] transition-colors">
                    <td className="py-3 px-3 font-medium text-[var(--text-primary)] whitespace-nowrap">
                      {agent.name}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap" dir="ltr">
                      {agent.username}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <StatusBadge tone={agent.status === 'active' ? 'ok' : 'warn'}>
                        {agent.status === 'active' ? 'فعال' : 'تعلیق‌شده'}
                      </StatusBadge>
                    </td>
                    <td className="py-3 px-3 text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                      {formatPersianDate(agent.createdAt)}
                    </td>
                    <td className="py-3 px-3 text-xs text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                      {formatPersianDate(agent.updatedAt)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={submitting}
                          onClick={() => {
                            setShowCreateForm(false);
                            setResettingAgent(null);
                            setFeedback(null);
                            setEditingAgent(agent);
                            setEditForm({ name: agent.name, username: agent.username });
                          }}
                        >
                          <IconEdit size={13} />
                          ویرایش
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={submitting}
                          onClick={() => {
                            setShowCreateForm(false);
                            setEditingAgent(null);
                            setFeedback(null);
                            setResettingAgent(agent);
                            setResetForm({ password: '', confirmPassword: '' });
                          }}
                        >
                          <IconKey size={13} />
                          رمز
                        </Button>
                        {agent.status === 'active' ? (
                          <Button
                            variant="warning"
                            size="sm"
                            disabled={submitting}
                            onClick={() => setPendingSuspend(agent)}
                          >
                            تعلیق
                          </Button>
                        ) : (
                          <Button
                            variant="success"
                            size="sm"
                            disabled={submitting}
                            onClick={() => applyStatusChange(agent, 'active')}
                          >
                            فعال‌سازی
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
        open={Boolean(pendingSuspend)}
        title="تأیید تعلیق حساب کارشناس"
        description={
          pendingSuspend
            ? `آیا از تعلیق حساب «${pendingSuspend.name}» (${pendingSuspend.username}) مطمئن هستید؟ تمامی نشست‌های فعال این کاربر بلافاصله باطل می‌شوند و امکان ورود جدید نخواهد داشت.`
            : ''
        }
        confirmLabel="تعلیق حساب"
        variant="danger"
        loading={submitting}
        onConfirm={() => pendingSuspend && applyStatusChange(pendingSuspend, 'suspended')}
        onCancel={() => setPendingSuspend(null)}
      />
    </div>
  );
}
