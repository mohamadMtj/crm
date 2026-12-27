import './globals.css';

export const metadata = {
  title: 'مدیریت عملکرد فروش',
  description: 'سامانه داخلی مدیریت عملکرد فروش، گزارش‌گیری روزانه و تحلیل تیم فروش',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="fa" dir="rtl">
      <body className="min-h-dvh bg-[var(--bg-canvas)] text-[var(--text-primary)] antialiased">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:right-3 focus:z-50 focus:rounded-lg focus:bg-[var(--brand)] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
        >
          پرش به محتوای اصلی
        </a>
        {children}
      </body>
    </html>
  );
}
