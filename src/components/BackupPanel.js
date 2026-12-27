'use client';

import { useState } from 'react';
import StatusBadge from './StatusBadge.js';
import Button from './ui/Button.js';
import ConfirmDialog from './ui/ConfirmDialog.js';
import { Alert, EmptyState } from './ui/FormControls.js';
import { IconDatabase, IconPlus, IconRefresh } from './ui/Icons.js';
import { formatPersianDateTime } from '@/lib/utils/date.js';

function formatBytes(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} بایت`;
  return `${(bytes / 1024).toFixed(1)} کیلوبایت`;
}

function formatDate(iso) {
  return formatPersianDateTime(iso);
}

const STORE_LABELS = {
  users: 'کاربران',
  sessions: 'نشست‌ها',
  dailyReports: 'گزارش‌های روزانه',
  reportImports: 'ورودی‌های گزارش',
  reportDrafts: 'پیش‌نویس‌ها',
  settings: 'تنظیمات',
  auditLogs: 'رویدادها',
};

export default function BackupPanel({ initialBackups = [], storageHealth = null }) {
  const [backups, setBackups] = useState(initialBackups);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [pendingRestore, setPendingRestore] = useState(null);

  async function refreshBackups() {
    const response = await fetch('/api/backups', { cache: 'no-store' });
    if (response.ok) {
      const data = await response.json();
      setBackups(data.backups || []);
    }
  }

  async function handleCreate(mode) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch('/api/backups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode }),
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage({ tone: 'error', text: data?.message || 'ایجاد پشتیبان انجام نشد.' });
        return;
      }

      if (mode === 'daily-check') {
        setMessage({
          tone: 'ok',
          text: data.created
            ? 'پشتیبان روزانه امروز با موفقیت ایجاد شد.'
            : 'پشتیبان روزانه امروز از قبل موجود است.',
        });
      } else {
        setMessage({ tone: 'ok', text: data.message || 'نسخه پشتیبان دستی ایجاد شد.' });
      }
      await refreshBackups();
    } catch {
      setMessage({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setBusy(false);
    }
  }

  async function confirmRestore() {
    if (!pendingRestore) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch('/api/backups/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: pendingRestore.type,
          backupId: pendingRestore.backupId,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setMessage({ tone: 'error', text: data?.message || 'بازیابی انجام نشد.' });
        return;
      }
      setMessage({ tone: 'ok', text: data.message || 'بازیابی با موفقیت انجام شد.' });
      await refreshBackups();
    } catch {
      setMessage({ tone: 'error', text: 'خطا در ارتباط با سرور.' });
    } finally {
      setBusy(false);
      setPendingRestore(null);
    }
  }

  return (
    <div className="space-y-5">
      {storageHealth && (
        <section className="surface-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-primary)]">سلامت مخازن داده محلی</h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                بررسی ساختار و اعتبار تمام فایل‌های JSON سامانه
              </p>
            </div>
            <StatusBadge tone={storageHealth.healthy ? 'ok' : 'error'}>
              {storageHealth.healthy ? 'همه فایل‌ها سالم' : 'نیاز به بررسی'}
            </StatusBadge>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {Object.entries(STORE_LABELS).map(([key, label]) => {
              const ok = Boolean(storageHealth.stores?.[key]?.ok);
              return (
                <div
                  key={key}
                  className="rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2 flex flex-col gap-1.5"
                >
                  <span className="text-xs text-[var(--text-secondary)] font-medium">{label}</span>
                  <StatusBadge tone={ok ? 'ok' : 'error'}>{ok ? 'سالم' : 'خطا'}</StatusBadge>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <section className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[var(--text-primary)]">پشتیبان‌گیری و بازیابی</h2>
            <p className="text-xs text-[var(--text-muted)] mt-0.5">
              نگهداری خودکار حداکثر ۳۰ نسخه روزانه • اعتبارسنجی SHA-256 پیش از بازیابی
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" loading={busy} onClick={() => handleCreate('daily-check')}>
              {!busy && <IconRefresh size={15} />}
              بررسی پشتیبان روزانه
            </Button>
            <Button variant="primary" loading={busy} onClick={() => handleCreate('manual')}>
              {!busy && <IconPlus size={15} />}
              ایجاد پشتیبان دستی
            </Button>
          </div>
        </div>

        {message && <Alert tone={message.tone}>{message.text}</Alert>}

        {backups.length === 0 ? (
          <EmptyState
            icon={<IconDatabase size={20} />}
            title="هنوز نسخه پشتیبانی ثبت نشده است"
            description="برای امنیت اطلاعات تیم، یک نسخه پشتیبان دستی ایجاد کنید."
          />
        ) : (
          <div className="overflow-x-auto thin-scroll -mx-5 px-5">
            <table className="w-full text-sm text-right min-w-[640px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-xs text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 font-medium">شناسه نسخه</th>
                  <th className="py-2.5 px-3 font-medium">نوع</th>
                  <th className="py-2.5 px-3 font-medium">زمان ایجاد</th>
                  <th className="py-2.5 px-3 font-medium">حجم</th>
                  <th className="py-2.5 px-3 font-medium">وضعیت</th>
                  <th className="py-2.5 px-3 font-medium text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {backups.map((backup) => (
                  <tr
                    key={`${backup.type}-${backup.backupId}`}
                    className="hover:bg-[var(--bg-surface-subtle)] transition-colors"
                  >
                    <td className="py-3 px-3 font-mono text-xs text-[var(--text-secondary)]" dir="ltr">
                      {backup.backupId}
                    </td>
                    <td className="py-3 px-3 text-[var(--text-primary)]">
                      {backup.type === 'daily' ? 'روزانه' : 'دستی'}
                    </td>
                    <td className="py-3 px-3 text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                      {formatDate(backup.createdAt)}
                    </td>
                    <td className="py-3 px-3 text-[var(--text-secondary)] tabular-nums whitespace-nowrap">
                      {formatBytes(backup.totalBytes)}
                    </td>
                    <td className="py-3 px-3">
                      <StatusBadge tone={backup.valid ? 'ok' : 'error'}>
                        {backup.valid ? 'معتبر' : 'نامعتبر'}
                      </StatusBadge>
                    </td>
                    <td className="py-3 px-3 text-left">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busy || !backup.valid}
                        onClick={() => setPendingRestore(backup)}
                      >
                        بازیابی
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(pendingRestore)}
        title="تأیید بازیابی نسخه پشتیبان"
        description={
          pendingRestore
            ? `آیا از بازیابی نسخه «${pendingRestore.backupId}» مطمئن هستید؟ پیش از بازیابی، یک پشتیبان ایمنی از داده‌های فعلی به‌صورت خودکار تهیه می‌شود.`
            : ''
        }
        confirmLabel="بازیابی اطلاعات"
        variant="primary"
        loading={busy}
        onConfirm={confirmRestore}
        onCancel={() => setPendingRestore(null)}
      />
    </div>
  );
}
