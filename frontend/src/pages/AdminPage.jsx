// src/pages/AdminPage.jsx — Administrator: who has which role, and the approval limit

import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchPeople, changeRole, saveDesignation, fetchSettings, saveSettings } from '../services/staffService';
import { Button } from '../components/common/Button';
import { SelectBox } from '../components/common/FormControls';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { formatAmount } from '../utils/applications';
import { ROLE_LABELS } from '../utils/roles';

const ROLE_OPTIONS = ['Member', 'Verifier', 'Committee', 'Trustee', 'Admin'];

const fieldCls =
  'h-11 px-3 rounded-lg bg-slate-900 border border-slate-700 text-base sm:text-sm text-slate-100' +
  ' placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:border-brand-500';

function RoleRow({ person, isYou, onChanged }) {
  const [role, setRole] = useState(person.Role);
  const [designation, setDesignation] = useState(person.Designation || '');
  const [busy, setBusy] = useState(false);
  const [designationBusy, setDesignationBusy] = useState(false);
  const [error, setError] = useState(null);
  const changed = role !== person.Role;
  const designationChanged = designation.trim() !== (person.Designation || '');

  const saveTitle = async () => {
    setDesignationBusy(true);
    setError(null);
    try {
      const res = await saveDesignation(person.MemberID, designation);
      onChanged(res.member, `${res.member.Name}’s designation was saved.`);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setDesignationBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await changeRole(person.MemberID, role);
      onChanged(res.member, `${res.member.Name} is now ${ROLE_LABELS[res.member.Role]}.`);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-100 truncate">
            {person.Name}{isYou && <span className="ml-2 text-xs font-normal text-slate-400">(you)</span>}
          </p>
          <p className="text-xs text-slate-400 truncate">{person.Email || 'No email'}</p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor={`role-${person.MemberID}`} className="sr-only">Role for {person.Name}</label>
          <SelectBox
            id={`role-${person.MemberID}`}
            value={role}
            disabled={isYou}
            onChange={(e) => setRole(e.target.value)}
            className={`${fieldCls} cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed`}
          >
            {ROLE_OPTIONS.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </SelectBox>
          {changed && <Button size="sm" variant="primary" onClick={save} isLoading={busy}>Save</Button>}
        </div>
      </div>
      {person.Role !== 'Member' && (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[14rem]">
            <label htmlFor={`designation-${person.MemberID}`} className="block text-xs text-slate-400 mb-1">
              Designation, shown to families (for example “Vice President, Education Committee”)
            </label>
            <input
              id={`designation-${person.MemberID}`}
              type="text"
              maxLength={100}
              value={designation}
              onChange={(e) => setDesignation(e.target.value)}
              className={`${fieldCls} w-full`}
            />
          </div>
          {designationChanged && <Button size="sm" variant="secondary" onClick={saveTitle} isLoading={designationBusy}>Save</Button>}
        </div>
      )}
      {error && <p role="alert" className="mt-1.5 text-sm text-danger-400">{error}</p>}
    </li>
  );
}

// How work is shared out (spec R72): days before a quiet application goes back to the shared list, and how many one person holds
const WORK_FIELDS = [
  { key: 'holdQuietDays', label: 'Quiet days before it goes back', unit: 'days', max: 30 },
  { key: 'holdMax', label: 'Most one person can hold', unit: 'applications', max: 50 },
];

function WorkSettings({ onSaved }) {
  const [values, setValues] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    fetchSettings()
      .then((s) => {
        if (ignore) return;
        const start = { holdQuietDays: String(s.holdQuietDays), holdMax: String(s.holdMax) };
        setValues(start);
        setSaved(start);
      })
      .catch(() => {});
    return () => { ignore = true; };
  }, []);

  if (!values) return null;
  const changed = WORK_FIELDS.some((f) => values[f.key] !== saved[f.key]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({ holdQuietDays: Number(values.holdQuietDays), holdMax: Number(values.holdMax) });
      const now = { holdQuietDays: String(res.settings.holdQuietDays), holdMax: String(res.settings.holdMax) };
      setValues(now);
      setSaved(now);
      onSaved(`Saved. Applications go back to the shared list after ${now.holdQuietDays} quiet days, and one person can hold ${now.holdMax}.`);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <h3 className="text-base font-semibold text-white">Sharing out the work</h3>
      <p className="mt-1 text-sm text-slate-400 max-w-2xl">
        One person works on an application at a time. If nobody works on it for the quiet days, it goes back to the shared list,
        and the person holding it gets an email the day before. These are starting values until the Mandal decides.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        {WORK_FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={f.key} className="block text-sm font-medium text-slate-200 mb-1.5">{f.label}</label>
            <div className="flex items-center gap-2">
              <input
                id={f.key}
                type="text"
                inputMode="numeric"
                value={values[f.key]}
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value.replace(/\D/g, '').slice(0, 2) }))}
                aria-describedby={`${f.key}-unit`}
                className={`${fieldCls} w-20 tabular-nums`}
              />
              <span id={`${f.key}-unit`} className="text-sm text-slate-400">{f.unit} (1 to {f.max})</span>
            </div>
          </div>
        ))}
        <Button variant="primary" onClick={save} isLoading={busy} disabled={!changed}>Save</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger-400">{error}</p>}
    </section>
  );
}

