import { i18nT, useTr } from "../../i18n";
import { useTranslation } from "react-i18next";
// src/components/overview/ApplicationsView.jsx — The Overview's list of every scholarship and loan application (spec §14.3):
// search it and narrow it down, a page at a time, open one on the review page, or download everything that matches.
// The search, the choices and the page live in the page address, so coming back from an application lands on the same
// list. The server sends only what the list shows: never the income or contact details.

import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronRight, Download, Inbox, Search } from 'lucide-react';
import { fetchEntries, downloadEntries } from '../../services/staffService';
import { SelectBox } from '../common/FormControls';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Spinner } from '../common/Spinner';
import { Alert } from '../common/Alert';
import { Pager } from '../../pages/ActivityLogPage';
import { fieldCls } from '../../utils/formFields';
import { formatAmount, formatDate, statusLabel, statusVariant } from '../../utils/applications';
import { reviewPath } from '../../utils/routes';
import { FILTER_KEYS } from '../../utils/overview';
const PAGE_SIZES = [10, 25];
const LEVEL_WORDS = {
  std1to8: 'Std 1 to 8',
  std9to12: 'Std 9 to 12',
  diploma: 'Diploma or ITI',
  graduation: 'Graduation',
  pg: 'Post-graduation'
};
const STATUSES = [['waiting', 'Sent or sent back'], ['review', 'In review'], ['approved', 'Approved'], ['paid', 'Paid'], ['rejected', 'Not approved'], ['withdrawn', 'Withdrawn']];
const PAYMENTS = [['unpaid', 'Not paid yet'], ['part', 'Part paid'], ['paid', 'Paid in full'], ['none', 'Nothing to pay yet']];
const COLUMNS = 'lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_10rem_6.5rem_6.5rem_7rem_1rem]';
const rupees = n => formatAmount(n) || '₹0';
const control = `${fieldCls} !h-9 text-sm cursor-pointer`;

