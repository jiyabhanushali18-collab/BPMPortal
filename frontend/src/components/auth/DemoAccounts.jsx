// src/components/auth/DemoAccounts.jsx — Test accounts, to try each role without Google.
// Shown only when the server is a development setup with DEV_LOGIN=true. Otherwise the server answers
// "not found" and nothing is shown, so this never appears for real users.

import { useState, useEffect } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { fetchDemoAccounts, fetchDemoSeedStatus } from '../../services/authService';
import { DemoSeedButton } from './DemoSeedButton';
import { ROLE_LABELS } from '../../utils/roles';
import { FlaskConical } from 'lucide-react';

export function DemoAccounts() {
  const { loginAsDemo, isAuthenticating } = useAuth();
  const [accounts, setAccounts] = useState([]);
  const [canCreate, setCanCreate] = useState(false); // a development setup with no test accounts yet
  const [reload, setReload] = useState(0);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let ignore = false;
    fetchDemoAccounts()
      .then((list) => {
        if (ignore) return;
        setAccounts(list);
        if (list.length === 0) fetchDemoSeedStatus().then((st) => { if (!ignore) setCanCreate(st.canCreate || st.state === 'running'); }).catch(() => {});
      })
      .catch(() => { /* not a development setup: show nothing */ });
    return () => { ignore = true; };
  }, [reload]);

  if (accounts.length === 0) return canCreate ? <DemoSeedButton onCreated={() => { setCanCreate(false); setReload((n) => n + 1); }} /> : null;


  // Accounts are grouped by the first part of their note ("Registration · …"), so a long list stays easy to scan
  const split = (a) => { const i = (a.Note || '').indexOf(' · '); return i < 0 ? [a.Role === 'Member' ? 'Families' : 'Staff', a.Note || ''] : [a.Note.slice(0, i), a.Note.slice(i + 3)]; };
  const words = query.trim().toLowerCase();
  const shown = accounts.filter((a) => !words || `${a.Name} ${a.Note} ${ROLE_LABELS[a.Role]}`.toLowerCase().includes(words));
  const groups = [];
  for (const a of shown) {
    const [title, note] = split(a);
    let group = groups.find((g) => g.title === title);
    if (!group) { group = { title, list: [] }; groups.push(group); }
    group.list.push({ ...a, note });
  }
  const openAll = Boolean(words) || accounts.length <= 12;


  return (
    <section className="rounded-lg border border-dashed border-slate-700 p-4" aria-labelledby="demo-accounts-title">
      <div className="flex items-center gap-2">
        <FlaskConical className="w-4 h-4 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
        <h3 id="demo-accounts-title" className="text-sm font-semibold text-white">Test accounts</h3>
        <span className="text-xs text-slate-500">{accounts.length}</span>
      </div>
      <p className="mt-1 text-xs text-slate-400">
        For trying the portal. Pick one to sign in without Google.
      </p>

      {accounts.length > 12 && (
        <div className="mt-3">
          <label htmlFor="demo-accounts-search" className="sr-only">Search test accounts</label>
          <input
            id="demo-accounts-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name or situation"
            className="w-full rounded-lg border border-slate-800 bg-transparent px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          />
        </div>
      )}

      <div className="mt-3 flex flex-col gap-2">
        {groups.length === 0 && <p className="text-xs text-slate-400">No test account matches that.</p>}
        {groups.map(({ title, list }) => (
          <details key={`${title}-${openAll}`} open={openAll} className="group rounded-lg border border-slate-800">
            <summary className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs font-medium text-slate-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 rounded-lg">
              <span>{title}</span>
              <span className="text-slate-500">{list.length}</span>
            </summary>
            <ul className="flex flex-col gap-1.5 p-2 pt-0">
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
                    {a.note && <span className="mt-0.5 block text-xs text-slate-400">{a.note}</span>}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
    </section>
  );
}
