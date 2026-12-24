import { i18nT, useTr } from "../../i18n";
// src/components/overview/SummaryCharts.jsx — The pictures on the Overview's Summary (spec §14.3): applications by status,
// how much of the money is approved and paid, and month by month. One colour, the chart blue (index.css), so colour never
// carries meaning on its own: every bar has its name and number in words, and the months have a table view.

import { useState } from 'react';
import { formatAmount, statusLabel } from '../../utils/applications';
const rupees = n => formatAmount(n) || '₹0';
const share = (part, whole) => whole > 0 ? Math.min(100, Math.max(0, part / whole * 100)) : 0;
const percent = (part, whole) => whole > 0 ? `${Math.round(part / whole * 100)}%` : '0%';

// ── Applications by status: one bar per status, longest first, the number at its tip ──
export function StatusBars({
  byStatus,
  order
}) {
  const tr = useTr();
  const rows = order.filter(s => byStatus[s]).map(s => ({
    status: s,
    n: byStatus[s]
  }));
  const total = rows.reduce((t, r) => t + r.n, 0);
  const most = Math.max(1, ...rows.map(r => r.n));
  return <ul className="flex flex-col gap-3" aria-label={tr("Applications by status")}>
      {rows.map(r =>
    // The name, then its bar on a light track, then the number: read across like a table
    <li key={r.status} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_2.25rem] items-center gap-x-3 text-[13px] leading-5" title={`${r.n} of ${total} (${percent(r.n, total)})`}>
          <span className="text-slate-300">{statusLabel(r.status)}</span>
          <span className="h-2 rounded-full chart-track overflow-hidden" aria-hidden="true">
            <span className="block h-full rounded-full chart-mark" style={{
          width: `${share(r.n, most)}%`,
          minWidth: '4px'
        }} />
          </span>
          <span className="text-right font-medium text-white tabular-nums">{r.n}<span className="sr-only">{" "}{i18nT("applications,")}{" "}{percent(r.n, total)}{" "}{i18nT("of all")}</span></span>
        </li>)}
    </ul>;
}

// ── A meter: how much of a whole is done. The track is a light step of the same blue, so the bar reads as one ──
function Meter({
  label,
  part,
  whole,
  partWords,
  wholeWords
}) {
  const tr = useTr();
  return <div>
      <div className="flex items-end justify-between gap-x-3 text-[13px] leading-5">
        <span className="text-slate-300">{tr(label)}</span>
        <span className="font-medium text-white tabular-nums">{percent(part, whole)}</span>
      </div>
      <div className="mt-1.5 h-2 rounded-full chart-track overflow-hidden" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share(part, whole))} aria-valuetext={`${rupees(part)} ${partWords} of ${rupees(whole)} ${wholeWords}`}>
        <div className="h-full rounded-full chart-mark" style={{
        width: `${share(part, whole)}%`
      }} />
      </div>
      <p className="mt-1 text-xs text-slate-500 tabular-nums">
        <span className="text-slate-300">{rupees(part)}</span> {partWords}{" "}{tr("of")}{" "}{rupees(whole)} {wholeWords}
      </p>
    </div>;
}

// One kind of support: what was approved of what families asked for, and what was paid of what was approved
export function MoneyMeters({
  label,
  k
}) {
  const tr = useTr();
  return <div className="min-w-0">
      <h4 className="text-sm font-medium text-white">
        {tr(label)} <span className="ml-1 font-normal text-slate-500 tabular-nums">{k.count} {k.count === 1 ? tr("application") : tr("applications")}</span>
      </h4>
      <div className="mt-3 flex flex-col gap-4">
        <Meter label={tr("Approved, of what was asked for")} part={k.approved} whole={k.requested} partWords="approved" wholeWords="asked for" />
        <Meter label={tr("Paid, of what was approved")} part={k.paid} whole={k.approved} partWords="paid" wholeWords="approved" />
      </div>
      <p className="mt-3 pt-3 border-t border-slate-800 text-sm text-slate-400">{tr("Still to pay:")}{" "}<span className="text-slate-100 font-medium tabular-nums">{rupees(k.stillToPay)}</span>
      </p>
    </div>;
}

