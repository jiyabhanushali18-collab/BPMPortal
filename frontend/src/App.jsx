// src/App.jsx — Main Application Router & View Switcher

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from './hooks/useAuth';
import { AuthLayout } from './components/layout/AuthLayout';
import { Navbar } from './components/layout/Navbar';
import { LoginPage } from './pages/LoginPage';
import { PortalLandingPage } from './pages/PortalLandingPage';
import { FamilyHubPage } from './pages/FamilyHubPage';
import { ApplicationsHubPage } from './pages/ApplicationsHubPage';
import { ApplyPage } from './pages/ApplyPage';
import { ApplicationPage } from './pages/ApplicationPage';
import { MemberFormPage } from './pages/MemberFormPage';
import { MemberPage } from './pages/MemberPage';
import { ApproverProfilePage } from './pages/ApproverProfilePage';
import { ReviewQueuePage } from './pages/ReviewQueuePage';
import { ReviewPage } from './pages/ReviewPage';
import { AdminPage } from './pages/AdminPage';
import { OverviewPage } from './pages/OverviewPage';
import { fetchRegistration } from './services/familyService';
import { isStaffRole } from './utils/roles';
import { Spinner } from './components/common/Spinner';

export default function App() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [activeTab, setActiveTab] = useState('home');
  // A full page shown instead of the tabs: { type: 'apply', studentId }, { type: 'member', member } or { type: 'application', appId }
  const [page, setPage] = useState(null);
  // A message for the tab we return to (for example "Riya was added to your family.")
  const [notice, setNotice] = useState(null);
  // Where the household stands (None, Pending, Accepted, Not accepted). null = still finding out.
  // A family sees only the Family Hub until the Mandal has accepted its household. Staff are not held back.
  const [registration, setRegistration] = useState(null);
  const staff = isStaffRole(user?.Role);

  const loadRegistration = useCallback(
    () => fetchRegistration().then(setRegistration).catch(() => setRegistration({ status: 'None', reason: '' })),
    []
  );
  useEffect(() => {
    if (!isAuthenticated) { setRegistration(null); return; }
    loadRegistration();
  }, [isAuthenticated, user?.MemberID, loadRegistration]);

  const accepted = staff || registration?.status === 'Accepted';
  const waitingToKnow = !staff && registration === null;

  const changeTab = (tab) => {
    setPage(null);
    setActiveTab(tab);
  };
  // Until accepted, a family can only be in the Family Hub
  const shownTab = accepted ? activeTab : 'family';
  // Nobody can apply before their household is registered; the Family Hub explains what to do
  const startApply = (student) => {
    if (!accepted) { changeTab('family'); return; }
    setPage({ type: 'apply', studentId: student?.FamilyMemberID ?? null });
  };
  // `from` says where to go back to: the Family Hub, or the person's own page
  const openMemberForm = (member, from = 'family') => setPage({ type: 'member', member, from });
  const openPerson = (member) => setPage({ type: 'person', memberId: member.FamilyMemberID });
  const openApplication = (app) => setPage({ type: 'application', appId: app.AppID });
  const openReview = (app) => setPage({ type: 'review', appId: app.AppID });
  const openApprover = (appId, memberId) => setPage({ type: 'approver', appId, memberId });
  // The person who verified the household, opened from the Family Hub
  const openVerifier = (memberId) => setPage({ type: 'approver', appId: null, memberId });
  const backTo = (tab) => () => changeTab(tab);

  // Initial loading state while verifying stored session
  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4 animate-pulse">
          <div className="w-16 h-16 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center p-1 shadow-card overflow-hidden">
            <img
              src="/LOGO.png"
              alt="Bharapar SETU"
              width={56}
              height={56}
              className="w-full h-full object-contain"
              onError={(e) => { e.currentTarget.style.display = 'none'; }}
            />
          </div>
          <div className="text-center">
            <h1 className="text-xl font-bold font-display text-white">Bharapar SETU</h1>
            <p className="text-xs text-slate-400 mt-1">Initializing secure session…</p>
          </div>
          <Spinner size="lg" className="text-brand-400 mt-2" />
        </div>
      </div>
    );
  }

  // Authenticated: render Navbar + tab content
  if (isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <Navbar activeTab={page ? (page.type === 'member' || page.type === 'person' || (page.type === 'approver' && !page.appId) ? 'family' : page.type === 'review' ? 'review' : 'applications') : shownTab} onTabChange={changeTab} limited={!accepted} />

        {/* id="main-content" is the skip-link target from index.html */}
        <main id="main-content" className="flex-1 flex flex-col pb-12" tabIndex={-1}>
          {waitingToKnow && (
            <div className="py-24 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>
          )}

          {!waitingToKnow && page?.type === 'apply' && (
            <ApplyPage
              familyId={user?.FamilyID}
              initialStudentId={page.studentId}
              onBack={backTo('applications')}
              onSubmitted={(application) => {
                setNotice(`Application ${application?.AppUID || ''} has been sent to the office. You can follow its progress here.`);
                setPage({ type: 'application', appId: application.AppID });
              }}
            />
          )}

          {page?.type === 'review' && (
            <ReviewPage
              key={page.appId}
              appId={page.appId}
              onBack={backTo('review')}
              onDone={(message) => {
                setNotice(message);
                changeTab('review');
              }}
            />
          )}

          {page?.type === 'edit' && (
            <ApplyPage
              familyId={user?.FamilyID}
              editApplication={page.application}
              onBack={() => setPage({ type: 'application', appId: page.application.AppID })}
              onSubmitted={() => {
                setNotice('Your changes are saved. Check the documents below, then send the application in again.');
                setPage({ type: 'application', appId: page.application.AppID });
              }}
            />
          )}

          {page?.type === 'approver' && (
            <ApproverProfilePage
              key={`${page.appId || 'household'}-${page.memberId}`}
              appId={page.appId}
              memberId={page.memberId}
              onBack={() => (page.appId ? setPage({ type: 'application', appId: page.appId }) : changeTab('family'))}
              onOpenApplication={openApplication}
            />
          )}

          {page?.type === 'application' && (
            <ApplicationPage
              key={page.appId}
              appId={page.appId}
              notice={notice}
              onEditAnswers={(application) => setPage({ type: 'edit', application })}
              onOpenPerson={(memberId) => openApprover(page.appId, memberId)}
              onBack={() => {
                setNotice(null);
                changeTab('applications');
              }}
            />
          )}

          {page?.type === 'member' && (
            <MemberFormPage
              familyId={user?.FamilyID}
              member={page.member}
              onCancel={() => (page.from === 'person' ? openPerson(page.member) : changeTab('family'))}
              onSaved={(message) => {
                setNotice(message);
                if (page.from === 'person') openPerson(page.member);
                else changeTab('family');
              }}
            />
          )}

          {page?.type === 'person' && (
            <MemberPage
              key={page.memberId}
              familyId={user?.FamilyID}
              memberId={page.memberId}
              notice={notice}
              onBack={backTo('family')}
              onEdit={(member) => openMemberForm(member, 'person')}
              onApply={accepted ? startApply : undefined}
              onOpenApplication={openApplication}
              onRemoved={(message) => {
                setNotice(message);
                changeTab('family');
              }}
            />
          )}

          {!waitingToKnow && !page && shownTab === 'home' && (
            <PortalLandingPage onNavigateTab={changeTab} onStartApply={startApply} onOpenApplication={openApplication} />
          )}

          {!waitingToKnow && !page && shownTab === 'family' && (
            <FamilyHubPage
              registration={registration}
              onOpenVerifier={openVerifier}
              onRegistrationChange={loadRegistration}
              onSelectStudentForAid={startApply}
              onOpenMemberForm={openMemberForm}
              onOpenPerson={openPerson}
              notice={notice}
              onNoticeShown={() => setNotice(null)}
            />
          )}

          {!page && activeTab === 'review' && isStaffRole(user?.Role) && (
            <ReviewQueuePage
              onOpen={openReview}
              notice={notice}
              onNoticeShown={() => setNotice(null)}
            />
          )}

          {!page && activeTab === 'admin' && user?.Role === 'Admin' && <AdminPage />}

          {!page && activeTab === 'overview' && (user?.Role === 'Trustee' || user?.Role === 'Admin') && <OverviewPage />}

          {!waitingToKnow && !page && shownTab === 'applications' && (
            <ApplicationsHubPage
              onStartApply={startApply}
              onOpenApplication={openApplication}
              notice={notice}
              onNoticeShown={() => setNotice(null)}
            />
          )}
        </main>
      </div>
    );
  }

  // Unauthenticated: Google-only LoginPage inside AuthLayout
  return (
    <AuthLayout>
      <LoginPage />
    </AuthLayout>
  );
}
