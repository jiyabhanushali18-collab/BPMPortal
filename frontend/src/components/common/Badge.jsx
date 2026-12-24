// src/components/common/Badge.jsx — A small tinted pill: a status or a tag. A status without its own icon gets a dot,
// so a column of them scans quickly; the word always says what it is.

import { Children, isValidElement } from 'react';

const VARIANTS = {
  default:  'bg-slate-800 text-slate-300',
  brand:    'bg-brand-900 text-brand-300',
  accent:   'bg-accent-900 text-accent-300',
  success:  'bg-success-900 text-success-300',
  warning:  'bg-warning-900 text-warning-300',
  danger:   'bg-danger-900 text-danger-300',
  info:     'bg-info-900 text-info-300',
  // Role aliases
  admin:    'bg-royal-900 text-royal-300',
  approver: 'bg-success-900 text-success-300',
  member:   'bg-brand-900 text-brand-300',
};
const STATUS = ['success', 'warning', 'danger', 'info'];
const SIZES = {
  sm: 'min-h-[22px] px-2 text-xs',
  md: 'min-h-6 px-2.5 text-xs',
  lg: 'min-h-7 px-3 text-sm',
};

export function Badge({
  children,
  variant = 'default',
  size = 'md',
  className = '',
}) {
  const dot = STATUS.includes(variant) && !Children.toArray(children).some(isValidElement);
  return (
    // The clear border shows in high-contrast mode, where the tint does not
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border border-transparent font-medium whitespace-nowrap ${VARIANTS[variant] || VARIANTS.default} ${SIZES[size] || SIZES.md} ${className}`}
    >
      {dot && <span className="w-1.5 h-1.5 rounded-full bg-current flex-shrink-0" aria-hidden="true" />}
      {children}
    </span>
  );
}
