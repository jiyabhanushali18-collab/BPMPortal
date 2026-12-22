import { i18nT, useTr } from "../../i18n";
// correctionParts.jsx — Pieces shared by the Verifier's correction forms (CorrectPerson, CorrectHousehold; spec §4.5)
// Each form is split the way the rule is: what can be fixed freely, and what needs to be checked first. A changed box
// says what it was, the summary shows what the family will see, and the save button says why it cannot save yet.
import { useEffect, useRef } from 'react';
import { Button } from '../common/Button';
import { labelCls } from '../../utils/formFields';
import { plain } from '../../utils/corrections';

// The frame of a form: its title and note, Escape to cancel, and the first box focused when it opens
export function CorrectionFrame({
  id,
  title,
  note,
  busy,
  onCancel,
  children
}) {
  const tr = useTr();
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.querySelector('input, select')?.focus();
  }, []);
  return <div ref={ref} role="group" aria-labelledby={id} onKeyDown={e => {
    if (e.key === 'Escape' && !busy) {
      e.stopPropagation();
      onCancel();
    }
  }} className="rounded-xl border border-brand-800/60 bg-slate-950/40 p-4 sm:p-5 flex flex-col gap-5">
      <div>
        <h3 id={id} className="text-base font-semibold text-white">{tr(title)}</h3>
        <p className="mt-1 text-sm text-slate-400 max-w-prose">{tr(note)}</p>
      </div>
      {children}
    </div>;
}

// One part of the rule: a heading that says it, and the boxes under it
export function Part({
  id,
  title,
  note,
  children
}) {
  const tr = useTr();
  return <section aria-labelledby={id} className="flex flex-col gap-3 border-t border-slate-800 pt-4">
      <div>
        <h4 id={id} className="text-sm font-semibold text-white">{tr(title)}</h4>
        <p className="mt-0.5 text-xs text-slate-400 max-w-prose">{tr(note)}</p>
      </div>
      {children}
    </section>;
}

// Under a changed box: what it was before, in words
export function Was({
  changed,
  was
}) {
  const tr = useTr();
  if (!changed) return null;
  return <p className="mt-1 text-xs text-brand-300 break-words">{tr("Was:")}{" "}{plain(was) || tr("not given")}</p>;
}

// "How did you check this?", shown only when something that needs it changed
export function ReasonPicker({
  name,
  reasons,
  value,
  onChange,
  error
}) {
  const tr = useTr();
  return <div role="radiogroup" aria-labelledby={`${name}-label`} className="flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-900/60 p-3">
      <p id={`${name}-label`} className={`${labelCls} !mb-0`}>{tr("How did you check this?")}</p>
      <p className="-mt-1 text-xs text-slate-400">{tr("If you could not check it, cancel and send the family back instead.")}</p>
      {reasons.map(r => <label key={r} className={`flex items-center gap-3 rounded-lg border px-3 py-2.5 min-h-11 cursor-pointer text-sm transition-colors ${value === r ? 'border-brand-500 bg-brand-950/30 text-white' : 'border-slate-700 text-slate-200 hover:bg-slate-800'}`}>
          <input type="radio" name={name} checked={value === r} onChange={() => onChange(r)} className="accent-brand-500" />
          {r}
        </label>)}
      {error && <p className="text-sm text-danger-400">{tr(error)}</p>}
    </div>;
}

// What the family will see, then save or cancel; the save button says why it cannot save yet
export function SaveBar({
  changes,
  needsReason,
  reason,
  busy,
  error,
  onSave,
  onCancel
}) {
  const tr = useTr();
  const waiting = changes.length === 0 ? 'Nothing is changed yet.' : needsReason && !reason ? 'Choose how you checked it to save.' : '';
  return <div className="flex flex-col gap-3 border-t border-slate-800 pt-4">
      {changes.length > 0 && <div>
          <p className="text-xs font-medium text-slate-400 mb-1.5">{tr("The family will see")}</p>
          <ul className="flex flex-col gap-1 text-sm">
            {changes.map(([what, was, now]) => <li key={what} className="text-slate-200 break-words">
                <span className="text-slate-400">{what}:</span> {plain(was) || tr("not given")} <span aria-hidden="true">→</span><span className="sr-only">{i18nT("changed to")}</span> <span className="font-medium text-white">{plain(now) || tr("not given")}</span>
              </li>)}
          </ul>
        </div>}
      {error && <p role="alert" className="text-sm text-danger-400">{tr(error)}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button size="sm" variant="primary" onClick={onSave} isLoading={busy} disabled={Boolean(waiting)}>{tr("Save and tell the family")}</Button>
        <Button size="sm" variant="ghost" onClick={onCancel} disabled={busy}>{tr("Cancel")}</Button>
        {waiting && <span className="text-xs text-slate-400" aria-live="polite">{waiting}</span>}
      </div>
    </div>;
}