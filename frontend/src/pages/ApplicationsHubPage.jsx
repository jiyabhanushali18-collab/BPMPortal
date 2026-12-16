// src/pages/ApplicationsHubPage.jsx — The household's loan and scholarship applications

import { Fragment, useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchApplications } from '../services/applicationService';
import { Card, CardBody } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { ApplicationStepBar } from '../components/applications/ApplicationProgress';
import {
  FILTERS,
  filterOf,
  sortApplications,
  amountOf,
  normalizeStatus,
  statusVariant,
  statusLabel,
  progressMessage,
  formatDate,
} from '../utils/applications';
import { FileText, Plus, Clock, CheckCircle2, AlertTriangle, XCircle, MinusCircle, ChevronRight } from 'lucide-react';
import { timeAgo } from '../utils/queue';
import { SelectBox } from '../components/common/FormControls';
import { PageHeader } from '../components/layout/PageHeader';

// The icon beside each status. Colour belongs to the status badge, and to the one box that asks the family to act.
const ICON = { submitted: Clock, review: Clock, returned: AlertTriangle, rejected: XCircle, approved: CheckCircle2, paid: CheckCircle2, withdrawn: MinusCircle };

// The reason the office gave, when it sent the application back or did not approve it
const reasonOf = (app) => app.Remarks || [...(app.History || [])].reverse().find((h) => h.Comment)?.Comment || '';

// A finished application (paid, not approved or withdrawn) needs no progress bar, so it takes one slim row.
// A "Not approved" row always shows the reason.
function FinishedRow({ app, onOpen }) {
  const status = normalizeStatus(app.Status);
  const Icon = ICON[status] || Clock;
  const amount = amountOf(app);
  const filed = formatDate(app.SubmittedDate);
  const updated = app.UpdatedAt && new Date(app.UpdatedAt) > new Date(app.SubmittedDate) ? timeAgo(app.UpdatedAt) : null;
  const reason = status === 'rejected' ? (reasonOf(app) || progressMessage(app)) : '';
  return (
    <article className="group relative rounded-xl glass-panel px-5 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6 transition-colors duration-150 hover:border-slate-700 focus-within:ring-2 focus-within:ring-brand-400">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <div className="min-w-0">
          <h3 className="text-base font-medium">
            <button
              type="button"
              onClick={() => onOpen?.(app)}
              className="text-left text-white group-hover:text-brand-300 cursor-pointer rounded transition-colors duration-150 focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
            >
              {app.Category} for {app.ApplicantName}
            </button>
          </h3>
          {(app.CourseName || app.InstitutionName) && (
            <p className="mt-0.5 text-sm text-slate-400">{[app.CourseName, app.InstitutionName].filter(Boolean).join(' · ')}</p>
          )}
          {reason && (
            <p className="mt-1 text-sm text-slate-200">
              <span className="text-slate-400">Reason: </span>{reasonOf(app) ? `“${reason}”` : reason}
            </p>
          )}
          <p className="mt-1 text-xs text-slate-500">
            {app.AppUID && <span className="font-mono">{app.AppUID}</span>}
            {[filed && `Sent ${filed}`, updated && `Updated ${updated}`].filter(Boolean).map((t) => <Fragment key={t}><span aria-hidden="true"> · </span>{t}</Fragment>)}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-4 sm:flex-shrink-0">
        {amount.main && (
          <p className="sm:text-right">
            <span className="block text-base font-semibold text-white tabular-nums">{amount.main}</span>
            <span className="block text-xs text-slate-500">{amount.note}</span>
          </p>
        )}
        <Badge variant={statusVariant(app.Status)} size="sm">
          <Icon className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
          {statusLabel(app.Status, app.CurrentStep)}
        </Badge>
        <ChevronRight className="hidden sm:block w-4 h-4 text-slate-600 group-hover:text-slate-400 transition-colors duration-150" strokeWidth={1.75} aria-hidden="true" />
      </div>
    </article>
  );
}

