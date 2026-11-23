// src/components/applications/ApplicationProgress.jsx — The stage track: the four stages of an application as one thin
// line, used the same way everywhere. Finished stages are filled teal and carry the date they were finished (from the
// application's history, when the screen has it), like a date stamp in a passbook.

import { Check, X } from 'lucide-react';
import { WORKFLOW_STEPS, currentStepOf, normalizeStatus } from '../../utils/applications';

// A long single word can break with a hyphen on a narrow phone, instead of spilling into the next stage
const fitted = (label) => label.replace('Disbursement', 'Disburse­ment');

// "14 Aug": short enough for four stages side by side on a phone
const shortDate = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
};

// When each stage was finished: the last history entry recorded at that stage. Without a history, no dates.
function finishedOn(app) {
  const history = Array.isArray(app.History) ? app.History : [];
  return WORKFLOW_STEPS.map((stage) => {
    const at = history.filter((h) => h.Stage === stage).map((h) => h.At).filter(Boolean);
    return at.length ? at[at.length - 1] : null;
  });
}

export function ApplicationProgress({ app }) {
  const current = currentStepOf(app);
  const status = normalizeStatus(app.Status);
  const rejected = status === 'rejected';
  const returned = status === 'returned';
  const paid = status === 'paid'; // payment is the last stage, so a paid application is complete
  const dates = finishedOn(app);

  return (
    <ol className="grid grid-cols-4 gap-1.5" aria-label="Application progress">
      {WORKFLOW_STEPS.map((label, i) => {
        const step = i + 1;
        const done = step < current || (paid && step === current);
        const active = step === current && !paid;
        const stopped = active && rejected;
        const waitingOnYou = active && returned;

        const bar = done ? 'bg-brand-600'
          : stopped ? 'bg-danger-500'
            : waitingOnYou ? 'bg-warning-500'
              : active ? 'bg-brand-600/35'
                : 'bg-slate-800';
        // The stage it reached since the one before was finished (or since it was sent)
        const since = active ? shortDate(i === 0 ? app.SubmittedDate : dates[i - 1]) : '';
        const note = done ? shortDate(dates[i])
          : stopped ? 'Stopped here'
            : waitingOnYou ? 'Sent back to you'
              : active ? (since ? `Since ${since}` : 'Now') : '';

        return (
          <li key={label} className="min-w-0 flex flex-col gap-2">
            <span className={`h-1 rounded-full ${bar}`} aria-hidden="true" />
            <span className={`text-xs leading-4 hyphens-auto ${active ? 'font-medium text-white' : done ? 'text-slate-300' : 'text-slate-500'}`}>
              {fitted(label)}
              <span className="sr-only">
                {done ? ' (finished)' : stopped ? ' (stopped here)' : waitingOnYou ? ' (sent back to you)' : active ? ' (current stage)' : ' (still to come)'}
              </span>
            </span>
            {/* The mark sits with the date, so the stage name keeps the whole width on a phone */}
            {note && (
              <span className={`-mt-1 flex items-start gap-1 font-mono text-[11px] leading-4 tabular-nums ${stopped ? 'text-danger-400' : waitingOnYou ? 'text-warning-400' : 'text-slate-500'}`}>
                {done && <Check className="w-3 h-3 mt-0.5 flex-shrink-0 text-brand-500" strokeWidth={2.5} aria-hidden="true" />}
                {stopped && <X className="w-3 h-3 mt-0.5 flex-shrink-0" strokeWidth={2.5} aria-hidden="true" />}
                <span>{note}</span>
              </span>
            )}
            {done && !note && <Check className="-mt-1 w-3 h-3 text-brand-500" strokeWidth={2.5} aria-hidden="true" />}
          </li>
        );
      })}
    </ol>
  );
}

// A slim version for lists: the same four segments and one line, instead of the full track
export function ApplicationStepBar({ app }) {
  const status = normalizeStatus(app.Status);
  const current = currentStepOf(app);
  const tone = { rejected: 'bg-danger-500', returned: 'bg-warning-500', withdrawn: 'bg-slate-600' }[status] || 'bg-brand-600/35';
  const label = WORKFLOW_STEPS[current - 1];

  // A case that has ended without payment has no "next step", so no bar
  if (status === 'rejected' || status === 'withdrawn') return null;

  return (
    <div>
      <div className="grid grid-cols-4 gap-1.5" role="img" aria-label={`Stage ${current} of ${WORKFLOW_STEPS.length}: ${label}`}>
        {WORKFLOW_STEPS.map((name, i) => {
          const done = i + 1 < current || (status === 'approved' && i + 1 <= current && i + 1 < WORKFLOW_STEPS.length) || status === 'paid';
          const here = i + 1 === current && !done;
          return <div key={name} className={`h-1 rounded-full ${done ? 'bg-brand-600' : here ? tone : 'bg-slate-800'}`} />;
        })}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Stage {current} of {WORKFLOW_STEPS.length} <span aria-hidden="true">·</span> <span className="text-slate-300">{label}</span>
      </p>
    </div>
  );
}