export function AdminPage() {
  const { user } = useAuth();
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState(null);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const [limit, setLimit] = useState('');
  const [savedLimit, setSavedLimit] = useState(null);
  const [limitBusy, setLimitBusy] = useState(false);
  const [limitError, setLimitError] = useState(null);

  useEffect(() => {
    let ignore = false;
    const timer = setTimeout(() => {
      fetchPeople(query)
        .then((list) => { if (!ignore) { setPeople(list); setError(null); } })
        .catch((err) => { if (!ignore) setError(err.message || 'We could not load the list.'); });
    }, query ? 300 : 0);
    return () => { ignore = true; clearTimeout(timer); };
  }, [query]);

  useEffect(() => {
    fetchSettings()
      .then((s) => {
        setSavedLimit(s.approvalThreshold);
        setLimit(s.approvalThreshold === null ? '' : String(s.approvalThreshold));
      })
      .catch(() => {});
  }, []);

  const saveLimit = async () => {
    setLimitBusy(true);
    setLimitError(null);
    try {
      const res = await saveSettings({ approvalThreshold: limit === '' ? null : Number(limit) });
      setSavedLimit(res.settings.approvalThreshold);
      setMessage(
        res.settings.approvalThreshold === null
          ? 'The approval limit is cleared. Every amount now goes to the Trustee / Treasurer.'
          : `The approval limit is now ${formatAmount(res.settings.approvalThreshold)}.`
      );
    } catch (err) {
      setLimitError(err.message || 'We could not save this.');
    } finally {
      setLimitBusy(false);
    }
  };

  return (
    <div className="w-full animate-fade-in">
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
          <p className="text-sm font-medium text-brand-300">{ROLE_LABELS[user?.Role]}</p>
          <h2 className="mt-1 text-3xl sm:text-4xl font-bold font-display tracking-tight text-white">Admin</h2>
          <p className="mt-2 text-sm text-slate-400 max-w-xl">Choose who works on applications, set the approval limit, and how work is shared out.</p>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {message && <Alert type="success" onDismiss={() => setMessage(null)}>{message}</Alert>}

        <section className="rounded-xl glass-panel p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">Approval limit</h3>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">
            The committee can approve amounts up to this limit on its own. Above it, the Trustee / Treasurer also has to approve.
            Until the Mandal decides, leave it empty: every amount then goes to the Trustee / Treasurer.
          </p>
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <div>
              <label htmlFor="limit" className="block text-sm font-medium text-slate-200 mb-1.5">Limit</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">₹</span>
                <input
                  id="limit"
                  type="text"
                  inputMode="numeric"
                  value={limit}
                  placeholder="Not set"
                  onChange={(e) => setLimit(e.target.value.replace(/\D/g, '').slice(0, 9))}
                  className={`${fieldCls} w-48 pl-7 tabular-nums`}
                />
              </div>
            </div>
            <Button variant="primary" onClick={saveLimit} isLoading={limitBusy} disabled={String(savedLimit ?? '') === limit}>
              Save limit
            </Button>
          </div>
          {limitError && <p role="alert" className="mt-2 text-sm text-danger-400">{limitError}</p>}
        </section>

        <WorkSettings onSaved={setMessage} />

        <section className="rounded-xl glass-panel p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">People and roles</h3>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">
            Everyone starts as a family member. Give a role to the people who check, review and approve applications.
            Someone has to have signed in once before they appear here.
          </p>

          <div className="mt-4">
            <label htmlFor="search" className="sr-only">Search by name or email</label>
            <input
              id="search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name or email"
              className={`${fieldCls} w-full sm:max-w-sm`}
            />
          </div>

          {error && <div className="mt-4"><Alert type="error">{error}</Alert></div>}
          {!people && !error && (
            <div className="py-10 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>
          )}
          {people?.length === 0 && <p className="mt-4 text-sm text-slate-400">Nobody matches that search.</p>}
          {people?.length > 0 && (
            <ul className="mt-4 divide-y divide-slate-800">
              {people.map((p) => (
                <RoleRow
                  key={`${p.MemberID}-${p.Role}-${p.Designation}`}
                  person={p}
                  isYou={p.MemberID === user?.MemberID}
                  onChanged={(updated, text) => {
                    setPeople((prev) => prev.map((x) => (x.MemberID === updated.MemberID ? updated : x)));
                    setMessage(text);
                  }}
                />
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
