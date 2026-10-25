// src/components/layout/Navbar.jsx

import { useAuth } from '../../hooks/useAuth';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { LogOut, User as UserIcon } from 'lucide-react';

export function Navbar({ className = '' }) {
  const { user, logout } = useAuth();

  const getRoleVariant = (role) => {
    const r = (role || '').toLowerCase();
    if (r === 'admin') return 'admin';
    if (r === 'approver') return 'approver';
    return 'member';
  };

  return (
    <nav className={`w-full bg-slate-900/80 backdrop-blur-md border-b border-slate-800 px-4 sm:px-8 py-3.5 flex items-center justify-between ${className}`}>
      {/* Brand left */}
      <div className="flex items-center gap-3">
        <div className="w-9 h-9 rounded-full bg-brand-700 border border-brand-500/50 flex items-center justify-center p-0.5 overflow-hidden shadow-sm">
          <img
            src="/LOGO.png"
            alt="Logo"
            className="w-full h-full object-contain"
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        </div>
        <div>
          <span className="font-extrabold font-display text-white text-base tracking-tight">
            Bharapar <span className="text-gradient-brand">SETU</span>
          </span>
          <span className="text-[10px] text-slate-400 block font-medium">
            Family Welfare Portal
          </span>
        </div>
      </div>

      {/* User profile right */}
      {user && (
        <div className="flex items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-2.5 text-right">
            <div className="hidden sm:block">
              <div className="text-xs font-bold text-slate-100 flex items-center justify-end gap-1.5">
                <span>{user.Name || 'Member'}</span>
                <Badge variant={getRoleVariant(user.Role)} size="sm">
                  {user.Role || 'Member'}
                </Badge>
              </div>
              <div className="text-[11px] text-slate-400 font-mono">
                {user.Email || `ID: ${user.MemberID}`}
              </div>
            </div>

            {/* Avatar */}
            {user.Avatar ? (
              <img
                src={user.Avatar}
                alt={user.Name}
                className="w-9 h-9 rounded-full border border-slate-700 object-cover shadow-sm"
              />
            ) : (
              <div className="w-9 h-9 rounded-full bg-brand-800 border border-brand-600 flex items-center justify-center text-xs font-bold text-white shadow-sm">
                {user.Name ? user.Name.charAt(0).toUpperCase() : <UserIcon className="w-4 h-4" />}
              </div>
            )}
          </div>

          <Button
            variant="ghost"
            size="sm"
            onClick={logout}
            icon={LogOut}
            title="Sign Out"
            className="text-slate-300 hover:text-rose-300 hover:bg-rose-950/30"
          >
            <span className="hidden sm:inline">Sign Out</span>
          </Button>
        </div>
      )}
    </nav>
  );
}
