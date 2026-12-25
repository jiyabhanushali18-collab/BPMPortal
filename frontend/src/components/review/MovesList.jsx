import { useTr } from "../../i18n";
// src/components/review/MovesList.jsx — People moving from one family to another (spec §4.8)
// Someone already registered gave their code to another family. The Verifier sees both families, calls if needed, and
// accepts or declines. Accepting takes the person out of their old family (closed if nobody is left) and verifies them
// in the new one; declining needs a reason, which the family that asked sees. Only a Verifier decides; an Administrator
// can look.

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { decideMove } from '../../services/staffService';
import { Button } from '../common/Button';
import { Badge } from '../common/Badge';
import { formatDate } from '../../utils/applications';
import { fieldCls, labelCls } from '../../utils/formFields';

const STATUS_WORDS = { Draft: 'Not sent yet', Pending: 'Waiting to be accepted', Accepted: 'Accepted', 'Not accepted': 'Not accepted' };
const familyLabel = f => f.FamilyRef || f.FamilyID;
// A family sent to the office opens on its own page; one still being filled in cannot be opened by the office
function FamilyName({
  family
}) {
  const label = <span className="font-mono">{familyLabel(family)}</span>;
  if (family.Status === 'Draft') return label;
  return <Link to={`/families/${encodeURIComponent(family.FamilyID)}`} className="text-brand-300 underline underline-offset-4 decoration-slate-700 hover:decoration-current rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{label}</Link>;
}

function OneMove({
  move,
  canDecide,
  onDecided
}) {
  const tr = useTr();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const decide = async decision => {
    if (decision === 'decline' && !reason.trim()) {
      setError('Please write why the move is not accepted. The family that asked sees it.');
      return;
    }
    setBusy(decision);
    setError(null);
    try {
      const res = await decideMove(move.MoveID, decision, reason.trim());
      onDecided(move.MoveID, res.message);
    } catch (err) {
      setError(err.message || 'That did not work. Please try again.');
      setBusy(null);
    }
  };
  const box = `move-reason-${move.MoveID}`;
  return <li className="px-4 sm:px-5 py-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p className="text-base font-medium text-white">{move.Person}</p>
        <p className="text-xs text-slate-500">{tr("Asked by")}{" "}{move.ByName}{move.At ? `, ${formatDate(move.At)}` : ''}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-center">
        <div className="rounded-lg border border-slate-800 px-3 py-2.5">
          <p className="text-xs text-slate-500">{tr("Leaves")}</p>
          <p className="text-sm text-slate-100"><FamilyName family={move.From} />{move.From.PersonName && move.From.PersonName !== move.Person ? ` · ${move.From.PersonName}` : ''}</p>
          <Badge size="sm" className="mt-1.5">{tr(STATUS_WORDS[move.From.Status] || move.From.Status)}</Badge>
        </div>
        <ArrowRight className="hidden sm:block w-4 h-4 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
        <div className="rounded-lg border border-slate-800 px-3 py-2.5">
          <p className="text-xs text-slate-500">{tr("Joins")}</p>
          <p className="text-sm text-slate-100"><FamilyName family={move.To} /></p>
          <Badge size="sm" className="mt-1.5">{tr(STATUS_WORDS[move.To.Status] || move.To.Status)}</Badge>
        </div>
      </div>
      {canDecide && <div className="flex flex-col gap-2">
          {declining && <div>
              <label htmlFor={box} className={labelCls}>{tr("Why not? The family that asked sees this.")}</label>
              <textarea id={box} rows={2} value={reason} onChange={e => {
            setReason(e.target.value);
            setError(null);
          }} className={`${fieldCls} !h-auto py-2`} />
            </div>}
          <div className="flex flex-wrap gap-2">
            {!declining && <Button size="sm" variant="primary" isLoading={busy === 'accept'} disabled={Boolean(busy)} onClick={() => decide('accept')}>{tr("Accept the move")}</Button>}
            <Button size="sm" variant="secondary" isLoading={busy === 'decline'} disabled={Boolean(busy)} onClick={() => declining ? decide('decline') : setDeclining(true)}>
              {declining ? tr("Send the reason") : tr("Do not accept")}
            </Button>
            {declining && <Button size="sm" variant="ghost" disabled={Boolean(busy)} onClick={() => {
          setDeclining(false);
          setError(null);
        }}>{tr("Cancel")}</Button>}
          </div>
        </div>}
      {error && <p role="alert" className="text-sm text-danger-400">{tr(error)}</p>}
    </li>;
}

export function MovesList({
  moves,
  canDecide,
  onDecided
}) {
  const tr = useTr();
  return <section className="rounded-xl glass-panel overflow-hidden" aria-labelledby="moves-title">
      <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-slate-800">
        <h2 id="moves-title" className="card-title">{tr("Moves between families")}</h2>
        <p className="mt-1 text-sm text-slate-400">{tr("Each person gave their email code to another family. Call if needed, then accept or decline. The family they leave is told only that they left.")}</p>
      </div>
      <ul className="divide-y divide-slate-800">
        {moves.map(m => <OneMove key={m.MoveID} move={m} canDecide={canDecide} onDecided={onDecided} />)}
      </ul>
    </section>;
}
