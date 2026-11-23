// src/pages/AdminPage.jsx — Administrator: roles, limits, families' data requests, privacy settings and the activity log

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import {
  fetchPeople, changeRole, saveDesignation, fetchSettings, saveSettings,
  fetchPrivacyRequestsForAdmin, decidePrivacyRequest, fetchActivity, signOutMember,
} from '../services/staffService';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { SelectBox } from '../components/common/FormControls';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { formatAmount, formatDate } from '../utils/applications';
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
  const [signOutBusy, setSignOutBusy] = useState(false);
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

  // Ends every sign-in of this person, for example after a lost phone (spec P17)
  const signOut = async () => {
    setSignOutBusy(true);
    setError(null);
    try {
      const res = await signOutMember(person.MemberID);
      onChanged(person, res.message);
    } catch (err) {
      setError(err.message || 'We could not do this.');
    } finally {
      setSignOutBusy(false);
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
          {!isYou && <Button size="sm" variant="ghost" onClick={signOut} isLoading={signOutBusy}>Sign out everywhere</Button>}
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

// ── Days for each stage (spec R30) ─────────────────────────────
// An application waiting longer than this at a stage is marked "Overdue" in the queue. Empty means not set: the Mandal
// has not decided the days, so nothing is flagged.
const STAGE_FIELDS = [
  { key: '1', label: 'Document check' },
  { key: '2', label: 'Committee review' },
  { key: '3', label: 'Financial approval' },
  { key: '4', label: 'Disbursement' },
];
const daysOf = (all) => Object.fromEntries(STAGE_FIELDS.map((f) => [f.key, all?.[f.key] ? String(all[f.key]) : '']));

function StageDaysSettings({ onSaved }) {
  const [values, setValues] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    fetchSettings()
      .then((s) => { if (!ignore) { setValues(daysOf(s.stageDays)); setSaved(daysOf(s.stageDays)); } })
      .catch(() => {});
    return () => { ignore = true; };
  }, []);

  if (!values) return null;
  const changed = STAGE_FIELDS.some((f) => values[f.key] !== saved[f.key]);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({ stageDays: values });
      const now = daysOf(res.settings.stageDays);
      setValues(now);
      setSaved(now);
      const set = STAGE_FIELDS.filter((f) => now[f.key]);
      onSaved(set.length > 0
        ? `Saved. ${set.map((f) => `${f.label}: ${now[f.key]} days`).join(', ')}.`
        : 'Saved. No stage has a number of days, so nothing is marked overdue.');
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <h3 className="text-base font-semibold text-white">Days for each stage</h3>
      <p className="mt-1 text-sm text-slate-400 max-w-2xl">
        An application waiting longer than this at a stage is marked “Overdue” in the queue, and counted on the Overview.
        Counting starts when it reaches the stage. Leave a stage empty until the Mandal decides it.
      </p>
      <div className="mt-4 grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-3">
        {STAGE_FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`stage-${f.key}`} className="block text-sm font-medium text-slate-200 mb-1.5">{f.label}</label>
            <div className="flex items-center gap-2">
              <input
                id={`stage-${f.key}`}
                type="text"
                inputMode="numeric"
                value={values[f.key]}
                placeholder="Not set"
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value.replace(/\D/g, '').slice(0, 3) }))}
                aria-describedby={`stage-${f.key}-unit`}
                className={`${fieldCls} w-24 tabular-nums`}
              />
              <span id={`stage-${f.key}-unit`} className="text-sm text-slate-400">days</span>
            </div>
          </div>
        ))}
        <Button variant="primary" onClick={save} isLoading={busy} disabled={!changed} className="col-span-2 sm:col-span-1">Save days</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger-400">{error}</p>}
    </section>
  );
}

// ── The yearly budget (spec R32) ───────────────────────────────
// One amount for scholarships and one for loans, for this academic year or the next. Empty means not set: there is no
// default, because the Mandal has not decided the amounts.
const BUDGET_FIELDS = [
  { key: 'scholarship', label: 'Scholarships' },
  { key: 'loan', label: 'Loans' },
];
const amountText = (v) => (v === undefined || v === null ? '' : String(v));

