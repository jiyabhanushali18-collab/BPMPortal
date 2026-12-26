import { useTranslation } from "react-i18next";
import { i18nT, useTr } from "../i18n";
// src/pages/AdminPage.jsx — Administrator: roles, limits, families' data requests and privacy settings (the activity log has its own page)

import { TestDataCard } from '../components/admin/TestDataCard';
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useAuth } from '../hooks/useAuth';
import { Link, NavLink, Navigate, useParams } from 'react-router-dom';
import { ChevronRight, ChevronLeft, PencilLine, Trash2, MessageSquareWarning, Download } from 'lucide-react';
import { Pager } from './ActivityLogPage';
import { SortHeader } from '../components/common/SortHeader';
import { fetchPeople, changeRole, saveDesignation, fetchSettings, saveSettings, fetchOverview, fetchAdminPayments, downloadPayments, downloadApplications, downloadFamilies, downloadHelperFamilies, downloadBackup, fetchPrivacyRequestsForAdmin, decidePrivacyRequest, signOutMember } from '../services/staffService';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { SelectBox } from '../components/common/FormControls';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { formatAmount, formatDate } from '../utils/applications';
import { ROLE_LABELS, ASSIGNABLE_ROLES, STAFF_ROLES, isStaffRole, isHelperRole } from '../utils/roles';
import { PageHeader } from '../components/layout/PageHeader';
const ROLE_OPTIONS = ASSIGNABLE_ROLES;
const fieldCls = 'h-11 px-3 rounded-lg bg-slate-900 border border-slate-700 text-base sm:text-sm text-slate-100' + ' placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:border-brand-500';
const ROLE_TAG = {
  Admin: 'admin',
  Verifier: 'default',
  Committee: 'brand',
  'Education Committee Member': 'brand',
  'Account Committee Member': 'brand',
  Trustee: 'approver',
  'Education Trustee': 'approver',
  'Account Trustee': 'approver'
};
const isStaffRoleName = isStaffRole;

// One part of the person panel: a title, a line about it, and its control
function Part({
  title,
  about,
  children
}) {
  const tr = useTr();
  return <section className="py-4 first:pt-0 last:pb-0">
      <h4 className="text-sm font-medium text-white">{tr(title)}</h4>
      {about && <p className="mt-0.5 text-sm text-slate-400">{tr(about)}</p>}
      <div className="mt-3">{children}</div>
    </section>;
}

