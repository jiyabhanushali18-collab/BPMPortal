// src/components/layout/NoticeBell.jsx — The bell in the top bar: updates about the applications this person sent
// (sent back, approved, not approved, paid). What happened and to which application only; the details, the amount and
// the reason are on the application's own page (spec §12.1). In the portal only, no email for now.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { fetchNotices, markNoticesRead } from '../../services/noticeService';
import { applicationPath } from '../../utils/routes';
import { formatDate } from '../../utils/applications';

const REFRESH_MS = 2 * 60 * 1000;

function noticeText(n) {
  const which = `${n.AppUID}${n.StudentName ? ` for ${n.StudentName}` : ''}`;
  return {
    returned: `${which} was sent back to you. Please open it to see what to fix.`,
    approved: `${which} was approved.`,
    'not approved': `${which} was not approved. Open it to see the reason.`,
    paid: `${which} has been paid in full.`,
  }[n.Kind] || `${which} has an update.`;
}

export function NoticeBell({ refreshKey }) {
  const navigate = useNavigate();
  const [data, setData] = useState({ notices: [], unread: 0 });
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);

  const load = useCallback(() => {
    fetchNotices().then(setData).catch(() => {});
  }, []);

  // On every page change, when the window comes back into view, when notices are read elsewhere, and now and then
  useEffect(() => { load(); }, [load, refreshKey]);
  useEffect(() => {
    const timer = setInterval(load, REFRESH_MS);
    window.addEventListener('focus', load);
    window.addEventListener('notices-changed', load);
    return () => { clearInterval(timer); window.removeEventListener('focus', load); window.removeEventListener('notices-changed', load); };
  }, [load]);

  // Close on Escape (focus goes back to the bell) or on a click outside
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); buttonRef.current?.focus(); } };
    const onClick = (e) => { if (!wrapRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onClick); };
  }, [open]);

  const openNotice = async (n) => {
    setOpen(false);
    await markNoticesRead(n.AppID).catch(() => {});
    navigate(applicationPath(n.AppID));
  };

  const unread = data.unread;
  const label = unread > 0 ? `Updates, ${unread} new` : 'Updates';

  return (
    <div ref={wrapRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => { setOpen((o) => !o); if (!open) load(); }}
        aria-expanded={open}
        aria-controls="notice-panel"
        aria-label={label}
        title="Updates"
        className={`relative inline-flex items-center justify-center h-10 w-10 rounded-lg transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400
          ${open ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}
      >
        <Bell className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-brand-600 text-on-brand text-[11px] font-semibold leading-4 text-center tabular-nums ring-2 ring-slate-900" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && (
        <div
          id="notice-panel"
          role="region"
          aria-label="Updates about your applications"
          className="fixed left-4 right-4 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-96 z-50 rounded-xl border border-slate-800 bg-slate-900 shadow-raised text-slate-100 animate-fade-in"
        >
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-white">Updates</h2>
            {unread > 0 && (
              <button
                type="button"
                onClick={() => markNoticesRead().catch(() => {})}
                className="text-sm text-brand-300 hover:text-brand-200 underline underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
              >
                Mark all as read
              </button>
            )}
          </div>
          {data.notices.length === 0 ? (
            <p className="px-4 py-6 text-sm text-slate-400 text-center">No updates yet. When the office decides on an application you sent, you will see it here.</p>
          ) : (
            <ul className="max-h-[60vh] overflow-y-auto divide-y divide-slate-800">
              {data.notices.map((n) => (
                <li key={n.NoticeID}>
                  <button
                    type="button"
                    onClick={() => openNotice(n)}
                    className="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-slate-800/60 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400"
                  >
                    <span className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${n.Read ? 'bg-transparent' : 'bg-brand-500'}`} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className={`block text-sm ${n.Read ? 'text-slate-300' : 'font-medium text-white'}`}>
                        {!n.Read && <span className="sr-only">New: </span>}
                        {noticeText(n)}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">{formatDate(n.At)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
