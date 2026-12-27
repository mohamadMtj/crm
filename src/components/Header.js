import Link from 'next/link';
import LogoutButton from './LogoutButton.js';
import { BrandMark } from './ui/Icons.js';

export default function Header({ user = null, setupRequired = false }) {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-subtle)] bg-white/95 backdrop-blur-sm">
      <div className="mx-auto max-w-6xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <Link href="/" className="flex items-center gap-2.5 group min-w-0">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-sm)] bg-[var(--brand)] text-white shadow-[var(--shadow-xs)]">
            <BrandMark size={18} />
          </span>
          <div className="min-w-0">
            <div className="text-sm sm:text-base font-bold tracking-tight text-[var(--text-primary)] truncate">
              مدیریت عملکرد فروش
            </div>
            <div className="hidden sm:block text-[11px] text-[var(--text-muted)] leading-none mt-0.5">
              سامانه داخلی شبکه محلی
            </div>
          </div>
        </Link>

        <nav className="flex items-center gap-2 shrink-0">
          {user ? (
            <>
              <Link
                href={user.role === 'manager' ? '/admin' : '/agent'}
                className="inline-flex min-h-[36px] items-center rounded-[var(--radius-sm)] bg-[var(--brand-soft)] border border-[var(--brand-border)] px-3 py-1.5 text-xs sm:text-sm font-medium text-[var(--brand-hover)] hover:bg-teal-100/70 transition-colors"
              >
                {user.role === 'manager' ? 'پنل مدیریت' : 'داشبورد من'}
              </Link>
              <span className="hidden md:inline-flex items-center text-xs text-[var(--text-secondary)] px-2">
                {user.name}
              </span>
              <LogoutButton />
            </>
          ) : setupRequired ? (
            <Link
              href="/setup"
              className="inline-flex min-h-[38px] items-center rounded-[var(--radius-sm)] bg-[var(--brand)] px-4 py-1.5 text-xs sm:text-sm font-medium text-white hover:bg-[var(--brand-hover)] transition-colors"
            >
              راه‌اندازی اولیه
            </Link>
          ) : (
            <Link
              href="/login"
              className="inline-flex min-h-[38px] items-center rounded-[var(--radius-sm)] bg-[var(--brand)] px-4 py-1.5 text-xs sm:text-sm font-medium text-white hover:bg-[var(--brand-hover)] transition-colors"
            >
              ورود به سامانه
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