export function ApplicationsHubPage({ onStartApply, onOpenApplication, notice, onNoticeShown }) {
  const { user } = useAuth();
  const [applications, setApplications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);
  const [filter, setFilter] = useState('all');
  const [student, setStudent] = useState('all');

  const loadApplications = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      setApplications(await fetchApplications());
    } catch (err) {
      setError(err.message || 'We could not load your applications.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  // A message from another page (for example "Application withdrawn."), shown once
  useEffect(() => {
    if (!notice) return undefined;
    setSuccessMsg(notice);
    onNoticeShown?.();
    return undefined;
  }, [notice, onNoticeShown]);

  // Who the applications are for, so a family with several students can look at one
  const students = useMemo(() => {
    const seen = new Map();
    applications.forEach((a) => { if (a.StudentID) seen.set(String(a.StudentID), a.ApplicantName); });
    return [...seen.entries()];
  }, [applications]);

  const counts = useMemo(() => {
    const result = { all: applications.length };
    FILTERS.slice(1).forEach((f) => { result[f.id] = applications.filter((a) => filterOf(a) === f.id).length; });
    return result;
  }, [applications]);

  const shown = sortApplications(
    applications.filter(
      (a) => (filter === 'all' || filterOf(a) === filter) && (student === 'all' || String(a.StudentID) === student)
    )
  );
  const filtered = filter !== 'all' || student !== 'all';

  return (
    <div className="w-full animate-fade-in">
      <PageHeader
        context={user?.FamilyID && <>Family ID <span className="font-mono text-slate-400">{user.FamilyID}</span></>}
        title="Applications"
        description="Everyone in your family sees the same list."
        meta={!isLoading && counts.attention > 0 && (
          <span className="inline-flex items-center gap-1.5 font-medium text-warning-300">
            <AlertTriangle className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
            {counts.attention === 1 ? '1 application needs your action' : `${counts.attention} applications need your action`}
          </span>
        )}
        actions={
          <Button variant="primary" icon={Plus} onClick={() => onStartApply?.(null)}>
            New application
          </Button>
        }
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-4">
        {successMsg && <Alert type="success" onDismiss={() => setSuccessMsg(null)}>{successMsg}</Alert>}
        {error && (
          <Alert type="error" onDismiss={() => setError(null)}>
            {error}{' '}
            <button type="button" onClick={loadApplications} className="underline cursor-pointer font-medium">Try again</button>
          </Alert>
        )}

        {/* Filters, only when there is something to filter */}
        {!isLoading && applications.length > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex flex-wrap gap-1 rounded-lg border border-slate-800 bg-slate-900 p-1" role="group" aria-label="Show applications">
              {FILTERS.filter((f) => f.id === 'all' || counts[f.id] > 0).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  aria-pressed={filter === f.id}
                  className={`min-h-9 px-3 rounded-md text-sm transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                    filter === f.id
                      ? 'bg-slate-800 text-white font-medium'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {f.label} <span className="ml-0.5 tabular-nums text-slate-500">{counts[f.id]}</span>
                </button>
              ))}
            </div>
            {students.length > 1 && (
              <div>
                <label htmlFor="student-filter" className="sr-only">Show applications for</label>
                <SelectBox
                  id="student-filter"
                  value={student}
                  onChange={(e) => setStudent(e.target.value)}
                  className="h-11 px-3 rounded-lg bg-slate-900 border border-slate-700 text-sm text-slate-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                >
                  <option value="all">Everyone</option>
                  {students.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </SelectBox>
              </div>
            )}
          </div>
        )}

        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3" role="status">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading your applications…</p>
          </div>
        ) : applications.length === 0 && error ? (
          // The list did not load, so do not say there are none. The message above has Try again.
          <Card glass className="rounded-xl py-10 px-6 text-center">
            <CardBody className="max-w-md mx-auto flex flex-col items-center gap-3">
              <p className="text-sm text-slate-300">We could not load your applications. They have not been lost.</p>
              <Button variant="secondary" size="sm" onClick={loadApplications}>Try again</Button>
            </CardBody>
          </Card>
        ) : applications.length === 0 ? (
          <Card glass className="rounded-xl py-14 px-6 text-center">
            <CardBody className="max-w-md mx-auto flex flex-col items-center gap-4">
              <div className="w-12 h-12 rounded-xl bg-slate-800 text-slate-400 flex items-center justify-center" aria-hidden="true">
                <FileText className="w-6 h-6" strokeWidth={1.5} aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-white mb-1 text-balance">No applications yet</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Apply for a merit scholarship for a student in your family. Education loans are available only for graduation and post-graduation students.
                </p>
              </div>
              <Button variant="primary" icon={Plus} onClick={() => onStartApply?.(null)} className="mt-2">
                Start an application
              </Button>
            </CardBody>
          </Card>
        ) : shown.length === 0 ? (
          <Card glass className="rounded-xl py-10 px-6 text-center">
            <CardBody className="flex flex-col items-center gap-3">
              <p className="text-sm text-slate-300">No applications match this.</p>
              {filtered && (
                <Button variant="secondary" size="sm" onClick={() => { setFilter('all'); setStudent('all'); }}>Show all</Button>
              )}
            </CardBody>
          </Card>
        ) : (
          shown.map((app, index) => {
            const amount = amountOf(app);
            const filed = formatDate(app.SubmittedDate);
            const status = normalizeStatus(app.Status);
            const attention = status === 'returned';
            const Icon = ICON[status] || Clock;
            const reason = status === 'returned' ? reasonOf(app) : '';
            const updated = app.UpdatedAt && new Date(app.UpdatedAt) > new Date(app.SubmittedDate) ? timeAgo(app.UpdatedAt) : null;
            const finished = filterOf(app) === 'closed';
            const firstFinished = finished && index > 0 && filterOf(shown[index - 1]) !== 'closed';
            if (finished) {
              return (
                <Fragment key={app.AppID || app.AppUID}>
                  {firstFinished && <h3 className="mt-6 text-sm font-medium text-slate-400">Finished</h3>}
                  <FinishedRow app={app} onOpen={onOpenApplication} />
                </Fragment>
              );
            }
            return (
              <article
                key={app.AppID || app.AppUID}
                className={`group relative rounded-xl glass-panel px-5 py-4 flex flex-col gap-4 transition-colors duration-150 hover:border-slate-700 focus-within:ring-2 focus-within:ring-brand-400 ${attention ? '!border-warning-700/60' : ''}`}
              >
                {/* What it is, and where it stands */}
                <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-medium">
                      <button
                        type="button"
                        onClick={() => onOpenApplication?.(app)}
                        className="text-left text-white group-hover:text-brand-300 cursor-pointer rounded transition-colors duration-150 focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
                      >
                        {app.Category} for {app.ApplicantName}
                      </button>
                    </h3>
                    {(app.CourseName || app.InstitutionName) && (
                      <p className="mt-0.5 text-sm text-slate-400">{[app.CourseName, app.InstitutionName].filter(Boolean).join(' · ')}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-4">
                    {amount.main && (
                      <p className="text-right">
                        <span className="block text-base font-semibold text-white tabular-nums">{amount.main}</span>
                        <span className="block text-xs text-slate-500">{amount.note}</span>
                      </p>
                    )}
                    <Badge variant={statusVariant(app.Status)} size="sm" className="flex-shrink-0">
                      <Icon className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                      {statusLabel(app.Status, app.CurrentStep)}
                    </Badge>
                    <ChevronRight className="hidden sm:block w-4 h-4 text-slate-600 group-hover:text-slate-400 transition-colors duration-150" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                </div>

                <ApplicationStepBar app={app} />
                {/* After approval the stage alone does not say it: whether payment is still being arranged, or part paid */}
                {status === 'approved' && <p className="-mt-2 text-sm text-slate-300">{progressMessage(app)}</p>}

                {/* Only when the family has to act: what the office asked, and the way to fix it */}
                {attention && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning-950/30 px-4 py-3">
                    <p className="min-w-0 text-sm text-slate-200">
                      <span className="font-medium text-warning-300">Sent back. </span>
                      {reason ? <>The office says: “{reason}”</> : progressMessage(app)}
                    </p>
                    <Button size="sm" variant="primary" onClick={() => onOpenApplication?.(app)} className="relative z-10">Fix and send again</Button>
                  </div>
                )}

                <p className="text-xs text-slate-500">
                  {app.AppUID && <span className="font-mono">{app.AppUID}</span>}
                  {[filed && `Sent ${filed}`, updated && `Updated ${updated}`].filter(Boolean).map((t) => <Fragment key={t}><span aria-hidden="true"> · </span>{t}</Fragment>)}
                </p>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
