import { i18nT, useTr } from "../../i18n";
// src/components/overview/PaymentsView.jsx — Every payment made, newest first, 10 a page, on the Overview (spec §14.3)

import { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { fetchPaymentsPage } from '../../services/staffService';
import { Spinner } from '../common/Spinner';
import { Alert } from '../common/Alert';
import { Pager } from '../../pages/ActivityLogPage';
import { formatAmount, formatDate } from '../../utils/applications';

// The columns, the same for the heading line and every payment; on a phone each payment is a short list instead
const COLUMNS = 'lg:grid-cols-[minmax(0,1.3fr)_7.5rem_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)_7rem]';
export function PaymentsView({
  params,
  update
}) {
  const tr = useTr();
  const page = Math.max(1, parseInt(params.get('ppage'), 10) || 1);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    fetchPaymentsPage(page).then(res => {
      if (!ignore) {
        setData(res);
        setError(null);
      }
    }).catch(err => {
      if (!ignore) setError(err.message || 'We could not load the payments.');
    }).finally(() => {
      if (!ignore) setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, [page]);
  const rows = data?.payments || [];
  const total = data?.total || 0;
  const shownPage = data?.page || page;
  const first = total === 0 ? 0 : (shownPage - 1) * 10 + 1;
  const last = Math.min(total, (shownPage - 1) * 10 + rows.length);
  return <section aria-labelledby="payments-title" aria-busy={loading} className="rounded-xl glass-panel overflow-hidden">
      <h2 id="payments-title" className="sr-only">{tr("Payments made")}</h2>
      {error && <div className="px-4 sm:px-5 pt-3"><Alert type="error">{tr(error)}</Alert></div>}
      {!data && loading && <div className="py-12 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
      {data && rows.length === 0 && <div className="px-5 py-12 flex flex-col items-center gap-2 text-center">
          <Wallet className="w-6 h-6 text-slate-500" aria-hidden="true" />
          <p className="text-sm text-slate-400">{tr("No payment has been recorded yet.")}</p>
        </div>}
      {rows.length > 0 && <div className={`hidden lg:grid ${COLUMNS} gap-4 px-5 py-2.5 border-b border-slate-800 table-head`}>
          <span>{tr("Student")}</span>
          <span>{tr("Paid on")}</span>
          <span>{tr("Paid to")}</span>
          <span>{tr("Reference")}</span>
          <span>{tr("Recorded by")}</span>
          <span className="text-right">{tr("Amount")}</span>
        </div>}
      {rows.length > 0 && <ul className={`divide-y divide-slate-800 transition-opacity duration-150 ${loading ? 'opacity-60' : ''}`}>
          {rows.map(p => <li key={p.PaymentID} className={`px-4 sm:px-5 py-3 text-sm text-slate-300 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 ${COLUMNS} lg:gap-4 lg:items-center`}>
              <div className="min-w-0">
                <p className="font-medium text-white truncate">{p.ApplicantName || '—'}</p>
                <p className="font-mono text-xs text-slate-500">{p.AppUID}</p>
              </div>
              <p className="lg:hidden text-right font-medium text-white tabular-nums">{formatAmount(p.Amount)}</p>
              <p className="col-span-2 lg:col-span-1 tabular-nums">{formatDate(p.PaidOn)}<span className="lg:block text-[13px] lg:text-xs text-slate-500"><span className="lg:hidden">, </span>{p.Method}</span></p>
              <p className="col-span-2 lg:col-span-1 min-w-0 break-words"><span className="lg:hidden text-slate-500">{i18nT("Paid to")}{" "}</span>{p.PaidTo}</p>
              <p className="col-span-2 lg:col-span-1 min-w-0 break-all"><span className="lg:hidden text-slate-500">{i18nT("Reference")}{" "}</span><span className="font-mono text-xs">{p.Reference}</span></p>
              <p className="col-span-2 lg:col-span-1 min-w-0 truncate"><span className="lg:hidden text-slate-500">{i18nT("Recorded by")}{" "}</span>{p.RecordedByName}</p>
              <p className="hidden lg:block text-right font-medium text-white tabular-nums">{formatAmount(p.Amount)}</p>
            </li>)}
        </ul>}
      {total > 0 && <div className="px-4 sm:px-5 py-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
          <span className="text-xs text-slate-500 tabular-nums">{tr("Showing")}{" "}<span className="text-slate-300">{first}–{last}</span>{" "}{tr("of")}{" "}<span className="text-slate-300">{total}</span></span>
          <Pager page={shownPage} pages={data?.pages || 1} onGo={n => update({
        ppage: n === 1 ? '' : n
      })} />
        </div>}
    </section>;
}