// src/components/overview/SummaryCharts.jsx — The pictures on the Overview's Summary (spec §14.3): applications by status,
// how much of the money is approved and paid, and month by month. One colour, the chart teal (index.css), so colour never
// carries meaning on its own: every bar has its name and number in words, and the months have a table view.

import { useState } from 'react';
import { formatAmount, statusLabel } from '../../utils/applications';

const rupees = (n) => formatAmount(n) || '₹0';
const share = (part, whole) => (whole > 0 ? Math.min(100, Math.max(0, (part / whole) * 100)) : 0);
const percent = (part, whole) => (whole > 0 ? `${Math.round((part / whole) * 100)}%` : '0%');

// ── Applications by status: one bar per status, longest first, the number at its tip ──
export function StatusBars({ byStatus, order }) {
  const rows = order.filter((s) => byStatus[s]).map((s) => ({ status: s, n: byStatus[s] }));
  const total = rows.reduce((t, r) => t + r.n, 0);
  const most = Math.max(1, ...rows.map((r) => r.n));
  return (
    <ul className="flex flex-col gap-2.5" aria-label="Applications by status">
      {rows.map((r) => (
        // On a phone the name sits above its bar, so a long name never squeezes the bar
        <li key={r.status} className="grid grid-cols-1 sm:grid-cols-[11rem_minmax(0,1fr)] sm:items-center gap-x-3 gap-y-1 text-sm">
          <span className="text-slate-300">{statusLabel(r.status)}</span>
          {/* The room on the right keeps the number beside the longest bar */}
          <span className="block pr-12 min-w-0" title={`${r.n} of ${total} (${percent(r.n, total)})`}>
            <span className="flex items-center gap-2">
              {/* Grows from the left edge: square there, rounded at the end */}
              <span className="chart-mark h-3 rounded-r shrink-0" style={{ width: `${share(r.n, most)}%`, minWidth: '2px' }} aria-hidden="true" />
              <span className="text-slate-200 tabular-nums">{r.n}</span>
              <span className="sr-only">applications, {percent(r.n, total)} of all</span>
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

// ── A meter: how much of a whole is done. The track is a light step of the same teal, so the bar reads as one ──
function Meter({ label, part, whole, partWords, wholeWords }) {
  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
        <span className="text-slate-300">{label}</span>
        <span className="text-slate-200 tabular-nums">{percent(part, whole)}</span>
      </div>
      <div
        className="mt-1.5 h-2 rounded-full chart-track overflow-hidden"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share(part, whole))}
        aria-valuetext={`${rupees(part)} ${partWords} of ${rupees(whole)} ${wholeWords}`}
      >
        <div className="h-full rounded-full chart-mark" style={{ width: `${share(part, whole)}%` }} />
      </div>
      <p className="mt-1 text-xs text-slate-500 tabular-nums">
        <span className="text-slate-300">{rupees(part)}</span> {partWords} of {rupees(whole)} {wholeWords}
      </p>
    </div>
  );
}

// One kind of support: what was approved of what families asked for, and what was paid of what was approved
export function MoneyMeters({ label, k }) {
  return (
    <div className="rounded-lg border border-slate-800 p-4">
      <h4 className="text-sm font-medium text-slate-200">
        {label} <span className="ml-1 font-normal text-slate-500 tabular-nums">{k.count} {k.count === 1 ? 'application' : 'applications'}</span>
      </h4>
      <div className="mt-3 flex flex-col gap-4">
        <Meter label="Approved, of what was asked for" part={k.approved} whole={k.requested} partWords="approved" wholeWords="asked for" />
        <Meter label="Paid, of what was approved" part={k.paid} whole={k.approved} partWords="paid" wholeWords="approved" />
      </div>
      <p className="mt-3 pt-3 border-t border-slate-800 text-sm text-slate-400">
        Still to pay: <span className="text-slate-100 font-medium tabular-nums">{rupees(k.stillToPay)}</span>
      </p>
    </div>
  );
}

// ── Month by month: one column per month, the tallest labelled, each month's number on hover or focus ──
const monthShort = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short' });
const monthLong = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

function Columns({ title, months, field, show, unit }) {
  const values = months.map((m) => m[field] || 0);
  const most = Math.max(0, ...values);
  const peak = values.indexOf(most);
  return (
    <figure className="min-w-0">
      <figcaption className="text-sm font-medium text-slate-200">{title}</figcaption>
      {most === 0 ? (
        <p className="mt-3 text-sm text-slate-500">Nothing in these months.</p>
      ) : (
        <div className="mt-3">
          <div className="relative h-32 flex items-end gap-px border-b border-slate-700">
            {months.map((m, i) => {
              const v = values[i];
              const edge = i === 0 ? 'left-0' : i === months.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2';
              return (
                <div
                  key={m.month}
                  tabIndex={0}
                  aria-label={`${monthLong(m.month)}: ${show(v)} ${unit}`}
                  className="group relative flex-1 h-full flex flex-col justify-end items-center outline-none rounded-sm focus-visible:ring-2 focus-visible:ring-brand-400 hover:bg-slate-800/40"
                >
                  {i === peak && <span className="mb-1 text-xs text-slate-300 tabular-nums whitespace-nowrap">{show(v)}</span>}
                  {/* At most 24px wide; rounded at the top, square on the baseline */}
                  <span className="chart-mark w-full max-w-[24px] rounded-t" style={{ height: v > 0 ? `max(2px, calc(${share(v, most)}% - ${i === peak ? '1.25rem' : '0px'}))` : 0 }} aria-hidden="true" />
                  <span className={`pointer-events-none absolute bottom-full mb-1 ${edge} z-10 whitespace-nowrap rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 shadow-raised opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity`} aria-hidden="true">
                    {monthLong(m.month)}: <span className="tabular-nums">{show(v)}</span>
                  </span>
                </div>
              );
            })}
          </div>
          <div className="mt-1 flex gap-px" aria-hidden="true">
            {months.map((m, i) => (
              <span key={m.month} className="flex-1 text-center text-[11px] text-slate-500 truncate">
                {months.length > 6 && i % 2 === 1 && i !== months.length - 1 ? '' : monthShort(m.month)}
              </span>
            ))}
          </div>
        </div>
      )}
    </figure>
  );
}

export function MonthCharts({ months }) {
  const [table, setTable] = useState(false);
  return (
    <>
      <div className="mt-4 grid gap-6 md:grid-cols-2">
        <Columns title="Applications sent" months={months} field="sent" show={(v) => String(v)} unit="applications sent" />
        <Columns title="Money paid out" months={months} field="paid" show={(v) => rupees(v)} unit="paid out" />
      </div>
      <button
        type="button"
        aria-expanded={table}
        onClick={() => setTable((t) => !t)}
        className="mt-4 text-sm text-brand-300 hover:text-brand-200 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
      >
        {table ? 'Hide the table' : 'Show as a table'}
      </button>
      {table && (
        <table className="mt-3 w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-slate-800 text-xs text-slate-500">
              <th scope="col" className="py-2 pr-4 text-left font-normal">Month</th>
              <th scope="col" className="py-2 px-4 text-right font-normal">Applications sent</th>
              <th scope="col" className="py-2 pl-4 text-right font-normal">Paid out</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {[...months].reverse().map((m) => (
              <tr key={m.month}>
                <th scope="row" className="py-2 pr-4 text-left font-normal text-slate-300">{monthLong(m.month)}</th>
                <td className={`py-2 px-4 text-right ${m.sent ? 'text-slate-200' : 'text-slate-600'}`}>{m.sent || '—'}</td>
                <td className={`py-2 pl-4 text-right ${m.paid ? 'text-slate-200' : 'text-slate-600'}`}>{m.paid ? rupees(m.paid) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
