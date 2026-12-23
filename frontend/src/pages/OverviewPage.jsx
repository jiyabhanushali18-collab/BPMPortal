import { i18nT, useTr } from "../i18n";
import { useTranslation } from "react-i18next";
// src/pages/OverviewPage.jsx — The Overview for the Trustee / Treasurer and the Administrator (spec §14.3), in four views:
// Summary (the community, the money by kind, the budget, applications by status and month by month), every Application
// to look up, each Family's totals, and the Payments made. The view, search, choices and page live in the page address,
// so Back, Refresh and coming back from an application land on the same place. No income or contact details are shown.

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { fetchOverview } from '../services/staffService';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { ApplicationsView } from '../components/overview/ApplicationsView';
import { FILTER_KEYS } from '../utils/overview';
import { FamiliesView } from '../components/overview/FamiliesView';
import { PaymentsView } from '../components/overview/PaymentsView';
import { MoneyMeters, MonthCharts, StatusBars } from '../components/overview/SummaryCharts';
import { formatAmount } from '../utils/applications';
import { ROLE_LABELS } from '../utils/roles';
import { PageHeader } from '../components/layout/PageHeader';
const VIEWS = [{
  id: 'summary',
  label: 'Summary'
}, {
  id: 'applications',
  label: 'Applications'
}, {
  id: 'families',
  label: 'Families'
}, {
  id: 'payments',
  label: 'Payments'
}];
const rupees = n => formatAmount(n) || '₹0';

// One figure: the number, what it counts and a short note. Figures sit side by side in a Stats panel, divided by hairlines.
function Stat({
  value,
  label,
  note
}) {
  const tr = useTr();
  return <div className="bg-slate-900 outline outline-1 outline-slate-800 px-4 py-4 min-w-0">
      <p className="text-[22px] leading-7 font-semibold text-white tabular-nums">{value}</p>
      <p className="mt-1 text-sm text-slate-400">{tr(label)}</p>
      {note && <p className="text-xs text-slate-500">{tr(note)}</p>}
    </div>;
}

// A row of figures in one panel, divided by hairlines rather than boxed one by one (an unfilled row stays plain)
function Stats({
  cols = 'sm:grid-cols-4',
  children,
  className = ''
}) {
  useTranslation();
  return <div className={`grid grid-cols-2 ${cols} gap-px rounded-lg border border-slate-800 bg-slate-900 overflow-hidden ${className}`}>
      {children}
    </div>;
}

