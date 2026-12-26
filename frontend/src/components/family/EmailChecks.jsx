import { useTr } from "../../i18n";
// src/components/family/EmailChecks.jsx — Verifying the family's emails with a one-time code (spec §4.1)
// Every email entered must be verified before the family is sent to the office. A family member taps "Send code", the
// owner of the email reads the 6-digit code to them, and they type it in. One code covers everyone who shares an email.

import { useEffect, useState } from 'react';
import { Button } from '../common/Button';
import { sendEmailCode, verifyEmailCode, sendCodeToEmail, verifyCodeForEmail } from '../../services/familyService';
import { fieldCls, errorCls, labelCls } from '../../utils/formFields';
import { MailCheck } from 'lucide-react';
const WAIT_SECONDS = 60;

// Send a code and type it in. `send` and `verify` call the server; `boxId` names the code box.
function CodeBox({
  boxId,
  send: sendNow,
  verify: verifyNow,
  onVerified,
  startLabel = 'Send code'
}) {
  const tr = useTr();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const [testCode, setTestCode] = useState(null); // shown only on a development setup (the server decides)
  const [wait, setWait] = useState(0);
  const box = boxId;
  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait(w => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await sendNow();
      setSent(true);
      setNote(res.message || 'We sent a code.');
      setTestCode(res.debugCode || null);
      setWait(WAIT_SECONDS);
      setTimeout(() => document.getElementById(box)?.focus(), 0);
    } catch (err) {
      setError(err.message || 'We could not send the code. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const verify = async e => {
    e?.preventDefault();
    if (!/^\d{6}$/.test(code.replace(/\s+/g, ''))) {
      setError('Please enter the 6-digit code.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await verifyNow(code.replace(/\s+/g, ''));
      onVerified?.(res);
    } catch (err) {
      setError(err.message || 'We could not check the code. Please try again.');
      setBusy(false);
    }
  };
  return <div className="flex flex-col gap-2">
      {!sent ? <div><Button size="sm" variant="secondary" onClick={send} isLoading={busy}>{startLabel}</Button></div> : <div className="flex flex-col gap-2">
          {note && <p className="text-sm text-slate-300">{tr(note)}</p>}
          {testCode && <p className="text-sm text-warning-300">{tr("Test mode: no email is sent here. The code is")}{" "}<span className="font-mono font-semibold tabular-nums">{testCode}</span>.
            </p>}
          <div className="flex flex-col sm:flex-row sm:items-end gap-2">
            <div className="sm:w-44">
              <label htmlFor={box} className={labelCls}>{tr("6-digit code")}</label>
              <input id={box} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={e => {
            setCode(e.target.value.replace(/[^\d ]/g, ''));
            setError(null);
          }} onKeyDown={e => {
            if (e.key === 'Enter') verify(e);
          }} aria-invalid={Boolean(error)} aria-describedby={error ? `${box}-error` : undefined} className={`${fieldCls}${error ? errorCls : ''} tabular-nums tracking-widest`} />
            </div>
            <Button type="button" variant="primary" onClick={verify} isLoading={busy}>{tr("Verify")}</Button>
            <Button type="button" variant="ghost" onClick={send} disabled={busy || wait > 0}>
              {wait > 0 ? `Send again in ${wait}s` : tr("Send again")}
            </Button>
          </div>
        </div>}
      {error && <p id={`${box}-error`} role="alert" className="text-sm text-danger-400">{tr(error)}</p>}
    </div>;
}
function OneEmail({
  email,
  people,
  onVerified
}) {
  const tr = useTr();
  const id = people[0].FamilyMemberID;
  const names = people.map(p => p.Name).join(', ');
  return <li className="px-3 sm:px-4 py-3 flex flex-col gap-2">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-100">{names}</p>
        <p className="text-sm text-slate-400 break-words">{email}{" "}{tr("· Not verified yet")}</p>
      </div>
      <CodeBox boxId={`code-${id}`} send={() => sendEmailCode(id)} verify={code => verifyEmailCode(id, code)} onVerified={res => onVerified?.(names, res)} />
    </li>;
}

// On the member form, for someone who started a family of their own: verify their email before they are saved
export function VerifyFirst({
  email,
  onVerified
}) {
  const tr = useTr();
  return <div className="rounded-lg border border-slate-700 p-3 flex flex-col gap-2">
      <p className="text-sm text-slate-300">{tr("We will email a 6-digit code to")}{" "}<span className="font-medium text-slate-100 break-words">{email}</span>{tr(". Ask them to read it to you.")}</p>
      <CodeBox boxId="code-new" send={() => sendCodeToEmail(email)} verify={code => verifyCodeForEmail(email, code)} onVerified={onVerified} />
    </div>;
}

// `members`: the people listed in the family
export function EmailChecks({
  members,
  onVerified,
  optional = false // a Registration helper may send the family without the codes (spec §4.7, owner 26 Dec 2026)
}) {
  const tr = useTr();
  const waiting = new Map();
  // Someone already registered with the Mandal who gave their code: the office checks the move (spec §4.8)
  const moving = members.filter(m => m.MoveWaiting);
  for (const m of members) {
    if (m.Email && !m.EmailVerifiedAt && !m.MoveWaiting) waiting.set(m.Email, [...(waiting.get(m.Email) || []), m]);
  }
  if (waiting.size === 0 && moving.length === 0) return null;
  if (waiting.size === 0) return <section aria-labelledby="email-checks-title" className="rounded-xl glass-panel p-4 sm:p-5 flex flex-col gap-2">
      <h3 id="email-checks-title" className="flex items-center gap-2 card-title">
        <MailCheck className="w-5 h-5 shrink-0 text-brand-400" aria-hidden="true" />{tr("Waiting for the Mandal office")}
      </h3>
      <MovingList people={moving} />
    </section>;
  return <section aria-labelledby="email-checks-title" className="rounded-xl glass-panel p-4 sm:p-5 flex flex-col gap-3">
      <h3 id="email-checks-title" className="flex items-center gap-2 card-title">
        <MailCheck className="w-5 h-5 shrink-0 text-brand-400" aria-hidden="true" />{tr("Verify")}{" "}{waiting.size === 1 ? tr("this email") : `these ${waiting.size} emails`}{optional && <span className="text-sm font-normal text-slate-400">{" "}{tr("(optional)")}</span>}
      </h3>
      <p className="text-sm text-slate-300">{optional ? tr("You can send the family to the Mandal without these codes. Please read each email back to the family to check it is right: each person confirms their own email when they first sign in. If they have their email open now, you can still verify it with a code.") : tr("Tap “Send code”. We email a 6-digit code. Ask the person to read it to you, and type it here. Your family can be sent to the Mandal once every email is verified.")}{" "}</p>
      <ul className="rounded-lg border border-slate-800 divide-y divide-slate-800">
        {[...waiting.entries()].map(([email, people]) => <OneEmail key={email} email={email} people={people} onVerified={onVerified} />)}
      </ul>
      {moving.length > 0 && <MovingList people={moving} />}
    </section>;
}

// People whose move from another family the office is checking: nothing to do here meanwhile
function MovingList({
  people
}) {
  const tr = useTr();
  return <ul className="flex flex-col gap-1.5">
      {people.map(p => <li key={p.FamilyMemberID} className="text-sm text-slate-300">
          <span className="font-medium text-slate-100">{p.Name}</span>{" "}{tr("is already registered with the Mandal. The office is checking the move to your family and will let you know.")}
        </li>)}
    </ul>;
}