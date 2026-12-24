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
import { Stat } from '../components/common/Stat';
import { PageHeader } from '../components/layout/PageHeader';
import { getInitials, sortMembers, isStudentMember, relationOf } from '../utils/family';
import { ApplicationProgress } from '../components/applications/ApplicationProgress';
import { normalizeStatus, statusVariant, statusLabel, amountOf, formatAmount } from '../utils/applications';
import { useReviewSummary } from '../hooks/useReviewSummary';
import { ROLE_LABELS } from '../utils/roles';
import { GraduationCap, AlertTriangle, ChevronRight } from 'lucide-react';
// The way on from a figure: plain text under the number
const linkCls = 'mt-2 text-[13px] font-medium underline underline-offset-4 cursor-pointer rounded transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2';
const onCard = `${linkCls} text-brand-300 decoration-slate-700 hover:decoration-current focus-visible:ring-brand-400`;
const onInk = `${linkCls} text-on-brand decoration-ink-500 hover:decoration-current focus-visible:ring-ink-300`;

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
  const inProgressCount = recent.filter(a => ['submitted', 'review', 'returned'].includes(normalizeStatus(a.Status))).length;
  const approvedCount = recent.filter(a => ['approved', 'paid'].includes(normalizeStatus(a.Status))).length;
  const sanctionedTotal = recent.reduce((sum, a) => sum + (['approved', 'paid'].includes(normalizeStatus(a.Status)) ? Number(a.ApprovedAmount || 0) : 0), 0);
  const people = members ? sortMembers(members) : [];
  return <div className="w-full animate-fade-in">
      <PageHeader title={tr("Namaste, {{name}}", { name: firstName })} meta={user.FamilyID && <>{tr("Family ID")}{" "}<span className="font-mono text-slate-300">{user.FamilyID}</span></>} actions={applicationsOpen && <Button variant="primary" icon={GraduationCap} onClick={() => onStartApply?.(null)}>{tr("Apply for support")}{" "}</Button>} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 flex flex-col gap-4">
        {!applicationsOpen && <Alert type="info">{tr("Scholarship and loan applications are not open yet. You can add your family members now.")}</Alert>}

        {/* For reviewers: what is waiting for them, with the queue as the one highlighted figure */}
        {summary && <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]" aria-label={tr("Waiting for you")}>
            <Stat ink label={summary.canDecide ? "Applications waiting for you" : "Applications open"} value={summary.waiting} note={summary.waiting === 0 ? tr("Nothing needs you right now, {{role}}.", { role: tr(ROLE_LABELS[user.Role]) }) : summary.oldestWaitingDays === 1 ? "The oldest has been waiting 1 day." : summary.oldestWaitingDays > 0 ? tr("The oldest has been waiting {{days}} days.", { days: summary.oldestWaitingDays }) : "All of them arrived today."}>
              <button type="button" onClick={() => go('review')} className={onInk}>{summary.waiting > 0 ? tr("Open the queue") : tr("See the queue")}</button>
            </Stat>
            {summary.forPayment > 0 && <Stat label="Approved, waiting for payment" value={summary.forPayment} note="Record each payment once the money has been sent.">
                <button type="button" onClick={() => go('review')} className={onCard}>{tr("Open the queue")}</button>
              </Stat>}
            {user.Role === 'Verifier' && <Stat label="Families waiting" value={summary.householdsWaiting || 0} note="New families, and changes to check.">
                <button type="button" onClick={() => go('families')} className={onCard}>{tr("Open Families")}</button>
              </Stat>}
            <Stat label="New messages from the team" value={summary.chatUnread || 0} note="Staff only. Families never see this.">
              <button type="button" onClick={() => go('team')} className={onCard}>{tr("Open the team chat")}</button>
            </Stat>
          </section>}

        {/* The family's own applications in figures, once there are any */}
        {apps && apps.length > 0 && <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-label={tr("Summary")}>
            <Stat ink={!summary} label="Sanctioned amount" value={formatAmount(sanctionedTotal) || '₹0'} />
            <Stat label="Total applications" value={apps.length} />
            <Stat label="In progress" value={inProgressCount} />
            <Stat label="Approved / Paid" value={approvedCount} />
          </section>}

        {/* What needs the family, before anything else */}
        {(sentBack.length > 0 || members && members.length === 0) && <section aria-labelledby="needs-you" className="rounded-xl border border-warning-800 bg-warning-950">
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

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_20rem] gap-4 items-start">
          {/* Applications, each with its stage track */}
          <section aria-labelledby="apps-title" className="min-w-0 rounded-xl glass-panel">
            <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-4">
              <h2 id="apps-title" className="card-title">{tr("Applications")}</h2>
              {apps && apps.length > 0 && <Button variant="secondary" size="sm" onClick={() => go('applications')}>{tr("See all")}{" "}{apps.length > SHOWN && apps.length}</Button>}
            </div>

            {recent.length > 0 ? <ul className="border-t border-slate-800 divide-y divide-slate-800">
                {recent.slice(0, SHOWN).map(a => {
              const amount = amountOf(a);
              return <li key={a.AppID} className="p-5 flex flex-col gap-5">
                      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                        <div className="min-w-0">
                          <h3 className="text-sm font-medium">
                            <button type="button" onClick={() => onOpenApplication?.(a)} className="text-left text-white hover:text-brand-300 cursor-pointer rounded transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                              {a.ApplicantName}<span className="text-slate-400 font-normal">, {tr(a.Category)}</span>
                            </button>
                          </h3>
                          <p className="mt-0.5 text-[13px] text-slate-500">
                            {a.CourseName && <>{a.CourseName} </>}
                            <span className="font-mono text-xs">{a.AppUID}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-4">
                          {amount.main && <span className="sm:text-right">
                              <span className="block text-sm font-medium text-white tabular-nums">{amount.main}</span>
                              <span className="block text-xs text-slate-500">{i18nT(amount.note)}</span>
                            </span>}
                          <Badge variant={statusVariant(a.Status)} size="sm">{statusLabel(a.Status, a.CurrentStep)}</Badge>
                        </div>
                      </div>
                      <ApplicationProgress app={a} />
                    </li>;
            })}
              </ul> : <div className="px-5 pb-6">
                <p className="text-sm text-slate-300">{apps ? tr("No applications yet") : tr("Loading your applications…")}</p>
                {apps && applicationsOpen && <>
                    <p className="mt-1 text-sm text-slate-400 max-w-md">{tr("Interest-free education loans and merit scholarships are available under Policy 2023–24.")}</p>
                    <Button variant="secondary" size="sm" onClick={() => onStartApply?.(null)} className="mt-4">{tr("Start an application")}</Button>
                  </>}
              </div>}
          </section>

          {/* The family, by name */}
          <section aria-labelledby="family-title" className="min-w-0 rounded-xl glass-panel overflow-hidden">
            <div className="px-5 pt-4 pb-3 flex items-center justify-between gap-4">
              <h2 id="family-title" className="card-title">{tr("Your family")}</h2>
              <Button variant="secondary" size="sm" onClick={() => go('family')}>{tr("Family Hub")}</Button>
            </div>
            {people.length > 0 ? <ul className="border-t border-slate-800 divide-y divide-slate-800">
                {people.map(m => <li key={m.FamilyMemberID || m._id || m.Name}>
                    <button type="button" onClick={() => go('family')} className="w-full min-h-14 px-5 py-2 flex items-center gap-3 text-left cursor-pointer transition-colors duration-150 hover:bg-slate-800/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400">
                      <span className="avatar w-8 h-8 text-xs" aria-hidden="true">{getInitials(m.Name)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-slate-100">{m.Name}</span>
                        <span className="block truncate text-[13px] text-slate-500">{relationOf(m, people, {
                      me: user
                    })}{isStudentMember(m) ? ` ${tr("· Student")}` : ''}</span>
                      </span>
                      <ChevronRight className="w-4 h-4 text-slate-600 flex-shrink-0" strokeWidth={1.75} aria-hidden="true" />
                    </button>
                  </li>)}
              </ul> : <p className="px-5 pb-6 text-sm text-slate-400">
                {members ? tr("Nobody is listed yet.") : tr("Loading your family…")}
              </p>}
          </section>
        </div>
      </div>
    </div>;
}
