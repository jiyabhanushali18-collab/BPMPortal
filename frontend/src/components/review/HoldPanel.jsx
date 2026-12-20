// src/components/review/HoldPanel.jsx — Who is working on an application (spec §7.1.2), as one block of the review rail.
// Take it from the shared list; once it is yours, hand it back or pass it to a colleague with the same role.
// The Administrator can give it to someone else, or put it back on the list, with a reason.
// The rarer choices stay folded away until asked for, so the decision below stays close to the top.

import { useState } from 'react';
import { takeApplication, handBack, passApplication, reassignApplication } from '../../services/staffService';
import { SelectBox } from '../common/FormControls';
import { Button } from '../common/Button';
import { fieldCls, labelCls } from '../../utils/formFields';
import { formatDate } from '../../utils/applications';
import { UserCheck, User } from 'lucide-react';

const LIST = 'list'; // "the shared list" in the Administrator's choice of who gets it

const linkBtn = 'text-sm text-slate-300 hover:text-white underline underline-offset-4 decoration-slate-600 hover:decoration-slate-400 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50';

// A colleague with their Busy or Away, so work is passed knowingly; it can still be passed (spec R74)
const nameWithStatus = (c) => (c.StatusText ? `${c.Name} (${c.StatusText})` : c.Name);

export function HoldPanel({ appId, hold, canTake, canReassign, colleagues, onChanged }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
  const [open, setOpen] = useState(null); // 'pass' or 'assign' while that choice is shown
  const [passTo, setPassTo] = useState('');
  const [giveTo, setGiveTo] = useState('');
  const [reason, setReason] = useState('');

  const run = async (what, call) => {
    setBusy(what);
    setError(null);
    try {
      const res = await call();
      onChanged(res.message);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(null);
    }
  };

  const reassign = () => {
    if (!giveTo) { setError('Please choose who gets it.'); return; }
    if (!reason.trim()) { setError('Please give a reason.'); return; }
    run('assign', () => reassignApplication(appId, giveTo === LIST ? null : Number(giveTo), reason.trim()));
  };

  const errorLine = error && <p role="alert" className="mt-2 text-sm text-danger-400">{error}</p>;

  if (canTake) {
    return (
      <div>
        <p className="text-sm font-medium text-white">Nobody is working on this yet</p>
        <p className="mt-0.5 text-sm text-slate-400">Take it to check and decide. While it is yours, nobody else can act on it.</p>
        <Button className="mt-3 w-full" variant="primary" onClick={() => run('take', () => takeApplication(appId))} isLoading={busy === 'take'}>
          Take this application
        </Button>
        {errorLine}
      </div>
    );
  }

  if (hold?.HeldByMe) {
    return (
      <div>
        <p className="flex items-center gap-2 text-sm">
          <UserCheck className="w-4 h-4 shrink-0 text-brand-300" aria-hidden="true" />
          <span className="font-medium text-white">Yours</span>
          {hold.ReleasesOn && <span className="text-slate-400">until {formatDate(hold.ReleasesOn)}</span>}
        </p>
        {hold.ReleasesOn && (
          <p className="mt-0.5 pl-6 text-xs text-slate-500">Then back to the shared list if not worked on. You get an email the day before.</p>
        )}
        <div className="mt-2 pl-6 flex flex-wrap gap-x-4 gap-y-1">
          {colleagues.length > 0 && (
            <button type="button" className={linkBtn} aria-expanded={open === 'pass'} onClick={() => setOpen(open === 'pass' ? null : 'pass')}>
              Pass to a colleague
            </button>
          )}
          <button type="button" className={linkBtn} disabled={busy !== null} onClick={() => run('back', () => handBack(appId))}>
            {busy === 'back' ? 'Handing back…' : 'Hand back to the shared list'}
          </button>
        </div>
        {open === 'pass' && (
          <div className="mt-3 pl-6">
            <label htmlFor="pass-to" className="sr-only">Pass it to</label>
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <SelectBox id="pass-to" value={passTo} onChange={(e) => setPassTo(e.target.value)} className={`${fieldCls} !h-9`}>
                  <option value="">Choose a colleague…</option>
                  {colleagues.map((c) => <option key={c.MemberID} value={c.MemberID}>{nameWithStatus(c)}</option>)}
                </SelectBox>
              </div>
              <Button size="sm" variant="secondary" onClick={() => run('pass', () => passApplication(appId, Number(passTo)))} isLoading={busy === 'pass'} disabled={!passTo}>
                Pass
              </Button>
            </div>
          </div>
        )}
        {errorLine}
      </div>
    );
  }

  if (canReassign) {
    return (
      <div>
        <p className="flex items-center gap-2 text-sm">
          <User className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
          {hold?.HeldByName
            ? <span><span className="font-medium text-white">{hold.HeldByName}</span> <span className="text-slate-400">since {formatDate(hold.HeldSince)}</span></span>
            : <span className="text-slate-300">Nobody is working on it</span>}
        </p>
        {hold?.HeldByName && hold.ReleasesOn && (
          <p className="mt-0.5 pl-6 text-xs text-slate-500">Goes back to the shared list on {formatDate(hold.ReleasesOn)} if nobody works on it.</p>
        )}
        <div className="mt-2 pl-6">
          <button type="button" className={linkBtn} aria-expanded={open === 'assign'} onClick={() => setOpen(open === 'assign' ? null : 'assign')}>
            Give it to someone else
          </button>
        </div>
        {open === 'assign' && (
          <div className="mt-3 pl-6 flex flex-col gap-3">
            <div>
              <label htmlFor="give-to" className={labelCls}>Give it to</label>
              <SelectBox id="give-to" value={giveTo} onChange={(e) => setGiveTo(e.target.value)} className={fieldCls}>
                <option value="">Choose…</option>
                {hold?.HeldByName && <option value={LIST}>Back to the shared list</option>}
                {colleagues.map((c) => <option key={c.MemberID} value={c.MemberID}>{nameWithStatus(c)}</option>)}
              </SelectBox>
            </div>
            <div>
              <label htmlFor="give-reason" className={labelCls}>Reason</label>
              <textarea
                id="give-reason"
                rows={2}
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="For example: away this week"
                className={`${fieldCls} h-auto py-2`}
              />
            </div>
            <Button size="sm" variant="secondary" onClick={reassign} isLoading={busy === 'assign'}>Reassign</Button>
          </div>
        )}
        {errorLine}
      </div>
    );
  }

  return null;
}
