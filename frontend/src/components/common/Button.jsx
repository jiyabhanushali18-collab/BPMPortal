// src/components/common/Button.jsx

import { Spinner } from './Spinner';

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  isLoading = false,
  disabled = false,
  className = '',
  icon: Icon,
  type = 'button',
  onClick,
  ...props
}) {
  const baseStyles =
    'inline-flex items-center justify-center font-medium rounded-xl transition-colors duration-200' +
    ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950' +
    ' disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer select-none';

  const variants = {
    primary:   'bg-brand-600 hover:bg-brand-500 text-on-brand shadow-card focus-visible:ring-brand-400 active:scale-[0.98]',
    secondary: 'bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700/70 hover:border-slate-600 focus-visible:ring-slate-400',
    outline:   'bg-transparent border border-slate-700 hover:border-brand-500 text-slate-200 hover:text-white hover:bg-brand-500/10 focus-visible:ring-brand-500',
    ghost:     'bg-transparent hover:bg-slate-800/60 text-slate-300 hover:text-white focus-visible:ring-slate-500',
    accent:    'bg-ink-accent-400 hover:bg-ink-accent-300 text-ink-950 font-semibold shadow-card focus-visible:ring-ink-accent-300',
    onInk:     'bg-transparent text-ink-100 hover:text-on-brand hover:bg-on-brand/10 focus-visible:ring-ink-accent-300',
    danger:    'bg-danger-600 hover:bg-danger-500 text-on-brand shadow-card focus-visible:ring-danger-400',
  };

  const sizes = {
    sm: 'text-xs px-3 py-1.5 gap-1.5',
    md: 'text-sm px-4 py-2.5 gap-2',
    lg: 'text-base px-6 py-3.5 gap-2.5',
  };

  return (
    <button
      type={type}
      disabled={disabled || isLoading}
      onClick={onClick}
      className={`${baseStyles} ${variants[variant] || variants.primary} ${sizes[size] || sizes.md} ${className}`}
      {...props}
    >
      {isLoading ? (
        <>
          <Spinner size={size === 'lg' ? 'md' : 'sm'} className="text-current" aria-hidden="true" />
          <span>{children}</span>
        </>
      ) : (
        <>
          {Icon && <Icon className={size === 'sm' ? 'w-4 h-4' : 'w-5 h-5'} aria-hidden="true" />}
          <span>{children}</span>
        </>
      )}
    </button>
  );
}
