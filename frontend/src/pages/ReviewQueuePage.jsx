// src/pages/ReviewQueuePage.jsx — Staff work queue: what is waiting for the signed-in role, with enough on each card to choose what to open

import { useState, useEffect, useMemo } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchQueue, fetchHouseholds, takeNext } from '../services/staffService';
import { HouseholdRequests } from '../components/review/HouseholdRequests';
import { Card, CardBody } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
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
      <dd className={`text-2xl font-semibold tabular-nums ${tone}`}>{value}</dd>
      <dt className="text-sm text-slate-400">{label}</dt>
    </div>
  );
}

// The one thing worth saying first about an application, for this role
function priorityOf(app, role) {
  if (role === 'Verifier') {
    if (app.DocsFlagged > 0) return { label: 'A document needs another look', variant: 'danger', Icon: FileWarning };
    const state = documentState(app);
    if (state === 'missing') return { label: 'Documents missing', variant: 'warning', Icon: FileQuestion };
    if (state === 'ready') return { label: 'Ready to pass on', variant: 'success', Icon: CheckCircle2 };
    return { label: 'Documents to check', variant: 'brand', Icon: FileQuestion };
  }
  if (app.Status === 'Approved') return { label: 'Approved, waiting for payment', variant: 'success', Icon: CheckCircle2 };
  if (role === 'Committee' || role === 'Trustee') {
    return app.Eligibility?.eligible
      ? { label: 'Meets the policy rules', variant: 'success', Icon: CheckCircle2 }
      : { label: 'May not meet the policy rules', variant: 'warning', Icon: AlertTriangle };
  }
  return null;
}

// How far the documents have got, as a bar and a sentence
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
    <div className="mt-3">
      {required > 0 && (
        <div
          className="h-1.5 rounded-full bg-slate-800 overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={required}
          aria-valuenow={app.DocsAccepted || 0}
          aria-label="Documents accepted"
        >
          <div className="h-full bg-success-500" style={{ width: `${((app.DocsAccepted || 0) / required) * 100}%` }} />
        </div>
      )}
      <p className="mt-1.5 text-sm text-slate-300">
        {required > 0 && <><span className="font-semibold text-white tabular-nums">{app.DocsAccepted || 0}</span> of {required} documents accepted</>}
        {parts.length > 0 && <span className="text-slate-400">{required > 0 ? ' · ' : ''}{parts.join(' · ')}</span>}
      </p>
    </div>
  );
}

