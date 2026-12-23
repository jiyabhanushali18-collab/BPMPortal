import { i18nT, useTr } from "../i18n";
import { useCallback, useEffect, useState } from 'react';
import { Alert } from '../components/common/Alert';
import { Button } from '../components/common/Button';
import { Card, CardBody } from '../components/common/Card';
import { Spinner } from '../components/common/Spinner';
import { PageHeader } from '../components/layout/PageHeader';
import { decideLoanDisbursement, fetchLoanAccountNumber, fetchLoanDisbursements, recordLoanTransfer } from '../services/staffService';
import { fetchLoanTransferReceipt } from '../services/applicationService';
import { formatAmount, formatDate } from '../utils/applications';
import { todayInIndia } from '../utils/formFields';
// The last four digits, with the full number one press away. It is kept only on screen, and each look is recorded.
function AccountNumber({ appId, masked, onError }) {
  const tr = useTr();
  const [full, setFull] = useState('');
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (full) {
      setFull('');
      return;
    }
    setBusy(true);
    try {
      setFull(await fetchLoanAccountNumber(appId));
    } catch (err) {
      onError(err.message || 'We could not show the account number.');
    } finally {
      setBusy(false);
    }
  };
  return <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="font-mono break-all">{full || masked}</span>
      <button type="button" onClick={toggle} disabled={busy} className="rounded text-sm text-brand-300 underline hover:text-brand-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">{full ? tr("Hide number") : tr("Show full number")}</button>
    </span>;
}
export function LoanDisbursementsPage() {
  const tr = useTr();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(null);
  const [comments, setComments] = useState({});
  const [transfers, setTransfers] = useState({});
  const load = useCallback(async () => {
    try {
      setRows(await fetchLoanDisbursements());
      setError('');
    } catch (err) {
      setError(err.message || 'We could not load loan disbursements.');
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const decide = async (appId, action) => {
    setBusy(`${appId}:${action}`);
    setError('');
    setMessage('');
    try {
      const result = await decideLoanDisbursement(appId, action, comments[appId] || '');
      setMessage(`${appId}: ${result.message}`);
      await load();
    } catch (err) {
      setError(err.message || 'We could not save this decision.');
    } finally {
      setBusy(null);
    }
  };
  const recordTransfer = async (event, appId) => {
    event.preventDefault();
    setBusy(`${appId}:transfer`);
    setError('');
    setMessage('');
    try {
      const result = await recordLoanTransfer(appId, transfers[appId] || {});
      setMessage(`${appId}: ${result.message}`);
      setTransfers(current => ({
        ...current,
        [appId]: {
          amount: '',
          transferDate: '',
          transactionReference: '',
          method: 'NEFT',
          remarks: ''
        }
      }));
      await load();
    } catch (err) {
      setError(err.message || 'We could not record this transfer.');
    } finally {
      setBusy(null);
    }
  };
  const updateTransfer = (appId, key, value) => setTransfers(current => ({
    ...current,
    [appId]: {
      amount: '',
      transferDate: '',
      transactionReference: '',
      method: 'NEFT',
      remarks: '',
      ...(current[appId] || {}),
      [key]: value
    }
  }));
  const downloadReceipt = async (appId, transfer) => {
    try {
      const blob = await fetchLoanTransferReceipt(appId, transfer.TransferID);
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
  return <div className="w-full animate-fade-in">
      <PageHeader compact title={tr("Loan disbursement verification")} description={tr("Review bank details and the calculated PDC requirement after final loan approval.")} />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-4 pb-8 flex flex-col gap-4">
        {message && <Alert type="success">{tr(message)}</Alert>}
        {error && <Alert type="error">{tr(error)}</Alert>}
        {!rows && !error && <div className="py-20 flex justify-center"><Spinner size="lg" className="text-brand-400" /></div>}
        {rows?.length === 0 && <Card><CardBody><p className="py-8 text-center text-sm text-slate-400">{tr("No approved loans are waiting for applicant details, bank verification, or fund transfer.")}</p></CardBody></Card>}
        {rows?.map(({
        application: app,
        bank,
        BankUnreadable,
        PDCRequired,
        RepaymentTermMonths,
        RepaymentStartDate,
        SubmittedAt,
        DisbursementHistory,
        TransferStatus,
        TransferredAmount,
        RemainingAmount,
        Transfers: transactions
      }) => <Card key={app.AppID}>
            <CardBody className="p-5 sm:p-6">
              <div className="flex flex-wrap justify-between gap-3">
                <div><p className="font-mono text-xs text-brand-300">{app.AppUID}</p><h2 className="mt-1 text-lg font-semibold text-white">{app.ApplicantName}</h2><p className="text-sm text-slate-400">{app.CourseName} · {app.InstitutionName}</p></div>
                <div className="text-right"><p className="text-xs text-slate-500">{i18nT("Approved loan amount")}</p><p className="text-xl font-semibold text-white tabular-nums">{formatAmount(app.ApprovedAmount)}</p></div>
              </div>
              {BankUnreadable && <Alert type="error" className="mt-4">{app.Status === 'Loan Sanctioned' ? tr("The saved bank details cannot be read. Confirm the account with the family before transferring.") : tr("The saved bank details cannot be read. Use “Return for correction” so the family sends them again.")}</Alert>}
              {app.Status === 'Loan Approved' ? <div className="mt-5 rounded-lg border border-warning-800/60 bg-warning-950/20 p-4 text-sm">
                  <p className="font-medium text-warning-200">{i18nT("Waiting for applicant bank details")}</p>
                  <p className="mt-1 text-slate-300">{i18nT("The Account Trustee approved this loan application. The applicant still needs to submit bank details and a repayment start date before verification and sanction.")}</p>
                  <p className="mt-2 text-slate-400">{i18nT("Calculated PDC requirement:")}{" "}<span className="font-medium text-slate-200">{PDCRequired}</span></p>
                </div> : app.Status === 'Loan Sanctioned' ? <>
                  <div className="mt-5 grid gap-3 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3"><p className="text-xs text-slate-500">{i18nT("Disbursement status")}</p><p className="mt-1 font-medium text-slate-100">{TransferStatus}</p></div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3"><p className="text-xs text-slate-500">{i18nT("Transferred")}</p><p className="mt-1 font-semibold text-white tabular-nums">{formatAmount(TransferredAmount)}</p></div>
                    <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-3"><p className="text-xs text-slate-500">{i18nT("Remaining")}</p><p className="mt-1 font-semibold text-white tabular-nums">{formatAmount(RemainingAmount)}</p></div>
                  </div>
                  <dl className="mt-4 grid gap-x-6 gap-y-2 rounded-lg border border-slate-800 bg-slate-950/40 p-4 text-sm sm:grid-cols-2">
                    <div><dt className="text-slate-500">{i18nT("Verified beneficiary bank")}</dt><dd className="mt-0.5 text-slate-100">{bank?.BankName} · {bank && (TransferStatus === 'Disbursed' ? <span className="font-mono">{bank.MaskedAccountNumber}</span> : <AccountNumber appId={app.AppID} masked={bank.MaskedAccountNumber} onError={setError} />)}</dd></div>
                    <div><dt className="text-slate-500">{i18nT("Account holder")}</dt><dd className="mt-0.5 text-slate-100">{bank?.AccountHolderName}</dd></div>
                  </dl>
                  <section className="mt-5" aria-label={i18nT("Record Loan Disbursement")}>
                    <h3 className="text-base font-semibold text-white">{i18nT("Record Loan Disbursement")}</h3>
                    <p className="mt-1 text-sm text-slate-400">{i18nT("Enter an actual transfer. The remaining balance is")}{" "}{formatAmount(RemainingAmount)}.</p>
                    <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={event => recordTransfer(event, app.AppID)}>
                      <label className="text-sm text-slate-300">{i18nT("Applicant name")}<input readOnly value={app.ApplicantName} className="mt-1 h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-slate-400" /></label>
                      <label className="text-sm text-slate-300">{i18nT("Application / Loan ID")}<input readOnly value={app.AppUID} className="mt-1 h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-slate-400" /></label>
                      <label className="text-sm text-slate-300">{i18nT("Sanctioned loan amount")}<input readOnly value={formatAmount(app.ApprovedAmount)} className="mt-1 h-10 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 text-slate-400" /></label>
                      <label className="text-sm text-slate-300">{i18nT("Actual transferred amount")}<input required type="number" min="0.01" max={RemainingAmount} step="0.01" value={transfers[app.AppID]?.amount || ''} onChange={event => updateTransfer(app.AppID, 'amount', event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-slate-100" /></label>
                      <label className="text-sm text-slate-300">{i18nT("Transfer date")}<input required type="date" max={todayInIndia()} value={transfers[app.AppID]?.transferDate || ''} onChange={event => updateTransfer(app.AppID, 'transferDate', event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-slate-100" /></label>
                      <label className="text-sm text-slate-300">{i18nT("Transaction reference / UTR")}<input required minLength="6" maxLength="40" value={transfers[app.AppID]?.transactionReference || ''} onChange={event => updateTransfer(app.AppID, 'transactionReference', event.target.value.toUpperCase())} className="mt-1 h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-slate-100" /></label>
                      <label className="text-sm text-slate-300">{i18nT("Payment method")}<select required value={transfers[app.AppID]?.method || 'NEFT'} onChange={event => updateTransfer(app.AppID, 'method', event.target.value)} className="mt-1 h-10 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 text-slate-100"><option>{i18nT("NEFT")}</option><option>{i18nT("RTGS")}</option><option>{i18nT("IMPS")}</option><option>{i18nT("Other")}</option></select></label>
                      <label className="text-sm text-slate-300">{i18nT("Transfer receipt (optional)")}<input type="file" accept="application/pdf,image/jpeg,image/png" onChange={event => updateTransfer(app.AppID, 'receipt', event.target.files?.[0] || null)} className="mt-1 block w-full text-xs text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-slate-100" /><span className="mt-1 block text-xs text-slate-500">{i18nT("PDF, JPG or PNG; up to 5 MB.")}</span></label>
                      <label className="text-sm text-slate-300 sm:col-span-2">{i18nT("Remarks")}<textarea maxLength={1000} rows={2} value={transfers[app.AppID]?.remarks || ''} onChange={event => updateTransfer(app.AppID, 'remarks', event.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100" /></label>
                      <div className="sm:col-span-2"><Button type="submit" variant="primary" isLoading={busy === `${app.AppID}:transfer`} disabled={Boolean(busy) || !(RemainingAmount > 0)}>{i18nT("Record actual transfer")}</Button></div>
                    </form>
                  </section>
                  {transactions?.length > 0 && <section className="mt-5"><h3 className="text-sm font-semibold text-white">{i18nT("Transfer history")}</h3><ul className="mt-2 divide-y divide-slate-800 rounded-lg border border-slate-800">{transactions.map((transaction, index) => <li key={`${transaction.TransactionReference}-${index}`} className="grid gap-1 p-3 text-sm sm:grid-cols-4"><span className="text-slate-100">{formatAmount(transaction.Amount)}</span><span className="text-slate-300">{formatDate(transaction.TransferDate)}</span><span className="font-mono text-slate-300">{transaction.TransactionReference}</span><span className="text-slate-400">{transaction.Method} · {transaction.EnteredByName}</span>{transaction.Remarks && <p className="text-slate-400 sm:col-span-4">{transaction.Remarks}</p>}{transaction.ReceiptFileName && <button type="button" className="text-left text-brand-300 hover:text-brand-200 sm:col-span-4" onClick={() => downloadReceipt(app.AppID, transaction)}>{i18nT("Download receipt:")}{" "}{transaction.ReceiptFileName}</button>}</li>)}</ul></section>}
                </> : <>
              <dl className="mt-5 grid gap-x-6 gap-y-3 rounded-lg border border-slate-800 bg-slate-950/40 p-4 text-sm sm:grid-cols-2">
                <div><dt className="text-slate-500">{i18nT("Bank")}</dt><dd className="mt-0.5 text-slate-100">{bank?.BankName}</dd></div>
                <div><dt className="text-slate-500">{i18nT("Account holder")}</dt><dd className="mt-0.5 text-slate-100">{bank?.AccountHolderName}</dd></div>
                <div><dt className="text-slate-500">{i18nT("Bank account number")}</dt><dd className="mt-0.5 text-slate-100">{bank && <AccountNumber appId={app.AppID} masked={bank.MaskedAccountNumber} onError={setError} />}</dd></div>
                <div><dt className="text-slate-500">{i18nT("IFSC")}</dt><dd className="mt-0.5 font-mono text-slate-100">{bank?.IFSC}</dd></div>
                <div><dt className="text-slate-500">{i18nT("Submitted on")}</dt><dd className="mt-0.5 text-slate-100">{formatDate(SubmittedAt) || '—'}</dd></div>
                <div><dt className="text-slate-500">{i18nT("Applicant repayment start date")}</dt><dd className="mt-0.5 text-slate-100">{formatDate(RepaymentStartDate) || '—'}</dd></div>
                <div><dt className="text-slate-500">{i18nT("PDC count (⌈approved amount ÷ ₹3,000⌉)")}</dt><dd className="mt-0.5 font-semibold text-slate-100">{PDCRequired}</dd></div>
                <div><dt className="text-slate-500">{i18nT("Repayment term")}</dt><dd className="mt-0.5 text-slate-100">{RepaymentTermMonths}{" "}{i18nT("months under the current Rule 16 policy")}</dd></div>
              </dl>

              <details className="mt-4 rounded-lg border border-slate-800 px-4 py-3">
                <summary className="cursor-pointer text-sm font-medium text-slate-200">{i18nT("Five-stage approval and disbursement history")}</summary>
                <ol className="mt-3 flex flex-col gap-2">{(app.History || []).map((event, index) => <li key={`${event.At}-${index}`} className="border-l border-slate-700 pl-3 text-xs text-slate-300"><span className="font-medium">{event.Stage || tr("Application")} · {event.Action}</span><span className="ml-2 text-slate-500">{formatDate(event.At)} · {event.ByRole}</span>{event.Comment && <p className="mt-1 text-slate-400">{event.Comment}</p>}</li>)}{(DisbursementHistory || []).map((event, index) => <li key={`d-${event.At}-${index}`} className="border-l border-slate-700 pl-3 text-xs text-slate-300"><span className="font-medium">{i18nT("Loan disbursement ·")}{" "}{event.Action}</span><span className="ml-2 text-slate-500">{formatDate(event.At)} · {event.ByRole}</span>{event.Comment && <p className="mt-1 text-slate-400">{event.Comment}</p>}</li>)}</ol>
              </details>

              <label className="mt-4 block text-sm text-slate-300">{i18nT("Decision note")}{" "}<span className="text-slate-500">{i18nT("(required when returning or rejecting)")}</span><textarea rows={2} maxLength={1000} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-500" value={comments[app.AppID] || ''} onChange={e => setComments(state => ({
                ...state,
                [app.AppID]: e.target.value
              }))} /></label>
              <div className="mt-4 flex flex-wrap gap-2">
                <Button variant="primary" onClick={() => decide(app.AppID, 'approve')} isLoading={busy === `${app.AppID}:approve`} disabled={Boolean(busy) || BankUnreadable}>{i18nT("Verify and sanction loan")}</Button>
                <Button variant="secondary" onClick={() => decide(app.AppID, 'return')} isLoading={busy === `${app.AppID}:return`} disabled={Boolean(busy)}>{i18nT("Return for correction")}</Button>
                <Button variant="outline" onClick={() => decide(app.AppID, 'reject')} isLoading={busy === `${app.AppID}:reject`} disabled={Boolean(busy)} className="!text-danger-300">{i18nT("Reject bank details")}</Button>
              </div>
              <p className="mt-3 text-xs text-slate-500">{i18nT("Sanction records the Account Trustee’s approval only. It does not record or claim a money transfer.")}</p>
              </>}
            </CardBody>
          </Card>)}
      </div>
    </div>;
}