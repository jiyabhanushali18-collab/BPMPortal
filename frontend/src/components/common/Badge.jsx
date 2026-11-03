// src/components/common/Badge.jsx

export function Badge({
  children,
  variant = 'default',
  size = 'md',
  className = '',
}) {
  const variants = {
    default:  'bg-slate-800/80 text-slate-300 border-slate-700',
    brand:    'bg-brand-950/70 text-brand-200 border-brand-700/60',
    accent:   'bg-accent-950/60 text-accent-300 border-accent-700/60',
    success:  'bg-success-950/60 text-success-300 border-success-700/60',
    warning:  'bg-warning-950/60 text-warning-300 border-warning-700/60',
    danger:   'bg-danger-950/60 text-danger-300 border-danger-700/60',
    info:     'bg-info-950/60 text-info-300 border-info-700/60',
    // Role aliases
    admin:    'bg-royal-950/60 text-royal-300 border-royal-700/60',
    approver: 'bg-success-950/60 text-success-300 border-success-700/60',
    member:   'bg-brand-950/70 text-brand-200 border-brand-700/60',
  };

  const sizes = {
    sm: 'text-xs px-2 py-0.5 font-medium',
    md: 'text-xs px-2.5 py-0.5 font-medium',
    lg: 'text-sm px-3.5 py-1.5 font-semibold',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border ${variants[variant] || variants.default} ${sizes[size] || sizes.md} ${className}`}
    >
      {children}
    </span>
  );
}
