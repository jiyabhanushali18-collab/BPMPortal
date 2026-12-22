import { i18nT, useTr } from "../../i18n";
// src/components/overview/FamiliesView.jsx — Each family's applications and money, most paid first, 10 a page, on the
// Overview (spec §14.3). Opening a family shows its applications in the Applications list. Families are told apart by
// their reference, never by surname, so two families with the same surname stay separate.

import { useEffect, useState } from 'react';
import { ChevronRight, Download, Search, Users } from 'lucide-react';
import { fetchEntries, downloadFamilyTotals } from '../../services/staffService';
import { Button } from '../common/Button';
import { Spinner } from '../common/Spinner';
import { Alert } from '../common/Alert';
import { Pager } from '../../pages/ActivityLogPage';
import { fieldCls } from '../../utils/formFields';
import { formatAmount } from '../../utils/applications';
const COLUMNS = 'lg:grid-cols-[minmax(0,1.6fr)_5.5rem_7rem_7rem_7rem_7rem_1rem]';
const rupees = n => formatAmount(n) || '₹0';
const plural = (n, word) => `${word}${n === 1 ? '' : 's'}`;
// Which kinds the family's applications are, in words: "scholarships", "loan", or "1 loan" when both
const kinds = f => f.Loans === 0 ? plural(f.Scholarships, 'scholarship') : f.Scholarships === 0 ? plural(f.Loans, 'loan') : `${f.Loans} ${plural(f.Loans, 'loan')}`;
export function FamiliesView({
  params,
  update,
  onOpenFamily
}) {
  const tr = useTr();
  const q = params.get('fq') || '';
  const page = Math.max(1, parseInt(params.get('fpage'), 10) || 1);
  const [search, setSearch] = useState(q);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      if (search.trim() !== q) update({
        fq: search.trim(),
        fpage: ''
      }, {
        replace: true
      });
    }, 300);
    return () => clearTimeout(t);
  }, [search, q, update]);
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    fetchEntries({
      q,
      familyPage: page,
      limit: 10
    }).then(res => {
      if (!ignore) {
        setData(res.families);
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
  }, [q, page]);
  const download = async () => {
    setSaving(true);
    try {
      await downloadFamilyTotals({
        q
      });
    } catch (err) {
      setError(err.message || 'We could not make the file.');
    } finally {
      setSaving(false);
    }
  };
  const rows = data?.rows || [];
  const total = data?.total || 0;
  const shownPage = data?.page || page;
  const first = total === 0 ? 0 : (shownPage - 1) * 10 + 1;
  const last = Math.min(total, (shownPage - 1) * 10 + rows.length);
  return <section aria-labelledby="families-title" aria-busy={loading} className="rounded-xl glass-panel overflow-hidden">
      <h2 id="families-title" className="sr-only">{tr("Each family's applications and money")}</h2>
      <div className="px-4 sm:px-5 py-3 border-b border-slate-800 flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" aria-hidden="true" />
          <label htmlFor="families-search" className="sr-only">{tr("Search families")}</label>
          <input id="families-search" type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={tr("Family reference, student or who registered it")} autoComplete="off" className={`${fieldCls} !h-9 pl-9`} />
        </div>
        <Button variant="secondary" size="sm" icon={Download} isLoading={saving} disabled={total === 0} onClick={download} className="!min-h-9">{tr("Download")}{" "}</Button>
      </div>

      {error && <div className="px-4 sm:px-5 pt-3"><Alert type="error">{tr(error)}</Alert></div>}

      <div className={`hidden lg:grid ${COLUMNS} gap-4 px-5 py-2 border-b border-slate-800 bg-slate-950/40 text-xs text-slate-500`}>
        <span>{tr("Family")}</span>
        <span className="text-right">{tr("Applications")}</span>
        <span className="text-right">{tr("Asked for")}</span>
        <span className="text-right">{tr("Approved")}</span>
        <span className="text-right">{tr("Paid")}</span>
        <span className="text-right">{tr("Still to pay")}</span>
        <span />
      </div>

      {!data && loading && <div className="py-12 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
      {data && rows.length === 0 && <div className="px-5 py-12 flex flex-col items-center gap-2 text-center">
          <Users className="w-6 h-6 text-slate-500" aria-hidden="true" />
          <p className="text-sm text-slate-400">{q ? tr("No family matches your search.") : tr("No family has applied yet.")}</p>
        </div>}
      {rows.length > 0 && <ul className={`divide-y divide-slate-800 transition-opacity duration-150 ${loading ? 'opacity-60' : ''}`}>
          {rows.map(f => <li key={f.FamilyID} className={`relative group px-4 sm:px-5 py-3 hover:bg-slate-800/40 focus-within:bg-slate-800/40 transition-colors lg:grid ${COLUMNS} lg:gap-4 lg:items-center`}>
              <div className="min-w-0">
                <h3 className="text-sm font-medium leading-5">
                  <button type="button" onClick={() => onOpenFamily(f)} className="text-left font-mono text-white group-hover:text-brand-300 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 after:absolute after:inset-0">
                    {f.FamilyRef || f.FamilyID}
                  </button>
                </h3>
                <p className="text-xs text-slate-500">
                  {f.RegisteredBy && <>{i18nT("registered by")}{" "}{f.RegisteredBy} · </>}
                  {f.Students} {f.Students === 1 ? tr("student") : tr("students")}
                  {f.NotApproved > 0 && <> · {f.NotApproved}{" "}{i18nT("not approved")}</>}
                </p>
              </div>
              <dl className="mt-2 lg:mt-0 grid grid-cols-2 sm:grid-cols-4 gap-2 lg:contents text-sm tabular-nums">
                <div className="hidden lg:block lg:text-right">
                  <dt className="sr-only">{i18nT("Applications")}</dt>
                  <dd className="text-slate-200">
                    {f.Applications}
                    <span className="block text-xs text-slate-500">
                      {kinds(f)}
                    </span>
                  </dd>
                </div>
                {[['Asked for', f.Requested], ['Approved', f.ApprovedAmount], ['Paid', f.Paid], ['Still to pay', f.StillToPay]].map(([label, n]) => <div key={label} className="lg:text-right">
                    <dt className="lg:sr-only text-xs text-slate-500">{i18nT(label)}</dt>
                    <dd className={n > 0 ? 'text-slate-200' : 'text-slate-500'}>{rupees(n)}</dd>
                  </div>)}
              </dl>
              <ChevronRight className="hidden lg:block w-4 h-4 text-slate-600 group-hover:text-brand-300" aria-hidden="true" />
            </li>)}
        </ul>}

      {total > 0 && <div className="px-4 sm:px-5 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <span className="text-xs text-slate-500 tabular-nums">{tr("Showing")}{" "}<span className="text-slate-300">{first}–{last}</span>{" "}{tr("of")}{" "}<span className="text-slate-300">{total}</span> {total === 1 ? tr("family") : tr("families")}</span>
          <Pager page={shownPage} pages={data?.pages || 1} onGo={n => update({
        fpage: n === 1 ? '' : n
      })} />
        </div>}
    </section>;
}