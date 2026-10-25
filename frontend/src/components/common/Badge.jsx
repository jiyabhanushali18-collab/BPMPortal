// src/components/common/Badge.jsx

export function Badge({
  children,
  variant = 'default',
  size = 'md',
  className = '',
}) {
  const variants = {
    default: 'bg-slate-800 text-slate-300 border-slate-700',
    brand: 'bg-brand-900/60 text-brand-300 border-brand-700/60',
    admin: 'bg-purple-950/60 text-purple-300 border-purple-700/60',
    approver: 'bg-emerald-950/60 text-emerald-300 border-emerald-700/60',
    member: 'bg-sky-950/60 text-sky-300 border-sky-700/60',
    gold: 'bg-amber-950/60 text-amber-300 border-amber-700/60',
    danger: 'bg-rose-950/60 text-rose-300 border-rose-700/60',
  };

  const sizes = {
    sm: 'text-[10px] px-2 py-0.5 font-medium tracking-wide',
    md: 'text-xs px-2.5 py-1 font-semibold',
    lg: 'text-sm px-3.5 py-1.5 font-semibold',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border backdrop-blur-sm uppercase tracking-wider ${variants[variant] || variants.default} ${sizes[size] || sizes.md} ${className}`}
    >
      {children}
    </span>
  );
}
