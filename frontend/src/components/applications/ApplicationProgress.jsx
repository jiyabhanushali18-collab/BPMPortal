// src/components/applications/ApplicationProgress.jsx — 4-step workflow tracker

import { Check, X } from 'lucide-react';
import { WORKFLOW_STEPS, currentStepOf, normalizeStatus } from '../../utils/applications';

// A long single word can break with a hyphen on a narrow phone, instead of spilling into the next step
const fitted = (label) => label.replace('Disbursement', 'Disburse\u00ADment');

export function ApplicationProgress({ app }) {
  const current = currentStepOf(app);
  const rejected = normalizeStatus(app.Status) === 'rejected';
  const paid = normalizeStatus(app.Status) === 'paid'; // payment is the last step, so a paid application is complete

  return (
    <ol className="grid grid-cols-4" aria-label="Application progress">
      {WORKFLOW_STEPS.map((label, i) => {
        const step = i + 1;
        const done = step < current || (paid && step === current);
        const active = step === current && !paid;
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
              {fitted(label)}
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

// A slim version for lists: four segments and one line, instead of the full tracker
export function ApplicationStepBar({ app }) {
  const status = normalizeStatus(app.Status);
  const current = currentStepOf(app);
  const tone = { rejected: 'bg-danger-500', returned: 'bg-warning-500', withdrawn: 'bg-slate-600' }[status] || 'bg-brand-500';
  const label = WORKFLOW_STEPS[current - 1];

  // A case that has ended without payment has no "next step", so no bar
  if (status === 'rejected' || status === 'withdrawn') return null;

  return (
    <div>
      <div className="grid grid-cols-4 items-center gap-1.5" role="img" aria-label={`Step ${current} of ${WORKFLOW_STEPS.length}: ${label}`}>
        {WORKFLOW_STEPS.map((name, i) => {
          const done = i + 1 < current || (status === 'approved' && i + 1 <= current && i + 1 < WORKFLOW_STEPS.length) || status === 'paid';
          const here = i + 1 === current && !done;
          // The current step is taller, so it can be told apart without colour
          return (
            <div
              key={name}
              className={`rounded-full ${done ? 'h-1.5 bg-brand-500' : here ? `h-3 ${tone}` : 'h-1.5 bg-slate-800'}`}
            />
          );
        })}
      </div>
      <p className="mt-1.5 text-xs text-slate-400">
        Step {current} of {WORKFLOW_STEPS.length}: <span className="text-slate-300">{label}</span>
      </p>
    </div>
  );
}
