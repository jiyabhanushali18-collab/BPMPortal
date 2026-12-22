import { useTr } from "../i18n";
// src/pages/ActivityLogPage.jsx — The activity log (spec P16), Administrator only, laid out like a production log viewer:
// one dense row per event (time to the second, who, what, about what), newest first, grouped by day, page by page with
// the total. Filters by kind of action, person and dates; the page and filters live in the address, so refreshing or
// going back keeps the place. "Live" adds new events as they happen; a row opens to show its details. Nothing here can
// be changed or deleted.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, ChevronLeft, ChevronsLeft, ChevronsRight, RefreshCw, Radio, Download } from 'lucide-react';
import { fetchActivity, downloadActivity } from '../services/staffService';
import { PageHeader } from '../components/layout/PageHeader';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { SelectBox } from '../components/common/FormControls';
import { fieldCls } from '../utils/formFields';
import { formatDate } from '../utils/applications';
import { dayLabel } from '../utils/chat';
import { TAB_PATHS } from '../utils/routes';
const SIZES = [10, 25];
const LIVE_EVERY_MS = 10000;
const keyOf = e => `${e.At}-${e.Action}-${e.ByMemberID}`;

// The page numbers to show: the first, the last, and the ones around this page, with gaps between
function pageList(page, pages) {
  const wanted = new Set([1, pages, page - 1, page, page + 1].filter(n => n >= 1 && n <= pages));
  const sorted = [...wanted].sort((a, b) => a - b);
  const out = [];
  sorted.forEach((n, i) => {
    if (i > 0 && n - sorted[i - 1] > 1) out.push(`gap-${n}`);
    out.push(n);
  });
  return out;
}
const pageBtn = 'min-w-9 h-9 px-2 inline-flex items-center justify-center rounded-md text-sm tabular-nums transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-40 disabled:cursor-default';
export function Pager({
  page,
  pages,
  onGo
}) {
  const tr = useTr();
  if (pages <= 1) return null;
  const arrow = (label, Icon, to, disabled) => <button type="button" className={`${pageBtn} text-slate-400 hover:text-slate-100 hover:bg-slate-800 disabled:hover:bg-transparent`} onClick={() => onGo(to)} disabled={disabled} aria-label={label}>
      <Icon className="w-4 h-4" strokeWidth={1.75} aria-hidden="true" />
    </button>;
  return <nav aria-label={tr("Pages")} className="flex items-center gap-1">
      {arrow('First page', ChevronsLeft, 1, page === 1)}
      {arrow('Previous page', ChevronLeft, page - 1, page === 1)}
      <span className="hidden sm:flex items-center gap-1">
        {pageList(page, pages).map(n => typeof n === 'string' ? <span key={n} className="px-1 text-slate-600" aria-hidden="true">…</span> : <button key={n} type="button" onClick={() => onGo(n)} aria-current={n === page ? 'page' : undefined} aria-label={`Page ${n}`} className={`${pageBtn} ${n === page ? 'bg-slate-800 text-white font-medium' : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'}`}>
            {n}
          </button>)}
      </span>
      <span className="sm:hidden px-2 text-sm text-slate-400 tabular-nums">{page} / {pages}</span>
      {arrow('Next page', ChevronRight, page + 1, page === pages)}
      {arrow('Last page', ChevronsRight, pages, page === pages)}
    </nav>;
}

// What kind of event it is, by its words: the tag carries a word as well as a colour
function kindOf(action = '') {
  const a = action.toLowerCase();
  if (/opened/.test(a)) return {
    label: 'Viewed',
    variant: 'info'
  };
  if (/signed out everywhere|erased|hidden|reported/.test(a)) return {
    label: 'Security',
    variant: 'danger'
  };
  if (/role|designation|setting|reassigned|privacy request/.test(a)) return {
    label: 'Admin',
    variant: 'admin'
  };
  if (/not accepted|not approved|rejected|withdrawn/.test(a)) return {
    label: 'Decision',
    variant: 'danger'
  };
  if (/sent back|returned/.test(a)) return {
    label: 'Decision',
    variant: 'warning'
  };
  if (/accepted|approved|paid|payment/.test(a)) return {
    label: 'Decision',
    variant: 'success'
  };
  return {
    label: 'Work',
    variant: 'default'
  };
}

// 14:03:22, in Indian time, as logs are read
const clock = at => new Date(at).toLocaleTimeString('en-IN', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false
});

