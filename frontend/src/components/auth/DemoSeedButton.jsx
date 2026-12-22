import { useTr } from "../../i18n";
// src/components/auth/DemoSeedButton.jsx — "Create test accounts", on the sign-in page of a development setup that
// has none yet. It can wipe nothing: the server allows it only while no test account exists.

import { useEffect, useState } from 'react';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { createDemoAccounts, fetchDemoSeedStatus } from '../../services/authService';
import { FlaskConical } from 'lucide-react';
const POLL_MS = 3000;
export function DemoSeedButton({
  onCreated
}) {
  const tr = useTr();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState(null);

  // Opened while it is already working (a refresh): carry on showing it
  useEffect(() => {
    fetchDemoSeedStatus().then(st => {
      if (st.state === 'running') setRunning(true);
    }).catch(() => {});
  }, []);

  // While it works, ask every few seconds, and tell the page when it is done
  useEffect(() => {
    if (!running) return undefined;
    const timer = setInterval(async () => {
      try {
        const {
          state
        } = await fetchDemoSeedStatus();
        if (state === 'done') {
          setRunning(false);
          onCreated?.();
        } else if (state === 'error') {
          setRunning(false);
          setError('The test accounts could not be created. Please ask an Administrator to look at the server log.');
        }
      } catch {/* try again on the next tick */}
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [running, onCreated]);
  const create = async () => {
    setError(null);
    setRunning(true);
    try {
      await createDemoAccounts();
    } catch (err) {
      setRunning(false);
      setError(err.message || 'We could not start this. Please try again.');
    }
  };
  return <section className="rounded-lg border border-dashed border-slate-700 p-4" aria-labelledby="demo-seed-title">
      <div className="flex items-center gap-2">
        <FlaskConical className="w-4 h-4 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
        <h3 id="demo-seed-title" className="text-sm font-semibold text-white">{tr("Test accounts")}</h3>
      </div>
      <p className="mt-1 text-xs text-slate-400">{tr("There are no test accounts yet. Create them to try every role without Google. This only adds made-up accounts and families.")}{" "}</p>
      <div className="mt-3">
        <Button variant="secondary" onClick={create} isLoading={running} disabled={running}>
          {running ? tr("Creating… this can take a minute") : tr("Create test accounts")}
        </Button>
      </div>
      {error && <div className="mt-3"><Alert type="error">{tr(error)}</Alert></div>}
    </section>;
}