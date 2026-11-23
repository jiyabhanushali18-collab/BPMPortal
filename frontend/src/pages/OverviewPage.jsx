// src/pages/OverviewPage.jsx — Totals for the Trustee / Treasurer and the Administrator: households, people, applications and money.
// Totals only. Nothing here shows one family's details.

import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { fetchOverview, fetchPayments } from '../services/staffService';
import { Spinner } from '../components/common/Spinner';
import { Alert } from '../components/common/Alert';
import { formatAmount, formatDate, statusLabel } from '../utils/applications';
import { ROLE_LABELS } from '../utils/roles';
import { PageHeader } from '../components/layout/PageHeader';

// One figure: the number, what it counts and a short note. Figures sit side by side in a Stats panel, divided by hairlines.
function Stat({ value, label, note }) {
  return (
    <div className="bg-slate-900 outline outline-1 outline-slate-800 px-4 py-4 min-w-0">
      <p className="text-[22px] leading-7 font-semibold text-white tabular-nums">{value}</p>
      <p className="mt-1 text-sm text-slate-400">{label}</p>
      {note && <p className="text-xs text-slate-500">{note}</p>}
    </div>
  );
}

// A row of figures in one panel, divided by hairlines rather than boxed one by one (an unfilled row stays plain)
function Stats({ cols = 'sm:grid-cols-4', children, className = '' }) {
  return (
    <div className={`grid grid-cols-2 ${cols} gap-px rounded-lg border border-slate-800 bg-slate-900 overflow-hidden ${className}`}>
      {children}
    </div>
  );
}

// One kind of support's budget for the year: what was set, what is approved but not paid, what is paid, and what is left.
// "Over" is said in words, not only in colour.
function BudgetRow({ label, b }) {
  const left = b.remaining;
  return (
    <div>
      <h4 className="text-sm font-medium text-slate-200">{label}</h4>
      <Stats className="mt-2">
        <Stat value={b.budget === null ? 'Not set' : formatAmount(b.budget) || '₹0'} label="budget" />
        <Stat value={formatAmount(b.committed) || '₹0'} label="approved, not yet paid" />
        <Stat value={formatAmount(b.paid) || '₹0'} label="paid" />
        {left === null
          ? <Stat value="—" label="left" note="set a budget on the Admin page" />
          : left < 0
            ? <Stat value={formatAmount(-left)} label="over the budget" note="approved or paid above it" />
            : <Stat value={formatAmount(left) || '₹0'} label="left" />}
      </Stats>
    </div>
  );
}

const STATUS_ORDER = ['Submitted', 'In Review', 'Returned for corrections', 'Approved', 'Paid', 'Rejected', 'Withdrawn'];

export function OverviewPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [payments, setPayments] = useState([]);
  const [error, setError] = useState(null);

  useEffect(() => {
    let ignore = false;
    Promise.all([fetchOverview(), fetchPayments()])
      .then(([overview, list]) => { if (!ignore) { setData(overview); setPayments(list); } })
      .catch((err) => { if (!ignore) setError(err.message || 'We could not load the overview.'); });
    return () => { ignore = true; };
  }, []);

  return (
    <div className="w-full animate-fade-in">
      <PageHeader
        context={ROLE_LABELS[user?.Role]}
        title="Overview"
        description="Totals for the community, the applications and the money."
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
        {error && <Alert type="error">{error}</Alert>}
        {!data && !error && (
          <div className="py-16 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>
        )}

        {data && (
          <>
            <section className="rounded-xl glass-panel p-5 sm:p-6">
              <h3 className="text-base font-semibold text-white">Community</h3>
              <p className="mt-1 text-sm text-slate-400 max-w-2xl">
                Counted only from families the Mandal has accepted. This is <strong className="text-slate-200">at least</strong> this many
                people, not the whole village: families who have not registered yet are not in it.
              </p>
              <Stats className="mt-4">
                <Stat value={data.households.accepted} label={data.households.accepted === 1 ? 'verified family' : 'verified families'} />
                <Stat value={data.people.confirmed} label="people in them" note="at least" />
                <Stat value={data.people.adults} label={data.people.adults === 1 ? 'adult' : 'adults'} note="18 and over" />
                <Stat value={data.people.children} label={data.people.children === 1 ? 'child' : 'children'} note="under 18" />
                <Stat value={data.people.students} label={data.people.students === 1 ? 'student' : 'students'} />
                <Stat value={data.households.waiting} label="waiting to be verified" note={`${data.people.waiting} ${data.people.waiting === 1 ? 'person' : 'people'}`} />
                <Stat value={data.households.notAccepted} label="not accepted yet" />
                <Stat value={data.households.notSent} label="started, not sent" />
              </Stats>
            </section>

            <section className="rounded-xl glass-panel p-5 sm:p-6">
              <h3 className="text-base font-semibold text-white">Money</h3>
              <Stats cols="sm:grid-cols-2" className="mt-4">
                <Stat value={formatAmount(data.money.committed) || '₹0'} label="approved, not yet paid" />
                <Stat value={formatAmount(data.money.paid) || '₹0'} label="paid" />
              </Stats>
            </section>

            {data.budget && (
              <section className="rounded-xl glass-panel p-5 sm:p-6">
                <h3 className="text-base font-semibold text-white">Budget for {data.budget.year}</h3>
                <p className="mt-1 text-sm text-slate-400 max-w-2xl">
                  Applications count in the academic year they were sent in. An Administrator sets the amounts on the Admin page.
                </p>
                <div className="mt-4 flex flex-col gap-5">
                  <BudgetRow label="Scholarships" b={data.budget.scholarship} />
                  <BudgetRow label="Loans" b={data.budget.loan} />
                </div>
              </section>
            )}

            <section className="rounded-xl glass-panel p-5 sm:p-6">
              <h3 className="text-base font-semibold text-white">Applications <span className="ml-1 text-sm font-normal text-slate-500 tabular-nums">{data.applications.total}</span></h3>
              {data.applications.overdue > 0 && (
                <p className="mt-1 text-sm font-medium text-danger-300">
                  {data.applications.overdue} {data.applications.overdue === 1 ? 'is' : 'are'} overdue: waiting longer than the Mandal allows at their stage.
                </p>
              )}
              {data.applications.total === 0 ? (
                <p className="mt-2 text-sm text-slate-400">No applications yet.</p>
              ) : (
                <Stats className="mt-4">
                  {STATUS_ORDER.filter((s) => data.applications.byStatus[s]).map((s) => (
                    <Stat key={s} value={data.applications.byStatus[s]} label={statusLabel(s)} />
                  ))}
                </Stats>
              )}
            </section>

            <section className="rounded-xl glass-panel p-5 sm:p-6">
              <h3 className="text-base font-semibold text-white">Payments made</h3>
              {payments.length === 0 ? (
                <p className="mt-2 text-sm text-slate-400">No payment has been recorded yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-slate-800">
                  {payments.map((p) => (
                    <li key={p.PaymentID} className="py-3 first:pt-0 last:pb-0 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 text-sm">
                      <span className="font-medium text-white tabular-nums">{formatAmount(p.Amount)}</span>
                      {(p.ApplicantName || p.AppUID) && (
                        <span className="text-slate-300">{p.ApplicantName}{p.ApplicantName && p.AppUID && ' · '}{p.AppUID && <span className="font-mono text-xs text-slate-500">{p.AppUID}</span>}</span>
                      )}
                      <span className="basis-full text-xs text-slate-500">
                        {formatDate(p.PaidOn)} · {p.Method} · paid to {p.PaidTo} · reference {p.Reference} · recorded by {p.RecordedByName}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
