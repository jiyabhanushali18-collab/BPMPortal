import { i18nT, useTr } from "../../i18n";
// src/components/family/AddressFields.jsx — The parts of an address: the family's home, or a person's own or temporary one.

import { fieldCls, errorCls, labelCls } from '../../utils/formFields';
import { SelectBox } from '../common/FormControls';
import { STATES } from '../../utils/education';
import { INDIAN_CITIES } from '../../utils/indianCities';
const FIELDS = [['house', 'House or flat number', 'house-number', 'For example 12, Shivam Society'], ['street', 'Street or road', 'address-line2', ''], ['area', 'Area', 'address-level3', ''], ['landmark', 'Landmark', 'off', 'For example Near the temple'], ['city', 'City or village', 'address-level2', '']];
export function AddressFields({
  value,
  errors = {},
  onChange,
  idPrefix = 'address'
}) {
  const tr = useTr();
  const box = (name, label, autoComplete, placeholder, extra = {}) => {
    const optional = name === 'landmark';
    return <div key={name}>
      <label htmlFor={`${idPrefix}-${name}`} className={labelCls}>
        {i18nT(label)}{optional && <span className="ml-1 font-normal text-slate-400">{i18nT("(optional)")}</span>}
      </label>
      {name === 'city' ? <SelectBox id={`${idPrefix}-${name}`} name={name} required aria-required="true" aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${idPrefix}-${name}-error` : undefined} value={value[name]} onChange={e => onChange(name, e.target.value)} className={`${fieldCls}${errors[name] ? errorCls : ''}`}>
          <option value="">{tr("Choose one")}</option>
          {INDIAN_CITIES.map(city => <option key={city} value={city}>{city}</option>)}
        </SelectBox> : <input id={`${idPrefix}-${name}`} type="text" name={name} required={!optional} aria-required={!optional} aria-invalid={Boolean(errors[name])} aria-describedby={errors[name] ? `${idPrefix}-${name}-error` : undefined} autoComplete={autoComplete} placeholder={placeholder} value={value[name]} onChange={e => onChange(name, extra.digits ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value)} inputMode={extra.digits ? 'numeric' : undefined} maxLength={extra.digits ? 6 : 100} className={`${fieldCls}${errors[name] ? errorCls : ''}${extra.digits ? ' tabular-nums sm:max-w-[10rem]' : ''}`} />}
      {errors[name] && <p id={`${idPrefix}-${name}-error`} role="alert" className="mt-1.5 text-sm text-danger-400">{errors[name]}</p>}
    </div>;
  };
  return <>
      {FIELDS.map(([name, label, autoComplete, placeholder]) => box(name, label, autoComplete, placeholder))}
      <div>
        <label htmlFor={`${idPrefix}-state`} className={labelCls}>{tr("State")}</label>
        <SelectBox id={`${idPrefix}-state`} name="state" required aria-required="true" aria-invalid={Boolean(errors.state)} aria-describedby={errors.state ? `${idPrefix}-state-error` : undefined} value={value.state} onChange={e => onChange('state', e.target.value)} className={`${fieldCls}${errors.state ? errorCls : ''}`}>
          <option value="">{tr("Choose one")}</option>
          {STATES.map(s => <option key={s} value={s}>{tr(s)}</option>)}
        </SelectBox>
        {errors.state && <p id={`${idPrefix}-state-error`} role="alert" className="mt-1.5 text-sm text-danger-400">{errors.state}</p>}
      </div>
      {box('pincode', 'PIN code', 'postal-code', '6 digits', {
      digits: true
    })}
    </>;
}
