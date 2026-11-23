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
import { FileText, Plus, Clock, CheckCircle2, AlertTriangle, XCircle, MinusCircle } from 'lucide-react';
import { getInitials } from '../utils/family';
import { timeAgo } from '../utils/queue';
import { SelectBox } from '../components/common/FormControls';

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
    <article className="relative rounded-xl glass-panel px-4 sm:px-5 py-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4 transition-colors hover:border-brand-700 focus-within:ring-2 focus-within:ring-brand-400">
      <div className="flex items-start gap-3 min-w-0 flex-1">
        <span className="w-9 h-9 rounded-full bg-brand-900 text-brand-200 flex items-center justify-center flex-shrink-0 text-xs font-semibold" aria-hidden="true">
          {getInitials(app.ApplicantName)}
        </span>
        <div className="min-w-0">
          <h3 className="text-base font-semibold">
            <button
              type="button"
              onClick={() => onOpen?.(app)}
              className="text-left text-white hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
            >
              {app.Category} for {app.ApplicantName}
            </button>
          </h3>
          {(app.CourseName || app.InstitutionName) && (
            <p className="text-sm text-slate-300">{[app.CourseName, app.InstitutionName].filter(Boolean).join(' · ')}</p>
          )}
          {reason && (
            <p className="mt-1 text-sm text-slate-200">
              <span className="text-slate-400">Reason: </span>{reasonOf(app) ? `“${reason}”` : reason}
            </p>
          )}
          <p className="mt-0.5 text-xs text-slate-400">{[app.AppUID, filed && `Sent ${filed}`, updated && `Updated ${updated}`].filter(Boolean).join(' · ')}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 sm:flex-shrink-0 pl-12 sm:pl-0">
        <Badge variant={statusVariant(app.Status)} size="sm">
          <Icon className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
          {statusLabel(app.Status, app.CurrentStep)}
        </Badge>
        {amount.main && (
          <p className="sm:text-right">
            <span className="text-base font-semibold text-white tabular-nums">{amount.main}</span>
            <span className="ml-1.5 sm:ml-0 sm:block text-xs text-slate-400">{amount.note}</span>
          </p>
        )}
        <Button size="sm" variant="secondary" onClick={() => onOpen?.(app)} className="relative z-10 min-h-11">View details</Button>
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
      {/* Header band */}
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="min-w-0">
            {user?.FamilyID && <p className="text-sm font-medium text-brand-300">Family ID {user.FamilyID}</p>}
            <h2 className="mt-1 text-3xl sm:text-4xl font-bold font-display tracking-tight text-white">
              Applications
            </h2>
            <p className="mt-2 text-sm text-slate-300 max-w-xl">Everyone in your family sees the same list.</p>
            {!isLoading && counts.attention > 0 && (
              <p className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-warning-300">
                <AlertTriangle className="w-4 h-4" aria-hidden="true" />
                {counts.attention === 1 ? '1 application needs your action' : `${counts.attention} applications need your action`}
              </p>
            )}
          </div>

          <Button variant="primary" icon={Plus} onClick={() => onStartApply?.(null)} className="flex-shrink-0 self-start md:self-auto">
            New application
          </Button>
        </div>
      </section>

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
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show applications">
              {FILTERS.filter((f) => f.id === 'all' || counts[f.id] > 0).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setFilter(f.id)}
                  aria-pressed={filter === f.id}
                  className={`min-h-11 px-4 rounded-full text-sm border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
                    filter === f.id
                      ? 'bg-brand-600 border-brand-600 text-on-brand font-medium'
                      : 'border-slate-700 text-slate-300 hover:border-brand-500 hover:text-white'
                  }`}
                >
                  {f.label} <span className="tabular-nums opacity-80">{counts[f.id]}</span>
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
              <div className="w-14 h-14 rounded-full bg-brand-950 text-brand-300 flex items-center justify-center" aria-hidden="true">
                <FileText className="w-7 h-7" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-white mb-1 text-balance">No applications yet</h3>
                <p className="text-sm text-slate-400 leading-relaxed">
                  Apply for an education loan or a merit scholarship for any student in your family.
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
            // The box says something new only when the family has to act, or when there is an amount to show;
            // anywhere else it would repeat the badge and the step line above it
            const hasNote = attention || amount.main;
            if (finished) {
              return (
                <Fragment key={app.AppID || app.AppUID}>
                  {firstFinished && <h3 className="mt-4 text-sm font-medium text-slate-300">Finished</h3>}
                  <FinishedRow app={app} onOpen={onOpenApplication} />
                </Fragment>
              );
            }
            return (
              <article
                key={app.AppID || app.AppUID}
                className={`relative rounded-xl glass-panel ${attention ? 'ring-1 ring-warning-600' : ''} transition-colors hover:border-brand-700 focus-within:ring-2 focus-within:ring-brand-400`}
              >
                <div className="px-5 sm:px-6 pt-5 pb-5 flex flex-col gap-4">
                  <div className="flex flex-col-reverse items-start gap-3 sm:flex-row sm:justify-between sm:gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <span
                        className="w-11 h-11 rounded-full bg-brand-900 text-brand-200 flex items-center justify-center flex-shrink-0 text-sm font-semibold"
                        aria-hidden="true"
                      >
                        {getInitials(app.ApplicantName)}
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-lg font-semibold">
                          <button
                            type="button"
                            onClick={() => onOpenApplication?.(app)}
                            className="text-left text-white hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none after:absolute after:inset-0 after:rounded-xl"
                          >
                            {app.Category} for {app.ApplicantName}
                          </button>
                        </h3>
                        {(app.CourseName || app.InstitutionName) && (
                          <p className="mt-0.5 text-sm text-slate-300">{[app.CourseName, app.InstitutionName].filter(Boolean).join(' · ')}</p>
                        )}
                      </div>
                    </div>
                    <Badge variant={statusVariant(app.Status)} size="sm" className="flex-shrink-0">
                      <Icon className="w-3.5 h-3.5 mr-1" aria-hidden="true" />
                      {statusLabel(app.Status, app.CurrentStep)}
                    </Badge>
                  </div>

                  <ApplicationStepBar app={app} />

                  {hasNote && (
                    <div className={`rounded-lg border px-4 py-3 flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-4 ${attention ? 'border-warning-800 bg-warning-950/40' : 'border-slate-800 bg-slate-950/40'}`}>
                      <div className="min-w-0 text-sm">
                        <p className={attention ? 'font-medium text-warning-300' : 'text-slate-300'}>{progressMessage(app)}</p>
                        {reason && (
                          <p className="mt-1 text-slate-200">
                            <span className="text-slate-400">The office says: </span>“{reason}”
                          </p>
                        )}
                      </div>
                      {amount.main && (
                        <div className="flex-shrink-0 sm:text-right">
                          <p className="text-xl font-semibold text-white tabular-nums">{amount.main}</p>
                          <p className="text-xs text-slate-400">{amount.note}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="px-5 sm:px-6 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
                  <div className="min-w-0 text-slate-400">
                    {app.AppUID && (
                      <p className="font-medium text-slate-200">
                        <span className="font-normal text-slate-400">Reference </span>{app.AppUID}
                      </p>
                    )}
                    <p>{[filed && `Sent ${filed}`, updated && `Updated ${updated}`].filter(Boolean).join(' · ')}</p>
                  </div>
                  <Button
                    size="sm"
                    variant={attention ? 'primary' : 'secondary'}
                    onClick={() => onOpenApplication?.(app)}
                    className="relative z-10"
                  >
                    {attention ? 'Fix and send again' : 'View details'}
                  </Button>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