function BudgetSettings({ onSaved }) {
  const [years, setYears] = useState(null);
  const [amounts, setAmounts] = useState({});
  const [year, setYear] = useState('');
  const [values, setValues] = useState({ scholarship: '', loan: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const show = (all, y) => setValues({ scholarship: amountText(all[y]?.scholarship), loan: amountText(all[y]?.loan) });

  useEffect(() => {
    let ignore = false;
    fetchSettings()
      .then((s) => {
        if (ignore) return;
        setYears(s.budget.years);
        setAmounts(s.budget.amounts);
        setYear(s.budget.years[0]);
        show(s.budget.amounts, s.budget.years[0]);
      })
      .catch(() => {});
    return () => { ignore = true; };
  }, []);

  if (!years) return null;
  const changed = BUDGET_FIELDS.some((f) => values[f.key] !== amountText(amounts[year]?.[f.key]));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({ budget: { year, scholarship: values.scholarship, loan: values.loan } });
      const saved = res.settings.budget.amounts;
      setAmounts(saved);
      show(saved, year);
      const set = saved[year];
      onSaved(
        set
          ? `The ${year} budget is saved: scholarships ${formatAmount(set.scholarship) || 'not set'}, loans ${formatAmount(set.loan) || 'not set'}.`
          : `The ${year} budget is cleared.`
      );
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <h3 className="text-base font-semibold text-white">Yearly budget</h3>
      <p className="mt-1 text-sm text-slate-400 max-w-2xl">
        How much the Mandal can give this academic year (June to May). The Trustee / Treasurer and you see what is left on the
        Overview. Whoever gives the final approval is warned when an amount goes over what is left, but can still approve it.
        Leave an amount empty until the Mandal decides it.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="budget-year" className="block text-sm font-medium text-slate-200 mb-1.5">Academic year</label>
          <select
            id="budget-year"
            value={year}
            onChange={(e) => { setYear(e.target.value); show(amounts, e.target.value); setError(null); }}
            className={`${fieldCls} w-32`}
          >
            {years.map((y) => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        {BUDGET_FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`budget-${f.key}`} className="block text-sm font-medium text-slate-200 mb-1.5">{f.label}</label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">₹</span>
              <input
                id={`budget-${f.key}`}
                type="text"
                inputMode="numeric"
                value={values[f.key]}
                placeholder="Not set"
                onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                className={`${fieldCls} w-44 pl-7 tabular-nums`}
              />
            </div>
          </div>
        ))}
        <Button variant="primary" onClick={save} isLoading={busy} disabled={!changed}>Save budget</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-danger-400">{error}</p>}
    </section>
  );
}

// ── Privacy settings (spec P13, P18) ───────────────────────────
const STAFF_ROLES = ['Verifier', 'Committee', 'Trustee', 'Admin'];

function PrivacySettings({ onSaved }) {
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [roles, setRoles] = useState(null);
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    fetchSettings()
      .then((s) => {
        setName(s.privacyContact?.name || '');
        setContact(s.privacyContact?.contact || '');
        setRoles(s.documentRoles || STAFF_ROLES);
      })
      .catch(() => setRoles(STAFF_ROLES));
  }, []);

  const saveContact = async () => {
    setBusy('contact');
    setError(null);
    try {
      const res = await saveSettings({ privacyContact: { name, contact } });
      onSaved(res.settings.privacyContact ? `Families now see ${res.settings.privacyContact.name} as the privacy contact.` : 'The privacy contact is cleared. Families are told to contact the Mandal office.');
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(null);
    }
  };
  const saveRoles = async () => {
    setBusy('roles');
    setError(null);
    try {
      const res = await saveSettings({ documentRoles: roles });
      setRoles(res.settings.documentRoles);
      onSaved(res.settings.documentRoles.length ? `Documents can now be opened by: ${res.settings.documentRoles.map((r) => ROLE_LABELS[r]).join(', ')}.` : 'No staff role can open documents now.');
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(null);
    }
  };

  if (!roles) return null;
  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <h3 className="text-base font-semibold text-white">Privacy</h3>
      <p className="mt-1 text-sm text-slate-400 max-w-2xl">
        The person who answers families’ questions about their data. Families see this name and contact with their data.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[12rem]">
          <label htmlFor="privacy-name" className="block text-sm font-medium text-slate-200 mb-1.5">Name</label>
          <input id="privacy-name" type="text" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={`${fieldCls} w-full`} />
        </div>
        <div className="flex-1 min-w-[12rem]">
          <label htmlFor="privacy-contact" className="block text-sm font-medium text-slate-200 mb-1.5">Phone or email</label>
          <input id="privacy-contact" type="text" maxLength={150} value={contact} onChange={(e) => setContact(e.target.value)} className={`${fieldCls} w-full`} />
        </div>
        <Button variant="primary" onClick={saveContact} isLoading={busy === 'contact'}>Save contact</Button>
      </div>

      <fieldset className="mt-6">
        <legend className="text-sm font-medium text-slate-200">Who may open uploaded documents</legend>
        <p className="mt-1 text-sm text-slate-400 max-w-2xl">Until the Mandal decides, every staff role may. Each opening is recorded.</p>
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
          {STAFF_ROLES.map((r) => (
            <label key={r} className="flex items-center gap-2 text-sm text-slate-200 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={roles.includes(r)}
                onChange={(e) => setRoles((prev) => (e.target.checked ? [...prev, r] : prev.filter((x) => x !== r)))}
                className="w-4 h-4 rounded accent-brand-600 cursor-pointer"
              />
              {ROLE_LABELS[r]}
            </label>
          ))}
        </div>
        <div className="mt-3"><Button variant="secondary" onClick={saveRoles} isLoading={busy === 'roles'}>Save who may open documents</Button></div>
      </fieldset>
      {error && <p role="alert" className="mt-2 text-sm text-danger-400">{error}</p>}
    </section>
  );
}