// What has been paid, said in words as well as the amount
function PaidCell({
  row
}) {
  useTranslation();
  if (row.Payment === 'none') return <span className="text-slate-500">—</span>;
  return <>
      <span className="block text-slate-200">{rupees(row.Paid)}</span>
      <span className={`block text-xs ${row.Payment === 'paid' ? 'text-success-300' : 'text-slate-500'}`}>
        {row.Payment === 'paid' ? i18nT("paid in full") : row.Payment === 'part' ? `${rupees(row.StillToPay)} to go` : i18nT("not paid yet")}
      </span>
    </>;
}
function Row({
  row,
  onOpen
}) {
  const tr = useTr();
  const family = row.FamilyRef || row.FamilyID;
  return <li className={`relative group px-4 sm:px-5 py-3 hover:bg-slate-800/40 focus-within:bg-slate-800/40 transition-colors lg:grid ${COLUMNS} lg:gap-4 lg:items-center`}>
      <div className="min-w-0">
        <h3 className="text-sm font-medium leading-5">
          <button type="button" onClick={() => onOpen(row)} className="text-left text-white group-hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 after:absolute after:inset-0">
            {row.Student || tr("Student")}
          </button>
        </h3>
        <p className="flex flex-wrap gap-x-3 text-xs text-slate-500">
          <span className="font-mono">{row.AppUID}</span>
          <span className="font-mono">{family}</span>
          <span>{tr("sent")}{" "}{formatDate(row.SentOn) || '—'}</span>
        </p>
      </div>
      <p className="hidden lg:block min-w-0 text-sm text-slate-300">
        {row.Kind}
        <span className="block text-xs text-slate-500 truncate">{LEVEL_WORDS[row.Level] || tr("Level not given")}</span>
      </p>
      <div className="mt-2 lg:mt-0">
        <Badge variant={statusVariant(row.Status)} size="sm">{statusLabel(row.Status, row.Step)}</Badge>
        <span className="lg:hidden ml-2 text-xs text-slate-400">{row.Kind} · {LEVEL_WORDS[row.Level] || tr("level not given")}</span>
      </div>
      {/* On a phone the three amounts sit on one line under the name, each with its own word */}
      <dl className="mt-2 lg:mt-0 grid grid-cols-3 gap-2 lg:contents text-sm tabular-nums">
        <div className="lg:text-right">
          <dt className="lg:sr-only text-xs text-slate-500">{tr("Asked for")}</dt>
          <dd className="text-slate-200">{rupees(row.Requested)}</dd>
        </div>
        <div className="lg:text-right">
          <dt className="lg:sr-only text-xs text-slate-500">{tr("Approved")}</dt>
          <dd className="text-slate-200">{row.Approved > 0 ? rupees(row.Approved) : <span className="text-slate-500">—</span>}</dd>
        </div>
        <div className="lg:text-right">
          <dt className="lg:sr-only text-xs text-slate-500">{tr("Paid")}</dt>
          <dd><PaidCell row={row} /></dd>
        </div>
      </dl>
      <ChevronRight className="hidden lg:block w-4 h-4 text-slate-600 group-hover:text-brand-300" aria-hidden="true" />
    </li>;
}
export function ApplicationsView({
  params,
  update
}) {
  const tr = useTr();
  const navigate = useNavigate();
  const location = useLocation();
  const filters = Object.fromEntries(FILTER_KEYS.map(k => [k, params.get(k) || '']));
  const limit = PAGE_SIZES.includes(Number(params.get('limit'))) ? Number(params.get('limit')) : PAGE_SIZES[0];
  const page = Math.max(1, parseInt(params.get('page'), 10) || 1);
  const [search, setSearch] = useState(filters.q);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const key = JSON.stringify(filters);

  // The typed search reaches the address after a short pause
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() !== filters.q) update({
        q: search.trim(),
        page: ''
      }, {
        replace: true
      });
    }, 300);
    return () => clearTimeout(t);
  }, [search, filters.q, update]);
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    fetchEntries({
      ...JSON.parse(key),
      page,
      limit
    }).then(res => {
      if (!ignore) {
        setData(res);
        setError(null);
      }
    }).catch(err => {
      if (!ignore) setError(err.message || 'We could not load the applications.');
    }).finally(() => {
      if (!ignore) setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [key, page, limit]);
  const narrowed = FILTER_KEYS.some(k => filters[k]);
  const clear = () => {
    setSearch('');
    update({
      ...Object.fromEntries(FILTER_KEYS.map(k => [k, ''])),
      page: ''
    });
  };
  const choose = k => e => update({
    [k]: e.target.value,
    page: ''
  });
  const open = row => navigate(reviewPath(row.AppID), {
    state: {
      from: location.pathname + location.search
    }
  });
  const download = async () => {
    setSaving(true);
    try {
      await downloadEntries(filters);
    } catch (err) {
      setError(err.message || 'We could not make the file.');
    } finally {
      setSaving(false);
    }
  };
  const rows = data?.applications || [];
  const total = data?.total || 0;
  const shownPage = data?.page || page;
  const first = total === 0 ? 0 : (shownPage - 1) * limit + 1;
  const last = Math.min(total, (shownPage - 1) * limit + rows.length);
  const t = data?.totals;
  return <section aria-labelledby="apps-title" aria-busy={loading} className="rounded-xl glass-panel overflow-hidden">
      <h2 id="apps-title" className="sr-only">{tr("Every application")}</h2>
      {/* The search and the download, then what to narrow by: each choice says in its own words what it is */}
      <div className="px-4 sm:px-5 pt-3 flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" aria-hidden="true" />
          <label htmlFor="apps-search" className="sr-only">{tr("Search applications")}</label>
          <input id="apps-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={tr("Student, application number or family")} autoComplete="off" className={`${fieldCls} !h-9 pl-9`} />
        </div>
        <Button variant="secondary" size="sm" icon={Download} isLoading={saving} disabled={total === 0} onClick={download} className="!min-h-9">{tr("Download")}{" "}</Button>
      </div>
      <div className="px-4 sm:px-5 pt-2 pb-3 border-b border-slate-800 grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
        <label htmlFor="apps-kind" className="sr-only">{tr("Kind")}</label>
        <SelectBox id="apps-kind" value={filters.kind} onChange={choose('kind')} className={control} wrapperClassName="sm:w-36">
          <option value="">{tr("All kinds")}</option>
          <option value="scholarship">{tr("Scholarships")}</option>
          <option value="loan">{tr("Loans")}</option>
        </SelectBox>
        <label htmlFor="apps-status" className="sr-only">{tr("Where it stands")}</label>
        <SelectBox id="apps-status" value={filters.status} onChange={choose('status')} className={control} wrapperClassName="sm:w-44">
          <option value="">{tr("Any status")}</option>
          {STATUSES.map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
        </SelectBox>
        <label htmlFor="apps-level" className="sr-only">{tr("Level of study")}</label>
        <SelectBox id="apps-level" value={filters.level} onChange={choose('level')} className={control} wrapperClassName="sm:w-40">
          <option value="">{tr("Any level")}</option>
          {Object.entries(LEVEL_WORDS).map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
        </SelectBox>
        <label htmlFor="apps-payment" className="sr-only">{tr("Payment")}</label>
        <SelectBox id="apps-payment" value={filters.payment} onChange={choose('payment')} className={control} wrapperClassName="sm:w-44">
          <option value="">{tr("Any payment")}</option>
          {PAYMENTS.map(([v, l]) => <option key={v} value={v}>{tr(l)}</option>)}
        </SelectBox>
        <div className="col-span-2 flex items-center gap-2 text-sm text-slate-400">
          <label htmlFor="apps-from" className="whitespace-nowrap">{tr("Sent from")}</label>
          <input id="apps-from" type="date" value={filters.from} max={filters.to || undefined} onChange={choose('from')} className={`${fieldCls} !h-9 text-sm min-w-0 sm:w-40`} />
          <label htmlFor="apps-to">{tr("to")}</label>
          <input id="apps-to" type="date" value={filters.to} min={filters.from || undefined} onChange={choose('to')} className={`${fieldCls} !h-9 text-sm min-w-0 sm:w-40`} />
        </div>
      </div>

      {error && <div className="px-4 sm:px-5 pt-3"><Alert type="error">{tr(error)}</Alert></div>}

      {/* What the matching applications add up to */}
      {data && total > 0 && <p className="px-4 sm:px-5 py-2.5 border-b border-slate-800 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500 tabular-nums">
          <span><span className="text-slate-200">{total}</span> {total === 1 ? tr("application") : tr("applications")}</span>
          <span>{tr("asked for")}{" "}<span className="text-slate-200">{rupees(t.requested)}</span></span>
          <span>{tr("approved")}{" "}<span className="text-slate-200">{rupees(t.approved)}</span></span>
          <span>{tr("paid")}{" "}<span className="text-slate-200">{rupees(t.paid)}</span></span>
          <span>{tr("still to pay")}{" "}<span className="text-slate-200">{rupees(t.stillToPay)}</span></span>
        </p>}

      <div className={`hidden lg:grid ${COLUMNS} gap-4 px-5 py-2 border-b border-slate-800 bg-slate-950/40 text-xs text-slate-500`}>
        <span>{tr("Student")}</span>
        <span>{tr("Kind")}</span>
        <span>{tr("Where it stands")}</span>
        <span className="text-right">{tr("Asked for")}</span>
        <span className="text-right">{tr("Approved")}</span>
        <span className="text-right">{tr("Paid")}</span>
        <span />
      </div>

      {!data && loading && <div className="py-12 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
      {data && rows.length === 0 && <div className="px-5 py-12 flex flex-col items-center gap-2 text-center">
          <Inbox className="w-6 h-6 text-slate-500" aria-hidden="true" />
          <p className="text-sm text-slate-400">{narrowed ? tr("No application matches your search and choices.") : tr("No application has been sent yet.")}</p>
          {narrowed && <Button size="sm" variant="ghost" onClick={clear}>{tr("Clear the search and choices")}</Button>}
        </div>}
      {rows.length > 0 && <ul className={`divide-y divide-slate-800 transition-opacity duration-150 ${loading ? 'opacity-60' : ''}`}>
          {rows.map(row => <Row key={row.AppID} row={row} onOpen={open} />)}
        </ul>}

      {/* Where you are in the list, how many to a page, and the pages */}
      {total > 0 && <div className="px-4 sm:px-5 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
            <span className="tabular-nums">{tr("Showing")}{" "}<span className="text-slate-300">{first}–{last}</span>{" "}{tr("of")}{" "}<span className="text-slate-300">{total}</span></span>
            <label className="inline-flex items-center gap-2 whitespace-nowrap">
              <span>{tr("Per page")}</span>
              <SelectBox value={String(limit)} onChange={e => update({
            limit: e.target.value === String(PAGE_SIZES[0]) ? '' : e.target.value,
            page: ''
          })} className={`${fieldCls} !h-8 !w-20 text-xs cursor-pointer`} aria-label={tr("Applications per page")}>
                {PAGE_SIZES.map(n => <option key={n} value={n}>{n}</option>)}
              </SelectBox>
            </label>
            {narrowed && <button type="button" onClick={clear} className="text-brand-300 hover:text-brand-200 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{tr("Clear the search and choices")}</button>}
          </div>
          <Pager page={shownPage} pages={data?.pages || 1} onGo={n => update({
        page: n === 1 ? '' : n
      })} />
        </div>}
    </section>;
}