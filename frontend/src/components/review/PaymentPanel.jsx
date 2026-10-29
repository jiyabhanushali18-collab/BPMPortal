// src/components/review/PaymentPanel.jsx — What has been paid on an application, and (for the Trustee / Treasurer) a way to record a payment

import { useState } from 'react';
import { recordPayment } from '../../services/staffService';
import { SelectBox, DateInput, MoneyInput } from '../common/FormControls';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { fieldCls, errorCls, labelCls, isRealDate } from '../../utils/formFields';
import { formatAmount, formatDate } from '../../utils/applications';

const METHODS = ['Bank transfer', 'Cheque'];

function todayText() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function PaymentPanel({ app, payments, canPay, onRecorded }) {
  const approved = Number(app.ApprovedAmount) || 0;
  const paid = Number(app.PaidAmount) || 0;
  const remaining = Math.max(0, approved - paid);
  const isLoan = app.Category === 'Education Loan';

  const [form, setForm] = useState({ amount: String(remaining || ''), paidOn: todayText(), method: '', reference: '', paidTo: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (name, value) => {
    setForm((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const submit = async (e) => {
    e.preventDefault();
    const found = {};
    const amount = Number(form.amount);
    if (!(amount > 0)) found.amount = 'Please enter the amount paid.';
    else if (amount > remaining) found.amount = `This cannot be more than what is still unpaid (${formatAmount(remaining)}).`;
    if (!isRealDate(form.paidOn)) found.paidOn = 'Please choose the date it was paid.';
    else if (form.paidOn > todayText()) found.paidOn = 'The date cannot be in the future.';
    if (!form.method) found.method = 'Please choose how it was paid.';
    if (!form.reference.trim()) found.reference = 'Please enter the transfer or cheque number.';
    if (!form.paidTo.trim()) found.paidTo = 'Please enter who was paid.';
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) { document.getElementById(`pay-${first}`)?.focus(); return; }

    setBusy(true);
    setError(null);
    try {
      const res = await recordPayment(app.AppID, { amount, paidOn: form.paidOn, method: form.method, reference: form.reference, paidTo: form.paidTo });
      if (res?.success) onRecorded(res.message);
      else setError(res?.message || 'We could not record this payment. Please try again.');
    } catch (err) {
      setError(err.message || 'We could not record this payment. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      <h3 className="text-base font-semibold text-white">Payment</h3>
      <dl className="mt-3 grid grid-cols-3 gap-x-4 text-sm">
        <div><dt className="text-xs text-slate-500">Approved</dt><dd className="text-slate-100 tabular-nums">{formatAmount(approved)}</dd></div>
        <div><dt className="text-xs text-slate-500">Paid so far</dt><dd className="text-slate-100 tabular-nums">{formatAmount(paid) || '₹0'}</dd></div>
        <div><dt className="text-xs text-slate-500">Still to pay</dt><dd className="text-white font-medium tabular-nums">{formatAmount(remaining) || '₹0'}</dd></div>
      </dl>

      {payments.length > 0 && (
        <ul className="mt-4 pt-4 border-t border-slate-800 divide-y divide-slate-800 text-sm">
          {payments.map((p) => (
            <li key={p.PaymentID} className="py-2.5 first:pt-0 last:pb-0 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
              <span className="font-medium text-white tabular-nums">{formatAmount(p.Amount)}</span>
              <span className="text-slate-300">{formatDate(p.PaidOn)} · {p.Method} · paid to {p.PaidTo}</span>
              <span className="basis-full text-xs text-slate-500">Reference {p.Reference} · recorded by {p.RecordedByName}</span>
            </li>
          ))}
        </ul>
      )}

      {canPay && isLoan && (
        <div className="mt-4"><Alert type="info">Loan payments wait for the loan offer step, which is not built yet.</Alert></div>
      )}

      {canPay && !isLoan && remaining > 0 && (
        <form onSubmit={submit} noValidate className="mt-4 pt-4 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4">
          <h4 className="sm:col-span-2 text-sm font-medium text-slate-200">Record a payment</h4>
          <div>
            <label htmlFor="pay-amount" className={labelCls}>Amount paid</label>
            <MoneyInput id="pay-amount" value={form.amount} error={errors.amount} onChange={(v) => set('amount', v)} />
            {errors.amount ? <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.amount}</p> : (
              <p className="mt-1.5 text-xs text-slate-400">Part of the amount is fine. You can record the rest later.</p>
            )}
          </div>
          <div className="sm:max-w-sm">
            <span id="pay-paidOn-label" className={labelCls}>Date paid</span>
            <DateInput id="pay-paidOn" value={form.paidOn} error={errors.paidOn} onChange={(v) => set('paidOn', v)} />
            {errors.paidOn && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.paidOn}</p>}
          </div>
          <div>
            <label htmlFor="pay-method" className={labelCls}>How it was paid</label>
            <SelectBox id="pay-method" value={form.method} aria-invalid={Boolean(errors.method)} onChange={(e) => set('method', e.target.value)} className={`${fieldCls}${errors.method ? errorCls : ''}`}>
              <option value="">Choose one</option>
              {METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </SelectBox>
            {errors.method && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.method}</p>}
          </div>
          <div>
            <label htmlFor="pay-reference" className={labelCls}>Transfer or cheque number</label>
            <input id="pay-reference" type="text" maxLength={60} value={form.reference} aria-invalid={Boolean(errors.reference)} onChange={(e) => set('reference', e.target.value)} className={`${fieldCls}${errors.reference ? errorCls : ''}`} />
            {errors.reference && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.reference}</p>}
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="pay-paidTo" className={labelCls}>Paid to</label>
            <input id="pay-paidTo" type="text" maxLength={100} value={form.paidTo} aria-invalid={Boolean(errors.paidTo)} onChange={(e) => set('paidTo', e.target.value)} className={`${fieldCls}${errors.paidTo ? errorCls : ''}`} />
            {errors.paidTo ? <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.paidTo}</p> : (
              <p className="mt-1.5 text-xs text-slate-400">The name of whoever received the money, as on the transfer or cheque.</p>
            )}
          </div>
          {error && <p role="alert" className="sm:col-span-2 text-sm text-danger-400">{error}</p>}
          <div className="sm:col-span-2">
            <Button type="submit" variant="primary" isLoading={busy}>Record payment</Button>
          </div>
        </form>
      )}
    </section>
  );
}
