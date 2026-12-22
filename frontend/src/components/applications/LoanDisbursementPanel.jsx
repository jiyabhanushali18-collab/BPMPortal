import { i18nT, useTr } from "../../i18n";
import { useEffect, useState } from 'react';
import { Alert } from '../common/Alert';
import { Button } from '../common/Button';
import { fetchLoanBanks, fetchLoanDisbursement, fetchLoanTransferReceipt, submitLoanBankDetails } from '../../services/applicationService';
import { formatAmount, formatDate } from '../../utils/applications';
const TRACKED = ['Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Bank Details Rejected', 'Loan Sanctioned'];
const inputClass = 'w-full h-11 px-3 rounded-lg bg-slate-950 border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500';
export function LoanDisbursementPanel({
  app,
  onChanged
}) {
  const tr = useTr();
  const active = app.Category === 'Education Loan' && Number(app.WorkflowVersion) === 2 && TRACKED.includes(app.Status);
  const [loan, setLoan] = useState(null);
  const [banks, setBanks] = useState([]);
  const [values, setValues] = useState({
    bankName: '',
    accountHolderName: '',
    accountNumber: '',
    confirmAccountNumber: '',
    ifsc: '',
    repaymentStartDate: ''
  });
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const [details, options] = await Promise.all([fetchLoanDisbursement(app.AppID), fetchLoanBanks()]);
    setLoan(details);
    setBanks(options);
  };
  useEffect(() => {
    if (!active) return;
    let ignore = false;
    Promise.all([fetchLoanDisbursement(app.AppID), fetchLoanBanks()]).then(([details, options]) => {
      if (!ignore) {
        setLoan(details);
        setBanks(options);
      }
    }).catch(err => {
      if (!ignore) setError(err.message || 'We could not load the loan disbursement details.');
    });
    return () => {
      ignore = true;
    };
  }, [active, app.AppID]);
  if (!active) return null;
  const edit = app.Status === 'Loan Approved' || app.Status === 'Bank Details Returned';
  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await submitLoanBankDetails(app.AppID, values);
      setMessage(response.message || 'Bank details submitted.');
      await load();
      onChanged?.();
    } catch (err) {
      setError(err.message || 'We could not submit the bank details.');
    } finally {
      setBusy(false);
    }
  };
  const downloadReceipt = async transfer => {
    try {
      const blob = await fetchLoanTransferReceipt(app.AppID, transfer.TransferID);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = transfer.ReceiptFileName || 'loan-transfer-receipt';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err.message || 'We could not open the transfer receipt.');
    }
  };
  return <section className="mb-6 rounded-xl border border-brand-700/50 bg-slate-900/70 p-5 sm:p-6" aria-labelledby="loan-disbursement-title">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 id="loan-disbursement-title" className="text-lg font-semibold text-white">{tr("Loan disbursement")}</h2>
          <p className="mt-1 text-sm text-slate-400">{tr("Loan sanction and any transfer of funds are separate. Sanction does not confirm that money has been transferred.")}</p>
        </div>
        <span className="rounded-full border border-slate-700 px-3 py-1 text-xs font-medium text-slate-200">{app.Status}</span>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3"><p className="text-xs text-slate-500">{tr("Approved loan amount")}</p><p className="mt-1 font-semibold text-white tabular-nums">{formatAmount(loan?.ApprovedAmount || app.ApprovedAmount) || '—'}</p></div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3"><p className="text-xs text-slate-500">{tr("PDCs required")}</p><p className="mt-1 font-semibold text-white tabular-nums">{loan?.PDCRequired ?? '—'}</p><p className="mt-1 text-xs text-slate-500">{tr("⌈approved amount ÷ ₹3,000⌉")}</p></div>
        <div className="rounded-lg border border-slate-800 bg-slate-950/50 p-3"><p className="text-xs text-slate-500">{loan?.RepaymentTermMonths || 36}{" "}{tr("month repayment term")}</p><p className="mt-1 font-medium text-slate-200">{tr("Starts after the applicable Rule 16 trigger")}</p></div>
      </div>

      {error && <div className="mt-4"><Alert type="error">{tr(error)}</Alert></div>}
      {message && <div className="mt-4"><Alert type="success">{tr(message)}</Alert></div>}

      {loan && ['Bank Details Submitted', 'Bank Details Returned', 'Bank Details Rejected', 'Loan Sanctioned'].includes(app.Status) && <div className="mt-4 rounded-lg border border-slate-800 p-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <p><span className="text-slate-500">{tr("Bank:")}</span> <span className="text-slate-200">{loan.BankName || '—'}</span></p>
            <p><span className="text-slate-500">{tr("Account:")}</span> <span className="font-mono text-slate-200">{loan.MaskedAccountNumber || '—'}</span></p>
            <p><span className="text-slate-500">{tr("Account holder:")}</span> <span className="text-slate-200">{loan.AccountHolderName || '—'}</span></p>
            <p><span className="text-slate-500">{tr("IFSC:")}</span> <span className="font-mono text-slate-200">{loan.IFSC || '—'}</span></p>
            <p><span className="text-slate-500">{tr("Submitted:")}</span> <span className="text-slate-200">{formatDate(loan.SubmittedAt) || '—'}</span></p>
            {app.Status === 'Loan Sanctioned' && <p><span className="text-slate-500">{tr("Sanctioned:")}</span> <span className="text-slate-200">{formatDate(loan.SanctionedAt) || '—'}</span></p>}
            {app.Status === 'Loan Sanctioned' && <p><span className="text-slate-500">{tr("Repayment deadline:")}</span> <span className="text-slate-200">{formatDate(loan.RepaymentDeadline) || '—'}</span></p>}
            {app.Status === 'Loan Sanctioned' && <p><span className="text-slate-500">{tr("Repayment status:")}</span> <span className="text-slate-200">{loan.RepaymentStatus}</span></p>}
          </div>
          {loan.TrusteeComment && <p className="mt-3 rounded-md bg-warning-950/40 p-3 text-warning-200">{tr("Account Trustee:")}{" "}{loan.TrusteeComment}</p>}
        </div>}

      {app.Status === 'Loan Approved' && <p className="mt-4 text-sm text-slate-300">{tr("Submit bank details for Account Trustee verification. The loan is not sanctioned yet.")}</p>}
      {app.Status === 'Bank Details Submitted' && <p className="mt-4 text-sm text-slate-300">{tr("Bank details are awaiting Account Trustee verification.")}</p>}
      {app.Status === 'Bank Details Rejected' && <p className="mt-4 text-sm text-danger-300">{tr("These bank details were rejected. Contact the Mandal office if you need help.")}</p>}
      {app.Status === 'Loan Sanctioned' && loan && <div className="mt-4 rounded-lg border border-slate-800 p-4">
          <h3 className="font-semibold text-white">{tr("Loan disbursement")}</h3>
          <p className="mt-1 text-sm font-medium text-success-300">{loan.DisbursementStatus || tr("Sanctioned - awaiting fund transfer")}</p>
          <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
            <div><dt className="text-slate-500">{tr("Sanctioned amount")}</dt><dd className="text-slate-100 tabular-nums">{formatAmount(loan.ApprovedAmount)}</dd></div>
            <div><dt className="text-slate-500">{tr("Amount transferred")}</dt><dd className="text-slate-100 tabular-nums">{formatAmount(loan.TransferredAmount)}</dd></div>
            <div><dt className="text-slate-500">{tr("Remaining amount")}</dt><dd className="text-slate-100 tabular-nums">{formatAmount(loan.RemainingAmount)}</dd></div>
          </dl>
          {loan.Transfers?.length > 0 && <ul className="mt-3 divide-y divide-slate-800 border-t border-slate-800">{loan.Transfers.map((transfer, index) => <li key={`${transfer.TransactionReference}-${index}`} className="grid gap-1 py-3 text-sm sm:grid-cols-4"><span className="text-slate-100 tabular-nums">{formatAmount(transfer.Amount)}</span><span className="text-slate-300">{formatDate(transfer.TransferDate)}</span><span className="font-mono text-slate-300">{transfer.TransactionReference}</span><span className="text-slate-400">{transfer.Method}</span>{transfer.Remarks && <p className="text-slate-400 sm:col-span-4">{transfer.Remarks}</p>}{transfer.ReceiptFileName && <button type="button" className="text-left text-brand-300 hover:text-brand-200 sm:col-span-4" onClick={() => downloadReceipt(transfer)}>{i18nT("Download receipt:")}{" "}{transfer.ReceiptFileName}</button>}</li>)}</ul>}
          {loan.DisbursementStatus === 'Disbursed' && <p className="mt-3 text-sm text-success-300">{tr("The full sanctioned amount has been transferred.")}</p>}
        </div>}

      {edit && <form onSubmit={submit} className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-sm text-slate-300">{tr("Select bank")}{" "}<select required className={`${inputClass} mt-1`} value={values.bankName} onChange={e => setValues(v => ({
          ...v,
          bankName: e.target.value
        }))}><option value="">{tr("Choose a bank")}</option>{banks.map(bank => <option key={bank} value={bank}>{bank}</option>)}</select></label>
          <label className="text-sm text-slate-300">{tr("Account holder name")}<input required minLength={2} maxLength={100} autoComplete="name" className={`${inputClass} mt-1`} value={values.accountHolderName} onChange={e => setValues(v => ({
          ...v,
          accountHolderName: e.target.value
        }))} /></label>
          <label className="text-sm text-slate-300">{tr("Bank account number")}<input required inputMode="numeric" autoComplete="off" className={`${inputClass} mt-1`} value={values.accountNumber} onChange={e => setValues(v => ({
          ...v,
          accountNumber: e.target.value.replace(/\D/g, '').slice(0, 18)
        }))} /></label>
          <label className="text-sm text-slate-300">{tr("Re-enter account number")}<input required inputMode="numeric" autoComplete="off" className={`${inputClass} mt-1`} value={values.confirmAccountNumber} onChange={e => setValues(v => ({
          ...v,
          confirmAccountNumber: e.target.value.replace(/\D/g, '').slice(0, 18)
        }))} /></label>
          <label className="text-sm text-slate-300">{tr("IFSC code")}<input required maxLength={11} autoCapitalize="characters" className={`${inputClass} mt-1 uppercase`} value={values.ifsc} onChange={e => setValues(v => ({
          ...v,
          ifsc: e.target.value.toUpperCase().slice(0, 11)
        }))} /></label>
          <label className="text-sm text-slate-300">{tr("First repayment date")}<input required type="date" className={`${inputClass} mt-1`} value={values.repaymentStartDate} onChange={e => setValues(v => ({
          ...v,
          repaymentStartDate: e.target.value
        }))} /><span className="mt-1 block text-xs text-slate-500">{tr("Use the first instalment date under Rule 16: after the applicable course completion, quitting, or earning trigger. The Account Trustee verifies this date.")}</span></label>
          <div className="sm:col-span-2"><Button type="submit" variant="primary" isLoading={busy}>{tr("Submit bank details")}</Button></div>
        </form>}
    </section>;
}