// src/components/common/Badge.jsx

export function Badge({
  children,
  variant = 'default',
  size = 'md',
  className = '',
}) {
  const variants = {
    default:  'bg-slate-800 text-slate-300 border-slate-700/60',
    brand:    'bg-brand-950/60 text-brand-300 border-brand-800/50',
    accent:   'bg-accent-950/60 text-accent-300 border-accent-800/50',
    success:  'bg-success-950/60 text-success-300 border-success-800/50',
    warning:  'bg-warning-950/60 text-warning-300 border-warning-800/50',
    danger:   'bg-danger-950/60 text-danger-300 border-danger-800/50',
    info:     'bg-info-950/60 text-info-300 border-info-800/50',
    // Role aliases
    admin:    'bg-royal-950/60 text-royal-300 border-royal-800/50',
    approver: 'bg-success-950/60 text-success-300 border-success-800/50',
    member:   'bg-brand-950/60 text-brand-300 border-brand-800/50',
  };

  const sizes = {
    sm: 'h-5 px-1.5 text-xs font-medium',
    md: 'h-6 px-2 text-xs font-medium',
    lg: 'h-7 px-2.5 text-sm font-medium',
  };

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border whitespace-nowrap ${variants[variant] || variants.default} ${sizes[size] || sizes.md} ${className}`}
    >
      {children}
    </span>
  );
}
