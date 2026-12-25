import { useTranslation } from "react-i18next";
import { i18nT, useTr } from "./i18n";
// src/App.jsx — The signed-in app. Every screen has its own address, so Back, Refresh and shared links work.
//
//   /                              Dashboard
//   /family                        Family Hub          /family/members/new, /family/members/:id, /family/members/:id/edit
//   /family/verified-by/:id        Who verified the household
//   /applications                  Applications        /applications/new, /applications/:id, /applications/:id/edit
//   /applications/:id/people/:id   Who decided on an application
//   /review, /review/:id           Staff queue and one application to review
//   /overview, /admin              Trustee / Treasurer / Administrator

import { Component, useState, useEffect, useCallback, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import { AuthLayout } from './components/layout/AuthLayout';
import { Navbar } from './components/layout/Navbar';
import { Sidebar } from './components/layout/Sidebar';
import { useTheme } from './hooks/useTheme';
import { LoginPage } from './pages/LoginPage';
import { PortalLandingPage } from './pages/PortalLandingPage';
import { PrivacyNoticePage, NOTICE_PATH } from './pages/PrivacyNoticePage';
import { fetchRegistration, fetchMemberProfile } from './services/familyService';
import { fetchApplication } from './services/applicationService';
import { markNoticesRead } from './services/noticeService';
import { isStaffRole, isHelperRole, canOverviewRole } from './utils/roles';
import { startHelperFamily, openHelperFamily, closeHelperFamily } from './services/helperService';
import { TAB_PATHS, tabOfPath, titleOfPath, applicationPath, reviewPath, memberPath } from './utils/routes';
import { Spinner } from './components/common/Spinner';
import { Alert } from './components/common/Alert';
import { Button } from './components/common/Button';

// Each screen is downloaded the first time it is opened, so a family's phone never downloads the staff screens.
// The sign-in page, the privacy notice and the dashboard come with the first download.
// If a new version went live while the portal was open, the old screen files are gone: reload once to get the new ones.
const RELOADED = 'setu-reloaded-for-update';
const page = (load, name) => lazy(() => load().then(m => {
  sessionStorage.removeItem(RELOADED);
  return {
    default: m[name]
  };
}, err => {
  if (sessionStorage.getItem(RELOADED)) throw err;
  sessionStorage.setItem(RELOADED, '1');
  window.location.reload();
  return new Promise(() => {}); // the page is reloading
}));
const FamilyHubPage = page(() => import('./pages/FamilyHubPage'), 'FamilyHubPage');
const ApplicationsHubPage = page(() => import('./pages/ApplicationsHubPage'), 'ApplicationsHubPage');
const ApplyPage = page(() => import('./pages/ApplyPage'), 'ApplyPage');
const AccountPage = page(() => import('./pages/AccountPage'), 'AccountPage');
const ApplicationPage = page(() => import('./pages/ApplicationPage'), 'ApplicationPage');
const MemberFormPage = page(() => import('./pages/MemberFormPage'), 'MemberFormPage');
const MemberPage = page(() => import('./pages/MemberPage'), 'MemberPage');
const ApproverProfilePage = page(() => import('./pages/ApproverProfilePage'), 'ApproverProfilePage');
const ReviewQueuePage = page(() => import('./pages/ReviewQueuePage'), 'ReviewQueuePage');
const ReviewPage = page(() => import('./pages/ReviewPage'), 'ReviewPage');
const LoanDisbursementsPage = page(() => import('./pages/LoanDisbursementsPage'), 'LoanDisbursementsPage');
const AdminPage = page(() => import('./pages/AdminPage'), 'AdminPage');
const ActivityLogPage = page(() => import('./pages/ActivityLogPage'), 'ActivityLogPage');
const UsersPage = page(() => import('./pages/UsersPage'), 'UsersPage');
const UserDetailPage = page(() => import('./pages/UserDetailPage'), 'UserDetailPage');
const FamiliesPage = page(() => import('./pages/FamiliesPage'), 'FamiliesPage');
const FamilyReviewPage = page(() => import('./pages/FamilyReviewPage'), 'FamilyReviewPage');
const OverviewPage = page(() => import('./pages/OverviewPage'), 'OverviewPage');
const TeamChatPage = page(() => import('./pages/TeamChatPage'), 'TeamChatPage');
const HelperFamiliesPage = page(() => import('./pages/HelperFamiliesPage'), 'HelperFamiliesPage');

// Shown for the moment a screen is still downloading
const ScreenLoading = () => {
  useTranslation();
  return <div className="py-24 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>;
};

// If a screen cannot be downloaded (no signal), say so instead of a blank page
class ScreenCouldNotLoad extends Component {
  constructor(props) {
    super(props);
    this.state = {
      failed: false
    };
  }
  static getDerivedStateFromError() {
    return {
      failed: true
    };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-10 flex flex-col gap-4 items-start">
        <Alert type="error">{i18nT("This screen could not be loaded. Please check your internet connection and try again.")}</Alert>
        <Button variant="secondary" onClick={() => window.location.reload()}>{i18nT("Try again")}</Button>
      </div>;
  }
}

// A record is loaded by its number from the address, so a refreshed or shared link works.
// If it cannot be loaded (it does not exist, or it is not yours), say so and offer a way back.
function useRecord(load, key) {
  const [state, setState] = useState({
    value: undefined,
    error: null
  });
  useEffect(() => {
    let ignore = false;
    setState({
      value: undefined,
      error: null
    });
    load().then(value => {
      if (!ignore) setState({
        value,
        error: null
      });
    }).catch(err => {
      if (!ignore) setState({
        value: null,
        error: err.message || i18nT('We could not open this.')
      });
    });
    return () => {
      ignore = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}
function RecordMessage({
  state,
  backTo,
  backLabel,
  children
}) {
  const tr = useTr();
  const navigate = useNavigate();
  if (state.error) {
    return <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-10 flex flex-col gap-4 items-start">
        <Alert type="error">{tr(state.error)}</Alert>
        <Button variant="secondary" onClick={() => navigate(backTo)}>{backLabel}</Button>
      </div>;
  }
  if (state.value === undefined) {
    return <div className="py-24 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>;
  }
  return children(state.value);
}
const asId = value => {
  const n = parseInt(value, 10);
  return Number.isNaN(n) ? null : n;
};

// ── The screens that need something from the address ───────────────────────

function MemberFormRoute({
  ctx,
  editing
}) {
  useTranslation();
  const {
    refreshUser
  } = useAuth();
  const navigate = useNavigate();
  const memberId = asId(useParams().memberId);
  const openAt = useLocation().state?.openAt; // one box to start at, when a button asked for it
  const record = useRecord(() => editing ? fetchMemberProfile(memberId).then(d => d.member) : Promise.resolve(null), `${editing}-${memberId}`);
  const done = message => {
    ctx.setNotice(message);
    ctx.onRegistrationChange?.(); // a change may now be waiting for the office (spec R73)
    refreshUser().catch(() => {}); // their own name, if this was them (spec A1)
    navigate(editing ? memberPath(memberId) : TAB_PATHS.family);
  };
  return <RecordMessage state={record} backTo={TAB_PATHS.family} backLabel="Back to the Family Hub">
      {member => <MemberFormPage familyId={ctx.user?.FamilyID} me={ctx.user} member={member} openAt={openAt} accepted={ctx.registration?.status === 'Accepted'} onOpenPerson={person => navigate(memberPath(person.FamilyMemberID))} onCancel={() => navigate(editing ? memberPath(memberId) : TAB_PATHS.family)} onSaved={done} />}
    </RecordMessage>;
}
function PersonRoute({
  ctx
}) {
  useTranslation();
  const navigate = useNavigate();
  const memberId = asId(useParams().memberId);
  return <MemberPage key={memberId} familyId={ctx.user?.FamilyID} memberId={memberId} notice={ctx.notice} onBack={() => navigate(TAB_PATHS.family)} onEdit={() => navigate(`${memberPath(memberId)}/edit`)} onOpenApplication={app => navigate(applicationPath(app.AppID))} onRemoved={message => {
    ctx.setNotice(message);
    ctx.onRegistrationChange?.();
    navigate(TAB_PATHS.family);
  }} />;
}
function ApplyRoute({
  ctx
}) {
  useTranslation();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  return <ApplyPage familyId={ctx.user?.FamilyID} initialStudentId={asId(search.get('student'))} onBack={() => navigate(TAB_PATHS.applications)} onSubmitted={application => {
    ctx.setNotice(i18nT('Application {{uid}} has been sent to the office. You can follow its progress here.', {
      uid: application?.AppUID || ''
    }));
    navigate(applicationPath(application.AppID));
  }} />;
}
function EditApplicationRoute({
  ctx
}) {
  useTranslation();
  const navigate = useNavigate();
  const appId = asId(useParams().appId);
  const record = useRecord(() => fetchApplication(appId), appId);
  return <RecordMessage state={record} backTo={TAB_PATHS.applications} backLabel="Back to applications">
      {application => <ApplyPage familyId={ctx.user?.FamilyID} editApplication={application} onBack={() => navigate(applicationPath(appId))} onSubmitted={() => {
      ctx.setNotice(i18nT('Your changes are saved. Check the documents below, then send the application in again.'));
      navigate(applicationPath(appId));
    }} />}
    </RecordMessage>;
}
function ApplicationRoute({
  ctx
}) {
  useTranslation();
  const navigate = useNavigate();
  const appId = asId(useParams().appId);
  // Opening an application marks its updates as read
  useEffect(() => {
    if (appId) markNoticesRead(appId).catch(() => {});
  }, [appId]);
  return <ApplicationPage key={appId} appId={appId} notice={ctx.notice} onEditAnswers={() => navigate(`${applicationPath(appId)}/edit`)} onOpenPerson={memberId => navigate(`${applicationPath(appId)}/people/${memberId}`)} onBack={() => {
    ctx.setNotice(null);
    navigate(TAB_PATHS.applications);
  }} />;
}

// Who decided on an application (`appId` in the address), or who verified the household (no application)
function ApproverRoute({
  household
}) {
  useTranslation();
  const navigate = useNavigate();
  const params = useParams();
  const appId = household ? null : asId(params.appId);
  const memberId = asId(params.memberId);
  return <ApproverProfilePage key={`${appId || 'household'}-${memberId}`} appId={appId} memberId={memberId} onBack={() => navigate(appId ? applicationPath(appId) : TAB_PATHS.family)} onOpenApplication={app => navigate(applicationPath(app.AppID))} />;
}
function ReviewRoute({
  ctx
}) {
  useTranslation();
  const navigate = useNavigate();
  const appId = asId(useParams().appId);
  // Opening it marks this person's notices about it as read
  useEffect(() => {
    if (appId) markNoticesRead(appId).catch(() => {});
  }, [appId]);
  // Back to the queue, or the Overview's list, as it was left: the same search, filter and page (only ever those addresses)
  const from = useLocation().state?.from;
  const queue = typeof from === 'string' && /^\/(review|overview)(\?|$)/.test(from) ? from : TAB_PATHS.review;
  return <ReviewPage key={appId} appId={appId} backLabel={queue.startsWith('/overview') ? i18nT('Back to the Overview') : i18nT('Back to the queue')} onBack={() => navigate(queue)} onDone={message => {
    ctx.setNotice(message);
    navigate(queue);
  }} />;
}
export default function App() {
  const tr = useTr();
  useTheme();
  const {
    user,
    isAuthenticated,
    isLoading,
    refreshUser
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('bpm-sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const toggleSidebar = () => setSidebarCollapsed(prev => {
    const next = !prev;
    try {
      localStorage.setItem('bpm-sidebar-collapsed', next ? '1' : '0');
    } catch {/* ignore */}
    return next;
  });
  // A message for the screen we go back to (for example "Riya was added to your family.")
  const [notice, setNotice] = useState(null);
  // Where the household stands (None, Pending, Accepted, Not accepted). null = still finding out.
  // A family sees only the Family Hub until the Mandal has accepted its household. Staff are not held back.
  const [registration, setRegistration] = useState(null);
  const staff = isStaffRole(user?.Role);
  // A Registration helper enters families for others; while one is open, the screens are that family's (spec §4.7)
  const helper = isHelperRole(user?.Role);
  const actingFor = user?.ActingFor || null;
  const loadRegistration = useCallback(() => fetchRegistration().then(setRegistration).catch(() => setRegistration({
    status: 'None',
    reason: ''
  })), []);
  useEffect(() => {
    // Signed out: nothing of this person's is kept for whoever signs in next
    if (!isAuthenticated) {
      setRegistration(null);
      setNotice(null);
      return;
    }
    loadRegistration();
  }, [isAuthenticated, user?.MemberID, loadRegistration]);

  // Each screen says what it is in the browser tab, and starts at the top
  const { i18n } = useTranslation();
  useEffect(() => {
    document.title = titleOfPath(location.pathname);
    window.scrollTo({
      top: 0
    });
  }, [location.pathname, i18n.language]);
  const accepted = staff || registration?.status === 'Accepted';
  // Closed applications (spec R18a): the server refuses them; the screens say so rather than offering them
  const applicationsOpen = registration?.applicationsOpen !== false;
  const waitingToKnow = !staff && registration === null;
  const goTab = tab => navigate(TAB_PATHS[tab] || '/');
  // Switching between the helper's own account and a family they entered: the account and the family's status are read
  // again from the server, which decides what is open
  const switchFamily = async (action, to) => {
    const res = await action();
    if (res && res.success === false) throw new Error(res.message);
    setRegistration(null);
    await refreshUser();
    await loadRegistration();
    navigate(to);
  };
  const startFamily = () => switchFamily(startHelperFamily, TAB_PATHS.family);
  const openFamily = familyId => switchFamily(() => openHelperFamily(familyId), TAB_PATHS.family);
  const closeFamily = () => switchFamily(closeHelperFamily, TAB_PATHS.helper);
  // Nobody can apply before their household is registered; the Family Hub explains what to do
  const startApply = student => {
    if (!accepted) {
      navigate(TAB_PATHS.family);
      return;
    }
    if (!applicationsOpen) {
      navigate(TAB_PATHS.applications);
      return;
    }
    navigate(student?.FamilyMemberID ? `/applications/new?student=${student.FamilyMemberID}` : '/applications/new');
  };
  const ctx = {
    user,
    notice,
    setNotice,
    registration,
    onRegistrationChange: loadRegistration
  };

  // Initial loading state while verifying stored session
  if (isLoading) {
    return <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4 animate-pulse">
          <div className="w-16 h-16 rounded-full flex items-center justify-center overflow-hidden">
            <img src="/LOGO.png" alt={tr("Bharapar SETU")} width={56} height={56} className="w-full h-full object-contain" onError={e => {
            e.currentTarget.style.display = 'none';
          }} />
          </div>
          <div className="text-center">
            <h1 className="font-display text-xl text-white">{tr("Bharapar SETU")}</h1>
            <p className="text-xs text-slate-400 mt-1">{tr("Initializing secure session…")}</p>
          </div>
          <Spinner size="lg" className="text-brand-400 mt-2" />
        </div>
      </div>;
  }

  // Signed out: the sign-in page. After signing in, the same address opens, so a shared link lands where it should.
  if (!isAuthenticated) {
    // The privacy notice can be read before signing in
    if (location.pathname === NOTICE_PATH) {
      return <div className="min-h-screen bg-slate-950 text-slate-100"><PrivacyNoticePage /></div>;
    }
    return <AuthLayout>
        <LoginPage />
      </AuthLayout>;
  }

  // Until the household is accepted, only the Family Hub (and the screens that build the household) are open
  // "Your data" stays open too: privacy rights do not wait for the family to be accepted
  const closed = !waitingToKnow && !accepted && !['family', 'privacy', 'account', ...(helper ? ['helper'] : [])].includes(tabOfPath(location.pathname));
  const shownTab = accepted || tabOfPath(location.pathname) === 'helper' ? tabOfPath(location.pathname) : 'family';
  const onlyStaff = (allowed, element) => allowed ? element : <Navigate to="/" replace />;
  return <div className="min-h-screen bg-slate-950 text-slate-100 flex">
      <Sidebar activeTab={shownTab} refreshKey={location.pathname} onTabChange={goTab} limited={!accepted} collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebar} mobileOpen={mobileMenuOpen} onCloseMobile={() => setMobileMenuOpen(false)} />

      <div className="flex-1 min-w-0 flex flex-col">
        <Navbar activeTab={shownTab} refreshKey={location.pathname} onTabChange={goTab} onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        {/* id="main-content" is the skip-link target from index.html */}
        <main id="main-content" className="flex-1 flex flex-col pb-12" tabIndex={-1}>
        {/* Which family a Registration helper is entering, always in view, with the way back to their list */}
        {actingFor && <div role="status" className="border-b border-warning-800 bg-warning-950">
            <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <p className="text-sm text-warning-200">
                {actingFor.Name ? tr("You are entering the family of {{name}} for them.", { name: actingFor.Name }) : tr("You are entering a new family for someone.")}
              </p>
              <Button variant="secondary" size="sm" onClick={() => closeFamily().catch(() => {})}>{tr("Done, back to my list")}</Button>
            </div>
          </div>}
        {waitingToKnow ? <div className="py-24 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div> : closed ? <Navigate to={TAB_PATHS.family} replace /> : <ScreenCouldNotLoad key={location.pathname}>
          <Suspense fallback={<ScreenLoading />}>
          <Routes>
            <Route path="/" element={<PortalLandingPage applicationsOpen={applicationsOpen} onNavigateTab={goTab} onStartApply={startApply} onOpenApplication={app => navigate(applicationPath(app.AppID))} />} />

            <Route path="/family" element={<FamilyHubPage registration={registration} onOpenVerifier={memberId => navigate(`/family/verified-by/${memberId}`)} onRegistrationChange={loadRegistration} onOpenMemberForm={(member, openAt) => navigate(member ? `${memberPath(member.FamilyMemberID)}/edit` : '/family/members/new', { state: { openAt } })} onOpenPerson={member => navigate(memberPath(member.FamilyMemberID))} notice={notice} onNoticeShown={() => setNotice(null)} />} />
            <Route path="/family/members/new" element={<MemberFormRoute ctx={ctx} editing={false} />} />
            <Route path="/family/members/:memberId" element={<PersonRoute ctx={ctx} />} />
            <Route path="/family/members/:memberId/edit" element={<MemberFormRoute ctx={ctx} editing />} />
            <Route path="/family/verified-by/:memberId" element={<ApproverRoute household />} />

            <Route path="/applications" element={<ApplicationsHubPage applicationsOpen={applicationsOpen} onStartApply={startApply} onOpenApplication={app => navigate(applicationPath(app.AppID))} notice={notice} onNoticeShown={() => setNotice(null)} />} />
            {/* "Your data and privacy" is in Settings now; the old address still leads there */}
            <Route path="/privacy" element={<Navigate to={TAB_PATHS.privacy} replace />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="/account/:section" element={<AccountPage />} />
            <Route path={NOTICE_PATH} element={<PrivacyNoticePage />} />

            <Route path="/applications/new" element={applicationsOpen ? <ApplyRoute ctx={ctx} /> : <Navigate to={TAB_PATHS.applications} replace />} />
            <Route path="/applications/:appId" element={<ApplicationRoute ctx={ctx} />} />
            <Route path="/applications/:appId/edit" element={applicationsOpen ? <EditApplicationRoute ctx={ctx} /> : <Navigate to={TAB_PATHS.applications} replace />} />
            <Route path="/applications/:appId/people/:memberId" element={<ApproverRoute />} />

            <Route path="/review" element={onlyStaff(staff, <ReviewQueuePage onOpen={app => navigate(reviewPath(app.AppID), {
                state: {
                  from: location.pathname + location.search
                }
              })} notice={notice} onNoticeShown={() => setNotice(null)} />)} />
            <Route path="/review/:appId" element={onlyStaff(staff, <ReviewRoute ctx={ctx} />)} />
            <Route path="/review/loan-disbursements" element={onlyStaff(user?.Role === 'Account Trustee', <LoanDisbursementsPage />)} />
            <Route path="/families" element={onlyStaff(['Verifier', 'Admin'].includes(user?.Role), <FamiliesPage />)} />
            <Route path="/families/:familyId" element={onlyStaff(['Verifier', 'Admin'].includes(user?.Role), <FamilyReviewPage key={location.pathname} />)} />
            <Route path="/team" element={onlyStaff(staff, <TeamChatPage />)} />
            <Route path="/helper" element={onlyStaff(helper, <HelperFamiliesPage onStart={startFamily} onOpen={openFamily} />)} />
            <Route path="/entries" element={<Navigate to={`${TAB_PATHS.overview}?view=applications`} replace />} />
            <Route path="/overview" element={onlyStaff(canOverviewRole(user?.Role), <OverviewPage />)} />
            <Route path="/admin" element={onlyStaff(user?.Role === 'Admin', <AdminPage onApplicationsChange={loadRegistration} />)} />
            <Route path="/admin/:section" element={onlyStaff(user?.Role === 'Admin', <AdminPage onApplicationsChange={loadRegistration} />)} />
            <Route path="/admin/activity" element={onlyStaff(user?.Role === 'Admin', <ActivityLogPage />)} />
            <Route path="/admin/users" element={onlyStaff(user?.Role === 'Admin', <UsersPage />)} />
            <Route path="/admin/users/:memberId" element={onlyStaff(user?.Role === 'Admin', <UserDetailPage />)} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </Suspense>
          </ScreenCouldNotLoad>}
        </main>
      </div>
    </div>;
}