import { i18nT, useTr } from "../../i18n";
// src/components/overview/PaymentsView.jsx — Every payment made, newest first, 10 a page, on the Overview (spec §14.3)

import { useEffect, useState } from 'react';
import { Wallet } from 'lucide-react';
import { fetchPaymentsPage } from '../../services/staffService';
import { Spinner } from '../common/Spinner';
import { Alert } from '../common/Alert';
import { Pager } from '../../pages/ActivityLogPage';
import { formatAmount, formatDate } from '../../utils/applications';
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
      {rows.length > 0 && <ul className={`divide-y divide-slate-800 transition-opacity duration-150 ${loading ? 'opacity-60' : ''}`}>
          {rows.map(p => <li key={p.PaymentID} className="px-4 sm:px-5 py-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
              <span className="font-medium text-white tabular-nums">{formatAmount(p.Amount)}</span>
              {(p.ApplicantName || p.AppUID) && <span className="text-slate-300">
                  {p.ApplicantName}{p.ApplicantName && p.AppUID && ' · '}{p.AppUID && <span className="font-mono text-xs text-slate-500">{p.AppUID}</span>}
                </span>}
              <span className="basis-full text-xs text-slate-500">
                {formatDate(p.PaidOn)} · {p.Method}{" "}{i18nT("· paid to")}{" "}{p.PaidTo}{" "}{i18nT("· reference")}{" "}{p.Reference}{" "}{i18nT("· recorded by")}{" "}{p.RecordedByName}
              </span>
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