// src/components/applications/ApplicationProgress.jsx — 4-step workflow tracker

import { Check, X } from 'lucide-react';
import { WORKFLOW_STEPS, currentStepOf, normalizeStatus } from '../../utils/applications';

export function ApplicationProgress({ app }) {
  const current = currentStepOf(app);
  const rejected = normalizeStatus(app.Status) === 'rejected';

  return (
    <ol className="grid grid-cols-4" aria-label="Application progress">
      {WORKFLOW_STEPS.map((label, i) => {
        const step = i + 1;
        const done = step < current;
        const active = step === current;
        const failed = active && rejected;

        const dot = done
          ? 'bg-brand-600 text-on-brand'
          : failed
            ? 'bg-danger-600 text-on-brand'
            : active
              ? 'bg-slate-900 border-2 border-brand-500 text-brand-400'
              : 'bg-slate-900 border-2 border-slate-700 text-slate-500';

        return (
          <li key={label} className="relative flex flex-col items-center text-center">
            {i > 0 && (
              <span
                className={`absolute top-3 right-1/2 w-full h-0.5 -translate-y-1/2 ${step <= current ? 'bg-brand-500' : 'bg-slate-800'}`}
                aria-hidden="true"
              />
            )}
            <span
              className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center text-xs font-semibold ${dot}`}
              aria-hidden="true"
            >
              {done ? <Check className="w-3.5 h-3.5" strokeWidth={3} /> : failed ? <X className="w-3.5 h-3.5" strokeWidth={3} /> : step}
            </span>
            <span
              className={`mt-2 text-xs ${
                failed ? 'font-semibold text-danger-400' : active ? 'font-semibold text-white' : done ? 'text-slate-300' : 'text-slate-500'
              }`}
            >
              {label}
              <span className="sr-only">
                {done ? ' (complete)' : failed ? ' (stopped here)' : active ? ' (current step)' : ' (upcoming)'}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
