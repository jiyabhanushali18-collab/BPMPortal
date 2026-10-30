// src/components/common/FormControls.jsx — Shared form controls: a dropdown that looks the same everywhere,
// a date of birth that reads day / month / year (not the browser's calendar), choice chips and a money box.

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { formatAmount } from '../../utils/applications';
import { fieldCls, errorCls } from '../../utils/formFields';

// A normal <select> with the browser's arrow replaced by ours. It takes every prop a <select> takes.
export function SelectBox({ className = '', children, ...props }) {
  const full = /\bw-full\b/.test(className);
  return (
    <span className={`relative ${full ? 'block w-full' : 'inline-block'}`}>
      <select {...props} className={`${className} appearance-none pr-9 cursor-pointer truncate`}>
        {children}
      </select>
      <ChevronDown
        className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400"
        aria-hidden="true"
      />
    </span>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n) => String(n).padStart(2, '0');

// Split "YYYY-MM-DD" (or a half-filled one like "2009--15") into its three parts
const splitDate = (value) => {
  const [y = '', m = '', d = ''] = String(value || '').slice(0, 10).split('-');
  return { y, m, d };
};

// Day, month and year as three plain boxes. `value` and `onChange` use "YYYY-MM-DD"; while only some boxes are
// filled in, the value is still half-written (for example "2009--15") so the page can ask for the rest.
export function DateInput({ id, value, onChange, error, describedBy, compact = false }) {
  const [parts, setParts] = useState(() => splitDate(value));

  const update = (next) => {
    setParts(next);
    const { y, m, d } = next;
    onChange(y || m || d ? `${y}-${m}-${d}` : '');
  };

  const invalid = Boolean(error);
  const cls = `${fieldCls}${invalid ? errorCls : ''}`;

  return (
    <div role="group" aria-label="Date" className="grid grid-cols-[6rem_minmax(0,1fr)_5.5rem] gap-2">
      <SelectBox id={id} aria-label="Day" aria-invalid={invalid} aria-describedby={describedBy} value={parts.d ? String(+parts.d) : ''} onChange={(e) => update({ ...parts, d: e.target.value ? pad(e.target.value) : '' })} className={cls}>
        <option value="">Day</option>
        {Array.from({ length: 31 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
      </SelectBox>
      <SelectBox aria-label="Month" aria-invalid={invalid} value={parts.m ? String(+parts.m) : ''} onChange={(e) => update({ ...parts, m: e.target.value ? pad(e.target.value) : '' })} className={cls}>
        <option value="">Month</option>
        {MONTHS.map((name, i) => <option key={name} value={i + 1}>{compact ? name.slice(0, 3) : name}</option>)}
      </SelectBox>
      <input
        aria-label="Year"
        aria-invalid={invalid}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="Year"
        maxLength={4}
        value={parts.y}
        onChange={(e) => update({ ...parts, y: e.target.value.replace(/\D/g, '').slice(0, 4) })}
        className={`${cls} tabular-nums`}
      />
    </div>
  );
}

// Blood group as two quick choices: the type (A, B, AB, O) and then + or −. "Not known" is the starting point and
// is never replaced by a guess. While only the type is chosen the value is just that type (for example "A"),
// so the page can ask for the sign.
export function BloodGroupPicker({ value, onChange, labelledBy, error }) {
  const match = /^(AB|A|B|O)([+-])?$/.exec(value || '');
  const type = match ? match[1] : '';
  const sign = match ? match[2] || '' : '';

  const segment = (selected) =>
    `flex items-center justify-center rounded-md text-sm cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400 ${
      selected ? 'bg-brand-600 text-on-brand font-medium shadow-card' : 'text-slate-300 hover:text-white hover:bg-slate-800'
    }`;
  const box = `grid h-11 p-1 rounded-lg bg-slate-950 border ${error ? 'border-danger-500' : 'border-slate-800'}`;

  return (
    <div role="group" aria-labelledby={labelledBy} className="flex flex-col sm:flex-row sm:items-center gap-3">
      <div className={`${box} grid-cols-4 sm:w-60`}>
        {['A', 'B', 'AB', 'O'].map((t) => (
          <label key={t} className={segment(type === t)}>
            <input type="radio" name="bloodType" value={t} checked={type === t} onChange={() => onChange(`${t}${sign}`)} className="sr-only" />
            {t}
          </label>
        ))}
      </div>
      <div className={`${box} grid-cols-2 sm:w-36`}>
        {[['+', 'Positive'], ['-', 'Negative']].map(([s, word]) => (
          <label key={s} className={segment(sign === s)}>
            <input type="radio" name="bloodSign" value={s} checked={sign === s} onChange={() => onChange(`${type}${s}`)} className="sr-only" />
            <span aria-hidden="true">{s === '+' ? '+' : '−'}</span>
            <span className="sr-only">{word}</span>
          </label>
        ))}
      </div>
      <button
        type="button"
        onClick={() => onChange('')}
        aria-pressed={!value}
        className={`h-11 px-3 rounded-lg border text-sm cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 ${
          !value ? 'border-brand-500 bg-brand-950/60 text-white font-medium' : 'border-slate-700 text-slate-300 hover:border-slate-600 hover:text-white'
        }`}
      >
        Not known
      </button>
    </div>
  );
}

// A Yes / No answer as two buttons. The answer is always a real choice (false means No).
export function YesNo({ name, value, onChange, labelledBy }) {
  return (
    <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-2 h-11 p-1 rounded-lg bg-slate-950 border border-slate-800 sm:w-48">
      {[['Yes', true], ['No', false]].map(([label, answer]) => (
        <label
          key={label}
          className={`flex items-center justify-center rounded-md text-sm cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400 ${
            value === answer ? 'bg-slate-900 text-white font-medium shadow-card' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <input type="radio" name={name} checked={value === answer} onChange={() => onChange(answer)} className="sr-only" />
          {label}
        </label>
      ))}
    </div>
  );
}

// An amount in rupees: digits only, with the Indian format shown underneath (₹5,40,000)
export function MoneyInput({ id, value, onChange, error, placeholder = '0' }) {
  return (
    <div>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">₹</span>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          aria-invalid={Boolean(error)}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 9))}
          className={`${fieldCls} pl-7 tabular-nums${error ? errorCls : ''}`}
        />
      </div>
      {value !== '' && Number(value) > 0 && <p className="mt-1 text-xs text-slate-400 tabular-nums">{formatAmount(value)}</p>}
    </div>
  );
}
