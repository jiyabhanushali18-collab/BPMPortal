// src/pages/PortalLandingPage.jsx — Authenticated Portal Hub

import { useAuth } from '../hooks/useAuth';
import { Card, CardHeader, CardBody } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { 
  ArrowRight, 
  CheckCircle, 
  FileText, 
  Users, 
  Building2, 
  ShieldCheck, 
  LogOut,
  Sparkles
} from 'lucide-react';

export function PortalLandingPage() {
  const { user, logout } = useAuth();

  const handleLaunchPortal = () => {
    // Navigate directly to the legacy portal application
    window.location.href = '/portal.html';
  };

  if (!user) return null;

  const role = (user.Role || 'Member').toLowerCase();
  const roleVariant = role === 'admin' ? 'admin' : role === 'approver' ? 'approver' : 'member';

  return (
    <div className="w-full max-w-4xl mx-auto px-4 py-8 sm:py-12 animate-fade-in flex flex-col gap-6">
      {/* Welcome Banner Card */}
      <Card glass glow className="border-slate-700/60 p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div className="flex items-center gap-4">
            {user.Avatar ? (
              <img
                src={user.Avatar}
                alt={user.Name}
                className="w-16 h-16 rounded-2xl border-2 border-brand-400/50 object-cover shadow-glow"
              />
            ) : (
              <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 border-2 border-brand-400/50 flex items-center justify-center text-2xl font-bold font-display text-white shadow-glow">
                {user.Name ? user.Name.charAt(0).toUpperCase() : 'M'}
              </div>
            )}

            <div>
              <div className="flex items-center gap-2 mb-1">
                <h1 className="text-2xl font-bold font-display text-white">
                  Welcome, {user.Name}!
                </h1>
                <Badge variant={roleVariant}>{user.Role || 'Member'}</Badge>
              </div>
              <p className="text-xs sm:text-sm text-slate-300">
                Logged in via Google OAuth • {user.Email || 'No email associated'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 w-full sm:w-auto">
            <Button
              variant="primary"
              size="lg"
              onClick={handleLaunchPortal}
              icon={ArrowRight}
              className="flex-1 sm:flex-initial shadow-glow"
            >
              Enter Full Portal
            </Button>
            <Button
              variant="outline"
              size="lg"
              onClick={logout}
              icon={LogOut}
              className="hover:border-rose-500 hover:text-rose-300"
            >
              Sign Out
            </Button>
          </div>
        </div>
      </Card>

      {/* Member Details & Organization Info */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Profile Card */}
        <Card glass className="md:col-span-1">
          <CardHeader className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-brand-400" />
            <h3 className="font-semibold text-sm text-white">Member Credentials</h3>
          </CardHeader>
          <CardBody className="flex flex-col gap-3 text-xs">
            <div>
              <span className="text-slate-400 block text-[11px] uppercase tracking-wider font-medium">Member ID</span>
              <span className="text-white font-mono text-sm font-semibold">{user.MemberID || '1001'}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px] uppercase tracking-wider font-medium">Family ID</span>
              <span className="text-brand-300 font-mono text-sm font-semibold">{user.FamilyID || 'FAM-DEFAULT'}</span>
            </div>
            <div>
              <span className="text-slate-400 block text-[11px] uppercase tracking-wider font-medium">Preferred Language</span>
              <span className="text-slate-200 capitalize">{user.PreferredLanguage || 'English (en)'}</span>
            </div>
            {user.Mobile && (
              <div>
                <span className="text-slate-400 block text-[11px] uppercase tracking-wider font-medium">Mobile Number</span>
                <span className="text-slate-200 font-mono">{user.Mobile}</span>
              </div>
            )}
          </CardBody>
        </Card>

        {/* BPM Trust Affiliation */}
        <Card glass className="md:col-span-2">
          <CardHeader className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-amber-400" />
            <h3 className="font-semibold text-sm text-white">Community & Organization Status</h3>
          </CardHeader>
          <CardBody className="flex flex-col justify-between h-[calc(100%-57px)] gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="p-3.5 rounded-xl bg-slate-950/40 border border-slate-800">
                <span className="text-[11px] text-slate-400 uppercase tracking-wider font-medium block mb-1">
                  BPM Mandal Membership
                </span>
                <div className="flex items-center gap-2">
                  <CheckCircle className={`w-4 h-4 ${user.IsBPMMember ? 'text-emerald-400' : 'text-slate-500'}`} />
                  <span className="text-sm font-semibold text-white">
                    {user.IsBPMMember ? 'Active BPM Member' : 'General Community Member'}
                  </span>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-950/40 border border-slate-800">
                <span className="text-[11px] text-slate-400 uppercase tracking-wider font-medium block mb-1">
                  Department & Role
                </span>
                <span className="text-sm font-semibold text-white">
                  {user.BPMDept || user.BPMPosition ? `${user.BPMDept || ''} ${user.BPMPosition ? `(${user.BPMPosition})` : ''}` : 'General Welfare Beneficiary'}
                </span>
              </div>
            </div>

            {/* Migration Phase Notice */}
            <div className="p-3.5 rounded-xl bg-brand-950/40 border border-brand-800/60 text-xs text-brand-200 flex items-start gap-3">
              <Sparkles className="w-5 h-5 text-amber-400 flex-shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-brand-100 block mb-0.5">Phase 1: React + Google OAuth Migration Active</span>
                <p className="text-slate-300 leading-relaxed">
                  Your session is authenticated via Google Identity Services and linked with the backend. Click &quot;Enter Full Portal&quot; to manage your family tree, file scholarship forms, or approve pending loan applications.
                </p>
              </div>
            </div>
          </CardBody>
        </Card>
      </div>

      {/* Feature Navigation Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          onClick={handleLaunchPortal}
          className="p-5 rounded-2xl glass-card text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <div className="w-10 h-10 rounded-xl bg-sky-950/60 border border-sky-800/60 flex items-center justify-center text-sky-400 mb-3 group-hover:scale-110 transition-transform">
              <Users className="w-5 h-5" />
            </div>
            <h4 className="font-semibold text-sm text-white group-hover:text-sky-300 transition-colors">
              Family Tree Registry
            </h4>
            <p className="text-xs text-slate-400 mt-1">
              Add family members, verify blood groups, and manage dependents.
            </p>
          </div>
          <span className="text-xs text-sky-400 font-medium inline-flex items-center gap-1 mt-4">
            Open Family Tree →
          </span>
        </button>

        <button
          onClick={handleLaunchPortal}
          className="p-5 rounded-2xl glass-card text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <div className="w-10 h-10 rounded-xl bg-amber-950/60 border border-amber-800/60 flex items-center justify-center text-amber-400 mb-3 group-hover:scale-110 transition-transform">
              <FileText className="w-5 h-5" />
            </div>
            <h4 className="font-semibold text-sm text-white group-hover:text-amber-300 transition-colors">
              Education & Loans
            </h4>
            <p className="text-xs text-slate-400 mt-1">
              Submit scholarship applications and track 4-step workflow approvals.
            </p>
          </div>
          <span className="text-xs text-amber-400 font-medium inline-flex items-center gap-1 mt-4">
            View Applications →
          </span>
        </button>

        <button
          onClick={handleLaunchPortal}
          className="p-5 rounded-2xl glass-card text-left flex flex-col justify-between group cursor-pointer"
        >
          <div>
            <div className="w-10 h-10 rounded-xl bg-emerald-950/60 border border-emerald-800/60 flex items-center justify-center text-emerald-400 mb-3 group-hover:scale-110 transition-transform">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <h4 className="font-semibold text-sm text-white group-hover:text-emerald-300 transition-colors">
              Policy & Eligibility
            </h4>
            <p className="text-xs text-slate-400 mt-1">
              Rule 2023-24 eligibility engine and approval workflow metrics.
            </p>
          </div>
          <span className="text-xs text-emerald-400 font-medium inline-flex items-center gap-1 mt-4">
            Check Eligibility →
          </span>
        </button>
      </div>
    </div>
  );
}
