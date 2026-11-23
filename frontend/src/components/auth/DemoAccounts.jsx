// src/components/auth/DemoAccounts.jsx — Test accounts, to try each role without Google.
// Shown only when the server is a development setup with DEV_LOGIN=true. Otherwise the server answers
// "not found" and nothing is shown, so this never appears for real users.

import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { fetchDemoAccounts } from '../../services/authService';
import { ROLE_LABELS } from '../../utils/roles';
import { FlaskConical } from 'lucide-react';

export function DemoAccounts() {
  const { loginAsDemo, isAuthenticating } = useAuth();
  const [accounts, setAccounts] = useState([]);

  useEffect(() => {
    let ignore = false;
    fetchDemoAccounts()
      .then((list) => { if (!ignore) setAccounts(list); })
      .catch(() => { /* not a development setup: show nothing */ });
    return () => { ignore = true; };
  }, []);

  if (accounts.length === 0) return null;

  const groups = [
    ['Families', accounts.filter((a) => a.Role === 'Member')],
    ['Staff', accounts.filter((a) => a.Role !== 'Member')],
  ];

  return (
    <section className="rounded-lg border border-dashed border-slate-700 p-4" aria-labelledby="demo-accounts-title">
      <div className="flex items-center gap-2">
        <FlaskConical className="w-4 h-4 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
        <h3 id="demo-accounts-title" className="text-sm font-semibold text-white">Test accounts</h3>
      </div>
      <p className="mt-1 text-xs text-slate-400">
        For trying the portal on your own computer. Pick one to sign in without Google.
      </p>

      <div className="mt-3 flex flex-col gap-4">
        {groups.map(([title, list]) => list.length > 0 && (
          <div key={title}>
            <h4 className="text-xs font-medium text-slate-400 mb-1.5">{title}</h4>
            <ul className="flex flex-col gap-1.5">
              {list.map((a) => (
                <li key={a.MemberID}>
                  <button
                    type="button"
                    disabled={isAuthenticating}
                    onClick={() => loginAsDemo(a.MemberID)}
                    className="w-full text-left rounded-lg border border-slate-800 hover:bg-slate-800 px-3 py-2 transition-colors duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                  >
                    <span className="flex items-baseline justify-between gap-3">
                      <span className="text-sm font-medium text-slate-100">{a.Name}</span>
                      <span className="text-xs text-slate-500 flex-shrink-0">{ROLE_LABELS[a.Role]}</span>
                    </span>
                    {a.Note && <span className="mt-0.5 block text-xs text-slate-400">{a.Note}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
