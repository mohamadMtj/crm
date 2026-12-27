'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import LogoutButton from './LogoutButton.js';
import StatusBadge from './StatusBadge.js';
import {
  BrandMark,
  IconAnalytics,
  IconAward,
  IconClose,
  IconCoins,
  IconDatabase,
  IconImport,
  IconLock,
  IconMenu,
  IconReports,
  IconTarget,
  IconUsers,
} from './ui/Icons.js';

const NAV_ITEMS = [
  { key: 'analytics', label: 'تحلیل عملکرد', short: 'تحلیل', icon: IconAnalytics, desc: 'شاخص‌ها، روندها، رتبه‌بندی و اکسل' },
  { key: 'reports', label: 'گزارش‌های روزانه', short: 'گزارش', icon: IconReports, desc: 'ثبت، بررسی و ویرایش گزارش‌ها' },
  { key: 'imports', label: 'ورود گروهی گزارش‌ها', short: 'ورود', icon: IconImport, desc: 'پردازش متن و تأیید پیش‌نویس' },
  { key: 'targets', label: 'مدیریت اهداف فروش', short: 'اهداف', icon: IconTarget, desc: 'اهداف تیمی و فردی و درصد تحقق' },
  { key: 'commissions', label: 'مدیریت پورسانت', short: 'پورسانت', icon: IconCoins, desc: 'سیاست‌ها، محاسبه، تأیید و پرداخت' },
  { key: 'evaluations', label: 'ارزیابی عملکرد', short: 'ارزیابی', icon: IconAward, desc: 'ارزیابی دوره‌ای و بازخورد کارشناسان' },
  { key: 'period-closing', label: 'بستن دوره فروش', short: 'بستن دوره', icon: IconLock, desc: 'بستن ماهانه، آرشیو تغییرناپذیر و تاریخچه' },
  { key: 'agents', label: 'مدیریت کارشناسان', short: 'تیم', icon: IconUsers, desc: 'حساب‌های کاربری، تعلیق و تغییر رمز' },
  { key: 'backups', label: 'پشتیبان‌گیری', short: 'پشتیبان', icon: IconDatabase, desc: 'نسخه‌های پشتیبان و سلامت ذخیره' },
];

const MOBILE_BOTTOM_KEYS = ['analytics', 'reports', 'imports', 'targets', 'agents'];

