// src/components/family/EmailChecks.jsx — Verifying the family's emails with a one-time code (spec §4.1)
// Every email entered must be verified before the family is sent to the office. A family member taps "Send code", the
// owner of the email reads the 6-digit code to them, and they type it in. One code covers everyone who shares an email.

import { useEffect, useState } from 'react';
import { Button } from '../common/Button';
import { sendEmailCode, verifyEmailCode } from '../../services/familyService';
import { fieldCls, errorCls, labelCls } from '../../utils/formFields';
import { MailCheck } from 'lucide-react';

const WAIT_SECONDS = 60;

function OneEmail({ email, people, onVerified }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [note, setNote] = useState(null);
  const [wait, setWait] = useState(0);
  const id = people[0].FamilyMemberID;
  const names = people.map((p) => p.Name).join(', ');
  const box = `code-${id}`;

  useEffect(() => {
    if (wait <= 0) return undefined;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await sendEmailCode(id);
      setSent(true);
      setNote(res.message || 'We sent a code.');
      setWait(WAIT_SECONDS);
      setTimeout(() => document.getElementById(box)?.focus(), 0);
    } catch (err) {
      setError(err.message || 'We could not send the code. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.replace(/\s+/g, ''))) {
      setError('Please enter the 6-digit code.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await verifyEmailCode(id, code.replace(/\s+/g, ''));
      onVerified?.(names);
    } catch (err) {
      setError(err.message || 'We could not check the code. Please try again.');
      setBusy(false);
    }
  };

  return (
    <li className="px-3 sm:px-4 py-3 flex flex-col gap-2">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-100">{names}</p>
        <p className="text-sm text-slate-400 break-all">{email} · Not verified yet</p>
      </div>
      {!sent ? (
        <div><Button size="sm" variant="secondary" onClick={send} isLoading={busy}>Send code</Button></div>
      ) : (
        <form onSubmit={verify} noValidate className="flex flex-col gap-2">
          {note && <p className="text-sm text-slate-300">{note}</p>}
          <div className="flex flex-col sm:flex-row sm:items-end gap-2">
            <div className="sm:w-44">
              <label htmlFor={box} className={labelCls}>6-digit code</label>
              <input
                id={box}
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                value={code}
                onChange={(e) => { setCode(e.target.value.replace(/[^\d ]/g, '')); setError(null); }}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? `${box}-error` : undefined}
                className={`${fieldCls}${error ? errorCls : ''} tabular-nums tracking-widest`}
              />
            </div>
            <Button type="submit" variant="primary" isLoading={busy}>Verify</Button>
            <Button type="button" variant="ghost" onClick={send} disabled={busy || wait > 0}>
              {wait > 0 ? `Send again in ${wait}s` : 'Send again'}
            </Button>
          </div>
        </form>
      )}
      {error && <p id={`${box}-error`} role="alert" className="text-sm text-danger-400">{error}</p>}
    </li>
  );
}

// `members`: the people listed in the family
export function EmailChecks({ members, onVerified }) {
  const waiting = new Map();
  for (const m of members) {
    if (m.Email && !m.EmailVerifiedAt) waiting.set(m.Email, [...(waiting.get(m.Email) || []), m]);
  }
  if (waiting.size === 0) return null;
  return (
    <section aria-labelledby="email-checks-title" className="rounded-xl glass-panel p-4 sm:p-5 flex flex-col gap-3">
      <h3 id="email-checks-title" className="flex items-center gap-2 text-base font-semibold text-white">
        <MailCheck className="w-5 h-5 shrink-0 text-brand-400" aria-hidden="true" />
        Verify {waiting.size === 1 ? 'this email' : `these ${waiting.size} emails`}
      </h3>
      <p className="text-sm text-slate-300">
        Tap “Send code”. We email a 6-digit code. Ask the person to read it to you, and type it here.
        Your family can be sent to the Mandal once every email is verified.
      </p>
      <ul className="rounded-lg border border-slate-800 divide-y divide-slate-800">
        {[...waiting.entries()].map(([email, people]) => (
          <OneEmail key={email} email={email} people={people} onVerified={onVerified} />
        ))}
      </ul>
    </section>
  );
}
