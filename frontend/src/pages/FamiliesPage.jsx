import { i18nT, useTr } from "../i18n";
// src/pages/FamiliesPage.jsx — Families: the Verifier's job of accepting new families, kept apart from reviewing
// applications (spec §4.5, owner 29 Nov 2026). Waiting families come oldest first; accepted and not-accepted ones stay
// here to look up. A family opens on its own page with everything about it and the decision. An Administrator can look.
// What is shown lives in the page address, so coming back from a family lands on the same list.
// Changes waiting: accepted families whose checked details changed, checked again by a Verifier (spec R73).

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ChevronRight, Search, Users, XCircle } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { fetchFamilies, fetchHouseholdChanges, fetchMoves } from '../services/staffService';
import { ChangedFamilies } from '../components/review/ChangedFamilies';
import { MovesList } from '../components/review/MovesList';
import { PageHeader } from '../components/layout/PageHeader';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { SelectBox } from '../components/common/FormControls';
import { Pager } from './ActivityLogPage';
import { getInitials } from '../utils/family';
import { fieldCls } from '../utils/formFields';
import { formatDate } from '../utils/applications';
const SIZES = [10, 25];
const TABS = [{
  id: 'Pending',
  label: 'Waiting'
}, {
  id: 'Accepted',
  label: 'Accepted'
}, {
  id: 'Not accepted',
  label: 'Not accepted'
}, {
  id: 'changes',
  label: 'Changes'
}, {
  id: 'moves',
  label: 'Moves'
}, {
  // Families everyone moved out of: kept for their records, out of the other lists (spec §4.8)
  id: 'Closed',
  label: 'Closed'
}];
const COLUMNS = 'md:grid-cols-[minmax(0,1.6fr)_5rem_6.5rem_minmax(0,1.2fr)_1rem]';
const days = n => n === 0 ? 'Today' : `${n} ${n === 1 ? 'day' : 'days'}`;
export function FamiliesPage() {
  const tr = useTr();
  const {
    user
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const status = TABS.some(t => t.id === params.get('status')) ? params.get('status') : 'Pending';
  const q = params.get('q') || '';
  const limit = SIZES.includes(Number(params.get('limit'))) ? Number(params.get('limit')) : SIZES[0];
  const page = Math.max(1, parseInt(params.get('page'), 10) || 1);
  const [search, setSearch] = useState(q);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [changed, setChanged] = useState(null); // the families with changes waiting, on that tab
  const [moves, setMoves] = useState(null); // people moving between families, on that tab (spec §4.8)
  const [message, setMessage] = useState(null);
  const notice = message || location.state?.notice;
  const top = useRef(null);
  const update = useCallback((changes, {
    replace = false
  } = {}) => {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      Object.entries(changes).forEach(([k, v]) => v ? next.set(k, String(v)) : next.delete(k));
      if (!('page' in changes) || next.get('page') === '1') next.delete('page');
      return next;
    }, {
      replace
    });
  }, [setParams]);

  // The typed search reaches the address after a short pause
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() !== q) update({
        q: search.trim()
      }, {
        replace: true
      });
    }, 300);
    return () => clearTimeout(t);
  }, [search, q, update]);
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    const changes = status === 'changes';
    const moving = status === 'moves';
    // On the changes and moves tabs the list only supplies the counts
    Promise.all([fetchFamilies(changes || moving ? {} : {
      status,
      q,
      page,
      limit
    }), changes ? fetchHouseholdChanges() : null, moving ? fetchMoves() : null]).then(([res, ch, mv]) => {
      if (!ignore) {
        setData(res);
        setChanged(ch ? ch.families : null);
        setMoves(mv ? mv.moves : null);
        setError(null);
      }
    }).catch(err => {
      if (!ignore) setError(err.message || 'We could not load the families.');
    }).finally(() => {
      if (!ignore) setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [status, q, page, limit]);
  const showChanges = status === 'changes';
  const showMoves = status === 'moves';
  const rows = data?.families || [];
  const total = data?.total || 0;
  const pages = data?.pages || 1;
  const first = total === 0 ? 0 : (page - 1) * limit + 1;
  const last = Math.min(total, (page - 1) * limit + rows.length);
  const waiting = status === 'Pending';
  const open = f => navigate(`/families/${encodeURIComponent(f.FamilyID)}`, {
    state: {
      from: location.pathname + location.search
    }
  });
  const go = n => {
    update({
      page: n
    });
    top.current?.scrollIntoView({
      block: 'start',
      behavior: 'smooth'
    });
  };
  return <div className="w-full animate-fade-in">
      <PageHeader title={tr("Families")} description={user?.Role === 'Verifier' ? tr("Check each new family by phone, then accept it or send it back. Until accepted, a family can use nothing else in the portal.") : tr("Families registered with the Mandal. Only a Verifier accepts them.")} />

      <div ref={top} className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 flex flex-col gap-4 scroll-mt-4">
        {notice && <Alert type="success">{tr(notice)}</Alert>}
        {error && <Alert type="error">{tr(error)}</Alert>}

        {/* Waiting, accepted, not accepted */}
        <div role="tablist" aria-label={tr("Families")} className="tabs">
          {TABS.filter(t => (t.id !== 'changes' || showChanges || data?.counts?.Changes > 0) && (t.id !== 'moves' || showMoves || data?.counts?.Moves > 0) && (t.id !== 'Closed' || status === 'Closed' || data?.counts?.Closed > 0)).map(t => <button key={t.id} type="button" role="tab" ref={status === t.id ? el => el?.scrollIntoView({
          block: 'nearest',
          inline: 'nearest'
        }) : undefined} aria-selected={status === t.id} onClick={() => {
          setMessage(null);
          update({
            status: t.id === 'Pending' ? '' : t.id
          });
        }} className="tab">
              {i18nT(t.label)} <span className="ml-1 tabular-nums text-slate-500">{data?.counts?.[t.id === 'changes' ? 'Changes' : t.id === 'moves' ? 'Moves' : t.id] ?? ''}</span>
            </button>)}
        </div>

        {showChanges && changed && (changed.length > 0 ? <ChangedFamilies families={changed} canDecide={!!data?.canDecide} onDecided={(familyId, text) => {
        setChanged(prev => prev.filter(f => f.FamilyID !== familyId));
        setData(prev => prev && {
          ...prev,
          counts: {
            ...prev.counts,
            Changes: Math.max(0, (prev.counts.Changes || 1) - 1)
          }
        });
        setMessage(text);
      }} /> : <div className="rounded-xl glass-panel px-5 py-12 flex flex-col items-center gap-2 text-center">
            <Users className="w-6 h-6 text-slate-500" aria-hidden="true" />
            <p className="text-sm text-slate-400">{tr("No family has changes waiting to be checked.")}</p>
          </div>)}
        {showChanges && !changed && loading && <div className="py-12 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}

        {showMoves && moves && (moves.length > 0 ? <MovesList moves={moves} canDecide={!!data?.canDecide} onDecided={(moveId, text) => {
        setMoves(prev => prev.filter(m => m.MoveID !== moveId));
        setData(prev => prev && {
          ...prev,
          counts: {
            ...prev.counts,
            Moves: Math.max(0, (prev.counts.Moves || 1) - 1)
          }
        });
        setMessage(text);
      }} /> : <div className="rounded-xl glass-panel px-5 py-12 flex flex-col items-center gap-2 text-center">
            <Users className="w-6 h-6 text-slate-500" aria-hidden="true" />
            <p className="text-sm text-slate-400">{tr("Nobody is waiting to move between families.")}</p>
          </div>)}
        {showMoves && !moves && loading && <div className="py-12 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}

        {!showChanges && !showMoves && <section className="rounded-xl glass-panel overflow-hidden" aria-labelledby="families-title" aria-busy={loading}>
          <h2 id="families-title" className="sr-only">{tr(TABS.find(t => t.id === status).label)}{" "}{tr("families")}</h2>
          <div className="px-4 sm:px-5 py-3 border-b border-slate-800">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" aria-hidden="true" />
              <label htmlFor="families-search" className="sr-only">{tr("Search families")}</label>
              <input id="families-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={tr("Name, family ID or mobile number")} autoComplete="off" className={`${fieldCls} !h-9 pl-9`} />
            </div>
          </div>

          <div className={`hidden md:grid ${COLUMNS} gap-4 px-5 py-2.5 border-b border-slate-800 table-head`}>
            <span>{tr("Family")}</span>
            <span className="text-right">{tr("People")}</span>
            <span className="text-right">{tr("Applications")}</span>
            <span>{waiting ? tr("Sent, and waiting") : status === 'Closed' ? tr("Closed") : tr("Decided")}</span>
            <span />
          </div>

          {!data && loading && <div className="py-12 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
          {data && rows.length === 0 && <div className="px-5 py-12 flex flex-col items-center gap-2 text-center">
              <Users className="w-6 h-6 text-slate-500" aria-hidden="true" />
              <p className="text-sm text-slate-400">
                {q ? tr("No family matches your search.") : waiting ? tr("No family is waiting to be accepted.") : status === 'Accepted' ? tr("No family has been accepted yet.") : tr("No family has been sent back.")}
              </p>
            </div>}

          {rows.length > 0 && <ul className={`divide-y divide-slate-800 transition-opacity duration-150 ${loading ? 'opacity-60' : ''}`}>
              {rows.map(f => <li key={f.FamilyID} className={`relative group px-4 sm:px-5 py-3 hover:bg-slate-800/40 focus-within:bg-slate-800/40 transition-colors md:grid ${COLUMNS} md:gap-4 md:items-center`}>
                  <div className="min-w-0 flex items-start gap-3">
                    <span className="hidden sm:inline-flex avatar w-8 h-8 text-xs mt-0.5" aria-hidden="true">{f.HeadName || f.RegisteredByName ? getInitials(f.HeadName || f.RegisteredByName) : '—'}</span>
                    <div className="min-w-0">
                    <h3 className="text-sm font-medium leading-5">
                      <button type="button" onClick={() => open(f)} className="text-left text-white group-hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 after:absolute after:inset-0">
                        {f.HeadName || f.RegisteredByName || tr("New family")}{i18nT("’s family")}{" "}</button>
                    </h3>
                    <p className="flex flex-wrap items-center gap-x-3 text-xs text-slate-500">
                      <span className="font-mono">{f.FamilyRef || f.FamilyID}</span>
                      {f.Concerns > 0 && <span className="inline-flex items-center gap-1 text-warning-300">
                          <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />
                          {f.Concerns === 1 ? tr("1 thing to check") : `${f.Concerns} things to check`}
                        </span>}
                    </p>
                    {f.ClosedAt && <p className="mt-1 text-xs text-slate-400">{i18nT("Closed")}: {i18nT(f.ClosedReason || 'Closed')}, {formatDate(f.ClosedAt)}</p>}
                    {/* Not accepted: why, in the words the family was given */}
                    {f.Status === 'Not accepted' && <p className="mt-1.5 flex items-start gap-1.5 text-sm text-slate-300 break-words">
                        <XCircle className="w-4 h-4 mt-0.5 flex-shrink-0 text-danger-400" strokeWidth={1.75} aria-hidden="true" />
                        <span className="min-w-0">
                          <span className="font-medium text-danger-300">{i18nT("Reason:")}{" "}</span>
                          {f.Reason || <span className="text-slate-500">{i18nT("No reason was recorded.")}</span>}
                        </span>
                      </p>}
                    </div>
                  </div>
                  <p className="hidden md:block text-right text-sm text-slate-300 tabular-nums">{f.People}</p>
                  <p className="hidden md:block text-right text-sm text-slate-300 tabular-nums">{f.Applications || '—'}</p>
                  <p className="hidden md:block min-w-0 text-sm text-slate-300">
                    {waiting ? <>
                        <span className="block">{formatDate(f.RegisteredAt)}</span>
                        <span className={`block text-xs tabular-nums ${f.WaitingDays >= 7 ? 'text-warning-300' : 'text-slate-500'}`}>{i18nT("waiting")}{" "}{days(f.WaitingDays).toLowerCase()}</span>
                      </> : <>
                        {/* Closed: when everyone moved out; otherwise when it was decided (none yet: a dash) */}
                        <span className="block">{(f.ClosedAt ? formatDate(f.ClosedAt) : f.DecidedAt && formatDate(f.DecidedAt)) || '—'}</span>
                        {!f.ClosedAt && f.DecidedByName && <span className="block text-xs text-slate-500 truncate">{i18nT("by")}{" "}{f.DecidedByName}</span>}
                      </>}
                  </p>
                  <ChevronRight className="hidden md:block w-4 h-4 text-slate-600 group-hover:text-brand-300" aria-hidden="true" />
                  {/* On a phone: the facts on one quiet line */}
                  <p className="md:hidden mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-slate-400 tabular-nums">
                    <span>{f.People} {f.People === 1 ? tr("person") : tr("people")}</span>
                    {f.Applications > 0 && <span>{f.Applications} {f.Applications === 1 ? tr("application") : tr("applications")}</span>}
                    <span>{waiting ? `Waiting ${days(f.WaitingDays).toLowerCase()}` : `Decided ${formatDate(f.DecidedAt)}`}</span>
                  </p>
                </li>)}
            </ul>}

          {data && total > 0 && <div className="px-4 sm:px-5 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span className="tabular-nums">{tr("Showing")}{" "}<span className="text-slate-300">{first}–{last}</span>{" "}{tr("of")}{" "}<span className="text-slate-300">{total}</span></span>
                <label className="inline-flex items-center gap-2 whitespace-nowrap">
                  <span>{tr("Per page")}</span>
                  <SelectBox value={String(limit)} onChange={e => update({
                limit: e.target.value === String(SIZES[0]) ? '' : e.target.value
              })} className={`${fieldCls} !h-8 !w-20 text-xs cursor-pointer`} aria-label={tr("Families per page")}>
                    {SIZES.map(n => <option key={n} value={n}>{n}</option>)}
                  </SelectBox>
                </label>
              </div>
              <Pager page={Math.min(page, pages)} pages={pages} onGo={go} />
            </div>}
        </section>}
      </div>
    </div>;
}