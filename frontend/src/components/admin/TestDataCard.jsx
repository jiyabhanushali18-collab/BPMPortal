import { useTr } from "../../i18n";
// src/components/admin/TestDataCard.jsx — Rebuild or remove the test accounts (Administrator).
// Shown only on a development setup (test sign-in on, never production): anywhere else the server answers "not found"
// and this shows nothing. It only touches the made-up accounts and families (DEMO-…), never real data.

import { useCallback, useEffect, useState } from 'react';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { fetchTestDataStatus, runTestData } from '../../services/staffService';
import { FlaskConical } from 'lucide-react';
const POLL_MS = 3000;
export function TestDataCard() {
  const tr = useTr();
  const [info, setInfo] = useState(null); // null = not a development setup, or still finding out
  const [ask, setAsk] = useState(null); // 'rebuild' | 'remove' while waiting for "Yes, do it"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const load = useCallback(() => fetchTestDataStatus().then(d => {
    setInfo(d);
    return d;
  }).catch(() => null), []);
  useEffect(() => {
    load();
  }, [load]);

  // While it works, ask every few seconds
  const working = info?.state === 'running';
  useEffect(() => {
    if (!working) return undefined;
    const timer = setInterval(load, POLL_MS);
    return () => clearInterval(timer);
  }, [working, load]);
  if (!info) return null;
  const go = async () => {
    const action = ask;
    setAsk(null);
    setError(null);
    setBusy(true);
    try {
      await runTestData(action);
      await load();
    } catch (err) {
      setError(err.message || 'We could not start this. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel p-4 sm:p-5 flex flex-col gap-3" aria-labelledby="testdata-title">
      <h2 id="testdata-title" className="flex items-center gap-2 text-base font-semibold text-white">
        <FlaskConical className="w-5 h-5 shrink-0 text-brand-400" aria-hidden="true" />{tr("Test data")}{" "}</h2>
      <p className="text-sm text-slate-300">{tr("This is a test setup. You can rebuild the made-up accounts and families, or remove them. Real families and accounts are never touched. Rebuilding starts every test account over, and sets the approval limit to ₹50,000 (your old value comes back when you remove them).")}{" "}</p>

      {working && <Alert type="info">{info.action === 'remove' ? tr("Removing") : tr("Rebuilding")}{" "}{tr("the test accounts… this can take a minute.")}</Alert>}
      {info.state === 'done' && <Alert type="success">{tr(info.message)}</Alert>}
      {info.state === 'error' && <Alert type="error">{tr("It did not finish:")}{" "}{tr(info.message)}</Alert>}
      {error && <Alert type="error">{tr(error)}</Alert>}

      {ask ? <div role="group" aria-label={tr("Are you sure?")} className="rounded-lg border border-warning-800/60 bg-warning-950/30 p-3 flex flex-col gap-2">
          <p className="text-sm text-warning-200">
            {ask === 'remove' ? tr("Remove every test account and family? Real data stays.") : tr("Rebuild the test accounts? Everyone who is testing as one will start over.")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant={ask === 'remove' ? 'danger' : 'primary'} onClick={go}>{tr("Yes,")}{" "}{ask === 'remove' ? tr("remove them") : tr("rebuild them")}</Button>
            <Button variant="ghost" onClick={() => setAsk(null)}>{tr("No, go back")}</Button>
          </div>
        </div> : <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => setAsk('rebuild')} disabled={busy || working}>{tr("Rebuild test accounts")}</Button>
          <Button variant="ghost" onClick={() => setAsk('remove')} disabled={busy || working || !info.hasAccounts}>{tr("Remove test accounts")}</Button>
        </div>}
    </section>;
}