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
    'inline-flex items-center justify-center text-center font-medium rounded-lg transition-[color,background-color,border-color,transform] duration-150' +
    ' focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950' +
    ' active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100 cursor-pointer select-none';

  const variants = {
    // The one main action on a screen
    primary:   'bg-brand-600 hover:bg-brand-500 text-on-brand focus-visible:ring-brand-400',
    // Everything else: a card-coloured button with a hairline
    secondary: 'bg-slate-900 hover:bg-slate-800 text-slate-100 border border-slate-700 focus-visible:ring-brand-400',
    outline:   'bg-transparent hover:bg-slate-800 text-slate-100 border border-slate-700 focus-visible:ring-brand-400',
    ghost:     'bg-transparent hover:bg-slate-800 text-slate-300 hover:text-slate-100 focus-visible:ring-brand-400',
    // Kept for older markup; reads as the main action
    accent:    'bg-brand-600 hover:bg-brand-500 text-on-brand focus-visible:ring-brand-400',
    onInk:     'bg-transparent hover:bg-slate-800 text-slate-300 hover:text-slate-100 focus-visible:ring-brand-400',
    danger:    'bg-danger-600 hover:bg-danger-700 text-on-brand focus-visible:ring-danger-400',
  };

  const sizes = {
    sm: 'min-h-8 py-1 px-3 text-sm gap-1.5',
    md: 'min-h-10 py-2 px-4 text-sm gap-2',
    lg: 'min-h-11 py-2.5 px-5 text-base gap-2',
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
          {Icon && <Icon className={size === 'lg' ? 'w-[18px] h-[18px]' : 'w-4 h-4'} strokeWidth={1.75} aria-hidden="true" />}
          <span>{children}</span>
        </>
      )}
    </button>
  );
}
