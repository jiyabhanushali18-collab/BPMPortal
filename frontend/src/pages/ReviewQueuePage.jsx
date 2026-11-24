// src/pages/ReviewQueuePage.jsx — Staff work queue: what is waiting for the signed-in role, one line each, with the
// columns needed to choose what to open. The application itself opens on its own page, which needs the full width.
// The Verifier and Administrator switch between applications and new families, so one list is in view at a time.

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { fetchQueue, fetchHouseholds, takeNext } from '../services/staffService';
import { HouseholdRequests } from '../components/review/HouseholdRequests';
import { Card, CardBody } from '../components/common/Card';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { SelectBox } from '../components/common/FormControls';
import { fieldCls } from '../utils/formFields';
import { formatAmount, formatDate, WORKFLOW_STEPS, currentStepOf, isLoanApp } from '../utils/applications';

const kindOf = (app) => (isLoanApp(app) ? 'Loan' : 'Scholarship');
import { documentState, filtersFor, sortsFor, sortApplications } from '../utils/queue';
import { ROLE_LABELS, ROLE_JOBS } from '../utils/roles';
import { Inbox, ChevronRight, CheckCircle2, AlertTriangle, FileWarning, FileQuestion, FileText, UserCheck, User, Banknote, CircleDot, Search, ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/layout/PageHeader';
import { Pager } from './ActivityLogPage';

const SORT_KEY = 'ks_queue_sort';
const PAGE_SIZES = [10, 25];
const readSort = () => { try { return localStorage.getItem(SORT_KEY) || 'oldest'; } catch { return 'oldest'; } };

// What an application needs next, for this role, in a few words. Only this gets a colour, always with an icon and words.
function statusOf(app, role) {
  if (app.Status === 'Approved') {
    const left = Math.max(0, (app.ApprovedAmount || 0) - (app.PaidAmount || 0));
    return {
      label: 'Waiting for payment', tone: 'text-success-400', Icon: Banknote,
      note: app.PaidAmount > 0 ? `${formatAmount(left) || '₹0'} of ${formatAmount(app.ApprovedAmount)} still to pay` : `${formatAmount(app.ApprovedAmount)} approved`,
    };
  }
  if (role === 'Verifier') {
    if (app.DocsFlagged > 0) return { label: 'Needs another look', tone: 'text-danger-400', Icon: FileWarning };
    const state = documentState(app);
    if (state === 'missing') return { label: 'Documents missing', tone: 'text-warning-400', Icon: FileQuestion };
    if (state === 'ready') return { label: 'Ready to pass on', tone: 'text-success-400', Icon: CheckCircle2 };
    return { label: 'Documents to check', tone: 'text-slate-200', Icon: FileText };
  }
  const note = app.ApprovedAmount > 0 ? `${role === 'Trustee' ? 'Committee approved' : 'Approved so far'} ${formatAmount(app.ApprovedAmount)}` : '';
  if (role === 'Committee' || role === 'Trustee') {
    return app.Eligibility?.eligible
      ? { label: 'Meets the rules', tone: 'text-success-400', Icon: CheckCircle2, note }
      : { label: 'May not meet the rules', tone: 'text-warning-400', Icon: AlertTriangle, note };
  }
  return { label: WORKFLOW_STEPS[currentStepOf(app) - 1], tone: 'text-slate-200', Icon: CircleDot, note };
}

// Documents accepted out of those needed: a slim bar and the count
function DocumentCount({ app }) {
  const required = app.DocsRequired || 0;
  if (required === 0) return <span className="text-xs text-slate-500">None needed</span>;
  const accepted = app.DocsAccepted || 0;
  return (
    <span className="flex items-center gap-2">
      <span className="w-14 shrink-0 h-1 rounded-full bg-slate-800 overflow-hidden" aria-hidden="true">
        <span className="block h-full bg-success-500" style={{ width: `${(accepted / required) * 100}%` }} />
      </span>
      <span className="text-sm text-slate-300 tabular-nums whitespace-nowrap">{accepted} of {required}<span className="sr-only"> documents accepted</span></span>
    </span>
  );
}

// Who is working on it
function Holder({ app }) {
  if (app.Hold?.HeldByMe) {
    return (
      <span className="block min-w-0">
        <span className="flex items-center gap-1.5 text-sm font-medium text-brand-300"><UserCheck className="w-4 h-4 shrink-0" aria-hidden="true" />You</span>
        {app.Hold.ReleasesOn && <span className="block text-xs text-slate-500 truncate">until {formatDate(app.Hold.ReleasesOn)}</span>}
      </span>
    );
  }
  if (app.Hold?.HeldByName) {
    return <span className="flex items-center gap-1.5 text-sm text-slate-300 min-w-0"><User className="w-4 h-4 shrink-0 text-slate-500" aria-hidden="true" /><span className="truncate">{app.Hold.HeldByName}</span></span>;
  }
  return <span className="text-sm text-slate-500">Nobody yet</span>;
}

// How long it has waited, and whether it is past the Mandal's limit for this stage
function Waited({ app }) {
  const days = app.WaitingDays || 0;
  return (
    <span className="block">
      <span className={`text-sm tabular-nums whitespace-nowrap ${days >= 7 ? 'text-warning-300' : 'text-slate-300'}`}>
        {days === 0 ? 'Today' : `${days} ${days === 1 ? 'day' : 'days'}`}
      </span>
      {app.Overdue && (
        <span className="flex lg:justify-end items-center gap-1 text-xs font-medium text-danger-300 whitespace-nowrap" title={`${app.StageDays} days at this stage, the Mandal allows ${app.StageLimit}`}>
          <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />Overdue
          <span className="sr-only">: {app.StageDays} days at this stage, the Mandal allows {app.StageLimit}</span>
        </span>
      )}
    </span>
  );
}

// The columns, the same for the heading line and every application. The Verifier also sees the documents.
const columns = (role) => (role === 'Verifier'
  ? 'lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.3fr)_7rem_6rem_6.5rem_5.5rem_minmax(0,8rem)_1rem]'
  : 'lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_6rem_6.5rem_5.5rem_minmax(0,9rem)_1rem]');

// A column name that sorts. The first click picks the more useful order; the next turns it round. The arrow and the
// words say which way it is sorted now, so it does not rely on the arrow alone.
function SortHeader({ label, ids, words, current, onSort, right = false }) {
  const at = ids.indexOf(current);
  const next = at === 0 ? ids[1] : ids[0];
  const Arrow = at === 1 ? ArrowUp : ArrowDown;
  return (
    <span className={right ? 'flex justify-end' : 'flex'}>
      <button
        type="button"
        onClick={() => onSort(next)}
        aria-label={`${label}: sort ${words[ids.indexOf(next)]}${at === -1 ? '' : `. Now ${words[at]}`}`}
        className={`-mx-1 px-1 inline-flex items-center gap-1 rounded cursor-pointer hover:text-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${at === -1 ? '' : 'text-slate-200'}`}
      >
        {label}
        {at === -1
          ? <ArrowUpDown className="w-3.5 h-3.5 opacity-50" aria-hidden="true" />
          : <Arrow className="w-3.5 h-3.5" aria-hidden="true" />}
      </button>
    </span>
  );
}

// One application on one line. The whole line opens it.
function QueueRow({ app, role, onOpen }) {
  const status = statusOf(app, role);
  const course = [app.CourseName, app.InstitutionName].filter(Boolean).join(', ');
  return (
    <li className={`relative group px-4 sm:px-5 py-3 hover:bg-slate-800/40 focus-within:bg-slate-800/40 transition-colors lg:grid ${columns(role)} lg:gap-4 lg:items-center`}>
      {/* Who and what */}
      <div className="min-w-0 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-medium leading-5">
            <button
              type="button"
              onClick={() => onOpen(app)}
              className="text-left text-white group-hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 after:absolute after:inset-0"
            >
              {app.ApplicantName}
            </button>
          </h3>
          <p className="text-xs text-slate-500 truncate" title={course || undefined}>
            <span className="font-mono">{app.AppUID}</span>
            {app.Eligibility?.specialCase && <> · Special case</>}
          </p>
        </div>
        <p className="lg:hidden text-right shrink-0">
          <span className="block text-sm font-medium text-white tabular-nums">{formatAmount(app.AmountRequested)}</span>
          <span className="block text-xs text-slate-400">{kindOf(app)}</span>
        </p>
      </div>

      {/* What it needs next */}
      <div className="mt-1.5 lg:mt-0 min-w-0">
        <p className={`flex items-center gap-1.5 text-sm ${status.tone}`}>
          <status.Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{status.label}</span>
        </p>
        {status.note && <p className="text-xs text-slate-500 truncate">{status.note}</p>}
      </div>

      {role === 'Verifier' && <div className="hidden lg:block"><DocumentCount app={app} /></div>}
      <p className="hidden lg:block text-sm text-slate-300">{kindOf(app)}</p>
      <p className="hidden lg:block text-right text-sm font-medium text-white tabular-nums">{formatAmount(app.AmountRequested)}</p>
      <div className="hidden lg:block text-right"><Waited app={app} /></div>
      <div className="hidden lg:block min-w-0"><Holder app={app} /></div>
      <ChevronRight className="hidden lg:block w-4 h-4 text-slate-600 group-hover:text-brand-300" aria-hidden="true" />

      {/* On a phone: the same facts on one quiet line */}
      <div className="lg:hidden mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1">
        {role === 'Verifier' && <DocumentCount app={app} />}
        <Waited app={app} />
        <Holder app={app} />
      </div>
    </li>
  );
}

export function ReviewQueuePage({ onOpen, notice, onNoticeShown }) {
  const { user } = useAuth();
  const role = user?.Role;
  const [applications, setApplications] = useState(null);
  const [limits, setLimits] = useState({ held: 0, maxHeld: 0 });
  const [taking, setTaking] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  // New households waiting to be accepted: only the Verifier decides, and an Administrator can look
  const [households, setHouseholds] = useState([]);
  const [canDecideHouseholds, setCanDecideHouseholds] = useState(false);
  const seesHouseholds = role === 'Verifier' || role === 'Admin';
  // What is shown lives in the page address, so coming back from an application lands on the same view:
  // tab, show (the filter), with (who has it, for the Administrator), q (search), sort, page, limit
  const [params, setParams] = useSearchParams();
  const view = params.get('tab') === 'families' ? 'families' : params.get('tab') === 'applications' ? 'applications' : null;
  const filterId = params.get('show') || 'all';
  const withId = params.get('with') || '';
  const kindId = ['scholarship', 'loan'].includes(params.get('kind')) ? params.get('kind') : '';
  const sortId = params.get('sort') || readSort();
  const limit = PAGE_SIZES.includes(Number(params.get('limit'))) ? Number(params.get('limit')) : PAGE_SIZES[0];
  const pageAsked = Math.max(1, parseInt(params.get('page'), 10) || 1);
  const [search, setSearch] = useState(params.get('q') || '');

  // Change the address. Anything but the page itself goes back to page 1. Typing replaces the entry, so Back is not
  // a list of every letter.
  const update = useCallback((changes, { replace = false } = {}) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      Object.entries(changes).forEach(([k, v]) => (v ? next.set(k, String(v)) : next.delete(k)));
      if (!('page' in changes) || next.get('page') === '1') next.delete('page');
      return next;
    }, { replace });
  }, [setParams]);
  const setView = (id) => update({ tab: id });
  const setFilterId = (id) => update({ show: id === 'all' ? '' : id });

  useEffect(() => {
    let ignore = false;
    fetchQueue()
      .then((q) => { if (!ignore) { setApplications(q.applications); setLimits({ held: q.held, maxHeld: q.maxHeld }); } })
      .catch((err) => { if (!ignore) setError(err.message || 'We could not load the queue.'); });
    return () => { ignore = true; };
  }, []);

  useEffect(() => {
    if (!seesHouseholds) return undefined;
    let ignore = false;
    fetchHouseholds()
      .then((res) => { if (!ignore) { setHouseholds(res.households); setCanDecideHouseholds(res.canDecide); } })
      .catch((err) => { if (!ignore) setError(err.message || 'We could not load the new families.'); });
    return () => { ignore = true; };
  }, [seesHouseholds]);

  // A message from the review page, shown once
  useEffect(() => {
    if (!notice) return undefined;
    setMessage(notice);
    onNoticeShown?.();
    const timer = setTimeout(() => setMessage(null), 6000);
    return () => clearTimeout(timer);
  }, [notice, onNoticeShown]);

  const changeSort = (id) => {
    update({ sort: id });
    try { localStorage.setItem(SORT_KEY, id); } catch { /* the choice just is not remembered */ }
  };

  const changeSearch = (text) => {
    setSearch(text);
    update({ q: text.trim() }, { replace: true });
  };

  // What this person is working on (spec §7.1.2), and whether there is anything left for them to take
  const takesWork = role === 'Verifier' || role === 'Committee' || role === 'Trustee';
  const filters = useMemo(() => {
    const own = filtersFor(role);
    // "Yours" sits next to "All": the applications only this person can act on
    return takesWork ? [own[0], { id: 'mine', label: 'Yours', test: (a) => Boolean(a.Hold?.HeldByMe) }, ...own.slice(1)] : own;
  }, [role, takesWork]);
  const sorts = useMemo(() => sortsFor(role), [role]);
  const list = useMemo(() => applications || [], [applications]);
  // Who holds what, for the Administrator's "With" choice: nobody yet, or each person holding something
  const holders = useMemo(
    () => [...new Set(list.map((a) => a.Hold?.HeldByName).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [list],
  );
  // The search and "With" narrow everything first, so the counts on the filters say what is in reach
  const narrowed = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return list.filter((a) => {
      if (kindId && (kindId === 'loan') !== isLoanApp(a)) return false;
      if (withId === 'nobody' && a.Hold?.HeldByName) return false;
      if (withId && withId !== 'nobody' && a.Hold?.HeldByName !== withId) return false;
      if (words.length === 0) return true;
      const text = [a.ApplicantName, a.AppUID, a.CourseName, a.InstitutionName].filter(Boolean).join(' ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [list, search, withId, kindId]);
  const counts = useMemo(() => Object.fromEntries(filters.map((f) => [f.id, narrowed.filter(f.test).length])), [filters, narrowed]);
  const filter = filters.find((f) => f.id === filterId) || filters[0];
  const sortValue = sorts.some((s) => s.id === sortId) ? sortId : 'oldest';
  const matching = useMemo(() => sortApplications(narrowed.filter(filter.test), sortValue), [narrowed, filter, sortValue]);
  const pages = Math.max(1, Math.ceil(matching.length / limit));
  const page = Math.min(pageAsked, pages);
  const shown = matching.slice((page - 1) * limit, page * limit);
  const first = matching.length === 0 ? 0 : (page - 1) * limit + 1;
  const last = (page - 1) * limit + shown.length;
  const narrowedBy = Boolean(search.trim() || withId || kindId);
  const top = useRef(null);
  const goToPage = (n) => {
    update({ page: n });
    top.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const freeCount = list.filter((a) => !a.Hold?.HeldByName).length;
  const atLimit = limits.maxHeld > 0 && limits.held >= limits.maxHeld;
  const toPay = list.filter((a) => a.Status === 'Approved').reduce((sum, a) => sum + Math.max(0, (a.ApprovedAmount || 0) - (a.PaidAmount || 0)), 0);

  const takeOne = async () => {
    setTaking(true);
    setError(null);
    try {
      const res = await takeNext();
      if (res.application) onOpen(res.application);
      else setMessage(res.message);
    } catch (err) {
      setError(err.message || 'We could not give you an application.');
    } finally {
      setTaking(false);
    }
  };

  // Start on the applications, unless only new families are waiting
  const showSwitch = seesHouseholds && households.length > 0;
  const current = !showSwitch ? 'applications' : view || (applications && list.length === 0 ? 'families' : 'applications');

  // One line under the title: how much this person holds, and for the Trustee what is still to pay
  const meta = applications && (takesWork || toPay > 0) && (
    <p className="flex flex-wrap gap-x-4 gap-y-1">
      {takesWork && (
        <span>
          You are working on <span className="text-slate-200 tabular-nums">{limits.held} of {limits.maxHeld}</span> you may hold.
          {atLimit && freeCount > 0 && <span className="text-warning-300"> Finish one or hand one back to take another.</span>}
        </span>
      )}
      {toPay > 0 && <span><span className="text-slate-200 tabular-nums">{formatAmount(toPay)}</span> approved and still to pay</span>}
    </p>
  );

  return (
    <div className="w-full animate-fade-in">
      <PageHeader
        compact
        context={ROLE_LABELS[role]}
        title="Review"
        description={ROLE_JOBS[role]}
        meta={meta}
        actions={applications && takesWork && freeCount > 0 && current === 'applications' && (
          <Button variant="primary" onClick={takeOne} isLoading={taking} disabled={atLimit}>Take the next one</Button>
        )}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-8 flex flex-col gap-4">
        {message && <Alert type="success" onDismiss={() => setMessage(null)}>{message}</Alert>}
        {error && <Alert type="error">{error}</Alert>}

        {!applications && !error && (
          <div className="py-20 flex flex-col items-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading the queue…</p>
          </div>
        )}

        {showSwitch && (
          <div role="tablist" aria-label="What to review" className="flex gap-1 border-b border-slate-800">
            {[
              ['applications', 'Applications', list.length],
              ['families', 'New families', households.length],
            ].map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`tab-${id}`}
                aria-selected={current === id}
                aria-controls={`panel-${id}`}
                onClick={() => setView(id)}
                className={`-mb-px px-3 sm:px-4 h-10 border-b-2 text-sm transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 rounded-t ${
                  current === id ? 'border-brand-400 text-white font-medium' : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                {label} <span className="ml-1 tabular-nums text-slate-500">{count}</span>
              </button>
            ))}
          </div>
        )}

        {current === 'families' && (
          <div id="panel-families" role={showSwitch ? 'tabpanel' : undefined} aria-labelledby={showSwitch ? 'tab-families' : undefined}>
            <HouseholdRequests
              households={households}
              canDecide={canDecideHouseholds}
              onDecided={(familyId, text) => {
                setHouseholds((prev) => prev.filter((h) => h.FamilyID !== familyId));
                setMessage(text);
              }}
            />
          </div>
        )}

        {current === 'applications' && applications && (
          <div id="panel-applications" role={showSwitch ? 'tabpanel' : undefined} aria-labelledby={showSwitch ? 'tab-applications' : undefined}>
            {list.length > 0 ? (
              <section ref={top} aria-labelledby="queue-title" className="rounded-xl glass-panel overflow-hidden scroll-mt-20">
                <h2 id="queue-title" className="sr-only">Applications</h2>
                {/* One row of controls, all the same height: the search, then what to narrow by and the order.
                    Each choice says in its own words what it is, so there are no loose labels beside them. */}
                <div className="px-4 sm:px-5 pt-3 flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" aria-hidden="true" />
                    <label htmlFor="queue-search" className="sr-only">Search applications</label>
                    <input
                      id="queue-search"
                      type="search"
                      value={search}
                      onChange={(e) => changeSearch(e.target.value)}
                      placeholder="Name or application number"
                      autoComplete="off"
                      className={`${fieldCls} !h-9 pl-9`}
                    />
                  </div>
                  <div className="grid grid-cols-2 sm:flex gap-2">
                    <label htmlFor="queue-kind" className="sr-only">Kind</label>
                    <SelectBox id="queue-kind" value={kindId} onChange={(e) => update({ kind: e.target.value })} className={`${fieldCls} !h-9 sm:w-36 text-sm cursor-pointer`} wrapperClassName={role === 'Admin' ? '' : 'col-span-2 sm:col-span-1'}>
                      <option value="">All kinds</option>
                      <option value="scholarship">Scholarships</option>
                      <option value="loan">Loans</option>
                    </SelectBox>
                    {role === 'Admin' && (
                      <>
                        <label htmlFor="queue-with" className="sr-only">Who has it</label>
                        <SelectBox id="queue-with" value={withId} onChange={(e) => update({ with: e.target.value })} className={`${fieldCls} !h-9 sm:w-48 text-sm cursor-pointer`}>
                          <option value="">With anyone</option>
                          <option value="nobody">With nobody yet</option>
                          {holders.map((name) => <option key={name} value={name}>With {name}</option>)}
                        </SelectBox>
                      </>
                    )}
                    <label htmlFor="sort" className="sr-only lg:hidden">Order</label>
                    <SelectBox id="sort" value={sortValue} onChange={(e) => changeSort(e.target.value)} className={`${fieldCls} !h-9 sm:w-52 text-sm cursor-pointer`} wrapperClassName="col-span-2 sm:col-span-1 lg:hidden">
                      {sorts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </SelectBox>
                  </div>
                </div>

                {/* The views, on a row of their own */}
                <div className="px-4 sm:px-5 py-2 border-b border-slate-800 flex flex-wrap gap-1" role="group" aria-label="Show">
                  {filters.map((f) => {
                    const selected = f.id === filter.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setFilterId(f.id)}
                        className={`px-2.5 h-8 rounded-lg text-sm cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 whitespace-nowrap ${
                          selected ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                        }`}
                      >
                        {f.label} <span className="ml-0.5 tabular-nums text-slate-500">{counts[f.id]}</span>
                      </button>
                    );
                  })}
                </div>

                {/* The column names, on wide screens */}
                {/* The column names, on wide screens. Only the columns whose order helps choose what to do next sort:
                    how long it has waited, the amount, and (for the Verifier) how far the documents have got. */}
                <div className={`hidden lg:grid ${columns(role)} gap-4 px-5 py-2 border-b border-slate-800 bg-slate-950/40 text-xs text-slate-500`}>
                  <span>Applicant</span>
                  <span>{role === 'Verifier' ? 'Next step' : 'Where it stands'}</span>
                  {role === 'Verifier' && <SortHeader label="Accepted" ids={['ready', 'least']} words={['closest to done first', 'least done first']} current={sortValue} onSort={changeSort} />}
                  <span>Kind</span>
                  <SortHeader label="Amount" right ids={['high', 'low']} words={['largest first', 'smallest first']} current={sortValue} onSort={changeSort} />
                  <SortHeader label="Waiting" right ids={['oldest', 'newest']} words={['longest first', 'newest first']} current={sortValue} onSort={changeSort} />
                  <span>With</span>
                  <span />
                </div>

                {shown.length === 0 ? (
                  <div className="px-5 py-10 text-center text-sm text-slate-400">
                    <p>
                      {narrowedBy ? 'No application matches your search and choices.'
                        : filter.id === 'mine' ? 'You are not working on any application. Take the next one to start.'
                          : `Nothing matches “${filter.label}” right now.`}
                    </p>
                    {narrowedBy && (
                      <Button className="mt-3" size="sm" variant="ghost" onClick={() => { setSearch(''); update({ q: '', with: '', kind: '' }); }}>
                        Clear the search and choices
                      </Button>
                    )}
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-800">
                    {shown.map((app) => <QueueRow key={app.AppID} app={app} role={role} onOpen={onOpen} />)}
                  </ul>
                )}

                {/* Where you are in the list, how many to a page, and the pages */}
                {matching.length > PAGE_SIZES[0] && (
                  <div className="px-4 sm:px-5 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                      <span className="tabular-nums">
                        Showing <span className="text-slate-300">{first}–{last}</span> of <span className="text-slate-300">{matching.length}</span>
                      </span>
                      <label className="inline-flex items-center gap-2 whitespace-nowrap">
                        <span>Per page</span>
                        <SelectBox value={String(limit)} onChange={(e) => update({ limit: e.target.value === String(PAGE_SIZES[0]) ? '' : e.target.value })} className={`${fieldCls} !h-8 !w-20 text-xs cursor-pointer`} aria-label="Applications per page">
                          {PAGE_SIZES.map((n) => <option key={n} value={n}>{n}</option>)}
                        </SelectBox>
                      </label>
                    </div>
                    <Pager page={page} pages={pages} onGo={goToPage} />
                  </div>
                )}
              </section>
            ) : (
              <Card glass className="rounded-xl py-12 px-6 text-center">
                <CardBody className="max-w-md mx-auto flex flex-col items-center gap-2">
                  <Inbox className="w-6 h-6 text-slate-500" aria-hidden="true" />
                  <h2 className="text-base font-medium text-white">No applications are waiting for you</h2>
                  <p className="text-sm text-slate-400">
                    {showSwitch ? 'New families are waiting in the other tab.' : 'New applications for your stage will appear here.'}
                  </p>
                </CardBody>
              </Card>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