// bare: no header of its own, for a page that already shows who the person is (Admin → Users → a person)
export function PersonDetail({
  person,
  isYou,
  onChanged,
  onBack,
  bare = false
}) {
  const tr = useTr();
  const [role, setRole] = useState(person.Role);
  const [designation, setDesignation] = useState(person.Designation || '');
  const [busy, setBusy] = useState(null); // 'role' | 'title' | 'signout'
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [error, setError] = useState(null);
  const staff = isStaffRoleName(person.Role);
  useEffect(() => {
    setRole(person.Role);
    setDesignation(person.Designation || '');
    setConfirmSignOut(false);
    setError(null);
  }, [person.MemberID, person.Role, person.Designation]);
  const run = async (what, action) => {
    setBusy(what);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(null);
    }
  };
  const saveRole = () => run('role', async () => {
    const res = await changeRole(person.MemberID, role);
    onChanged(res.member, `${res.member.Name} is now ${ROLE_LABELS[res.member.Role]}.`);
  });
  const saveTitle = () => run('title', async () => {
    const res = await saveDesignation(person.MemberID, designation);
    onChanged(res.member, `${res.member.Name}’s title was saved.`);
  });
  const signOut = () => run('signout', async () => {
    const res = await signOutMember(person.MemberID);
    setConfirmSignOut(false);
    onChanged(person, res.message);
  });
  return <article className="rounded-xl glass-panel" aria-labelledby="person-title">
      {bare ? <h2 id="person-title" className="px-5 pt-4 card-title">{tr("Role and access")}</h2> : <header className="px-5 py-4 border-b border-slate-800">
        <button type="button" onClick={onBack} className="lg:hidden mb-2 -ml-1 inline-flex items-center gap-1 rounded text-sm text-slate-400 hover:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
          <ChevronLeft className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />{" "}{tr("Everyone")}{" "}</button>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 id="person-title" className="card-title">
            {person.Name}{isYou && <span className="ml-2 text-xs font-normal text-slate-500">{tr("You")}</span>}
          </h3>
          <Badge variant={ROLE_TAG[person.Role] || 'default'} size="sm">{tr(ROLE_LABELS[person.Role] || 'Family member')}</Badge>
        </div>
        <dl className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <div className="flex gap-1.5 min-w-0"><dt className="text-slate-500">{tr("Email")}</dt><dd className="text-slate-200 truncate">{person.Email || tr("None")}</dd></div>
          <div className="flex gap-1.5"><dt className="text-slate-500">{tr("Family")}</dt><dd className="font-mono text-xs leading-5 text-slate-200">{person.FamilyID || '—'}</dd></div>
        </dl>
      </header>}

      <div className="px-5 py-4 divide-y divide-slate-800">
        <Part title={tr("Role")} about={isYou ? 'You cannot change your own role. Another Administrator can.' : 'Only staff roles can open the Review queue. Everyone starts as a family member.'}>
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="person-role" className="sr-only">{tr("Role for")}{" "}{person.Name}</label>
            <SelectBox id="person-role" value={role} disabled={isYou} onChange={e => setRole(e.target.value)} className={`${fieldCls} !h-9 w-56 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed`}>
              {ROLE_OPTIONS.map(r => <option key={r} value={r}>{tr(ROLE_LABELS[r])}</option>)}
            </SelectBox>
            {role !== person.Role && <>
                <Button size="sm" variant="primary" onClick={saveRole} isLoading={busy === 'role'}>{tr("Save role")}</Button>
                <Button size="sm" variant="ghost" onClick={() => setRole(person.Role)} disabled={busy === 'role'}>{tr("Cancel")}</Button>
              </>}
          </div>
          {role === 'Admin' && person.Role !== 'Admin' && <p className="mt-2 text-sm text-warning-300">{tr("An Administrator can give roles, change every setting and delete a family’s data.")}</p>}
        </Part>

        {staff && <Part title={tr("Title shown to families")} about="Families see this with the name, when they open who decided on their application.">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="person-title-input" className="sr-only">{tr("Title shown to families")}</label>
              <input id="person-title-input" type="text" maxLength={100} value={designation} placeholder={tr("For example: Vice President, Education Committee")} onChange={e => setDesignation(e.target.value)} className={`${fieldCls} !h-9 flex-1 min-w-[14rem] max-w-md`} />
              {designation.trim() !== (person.Designation || '') && <Button size="sm" variant="secondary" onClick={saveTitle} isLoading={busy === 'title'}>{tr("Save title")}</Button>}
            </div>
          </Part>}

        {!isYou && <Part title={tr("Sign out on every device")} about="For example after a lost phone. Their next visit asks them to sign in again.">
            {!confirmSignOut ? <Button size="sm" variant="secondary" onClick={() => setConfirmSignOut(true)}>{tr("Sign out everywhere…")}</Button> : <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-slate-300">{tr("Sign")}{" "}{person.Name}{" "}{tr("out on every device?")}</span>
                <Button size="sm" variant="danger" onClick={signOut} isLoading={busy === 'signout'}>{tr("Yes, sign out")}</Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmSignOut(false)} disabled={busy === 'signout'}>{tr("Cancel")}</Button>
              </div>}
          </Part>}

        {error && <p role="alert" className="pt-3 text-sm text-danger-400">{tr(error)}</p>}
      </div>
    </article>;
}
const PEOPLE_TABS = [{
  id: 'staff',
  label: 'Staff'
}, {
  id: 'family',
  label: 'Families'
}];
function PeopleSection({
  meId,
  onChanged
}) {
  const tr = useTr();
  const [kind, setKind] = useState('staff');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null); // { members, matching, counts, page, pages }
  const [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [showDetail, setShowDetail] = useState(false);
  useEffect(() => {
    let ignore = false;
    const timer = setTimeout(() => {
      fetchPeople(query, kind, page).then(res => {
        if (!ignore) {
          setData(res);
          setError(null);
        }
      }).catch(err => {
        if (!ignore) setError(err.message || 'We could not load the list.');
      });
    }, query ? 300 : 0);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [query, kind, page]);
  const people = data?.members || [];
  const selected = people.find(x => x.MemberID === selectedId) || people[0] || null;
  const changed = (updated, text) => {
    // A role change can move someone between Staff and Families: keep them on screen until the next load
    setData(prev => ({
      ...prev,
      members: prev.members.map(x => x.MemberID === updated.MemberID ? updated : x)
    }));
    onChanged(text);
  };
  return <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label={tr("People")} className="segments self-start">
          {PEOPLE_TABS.map(t => <button key={t.id} type="button" role="tab" aria-selected={kind === t.id} onClick={() => {
          setKind(t.id);
          setPage(1);
          setSelectedId(null);
          setShowDetail(false);
          onChanged(null);
        }} className="segment">
              {i18nT(t.label)} <span className="ml-0.5 tabular-nums text-slate-500">{data?.counts ? data.counts[t.id] : ''}</span>
            </button>)}
        </div>
        <div className="w-full sm:w-72">
          <label htmlFor="search" className="sr-only">{tr("Search by name, email or family ID")}</label>
          <input id="search" type="search" value={query} onChange={e => {
          setQuery(e.target.value);
          setPage(1);
          setSelectedId(null);
          onChanged(null);
        }} placeholder={tr("Name, email or family ID")} className={`${fieldCls} !h-9 w-full`} />
        </div>
      </div>

      {error && <Alert type="error">{tr(error)}</Alert>}
      {!data && !error && <div className="py-10 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
      {data && people.length === 0 && <p className="rounded-xl glass-panel px-5 py-10 text-center text-sm text-slate-400">
          {query ? tr("Nobody matches that search.") : kind === 'staff' ? tr("Nobody has a staff role yet.") : tr("No family has signed in yet.")}
        </p>}

      {people.length > 0 && <div className="grid grid-cols-1 lg:grid-cols-[19rem_minmax(0,1fr)] gap-4 items-start">
          <div className={`rounded-xl glass-panel p-1.5 lg:sticky lg:top-4 ${showDetail ? 'hidden lg:block' : ''}`}>
            <ul className="flex flex-col gap-0.5" aria-label={kind === 'staff' ? tr("Staff") : tr("Families")}>
              {people.map(x => {
            const isOpen = selected?.MemberID === x.MemberID;
            return <li key={x.MemberID}>
                    <button type="button" onClick={() => {
                if (x.MemberID !== selected?.MemberID) onChanged(null);
                setSelectedId(x.MemberID);
                setShowDetail(true);
              }} aria-current={isOpen ? 'true' : undefined} className={`w-full text-left rounded-lg px-3 py-2.5 cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${isOpen ? 'row-on' : 'hover:bg-slate-800/50'}`}>
                      <span className="flex items-center justify-between gap-3">
                        <span className={`truncate text-sm ${isOpen ? 'font-medium text-white' : 'text-slate-200'}`}>
                          {x.Name}{x.MemberID === meId && <span className="ml-1.5 text-xs font-normal text-slate-500">{i18nT("You")}</span>}
                        </span>
                        {isStaffRoleName(x.Role) || isHelperRole(x.Role) ? <Badge variant={ROLE_TAG[x.Role] || 'default'} size="sm">{tr(ROLE_LABELS[x.Role])}</Badge> : x.FamilyID && <span className="shrink-0 font-mono text-xs text-slate-500" title={i18nT("Family ID")}>{x.FamilyID}</span>}
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-slate-500">{x.Email || tr("No email")}</span>
                    </button>
                  </li>;
          })}
            </ul>
            {data.pages > 1 && <div className="mt-1 px-2 pt-2 pb-1 border-t border-slate-800 flex items-center justify-between gap-2">
                <span className="text-xs text-slate-500 tabular-nums">
                  <span className="text-slate-300">{(data.page - 1) * 10 + 1}–{(data.page - 1) * 10 + people.length}</span>{" "}{tr("of")}{" "}{data.matching}
                </span>
                <span className="flex items-center gap-1">
                  <Button size="sm" variant="ghost" icon={ChevronLeft} aria-label={tr("Earlier page")} disabled={data.page <= 1} onClick={() => {
              setPage(data.page - 1);
              setSelectedId(null);
            }} className="!px-2" />
                  <span className="text-xs text-slate-500 tabular-nums px-1">{data.page} / {data.pages}</span>
                  <Button size="sm" variant="ghost" icon={ChevronRight} aria-label={tr("Next page")} disabled={data.page >= data.pages} onClick={() => {
              setPage(data.page + 1);
              setSelectedId(null);
            }} className="!px-2" />
                </span>
              </div>}
          </div>

          {selected && <div className={showDetail ? '' : 'hidden lg:block'}>
              <PersonDetail key={selected.MemberID} person={selected} isYou={selected.MemberID === meId} onChanged={changed} onBack={() => setShowDetail(false)} />
            </div>}
        </div>}
    </div>;
}

// How work is shared out (spec R72): days before a quiet application goes back to the shared list, and how many one person holds
const WORK_FIELDS = [{
  key: 'holdQuietDays',
  label: 'Quiet days before it goes back',
  unit: 'days',
  max: 30,
  about: 'If the person holding it does nothing for this long, it goes back to the shared list. They get an email the day before.'
}, {
  key: 'holdMax',
  label: 'Most one person can hold',
  unit: 'apps',
  max: 50,
  about: 'How many applications one person can be working on at once.'
}];
function WorkSettings({
  onSaved
}) {
  const tr = useTr();
  const [values, setValues] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    let ignore = false;
    fetchSettings().then(s => {
      if (ignore) return;
      const start = {
        holdQuietDays: String(s.holdQuietDays),
        holdMax: String(s.holdMax)
      };
      setValues(start);
      setSaved(start);
    }).catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);
  if (!values) return null;
  const changed = WORK_FIELDS.some(f => values[f.key] !== saved[f.key]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({
        holdQuietDays: Number(values.holdQuietDays),
        holdMax: Number(values.holdMax)
      });
      const now = {
        holdQuietDays: String(res.settings.holdQuietDays),
        holdMax: String(res.settings.holdMax)
      };
      setValues(now);
      setSaved(now);
      onSaved(`Saved. Applications go back to the shared list after ${now.holdQuietDays} quiet days, and one person can hold ${now.holdMax}.`);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel" aria-labelledby="work-title">
      <CardHeader id="work-title" title={tr("Sharing out the work")} about="One person works on an application at a time." />
      <div className="divide-y divide-slate-800 border-t border-slate-800">
        {WORK_FIELDS.map(f => <SettingRow key={f.key} label={f.label} about={f.about} htmlFor={f.key}>
            <UnitInput id={f.key} value={values[f.key]} unit={f.unit} digits={2} onChange={v => {
          setValues(x => ({
            ...x,
            [f.key]: v
          }));
          setError(null);
        }} />
            <p className="mt-1 text-xs text-slate-500">{i18nT("1 to")}{" "}{f.max}</p>
          </SettingRow>)}
      </div>
      <CardFooter note="Starting values, until the Mandal decides." error={error} changed={changed} busy={busy} onSave={save} onReset={() => {
      setValues(saved);
      setError(null);
    }} />
    </section>;
}

// ── Days for each stage (spec R30) ─────────────────────────────
// An application waiting longer than this at a stage is marked "Overdue" in the queue. Empty means not set: the Mandal
// has not decided the days, so nothing is flagged.
const STAGE_FIELDS = [{
  key: '1',
  label: 'Document check',
  about: 'The Verifier checks the documents.'
}, {
  key: '2',
  label: 'Committee review',
  about: 'The committee reviews it and sets the amount.'
}, {
  key: '3',
  label: 'Financial approval',
  about: 'The Trustee / Treasurer gives final approval.'
}, {
  key: '4',
  label: 'Disbursement',
  about: 'The Trustee / Treasurer pays.'
}];
const daysOf = all => Object.fromEntries(STAGE_FIELDS.map(f => [f.key, all?.[f.key] ? String(all[f.key]) : '']));
function StageDaysSettings({
  onSaved
}) {
  const tr = useTr();
  const [values, setValues] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    let ignore = false;
    fetchSettings().then(s => {
      if (!ignore) {
        setValues(daysOf(s.stageDays));
        setSaved(daysOf(s.stageDays));
      }
    }).catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);
  if (!values) return null;
  const changed = STAGE_FIELDS.some(f => values[f.key] !== saved[f.key]);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({
        stageDays: values
      });
      const now = daysOf(res.settings.stageDays);
      setValues(now);
      setSaved(now);
      const set = STAGE_FIELDS.filter(f => now[f.key]);
      onSaved(set.length > 0 ? `Saved. ${set.map(f => `${f.label}: ${now[f.key]} days`).join(', ')}.` : 'Saved. No stage has a number of days, so nothing is marked overdue.');
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };
  const setCount = STAGE_FIELDS.filter(f => saved[f.key]).length;
  return <section className="rounded-xl glass-panel" aria-labelledby="stage-title">
      <CardHeader id="stage-title" title={tr("Days for each stage")} about="An application waiting longer than this at a stage is marked “Overdue” in the queue and counted on the Overview. Counting starts when it reaches the stage." />
      <div className="divide-y divide-slate-800 border-t border-slate-800">
        {STAGE_FIELDS.map(f => <SettingRow key={f.key} label={f.label} about={f.about} htmlFor={`stage-${f.key}`}>
            <UnitInput id={`stage-${f.key}`} value={values[f.key]} unit="days" digits={3} placeholder={i18nT("Not set")} onChange={v => {
          setValues(x => ({
            ...x,
            [f.key]: v
          }));
          setError(null);
        }} />
          </SettingRow>)}
      </div>
      <CardFooter note={setCount === 0 ? 'None set yet, so nothing is marked overdue. Leave a stage empty until the Mandal decides it.' : 'Leave a stage empty until the Mandal decides it.'} error={error} changed={changed} busy={busy} onSave={save} onReset={() => {
      setValues(saved);
      setError(null);
    }} label={tr("Save days")} />
    </section>;
}

