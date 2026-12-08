// src/components/family/JoinFamily.jsx — Joining the family that added you (spec §4.1)
// Shown to someone whose own family is still empty when a family has added them with this Google email. They type
// their own mobile number; it must be the one the family entered for them. Nothing about that family is shown before.

import { useEffect, useState } from 'react';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { fetchJoinOffer, joinFamily } from '../../services/familyService';
import { fieldCls, errorCls, labelCls } from '../../utils/formFields';
import { useAuth } from '../../hooks/useAuth';
import { Users } from 'lucide-react';

export function JoinFamily({ onJoined }) {
  const { refreshUser } = useAuth();
  const [offer, setOffer] = useState('none');
  const [mobile, setMobile] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let live = true;
    fetchJoinOffer().then((o) => { if (live) setOffer(o); }).catch(() => {}); // only an offer; nothing else waits on it
    return () => { live = false; };
  }, []);

  if (offer === 'office') {
    return (
      <Alert type="warning" title="Please contact the Mandal office">
        Your email is listed in more than one family, so we cannot add you to one. The office will help you.
      </Alert>
    );
  }
  if (offer !== 'join') return null;

  const submit = async (e) => {
    e.preventDefault();
    if (!/^\D*(\d\D*){10,12}$/.test(mobile)) {
      setError('Please enter your 10-digit mobile number.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await joinFamily(mobile);
      await refreshUser();
      onJoined?.();
    } catch (err) {
      setError(err.message || 'We could not check this. Please try again.');
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="join-title" className="rounded-xl glass-panel p-4 sm:p-5 flex flex-col gap-3">
      <h3 id="join-title" className="flex items-center gap-2 text-base font-semibold text-white">
        <Users className="w-5 h-5 shrink-0 text-brand-400" aria-hidden="true" />
        Your family has added you
      </h3>
      <p className="text-sm text-slate-300">
        Enter your own mobile number to join them. It must be the number your family entered for you.
      </p>
      <form onSubmit={submit} noValidate className="flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex-1 min-w-0">
          <label htmlFor="join-mobile" className={labelCls}>Your mobile number</label>
          <input
            id="join-mobile"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            maxLength={16}
            value={mobile}
            onChange={(e) => { setMobile(e.target.value); setError(null); }}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'join-error' : undefined}
            className={fieldCls + (error ? errorCls : '')}
            placeholder="98765 43210"
          />
        </div>
        <Button type="submit" variant="primary" isLoading={busy} className="sm:w-auto">Join my family</Button>
      </form>
      {error && <p id="join-error" role="alert" className="text-sm text-danger-400">{error}</p>}
      <p className="text-xs text-slate-400">
        Not added by your family? You can add yourself and start your own family below.
      </p>
    </section>
  );
}
