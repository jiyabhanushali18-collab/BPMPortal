import { i18nT, useTr } from "../../i18n";
import { useTranslation } from "react-i18next";
// src/components/common/FormControls.jsx — Shared form controls: a dropdown that looks the same everywhere,
// a date of birth that reads day / month / year (not the browser's calendar), a Yes / No choice and a money box.

import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { formatAmount } from '../../utils/applications';
import { fieldCls, errorCls } from '../../utils/formFields';

// A normal <select> with the browser's arrow replaced by ours. It takes every prop a <select> takes.
// wrapperClassName places the box itself, for example across two columns of a grid.
export function SelectBox({
  className = '',
  wrapperClassName = '',
  children,
  ...props
}) {
  useTranslation();
  const full = /\bw-full\b/.test(className);
  return <span className={`relative ${full ? 'block w-full' : 'inline-block'} ${wrapperClassName}`}>
      <select {...props} className={`${className} appearance-none pr-9 cursor-pointer truncate`}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" aria-hidden="true" />
    </span>;
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = n => String(n).padStart(2, '0');

// Split "YYYY-MM-DD" (or a half-filled one like "2009--15") into its three parts
const splitDate = value => {
  const [y = '', m = '', d = ''] = String(value || '').slice(0, 10).split('-');
  return {
    y,
    m,
    d
  };
};

// Day, month and year as three plain boxes. `value` and `onChange` use "YYYY-MM-DD"; while only some boxes are
// filled in, the value is still half-written (for example "2009--15") so the page can ask for the rest.
export function DateInput({
  id,
  value,
  onChange,
  error,
  describedBy,
  compact = false
}) {
  const tr = useTr();
  const [parts, setParts] = useState(() => splitDate(value));
  const update = next => {
    setParts(next);
    const {
      y,
      m,
      d
    } = next;
    onChange(y || m || d ? `${y}-${m}-${d}` : '');
  };
  const invalid = Boolean(error);
  const cls = `${fieldCls}${invalid ? errorCls : ''}`;
  return <div role="group" aria-label={tr("Date")} className="grid grid-cols-[4.75rem_minmax(0,1fr)_4.75rem] sm:grid-cols-[6rem_minmax(0,1fr)_5.5rem] gap-2">
      <SelectBox id={id} aria-label={tr("Day")} aria-invalid={invalid} aria-describedby={describedBy} value={parts.d ? String(+parts.d) : ''} onChange={e => update({
      ...parts,
      d: e.target.value ? pad(e.target.value) : ''
    })} className={cls}>
        <option value="">{tr("Day")}</option>
        {Array.from({
        length: 31
      }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
      </SelectBox>
      <SelectBox aria-label={tr("Month")} aria-invalid={invalid} value={parts.m ? String(+parts.m) : ''} onChange={e => update({
      ...parts,
      m: e.target.value ? pad(e.target.value) : ''
    })} className={cls}>
        <option value="">{tr("Month")}</option>
        {MONTHS.map((name, i) => <option key={name} value={i + 1}>{compact ? name.slice(0, 3) : name}</option>)}
      </SelectBox>
      <input aria-label={tr("Year")} aria-invalid={invalid} type="text" inputMode="numeric" autoComplete="off" placeholder={tr("Year")} maxLength={4} value={parts.y} onChange={e => update({
      ...parts,
      y: e.target.value.replace(/\D/g, '').slice(0, 4)
    })} className={`${cls} tabular-nums`} />
    </div>;
}

// A Yes / No answer as two buttons. The answer is always a real choice (false means No).
export function YesNo({
  id,
  name,
  value,
  onChange,
  labelledBy,
  describedBy
}) {
  useTranslation();
  return <div role="radiogroup" aria-labelledby={labelledBy} className="grid grid-cols-2 h-11 p-1 rounded-lg bg-slate-950 border border-slate-800 sm:w-48">
      {[['Yes', true], ['No', false]].map(([label, answer]) => <label key={label} className={`flex items-center justify-center rounded-md text-sm cursor-pointer transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-400 ${value === answer ? 'bg-slate-900 text-white font-medium shadow-card' : 'text-slate-400 hover:text-slate-200'}`}>
          <input id={answer && id ? id : undefined} type="radio" name={name} checked={value === answer} onChange={() => onChange(answer)} aria-describedby={describedBy} className="sr-only" />
          {i18nT(label)}
        </label>)}
    </div>;
}

// An amount in rupees: digits only, with the Indian format shown underneath (₹5,40,000)
export function MoneyInput({
  id,
  value,
  onChange,
  error,
  placeholder = '0'
}) {
  useTranslation();
  return <div>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">₹</span>
        <input id={id} type="text" inputMode="numeric" autoComplete="off" value={value} placeholder={placeholder} aria-invalid={Boolean(error)} onChange={e => onChange(e.target.value.replace(/\D/g, '').slice(0, 9))} className={`${fieldCls} pl-7 tabular-nums${error ? errorCls : ''}`} />
      </div>
      {value !== '' && Number(value) > 0 && <p className="mt-1 text-xs text-slate-400 tabular-nums">{formatAmount(value)}</p>}
    </div>;
}