// ── Families' requests about their data (spec P11, P12, P14) ───
const KIND_LABEL = { correction: 'Correct something', erasure: 'Delete our data', complaint: 'Complaint' };

function RequestRow({ request, onDecided }) {
  const [mode, setMode] = useState(null); // 'done' | 'not done'
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const decide = async () => {
    setBusy(true);
    setError(null);
    try {
      await decidePrivacyRequest(request.RequestID, mode, reply);
      onDecided(mode === 'done' && request.Kind === 'erasure' ? `Family ${request.FamilyID}’s data was deleted.` : 'The request was answered. The family can read your reply.');
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-medium text-slate-100">{KIND_LABEL[request.Kind] || request.Kind}</span>
        <Badge variant={request.Kind === 'erasure' ? 'warning' : 'brand'} size="sm">Family {request.FamilyID}</Badge>
        {request.AppUID && <span className="text-xs text-slate-400">About {request.AppUID}</span>}
        <span className="text-xs text-slate-500">{formatDate(request.At)}, by {request.ByName}</span>
      </div>
      <p className="mt-1 text-sm text-slate-300 break-words">{request.Text}</p>
      {request.Status !== 'Open' ? (
        <p className="mt-1 text-sm text-slate-400">{request.Status}{request.Reply ? `: ${request.Reply}` : ''}{request.DecidedByName ? ` (${request.DecidedByName})` : ''}</p>
      ) : request.OwnFamily ? (
        <p className="mt-2 text-sm text-slate-400">This is your own family’s request, so another Administrator must answer it.</p>
      ) : (
        <div className="mt-3 flex flex-col gap-3">
          {request.Kind === 'erasure' && mode === 'done' && (
            <Alert type="warning">
              This deletes the family’s people, home address, sign-in accounts, documents and every application that was not paid. It cannot be undone.
            </Alert>
          )}
          {mode && (
            <div>
              <label htmlFor={`reply-${request.RequestID}`} className="block text-sm font-medium text-slate-200 mb-1.5">
                Reply to the family {mode === 'done' && <span className="font-normal text-slate-500">(optional)</span>}
              </label>
              <textarea id={`reply-${request.RequestID}`} rows={2} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} className={`${fieldCls} w-full !h-auto py-2`} />
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {!mode ? (
              <>
                <Button size="sm" variant="primary" onClick={() => setMode('done')}>{request.Kind === 'erasure' ? 'Delete the data' : 'Mark as done'}</Button>
                <Button size="sm" variant="secondary" onClick={() => setMode('not done')}>Not done</Button>
              </>
            ) : (
              <>
                <Button size="sm" variant={mode === 'done' && request.Kind === 'erasure' ? 'danger' : 'primary'} onClick={decide} isLoading={busy}>
                  {mode === 'done' ? (request.Kind === 'erasure' ? 'Yes, delete it' : 'Save as done') : 'Save as not done'}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setMode(null); setReply(''); setError(null); }} disabled={busy}>Cancel</Button>
              </>
            )}
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-1.5 text-sm text-danger-400">{error}</p>}
    </li>
  );
}

function PrivacyRequests({ onDecided }) {
  const [status, setStatus] = useState('Open');
  const [requests, setRequests] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => {
    setRequests(null);
    fetchPrivacyRequestsForAdmin(status)
      .then((list) => { setRequests(list); setError(null); })
      .catch((err) => setError(err.message || 'We could not load the requests.'));
  }, [status]);
  useEffect(() => { load(); }, [load]);

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white">Families’ requests about their data</h3>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">Corrections, deleting a family’s data, and complaints. Each answer is recorded.</p>
        </div>
        <div>
          <label htmlFor="request-status" className="sr-only">Show</label>
          <SelectBox id="request-status" value={status} onChange={(e) => setStatus(e.target.value)} className={`${fieldCls} cursor-pointer`}>
            <option value="Open">Waiting</option>
            <option value="Done">Done</option>
            <option value="Not done">Not done</option>
          </SelectBox>
        </div>
      </div>
      {error && <div className="mt-4"><Alert type="error">{error}</Alert></div>}
      {!requests && !error && <div className="py-8 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
      {requests?.length === 0 && <p className="mt-4 text-sm text-slate-400">Nothing here.</p>}
      {requests?.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-800">
          {requests.map((r) => <RequestRow key={`${r.RequestID}-${r.Status}`} request={r} onDecided={(text) => { onDecided(text); load(); }} />)}
        </ul>
      )}
    </section>
  );
}

