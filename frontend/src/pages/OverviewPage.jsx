import { i18nT, useTr } from "../i18n";
// src/pages/OverviewPage.jsx — The Overview for the Trustee / Treasurer and the Administrator (spec §14.3), in four views:
// Summary (the community, the money by kind, the budget, applications by status and month by month), every Application
// to look up, each Family's totals, and the Payments made. The view, search, choices and page live in the page address,
// so Back, Refresh and coming back from an application land on the same place. No income or contact details are shown.

import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchOverview } from '../services/staffService';
import { Button } from '../components/common/Button';
import { Stat } from '../components/common/Stat';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { ApplicationsView } from '../components/overview/ApplicationsView';
import { FILTER_KEYS } from '../utils/overview';
import { FamiliesView } from '../components/overview/FamiliesView';
import { PaymentsView } from '../components/overview/PaymentsView';
import { MoneyMeters, MonthCharts, StatusBars } from '../components/overview/SummaryCharts';
import { formatAmount } from '../utils/applications';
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

// One kind of support's budget for the year: what was set, what is approved but not paid, what is paid, and what is left.
// "Over" is said in words, not only in colour.
function BudgetRow({
  label,
  b
}) {
  const tr = useTr();
  const left = b.remaining;
  const row = (name, value, strong = false) => <div className="py-2 flex items-baseline justify-between gap-4 text-sm">
      <dt className="text-slate-400">{tr(name)}</dt>
      <dd className={`tabular-nums text-right ${strong ? 'font-medium text-white' : 'text-slate-200'}`}>{value}</dd>
    </div>;
  return <div className="min-w-0">
      <h4 className="text-sm font-medium text-white">{tr(label)}</h4>
      <dl className="mt-1 divide-y divide-slate-800">
        {row("Budget", b.budget === null ? tr("Not set") : rupees(b.budget))}
        {row("Approved, not yet paid", rupees(b.committed))}
        {row("Paid", rupees(b.paid))}
        {left === null ? row("Left", "—") : left < 0 ? row("Over the budget", formatAmount(-left), true) : row("Left", rupees(left), true)}
      </dl>
    </div>;
}
const STATUS_ORDER = ['Submitted', 'In Review', 'Returned for corrections', 'Approved', 'Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Loan Sanctioned', 'Paid', 'Rejected', 'Withdrawn'];
// One count of the community: the number over what it counts
function Count({
  value,
  label,
  note
}) {
  const tr = useTr();
  return <div className="min-w-0 flex flex-col-reverse justify-end border-l border-slate-800 pl-4">
      <dt className="text-[13px] leading-5 text-slate-400">{tr(label)}{note && <span className="block text-slate-500">{tr(note)}</span>}</dt>
      <dd className="font-display text-xl text-white tabular-nums">{value}</dd>
    </div>;
}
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
  const k = data.kinds;
  const both = field => (k?.scholarship?.[field] || 0) + (k?.loan?.[field] || 0);
  const card = 'rounded-xl glass-panel p-5 min-w-0';
  const about = 'mt-0.5 text-[13px] leading-5 text-slate-500 max-w-2xl';
  const h = data.households;
  return <>
      {/* The money at a glance, for every application so far: what is still owed is the one highlighted figure */}
      {k && <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <Stat ink className="col-span-2 sm:col-span-1" label="Still to pay" value={rupees(both('stillToPay'))} note="Approved, and not paid out yet" />
          <Stat className="col-span-2 sm:col-span-1" label="Paid" value={rupees(both('paid'))} note="Scholarships and loans together" />
          <Stat label="Approved" value={rupees(both('approved'))} note={tr("of {{amount}} asked for", { amount: rupees(both('requested')) })} />
          <Stat label="Applications" value={data.applications.total} note={data.applications.overdue > 0 ? data.applications.overdue === 1 ? "1 is overdue" : tr("{{n}} are overdue", { n: data.applications.overdue }) : "None are overdue"} />
        </div>}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-stretch">
        {anyMonth && <section className={card}>
            <h3 className="card-title">{tr("Month by month")}</h3>
            <p className={about}>{tr("Up to the last 12 months: applications sent, and money paid out in each month. Point at a month to see its number.")}</p>
            <MonthCharts months={months} />
          </section>}
        <section className={`${card} ${anyMonth ? '' : 'lg:col-span-2'}`}>
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h3 className="card-title">{tr("Where applications stand")}</h3>
              {data.applications.overdue > 0 && <p className="mt-0.5 text-[13px] leading-5 text-danger-300">
                {data.applications.overdue} {data.applications.overdue === 1 ? tr("is") : tr("are")}{" "}{tr("overdue: waiting longer than the Mandal allows at their stage.")}{" "}</p>}
            </div>
            {data.applications.total > 0 && <Button size="sm" variant="secondary" onClick={onSeeList} aria-label={tr("See every application")} className="shrink-0">{tr("See all")}</Button>}
          </div>
          {data.applications.total === 0 ? <p className="mt-2 text-sm text-slate-400">{tr("No applications yet.")}</p> : <div className="mt-4">
              <StatusBars byStatus={data.applications.byStatus} order={STATUS_ORDER} />
            </div>}
        </section>
      </div>

      <div className={`grid gap-4 ${k && data.budget ? 'lg:grid-cols-2' : ''} items-stretch`}>
        {k && <section className={card}>
            <h3 className="card-title">{tr("Money")}</h3>
            <p className={about}>{tr("Every application so far. \"Asked for\" is a scholarship's costs still to cover, or the amount a loan asks to borrow.")}{" "}</p>
            <div className="mt-4 grid gap-6 sm:grid-cols-2">
              <MoneyMeters label={tr("Scholarships")} k={k.scholarship} />
              <MoneyMeters label={tr("Loans")} k={k.loan} />
            </div>
          </section>}

        {data.budget && <section className={card}>
            <h3 className="card-title">{tr("Budget for")}{" "}{data.budget.year}</h3>
            <p className={about}>{tr("Applications count in the academic year they were sent in. An Administrator sets the amounts on the Admin page.")}{" "}</p>
            <div className="mt-4 grid gap-6 sm:grid-cols-2">
              <BudgetRow label={tr("Scholarships")} b={data.budget.scholarship} />
              <BudgetRow label={tr("Loans")} b={data.budget.loan} />
            </div>
          </section>}
      </div>

      <section className={card}>
        <h3 className="card-title">{tr("Community")}</h3>
        <p className={about}>{tr("Counted only from families the Mandal has accepted. This is")}{" "}<strong className="font-medium text-slate-200">{tr("at least")}</strong>{" "}{tr("this many people, not the whole village: families who have not registered yet are not in it.")}{" "}</p>
        <dl className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5">
          <Count value={h.accepted} label={h.accepted === 1 ? tr("verified family") : tr("verified families")} />
          <Count value={data.people.confirmed} label={tr("people in them")} />
          <Count value={data.people.adults} label={data.people.adults === 1 ? tr("adult") : tr("adults")} note="18 and over" />
          <Count value={data.people.children} label={data.people.children === 1 ? tr("child") : tr("children")} note="under 18" />
          <Count value={data.people.students} label={data.people.students === 1 ? tr("student") : tr("students")} />
          <Count value={h.waiting} label={tr("waiting to be verified")} note={`${data.people.waiting} ${data.people.waiting === 1 ? 'person' : 'people'}`} />
          <Count value={h.notAccepted} label={tr("not accepted yet")} />
          <Count value={h.notSent} label={tr("started, not sent")} />
        </dl>
      </section>
    </>;
}
export function OverviewPage() {
  const tr = useTr();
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
      <PageHeader title={tr("Overview")} description={tr("Totals for the community, the applications and the money, and every application to look up.")} />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10 flex flex-col gap-4">
        <div role="tablist" aria-label={tr("Overview")} className="tabs">
          {VIEWS.map(v => {
          const selected = v.id === view;
          const count = v.id === 'applications' ? data?.applications?.total : null;
          return <button key={v.id} type="button" role="tab" ref={selected ? el => el?.scrollIntoView({
            block: 'nearest',
            inline: 'nearest'
          }) : undefined} aria-selected={selected} onClick={() => update({
            view: v.id
          })} className="tab">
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