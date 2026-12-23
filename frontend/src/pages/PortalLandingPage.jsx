import { i18nT, useTr } from "../i18n";
// src/pages/PortalLandingPage.jsx — The dashboard: what needs the family, where each application has reached, and who is
// in the family. For staff, first what is waiting for them.

import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchFamilyMembers } from '../services/familyService';
import { fetchApplications } from '../services/applicationService';
import { Alert } from '../components/common/Alert';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/layout/PageHeader';
import { getInitials, sortMembers, isStudentMember, relationOf } from '../utils/family';
import { ApplicationProgress } from '../components/applications/ApplicationProgress';
import { normalizeStatus, statusVariant, statusLabel, amountOf } from '../utils/applications';
import { useReviewSummary } from '../hooks/useReviewSummary';
import { ROLE_LABELS } from '../utils/roles';
import { GraduationCap, ArrowRight, AlertTriangle, ChevronRight, FileText, Users } from 'lucide-react';
const linkCls = 'inline-flex items-center gap-1 text-sm font-medium text-brand-300 hover:text-brand-200 cursor-pointer rounded transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400';

// How many applications the dashboard shows; the rest are one click away
const SHOWN = 3;
export function PortalLandingPage({
  onNavigateTab,
  onStartApply,
  applicationsOpen,
  onOpenApplication
}) {
  const tr = useTr();
  const {
    user
  } = useAuth();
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
    return () => {
      isMounted = false;
    };
  }, [user]);
  if (!user) return null;
  const go = tab => onNavigateTab && onNavigateTab(tab);
  const firstName = (user.Name || 'Member').split(' ')[0];
  const recent = apps ? [...apps].sort((a, b) => new Date(b.SubmittedDate || 0) - new Date(a.SubmittedDate || 0)) : [];
  // Sent back by the office: these need the family first
  const sentBack = recent.filter(a => normalizeStatus(a.Status) === 'returned');
  const latest = recent[0] || null;
  const people = members ? sortMembers(members) : [];
  const studentCount = people.filter(isStudentMember).length;
  return <div className="w-full animate-fade-in">
      <PageHeader context={tr("Namaste, {{name}}", { name: firstName })} title={tr("Dashboard")} meta={user.FamilyID && <>{tr("Family ID")}{" "}<span className="font-mono text-slate-300">{user.FamilyID}</span></>} actions={applicationsOpen && <Button variant="primary" icon={GraduationCap} onClick={() => onStartApply?.(null)}>{tr("Apply for support")}{" "}</Button>} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {!applicationsOpen && <Alert type="info">{tr("Scholarship and loan applications are not open yet. You can add your family members now.")}</Alert>}
        {/* Where things stand: each box opens the page it describes */}
        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4" aria-label={tr("Summary")}>
          {[{
          label: 'Family members',
          value: members ? members.length : '—',
          note: members ? (members.length === 0 ? 'Add your family to get started' : 'People in your household') : '',
          icon: <Users className="w-5 h-5" strokeWidth={1.75} />,
          onClick: () => go('family')
        }, {
          label: 'Students',
          value: members ? studentCount : '—',
          note: members ? (studentCount === 0 ? 'No student added yet' : 'Can apply for support') : '',
          icon: <GraduationCap className="w-5 h-5" strokeWidth={1.75} />,
          onClick: () => go('family')
        }, {
          label: 'Latest application',
          value: apps ? (latest ? statusLabel(latest.Status, latest.CurrentStep) : 'None yet') : '—',
          note: latest ? `${latest.ApplicantName} · ${latest.Category}` : '',
          icon: <FileText className="w-5 h-5" strokeWidth={1.75} />,
          onClick: () => latest ? onOpenApplication?.(latest) : go('applications')
        }].map(({
          label,
          value,
          note,
          icon,
          onClick
        }) => <button key={label} type="button" onClick={onClick} className="rounded-xl glass-panel surface-card-hover p-4 sm:p-5 flex items-center gap-3.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
              <span className="w-10 h-10 rounded-lg accent-icon-badge flex items-center justify-center flex-shrink-0" aria-hidden="true">
                {icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-medium text-slate-400 truncate">{i18nT(label)}</span>
                <span className="block mt-0.5 text-xl font-semibold text-white tabular-nums truncate">{i18nT(value)}</span>
                {note && <span className="block text-xs text-slate-500 truncate">{i18nT(note)}</span>}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-600 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
            </button>)}
        </section>
        {/* For reviewers: what is waiting for them */}
        {summary && <section className="rounded-xl surface-highlight border border-brand-400/30 shadow-card px-5 py-4 flex flex-wrap items-center justify-between gap-4" aria-label={tr("Waiting for you")}>
            <div className="flex items-baseline gap-3">
              <span className="text-[28px] leading-9 font-semibold text-white tabular-nums">{summary.waiting}</span>
              <div>
                <p className="text-sm font-medium text-white">
                  {summary.canDecide ? summary.waiting === 1 ? tr("application is waiting for you") : tr("applications are waiting for you") : summary.waiting === 1 ? tr("application is open") : tr("applications are open")}
                </p>
                <p className="text-sm text-slate-400">
                  {summary.waiting === 0 ? `Nothing needs you right now, ${ROLE_LABELS[user.Role]}.` : summary.oldestWaitingDays > 0 ? `The oldest has been waiting ${summary.oldestWaitingDays} ${summary.oldestWaitingDays === 1 ? 'day' : 'days'}.` : tr("All of them arrived today.")}
                  {summary.forPayment > 0 && ` ${summary.forPayment} approved, waiting for payment.`}
                </p>
              </div>
            </div>
            <Button variant={summary.waiting > 0 ? 'primary' : 'secondary'} size="sm" onClick={() => go('review')}>
              {summary.waiting > 0 ? tr("Open the queue") : tr("See the queue")}
            </Button>
          </section>}

        {/* What needs the family, before anything else */}
        {(sentBack.length > 0 || members && members.length === 0) && <section aria-labelledby="needs-you" className="rounded-xl border border-warning-800/50 bg-warning-950/30">
            <h2 id="needs-you" className="px-5 pt-4 flex items-center gap-2 text-sm font-medium text-warning-300">
              <AlertTriangle className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />{tr("Needs you")}{" "}</h2>
            <ul className="mt-2 pb-2">
              {members && members.length === 0 && <li className="px-5 py-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-slate-200">{tr("Add your family members to get started.")}</p>
                  <Button variant="secondary" size="sm" onClick={() => go('family')}>{tr("Add family")}</Button>
                </li>}
              {sentBack.map(a => <li key={a.AppID} className="px-5 py-2 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-slate-200 min-w-0">{i18nT("The office sent")}{" "}<span className="font-medium text-white">{a.ApplicantName}’s {a.Category.toLowerCase()}</span>{" "}{i18nT("back. Please fix what it asks and send it again.")}{" "}</p>
                  <Button variant="secondary" size="sm" onClick={() => onOpenApplication?.(a)}>{i18nT("See what to fix")}</Button>
                </li>)}
            </ul>
          </section>}

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_20rem] gap-8 items-start">
          {/* Applications, each with its stage track */}
          <section aria-labelledby="apps-title" className="min-w-0">
            <div className="mb-3 flex items-baseline justify-between gap-4">
              <h2 id="apps-title" className="text-base font-semibold text-white">{tr("Applications")}{" "}{apps && apps.length > 0 && <span className="ml-1 text-sm font-normal text-slate-500 tabular-nums">{apps.length}</span>}
              </h2>
              {apps && apps.length > 0 && <button type="button" onClick={() => go('applications')} className={linkCls}>{tr("See all")}{" "}<ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
                </button>}
            </div>

            {recent.length > 0 ? <ul className="flex flex-col gap-3">
                {recent.slice(0, SHOWN).map(a => {
              const amount = amountOf(a);
              return <li key={a.AppID} className="rounded-xl glass-panel p-5 flex flex-col gap-5">
                      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                        <div className="min-w-0">
                          <h3 className="text-base font-medium">
                            <button type="button" onClick={() => onOpenApplication?.(a)} className="text-left text-white hover:text-brand-300 cursor-pointer rounded transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                              {a.ApplicantName}<span className="text-slate-500 font-normal"> · {tr(a.Category)}</span>
                            </button>
                          </h3>
                          <p className="mt-0.5 text-sm text-slate-400">
                            {a.CourseName && <>{a.CourseName} · </>}
                            <span className="font-mono text-xs text-slate-500">{a.AppUID}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          {amount.main && <span className="text-right">
                              <span className="block text-base font-semibold text-white tabular-nums">{amount.main}</span>
                              <span className="block text-xs text-slate-500">{i18nT(amount.note)}</span>
                            </span>}
                          <Badge variant={statusVariant(a.Status)} size="sm">{statusLabel(a.Status, a.CurrentStep)}</Badge>
                        </div>
                      </div>
                      <ApplicationProgress app={a} />
                    </li>;
            })}
              </ul> : <div className="rounded-xl glass-panel px-5 py-8">
                <p className="text-base font-medium text-white">{apps ? tr("No applications yet") : tr("Loading your applications…")}</p>
                {apps && applicationsOpen && <>
                    <p className="mt-1 text-sm text-slate-400 max-w-md">{tr("Interest-free education loans and merit scholarships are available under Policy 2023–24.")}</p>
                    <Button variant="secondary" size="sm" onClick={() => onStartApply?.(null)} className="mt-4">{tr("Start an application")}</Button>
                  </>}
              </div>}
          </section>

          {/* The family, by name */}
          <section aria-labelledby="family-title" className="min-w-0">
            <div className="mb-3 flex items-baseline justify-between gap-4">
              <h2 id="family-title" className="text-base font-semibold text-white">{tr("Your family")}{" "}{members && <span className="ml-1 text-sm font-normal text-slate-500 tabular-nums">{members.length}</span>}
              </h2>
              <button type="button" onClick={() => go('family')} className={linkCls}>{tr("Family Hub")}{" "}<ArrowRight className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
            {people.length > 0 ? <ul className="rounded-xl glass-panel divide-y divide-slate-800 overflow-hidden">
                {people.map(m => <li key={m.FamilyMemberID || m._id || m.Name}>
                    <button type="button" onClick={() => go('family')} className="w-full min-h-14 px-4 py-2 flex items-center gap-3 text-left cursor-pointer transition-colors duration-150 hover:bg-slate-800/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400">
                      <span className="w-8 h-8 rounded-full accent-icon-badge flex items-center justify-center flex-shrink-0 text-xs font-semibold" aria-hidden="true">
                        {getInitials(m.Name)}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-slate-100">{m.Name}</span>
                        <span className="block truncate text-xs text-slate-500">{relationOf(m, people, {
                      me: user
                    })}{isStudentMember(m) ? tr("· Student") : ''}</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-600 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </li>)}
              </ul> : <div className="rounded-xl glass-panel px-5 py-6 text-sm text-slate-400">
                {members ? tr("Nobody is listed yet.") : tr("Loading your family…")}
              </div>}
          </section>
        </div>
      </div>
    </div>;
}