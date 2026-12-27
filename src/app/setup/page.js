import Link from 'next/link';
import Header from '@/components/Header.js';
import SetupForm from '@/components/SetupForm.js';
import { Alert } from '@/components/ui/FormControls.js';
import { readStore } from '@/lib/storage/json-store.js';
import { ensureBootstrappedOnce } from '@/lib/utils/bootstrap.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function SetupPage() {
  await ensureBootstrappedOnce();
  const users = await readStore('users');
  const setupRequired = users.items.length === 0;

  return (
    <div className="min-h-dvh flex flex-col">
      <Header setupRequired={setupRequired} />

      <main id="main-content" className="mx-auto w-full max-w-md flex-1 px-4 py-10 sm:py-16">
        <div className="surface-card p-6 sm:p-8 shadow-[var(--shadow-sm)] space-y-5">
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)]">راه‌اندازی اولیه سامانه</h1>
            {setupRequired && (
              <p className="text-sm text-[var(--text-secondary)] mt-1 leading-6">
                نخستین حساب مدیر را بسازید. پس از ثبت، این صفحه به‌صورت خودکار قفل می‌شود.
              </p>
            )}
          </div>

          {setupRequired ? (
            <SetupForm />
          ) : (
            <div className="space-y-4">
              <Alert tone="info">
                راه‌اندازی اولیه قبلاً تکمیل شده است و ساخت مجدد حساب مدیر از این مسیر غیرفعال می‌باشد.
              </Alert>
              <Link
                href="/login"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand)] px-4 py-2.5 text-sm font-medium text-white hover:bg-[var(--brand-hover)]"
              >
                رفتن به صفحه ورود
              </Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
