// src/pages/ReviewQueuePage.jsx — Staff work queue: what is waiting for the signed-in role

import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchQueue, fetchHouseholds } from '../services/staffService';
import { HouseholdRequests } from '../components/review/HouseholdRequests';
import { Card, CardBody } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { formatAmount, formatDate } from '../utils/applications';
import { ROLE_LABELS, ROLE_JOBS } from '../utils/roles';
import { Inbox } from 'lucide-react';

export function ReviewQueuePage({ onOpen, notice, onNoticeShown }) {
  const { user } = useAuth();
  const [applications, setApplications] = useState(null);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  // New households waiting to be accepted: only the Verifier decides, and an Administrator can look
  const [households, setHouseholds] = useState([]);
  const [canDecideHouseholds, setCanDecideHouseholds] = useState(false);
  const seesHouseholds = user?.Role === 'Verifier' || user?.Role === 'Admin';

  useEffect(() => {
    let ignore = false;
    fetchQueue()
      .then((list) => { if (!ignore) setApplications(list); })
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

  return (
    <div className="w-full animate-fade-in">
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
          <p className="text-sm font-medium text-brand-300">{ROLE_LABELS[user?.Role]}</p>
          <h2 className="mt-1 text-3xl sm:text-4xl font-bold font-display tracking-tight text-white">Review</h2>
          <p className="mt-2 text-sm text-slate-400 max-w-xl">{ROLE_JOBS[user?.Role]}</p>
          {applications && (
            <dl className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              <div className="flex items-baseline gap-1.5">
                <dd className="font-semibold text-slate-100 tabular-nums">{applications.length}</dd>
                <dt className="text-slate-400">
                  {user?.Role === 'Admin'
                    ? (applications.length === 1 ? 'application open' : 'applications open')
                    : (applications.length === 1 ? 'application waiting for you' : 'applications waiting for you')}
                </dt>
              </div>
              {households.length > 0 && (
                <div className="flex items-baseline gap-1.5">
                  <dd className="font-semibold text-slate-100 tabular-nums">{households.length}</dd>
                  <dt className="text-slate-400">{households.length === 1 ? 'new household' : 'new households'}</dt>
                </div>
              )}
              {user?.Role === 'Trustee' && applications.length > 0 && (
                <div className="flex items-baseline gap-1.5">
                  <dd className="font-semibold text-slate-100 tabular-nums">{applications.filter((a) => a.Status === 'Approved').length}</dd>
                  <dt className="text-slate-400">approved, waiting for payment</dt>
                </div>
              )}
              {applications.length > 0 && Math.max(...applications.map((a) => a.WaitingDays)) > 0 && (
                <div className="flex items-baseline gap-1.5">
                  <dt className="text-slate-400">The oldest has waited</dt>
                  <dd className="font-semibold text-slate-100 tabular-nums">
                    {Math.max(...applications.map((a) => a.WaitingDays))} {Math.max(...applications.map((a) => a.WaitingDays)) === 1 ? 'day' : 'days'}
                  </dd>
                </div>
              )}
            </dl>
          )}
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-4">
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

        {applications?.length > 0 && households.length > 0 && (
          <h3 className="text-base font-semibold text-white mt-2">Applications ({applications.length})</h3>
        )}

        {applications?.length === 0 && households.length === 0 && (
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

        {applications?.map((app) => {
          const approvedWaitingForPayment = app.Status === 'Approved';
          return (
            <article key={app.AppID} className="rounded-xl glass-panel">
              <div className="px-5 sm:px-6 py-5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-lg font-semibold">
                    <button
                      type="button"
                      onClick={() => onOpen(app)}
                      className="text-left text-white hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                    >
                      {app.Category} for {app.ApplicantName}
                    </button>
                  </h3>
                  <p className="mt-0.5 text-sm text-slate-400">
                    {[app.AppUID, app.InstitutionName, app.CourseName].filter(Boolean).join(' · ')}
                  </p>
                </div>
                <div className="flex-shrink-0 flex flex-col items-end gap-1.5">
                  <span className="text-lg font-semibold text-white tabular-nums">
                    {formatAmount(approvedWaitingForPayment || app.CurrentStep === 3 ? app.ApprovedAmount || app.AmountRequested : app.AmountRequested)}
                  </span>
                  {approvedWaitingForPayment ? (
                    <Badge variant="success" size="sm">Approved, waiting for payment</Badge>
                  ) : (
                    <Badge variant="brand" size="sm">{app.WaitingDays === 0 ? 'Today' : `${app.WaitingDays} ${app.WaitingDays === 1 ? 'day' : 'days'} waiting`}</Badge>
                  )}
                </div>
              </div>

              <div className="px-5 sm:px-6 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
                <span className="text-slate-500">Sent {formatDate(app.SubmittedDate)}</span>
                <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-300">
                  {app.DocsRequired > 0 && (
                    <span className={app.DocsAccepted < app.DocsRequired ? 'text-warning-400' : 'text-slate-300'}>
                      {app.DocsAccepted} of {app.DocsRequired} documents accepted
                    </span>
                  )}
                  {app.Eligibility && (
                    <span>
                      {app.Eligibility.eligible ? 'Meets the rules' : 'May not meet the rules'}
                      {app.Eligibility.eligibleAmount > 0 && `, up to ${formatAmount(app.Eligibility.eligibleAmount)}`}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpen(app)}
                    className="font-medium text-brand-400 hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    Open →
                  </button>
                </span>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