// ── Activity log (spec P16) ────────────────────────────────────
function ActivityLog() {
  const [action, setAction] = useState('');
  const [entries, setEntries] = useState(null);
  const [actions, setActions] = useState([]);
  const [more, setMore] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    setEntries(null);
    fetchActivity({ action })
      .then((res) => { if (!ignore) { setEntries(res.entries); setActions(res.actions || []); setMore(res.entries.length === 50); } })
      .catch((err) => { if (!ignore) setError(err.message || 'We could not load the activity log.'); });
    return () => { ignore = true; };
  }, [action]);

  const loadMore = async () => {
    try {
      const res = await fetchActivity({ action, before: entries[entries.length - 1].At });
      setEntries((prev) => [...prev, ...res.entries]);
      setMore(res.entries.length === 50);
    } catch (err) {
      setError(err.message || 'We could not load more.');
    }
  };

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-white">Activity log</h3>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">Who did what, newest first. Nothing here can be changed or deleted, and it is kept for at least one year.</p>
        </div>
        <div>
          <label htmlFor="activity-action" className="sr-only">Show only</label>
          <SelectBox id="activity-action" value={action} onChange={(e) => setAction(e.target.value)} className={`${fieldCls} cursor-pointer`}>
            <option value="">Everything</option>
            {actions.map((a) => <option key={a} value={a}>{a}</option>)}
          </SelectBox>
        </div>
      </div>
      {error && <div className="mt-4"><Alert type="error">{error}</Alert></div>}
      {!entries && !error && <div className="py-8 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
      {entries?.length === 0 && <p className="mt-4 text-sm text-slate-400">Nothing recorded yet.</p>}
      {entries?.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-800 text-sm">
          {entries.map((e, i) => (
            <li key={`${e.At}-${i}`} className="py-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="text-slate-500 tabular-nums">{formatDate(e.At)} {new Date(e.At).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</span>
              <span className="font-medium text-slate-100">{e.ByName || `#${e.ByMemberID}`}</span>
              <span className="text-slate-300">{e.Action}</span>
              {e.Target && <span className="text-slate-400 break-all">{e.Target}</span>}
            </li>
          ))}
        </ul>
      )}
      {more && <div className="mt-3"><Button size="sm" variant="secondary" onClick={loadMore}>Show older</Button></div>}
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
          <p className="mt-2 text-sm text-slate-400 max-w-xl">Choose who works on applications, set the limits, answer families’ requests about their data, and read the activity log.</p>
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

        <BudgetSettings onSaved={setMessage} />

        <StageDaysSettings onSaved={setMessage} />

        <WorkSettings onSaved={setMessage} />

        <PrivacyRequests onDecided={setMessage} />

        <PrivacySettings onSaved={setMessage} />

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

        <ActivityLog />
      </div>
    </div>
  );
}
