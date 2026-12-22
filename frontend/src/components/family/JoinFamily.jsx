import { useTr } from "../../i18n";
// src/components/family/JoinFamily.jsx — Joining the family that added you (spec §4.1)
// Shown to someone whose own family is still empty. Once a family has verified their email with a one-time code, they
// see who added them and tap "Join my family"; nothing moves until they do. Until then, a line says what to ask for.

import { useEffect, useRef, useState } from 'react';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { fetchJoinOffer, joinFamily } from '../../services/familyService';
import { useAuth } from '../../hooks/useAuth';
import { Users } from 'lucide-react';
export function JoinFamily({
  onJoined,
  onOffer
}) {
  const tr = useTr();
  const {
    user,
    refreshUser
  } = useAuth();
  const [offer, setOffer] = useState(null);
  const tellOffer = useRef(onOffer);
  tellOffer.current = onOffer;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    let live = true;
    fetchJoinOffer().then(o => {
      if (live) {
        setOffer(o);
        tellOffer.current?.(o?.offer === 'join');
      }
    }).catch(() => {}); // only an offer; nothing else waits on it
    return () => {
      live = false;
    };
  }, []);
  if (!offer) return null;
  if (offer.offer === 'office') {
    return <Alert type="warning" title={tr("Please contact the Mandal office")}>{tr("Your email is verified in more than one family, so we cannot add you to one. The office will help you.")}{" "}</Alert>;
  }
  if (offer.offer !== 'join') {
    return <p className="text-sm text-slate-300">{tr("If your family has already added you, ask them to put")}{" "}<span className="font-medium text-slate-100 break-words">{user?.Email}</span>{" "}{tr("on your details and verify it. Then you can join them here.")}{" "}</p>;
  }
  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      await joinFamily();
      await refreshUser();
      onJoined?.();
    } catch (err) {
      setError(err.message || 'We could not do this. Please try again.');
      setBusy(false);
    }
  };
  return <section aria-labelledby="join-title" className="rounded-xl glass-panel p-4 sm:p-5 flex flex-col gap-3">
      <h3 id="join-title" className="flex items-center gap-2 text-base font-semibold text-white">
        <Users className="w-5 h-5 shrink-0 text-brand-400" aria-hidden="true" />
        {offer.byName ? `${offer.byName} has added you to their family` : tr("Your family has added you")}
      </h3>
      <p className="text-sm text-slate-300">{tr("Join them to see and manage your family here.")}</p>
      <div>
        <Button variant="primary" onClick={join} isLoading={busy}>{tr("Join my family")}</Button>
      </div>
      {error && <p role="alert" className="text-sm text-danger-400">{tr(error)}</p>}
    </section>;
}