import { i18nT, useTr } from "../../i18n";
// src/components/review/PaymentPanel.jsx — What has been paid on an application, and (for the Trustee / Treasurer) a way to record a payment

import { useState } from 'react';
import { recordPayment } from '../../services/staffService';
import { SelectBox, DateInput, MoneyInput } from '../common/FormControls';
import { Button } from '../common/Button';
import { Alert } from '../common/Alert';
import { Badge } from '../common/Badge';
import { fieldCls, errorCls, labelCls, isRealDate } from '../../utils/formFields';
import { formatAmount, formatDate } from '../../utils/applications';
import { CheckCircle2 } from 'lucide-react';
const METHODS = ['Bank transfer', 'Cheque'];
function todayText() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
function Row({
  label,
  value,
  strong
}) {
  const tr = useTr();
  return <div className="py-2 flex items-baseline justify-between gap-4">
      <dt className={strong ? 'text-sm font-medium text-white' : 'text-sm text-slate-300'}>{tr(label)}</dt>
      <dd className={`tabular-nums ${strong ? 'text-lg font-semibold text-white' : 'text-sm text-slate-100'}`}>{value}</dd>
    </div>;
}
export function PaymentPanel({
  app,
  payments,
  canPay,
  onRecorded
}) {
  const tr = useTr();
  const approved = Number(app.ApprovedAmount) || 0;
  const paid = Number(app.PaidAmount) || 0;
  const remaining = Math.max(0, approved - paid);
  const percent = approved > 0 ? Math.min(100, Math.round(paid / approved * 100)) : 0;
  const isLoan = app.Category === 'Education Loan';
  const settled = remaining === 0 && paid > 0;
  const [form, setForm] = useState({
    amount: String(remaining || ''),
    paidOn: todayText(),
    method: '',
    reference: '',
    paidTo: ''
  });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (name, value) => {
    setForm(prev => ({
      ...prev,
      [name]: value
    }));
    setErrors(prev => ({
      ...prev,
      [name]: undefined
    }));
  };
  const submit = async e => {
    e.preventDefault();
    const found = {};
    const amount = Number(form.amount);
    if (!(amount > 0)) found.amount = 'Please enter the amount paid.';else if (amount > remaining) found.amount = `This cannot be more than what is still unpaid (${formatAmount(remaining)}).`;
    if (!isRealDate(form.paidOn)) found.paidOn = 'Please choose the date it was paid.';else if (form.paidOn > todayText()) found.paidOn = 'The date cannot be in the future.';
    if (!form.method) found.method = 'Please choose how it was paid.';
    if (!form.reference.trim()) found.reference = 'Please enter the transfer or cheque number.';
    if (!form.paidTo.trim()) found.paidTo = 'Please enter who was paid.';
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`pay-${first}`)?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await recordPayment(app.AppID, {
        amount,
        paidOn: form.paidOn,
        method: form.method,
        reference: form.reference,
        paidTo: form.paidTo
      });
      if (res?.success) onRecorded(res.message);else setError(res?.message || 'We could not record this payment. Please try again.');
    } catch (err) {
      setError(err.message || 'We could not record this payment. Please try again.');
    } finally {
      setBusy(false);
    }
  };
  const action = canPay && !isLoan && remaining > 0;
  return <section className={`rounded-xl p-5 sm:p-6 ${action ? 'border border-brand-600/50 bg-slate-900' : 'glass-panel'}`} aria-label={tr("Payment")}>
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-white">{tr("Payment")}</h3>
        {settled ? <Badge variant="success" size="sm">{tr("Paid in full")}</Badge> : paid > 0 ? <Badge variant="warning" size="sm">{tr("Part paid")}</Badge> : <Badge variant="brand" size="sm">{tr("Waiting for payment")}</Badge>}
      </div>

      <dl className="mt-3 divide-y divide-slate-800/80">
        <Row label={tr("Approved")} value={formatAmount(approved) || '₹0'} />
        <Row label={tr("Paid so far")} value={formatAmount(paid) || '₹0'} />
        <Row label={tr("Still to pay")} value={formatAmount(remaining) || '₹0'} strong />
      </dl>
      {approved > 0 && <div className="mt-2 h-2 rounded-full bg-slate-800 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={tr("Share of the approved amount that has been paid")}>
          <div className="h-full bg-success-500" style={{
        width: `${percent}%`
      }} />
        </div>}

      {payments.length > 0 && <div className="mt-5">
          <h4 className="text-xs text-slate-500">{tr("Payments made")}</h4>
          <ul className="mt-2 flex flex-col gap-2">
            {payments.map(p => <li key={p.PaymentID} className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2.5 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 font-medium text-white tabular-nums">
                    <CheckCircle2 className="w-4 h-4 text-success-400" aria-hidden="true" />
                    {formatAmount(p.Amount)}
                  </span>
                  <span className="text-xs text-slate-400">{formatDate(p.PaidOn)}</span>
                </div>
                <p className="mt-1 text-slate-300">{p.Method}{" "}{i18nT("· paid to")}{" "}{p.PaidTo}</p>
                <p className="text-xs text-slate-500">{i18nT("Ref.")}{" "}{p.Reference}{" "}{i18nT("· recorded by")}{" "}{p.RecordedByName}</p>
              </li>)}
          </ul>
        </div>}

      {canPay && isLoan && <div className="mt-5"><Alert type="info">{tr("Loan payments wait for the loan offer step, which is not built yet.")}</Alert></div>}

      {action && <form onSubmit={submit} noValidate className="mt-5 pt-5 border-t border-slate-800 flex flex-col gap-4">
          <h4 className="text-sm font-medium text-slate-200">{tr("Record a payment")}</h4>
          <div>
            <label htmlFor="pay-amount" className={labelCls}>{tr("Amount paid")}</label>
            <MoneyInput id="pay-amount" value={form.amount} error={errors.amount} onChange={v => set('amount', v)} />
            {errors.amount ? <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.amount}</p> : <p className="mt-1.5 text-xs text-slate-400">{tr("Part of the amount is fine. You can record the rest later.")}</p>}
          </div>
          <div>
            <span id="pay-paidOn-label" className={labelCls}>{tr("Date paid")}</span>
            <DateInput compact id="pay-paidOn" value={form.paidOn} error={errors.paidOn} onChange={v => set('paidOn', v)} />
            {errors.paidOn && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.paidOn}</p>}
          </div>
          <div>
            <label htmlFor="pay-method" className={labelCls}>{tr("How it was paid")}</label>
            <SelectBox id="pay-method" value={form.method} aria-invalid={Boolean(errors.method)} onChange={e => set('method', e.target.value)} className={`${fieldCls}${errors.method ? errorCls : ''}`}>
              <option value="">{tr("Choose one")}</option>
              {METHODS.map(m => <option key={m} value={m}>{tr(m)}</option>)}
            </SelectBox>
            {errors.method && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.method}</p>}
          </div>
          <div>
            <label htmlFor="pay-reference" className={labelCls}>{tr("Transfer or cheque number")}</label>
            <input id="pay-reference" type="text" maxLength={60} value={form.reference} aria-invalid={Boolean(errors.reference)} onChange={e => set('reference', e.target.value)} className={`${fieldCls}${errors.reference ? errorCls : ''}`} />
            {errors.reference && <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.reference}</p>}
          </div>
          <div>
            <label htmlFor="pay-paidTo" className={labelCls}>{tr("Paid to")}</label>
            <input id="pay-paidTo" type="text" maxLength={100} value={form.paidTo} aria-invalid={Boolean(errors.paidTo)} onChange={e => set('paidTo', e.target.value)} className={`${fieldCls}${errors.paidTo ? errorCls : ''}`} />
            {errors.paidTo ? <p role="alert" className="mt-1.5 text-sm text-danger-400">{errors.paidTo}</p> : <p className="mt-1.5 text-xs text-slate-400">{tr("The name of whoever received the money, as on the transfer or cheque.")}</p>}
          </div>
          {error && <p role="alert" className="text-sm text-danger-400">{tr(error)}</p>}
          <Button type="submit" variant="primary" isLoading={busy}>{tr("Record payment")}</Button>
        </form>}
    </section>;
}