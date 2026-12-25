import { useTr, i18nT } from "../i18n";
// src/pages/HelperFamiliesPage.jsx — A Registration helper's families (spec §4.7): the ones they entered for families
// who cannot register themselves, newest first. Start a new one, or open one to carry on. A family that has signed in
// and joined, or that the Verifier accepted, can no longer be opened: it is the family's own now.

import { useCallback, useEffect, useState } from 'react';
import { UserPlus } from 'lucide-react';
import { PageHeader } from '../components/layout/PageHeader';
import { Alert } from '../components/common/Alert';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Spinner } from '../components/common/Spinner';
import { fetchHelperFamilies } from '../services/helperService';
import { formatDate } from '../utils/applications';

// Where each family stands, in words, with a badge (never colour alone)
function standing(f) {
  if (f.TakenOver) return { label: 'Taken over by the family', variant: 'success' };
  if (f.Status === 'Accepted') return { label: 'Accepted', variant: 'success' };
  if (f.Status === 'Pending') return { label: 'With the Verifier', variant: 'info' };
  if (f.Status === 'Not accepted') return { label: 'Not accepted', variant: 'danger' };
  return { label: 'Not sent yet', variant: 'default' };
}

export function HelperFamiliesPage({ onStart, onOpen }) {
  const tr = useTr();
  const [families, setFamilies] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null); // 'new' or the family being opened

  const load = useCallback(() => {
    setError(null);
    fetchHelperFamilies().then(setFamilies).catch((err) => {
      setFamilies([]);
      setError(err.message || i18nT('We could not load your families.'));
    });
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (key, action) => {
    setBusy(key);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err.message || i18nT('That did not work. Please try again.'));
      load();
    } finally {
      setBusy(null);
    }
  };

  return <div className="w-full">
      <PageHeader title={tr("Families you entered")} description={tr("Enter a family for people who cannot do it themselves. They take it over when they first sign in with the email you verified.")} actions={<Button variant="primary" icon={UserPlus} isLoading={busy === 'new'} disabled={Boolean(busy)} onClick={() => run('new', onStart)}>{tr("Start a new family")}</Button>} />

      <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-6 flex flex-col gap-4">
        {error && <Alert type="error">{tr(error)}</Alert>}
        {families === null ? <div className="py-16 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>
          : families.length === 0 ? <div className="rounded-xl glass-panel px-5 py-8">
              <p className="text-base font-medium text-white">{tr("No families yet")}</p>
              <p className="mt-1 text-sm text-slate-400 max-w-md">{tr("Start a new family, then fill in the home address and each person, as the family tells you.")}</p>
            </div>
          : <ul className="rounded-xl glass-panel divide-y divide-slate-800 overflow-hidden">
              {families.map((f) => {
              const s = standing(f);
              const name = f.Name || i18nT('Nobody added yet');
              return <li key={f.FamilyID} className="px-4 sm:px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="min-w-0 basis-full sm:basis-0 sm:flex-1">
                      <p className="text-sm font-medium text-white truncate">{name}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {f.People}{" "}{f.People === 1 ? tr("person") : tr("people")}
                        {f.EnteredAt && <> · {tr("Started {{date}}", { date: formatDate(f.EnteredAt) })}</>}
                        {f.Reason && <> · {tr("Reason")}: {f.Reason}</>}
                      </p>
                    </div>
                    <Badge variant={s.variant} size="sm">{tr(s.label)}</Badge>
                    {f.CanOpen ? <Button variant={f.IsOpen ? 'primary' : 'secondary'} size="sm" isLoading={busy === f.FamilyID} disabled={Boolean(busy)} onClick={() => run(f.FamilyID, () => onOpen(f.FamilyID))} className="whitespace-nowrap" aria-label={`${tr("Open")} ${name}`}>
                        {f.IsOpen ? tr("Carry on") : tr("Open")}
                      </Button> : <span className="text-xs text-slate-500">{tr("The family’s own now")}</span>}
                  </li>;
            })}
            </ul>}
      </div>
    </div>;
}