export default function AdminShell({
  user,
  storageHealthy = true,
  pendingDraftsCount = 0,
  auditCount = 0,
  agentCounts = { all: 0, active: 0, suspended: 0 },
  reportsCount = 0,
  backupsCount = 0,
  archivesCount = 0,
  analyticsView,
  reportsView,
  importsView,
  targetsView,
  commissionsView,
  evaluationsView,
  periodClosingView,
  agentsView,
  backupsView,
}) {
  const [activeTab, setActiveTab] = useState('analytics');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace('#', '');
      if (NAV_ITEMS.some((item) => item.key === hash)) {
        setActiveTab(hash);
      }
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
  }, []);

  function selectTab(key) {
    setActiveTab(key);
    setMobileMenuOpen(false);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `#${key}`);
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  const currentNav = NAV_ITEMS.find((i) => i.key === activeTab) || NAV_ITEMS[0];

  function getBadgeForKey(key) {
    if (key === 'imports' && pendingDraftsCount > 0) return { text: String(pendingDraftsCount), tone: 'warn' };
    if (key === 'agents') return { text: String(agentCounts.all), tone: 'neutral' };
    if (key === 'reports') return { text: String(reportsCount), tone: 'neutral' };
    if (key === 'period-closing' && archivesCount > 0) return { text: String(archivesCount), tone: 'neutral' };
    if (key === 'backups') return { text: String(backupsCount), tone: 'neutral' };
    return null;
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-2 px-2">
          <Link href="/" className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand)] text-white shadow-[var(--shadow-xs)]">
              <BrandMark size={18} />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-[var(--text-primary)] truncate">
                مدیریت فروش
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">پنل مدیریت</div>
            </div>
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="بستن منو"
            className="lg:hidden rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface-muted)] cursor-pointer"
          >
            <IconClose size={18} />
          </button>
        </div>

        <nav aria-label="منوی مدیریت" className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.key;
            const badge = getBadgeForKey(item.key);

            return (
              <button
                key={item.key}
                type="button"
                onClick={() => selectTab(item.key)}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full min-h-[42px] flex items-center justify-between gap-2 rounded-[var(--radius-sm)] px-3 py-2 text-sm font-medium transition-colors cursor-pointer text-right ${
                  isActive
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-hover)] border border-[var(--brand-border)]'
                    : 'text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    size={17}
                    className={isActive ? 'text-[var(--brand)] shrink-0' : 'text-[var(--text-muted)] shrink-0'}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {badge && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold tabular-nums shrink-0 ${
                      badge.tone === 'warn'
                        ? 'bg-amber-100 text-amber-900'
                        : isActive
                        ? 'bg-teal-100 text-teal-900'
                        : 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]'
                    }`}
                  >
                    {badge.text}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="border-t border-[var(--border-subtle)] pt-4 px-2 space-y-2 text-xs">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span>وضعیت ذخیره</span>
            <StatusBadge tone={storageHealthy ? 'ok' : 'error'}>
              {storageHealthy ? 'سالم' : 'خطا'}
            </StatusBadge>
          </div>
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span>رویدادهای ثبت‌شده</span>
            <span className="tabular-nums font-medium text-[var(--text-secondary)]">{auditCount}</span>
          </div>
        </div>
      </div>

      <div className="border-t border-[var(--border-subtle)] pt-4 space-y-3 px-1">
        <div className="px-2">
          <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{user.name}</div>
          <div className="text-xs font-mono text-[var(--text-muted)] truncate" dir="ltr">
            {user.username}
          </div>
        </div>
        <LogoutButton size="md" fullWidth />
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh bg-[var(--bg-canvas)] flex overflow-x-clip">
      {/* Desktop persistent right sidebar (RTL start edge) */}
      <aside className="hidden lg:flex lg:w-[var(--sidebar-width)] lg:shrink-0 lg:flex-col lg:sticky lg:top-0 lg:h-dvh border-l border-[var(--border-subtle)] bg-white p-4">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-slate-900/45 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-72 max-w-[85vw] h-full bg-white p-4 shadow-[var(--shadow-md)]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 border-b border-[var(--border-subtle)] bg-white/95 backdrop-blur-sm px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="باز کردن منوی مدیریت"
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-white text-[var(--text-primary)] hover:bg-[var(--bg-surface-muted)] cursor-pointer shrink-0"
            >
              <IconMenu size={18} />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-[var(--text-primary)] truncate">
                {currentNav.label}
              </h1>
              <p className="hidden sm:block text-xs text-[var(--text-muted)] truncate leading-none mt-0.5">
                {currentNav.desc}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {activeTab !== 'imports' && pendingDraftsCount > 0 && (
              <button
                type="button"
                onClick={() => selectTab('imports')}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1 text-xs font-medium text-[var(--status-warning-text)] hover:bg-amber-100 cursor-pointer"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-600" />
                {pendingDraftsCount} پیش‌نویس در انتظار
              </button>
            )}
            <span className="hidden md:inline-flex">
              <StatusBadge tone={storageHealthy ? 'ok' : 'error'}>
                {storageHealthy ? 'داده سالم' : 'بررسی ذخیره'}
              </StatusBadge>
            </span>
          </div>
        </header>

        <main
          id="main-content"
          className="flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-10 space-y-6 min-w-0"
        >
          <div className={activeTab === 'analytics' ? 'block' : 'hidden'}>{analyticsView}</div>
          <div className={activeTab === 'reports' ? 'block' : 'hidden'}>{reportsView}</div>
          <div className={activeTab === 'imports' ? 'block' : 'hidden'}>{importsView}</div>
          <div className={activeTab === 'targets' ? 'block' : 'hidden'}>{targetsView}</div>
          <div className={activeTab === 'commissions' ? 'block' : 'hidden'}>{commissionsView}</div>
          <div className={activeTab === 'evaluations' ? 'block' : 'hidden'}>{evaluationsView}</div>
          <div className={activeTab === 'period-closing' ? 'block' : 'hidden'}>{periodClosingView}</div>
          <div className={activeTab === 'agents' ? 'block' : 'hidden'}>{agentsView}</div>
          <div className={activeTab === 'backups' ? 'block' : 'hidden'}>{backupsView}</div>
        </main>
      </div>

      {/* Mobile bottom tab bar (≤5 items, ≥44px tap targets; remaining items in drawer) */}
      <nav
        aria-label="ناوبری سریع موبایل"
        className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-subtle)] bg-white/95 backdrop-blur-sm grid grid-cols-5 px-1"
      >
        {NAV_ITEMS.filter((i) => MOBILE_BOTTOM_KEYS.includes(i.key)).map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.key;

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => selectTab(item.key)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                isActive ? 'text-[var(--brand)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <Icon size={18} />
              <span>{item.short}</span>
              {item.key === 'imports' && pendingDraftsCount > 0 && (
                <span className="absolute top-1.5 left-1/2 -translate-x-5 h-2 w-2 rounded-full bg-amber-500" />
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
