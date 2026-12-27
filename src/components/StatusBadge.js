export default function StatusBadge({ tone = 'neutral', dot = true, children, className = '' }) {
  const styles = {
    ok: 'bg-[var(--status-success-bg)] text-[var(--status-success-text)] border-[var(--status-success-border)]',
    warn: 'bg-[var(--status-warning-bg)] text-[var(--status-warning-text)] border-[var(--status-warning-border)]',
    error: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-text)] border-[var(--status-danger-border)]',
    info: 'bg-[var(--status-info-bg)] text-[var(--status-info-text)] border-[var(--status-info-border)]',
    neutral: 'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
  };

  const dotColors = {
    ok: 'bg-emerald-600',
    warn: 'bg-amber-600',
    error: 'bg-red-600',
    info: 'bg-sky-600',
    neutral: 'bg-slate-400',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${
        styles[tone] || styles.neutral
      } ${className}`}
    >
      {dot && <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${dotColors[tone] || dotColors.neutral}`} />}
      {children}
    </span>
  );
}