function QueueCard({ app, role, onOpen }) {
  const priority = priorityOf(app, role);
  const approved = app.Status === 'Approved';
  const showPaid = approved && app.ApprovedAmount > 0;
  const remaining = Math.max(0, (app.ApprovedAmount || 0) - (app.PaidAmount || 0));
  const subline = [app.CourseName, app.InstitutionName].filter(Boolean).join(' · ');

  return (
    <article className="relative rounded-xl glass-panel transition-colors hover:border-brand-700 focus-within:ring-2 focus-within:ring-brand-400">
      <div className="p-5 sm:p-6 flex flex-col-reverse sm:flex-row sm:items-start sm:justify-between gap-3 sm:gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
            <h3 className="text-lg font-semibold">
              <button
                type="button"
                onClick={() => onOpen(app)}
                className="text-left text-white hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
              >
                {app.ApplicantName}
              </button>
            </h3>
            <Badge variant="default" size="sm">{app.Category}</Badge>
          </div>
          {subline && <p className="mt-0.5 text-sm text-slate-300 truncate">{subline}</p>}
          <p className="mt-0.5 text-xs text-slate-500">{app.AppUID} · sent {formatDate(app.SubmittedDate)}</p>

          {(priority || app.Hold?.HeldByName) && (
            <p className="mt-3 flex flex-wrap items-center gap-2">
              {app.Hold?.HeldByMe && <Badge variant="brand" size="sm"><UserCheck className="w-3.5 h-3.5 mr-1" aria-hidden="true" />Yours</Badge>}
              {app.Hold?.HeldByName && !app.Hold.HeldByMe && (
                <Badge variant="default" size="sm"><User className="w-3.5 h-3.5 mr-1" aria-hidden="true" />With {app.Hold.HeldByName}</Badge>
              )}
              {priority && <Badge variant={priority.variant} size="sm">
                <priority.Icon className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                {priority.label}
              </Badge>}
              {app.Eligibility?.specialCase && <Badge variant="info" size="sm">Special case</Badge>}
            </p>
          )}

          {app.Notes?.total > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-2">
              {app.Notes.waiting > 0 && (
                <Badge variant="warning" size="sm"><MessageSquare className="w-3.5 h-3.5 mr-1" aria-hidden="true" />{app.Notes.waiting} waiting for your reply</Badge>
              )}
              {app.Notes.unread > 0 && (
                <Badge variant="info" size="sm"><MessageSquare className="w-3.5 h-3.5 mr-1" aria-hidden="true" />{app.Notes.unread} new {app.Notes.unread === 1 ? 'message' : 'messages'}</Badge>
              )}
              {app.Notes.waiting === 0 && app.Notes.unread === 0 && (
                <Badge variant="default" size="sm"><MessageSquare className="w-3.5 h-3.5 mr-1" aria-hidden="true" />{app.Notes.total} {app.Notes.total === 1 ? 'message' : 'messages'}</Badge>
              )}
            </p>
          )}

          {role === 'Verifier' && <DocumentProgress app={app} />}
          {showPaid && (
            <p className="mt-3 text-sm text-slate-300">
              Approved <span className="font-semibold text-white tabular-nums">{formatAmount(app.ApprovedAmount)}</span>
              {app.PaidAmount > 0 && <> · paid <span className="tabular-nums">{formatAmount(app.PaidAmount)}</span></>}
              {app.PaidAmount > 0
                ? <> · <span className="font-medium text-white tabular-nums">{formatAmount(remaining) || '₹0'}</span> still to pay</>
                : <span className="text-slate-400"> · nothing paid yet</span>}
            </p>
          )}
          {!approved && role !== 'Verifier' && app.ApprovedAmount > 0 && (
            <p className="mt-3 text-sm text-slate-300">
              {role === 'Trustee' ? 'The committee approved' : 'Approved so far'}{' '}
              <span className="font-semibold text-white tabular-nums">{formatAmount(app.ApprovedAmount)}</span>
            </p>
          )}
        </div>

        <div className="flex-shrink-0 flex items-baseline justify-between gap-3 sm:block sm:text-right">
          <p className="flex items-baseline gap-2 sm:block">
            <span className="text-xs text-slate-500">Asked</span>
            <span className="sm:block text-xl font-semibold text-white tabular-nums">{formatAmount(app.AmountRequested)}</span>
          </p>
          <p className="sm:mt-2 inline-flex items-center gap-1 text-sm text-slate-300">
            <Clock className="w-4 h-4 text-slate-500" aria-hidden="true" />
            {app.WaitingDays === 0 ? 'Today' : `${app.WaitingDays} ${app.WaitingDays === 1 ? 'day' : 'days'}`}
          </p>
        </div>
      </div>

      <div className="px-5 sm:px-6 py-3 border-t border-slate-800 flex items-center justify-between gap-3 text-sm">
        <span className="text-slate-500 inline-flex items-center gap-1.5 min-w-0">
          {app.LastCheckedAt ? (
            <>
              <History className="w-4 h-4 flex-shrink-0" aria-hidden="true" />
              <span className="truncate">Last checked {timeAgo(app.LastCheckedAt)}{app.CheckedByMe ? ' by you' : app.LastCheckedBy ? ` by ${app.LastCheckedBy}` : ''}</span>
            </>
          ) : role === 'Verifier' ? (
            <span>No document has been checked yet</span>
          ) : null}
        </span>
        <span className="font-medium text-brand-300 inline-flex items-center gap-1 flex-shrink-0" aria-hidden="true">
          {app.Hold?.HeldByMe ? 'Continue' : 'Open'}
          <ChevronRight className="w-4 h-4" />
        </span>
      </div>
    </article>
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
      .catch((err) => { if (!ignore) setError(err.message || 'We could not load the new households.'); });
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

  const oldest = list.length > 0 ? Math.max(...list.map((a) => a.WaitingDays || 0)) : 0;
  const ready = list.filter((a) => documentState(a) === 'ready').length;
  const forPayment = list.filter((a) => a.Status === 'Approved').length;
  const toPay = list.filter((a) => a.Status === 'Approved').reduce((sum, a) => sum + Math.max(0, (a.ApprovedAmount || 0) - (a.PaidAmount || 0)), 0);

  return (
    <div className="w-full animate-fade-in">
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
          <p className="text-sm font-medium text-brand-300">{ROLE_LABELS[role]}</p>
          <h2 className="mt-1 text-3xl sm:text-4xl font-bold font-display tracking-tight text-white">Review</h2>
          <p className="mt-2 text-sm text-slate-400 max-w-xl">{ROLE_JOBS[role]}</p>
          {applications && (
            <dl className="mt-5 flex flex-wrap gap-x-10 gap-y-4">
              <Stat value={role === 'Trustee' ? list.length - forPayment : list.length} label={role === 'Admin' ? 'applications open' : role === 'Trustee' ? 'waiting for your approval' : 'waiting for you'} />
              {role === 'Verifier' && <Stat value={ready} label="ready to pass on" tone="text-success-300" />}
              {role === 'Trustee' && <Stat value={forPayment} label="waiting for payment" />}
              {role === 'Trustee' && toPay > 0 && <Stat value={formatAmount(toPay)} label="still to pay" />}
              {households.length > 0 && <Stat value={households.length} label={households.length === 1 ? 'new household' : 'new households'} />}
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

        <HouseholdRequests
          households={households}
          canDecide={canDecideHouseholds}
          onDecided={(familyId, text) => {
            setHouseholds((prev) => prev.filter((h) => h.FamilyID !== familyId));
            setMessage(text);
          }}
        />

        {applications && takesWork && (yours.length > 0 || freeCount > 0) && (
          <section className="rounded-xl border border-brand-900 bg-brand-950/40 p-5 sm:p-6" aria-labelledby="yours-title">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 id="yours-title" className="text-base font-semibold text-white">
                  Yours <span className="text-sm font-normal text-slate-400 tabular-nums">{limits.held} of {limits.maxHeld}</span>
                </h3>
                <p className="mt-0.5 text-sm text-slate-400">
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
              <p className="mt-2 text-sm text-warning-300">You have as many as you can hold. Finish one or hand one back to take another.</p>
            )}
            {yours.length > 0 && (
              <ul className="mt-3 divide-y divide-brand-900">
                {yours.map((app) => (
                  <li key={app.AppID} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                    <span className="min-w-0 text-sm">
                      <span className="font-medium text-white">{app.ApplicantName}</span>
                      <span className="text-slate-400"> · {app.AppUID}{app.Hold.ReleasesOn ? ` · goes back to the list on ${formatDate(app.Hold.ReleasesOn)} if not worked on` : ''}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpen(app)}
                      className="px-3 h-9 rounded-lg border border-brand-700 text-sm font-medium text-brand-200 hover:bg-brand-900/50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                      Continue
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {applications && list.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
              {filters.map((f) => {
                const selected = f.id === filter.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setFilterId(f.id)}
                    className={`px-3 h-9 rounded-lg border text-sm cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                      selected ? 'border-brand-500 bg-brand-950/60 text-white font-medium' : 'border-slate-700 text-slate-300 hover:border-slate-600 hover:text-white'
                    }`}
                  >
                    {f.label} <span className="tabular-nums text-slate-400">{counts[f.id]}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="sort" className="text-sm text-slate-400">Sort</label>
              <SelectBox id="sort" value={sortValue} onChange={(e) => changeSort(e.target.value)} className={`${fieldCls} h-9 w-auto`}>
                {sorts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
              </SelectBox>
            </div>
          </div>
        )}

        {applications && list.length === 0 && households.length === 0 && (
          <Card glass className="rounded-xl py-14 px-6 text-center">
            <CardBody className="max-w-md mx-auto flex flex-col items-center gap-3">
              <div className="w-14 h-14 rounded-full bg-brand-950 text-brand-300 flex items-center justify-center" aria-hidden="true">
                <Inbox className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-semibold text-white">Nothing is waiting for you</h3>
              <p className="text-sm text-slate-400">New applications for your stage will appear here.</p>
            </CardBody>
          </Card>
        )}

        {applications && list.length > 0 && shown.length === 0 && (
          <p className="py-8 text-center text-sm text-slate-400">Nothing matches “{filter.label}” right now.</p>
        )}

        {shown.map((app) => <QueueCard key={app.AppID} app={app} role={role} onOpen={onOpen} />)}
      </div>
    </div>
  );
}
