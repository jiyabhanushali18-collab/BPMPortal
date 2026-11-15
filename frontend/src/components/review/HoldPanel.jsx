// src/components/review/HoldPanel.jsx — Who is working on an application (spec §7.1.2).
// Take it from the shared list; once it is yours, hand it back or pass it to a colleague with the same role.
// The Administrator can give it to someone else, or put it back on the list, with a reason.

import { useState } from 'react';
import { takeApplication, handBack, passApplication, reassignApplication } from '../../services/staffService';
import { SelectBox } from '../common/FormControls';
import { Button } from '../common/Button';
import { fieldCls, labelCls } from '../../utils/formFields';
import { formatDate } from '../../utils/applications';

const LIST = 'list'; // "the shared list" in the Administrator's choice of who gets it

export function HoldPanel({ appId, hold, canTake, canReassign, colleagues, onChanged }) {
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);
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

  const errorLine = error && <p role="alert" className="mt-3 text-sm text-danger-400">{error}</p>;

  if (canTake) {
    return (
      <section className="rounded-xl border border-brand-900 bg-brand-950/40 p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white">Nobody is working on this yet</h3>
        <p className="mt-1 text-sm text-slate-300">Take it to check and decide. While it is yours, nobody else can act on it.</p>
        <Button className="mt-4 w-full" variant="primary" onClick={() => run('take', () => takeApplication(appId))} isLoading={busy === 'take'}>
          Take this application
        </Button>
        {errorLine}
      </section>
    );
  }

  if (hold?.HeldByMe) {
    return (
      <section className="rounded-xl border border-brand-900 bg-brand-950/40 p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white">This one is yours</h3>
        {hold.ReleasesOn && (
          <p className="mt-1 text-sm text-slate-300">
            If nobody works on it, it goes back to the shared list on {formatDate(hold.ReleasesOn)}. You will get an email the day before.
          </p>
        )}
        {colleagues.length > 0 && (
          <div className="mt-4">
            <label htmlFor="pass-to" className={labelCls}>Pass it to a colleague</label>
            <div className="flex gap-2">
              <div className="flex-1 min-w-0">
                <SelectBox id="pass-to" value={passTo} onChange={(e) => setPassTo(e.target.value)} className={fieldCls}>
                  <option value="">Choose…</option>
                  {colleagues.map((c) => <option key={c.MemberID} value={c.MemberID}>{c.Name}</option>)}
                </SelectBox>
              </div>
              <Button variant="secondary" onClick={() => run('pass', () => passApplication(appId, Number(passTo)))} isLoading={busy === 'pass'} disabled={!passTo}>
                Pass
              </Button>
            </div>
          </div>
        )}
        <Button className="mt-3 w-full" variant="outline" onClick={() => run('back', () => handBack(appId))} isLoading={busy === 'back'}>
          Hand it back to the shared list
        </Button>
        {errorLine}
      </section>
    );
  }

  if (canReassign) {
    return (
      <section className="rounded-xl border border-brand-900 bg-brand-950/40 p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white">Who is working on it</h3>
        <p className="mt-1 text-sm text-slate-300">
          {hold?.HeldByName
            ? <>{hold.HeldByName}, since {formatDate(hold.HeldSince)}.{hold.ReleasesOn && <> It goes back to the shared list on {formatDate(hold.ReleasesOn)} if nobody works on it.</>}</>
            : 'Nobody. It is on the shared list.'}
        </p>
        <div className="mt-4">
          <label htmlFor="give-to" className={labelCls}>Give it to</label>
          <SelectBox id="give-to" value={giveTo} onChange={(e) => setGiveTo(e.target.value)} className={fieldCls}>
            <option value="">Choose…</option>
            {hold?.HeldByName && <option value={LIST}>Back to the shared list</option>}
            {colleagues.map((c) => <option key={c.MemberID} value={c.MemberID}>{c.Name}</option>)}
          </SelectBox>
        </div>
        <div className="mt-3">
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
        <Button className="mt-3 w-full" variant="secondary" onClick={reassign} isLoading={busy === 'assign'}>
          Reassign
        </Button>
        {errorLine}
      </section>
    );
  }

  return null;
}