// ── The yearly budget (spec R32) ───────────────────────────────
// One amount for scholarships and one for loans, for this academic year or the next. Empty means not set: there is no
// default, because the Mandal has not decided the amounts.
const BUDGET_FIELDS = [{
  key: 'scholarship',
  label: 'Scholarships',
  about: 'Money given to students, nothing to pay back.'
}, {
  key: 'loan',
  label: 'Loans',
  about: 'Interest-free education loans, paid back over time.'
}];
const amountText = v => v === undefined || v === null ? '' : String(v);

// One setting in a card: its name and a line about it on the left, the control on the right (below on a phone)
function SettingRow({
  label,
  about,
  htmlFor,
  children,
  below
}) {
  const tr = useTr();
  return <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_14rem] gap-x-6 gap-y-3 sm:items-center">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-sm font-medium text-white">{tr(label)}</label>
        {about && <p className="mt-0.5 text-sm text-slate-400">{tr(about)}</p>}
      </div>
      <div>{children}</div>
      {below && <div className="sm:col-span-2">{below}</div>}
    </div>;
}

// A card's heading and one line about it
function CardHeader({
  id,
  title,
  about
}) {
  const tr = useTr();
  return <div className="px-5 pt-5 pb-4">
      <h3 id={id} className="card-title">{tr(title)}</h3>
      {about && <p className="mt-0.5 text-sm text-slate-400 max-w-xl">{tr(about)}</p>}
    </div>;
}

// A whole-number box with its unit inside, on the right (days, apps)
function UnitInput({
  id,
  value,
  onChange,
  unit,
  digits = 3,
  placeholder
}) {
  useTranslation();
  return <div className="relative">
      <input id={id} type="text" inputMode="numeric" value={value} placeholder={placeholder} aria-describedby={`${id}-unit`} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, digits))} className={`${fieldCls} !h-9 w-full pr-14 tabular-nums`} />
      <span id={`${id}-unit`} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">{unit}</span>
    </div>;
}

// A rupee amount box, digits only
function AmountInput({
  id,
  value,
  onChange,
  max = 10
}) {
  const tr = useTr();
  return <div className="relative">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">₹</span>
      <input id={id} type="text" inputMode="numeric" value={value} placeholder={tr("Not set")} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, max))} className={`${fieldCls} !h-9 w-full pl-7 tabular-nums`} />
    </div>;
}

// The card's last line: what the setting does now, and Save (only when something changed)
function CardFooter({
  note,
  error,
  changed,
  busy,
  onSave,
  onReset,
  label = 'Save'
}) {
  const tr = useTr();
  return <div className="px-5 py-3 border-t border-slate-800 surface-subtle rounded-b-xl flex flex-wrap items-center justify-between gap-3">
      <p className={`text-sm ${error ? 'text-danger-400' : 'text-slate-500'}`} role={error ? 'alert' : undefined}>{error || note}</p>
      <div className="flex items-center gap-2">
        {changed && <Button size="sm" variant="ghost" onClick={onReset} disabled={busy}>{tr("Cancel")}</Button>}
        <Button size="sm" variant="primary" onClick={onSave} isLoading={busy} disabled={!changed}>{tr(label)}</Button>
      </div>
    </div>;
}

// How much of one budget is used: paid (solid), approved but not paid (lighter), and what is left
function BudgetUse({
  budget,
  use
}) {
  const tr = useTr();
  if (!budget) return null;
  const paid = use?.paid || 0;
  const committed = use?.committed || 0;
  const used = paid + committed;
  const left = budget - used;
  const pct = n => `${Math.min(100, n / budget * 100)}%`;
  return <div>
      <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden flex" role="img" aria-label={`${formatAmount(used) || '₹0'} used of ${formatAmount(budget)}`}>
        <div className="h-full chart-mark" style={{
        width: pct(paid)
      }} />
        <div className="h-full chart-mark opacity-40" style={{
        width: pct(committed)
      }} />
      </div>
      <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
        <span className="text-slate-300">{formatAmount(paid) || '₹0'}</span>{" "}{tr("paid")}{" "}<span aria-hidden="true"> · </span><span className="text-slate-300">{formatAmount(committed) || '₹0'}</span>{" "}{tr("approved, not yet paid")}{" "}<span aria-hidden="true"> · </span>
        {left >= 0 ? <><span className="text-slate-300">{formatAmount(left) || '₹0'}</span>{" "}{tr("left")}</> : <span className="text-warning-300">{formatAmount(-left)}{" "}{tr("over the budget")}</span>}
      </p>
    </div>;
}
function BudgetSettings({
  onSaved
}) {
  const tr = useTr();
  const [years, setYears] = useState(null);
  const [amounts, setAmounts] = useState({});
  const [year, setYear] = useState('');
  const [values, setValues] = useState({
    scholarship: '',
    loan: ''
  });
  const [use, setUse] = useState(null); // what is used of this year's budget, from the overview
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const show = (all, y) => setValues({
    scholarship: amountText(all[y]?.scholarship),
    loan: amountText(all[y]?.loan)
  });
  useEffect(() => {
    let ignore = false;
    fetchSettings().then(s => {
      if (ignore) return;
      setYears(s.budget.years);
      setAmounts(s.budget.amounts);
      setYear(s.budget.years[0]);
      show(s.budget.amounts, s.budget.years[0]);
    }).catch(() => {});
    fetchOverview().then(o => {
      if (!ignore) setUse(o.budget || null);
    }).catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);
  if (!years) return null;
  const changed = BUDGET_FIELDS.some(f => values[f.key] !== amountText(amounts[year]?.[f.key]));
  const usedThisYear = use && use.year === year ? use : null;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({
        budget: {
          year,
          scholarship: values.scholarship,
          loan: values.loan
        }
      });
      const saved = res.settings.budget.amounts;
      setAmounts(saved);
      show(saved, year);
      const set = saved[year];
      onSaved(set ? `The ${year} budget is saved: scholarships ${formatAmount(set.scholarship) || 'not set'}, loans ${formatAmount(set.loan) || 'not set'}.` : `The ${year} budget is cleared.`);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel" aria-labelledby="budget-title">
      <div className="px-5 pt-5 pb-1 flex flex-wrap sm:flex-nowrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="budget-title" className="card-title">{tr("Yearly budget")}</h3>
          <p className="mt-0.5 text-sm text-slate-400 max-w-xl">{tr("How much the Mandal can give in an academic year (June to May). Leave an amount empty until the Mandal decides it.")}</p>
        </div>
        {/* One year at a time: this one, and the next so it can be ready before June */}
        <div role="tablist" aria-label={tr("Academic year")} className="segments self-start">
          {years.map(y => <button key={y} type="button" role="tab" aria-selected={year === y} onClick={() => {
          setYear(y);
          show(amounts, y);
          setError(null);
        }} className="segment">
              {y}
            </button>)}
        </div>
      </div>
      <div className="divide-y divide-slate-800">
        {BUDGET_FIELDS.map(f => <SettingRow key={f.key} label={f.label} about={f.about} htmlFor={`budget-${f.key}`} below={<BudgetUse budget={Number(amounts[year]?.[f.key]) || 0} use={usedThisYear?.[f.key]} />}>
            <AmountInput id={`budget-${f.key}`} value={values[f.key]} onChange={v => {
          setValues(x => ({
            ...x,
            [f.key]: v
          }));
          setError(null);
        }} />
          </SettingRow>)}
      </div>
      <CardFooter note="Going over what is left only warns whoever gives final approval; it does not stop them." error={error} changed={changed} busy={busy} onSave={save} onReset={() => {
      show(amounts, year);
      setError(null);
    }} label={tr("Save budget")} />
    </section>;
}

// The amount the committee can approve on its own (spec §8). Empty means every amount also goes to the Trustee / Treasurer.
function ApprovalLimit({
  onSaved
}) {
  const tr = useTr();
  const [saved, setSaved] = useState(undefined);
  const [limit, setLimit] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    fetchSettings().then(s => {
      setSaved(s.approvalThreshold);
      setLimit(s.approvalThreshold === null ? '' : String(s.approvalThreshold));
    }).catch(() => setSaved(null));
  }, []);
  if (saved === undefined) return null;
  const changed = String(saved ?? '') !== limit;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({
        approvalThreshold: limit === '' ? null : Number(limit)
      });
      setSaved(res.settings.approvalThreshold);
      onSaved(res.settings.approvalThreshold === null ? 'The approval limit is cleared. Every amount now goes to the Trustee / Treasurer.' : `The approval limit is now ${formatAmount(res.settings.approvalThreshold)}.`);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel" aria-label={tr("Approval limit")}>
      <SettingRow label={tr("Approval limit")} about="The committee approves amounts up to this on its own. Above it, the Trustee / Treasurer also has to approve." htmlFor="limit">
        <AmountInput id="limit" value={limit} max={9} onChange={v => {
        setLimit(v);
        setError(null);
      }} />
      </SettingRow>
      <CardFooter note={saved === null ? 'Not set: every amount goes to the Trustee / Treasurer, until the Mandal decides.' : `Now ${formatAmount(saved)}. Clear it to send every amount to the Trustee / Treasurer.`} error={error} changed={changed} busy={busy} onSave={save} onReset={() => {
      setLimit(saved === null ? '' : String(saved));
      setError(null);
    }} label={tr("Save limit")} />
    </section>;
}

