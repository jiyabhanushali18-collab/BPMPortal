// src/pages/ReviewQueuePage.jsx — Staff work queue: what is waiting for the signed-in role, one row each, with enough to choose what to open.
// The Verifier and Administrator switch between applications and new families, so one list is in view at a time.

import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchQueue, fetchHouseholds, takeNext } from '../services/staffService';
import { HouseholdRequests } from '../components/review/HouseholdRequests';
import { Card, CardBody } from '../components/common/Card';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { SelectBox } from '../components/common/FormControls';
import { fieldCls } from '../utils/formFields';
import { formatAmount, formatDate } from '../utils/applications';
import { documentState, filtersFor, sortsFor, sortApplications, timeAgo } from '../utils/queue';
import { ROLE_LABELS, ROLE_JOBS } from '../utils/roles';
import { Inbox, MessageSquare, Clock, ChevronRight, CheckCircle2, AlertTriangle, FileWarning, FileQuestion, History, UserCheck, User } from 'lucide-react';
import { Button } from '../components/common/Button';

const SORT_KEY = 'ks_queue_sort';
const readSort = () => { try { return localStorage.getItem(SORT_KEY) || 'oldest'; } catch { return 'oldest'; } };

function Stat({ value, label, tone = 'text-white' }) {
  return (
    <div className="min-w-[7rem]">
      <dd className={`text-2xl font-medium tabular-nums ${tone}`}>{value}</dd>
      <dt className="text-xs text-slate-400">{label}</dt>
    </div>
  );
}

// The one thing worth saying first about an application, for this role. Only this gets a colour on the row.
function priorityOf(app, role) {
  if (role === 'Verifier') {
    if (app.DocsFlagged > 0) return { label: 'A document needs another look', tone: 'text-danger-400', Icon: FileWarning };
    const state = documentState(app);
    if (state === 'missing') return { label: 'Documents missing', tone: 'text-warning-400', Icon: FileQuestion };
    if (state === 'ready') return { label: 'Ready to pass on', tone: 'text-success-400', Icon: CheckCircle2 };
    return { label: 'Documents to check', tone: 'text-brand-300', Icon: FileQuestion };
  }
  if (app.Status === 'Approved') return { label: 'Approved, waiting for payment', tone: 'text-success-400', Icon: CheckCircle2 };
  if (role === 'Committee' || role === 'Trustee') {
    return app.Eligibility?.eligible
      ? { label: 'Meets the policy rules', tone: 'text-success-400', Icon: CheckCircle2 }
      : { label: 'May not meet the policy rules', tone: 'text-warning-400', Icon: AlertTriangle };
  }
  return null;
}

// How far the documents have got: a slim bar and one line
function DocumentProgress({ app }) {
  const required = app.DocsRequired || 0;
  if (required === 0 && !app.DocsHandIn) return null;
  const toCheck = Math.max(0, (app.DocsUploaded || 0) - (app.DocsAccepted || 0) - (app.DocsFlagged || 0));
  const missing = Math.max(0, required - (app.DocsUploaded || 0));
  const parts = [
    toCheck > 0 && `${toCheck} to check`,
    app.DocsFlagged > 0 && `${app.DocsFlagged} need another look`,
    missing > 0 && `${missing} missing`,
    app.DocsHandIn > 0 && `${app.DocsHandIn} to hand in at the office`,
  ].filter(Boolean);
  return (
    <div className="flex items-center gap-3 min-w-0">
      {required > 0 && (
        <div
          className="w-20 shrink-0 h-1 rounded-full bg-slate-800 overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={required}
          aria-valuenow={app.DocsAccepted || 0}
          aria-label="Documents accepted"
        >
          <div className="h-full bg-success-500" style={{ width: `${((app.DocsAccepted || 0) / required) * 100}%` }} />
        </div>
      )}
      <p className="text-xs text-slate-400 truncate">
        {required > 0 && <><span className="text-slate-200 tabular-nums">{app.DocsAccepted || 0} of {required}</span> accepted</>}
        {parts.length > 0 && <>{required > 0 ? ', ' : ''}{parts.join(', ')}</>}
      </p>
    </div>
  );
}