// A detail value in plain words: numbers and words as they are, anything else as compact JSON
const shown = v => v === null || v === undefined || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v);

// Columns of a row on a wide screen: time, person, action, about, open
const COLS = 'md:grid md:grid-cols-[6rem_11rem_minmax(0,16rem)_minmax(0,1fr)_1.5rem] md:items-center md:gap-4';
function Row({
  entry,
  isNew
}) {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  const kind = kindOf(entry.Action);
  const details = Object.entries(entry.Detail || {});
  return <li className={`transition-colors duration-700 ${isNew ? 'bg-brand-950/50' : ''}`}>
      <button type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} className={`w-full text-left px-4 py-2.5 ${COLS} flex flex-wrap items-baseline gap-x-3 gap-y-1 cursor-pointer transition-colors duration-150 hover:bg-slate-800/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-400`}>
        <span className="font-mono text-xs text-slate-500 tabular-nums">{clock(entry.At)}</span>
        <span className="min-w-0 truncate text-sm text-slate-100">{entry.ByName || (entry.ByMemberID ? `#${entry.ByMemberID}` : tr("Portal"))}</span>
        <span className="basis-full md:basis-auto min-w-0 flex items-center gap-2">
          <Badge variant={kind.variant} size="sm">{tr(kind.label)}</Badge>
          <span className="min-w-0 truncate text-sm text-slate-300">{entry.Action}</span>
        </span>
        {entry.Target ? <span className="basis-full md:basis-auto min-w-0 truncate font-mono text-xs text-slate-400">{entry.Target}</span> : <span className="hidden md:block" />}
        <ChevronRight className={`hidden md:block w-4 h-4 text-slate-600 transition-transform duration-150 ${open ? 'rotate-90' : ''}`} strokeWidth={1.75} aria-hidden="true" />
      </button>
      {open && <dl className="mx-4 mb-3 rounded-md border border-slate-800 bg-slate-950/50 px-3 py-2.5 grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] gap-x-4 gap-y-1 font-mono text-xs">
          <dt className="text-slate-500">{tr("time (UTC)")}</dt>
          <dd className="text-slate-300 break-all">{new Date(entry.At).toISOString()}</dd>
          <dt className="text-slate-500">{tr("member")}</dt>
          <dd className="text-slate-300">{entry.ByMemberID ?? '—'}</dd>
          {details.map(([k, v]) => <Fragment key={k}>
              <dt className="text-slate-500 break-all">{k}</dt>
              <dd className="text-slate-300 break-all">{shown(v)}</dd>
            </Fragment>)}
          {details.length === 0 && <><dt className="text-slate-500">{tr("details")}</dt><dd className="text-slate-500">{tr("none recorded")}</dd></>}
        </dl>}
    </li>;
}
export function ActivityLogPage() {
  const tr = useTr();
  // The page and the filters are kept in the address
  const [params, setParams] = useSearchParams();
  const filters = {
    action: params.get('action') || '',
    by: params.get('by') || '',
    from: params.get('from') || '',
    to: params.get('to') || ''
  };
  const page = Math.max(1, parseInt(params.get('page'), 10) || 1);
  const limit = SIZES.includes(Number(params.get('limit'))) ? Number(params.get('limit')) : 10;
  const [by, setBy] = useState(filters.by); // typed name, applied after a short pause
  const [data, setData] = useState(null); // { entries, total, pages }
  const [actions, setActions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [live, setLive] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [fresh, setFresh] = useState(() => new Set()); // just arrived in the live view, marked for a moment
  const [waitingNew, setWaitingNew] = useState(0); // arrived while reading a later page
  const newest = useRef(null);
  const top = useRef(null);

  // Change the address: a filter or page size goes back to page 1
  const update = useCallback((changes, {
    keepPage = false
  } = {}) => {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      Object.entries(changes).forEach(([k, v]) => v ? next.set(k, String(v)) : next.delete(k));
      if (!keepPage && !('page' in changes)) next.delete('page');
      if (next.get('page') === '1') next.delete('page');
      return next;
    });
  }, [setParams]);
  const query = useMemo(() => ({
    ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)),
    page,
    limit
  }),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [params]);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchActivity(query);
      setData({
        entries: res.entries,
        total: res.total ?? res.entries.length,
        pages: res.pages || 1
      });
      setActions(res.actions || []);
      if (query.page === 1) newest.current = res.entries[0]?.At || null;
      setWaitingNew(0);
      // A page asked for beyond the last one (for example after a filter): go to the last real page
      if (res.pages && query.page > res.pages) update({
        page: res.pages
      }, {
        keepPage: true
      });
    } catch (err) {
      setError(err.message || 'We could not load the activity log.');
    } finally {
      setLoading(false);
    }
  }, [query, update]);
  useEffect(() => {
    load();
  }, [load]);

  // The person filter waits until typing stops
  useEffect(() => {
    const t = setTimeout(() => {
      if (by.trim() !== filters.by) update({
        by: by.trim()
      });
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [by]);

  // Live: ask only for what is newer than the newest event, every few seconds, while the page is in view.
  // On page 1 new events slide in at the top; on a later page they are counted, so the rows do not move while read.
  useEffect(() => {
    if (!live) return undefined;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const filtersOnly = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
        const res = await fetchActivity({
          ...filtersOnly,
          ...(newest.current ? {
            after: newest.current
          } : {})
        });
        if (res.entries.length === 0) return;
        newest.current = res.entries[0].At;
        if (page === 1) {
          setData(prev => {
            const entries = [...res.entries, ...(prev?.entries || [])].slice(0, limit);
            const total = (prev?.total || 0) + res.entries.length;
            return {
              entries,
              total,
              pages: Math.max(1, Math.ceil(total / limit))
            };
          });
          setFresh(new Set(res.entries.map(keyOf)));
          setTimeout(() => setFresh(new Set()), 2500);
        } else {
          setWaitingNew(n => n + res.entries.length);
        }
      } catch {/* the next tick tries again */}
    };
    const timer = setInterval(tick, LIVE_EVERY_MS);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, params]);
  const go = n => {
    update({
      page: n
    }, {
      keepPage: true
    });
    top.current?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
    });
  };
  const filtered = Boolean(filters.action || filters.by || filters.from || filters.to);
  const clear = () => {
    setBy('');
    setParams(limit === 10 ? {} : {
      limit: String(limit)
    });
  };
  const entries = data?.entries || [];
  const total = data?.total || 0;
  const pages = data?.pages || 1;
  const first = total === 0 ? 0 : (page - 1) * limit + 1;
  const last = Math.min(total, (page - 1) * limit + entries.length);

  // Everything the filters show, not only this page (at most 10,000 entries)
  const download = async () => {
    setDownloading(true);
    setError(null);
    try {
      await downloadActivity(Object.fromEntries(Object.entries(filters).filter(([, v]) => v)));
    } catch (err) {
      setError(err.message || 'We could not download the activity log.');
    } finally {
      setDownloading(false);
    }
  };
  let lastDay = '';
  return <div className="w-full animate-fade-in">
      <PageHeader compact context={<Link to={TAB_PATHS.admin} className="inline-flex items-center gap-1 rounded hover:text-slate-200 transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
            <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} aria-hidden="true" />{" "}{tr("Admin")}{" "}</Link>} title={tr("Activity log")} description={tr("Who did what, newest first. Nothing here can be changed or deleted, and it is kept for at least one year.")} actions={<>
            <Button size="sm" variant={live ? 'primary' : 'secondary'} icon={Radio} aria-pressed={live} onClick={() => setLive(v => !v)}>
              {live ? tr("Live") : tr("Go live")}
            </Button>
            <Button size="sm" variant="secondary" icon={RefreshCw} onClick={load} isLoading={loading && Boolean(data)}>{tr("Refresh")}</Button>
            <Button size="sm" variant="secondary" icon={Download} onClick={download} isLoading={downloading} disabled={!total}>{tr("Download for Excel")}</Button>
          </>} />

      <div ref={top} className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-8 flex flex-col gap-4 scroll-mt-4">
        {/* Filters */}
        <div className="grid grid-cols-2 md:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_10rem_10rem_auto] gap-3 items-end">
          <div className="col-span-2 md:col-span-1">
            <label htmlFor="log-action" className="block text-xs text-slate-500 mb-1">{tr("Action")}</label>
            <SelectBox id="log-action" value={filters.action} onChange={e => update({
            action: e.target.value
          })} className={`${fieldCls} !h-9 cursor-pointer`}>
              <option value="">{tr("Everything")}</option>
              {actions.map(a => <option key={a} value={a}>{a}</option>)}
            </SelectBox>
          </div>
          <div className="col-span-2 md:col-span-1">
            <label htmlFor="log-by" className="block text-xs text-slate-500 mb-1">{tr("Person")}</label>
            <input id="log-by" type="search" value={by} onChange={e => setBy(e.target.value)} placeholder={tr("Name")} className={`${fieldCls} !h-9`} />
          </div>
          <div>
            <label htmlFor="log-from" className="block text-xs text-slate-500 mb-1">{tr("From")}</label>
            <input id="log-from" type="date" value={filters.from} max={filters.to || undefined} onChange={e => update({
            from: e.target.value
          })} className={`${fieldCls} !h-9`} />
          </div>
          <div>
            <label htmlFor="log-to" className="block text-xs text-slate-500 mb-1">{tr("To")}</label>
            <input id="log-to" type="date" value={filters.to} min={filters.from || undefined} onChange={e => update({
            to: e.target.value
          })} className={`${fieldCls} !h-9`} />
          </div>
          <div className="col-span-2 md:col-span-1">
            {filtered && <Button size="sm" variant="ghost" onClick={clear}>{tr("Clear filters")}</Button>}
          </div>
        </div>

        {error && <Alert type="error">{tr(error)}</Alert>}

        {waitingNew > 0 && <button type="button" onClick={() => go(1)} className="self-start inline-flex items-center gap-2 rounded-md border border-brand-600/50 bg-brand-950/40 px-3 h-9 text-sm text-brand-300 cursor-pointer transition-colors duration-150 hover:bg-brand-950/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
            <span className="w-1.5 h-1.5 rounded-full bg-brand-500" aria-hidden="true" />
            {waitingNew}{" "}{tr("new")}{" "}{waitingNew === 1 ? tr("event") : tr("events")}{tr(", go to page 1")}{" "}</button>}

        <section className="rounded-xl glass-panel overflow-hidden" aria-label={tr("Events")} aria-busy={loading}>
          {/* Column heads */}
          <div className={`hidden md:grid px-4 py-2 border-b border-slate-800 bg-slate-950/40 text-xs text-slate-500 ${COLS}`}>
            <span>{tr("Time")}</span><span>{tr("Person")}</span><span>{tr("Action")}</span><span>{tr("About")}</span><span />
          </div>

          {!data && loading && <div className="py-12 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
          {data && entries.length === 0 && <p className="px-4 py-10 text-center text-sm text-slate-400">{filtered ? tr("Nothing matches these filters.") : tr("Nothing recorded yet.")}</p>}

          {entries.length > 0 && <ol className={`divide-y divide-slate-800/70 transition-opacity duration-150 ${loading ? 'opacity-60' : ''}`}>
              {entries.map((e, i) => {
            const day = formatDate(e.At);
            const heading = day !== lastDay;
            lastDay = day;
            return <Fragment key={`${keyOf(e)}-${i}`}>
                    {heading && <li className="px-4 py-1.5 bg-slate-950/40 text-xs font-medium text-slate-500">
                        {dayLabel(e.At)}{dayLabel(e.At) !== day && <span className="font-normal"> · {day}</span>}
                      </li>}
                    <Row entry={e} isNew={fresh.has(keyOf(e))} />
                  </Fragment>;
          })}
            </ol>}

          {/* Where you are, how many a page, and the pages */}
          {data && total > 0 && <div className="px-4 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
                <span className="tabular-nums">{tr("Showing")}{" "}<span className="text-slate-300">{first.toLocaleString('en-IN')}–{last.toLocaleString('en-IN')}</span>{" "}{tr("of")}{" "}<span className="text-slate-300">{total.toLocaleString('en-IN')}</span> {total === 1 ? tr("event") : tr("events")}
                </span>
                <label className="inline-flex items-center gap-2 whitespace-nowrap">
                  <span>{tr("Per page")}</span>
                  <SelectBox value={String(limit)} onChange={e => update({
                limit: e.target.value === '10' ? '' : e.target.value
              })} className={`${fieldCls} !h-8 !w-20 text-xs cursor-pointer`} aria-label={tr("Events per page")}>
                    {SIZES.map(n => <option key={n} value={n}>{n}</option>)}
                  </SelectBox>
                </label>
                {live && <span className="inline-flex items-center gap-1 text-brand-300">
                    <span className="w-1.5 h-1.5 rounded-full bg-brand-500" aria-hidden="true" />{tr("Live, checking every 10 seconds")}{" "}</span>}
              </div>
              <Pager page={page} pages={pages} onGo={go} />
            </div>}
        </section>
      </div>
    </div>;
}