// Scholarship and loan applications: closed until an Administrator opens them (spec R18a)
function ApplicationsSwitch({
  onSaved,
  onChanged
}) {
  const tr = useTr();
  const [open, setOpen] = useState(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    fetchSettings().then(s => setOpen(s.applicationsOpen === true)).catch(() => setError('We could not load this setting.'));
  }, []);
  const change = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({
        applicationsOpen: !open
      });
      setOpen(res.settings.applicationsOpen);
      setAsking(false);
      onChanged?.();
      onSaved(res.settings.applicationsOpen ? 'Scholarship and loan applications are now open.' : 'Scholarship and loan applications are now closed.');
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel p-5 flex flex-col gap-3" aria-labelledby="applications-switch">
      <div>
        <h3 id="applications-switch" className="card-title">{tr("Scholarship and loan applications")}</h3>
        {open !== null && <p className="mt-1 text-sm text-slate-400">
            <span className="font-medium text-white">{open ? tr("Open now.") : tr("Closed now.")}</span>{" "}
            {open ? tr("Families can apply.") : tr("Nobody can apply. Family registration works as usual.")}
          </p>}
      </div>
      {error && <Alert type="error">{tr(error)}</Alert>}
      {open !== null && (asking ? <div className="flex flex-wrap items-center gap-2">
          <p className="w-full text-sm text-slate-200">{open ? tr("Close applications for everyone?") : tr("Open applications for everyone?")}</p>
          <Button variant="primary" size="sm" onClick={change} disabled={busy}>{open ? tr("Yes, close them") : tr("Yes, open them")}</Button>
          <Button variant="secondary" size="sm" onClick={() => setAsking(false)} disabled={busy}>{tr("Cancel")}</Button>
        </div> : <div>
          <Button variant="secondary" size="sm" onClick={() => setAsking(true)}>{open ? tr("Close applications") : tr("Open applications")}</Button>
        </div>)}
    </section>;
}

// ── The Mandal committee's current term (owner, 7 Dec 2026) ────
// Terms last 3 years. Members choose from the current term and the three before it; this moves the list on.
function CommitteeTermCard({
  onSaved
}) {
  const tr = useTr();
  const [saved, setSaved] = useState(undefined);
  const [year, setYear] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    fetchSettings().then(s => {
      setSaved(s.committeeTermStart);
      setYear(String(s.committeeTermStart));
    }).catch(() => setSaved(null));
  }, []);
  if (saved === undefined || saved === null) return null;
  const changed = String(saved) !== year;
  const termOf = start => `${start} to ${Number(start) + 3}`;
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({
        committeeTermStart: Number(year)
      });
      setSaved(res.settings.committeeTermStart);
      onSaved(`The current committee term is now ${termOf(res.settings.committeeTermStart)}.`);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel" aria-label={tr("Committee term")}>
      <SettingRow label={tr("Current committee term starts in")} about="Terms last 3 years. Families choose a committee position for this term or one of the three before it. Change it when a new term begins." htmlFor="term-start">
        <input id="term-start" type="text" inputMode="numeric" maxLength={4} value={year} onChange={e => {
        setYear(e.target.value.replace(/\D/g, '').slice(0, 4));
        setError(null);
      }} className={`${fieldCls} !h-9 w-24 tabular-nums`} />
      </SettingRow>
      <CardFooter note={`Now ${termOf(saved)}.`} error={error} changed={changed && year.length === 4} busy={busy} onSave={save} onReset={() => {
      setYear(String(saved));
      setError(null);
    }} label={tr("Save term")} />
    </section>;
}