// Quiet facts under the row's main line: who holds it, messages, money, last check
function rowFacts(app, role) {
  const facts = [];
  if (app.Hold?.HeldByMe) facts.push({ key: 'hold', Icon: UserCheck, text: 'Yours', tone: 'text-brand-300' });
  else if (app.Hold?.HeldByName) facts.push({ key: 'hold', Icon: User, text: `With ${app.Hold.HeldByName}` });
  if (app.Eligibility?.specialCase) facts.push({ key: 'special', text: 'Special case: lower-income family' });
  if (app.Notes?.total > 0) {
    if (app.Notes.waiting > 0) facts.push({ key: 'wait', Icon: MessageSquare, text: `${app.Notes.waiting} waiting for your reply`, tone: 'text-warning-300' });
    if (app.Notes.unread > 0) facts.push({ key: 'unread', Icon: MessageSquare, text: `${app.Notes.unread} new ${app.Notes.unread === 1 ? 'message' : 'messages'}`, tone: 'text-info-300' });
    if (app.Notes.waiting === 0 && app.Notes.unread === 0) facts.push({ key: 'notes', Icon: MessageSquare, text: `${app.Notes.total} ${app.Notes.total === 1 ? 'message' : 'messages'}` });
  }
  const approved = app.Status === 'Approved';
  if (approved && app.ApprovedAmount > 0) {
    const remaining = Math.max(0, (app.ApprovedAmount || 0) - (app.PaidAmount || 0));
    facts.push({
      key: 'paid',
      text: app.PaidAmount > 0
        ? `Approved ${formatAmount(app.ApprovedAmount)}, paid ${formatAmount(app.PaidAmount)}, ${formatAmount(remaining) || '₹0'} still to pay`
        : `Approved ${formatAmount(app.ApprovedAmount)}, nothing paid yet`,
    });
  }
  if (!approved && role !== 'Verifier' && app.ApprovedAmount > 0) {
    facts.push({ key: 'sofar', text: `${role === 'Trustee' ? 'The committee approved' : 'Approved so far'} ${formatAmount(app.ApprovedAmount)}` });
  }
  if (app.LastCheckedAt) {
    facts.push({ key: 'checked', Icon: History, text: `Last checked ${timeAgo(app.LastCheckedAt)}${app.CheckedByMe ? ' by you' : app.LastCheckedBy ? ` by ${app.LastCheckedBy}` : ''}` });
  } else if (role === 'Verifier') {
    facts.push({ key: 'checked', Icon: History, text: 'No document checked yet' });
  }
  return facts;
}

