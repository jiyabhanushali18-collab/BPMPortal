// src/pages/ApplicationsHubPage.jsx — Loan & scholarship applications

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchMemberApplications } from '../services/applicationService';
import { Card, CardBody } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { ApplicationProgress } from '../components/applications/ApplicationProgress';
import {
  normalizeStatus,
  statusVariant,
  statusLabel,
  progressMessage,
  formatAmount,
  formatDate,
} from '../utils/applications';
import { FileText, Plus } from 'lucide-react';

export function ApplicationsHubPage({ onStartApply, onOpenApplication, notice, onNoticeShown }) {
  const { user } = useAuth();
  const [applications, setApplications] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [successMsg, setSuccessMsg] = useState(null);

  const memberId = user?.MemberID;

  const loadApplications = useCallback(async () => {
    if (!memberId) return;
    setIsLoading(true);
    setError(null);
    try {
      const data = await fetchMemberApplications(memberId);
      setApplications(data);
    } catch (err) {
      setError(err.message || 'Failed to load applications.');
    } finally {
      setIsLoading(false);
    }
  }, [memberId]);

  useEffect(() => {
    loadApplications();
  }, [loadApplications]);

  // A message from the apply page, shown once
  useEffect(() => {
    if (!notice) return;
    setSuccessMsg(notice);
    onNoticeShown?.();
    const timer = setTimeout(() => setSuccessMsg(null), 6000);
    return () => clearTimeout(timer);
  }, [notice, onNoticeShown]);

  const sorted = [...applications].sort(
    (a, b) => new Date(b.SubmittedDate || 0) - new Date(a.SubmittedDate || 0)
  );
  const inProgress = applications.filter((a) => ['submitted', 'review'].includes(normalizeStatus(a.Status))).length;
  const approved = applications.filter((a) => normalizeStatus(a.Status) === 'approved').length;

  return (
    <div className="w-full animate-fade-in">
      {/* Header band */}
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col md:flex-row md:items-end justify-between gap-6">
          <div className="min-w-0">
            <h2 className="text-3xl sm:text-4xl font-bold font-display tracking-tight text-white">
              Applications
            </h2>
            <p className="mt-2 text-sm text-slate-400 max-w-xl">
              Interest-free education loans and merit scholarships under Policy 2023–24.
            </p>
            {!isLoading && applications.length > 0 && (
              <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <div className="flex items-baseline gap-1.5">
                  <dd className="font-semibold text-slate-100 tabular-nums">{inProgress}</dd>
                  <dt className="text-slate-400">in progress</dt>
                </div>
                <div className="flex items-baseline gap-1.5">
                  <dd className="font-semibold text-slate-100 tabular-nums">{approved}</dd>
                  <dt className="text-slate-400">approved</dt>
                </div>
              </dl>
            )}
          </div>

          <Button
            variant="primary"
            icon={Plus}
            onClick={() => onStartApply?.(null)}
            className="flex-shrink-0 self-start md:self-auto"
          >
            New application
          </Button>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-4">
        {successMsg && <Alert type="success" onDismiss={() => setSuccessMsg(null)}>{successMsg}</Alert>}
        {error && <Alert type="error" onDismiss={() => setError(null)}>{error}</Alert>}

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
        ) : (
          sorted.map((app) => {
            const amount = formatAmount(app.AmountRequested);
            const filed = formatDate(app.SubmittedDate);
            const rejected = normalizeStatus(app.Status) === 'rejected';
            return (
              <article key={app.AppID || app._id || app.AppUID} className="rounded-xl glass-panel">
                <div className="px-6 pt-5 pb-6 flex flex-col gap-6">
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
                    <div className="flex-shrink-0 flex flex-col items-end gap-1.5">
                      {amount && <span className="text-lg font-semibold text-white tabular-nums">{amount}</span>}
                      <Badge variant={statusVariant(app.Status)} size="sm">{statusLabel(app.Status)}</Badge>
                    </div>
                  </div>

                  <ApplicationProgress app={app} />
                </div>

                <div className="px-6 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
                  <span className="text-slate-500">
                    {[filed && `Filed ${filed}`, app.AppUID, app.AcademicYear && `AY ${app.AcademicYear}`]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                    {app.DocsRequired > 0 && (
                      <span className={app.DocsUploaded < app.DocsRequired ? 'text-warning-400' : 'text-slate-400'}>
                        {app.DocsUploaded} of {app.DocsRequired} documents added
                      </span>
                    )}
                    <span className={`font-medium ${rejected ? 'text-danger-400' : 'text-slate-300'}`}>
                      {progressMessage(app)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenApplication?.(app)}
                      className="font-medium text-brand-400 hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                      {app.DocsUploaded < app.DocsRequired ? 'Add documents' : 'View details'} →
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
