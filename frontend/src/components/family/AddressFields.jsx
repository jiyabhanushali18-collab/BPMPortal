// src/components/family/AddressFields.jsx — The household's home address. One address for the whole family.

import { fieldCls, errorCls, labelCls } from '../../utils/formFields';

const FIELDS = [
  ['house', 'House or flat number', 'house-number', 'For example 12, Shivam Society'],
  ['street', 'Street or road', 'address-line2', ''],
  ['area', 'Area', 'address-level3', ''],
  ['landmark', 'Landmark', 'off', 'For example Near the temple'],
];

export function AddressFields({ value, errors = {}, onChange, idPrefix = 'address' }) {
  const box = (name, label, autoComplete, placeholder, extra = {}) => (
    <div key={name}>
      <label htmlFor={`${idPrefix}-${name}`} className={labelCls}>{label}</label>
      <input
        id={`${idPrefix}-${name}`}
        type="text"
        name={name}
        required
        aria-required="true"
        aria-invalid={Boolean(errors[name])}
        aria-describedby={errors[name] ? `${idPrefix}-${name}-error` : undefined}
        autoComplete={autoComplete}
        placeholder={placeholder}
        value={value[name]}
        onChange={(e) => onChange(name, extra.digits ? e.target.value.replace(/\D/g, '').slice(0, 6) : e.target.value)}
        inputMode={extra.digits ? 'numeric' : undefined}
        maxLength={extra.digits ? 6 : 100}
        className={`${fieldCls}${errors[name] ? errorCls : ''}${extra.digits ? ' tabular-nums sm:max-w-[10rem]' : ''}`}
      />
      {errors[name] && <p id={`${idPrefix}-${name}-error`} role="alert" className="mt-1.5 text-sm text-danger-400">{errors[name]}</p>}
    </div>
  );

  return (
    <>
      {FIELDS.map(([name, label, autoComplete, placeholder]) => box(name, label, autoComplete, placeholder))}
      {box('pincode', 'PIN code', 'postal-code', '6 digits', { digits: true })}
    </>
  );
}
