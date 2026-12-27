export function Spinner({ size = 14, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`animate-spin ${className}`}
    >
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.25" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

const VARIANT_CLASSES = {
  primary:
    'bg-[var(--brand)] text-white hover:bg-[var(--brand-hover)] active:bg-[var(--brand-active)] border border-transparent shadow-[var(--shadow-xs)]',
  dark:
    'bg-[var(--text-primary)] text-white hover:bg-slate-800 active:bg-slate-900 border border-transparent shadow-[var(--shadow-xs)]',
  secondary:
    'bg-white text-[var(--text-primary)] border border-[var(--border-strong)] hover:bg-[var(--bg-surface-subtle)] active:bg-[var(--bg-surface-muted)]',
  ghost:
    'bg-transparent text-[var(--text-secondary)] border border-transparent hover:bg-[var(--bg-surface-muted)] hover:text-[var(--text-primary)]',
  danger:
    'bg-[var(--status-danger-bg)] text-[var(--status-danger-text)] border border-[var(--status-danger-border)] hover:bg-red-100 active:bg-red-200/70',
  dangerSolid:
    'bg-red-600 text-white border border-transparent hover:bg-red-700 active:bg-red-800',
  warning:
    'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)] border border-[var(--status-warning-border)] hover:bg-amber-100',
  success:
    'bg-[var(--status-success-bg)] text-[var(--status-success-text)] border border-[var(--status-success-border)] hover:bg-emerald-100',
};

const SIZE_CLASSES = {
  sm: 'min-h-[34px] px-2.5 py-1 text-xs rounded-[var(--radius-sm)] gap-1.5',
  md: 'min-h-[40px] px-3.5 py-2 text-sm rounded-[var(--radius-sm)] gap-2',
  lg: 'min-h-[44px] px-5 py-2.5 text-sm rounded-[var(--radius-md)] gap-2',
};

export default function Button({
  ref,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  type = 'button',
  className = '',
  children,
  ...props
}) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:translate-y-[0.5px] ${
        VARIANT_CLASSES[variant] || VARIANT_CLASSES.primary
      } ${SIZE_CLASSES[size] || SIZE_CLASSES.md} ${className}`}
      {...props}
    >
      {loading && <Spinner size={size === 'sm' ? 12 : 14} />}
      {children}
    </button>
  );
}
