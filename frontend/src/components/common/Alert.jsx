// src/components/common/Alert.jsx

import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from 'lucide-react';

export function Alert({
  type = 'info',
  title,
  children,
  onDismiss,
  className = '',
}) {
  const configs = {
    error: {
      bg: 'bg-danger-950/40 border-danger-800/60 text-danger-200',
      icon: AlertCircle,
      iconColor: 'text-danger-400',
    },
    warning: {
      bg: 'bg-warning-950/40 border-warning-800/60 text-warning-200',
      icon: AlertTriangle,
      iconColor: 'text-warning-400',
    },
    success: {
      bg: 'bg-success-950/40 border-success-800/60 text-success-200',
      icon: CheckCircle2,
      iconColor: 'text-success-400',
    },
    info: {
      bg: 'bg-info-950/40 border-info-800/60 text-info-200',
      icon: Info,
      iconColor: 'text-info-400',
    },
  };

  const cfg = configs[type] || configs.info;
  const Icon = cfg.icon;

  return (
    // aria-live="polite" ensures async updates (toasts, validation) are announced
    <div
      role="alert"
      aria-live="polite"
      aria-atomic="true"
      className={`flex items-start gap-3 p-3.5 rounded-xl border animate-fade-in text-sm ${cfg.bg} ${className}`}
    >
      <Icon className={`w-5 h-5 flex-shrink-0 mt-0.5 ${cfg.iconColor}`} aria-hidden="true" />
      <div className="flex-1 min-w-0">
        {title && <h5 className="font-semibold mb-0.5 tracking-tight">{title}</h5>}
        <div className="leading-relaxed opacity-95">{children}</div>
      </div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          className="text-slate-400 hover:text-slate-200 p-0.5 rounded transition-colors -mr-1 -mt-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
          aria-label="Dismiss alert"
          type="button"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
