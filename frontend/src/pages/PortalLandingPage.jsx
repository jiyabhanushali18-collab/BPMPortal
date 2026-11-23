// src/pages/PortalLandingPage.jsx — Member Dashboard

import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchFamilyMembers } from '../services/familyService';
import { fetchApplications } from '../services/applicationService';
import { Card, CardHeader, CardBody } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { getInitials } from '../utils/family';
import { ApplicationProgress } from '../components/applications/ApplicationProgress';
import { normalizeStatus, statusVariant, statusLabel, amountOf } from '../utils/applications';
import { useReviewSummary } from '../hooks/useReviewSummary';
import { ROLE_LABELS } from '../utils/roles';
import { GraduationCap, ArrowRight } from 'lucide-react';

export function PortalLandingPage({ onNavigateTab, onStartApply, onOpenApplication }) {
  const { user } = useAuth();
  const [members, setMembers] = useState(null);
  const [apps, setApps] = useState(null);
  // For reviewers: how many applications are waiting for them (nothing for family members)
  const summary = useReviewSummary(user, 'home');

  useEffect(() => {
    let isMounted = true;
    async function loadStats() {
      if (user?.FamilyID) {
        try {
          const data = await fetchFamilyMembers(user.FamilyID);
          if (isMounted) setMembers(data);
        } catch (err) {
          console.warn('Could not load family members:', err.message);
        }
      }
      if (user?.MemberID) {
        try {
          const data = await fetchApplications();
          if (isMounted) setApps(data);
        } catch (err) {
          console.warn('Could not load applications:', err.message);
        }
      }
    }
    loadStats();
    return () => { isMounted = false; };
  }, [user]);

  if (!user) return null;

  const go = (tab) => onNavigateTab && onNavigateTab(tab);
  const firstName = (user.Name || 'Member').split(' ')[0];

  const latestApp = apps?.length
    ? [...apps].sort((a, b) => new Date(b.SubmittedDate || 0) - new Date(a.SubmittedDate || 0))[0]
    : null;

  // Only one suggestion at a time, and only while something is left to do
  const nextStep =
    members && members.length === 0
      ? { text: 'Add your family members to get started.', action: 'Add family', tab: 'family' }
      : null;

  return (
    <div className="w-full animate-fade-in">
      {/* Greeting */}
      <section className="bg-brand-950 border-b border-brand-900">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div>
            {/* <h1> on the login page lives in Header; h2 is correct here */}
            <h2 className="text-3xl sm:text-4xl font-bold font-display tracking-tight text-white">
              Namaste, {firstName}
            </h2>
            {user.FamilyID && (
              <p className="mt-2 text-sm text-slate-400">
                Family ID <span className="font-medium text-slate-200 tabular-nums">{user.FamilyID}</span>
              </p>
            )}
          </div>
          <Button variant="primary" icon={GraduationCap} onClick={() => onStartApply?.(null)} className="self-start sm:self-auto">
            Apply for support
          </Button>
        </div>
      </section>

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {/* For reviewers: what is waiting for them */}
        {summary && (
          <section
            className="rounded-xl border border-brand-900 bg-brand-950/40 px-5 py-4 flex flex-wrap items-center justify-between gap-4"
            aria-label="Waiting for you"
          >
            <div className="flex items-center gap-4">
              <span className="text-4xl font-bold font-display text-white tabular-nums">{summary.waiting}</span>
              <div>
                <p className="text-sm font-medium text-white">
                  {summary.canDecide
                    ? summary.waiting === 1 ? 'application is waiting for you' : 'applications are waiting for you'
                    : summary.waiting === 1 ? 'application is open' : 'applications are open'}
                </p>
                <p className="text-sm text-slate-400">
                  {summary.waiting === 0
                    ? `Nothing needs you right now, ${ROLE_LABELS[user.Role]}.`
                    : summary.oldestWaitingDays > 0
                      ? `The oldest has been waiting ${summary.oldestWaitingDays} ${summary.oldestWaitingDays === 1 ? 'day' : 'days'}.`
                      : 'All of them arrived today.'}
                  {summary.forPayment > 0 && ` ${summary.forPayment} approved, waiting for payment.`}
                </p>
              </div>
            </div>
            <Button variant="primary" size="sm" onClick={() => go('review')}>
              {summary.waiting > 0 ? 'Open the queue' : 'See the queue'}
            </Button>
          </section>
        )}

        {nextStep && (
          <div className="rounded-xl glass-panel px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-slate-200">{nextStep.text}</p>
            <Button variant="primary" size="sm" onClick={() => go(nextStep.tab)} className="self-start sm:self-auto">
              {nextStep.action}
            </Button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Latest application */}
          <Card glass className="rounded-xl lg:col-span-2 flex flex-col">
            <CardHeader className="px-6 py-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Latest application</h3>
              <button
                type="button"
                onClick={() => go('applications')}
                className="text-sm font-medium text-brand-400 hover:text-brand-300 inline-flex items-center gap-1 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                View all <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </CardHeader>
            <CardBody className="px-6 py-6 flex-1">
              {latestApp ? (
                <div className="flex flex-col gap-6">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-lg font-semibold">
                        <button
                          type="button"
                          onClick={() => onOpenApplication?.(latestApp)}
                          className="text-left text-white hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                        >
                          {latestApp.Category}{latestApp.CourseName ? ` — ${latestApp.CourseName}` : ''}
                        </button>
                      </p>
                      <p className="text-sm text-slate-400 truncate">
                        For {latestApp.ApplicantName}
                        {latestApp.AppUID && <> · <span className="tabular-nums">{latestApp.AppUID}</span></>}
                      </p>
                    </div>
                    <div className="text-right flex-shrink-0 flex flex-col items-end gap-1.5">
                      {amountOf(latestApp).main && (
                        <>
                          <span className="text-lg font-semibold text-white tabular-nums">{amountOf(latestApp).main}</span>
                          <span className="-mt-1 text-xs text-slate-500">{amountOf(latestApp).note}</span>
                        </>
                      )}
                      <Badge variant={statusVariant(latestApp.Status)} size="sm">{statusLabel(latestApp.Status, latestApp.CurrentStep)}</Badge>
                    </div>
                  </div>

                  <ApplicationProgress app={latestApp} />

                  {normalizeStatus(latestApp.Status) === 'returned' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning-950/40 border border-warning-900 px-4 py-3">
                      <p className="text-sm text-slate-200">The office sent this back. Please fix what it asks and send it again.</p>
                      <Button variant="secondary" size="sm" onClick={() => onOpenApplication?.(latestApp)}>
                        See what to fix
                      </Button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="h-full flex flex-col items-start justify-center gap-3">
                  <p className="text-base font-medium text-white">
                    {apps ? 'No applications yet' : 'Applications will appear here'}
                  </p>
                  <p className="text-sm text-slate-400 max-w-sm">
                    Interest-free education loans and merit scholarships are available under Policy 2023–24.
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => onStartApply?.(null)} className="mt-1">
                    Start an application
                  </Button>
                </div>
              )}
            </CardBody>
          </Card>

          {/* Family */}
          <Card glass className="rounded-xl flex flex-col">
            <CardHeader className="px-6 py-4 flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Your family</h3>
              <button
                type="button"
                onClick={() => go('family')}
                className="text-sm font-medium text-brand-400 hover:text-brand-300 inline-flex items-center gap-1 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                Manage <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </CardHeader>
            <CardBody className="px-6 py-6 flex-1 flex flex-col justify-between gap-6">
              <div>
                <span className="text-4xl font-bold font-display text-white tabular-nums">{members ? members.length : '—'}</span>
                <span className="ml-2 text-sm text-slate-400">
                  {members?.length === 1 ? 'member registered' : 'members registered'}
                </span>
              </div>
              {members?.length > 0 && (
                <div className="flex -space-x-2" aria-label={members.map((m) => m.Name).join(', ')}>
                  {members.slice(0, 5).map((m) => (
                    <span
                      key={m.FamilyMemberID || m._id || m.Name}
                      title={m.Name}
                      className="w-10 h-10 rounded-full bg-brand-900 text-brand-200 ring-2 ring-slate-900 flex items-center justify-center text-xs font-semibold"
                    >
                      {getInitials(m.Name)}
                    </span>
                  ))}
                  {members.length > 5 && (
                    <span className="w-10 h-10 rounded-full bg-slate-800 text-slate-300 ring-2 ring-slate-900 flex items-center justify-center text-xs font-semibold">
                      +{members.length - 5}
                    </span>
                  )}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
