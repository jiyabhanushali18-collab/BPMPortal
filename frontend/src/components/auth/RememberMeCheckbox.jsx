// src/components/auth/RememberMeCheckbox.jsx

import { useAuth } from '../../hooks/useAuth';
import { Check } from 'lucide-react';

export function RememberMeCheckbox({ className = '' }) {
  const { rememberMe, setRememberMe } = useAuth();

  return (
    <label
      className={`inline-flex items-center gap-2.5 text-xs text-slate-300 hover:text-slate-100 cursor-pointer select-none transition-colors ${className}`}
    >
      <div className="relative flex items-center justify-center">
        <input
          type="checkbox"
          checked={rememberMe}
          onChange={(e) => setRememberMe(e.target.checked)}
          className="peer sr-only"
        />
        <div className="w-4 h-4 rounded-md border border-slate-700 bg-slate-900 peer-checked:bg-brand-600 peer-checked:border-brand-500 transition-all flex items-center justify-center peer-focus:ring-2 peer-focus:ring-brand-400 peer-focus:ring-offset-1 peer-focus:ring-offset-slate-950">
          <Check
            className={`w-3 h-3 text-on-brand transition-transform duration-150 ${
              rememberMe ? 'scale-100' : 'scale-0'
            }`}
          />
        </div>
      </div>
      <span>Remember me (keep session active for 30 days)</span>
    </label>
  );
}
