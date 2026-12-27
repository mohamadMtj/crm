export function Input({ className = '', error = false, ...props }) {
  return (
    <input
      aria-invalid={error ? 'true' : undefined}
      className={`w-full min-h-[40px] rounded-[var(--radius-sm)] border bg-white px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-slate-400 transition-colors duration-150 disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed ${
        error
          ? 'border-red-400 focus:border-red-500'
          : 'border-[var(--border-strong)] hover:border-slate-400 focus:border-[var(--brand)]'
      } ${className}`}
      {...props}
    />
  );
}

export function Select({ className = '', error = false, children, ...props }) {
  return (
    <select
      aria-invalid={error ? 'true' : undefined}
      className={`w-full min-h-[40px] rounded-[var(--radius-sm)] border bg-white px-3 py-2 text-sm text-[var(--text-primary)] transition-colors duration-150 disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] disabled:cursor-not-allowed ${
        error
          ? 'border-red-400 focus:border-red-500'
          : 'border-[var(--border-strong)] hover:border-slate-400 focus:border-[var(--brand)]'
      } ${className}`}
      {...props}
    >
      {children}
    </select>
  );
}

export function Textarea({ className = '', error = false, ...props }) {
  return (
    <textarea
      aria-invalid={error ? 'true' : undefined}
      className={`w-full rounded-[var(--radius-sm)] border bg-white px-3 py-2.5 text-sm text-[var(--text-primary)] placeholder:text-slate-400 leading-7 transition-colors duration-150 disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)] ${
        error
          ? 'border-red-400 focus:border-red-500'
          : 'border-[var(--border-strong)] hover:border-slate-400 focus:border-[var(--brand)]'
      } ${className}`}
      {...props}
    />
  );
}

export function Alert({ tone = 'info', role, className = '', children }) {
  const styles = {
    ok: 'border-[var(--status-success-border)] bg-[var(--status-success-bg)] text-[var(--status-success-text)]',
    warn: 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] text-[var(--status-warning-text)]',
    error: 'border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] text-[var(--status-danger-text)]',
    info: 'border-[var(--status-info-border)] bg-[var(--status-info-bg)] text-[var(--status-info-text)]',
    neutral: 'border-[var(--border-subtle)] bg-[var(--bg-surface-subtle)] text-[var(--text-secondary)]',
  };

  return (
    <div
      role={role || (tone === 'error' ? 'alert' : 'status')}
      className={`rounded-[var(--radius-md)] border px-3.5 py-2.5 text-xs sm:text-sm leading-6 ${
        styles[tone] || styles.info
      } ${className}`}
    >
      {children}
    </div>
  );
}

export function EmptyState({ icon = null, title, description = '', action = null }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[var(--radius-md)] border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface-subtle)] px-4 py-10 text-center">
      {icon && (
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-white border border-[var(--border-subtle)] text-[var(--text-muted)]">
          {icon}
        </div>
      )}
      <div className="text-sm font-semibold text-[var(--text-primary)]">{title}</div>
      {description && (
        <p className="mt-1 max-w-md text-xs text-[var(--text-muted)] leading-5">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
