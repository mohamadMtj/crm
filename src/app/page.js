import Link from 'next/link';
import { cookies } from 'next/headers';
import Header from '@/components/Header.js';
import StatusBadge from '@/components/StatusBadge.js';
import { BrandMark, IconAnalytics, IconImport, IconShield } from '@/components/ui/Icons.js';
import { SESSION_COOKIE_NAME } from '@/lib/config.js';
import { validateSessionToken } from '@/lib/auth/session.js';
import { inspectStorageHealth, readStore } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const STORE_LABELS = {
  users: 'کاربران',
  sessions: 'نشست‌ها',
  dailyReports: 'گزارش‌های روزانه',
  reportImports: 'ورودی‌های گزارش',
  reportDrafts: 'پیش‌نویس‌ها',
  settings: 'تنظیمات',
  auditLogs: 'رویدادها',
};

export default async function HomePage() {
  let health = { healthy: false, stores: {} };
  let setupRequired = true;
  let settings = null;
  let currentUser = null;

  try {
    await ensureBootstrappedOnce();
    health = await inspectStorageHealth();
    const users = await readStore('users');
    setupRequired = users.items.length === 0;
    settings = await readStore('settings');

    const cookieStore = await cookies();
    const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      const session = await validateSessionToken(token);
      currentUser = session?.user || null;
    }
  } catch {
    // Fallback to unhealthy state display
  }

  return (
    <div className="min-h-dvh flex flex-col">
      <Header user={currentUser} setupRequired={setupRequired} />

      <main id="main-content" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6 py-8 sm:py-12 space-y-6">
        <section className="surface-card p-6 sm:p-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-8 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge tone={health.healthy ? 'ok' : 'error'}>
                  {health.healthy ? 'سامانه آماده بهره‌برداری' : 'نیاز به بررسی ذخیره‌سازی'}
                </StatusBadge>
                <StatusBadge tone="neutral" dot={false}>
                  اجرای محلی (LAN) • آفلاین
                </StatusBadge>
              </div>

              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)] leading-snug">
                مدیریت یکپارچه گزارش‌ها و تحلیل عملکرد تیم فروش
              </h1>

              <p className="text-sm sm:text-base text-[var(--text-secondary)] leading-7 max-w-2xl">
                ثبت روزانه عملکرد کارشناسان، ورود گروهی گزارش‌های متنی و تصویری با OCR محلی فارسی، رتبه‌بندی منصفانه بر اساس میانگین روزانه و خروجی اکسل — تماماً روی شبکه داخلی و بدون نیاز به اینترنت.
              </p>

              <div className="pt-1 flex flex-wrap items-center gap-3">
                {currentUser ? (
                  <Link
                    href={currentUser.role === 'manager' ? '/admin' : '/agent'}
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--brand-hover)] transition-colors"
                  >
                    {currentUser.role === 'manager' ? 'ورود به پنل مدیریت' : 'ورود به داشبورد من'}
                  </Link>
                ) : setupRequired ? (
                  <Link
                    href="/setup"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--brand-hover)] transition-colors"
                  >
                    ایجاد حساب مدیر (راه‌اندازی اولیه)
                  </Link>
                ) : (
                  <Link
                    href="/login"
                    className="inline-flex min-h-[44px] items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--brand)] px-5 py-2.5 text-sm font-medium text-white hover:bg-[var(--brand-hover)] transition-colors"
                  >
                    ورود به حساب کاربری
                  </Link>
                )}
              </div>
            </div>

            <div className="lg:col-span-4 grid grid-cols-1 gap-3">
              <div className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand)]">
                  <IconAnalytics size={17} />
                </span>
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">تحلیل و رتبه‌بندی منصفانه</div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5 leading-5">
                    مقایسه کل و میانگین روزانه با خروجی اکسل RTL
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand)]">
                  <IconImport size={17} />
                </span>
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">ورود گروهی و OCR محلی</div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5 leading-5">
                    تشخیص متن فارسی و بازبینی مدیر پیش از ثبت رسمی
                  </div>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-[var(--radius-md)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] p-3.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand)]">
                  <IconShield size={17} />
                </span>
                <div>
                  <div className="text-sm font-semibold text-[var(--text-primary)]">حریم خصوصی و پشتیبان محلی</div>
                  <div className="text-xs text-[var(--text-muted)] mt-0.5 leading-5">
                    ذخیره‌سازی بدون اطلاعات شخصی مشتریان و با پشتیبان خودکار
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="surface-card p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">وضعیت سرویس و مخازن داده</h2>
            <span className="text-xs text-[var(--text-muted)]">
              منطقه زمانی: {settings?.timezone || 'Asia/Tehran'} • واحد پول: تومان
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
            {Object.entries(STORE_LABELS).map(([key, label]) => {
              const store = health.stores[key];
              const ok = Boolean(store?.ok);
              return (
                <div
                  key={key}
                  className="flex flex-col justify-between gap-2 rounded-[var(--radius-sm)] border border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] px-3 py-2.5"
                >
                  <span className="text-xs font-medium text-[var(--text-secondary)]">{label}</span>
                  <StatusBadge tone={ok ? 'ok' : 'error'}>
                    {ok ? 'سالم' : 'خطا'}
                  </StatusBadge>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="mt-auto border-t border-[var(--border-subtle)] bg-white py-4">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
          <span className="inline-flex items-center gap-1.5">
            <BrandMark size={14} className="text-[var(--brand)]" />
            سامانه مدیریت عملکرد فروش
          </span>
          <span>شبکه محلی (LAN) • واحد پول: تومان</span>
        </div>
      </footer>
    </div>
  );
}