// ── Privacy settings (spec P13, P18) ───────────────────────────
// Two settings cards, like Money and How work moves: who answers families' questions about their data, and which
// staff roles may open uploaded documents. Each saves on its own; Save shows only when something changed.
const DOCUMENT_ROLE_ABOUT = {
  Verifier: 'Checks the documents before an application goes to the committee.',
  Committee: 'Reviews the application and sets the amount.',
  'Education Committee Member': 'Reviews applications as a committee member.',
  'Account Committee Member': 'Reviews applications as a committee member.',
  Trustee: 'Gives final approval and records payments.',
  'Education Trustee': 'Gives final approval and records payments.',
  'Account Trustee': 'Gives final approval and records payments.',
  Admin: 'Runs the portal. Does not decide applications.'
};
function PrivacyContactCard({
  onSaved
}) {
  const tr = useTr();
  const [saved, setSaved] = useState(null);
  const [values, setValues] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    let ignore = false;
    fetchSettings().then(s => {
      if (ignore) return;
      const start = {
        name: s.privacyContact?.name || '',
        contact: s.privacyContact?.contact || ''
      };
      setSaved(start);
      setValues(start);
    }).catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);
  if (!values) return null;
  const changed = values.name !== saved.name || values.contact !== saved.contact;
  const set = key => e => {
    setValues(v => ({
      ...v,
      [key]: e.target.value
    }));
    setError(null);
  };
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({
        privacyContact: {
          name: values.name,
          contact: values.contact
        }
      });
      const now = {
        name: res.settings.privacyContact?.name || '',
        contact: res.settings.privacyContact?.contact || ''
      };
      setSaved(now);
      setValues(now);
      onSaved(res.settings.privacyContact ? `Families now see ${now.name} as the privacy contact.` : 'The privacy contact is cleared. Families are told to contact the Mandal office.');
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel" aria-labelledby="contact-title">
      <CardHeader id="contact-title" title={tr("Privacy contact")} about="Who answers families’ questions about their data. Families see this name and contact with their data and in the privacy notice." />
      <div className="divide-y divide-slate-800 border-t border-slate-800">
        <SettingRow label={tr("Name")} about="A person or a role, for example “Mandal secretary”." htmlFor="privacy-name">
          <input id="privacy-name" type="text" maxLength={100} value={values.name} onChange={set('name')} placeholder={tr("Not set")} className={`${fieldCls} !h-9 w-full`} />
        </SettingRow>
        <SettingRow label={tr("Phone or email")} about="How families reach them." htmlFor="privacy-contact">
          <input id="privacy-contact" type="text" maxLength={150} value={values.contact} onChange={set('contact')} placeholder={tr("Not set")} className={`${fieldCls} !h-9 w-full`} />
        </SettingRow>
      </div>
      <CardFooter note={saved.name ? `Families now see ${saved.name}.` : 'Not set: families are told to contact the Mandal office.'} error={error} changed={changed} busy={busy} onSave={save} onReset={() => {
      setValues(saved);
      setError(null);
    }} label={tr("Save contact")} />
    </section>;
}
function DocumentRolesCard({
  onSaved
}) {
  const tr = useTr();
  const [saved, setSaved] = useState(null);
  const [roles, setRoles] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => {
    let ignore = false;
    fetchSettings().then(s => {
      if (!ignore) {
        const start = s.documentRoles || STAFF_ROLES;
        setSaved(start);
        setRoles(start);
      }
    }).catch(() => {
      if (!ignore) {
        setSaved(STAFF_ROLES);
        setRoles(STAFF_ROLES);
      }
    });
    return () => {
      ignore = true;
    };
  }, []);
  if (!roles) return null;
  const changed = STAFF_ROLES.some(r => roles.includes(r) !== saved.includes(r));
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await saveSettings({
        documentRoles: roles
      });
      setSaved(res.settings.documentRoles);
      setRoles(res.settings.documentRoles);
      onSaved(res.settings.documentRoles.length ? `Documents can now be opened by: ${res.settings.documentRoles.map(r => ROLE_LABELS[r]).join(', ')}.` : 'No staff role can open documents now.');
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel" aria-labelledby="docroles-title">
      <CardHeader id="docroles-title" title={tr("Who may open uploaded documents")} about="Documents can hold Aadhaar cards and bank details. Each time someone opens one, it is recorded in the activity log." />
      <div className="divide-y divide-slate-800 border-t border-slate-800">
        {STAFF_ROLES.map(r => {
        const on = roles.includes(r);
        return <SettingRow key={r} label={tr(ROLE_LABELS[r])} about={tr(DOCUMENT_ROLE_ABOUT[r] || "")} htmlFor={`docrole-${r}`}>
              <label className="flex items-center sm:justify-end gap-3 cursor-pointer select-none">
                <span className={`text-sm ${on ? 'text-slate-200' : 'text-slate-500'}`}>{on ? tr("Can open") : tr("Cannot open")}</span>
                <input id={`docrole-${r}`} type="checkbox" role="switch" checked={on} onChange={e => {
              setRoles(prev => e.target.checked ? [...prev, r] : prev.filter(x => x !== r));
              setError(null);
            }} className="peer sr-only" />
                <span aria-hidden="true" className={`relative inline-flex h-6 w-10 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand-400 ${on ? 'chart-mark' : 'bg-slate-600'}`}>
                  <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-on-brand shadow transition-transform ${on ? 'translate-x-[1.125rem]' : 'translate-x-0.5'}`} />
                </span>
              </label>
            </SettingRow>;
      })}
      </div>
      <CardFooter note={saved.length === STAFF_ROLES.length ? 'Every staff role may, until the Mandal decides.' : saved.length === 0 ? 'No staff role can open documents now.' : `Now: ${saved.map(r => ROLE_LABELS[r]).join(', ')}.`} error={error} changed={changed} busy={busy} onSave={save} onReset={() => {
      setRoles(saved);
      setError(null);
    }} label={tr("Save")} />
    </section>;
}
function PrivacySettings({
  onSaved
}) {
  useTranslation();
  return <>
      <PrivacyContactCard onSaved={onSaved} />
      <DocumentRolesCard onSaved={onSaved} />
    </>;
}

// ── Families' requests about their data (spec P11, P12, P14) ───
// Laid out as an inbox: a quiet list on the left (oldest waiting first, no buttons), and the request that is open on the
// right, with the decision in one place. Deleting a family's data says what goes and what stays, and asks for the
// family's ID to be typed before it is done, because it cannot be undone.
const KINDS = {
  correction: {
    label: 'Correct something',
    Icon: PencilLine
  },
  erasure: {
    label: 'Delete our data',
    Icon: Trash2
  },
  complaint: {
    label: 'Complaint',
    Icon: MessageSquareWarning
  }
};
const kindOfRequest = k => KINDS[k] || {
  label: k,
  Icon: MessageSquareWarning
};
const TABS = [{
  id: 'Open',
  label: 'Waiting'
}, {
  id: 'Done',
  label: 'Done'
}, {
  id: 'Not done',
  label: 'Not done'
}];
const daysWaiting = at => Math.max(0, Math.floor((Date.now() - new Date(at).getTime()) / 86400000));
const waitingText = at => {
  const d = daysWaiting(at);
  return d === 0 ? 'Today' : `${d} ${d === 1 ? 'day' : 'days'}`;
};
function RequestDetail({
  request,
  onDecided,
  onBack
}) {
  const tr = useTr();
  const [mode, setMode] = useState(null); // null | 'done' | 'not done'
  const [reply, setReply] = useState('');
  const [typed, setTyped] = useState(''); // the family ID, typed to confirm a deletion
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const kind = kindOfRequest(request.Kind);
  const erasure = request.Kind === 'erasure';
  const open = request.Status === 'Open';
  useEffect(() => {
    setMode(null);
    setReply('');
    setTyped('');
    setError(null);
  }, [request.RequestID]);
  const decide = async () => {
    if (mode === 'not done' && !reply.trim()) {
      setError('Please tell the family why. They will read it.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await decidePrivacyRequest(request.RequestID, mode, reply);
      onDecided(mode === 'done' && erasure ? `Family ${request.FamilyID}’s data was deleted.` : 'The request was answered. The family can read your reply.');
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(false);
    }
  };
  const statusBadge = request.Status === 'Open' ? <Badge variant="warning" size="sm">{tr("Waiting")}{" "}{waitingText(request.At).toLowerCase()}</Badge> : request.Status === 'Done' ? <Badge variant="success" size="sm">{tr("Done")}</Badge> : <Badge variant="default" size="sm">{tr("Not done")}</Badge>;
  return <article className="rounded-xl glass-panel" aria-labelledby="request-title">
      <header className="px-5 py-4 border-b border-slate-800">
        <button type="button" onClick={onBack} className="lg:hidden mb-2 -ml-1 inline-flex items-center gap-1 rounded text-sm text-slate-400 hover:text-slate-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
          <ChevronLeft className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />{" "}{tr("All requests")}{" "}</button>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 id="request-title" className="flex items-center gap-2 card-title">
            <kind.Icon className="w-4 h-4 text-slate-400" strokeWidth={1.75} aria-hidden="true" />
            {tr(kind.label)}
          </h3>
          {statusBadge}
        </div>
        <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          <div className="flex gap-1.5"><dt className="text-slate-500">{tr("Family")}</dt><dd className="font-mono text-xs leading-5 text-slate-200">{request.FamilyID}</dd></div>
          <div className="flex gap-1.5"><dt className="text-slate-500">{tr("From")}</dt><dd className="text-slate-200">{request.ByName}</dd></div>
          <div className="flex gap-1.5"><dt className="text-slate-500">{tr("Sent")}</dt><dd className="text-slate-200">{formatDate(request.At)}</dd></div>
          {request.AppUID && <div className="flex gap-1.5"><dt className="text-slate-500">{tr("About")}</dt><dd className="font-mono text-xs leading-5 text-slate-200">{request.AppUID}</dd></div>}
        </dl>
      </header>

      <div className="px-5 py-4 flex flex-col gap-4">
        {/* What the family wrote */}
        <blockquote className="rounded-lg bg-slate-800/40 px-4 py-3 text-sm leading-6 text-slate-100 whitespace-pre-wrap break-words">{request.Text}</blockquote>

        {/* Already answered */}
        {!open && <div className="text-sm">
            <p className="text-slate-500">
              {request.Status === 'Done' ? tr("Done") : tr("Not done")}{request.DecidedByName && <>{" "}{tr("by")}{" "}<span className="text-slate-300">{request.DecidedByName}</span></>}{request.DecidedAt && <>{" "}{tr("on")}{" "}{formatDate(request.DecidedAt)}</>}
            </p>
            {request.Reply ? <p className="mt-1 text-slate-200 whitespace-pre-wrap break-words">“{request.Reply}”</p> : <p className="mt-1 text-slate-500">{tr("No reply was written.")}</p>}
          </div>}

        {open && request.OwnFamily && <p className="text-sm text-slate-400">{tr("This is your own family’s request, so another Administrator must answer it.")}</p>}

        {/* The decision, in one place */}
        {open && !request.OwnFamily && <div className="flex flex-col gap-3 pt-1">
            {erasure && <div className="rounded-lg border border-danger-800/50 bg-danger-950 px-4 py-3 text-sm">
                <p className="font-medium text-danger-300">{tr("Deleting cannot be undone")}</p>
                <p className="mt-1 text-slate-300">{tr("Removed: the family’s people, home address, sign-in accounts, every uploaded document, and every application that was not paid.")}</p>
                <p className="mt-1 text-slate-400">{tr("Kept: paid applications and their payments, as financial records, without their answers or documents.")}</p>
              </div>}
            <div>
              <label htmlFor="request-reply" className="block text-sm font-medium text-slate-200 mb-1.5">{tr("Reply to the family")}{" "}<span className="font-normal text-slate-500">{mode === 'not done' ? tr("(needed: say why)") : tr("(optional when done)")}</span>
              </label>
              <textarea id="request-reply" rows={3} maxLength={2000} value={reply} onChange={e => {
            setReply(e.target.value);
            setError(null);
          }} className={`${fieldCls} w-full !h-auto py-2`} placeholder={tr("The family reads this with their request")} />
            </div>

            {mode === 'done' && erasure && <div>
                <label htmlFor="confirm-family" className="block text-sm text-slate-300 mb-1.5">{tr("To confirm, type the family’s ID:")}{" "}<span className="font-mono text-slate-100">{request.FamilyID}</span>
                </label>
                <input id="confirm-family" type="text" autoComplete="off" value={typed} onChange={e => setTyped(e.target.value)} className={`${fieldCls} !h-9 w-full sm:w-64 font-mono`} />
              </div>}

            {error && <p role="alert" className="text-sm text-danger-400">{tr(error)}</p>}

            <div className="flex flex-wrap items-center gap-2">
              {!mode && <>
                  <Button size="sm" variant={erasure ? 'danger' : 'primary'} onClick={() => setMode('done')}>{erasure ? tr("Delete the family’s data…") : tr("Mark as done")}</Button>
                  <Button size="sm" variant="secondary" onClick={() => setMode('not done')}>{tr("Not done")}</Button>
                </>}
              {mode && <>
                  <Button size="sm" variant={mode === 'done' && erasure ? 'danger' : 'primary'} onClick={decide} isLoading={busy} disabled={mode === 'done' && erasure && typed.trim().toUpperCase() !== request.FamilyID.toUpperCase()}>
                    {mode === 'done' ? erasure ? tr("Delete it now") : tr("Save as done") : tr("Save as not done")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => {
              setMode(null);
              setTyped('');
              setError(null);
            }} disabled={busy}>{tr("Cancel")}</Button>
                </>}
            </div>
          </div>}
      </div>
    </article>;
}
function PrivacyRequests({
  onDecided
}) {
  const tr = useTr();
  const [tab, setTab] = useState('Open');
  const [all, setAll] = useState(null);
  const [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [showDetail, setShowDetail] = useState(false); // on a phone, the list and one request take turns

  const load = useCallback(() => {
    fetchPrivacyRequestsForAdmin('').then(list => {
      setAll(list);
      setError(null);
    }).catch(err => setError(err.message || 'We could not load the requests.'));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // Waiting: oldest first, so nothing is forgotten. Answered: newest first.
  const list = useMemo(() => {
    const rows = (all || []).filter(r => r.Status === tab);
    return rows.sort((x, y) => tab === 'Open' ? new Date(x.At) - new Date(y.At) : new Date(y.DecidedAt || y.At) - new Date(x.DecidedAt || x.At));
  }, [all, tab]);
  const counts = useMemo(() => Object.fromEntries(TABS.map(t => [t.id, (all || []).filter(r => r.Status === t.id).length])), [all]);
  const selected = list.find(r => r.RequestID === selectedId) || list[0] || null;
  const decided = text => {
    onDecided(text);
    setShowDetail(false);
    setSelectedId(null);
    load();
  };
  return <div className="flex flex-col gap-4">
      {/* Waiting / Done / Not done, with how many */}
      <div role="tablist" aria-label={tr("Requests")} className="segments self-start">
        {TABS.map(t => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => {
        setTab(t.id);
        setSelectedId(null);
        setShowDetail(false);
      }} className="segment">
            {i18nT(t.label)} <span className="ml-0.5 tabular-nums text-slate-500">{all ? counts[t.id] : ''}</span>
          </button>)}
      </div>

      {error && <Alert type="error">{tr(error)}</Alert>}
      {!all && !error && <div className="py-10 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
      {all && list.length === 0 && <p className="rounded-xl glass-panel px-5 py-10 text-center text-sm text-slate-400">
          {tab === 'Open' ? tr("No requests are waiting.") : tr("Nothing here yet.")}
        </p>}

      {list.length > 0 && <div className="grid grid-cols-1 lg:grid-cols-[19rem_minmax(0,1fr)] gap-4 items-start">
          {/* The list: one quiet line each, no buttons */}
          <ul className={`rounded-xl glass-panel p-1.5 flex flex-col gap-0.5 lg:sticky lg:top-4 ${showDetail ? 'hidden lg:flex' : ''}`} aria-label={tr("Requests")}>
            {list.map(r => {
          const k = kindOfRequest(r.Kind);
          const isOpen = selected?.RequestID === r.RequestID;
          return <li key={r.RequestID}>
                  <button type="button" onClick={() => {
              setSelectedId(r.RequestID);
              setShowDetail(true);
            }} aria-current={isOpen ? 'true' : undefined} className={`w-full text-left rounded-lg px-3 py-2.5 cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${isOpen ? 'row-on' : 'hover:bg-slate-800/50'}`}>
                    <span className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2 min-w-0">
                        <k.Icon className={`w-4 h-4 flex-shrink-0 ${r.Kind === 'erasure' ? 'text-danger-400' : 'text-slate-500'}`} strokeWidth={1.75} aria-hidden="true" />
                        <span className={`truncate text-sm ${isOpen ? 'font-medium text-white' : 'text-slate-200'}`}>{i18nT(k.label)}</span>
                      </span>
                      <span className={`flex-shrink-0 text-xs tabular-nums ${tab === 'Open' && daysWaiting(r.At) >= 7 ? 'text-warning-400' : 'text-slate-500'}`}>
                        {tab === 'Open' ? waitingText(r.At) : formatDate(r.DecidedAt || r.At)}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500">
                      <span className="font-mono">{r.FamilyID}</span> · {r.ByName}{r.OwnFamily && <span className="text-slate-400">{" "}{i18nT("· Your family")}</span>}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-400">{r.Text}</span>
                  </button>
                </li>;
        })}
          </ul>

          {selected && <div className={showDetail ? '' : 'hidden lg:block'}>
              <RequestDetail key={selected.RequestID} request={selected} onDecided={decided} onBack={() => setShowDetail(false)} />
            </div>}
        </div>}
    </div>;
}

// ── Payments made, with totals, and the download for Excel ────
const PAY_SIZES = [10, 25];
const EMPTY_PAY_FILTERS = {
  from: '',
  to: '',
  kind: '',
  method: ''
};
function PaymentsSection() {
  const tr = useTr();
  const [filters, setFilters] = useState(EMPTY_PAY_FILTERS);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState('newest'); // newest, oldest, high or low; the download follows it too
  const [limit, setLimit] = useState(10);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(null);
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    fetchAdminPayments({
      ...filters,
      sort,
      page,
      limit
    }).then(res => {
      if (!ignore) {
        setData(res);
        setError(null);
      }
    }).catch(err => {
      if (!ignore) setError(err.message || 'We could not load the payments.');
    }).finally(() => {
      if (!ignore) setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [filters, sort, page, limit]);
  const set = key => e => {
    setFilters(f => ({
      ...f,
      [key]: e.target.value
    }));
    setPage(1);
    setDownloaded(null);
  };
  const changeSort = id => {
    setSort(id);
    setPage(1);
  };
  const filtered = Object.values(filters).some(Boolean);
  const totals = data?.totals || {
    amount: 0,
    count: 0,
    scholarship: 0,
    loan: 0
  };
  const rows = data?.payments || [];
  const first = totals.count === 0 ? 0 : (page - 1) * limit + 1;
  const last = Math.min(totals.count, (page - 1) * limit + rows.length);
  const download = async () => {
    setDownloading(true);
    setError(null);
    try {
      await downloadPayments({
        ...filters,
        sort
      });
      setDownloaded(`Downloaded ${totals.count} ${totals.count === 1 ? 'payment' : 'payments'}. Open the file with Excel or Google Sheets.`);
    } catch (err) {
      setError(err.message || 'We could not download the payments.');
    } finally {
      setDownloading(false);
    }
  };
  const stat = (label, value) => <div className="rounded-xl glass-panel px-4 py-3 min-w-0">
      <p className="text-[13px] text-slate-400">{i18nT(label)}</p>
      <p className="mt-0.5 font-display text-xl text-white tabular-nums">{value}</p>
    </div>;
  return <div className="flex flex-col gap-4">
      {/* Filters, and the download of everything they show */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-end gap-3">
          <div>
            <label htmlFor="pay-from" className="block text-xs text-slate-500 mb-1">{tr("From")}</label>
            <input id="pay-from" type="date" value={filters.from} max={filters.to || undefined} onChange={set('from')} className={`${fieldCls} !h-9 w-full sm:w-40`} />
          </div>
          <div>
            <label htmlFor="pay-to" className="block text-xs text-slate-500 mb-1">{tr("To")}</label>
            <input id="pay-to" type="date" value={filters.to} min={filters.from || undefined} onChange={set('to')} className={`${fieldCls} !h-9 w-full sm:w-40`} />
          </div>
          <div>
            <label htmlFor="pay-kind" className="block text-xs text-slate-500 mb-1">{tr("Kind")}</label>
            <SelectBox id="pay-kind" value={filters.kind} onChange={set('kind')} className={`${fieldCls} !h-9 w-full sm:w-36 cursor-pointer`}>
              <option value="">{tr("All")}</option>
              <option value="scholarship">{tr("Scholarships")}</option>
              <option value="loan">{tr("Loans")}</option>
            </SelectBox>
          </div>
          <div>
            <label htmlFor="pay-method" className="block text-xs text-slate-500 mb-1">{tr("Paid by")}</label>
            <SelectBox id="pay-method" value={filters.method} onChange={set('method')} className={`${fieldCls} !h-9 w-full sm:w-40 cursor-pointer`}>
              <option value="">{tr("Any way")}</option>
              <option value="Bank transfer">{tr("Bank transfer")}</option>
              <option value="Cheque">{tr("Cheque")}</option>
            </SelectBox>
          </div>
          {filtered && <Button size="sm" variant="ghost" onClick={() => {
          setFilters(EMPTY_PAY_FILTERS);
          setPage(1);
        }}>{tr("Clear")}</Button>}
        </div>
        <Button size="sm" variant="secondary" icon={Download} onClick={download} isLoading={downloading} disabled={!totals.count}>{tr("Download for Excel")}{" "}</Button>
      </div>

      {error && <Alert type="error">{tr(error)}</Alert>}
      {downloaded && <Alert type="success" onDismiss={() => setDownloaded(null)}>{downloaded}</Alert>}

      {/* Totals of everything that matches */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {stat('Total paid', formatAmount(totals.amount) || '₹0')}
        {stat('Payments', totals.count.toLocaleString('en-IN'))}
        {stat('Scholarships', formatAmount(totals.scholarship) || '₹0')}
        {stat('Loans', formatAmount(totals.loan) || '₹0')}
      </div>

      <section className="rounded-xl glass-panel overflow-hidden" aria-label={tr("Payments")} aria-busy={loading}>
        <div className="hidden xl:grid grid-cols-[7rem_minmax(0,1fr)_6rem_7rem_minmax(0,1fr)] gap-4 px-4 py-2.5 border-b border-slate-800 table-head">
          <SortHeader label={tr("Paid on")} ids={['newest', 'oldest']} words={['newest first', 'oldest first']} current={sort} onSort={changeSort} />
          <span>{tr("Student")}</span><span>{tr("Kind")}</span>
          <SortHeader label={tr("Amount")} right ids={['high', 'low']} words={['largest first', 'smallest first']} current={sort} onSort={changeSort} />
          <span>{tr("How, and to whom")}</span>
        </div>
        {!data && loading && <div className="py-12 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
        {data && rows.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-400">{filtered ? tr("No payment matches these filters.") : tr("No payment has been recorded yet.")}</p>}
        {rows.length > 0 && <ul className={`divide-y divide-slate-800/70 transition-opacity duration-150 ${loading ? 'opacity-60' : ''}`}>
            {rows.map(p => <li key={p.PaymentID} className="px-4 py-3 xl:grid xl:grid-cols-[7rem_minmax(0,1fr)_6rem_7rem_minmax(0,1fr)] xl:gap-4 xl:items-center flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="text-sm text-slate-300 tabular-nums">{formatDate(p.PaidOn)}</span>
                <span className="min-w-0 basis-full xl:basis-auto">
                  <span className="block truncate text-sm text-slate-100">{p.ApplicantName || tr("Application removed")}</span>
                  {p.AppUID && <span className="block font-mono text-xs text-slate-500">{p.AppUID}</span>}
                </span>
                {p.Kind ? <span><span className="text-sm text-slate-300">{p.Kind}</span></span> : <span className="hidden xl:block" />}
                <span className="xl:text-right text-sm font-semibold text-white tabular-nums">{formatAmount(p.Amount)}</span>
                <span className="min-w-0 basis-full xl:basis-auto text-xs text-slate-400">
                  <span className="text-slate-300">{p.Method}</span> · <span className="font-mono">{p.Reference}</span>
                  <span className="block truncate">{i18nT("to")}{" "}{p.PaidTo}{p.RecordedByName && <>{" "}{i18nT("· recorded by")}{" "}{p.RecordedByName}</>}</span>
                </span>
              </li>)}
          </ul>}
        {data && totals.count > 0 && <div className="px-4 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
              <span className="tabular-nums">{tr("Showing")}{" "}<span className="text-slate-300">{first}–{last}</span>{" "}{tr("of")}{" "}<span className="text-slate-300">{totals.count}</span>
              </span>
              <label className="inline-flex items-center gap-2 whitespace-nowrap">
                <span>{tr("Per page")}</span>
                <SelectBox value={String(limit)} onChange={e => {
              setLimit(Number(e.target.value));
              setPage(1);
            }} className={`${fieldCls} !h-8 !w-20 text-xs cursor-pointer`} aria-label={tr("Payments per page")}>
                  {PAY_SIZES.map(n => <option key={n} value={n}>{n}</option>)}
                </SelectBox>
              </label>
            </div>
            <Pager page={page} pages={data.pages || 1} onGo={setPage} />
          </div>}
      </section>
      <p className="text-xs text-slate-500">{tr("The download holds every payment that matches the filters, with names and bank references. Each download is recorded in the activity log.")}</p>
    </div>;
}

// ── Downloads for reports ──────────────────────────────────────
// One card per list: what is in it, a choice or two, and the button. The files hold what a report needs and no more:
// no incomes, phone numbers, addresses or documents. Each download is recorded in the activity log.
function DownloadCard({
  id,
  title,
  about,
  holds,
  children,
  onDownload,
  onSaved
}) {
  const tr = useTr();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await onDownload();
      onSaved(`${title} downloaded. Open the file with Excel or Google Sheets.`);
    } catch (err) {
      setError(err.message || 'We could not download this.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel" aria-labelledby={id}>
      <CardHeader id={id} title={title} about={about} />
      {children && <div className="divide-y divide-slate-800 border-t border-slate-800">{children}</div>}
      <div className="px-5 py-3 border-t border-slate-800 surface-subtle rounded-b-xl flex flex-wrap items-center justify-between gap-3">
        <p className={`text-sm ${error ? 'text-danger-400' : 'text-slate-500'}`} role={error ? 'alert' : undefined}>{error || holds}</p>
        <Button size="sm" variant="secondary" icon={Download} onClick={run} isLoading={busy}>{tr("Download for Excel")}</Button>
      </div>
    </section>;
}
// A full backup of the database, locked with a password typed here and never kept (spec P7; docs/BACKUPS.md)
const BACKUP_MIN = 12;
function BackupCard({
  onSaved
}) {
  const tr = useTr();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const tooShort = password.length < BACKUP_MIN;
  const differs = again.length > 0 && again !== password;
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      await downloadBackup(password);
      setPassword('');
      setAgain('');
      onSaved('The backup was downloaded. Keep the file and the password safe, in different places: the file can only be opened with that password.');
    } catch (err) {
      setError(err.message || 'We could not make the backup.');
    } finally {
      setBusy(false);
    }
  };
  return <section className="rounded-xl glass-panel" aria-labelledby="backup-title">
      <CardHeader id="backup-title" title={tr("Full backup")} about="Everything in the portal, in one file locked with a password you choose now. If data is ever lost, this file and its password bring it back. The password is not kept anywhere: without it, nobody can open the file, not even you." />
      <div className="divide-y divide-slate-800 border-t border-slate-800">
        <SettingRow label={tr("Password for this backup")} about={`At least ${BACKUP_MIN} characters. Write it down somewhere safe.`} htmlFor="backup-password">
          <input id="backup-password" type="password" autoComplete="new-password" maxLength={200} value={password} onChange={e => {
          setPassword(e.target.value);
          setError(null);
        }} className={`${fieldCls} !h-9 w-full`} />
        </SettingRow>
        <SettingRow label={tr("Type it again")} htmlFor="backup-password-again">
          <input id="backup-password-again" type="password" autoComplete="new-password" maxLength={200} value={again} onChange={e => {
          setAgain(e.target.value);
          setError(null);
        }} aria-invalid={differs || undefined} aria-describedby={differs ? 'backup-differs' : undefined} className={`${fieldCls} !h-9 w-full`} />
          {differs && <p id="backup-differs" className="mt-1 text-xs text-danger-400">{tr("The two passwords are not the same.")}</p>}
        </SettingRow>
      </div>
      <div className="px-5 py-3 border-t border-slate-800 surface-subtle rounded-b-xl flex flex-wrap items-center justify-between gap-3">
        <p className={`text-sm ${error ? 'text-danger-400' : 'text-slate-500'}`} role={error ? 'alert' : undefined}>{error ? tr(error) : tr("Each backup is recorded in the activity log.")}</p>
        <Button size="sm" variant="secondary" icon={Download} onClick={run} isLoading={busy} disabled={tooShort || again !== password}>{tr("Download backup")}</Button>
      </div>
    </section>;
}
function DownloadsSection({
  onSaved
}) {
  const tr = useTr();
  const [years, setYears] = useState([]);
  const [appYear, setAppYear] = useState('');
  const [appKind, setAppKind] = useState('');
  const [famStatus, setFamStatus] = useState('');
  const [helperStatus, setHelperStatus] = useState('');
  useEffect(() => {
    let ignore = false;
    fetchSettings().then(s => {
      if (!ignore) setYears(s.budget?.years || []);
    }).catch(() => {});
    return () => {
      ignore = true;
    };
  }, []);
  const selectCls = `${fieldCls} !h-9 w-full text-sm cursor-pointer`;
  return <>
      <BackupCard onSaved={onSaved} />

      <DownloadCard id="dl-apps" title={tr("Applications")} about="Every application, with where it stands and the amounts." holds="Number, family ID, student, kind, course, status, stage, date sent and amounts. No income or answers." onDownload={() => downloadApplications({
      year: appYear,
      kind: appKind
    })} onSaved={onSaved}>
        <SettingRow label={tr("Academic year")} htmlFor="dl-year">
          <SelectBox id="dl-year" value={appYear} onChange={e => setAppYear(e.target.value)} className={selectCls}>
            <option value="">{tr("All years")}</option>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </SelectBox>
        </SettingRow>
        <SettingRow label={tr("Kind")} htmlFor="dl-kind">
          <SelectBox id="dl-kind" value={appKind} onChange={e => setAppKind(e.target.value)} className={selectCls}>
            <option value="">{tr("Scholarships and loans")}</option>
            <option value="scholarship">{tr("Scholarships")}</option>
            <option value="loan">{tr("Loans")}</option>
          </SelectBox>
        </SettingRow>
      </DownloadCard>

      <DownloadCard id="dl-families" title={tr("Families")} about="Every registered family, and where it stands." holds="Family ID, status, who registered it and when, who decided, and how many people, students and applications. No incomes, phone numbers or addresses." onDownload={() => downloadFamilies({
      status: famStatus
    })} onSaved={onSaved}>
        <SettingRow label={tr("Status")} htmlFor="dl-status">
          <SelectBox id="dl-status" value={famStatus} onChange={e => setFamStatus(e.target.value)} className={selectCls}>
            <option value="">{tr("All families")}</option>
            <option value="Accepted">{tr("Accepted")}</option>
            <option value="Pending">{tr("Waiting to be accepted")}</option>
            <option value="Not accepted">{tr("Not accepted")}</option>
          </SelectBox>
        </SettingRow>
      </DownloadCard>

      <DownloadCard id="dl-helper" title={tr("Families entered by Registration helpers")} about="Every family a Registration helper entered for the family, and where it stands." holds="Family ID, reference, the head's name, how many people, status, which helper entered it, when and how many days ago, when it was sent and decided, and whether the family has signed in or needs a phone call. No phone numbers, emails, addresses or incomes." onDownload={() => downloadHelperFamilies({
      status: helperStatus
    })} onSaved={onSaved}>
        <SettingRow label={tr("Status")} htmlFor="dl-helper-status">
          <SelectBox id="dl-helper-status" value={helperStatus} onChange={e => setHelperStatus(e.target.value)} className={selectCls}>
            <option value="">{tr("All families")}</option>
            <option value="Draft">{tr("Being entered")}</option>
            <option value="Pending">{tr("Waiting to be accepted")}</option>
            <option value="Accepted">{tr("Accepted")}</option>
            <option value="Not accepted">{tr("Not accepted")}</option>
            <option value="not-signed-in">{tr("Not signed in after 14 days")}</option>
          </SelectBox>
        </SettingRow>
      </DownloadCard>

      <section className="rounded-xl glass-panel divide-y divide-slate-800" aria-label={tr("Other downloads")}>
        {[['Payments', 'With dates and kind to choose, under Payments.', '/admin/payments'], ['Activity log', 'With the log’s own filters, on the activity log page.', '/admin/activity']].map(([label, about, to]) => <Link key={to} to={to} className="px-5 py-4 flex items-center justify-between gap-4 hover:bg-slate-800/40 transition-colors first:rounded-t-xl last:rounded-b-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400">
            <span className="min-w-0">
              <span className="block text-sm font-medium text-white">{i18nT(label)}</span>
              <span className="block text-sm text-slate-400">{i18nT(about)}</span>
            </span>
            <ChevronRight className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" />
          </Link>)}
      </section>
    </>;
}

// One job at a time, each with its own address (/admin/people, /admin/requests …)
const SECTIONS = [{
  id: 'people',
  label: 'People and roles',
  about: 'Who works on applications, and the title families see.'
}, {
  id: 'requests',
  label: 'Data requests',
  about: 'Families asking to correct or delete their data, or complaining. Each answer is recorded.'
}, {
  id: 'money',
  label: 'Money',
  about: 'The approval limit, and the budget for the year.'
}, {
  id: 'payments',
  label: 'Payments',
  about: 'Every payment made, with totals. Download them for Excel.'
}, {
  id: 'work',
  label: 'How work moves',
  about: 'How long each stage may take, and how applications are shared out.'
}, {
  id: 'privacy',
  label: 'Privacy',
  about: 'Who answers families’ privacy questions, and which roles may open documents.'
}, {
  id: 'downloads',
  label: 'Downloads',
  about: 'Lists for Excel, for reports. Each download is recorded in the activity log.'
}];
export function AdminPage({
  onApplicationsChange
}) {
  const tr = useTr();
  const {
    user
  } = useAuth();
  const {
    section
  } = useParams();
  const menuRef = useRef(null);
  // On a phone the open section may be off to the side of the menu row: bring it into view (only the row moves)
  useEffect(() => {
    const row = menuRef.current;
    const open = row?.querySelector('[aria-current="page"]');
    if (!row || !open || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = Math.max(0, open.offsetLeft - row.offsetLeft - 16);
  }, [section]);
  const [message, setMessage] = useState(null);
  // A message is about what was just done here: it goes when another section opens
  useEffect(() => setMessage(null), [section]);

  // Plain /admin opens the first section, so the menu shows where you are
  const current = SECTIONS.find(x => x.id === section);
  if (!current) return <Navigate to="/admin/people" replace />;
  const body = {
    people: <>
        <TestDataCard />
        <PeopleSection meId={user?.MemberID} onChanged={setMessage} />
      </>,
    requests: <PrivacyRequests onDecided={setMessage} />,
    money: <>
        <ApprovalLimit onSaved={setMessage} />
        <BudgetSettings onSaved={setMessage} />
      </>,
    work: <>
        <ApplicationsSwitch onSaved={setMessage} onChanged={onApplicationsChange} />
        <StageDaysSettings onSaved={setMessage} />
        <WorkSettings onSaved={setMessage} />
        <CommitteeTermCard onSaved={setMessage} />
      </>,
    privacy: <PrivacySettings onSaved={setMessage} />,
    payments: <PaymentsSection />,
    downloads: <DownloadsSection onSaved={setMessage} />
  }[current.id];
  const navItem = 'side-link flex items-center justify-between gap-2';
  return <div className="w-full animate-fade-in">
      <PageHeader title={tr("Admin")} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 flex flex-col md:flex-row gap-5 md:gap-8">
        {/* The sections: a list on the left from md up, a row to swipe on a phone */}
        <nav aria-label={tr("Admin sections")} className="md:w-52 flex-shrink-0">
          <ul ref={menuRef} className="flex md:flex-col gap-1 overflow-x-auto scrollbar-none -mx-1 px-1 pr-8 md:pr-1 fade-right md:[mask-image:none] md:[-webkit-mask-image:none]">
            {SECTIONS.map(x => <li key={x.id} className="flex-shrink-0">
                <NavLink to={`/admin/${x.id}`} className={navItem}>
                  {i18nT(x.label)}
                </NavLink>
              </li>)}
            <li className="flex-shrink-0 md:mt-2 md:pt-2 md:border-t md:border-slate-800">
              <Link to="/admin/users" className={`${navItem}`}>{tr("Users")}{" "}<ChevronRight className="hidden md:block w-4 h-4 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </li>
            <li className="flex-shrink-0">
              <Link to="/admin/activity" className={`${navItem}`}>{tr("Activity log")}{" "}<ChevronRight className="hidden md:block w-4 h-4 text-slate-600" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </li>
          </ul>
        </nav>

        {/* The message is about the last thing done: pressing any other button clears it, so an old "Saved" never sits
            beside a new problem */}
        <div onClickCapture={e => {
        if (message && e.target.closest('button') && !e.target.closest('[role="alert"], [role="status"]')) setMessage(null);
      }} className={`flex-1 min-w-0 flex flex-col gap-4 ${['requests', 'people', 'payments'].includes(current.id) ? '' : 'max-w-3xl'}`}>
          <div>
            <h2 className="card-title">{tr(current.label)}</h2>
            <p className="mt-0.5 text-sm text-slate-400">{tr(current.about)}</p>
          </div>
          {message && <Alert type="success" onDismiss={() => setMessage(null)}>{tr(message)}</Alert>}
          {body}
        </div>
      </div>
    </div>;
}