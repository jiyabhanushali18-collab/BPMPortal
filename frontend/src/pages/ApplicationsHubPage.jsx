// src/pages/ApplicationsHubPage.jsx — The household's loan and scholarship applications

import { useState, useEffect, useCallback, useMemo } from 'react';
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
import { FileText, Plus } from 'lucide-react';
import { SelectBox } from '../components/common/FormControls';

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
    const timer = setTimeout(() => setSuccessMsg(null), 6000);
    return () => clearTimeout(timer);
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
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="min-w-0">
            {user?.FamilyID && <p className="text-sm font-medium text-brand-300">Family ID {user.FamilyID}</p>}
            <h2 className="mt-1 text-3xl sm:text-4xl font-bold font-display tracking-tight text-white">
              Applications
            </h2>
            <p className="mt-2 text-sm text-slate-400 max-w-xl">
              Interest-free education loans and merit scholarships under Policy 2023–24. Everyone in your family sees the same list.
            </p>
            {!isLoading && applications.length > 0 && (
              <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <div className="flex items-baseline gap-1.5">
                  <dd className="font-semibold text-slate-100 tabular-nums">{counts.progress + counts.attention}</dd>
                  <dt className="text-slate-400">in progress</dt>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <dd className="font-semibold text-slate-100 tabular-nums">{counts.approved}</dd>
                  <dt className="text-slate-400">approved</dt>
                </div>
                {counts.attention > 0 && (
                  <div className="flex items-baseline gap-1.5">
                    <dd className="font-semibold text-warning-400 tabular-nums">{counts.attention}</dd>
                    <dt className="text-slate-400">{counts.attention === 1 ? 'needs your attention' : 'need your attention'}</dt>
                  </div>
                )}
              </dl>
            )}
          </div>

          <Button variant="primary" icon={Plus} onClick={() => onStartApply?.(null)} className="flex-shrink-0 self-start md:self-auto">
            New application
          </Button>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-4">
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
                  className={`px-3 py-1.5 rounded-full text-sm border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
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
                  className="h-9 px-3 rounded-lg bg-slate-900 border border-slate-700 text-sm text-slate-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
                >
                  <option value="all">Everyone</option>
                  {students.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </SelectBox>
              </div>
            )}
          </div>
        )}

        {isLoading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading your applications…</p>
          </div>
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
          shown.map((app) => {
            const amount = amountOf(app);
            const filed = formatDate(app.SubmittedDate);
            const status = normalizeStatus(app.Status);
            const attention = status === 'returned';
            return (
              <article
                key={app.AppID || app.AppUID}
                className={`rounded-xl glass-panel ${attention ? 'border-warning-800/70' : ''}`}
              >
                <div className="px-5 sm:px-6 pt-5 pb-5 flex flex-col gap-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <h3 className="text-lg font-semibold">
                        <button
                          type="button"
                          onClick={() => onOpenApplication?.(app)}
                          className="text-left text-white hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                        >
                          {app.Category}{app.CourseName ? ` — ${app.CourseName}` : ''}
                        </button>
                      </h3>
                      <p className="text-sm text-slate-400">
                        For {app.ApplicantName}
                        {app.InstitutionName && ` · ${app.InstitutionName}`}
                      </p>
                    </div>
                    <div className="flex-shrink-0 flex flex-col items-end gap-1.5 text-right">
                      <span className="text-lg font-semibold text-white tabular-nums">{amount.main}</span>
                      <span className="-mt-1 text-xs text-slate-500">{amount.note}</span>
                      <Badge variant={statusVariant(app.Status)} size="sm">{statusLabel(app.Status)}</Badge>
                    </div>
                  </div>

                  <ApplicationStepBar app={app} />
                </div>

                <div className="px-5 sm:px-6 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
                  <span className="text-slate-500">
                    {[filed && `Sent ${filed}`, app.AppUID].filter(Boolean).join(' · ')}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span className={attention ? 'text-warning-400 font-medium' : status === 'rejected' ? 'text-danger-400' : 'text-slate-300'}>
                      {progressMessage(app)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenApplication?.(app)}
                      className="font-medium text-brand-400 hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                      {attention ? 'Fix and send again' : 'View details'} →
                    </button>
                  </span>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