// One kind of support's budget for the year: what was set, what is approved but not paid, what is paid, and what is left.
// "Over" is said in words, not only in colour.
function BudgetRow({
  label,
  b
}) {
  const tr = useTr();
  const left = b.remaining;
  return <div>
      <h4 className="text-sm font-medium text-slate-200">{tr(label)}</h4>
      <Stats className="mt-2">
        <Stat value={b.budget === null ? 'Not set' : rupees(b.budget)} label={tr("budget")} />
        <Stat value={rupees(b.committed)} label={tr("approved, not yet paid")} />
        <Stat value={rupees(b.paid)} label={tr("paid")} />
        {left === null ? <Stat value="—" label={tr("left")} note="set a budget on the Admin page" /> : left < 0 ? <Stat value={formatAmount(-left)} label={tr("over the budget")} note="approved or paid above it" /> : <Stat value={rupees(left)} label={tr("left")} />}
      </Stats>
    </div>;
}
const STATUS_ORDER = ['Submitted', 'In Review', 'Returned for corrections', 'Approved', 'Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Loan Sanctioned', 'Paid', 'Rejected', 'Withdrawn'];
function Summary({
  data,
  onSeeList
}) {
  const tr = useTr();
  // From the first month with anything in it, so a new portal does not show a column of empty months
  const all = data.months || [];
  const start = all.findIndex(m => m.sent > 0 || m.paid > 0);
  const months = start === -1 ? [] : all.slice(start);
  const anyMonth = months.length > 0;
  return <>
      <section className="rounded-xl glass-panel p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white">{tr("Community")}</h3>
        <p className="mt-1 text-sm text-slate-400 max-w-2xl">{tr("Counted only from families the Mandal has accepted. This is")}{" "}<strong className="text-slate-200">{tr("at least")}</strong>{" "}{tr("this many people, not the whole village: families who have not registered yet are not in it.")}{" "}</p>
        <Stats className="mt-4">
          <Stat value={data.households.accepted} label={data.households.accepted === 1 ? tr("verified family") : tr("verified families")} />
          <Stat value={data.people.confirmed} label={tr("people in them")} note="at least" />
          <Stat value={data.people.adults} label={data.people.adults === 1 ? tr("adult") : tr("adults")} note="18 and over" />
          <Stat value={data.people.children} label={data.people.children === 1 ? tr("child") : tr("children")} note="under 18" />
          <Stat value={data.people.students} label={data.people.students === 1 ? tr("student") : tr("students")} />
          <Stat value={data.households.waiting} label={tr("waiting to be verified")} note={`${data.people.waiting} ${data.people.waiting === 1 ? 'person' : 'people'}`} />
          <Stat value={data.households.notAccepted} label={tr("not accepted yet")} />
          <Stat value={data.households.notSent} label={tr("started, not sent")} />
        </Stats>
      </section>

      {data.kinds && <section className="rounded-xl glass-panel p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">{tr("Money")}</h3>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">{tr("Every application so far. \"Asked for\" is a scholarship's costs still to cover, or the amount a loan asks to borrow.")}{" "}</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <MoneyMeters label={tr("Scholarships")} k={data.kinds.scholarship} />
            <MoneyMeters label={tr("Loans")} k={data.kinds.loan} />
          </div>
        </section>}

      {data.budget && <section className="rounded-xl glass-panel p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">{tr("Budget for")}{" "}{data.budget.year}</h3>
          <p className="mt-1 text-sm text-slate-400 max-w-2xl">{tr("Applications count in the academic year they were sent in. An Administrator sets the amounts on the Admin page.")}{" "}</p>
          <div className="mt-4 flex flex-col gap-5">
            <BudgetRow label={tr("Scholarships")} b={data.budget.scholarship} />
            <BudgetRow label={tr("Loans")} b={data.budget.loan} />
          </div>
        </section>}

      <section className="rounded-xl glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-base font-semibold text-white">{tr("Applications")}{" "}<span className="ml-1 text-sm font-normal text-slate-500 tabular-nums">{data.applications.total}</span></h3>
          {data.applications.total > 0 && <button type="button" onClick={onSeeList} className="text-sm text-brand-300 hover:text-brand-200 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{tr("See every application")}{" "}</button>}
        </div>
        {data.applications.overdue > 0 && <p className="mt-1 text-sm font-medium text-danger-300">
            {data.applications.overdue} {data.applications.overdue === 1 ? tr("is") : tr("are")}{" "}{tr("overdue: waiting longer than the Mandal allows at their stage.")}{" "}</p>}
        {data.applications.total === 0 ? <p className="mt-2 text-sm text-slate-400">{tr("No applications yet.")}</p> : <div className="mt-4 max-w-3xl">
            <StatusBars byStatus={data.applications.byStatus} order={STATUS_ORDER} />
          </div>}
      </section>

      {anyMonth && <section className="rounded-xl glass-panel p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">{tr("Month by month")}</h3>
          <p className="mt-1 text-sm text-slate-400">{tr("Up to the last 12 months: applications sent, and money paid out in each month. Point at a month to see its number.")}</p>
          <MonthCharts months={months} />
        </section>}
    </>;
}
export function OverviewPage() {
  const tr = useTr();
  const {
    user
  } = useAuth();
  const [params, setParams] = useSearchParams();
  const view = VIEWS.some(v => v.id === params.get('view')) ? params.get('view') : 'summary';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    let ignore = false;
    fetchOverview().then(overview => {
      if (!ignore) setData(overview);
    }).catch(err => {
      if (!ignore) setError(err.message || 'We could not load the overview.');
    });
    return () => {
      ignore = true;
    };
  }, []);

  // Change some of what the address holds; an empty value is taken out
  const update = useCallback((changes, {
    replace = false
  } = {}) => {
    setParams(prev => {
      const next = new URLSearchParams(prev);
      Object.entries(changes).forEach(([k, v]) => v ? next.set(k, String(v)) : next.delete(k));
      if (next.get('view') === 'summary') next.delete('view');
      return next;
    }, {
      replace
    });
  }, [setParams]);

  // A family's applications, in the Applications list
  const openFamily = f => update({
    view: 'applications',
    ...Object.fromEntries(FILTER_KEYS.map(k => [k, ''])),
    q: f.FamilyRef || f.FamilyID,
    page: ''
  });
  return <div className="w-full animate-fade-in">
      <PageHeader context={tr(ROLE_LABELS[user?.Role] || "")} title={tr("Overview")} description={tr("Totals for the community, the applications and the money, and every application to look up.")} />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-4 pb-8 flex flex-col gap-6">
        <div role="tablist" aria-label={tr("Overview")} className="flex gap-1 border-b border-slate-800 overflow-x-auto overflow-y-hidden">
          {VIEWS.map(v => {
          const selected = v.id === view;
          const count = v.id === 'applications' ? data?.applications?.total : null;
          return <button key={v.id} type="button" role="tab" aria-selected={selected} onClick={() => update({
            view: v.id
          })} className={`-mb-px shrink-0 px-2.5 sm:px-4 h-10 border-b-2 text-sm whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 rounded-t ${selected ? 'border-brand-400 text-white font-medium' : 'border-transparent text-slate-400 hover:text-slate-200'}`}>
                {i18nT(v.label)}{count != null && <span className="ml-1 tabular-nums text-slate-500">{count}</span>}
              </button>;
        })}
        </div>

        {view === 'summary' && <>
            {error && <Alert type="error">{tr(error)}</Alert>}
            {!data && !error && <div className="py-16 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
            {data && <Summary data={data} onSeeList={() => update({
          view: 'applications'
        })} />}
          </>}
        {view === 'applications' && <ApplicationsView params={params} update={update} />}
        {view === 'families' && <FamiliesView params={params} update={update} onOpenFamily={openFamily} />}
        {view === 'payments' && <PaymentsView params={params} update={update} />}
      </div>
    </div>;
}