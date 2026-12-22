import { useTranslation } from "react-i18next";
import { i18nT, useTr } from "../../i18n";
// src/components/family/ChangesWaiting.jsx — The family's changes waiting for the office (spec R73)
// Once a family is accepted, a change to a name, relation, date of birth, gender, phone number, address, who is in
// the family or how many people there are goes to a Verifier first. The family's details stay as they were, and it
// can still apply, until the Verifier accepts the change. One set waits at a time, and it cannot be taken back.

import { Clock, AlertTriangle } from 'lucide-react';
import { formatDate } from '../../utils/applications';
function ChangeList({
  changes
}) {
  useTranslation();
  return <ul className="rounded-lg border border-slate-800 divide-y divide-slate-800">
      {changes.map((c, i) => <li key={i} className="px-3 sm:px-4 py-2.5 text-sm">
          <p className="text-slate-100">{[c.Person, c.What].filter(Boolean).join(': ')}</p>
          {c.Old && c.New ? <p className="text-slate-300 break-words">
              <span className="text-slate-400 line-through decoration-slate-500">{c.Old}</span>
              <span className="sr-only">{" "}{i18nT("changed to")}{" "}</span>
              <span aria-hidden="true" className="text-slate-500"> → </span>
              {c.New}
            </p> : <p className="text-slate-300 break-words">{c.New || c.Old}</p>}
        </li>)}
    </ul>;
}
export function ChangesWaiting({
  recheck
}) {
  const tr = useTr();
  if (!recheck) return null;
  const {
    waiting,
    sentBack
  } = recheck;
  if (waiting) {
    return <section aria-labelledby="changes-waiting-title" className="rounded-xl glass-panel p-4 sm:p-5 flex flex-col gap-3">
        <h3 id="changes-waiting-title" className="flex items-center gap-2 text-base font-semibold text-white">
          <Clock className="w-5 h-5 shrink-0 text-brand-400" aria-hidden="true" />{tr("Changes waiting for the office")}{" "}</h3>
        <p className="text-sm text-slate-300">{tr("Sent by")}{" "}{waiting.ByName}{" "}{tr("on")}{" "}{formatDate(waiting.At)}{tr(". Your family’s details below stay as they are until the office checks")}{" "}{waiting.Changes.length === 1 ? tr("this change") : tr("these changes")}{tr(", and you can still apply meanwhile. You can make more changes to names, phone numbers, addresses or who is in the family once these are checked.")}{" "}</p>
        <ChangeList changes={waiting.Changes} />
      </section>;
  }
  if (sentBack) {
    return <section aria-labelledby="changes-back-title" className="rounded-xl glass-panel p-4 sm:p-5 flex flex-col gap-2">
        <h3 id="changes-back-title" className="flex items-center gap-2 text-base font-semibold text-white">
          <AlertTriangle className="w-5 h-5 shrink-0 text-warning-400" aria-hidden="true" />{tr("The office did not accept your last changes")}{" "}</h3>
        <p className="text-sm text-slate-300">{tr("On")}{" "}{formatDate(sentBack.At)}{tr(". Nothing was changed. The office said:")}</p>
        <p className="text-sm text-slate-100 border-l-2 border-warning-600 pl-3 break-words">{sentBack.Reason}</p>
        <p className="text-sm text-slate-400">{tr("You can make the change again, fixed, and send it.")}</p>
      </section>;
  }
  return null;
}