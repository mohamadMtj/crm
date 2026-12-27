import Link from 'next/link';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import LoginForm from '@/components/LoginForm.js';
import { BrandMark, IconShield } from '@/components/ui/Icons.js';
import { Alert } from '@/components/ui/FormControls.js';
import { SESSION_COOKIE_NAME } from '@/lib/config.js';
import { validateSessionToken } from '@/lib/auth/session.js';
import { readStore } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  await ensureBootstrappedOnce();
  const users = await readStore('users');
  const setupRequired = users.items.length === 0;

  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (token) {
    const session = await validateSessionToken(token);
    if (session?.user?.role === 'manager') redirect('/admin');
    if (session?.user) redirect('/agent');
  }

  return (
    <div className="min-h-dvh flex flex-col lg:grid lg:grid-cols-12 bg-[var(--bg-canvas)]">
      {/* Right branding column (desktop) */}
      <aside className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-[var(--text-primary)] text-white p-10">
        <Link href="/" className="inline-flex items-center gap-2.5">
          <span className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand)] text-white">
            <BrandMark size={20} />
          </span>
          <div>
            <div className="text-base font-bold">مدیریت عملکرد فروش</div>
            <div className="text-xs text-slate-300">سامانه داخلی شبکه محلی</div>
          </div>
        </Link>

        <div className="space-y-4 max-w-sm">
          <h2 className="text-2xl font-bold leading-snug">
            گزارش‌گیری دقیق و تصمیم‌گیری شفاف برای تیم فروش
          </h2>
          <p className="text-sm text-slate-300 leading-7">
            مدیر به تحلیل‌ها، ورود گروهی و مدیریت کارشناسان دسترسی دارد و هر کارشناس صرفاً عملکرد ثبت‌شده خود را مشاهده می‌کند.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <IconShield size={15} className="text-teal-400" />
          <span>دسترسی محدود به شبکه محلی • بدون ارسال داده به خارج</span>
        </div>
      </aside>

      {/* Main form area */}
      <main id="main-content" className="lg:col-span-7 flex-1 flex flex-col items-center justify-center px-4 py-10 sm:py-16">
        <div className="w-full max-w-md space-y-6">
          <div className="lg:hidden flex items-center justify-center gap-2.5 mb-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand)] text-white">
              <BrandMark size={18} />
            </span>
            <span className="text-base font-bold text-[var(--text-primary)]">مدیریت عملکرد فروش</span>
          </div>

          <div className="surface-card p-6 sm:p-8 shadow-[var(--shadow-sm)] space-y-6">
            <div>
              <h1 className="text-xl font-bold text-[var(--text-primary)]">ورود به حساب کاربری</h1>
              <p className="text-sm text-[var(--text-secondary)] mt-1 leading-6">
                نام کاربری و رمز عبور خود را برای ورود به پنل وارد کنید.
              </p>
            </div>

            {setupRequired ? (
              <div className="space-y-4">
                <Alert tone="warn">
                  هنوز هیچ حساب کاربری در سیستم ایجاد نشده است. ابتدا حساب مدیر را راه‌اندازی کنید.
                </Alert>
                <Link
                  href="/setup"
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
                >
                  راه‌اندازی اولیه حساب مدیر
                </Link>
              </div>
            ) : (
              <LoginForm />
            )}
          </div>

          <div className="text-center">
            <Link href="/" className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]">
              بازگشت به صفحه اصلی
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
