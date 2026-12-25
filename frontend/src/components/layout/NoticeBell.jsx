import { i18nT, useTr } from "../../i18n";
// src/components/layout/NoticeBell.jsx — The bell in the top bar, for everyone signed in (spec §12.1, §12.2).
// A family: its applications (sent back, approved, not approved, paid), its registration, and answers to its data
// requests. Staff: new work for their role. Each notice says what happened and to which application or family only;
// the details are on the page it opens. In the portal only, no email for now.
// When something new arrives while the person is using the portal, a small message appears under the bell for a moment.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, X } from 'lucide-react';
import { fetchNotices, markNoticesRead, markNoticeRead } from '../../services/noticeService';
import { applicationPath, reviewPath } from '../../utils/routes';
import { formatDate } from '../../utils/applications';
import { isCommitteeRole, isTrusteeRole } from '../../utils/roles';

// How often it checks: every minute; every 10 seconds while developing, so new notices can be tried quickly
const REFRESH_MS = import.meta.env.DEV ? 10 * 1000 : 60 * 1000;
const TOAST_MS = 8000;
const REQUEST_WORDS = {
  erasure: 'to delete its data',
  correction: 'to correct its data',
  complaint: 'with a question or complaint'
};

// What it says, and where it leads. Every sentence goes through i18nT with the
// application number / name filled in, so notices appear in the reader's language.
function describe(n) {
  const which = n.StudentName ? i18nT('{{app}} for {{student}}', {
    app: n.AppUID,
    student: n.StudentName
  }) : n.AppUID;
  const text = (key, vars = {}) => i18nT(key, {
    which,
    ...vars
  });
  switch (n.Kind) {
    case 'returned':
      {
        if (n.Detail === 'Missing Documents') return {
          text: text('{{which}} was sent back: please add the documents it lists.'),
          to: applicationPath(n.AppID)
        };
        if (n.Detail === 'Document Discrepancy') return {
          text: text('{{which}} was sent back: there is a problem with a document.'),
          to: applicationPath(n.AppID)
        };
        if (n.Detail === 'Clarification Requested') return {
          text: text('{{which}} was sent back with a question for you.'),
          to: applicationPath(n.AppID)
        };
        return {
          text: text('{{which}} was sent back to you. Please open it to see what to fix.'),
          to: applicationPath(n.AppID)
        };
      }
    case 'approved':
      return {
        text: text('Congratulations! {{which}} was approved.'),
        to: applicationPath(n.AppID)
      };
    case 'forwarded_to_trustee':
      return {
        text: text('{{which}} was forwarded to the Trustee for final review.'),
        to: applicationPath(n.AppID)
      };
    case 'amount_revision':
      return {
        text: text('{{which}}: the Trustee proposed a revised amount. Open it to respond.'),
        to: applicationPath(n.AppID)
      };
    case 'returned_to_committee':
      return {
        text: text('The Trustee sent {{which}} back to the Committee.'),
        to: reviewPath(n.AppID)
      };
    case 'revision consent':
      return {
        text: text('{{which}}: student responded to the revised amount.'),
        to: reviewPath(n.AppID)
      };
    case 'not approved':
      {
        const by = isCommitteeRole(n.Detail) ? i18nT(' by the Committee') : isTrusteeRole(n.Detail) ? i18nT(' by the Trustee') : '';
        return {
          text: text('{{which}} was not approved{{by}}. Open it to see the reason.', {
            by
          }),
          to: applicationPath(n.AppID)
        };
      }
    case 'paid':
      return {
        text: text('{{which}} has been paid in full.'),
        to: applicationPath(n.AppID)
      };
    case 'family accepted':
      return {
        text: i18nT('Your family was accepted by the Mandal. You can now use the whole portal.'),
        to: '/family'
      };
    case 'family not accepted':
      return {
        text: i18nT('Your family was sent back by the Mandal. Open the Family Hub to see why.'),
        to: '/family'
      };
    case 'request answered':
      return {
        text: i18nT('The office answered your request about your data.'),
        to: '/account/privacy'
      };
    case 'new application':
      return {
        text: text('New application: {{which}}.'),
        to: reviewPath(n.AppID)
      };
    case 'application forwarded':
      return {
        text: text('Application forwarded to your stage: {{which}}.'),
        to: reviewPath(n.AppID)
      };
    case 'bank details submitted':
      return {
        text: text('Bank details submitted for verification: {{which}}.'),
        to: reviewPath(n.AppID)
      };
    case 'bank details returned':
      return {
        text: text('The Account Trustee returned bank details for correction: {{which}}.'),
        to: applicationPath(n.AppID)
      };
    case 'loan sanctioned':
      return {
        text: text('Loan sanctioned: {{which}}.'),
        to: applicationPath(n.AppID)
      };
    case 'loan transfer recorded':
      return {
        text: text('A loan fund transfer was recorded for {{which}}. Open the application to see the updated amount and status.'),
        to: applicationPath(n.AppID)
      };
    case 'loan fully disbursed':
      return {
        text: text('The full sanctioned loan amount for {{which}} has been transferred.'),
        to: applicationPath(n.AppID)
      };
    case 'sent in again':
      return {
        text: text('Sent in again after corrections: {{which}}.'),
        to: reviewPath(n.AppID)
      };
    case 'new family':
      return {
        text: i18nT('A new family is waiting to be accepted.'),
        to: '/families'
      };
    case 'changes accepted':
      return {
        text: i18nT('The office accepted your family’s changes. They are now in your details.'),
        to: '/family'
      };
    case 'changes sent back':
      return {
        text: i18nT('The office did not accept your family’s changes. Open the Family Hub to see why.'),
        to: '/family'
      };
    case 'family member left':
      return {
        text: i18nT('{{name}} moved to another family, as the office accepted.', {
          name: n.Detail || i18nT('Someone')
        }),
        to: '/family'
      };
    case 'move accepted':
      return {
        text: i18nT('The office accepted {{name}}’s move to your family.', {
          name: n.Detail || i18nT('someone')
        }),
        to: '/family'
      };
    case 'move not accepted':
      return {
        text: i18nT('The office did not accept {{name}}’s move to your family. Please call the Mandal office.', {
          name: n.Detail || i18nT('someone')
        }),
        to: '/family'
      };
    case 'move waiting':
      return {
        text: i18nT('Someone asked to move between families. Please check it.'),
        to: '/families?status=moves'
      };
    case 'family member joined':
      return {
        text: i18nT('{{name}} signed in and joined your family.', {
          name: n.Detail || i18nT('Someone you added')
        }),
        to: '/family'
      };
    case 'family changed':
      return {
        text: i18nT('A family changed details you checked. Please look at the change.'),
        to: '/families?status=changes'
      };
    case 'details corrected':
      return {
        text: n.Detail ? i18nT('The Mandal office corrected {{name}}’s details. Open the Family Hub to see what changed.', {
          name: n.Detail
        }) : i18nT('The Mandal office corrected your family’s details. Open the Family Hub to see what changed.'),
        to: '/family'
      };
    case 'many checks':
      return {
        text: i18nT('Many contact details were checked from one internet connection today. Someone may be testing who is registered.'),
        to: '/admin/activity'
      };
    case 'new request':
      return {
        text: i18nT('A family asked {{what}}.', {
          what: n.Detail && REQUEST_WORDS[n.Detail] ? i18nT(REQUEST_WORDS[n.Detail]) : i18nT('something about its data')
        }),
        to: '/admin/requests'
      };
    default:
      return {
        text: n.AppUID ? text('{{which}} has an update.') : i18nT('There is an update.'),
        to: n.AppID ? applicationPath(n.AppID) : '/'
      };
  }
}
export function NoticeBell({
  refreshKey
}) {
  const tr = useTr();
  const navigate = useNavigate();
  const [data, setData] = useState({
    notices: [],
    unread: 0
  });
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState(null); // { notice, more } while the small message shows
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const seen = useRef(null); // the notices already known, so only new ones make a message

  const load = useCallback(() => {
    fetchNotices().then(res => {
      setData(res);
      const fresh = res.notices.filter(n => !n.Read && seen.current && !seen.current.has(n.NoticeID));
      // The first time, everything already there is simply known; a message is only for what arrives after
      seen.current = new Set(res.notices.map(n => n.NoticeID));
      if (fresh.length > 0) setToast({
        notice: fresh[0],
        more: fresh.length - 1
      });
    }).catch(() => {});
  }, []);

  // On every page change, when the window comes back into view, when notices are read elsewhere, and every minute
  // while the tab is in view (a tab in the background does not ask the server)
  useEffect(() => {
    load();
  }, [load, refreshKey]);
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) load();
    }, REFRESH_MS);
    const shown = () => {
      if (!document.hidden) load();
    };
    window.addEventListener('focus', load);
    window.addEventListener('notices-changed', load);
    document.addEventListener('visibilitychange', shown);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', load);
      window.removeEventListener('notices-changed', load);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [load]);

  // The message goes away by itself
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // Close on Escape (focus goes back to the bell) or on a click outside
  useEffect(() => {
    if (!open) return undefined;
    const onKey = e => {
      if (e.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onClick = e => {
      if (!wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open]);
  const openNotice = async n => {
    setOpen(false);
    setToast(null);
    await markNoticeRead(n.NoticeID).catch(() => {});
    // The family's own status changed: load the portal afresh, so the whole of it opens (or the reason shows)
    if (n.Kind === 'family accepted' || n.Kind === 'family not accepted') window.location.assign(describe(n).to);else navigate(describe(n).to);
  };
  const unread = data.unread;
  const label = unread > 0 ? i18nT('Updates, {{count}} new', {
    count: unread
  }) : i18nT('Updates');
  return <div ref={wrapRef} className="relative">
      <button ref={buttonRef} type="button" onClick={() => {
      setOpen(o => !o);
      setToast(null);
      if (!open) load();
    }} aria-expanded={open} aria-controls="notice-panel" aria-label={label} title={tr("Updates")} className={`relative inline-flex items-center justify-center h-10 w-10 rounded-lg transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400
          ${open ? 'bg-slate-800 text-slate-100' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}>
        <Bell className="w-[18px] h-[18px]" strokeWidth={1.75} aria-hidden="true" />
        {unread > 0 && <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full btn-primary text-[11px] font-semibold leading-4 text-center tabular-nums ring-2 ring-slate-950" aria-hidden="true">
            {unread > 9 ? '9+' : unread}
          </span>}
      </button>

      {/* Something new arrived: a short message under the bell. Read out once, politely, by screen readers. */}
      <div aria-live="polite" className="contents">
        {toast && !open && <div role="status" className="fixed left-4 right-4 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-96 z-50 rounded-xl border border-slate-800 bg-slate-900 shadow-raised text-slate-100 animate-slide-up">
            <div className="px-4 py-3 flex items-start gap-3">
              <Bell className="w-4 h-4 mt-0.5 flex-shrink-0 text-brand-300" strokeWidth={1.75} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-white">{tr(describe(toast.notice).text)}</p>
                {toast.more > 0 && <p className="mt-0.5 text-xs text-slate-400">{tr("and")}{" "}{toast.more}{" "}{tr("more")}{" "}{toast.more === 1 ? tr("update") : tr("updates")}</p>}
                <div className="mt-2 flex gap-4">
                  <button type="button" onClick={() => openNotice(toast.notice)} className="text-sm font-medium text-brand-300 hover:text-brand-200 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{tr("View")}{" "}</button>
                  {toast.more > 0 && <button type="button" onClick={() => {
                setToast(null);
                setOpen(true);
              }} className="text-sm text-slate-400 hover:text-slate-200 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{tr("See all")}{" "}</button>}
                </div>
              </div>
              <button type="button" onClick={() => setToast(null)} aria-label={tr("Close")} className="-mr-1 -mt-1 h-8 w-8 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-200 hover:bg-slate-800 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>}
      </div>

      {open && <div id="notice-panel" role="region" aria-label={tr("Updates")} className="fixed left-4 right-4 top-16 sm:absolute sm:left-auto sm:right-0 sm:top-12 sm:w-96 z-50 rounded-xl border border-slate-800 bg-slate-900 shadow-raised text-slate-100 animate-fade-in">
          <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-white">{tr("Updates")}</h2>
            {unread > 0 && <button type="button" onClick={() => markNoticesRead().catch(() => {})} className="text-sm text-brand-300 hover:text-brand-200 underline underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{tr("Mark all as read")}{" "}</button>}
          </div>
          {data.notices.length === 0 ? <p className="px-4 py-6 text-sm text-slate-400 text-center">{tr("No updates yet. When something needs you, you will see it here.")}</p> : <ul className="max-h-[60vh] overflow-y-auto divide-y divide-slate-800">
              {data.notices.map(n => <li key={n.NoticeID}>
                  <button type="button" onClick={() => openNotice(n)} className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors cursor-pointer ${n.Read ? 'hover:bg-slate-800/50' : 'bg-brand-950 hover:bg-brand-900/70'} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400`}>
                    <span className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${n.Read ? 'bg-transparent' : 'bg-brand-500'}`} aria-hidden="true" />
                    <span className="min-w-0">
                      <span className={`block text-sm ${n.Read ? 'text-slate-300' : 'font-medium text-white'}`}>
                        {!n.Read && <span className="sr-only">{i18nT("New:")}{" "}</span>}
                        {i18nT(describe(n).text)}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-500">{formatDate(n.At)}</span>
                    </span>
                  </button>
                </li>)}
            </ul>}
        </div>}
    </div>;
}