// One application as one row. The whole row opens it.
function QueueRow({ app, role, onOpen }) {
  const priority = priorityOf(app, role);
  const facts = rowFacts(app, role);
  const subline = [app.CourseName, app.InstitutionName].filter(Boolean).join(', ');

  return (
    <li className="relative group px-4 sm:px-5 py-4 transition-colors hover:bg-slate-800/40 focus-within:bg-slate-800/40">
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="text-base font-medium">
              <button
                type="button"
                onClick={() => onOpen(app)}
                className="text-left text-white group-hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 after:absolute after:inset-0"
              >
                {app.ApplicantName}
              </button>
            </h3>
            <span className="text-sm text-slate-400">{app.Category}</span>
          </div>
          {subline && <p className="text-sm text-slate-300 truncate">{subline}</p>}
          <p className="text-xs text-slate-500"><span className="font-mono">{app.AppUID}</span>, sent {formatDate(app.SubmittedDate)}</p>

          {priority && (
            <p className={`mt-2.5 inline-flex items-center gap-1.5 text-sm font-medium ${priority.tone}`}>
              <priority.Icon className="w-4 h-4" aria-hidden="true" />
              {priority.label}
            </p>
          )}
          {app.Overdue && (
            <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-danger-300">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
              Overdue: {app.StageDays} days at this stage, the Mandal allows {app.StageLimit}
            </p>
          )}
          {role === 'Verifier' && <div className="mt-1.5"><DocumentProgress app={app} /></div>}

          {facts.length > 0 && (
            <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
              {facts.map(({ key, Icon, text, tone }) => (
                <li key={key} className={`inline-flex items-center gap-1 ${tone || 'text-slate-400'}`}>
                  {Icon && <Icon className="w-3.5 h-3.5" aria-hidden="true" />}
                  {text}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="shrink-0 text-right">
          <p className="text-xs text-slate-500">Asked</p>
          <p className="text-base font-medium text-white tabular-nums">{formatAmount(app.AmountRequested)}</p>
          <p className={`mt-1 inline-flex items-center gap-1 text-xs tabular-nums ${app.WaitingDays >= 7 ? 'text-warning-300' : 'text-slate-400'}`}>
            <Clock className="w-3.5 h-3.5" aria-hidden="true" />
            {app.WaitingDays === 0 ? 'Today' : `${app.WaitingDays} ${app.WaitingDays === 1 ? 'day' : 'days'}`}
          </p>
          <p className="mt-2 flex items-center justify-end gap-0.5 text-xs font-medium text-brand-300" aria-hidden="true">
            {app.Hold?.HeldByMe ? 'Continue' : 'Open'}
            <ChevronRight className="w-3.5 h-3.5" />
          </p>
        </div>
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
  const [filterId, setFilterId] = useState('all');
  const [view, setView] = useState(null); // 'applications' or 'families'; null until we know what is waiting
  const [sortId, setSortId] = useState(readSort);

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
    setSortId(id);
    try { localStorage.setItem(SORT_KEY, id); } catch { /* the choice just is not remembered */ }
  };

  const filters = useMemo(() => filtersFor(role), [role]);
  const sorts = useMemo(() => sortsFor(role), [role]);
  const list = useMemo(() => applications || [], [applications]);
  const counts = useMemo(() => Object.fromEntries(filters.map((f) => [f.id, list.filter(f.test).length])), [filters, list]);
  const filter = filters.find((f) => f.id === filterId) || filters[0];
  const shown = useMemo(() => sortApplications(list.filter(filter.test), sortId), [list, filter, sortId]);
  const sortValue = sorts.some((s) => s.id === sortId) ? sortId : 'oldest';

  // What this person is working on (spec §7.1.2), and whether there is anything left for them to take
  const yours = useMemo(() => list.filter((a) => a.Hold?.HeldByMe), [list]);
  const freeCount = list.filter((a) => !a.Hold?.HeldByName).length;
  const takesWork = role === 'Verifier' || role === 'Committee' || role === 'Trustee';
  const atLimit = limits.maxHeld > 0 && limits.held >= limits.maxHeld;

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

  const oldest = list.length > 0 ? Math.max(...list.map((a) => a.WaitingDays || 0)) : 0;
  const ready = list.filter((a) => documentState(a) === 'ready').length;
  const forPayment = list.filter((a) => a.Status === 'Approved').length;
  const toPay = list.filter((a) => a.Status === 'Approved').reduce((sum, a) => sum + Math.max(0, (a.ApprovedAmount || 0) - (a.PaidAmount || 0)), 0);

  return (
    <div className="w-full animate-fade-in">
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
          <p className="text-sm font-medium text-brand-300">{ROLE_LABELS[role]}</p>
          <h2 className="mt-1 text-3xl sm:text-4xl font-semibold font-display tracking-tight text-white">Review</h2>
          <p className="mt-2 text-sm text-slate-400 max-w-xl">{ROLE_JOBS[role]}</p>
          {applications && (
            <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-4">
              <Stat value={role === 'Trustee' ? list.length - forPayment : list.length} label={role === 'Admin' ? 'applications open' : role === 'Trustee' ? 'waiting for your approval' : 'waiting for you'} />
              {role === 'Verifier' && <Stat value={ready} label="ready to pass on" tone="text-success-300" />}
              {role === 'Trustee' && <Stat value={forPayment} label="waiting for payment" />}
              {role === 'Trustee' && toPay > 0 && <Stat value={formatAmount(toPay)} label="still to pay" />}
              {households.length > 0 && <Stat value={households.length} label={households.length === 1 ? 'new family' : 'new families'} />}
              {oldest > 0 && <Stat value={`${oldest} ${oldest === 1 ? 'day' : 'days'}`} label="the longest wait" tone={oldest >= 7 ? 'text-warning-300' : 'text-white'} />}
            </dl>
          )}
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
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

        {current === 'applications' && (
          <div id="panel-applications" role={showSwitch ? 'tabpanel' : undefined} aria-labelledby={showSwitch ? 'tab-applications' : undefined} className="flex flex-col gap-6">
            {applications && takesWork && (yours.length > 0 || freeCount > 0) && (
              <section className="rounded-xl glass-panel" aria-labelledby="yours-title">
                <div className="px-4 sm:px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 id="yours-title" className="text-base font-medium text-white">
                      Yours <span className="ml-1 text-sm font-normal text-slate-400 tabular-nums">{limits.held} of {limits.maxHeld}</span>
                    </h3>
                    <p className="text-sm text-slate-400">
                      {yours.length === 0 ? 'Take one to start. Nobody else can act on it while it is yours.' : 'Only you can act on these. Colleagues can still read them and write in the discussion.'}
                    </p>
                  </div>
                  {freeCount > 0 && (
                    <Button variant="primary" onClick={takeOne} isLoading={taking} disabled={atLimit}>
                      Take the next one
                    </Button>
                  )}
                </div>
                {atLimit && freeCount > 0 && (
                  <p className="px-4 sm:px-5 pb-3 -mt-1 text-sm text-warning-300">You have as many as you can hold. Finish one or hand one back to take another.</p>
                )}
                {yours.length > 0 && (
                  <ul className="border-t border-slate-800 divide-y divide-slate-800">
                    {yours.map((app) => (
                      <li key={app.AppID} className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                        <span className="min-w-0 text-sm">
                          <span className="text-white">{app.ApplicantName}</span>
                          <span className="ml-2 font-mono text-xs text-slate-500">{app.AppUID}</span>
                          {app.Hold.ReleasesOn && (
                            <span className="block text-xs text-slate-400">Goes back to the list on {formatDate(app.Hold.ReleasesOn)} if not worked on</span>
                          )}
                        </span>
                        <Button size="sm" variant="secondary" onClick={() => onOpen(app)}>Continue</Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {applications && list.length > 0 && (
              <section aria-labelledby="queue-title" className="rounded-xl glass-panel overflow-hidden">
                <div className="px-4 sm:px-5 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                  <h3 id="queue-title" className="sr-only">Applications</h3>
                  <div className="flex flex-wrap gap-1" role="group" aria-label="Show">
                    {filters.map((f) => {
                      const selected = f.id === filter.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          aria-pressed={selected}
                          onClick={() => setFilterId(f.id)}
                          className={`px-2.5 h-8 rounded-lg text-sm cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                            selected ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                          }`}
                        >
                          {f.label} <span className="ml-0.5 tabular-nums text-slate-500">{counts[f.id]}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <label htmlFor="sort" className="text-sm text-slate-400">Sort</label>
                    <SelectBox id="sort" value={sortValue} onChange={(e) => changeSort(e.target.value)} className={`${fieldCls} h-8 w-auto`}>
                      {sorts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </SelectBox>
                  </div>
                </div>

                {shown.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-slate-400">Nothing matches “{filter.label}” right now.</p>
                ) : (
                  <ul className="divide-y divide-slate-800">
                    {shown.map((app) => <QueueRow key={app.AppID} app={app} role={role} onOpen={onOpen} />)}
                  </ul>
                )}
              </section>
            )}

            {applications && list.length === 0 && (
              <Card glass className="rounded-xl py-12 px-6 text-center">
                <CardBody className="max-w-md mx-auto flex flex-col items-center gap-2">
                  <Inbox className="w-6 h-6 text-slate-500" aria-hidden="true" />
                  <h3 className="text-base font-medium text-white">No applications are waiting for you</h3>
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