// ── Month by month: one column per month, the tallest labelled, each month's number on hover or focus ──
const monthShort = m => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', {
  month: 'short'
});
const monthLong = m => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', {
  month: 'long',
  year: 'numeric'
});
// Round numbers for the scale at the side: 0, half and the top, a little above the tallest month
function scaleTop(most) {
  const step = 10 ** Math.floor(Math.log10(Math.max(1, most)));
  return [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].map(n => Math.round(n * step)).find(n => n >= most && n % 2 === 0) || 10 * step;
}
// ₹2,50,000 is "₹2.5L" at the side of a chart, where there is no room for the whole number
const shortRupees = n => n >= 1e7 ? `₹${+(n / 1e7).toFixed(2)}Cr` : n >= 1e5 ? `₹${+(n / 1e5).toFixed(2)}L` : n >= 1e3 ? `₹${+(n / 1e3).toFixed(1)}k` : `₹${n}`;
function Columns({
  title,
  months,
  field,
  show,
  tick,
  unit
}) {
  const tr = useTr();
  const values = months.map(m => m[field] || 0);
  const most = Math.max(0, ...values);
  const top = scaleTop(most);
  return <figure className="min-w-0">
      <figcaption className="text-[13px] font-medium text-slate-300">{tr(title)}</figcaption>
      {most === 0 ? <p className="mt-3 text-sm text-slate-500">{tr("Nothing in these months.")}</p> : <div className="mt-4 grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          {/* The scale, level with its lines */}
          <div className="relative h-40 w-10 text-right text-[11px] leading-none text-slate-500 tabular-nums" aria-hidden="true">
            {[top, top / 2, 0].map(n => <span key={n} className="absolute right-0 translate-y-1/2" style={{
          bottom: `${n / top * 100}%`
        }}>{tick(n)}</span>)}
          </div>
          <div className="relative h-40">
            {[100, 50, 0].map(at => <span key={at} className={`absolute inset-x-0 border-t ${at === 0 ? 'border-slate-700' : 'border-slate-800'}`} style={{
          bottom: `${at}%`
        }} aria-hidden="true" />)}
            <div className="relative h-full flex items-end">
              {months.map((m, i) => {
            const v = values[i];
            const edge = months.length > 1 && i === 0 ? 'left-0' : months.length > 1 && i === months.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2';
            return <div key={m.month} tabIndex={0} aria-label={`${monthLong(m.month)}: ${show(v)} ${unit}`} className="group relative flex-1 h-full flex flex-col justify-end items-center outline-none rounded-sm focus-visible:ring-2 focus-visible:ring-brand-400 hover:bg-slate-800/40">
                    {/* At most 28px wide; rounded at the top, square on the baseline */}
                    <span className="chart-mark w-3/5 max-w-[28px] rounded-t-[3px]" style={{
                height: v > 0 ? `max(2px, ${share(v, top)}%)` : 0
              }} aria-hidden="true" />
                    <span className={`pointer-events-none absolute bottom-full mb-1 ${edge} z-10 whitespace-nowrap rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200 shadow-raised opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity`} aria-hidden="true">
                      {monthLong(m.month)}: <span className="tabular-nums">{show(v)}</span>
                    </span>
                  </div>;
          })}
            </div>
          </div>
          <span aria-hidden="true" />
          <div className="mt-2 flex" aria-hidden="true">
            {months.map((m, i) => <span key={m.month} className="flex-1 text-center text-[11px] text-slate-500 truncate">
                {months.length > 6 && i % 2 === 1 && i !== months.length - 1 ? '' : monthShort(m.month)}
              </span>)}
          </div>
        </div>}
    </figure>;
}
export function MonthCharts({
  months
}) {
  const tr = useTr();
  const [table, setTable] = useState(false);
  return <>
      <div className="mt-4 grid gap-x-8 gap-y-6 md:grid-cols-2">
        <Columns title={tr("Applications sent")} months={months} field="sent" show={v => String(v)} tick={v => String(v)} unit="applications sent" />
        <Columns title={tr("Money paid out")} months={months} field="paid" show={v => rupees(v)} tick={shortRupees} unit="paid out" />
      </div>
      <button type="button" aria-expanded={table} onClick={() => setTable(t => !t)} className="mt-4 text-sm text-brand-300 hover:text-brand-200 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
        {table ? tr("Hide the table") : tr("Show as a table")}
      </button>
      {table && <table className="mt-3 w-full text-sm tabular-nums">
          <thead>
            <tr className="border-b border-slate-800">
              <th scope="col" className="py-2 pr-4 text-left">{tr("Month")}</th>
              <th scope="col" className="py-2 px-4 text-right">{tr("Applications sent")}</th>
              <th scope="col" className="py-2 pl-4 text-right">{tr("Paid out")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {[...months].reverse().map(m => <tr key={m.month}>
                <th scope="row" className="py-2 pr-4 text-left font-normal text-slate-300">{monthLong(m.month)}</th>
                <td className={`py-2 px-4 text-right ${m.sent ? 'text-slate-200' : 'text-slate-600'}`}>{m.sent || '—'}</td>
                <td className={`py-2 pl-4 text-right ${m.paid ? 'text-slate-200' : 'text-slate-600'}`}>{m.paid ? rupees(m.paid) : '—'}</td>
              </tr>)}
          </tbody>
        </table>}
    </>;
}