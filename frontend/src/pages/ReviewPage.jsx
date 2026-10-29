// src/pages/ReviewPage.jsx — A staff member looks at one application and decides

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '../hooks/useAuth';
import { FormPage } from '../components/layout/FormPage';
import { ApplicationProgress } from '../components/applications/ApplicationProgress';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { useDocumentViewer } from '../hooks/useDocumentViewer';
import { fetchDocuments, fetchDocumentFile } from '../services/applicationService';
import { fetchStaffApplication, reviewApplication, checkDocument } from '../services/staffService';
import { statusVariant, statusLabel, formatAmount, formatDate } from '../utils/applications';
import { formatSize } from '../utils/files';
import { ROLE_LABELS } from '../utils/roles';
import { PaymentPanel } from '../components/review/PaymentPanel';
import { FileText } from 'lucide-react';

const fieldCls =
  'w-full px-3 rounded-lg bg-slate-900 border border-slate-700 text-base sm:text-sm text-slate-100' +
  ' placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 focus-visible:border-brand-500';

const FILE_STATE = {
  Accepted: { label: 'Accepted', variant: 'success' },
  'Needs another look': { label: 'Needs another look', variant: 'danger' },
  Uploaded: { label: 'Not checked yet', variant: 'brand' },
};

// The documents the family sent. The office can accept each one, or say what is wrong with it.
function StaffDocuments({ appId, checklist, documents, canCheck, onChanged }) {
  const { open: openViewer, viewer } = useDocumentViewer();
  const [problem, setProblem] = useState(null); // { docId, note } while a note is being written
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState(null);

  const run = async (docId, body) => {
    setBusy(docId);
    setError(null);
    try {
      const res = await checkDocument(appId, docId, body);
      onChanged(res.document);
      setProblem(null);
    } catch (err) {
      setError(err.message || 'We could not save this.');
    } finally {
      setBusy(null);
    }
  };

  const view = (file) => {
    setError(null);
    openViewer(file.FileName, () => fetchDocumentFile(appId, file.DocID));
  };

  return (
    <section className="rounded-xl glass-panel p-5 sm:p-6">
      {viewer}
      <h3 className="text-base font-semibold text-white">Documents</h3>
      {error && <p role="alert" className="mt-3 text-sm text-danger-400">{error}</p>}
      {checklist.length === 0 && <p className="mt-3 text-sm text-slate-400">This application has no document list.</p>}

      <ul className="mt-3 divide-y divide-slate-800">
        {checklist.map(({ name, inPerson, handIn }) => {
          const files = documents.filter((d) => d.DocType === name);
          return (
            <li key={name} className="py-4 first:pt-1 last:pb-0">
              <p className="text-sm font-medium text-slate-100">{name}</p>
              {(inPerson || handIn) && (
                <p className="mt-1 text-xs text-slate-400">The family will hand this in at the office.</p>
              )}
              {!inPerson && !handIn && files.length === 0 && (
                <div className="mt-1.5"><Badge variant="warning" size="sm">Missing</Badge></div>
              )}

              <ul className="mt-2 flex flex-col gap-3">
                {files.map((file) => {
                  const state = FILE_STATE[file.Status] || FILE_STATE.Uploaded;
                  const writing = problem?.docId === file.DocID;
                  return (
                    <li key={file.DocID} className="text-sm">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <FileText className="w-4 h-4 flex-shrink-0 text-slate-500" aria-hidden="true" />
                        <span className="min-w-0 truncate text-slate-300">{file.FileName}</span>
                        <span className="text-xs text-slate-500 tabular-nums">{formatSize(file.Size)}</span>
                        <Badge variant={state.variant} size="sm">{state.label}</Badge>
                        <span className="ml-auto flex items-center gap-1">
                          <button type="button" onClick={() => view(file)} className="px-2 py-1 rounded-md text-brand-400 hover:text-brand-300 hover:bg-brand-950/50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400">
                            View
                          </button>
                          {canCheck && file.Status !== 'Accepted' && (
                            <button type="button" disabled={busy === file.DocID} onClick={() => run(file.DocID, { status: 'Accepted' })} className="px-2 py-1 rounded-md text-success-400 hover:text-success-300 hover:bg-success-950/50 cursor-pointer disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-success-400">
                              Accept
                            </button>
                          )}
                          {canCheck && file.Status !== 'Needs another look' && !writing && (
                            <button type="button" onClick={() => setProblem({ docId: file.DocID, note: '' })} className="px-2 py-1 rounded-md text-slate-300 hover:text-danger-400 hover:bg-danger-950 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger-400">
                              Needs another look
                            </button>
                          )}
                        </span>
                      </div>
                      {file.Status === 'Needs another look' && file.Note && (
                        <p className="mt-1.5 text-sm text-danger-400">“{file.Note}”</p>
                      )}
                      {writing && (
                        <div className="mt-2 flex flex-col gap-2">
                          <label htmlFor={`note-${file.DocID}`} className="text-xs text-slate-400">
                            What is wrong? The family will read this.
                          </label>
                          <input
                            id={`note-${file.DocID}`}
                            type="text"
                            maxLength={300}
                            value={problem.note}
                            onChange={(e) => setProblem({ docId: file.DocID, note: e.target.value })}
                            className={`${fieldCls} h-10`}
                            placeholder="For example: the page is blurred"
                          />
                          <div className="flex gap-2">
                            <Button size="sm" variant="secondary" disabled={!problem.note.trim()} isLoading={busy === file.DocID} onClick={() => run(file.DocID, { status: 'Needs another look', note: problem.note })}>
                              Save
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setProblem(null)}>Cancel</Button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function ReviewPage({ appId, onBack, onDone }) {
  const { user } = useAuth();
  const [detail, setDetail] = useState(null);
  const [docs, setDocs] = useState({ checklist: [], documents: [] });
  const [error, setError] = useState(null);
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [paidMessage, setPaidMessage] = useState(null);

  const load = useCallback(async () => {
    try {
      const [d, documentData] = await Promise.all([fetchStaffApplication(appId), fetchDocuments(appId)]);
      setDetail(d);
      setDocs(documentData);
      setAmount(String(d.application.ApprovedAmount || d.application.AmountRequested || ''));
    } catch (err) {
      setError(err.message || 'We could not load this application.');
    }
  }, [appId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error || !detail) {
    return (
      <FormPage backLabel="Back to the queue" onBack={onBack} title="Application">
        {error ? (
          <Alert type="error">{error}</Alert>
        ) : (
          <div className="py-16 flex flex-col items-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading the application…</p>
          </div>
        )}
      </FormPage>
    );
  }

  const { application: app, history, waitingFor, canAct } = detail;
  const payments = detail.payments || [];
  const role = user?.Role;
  const withOffice = app.Status === 'Submitted' || app.Status === 'In Review';
  const canCheck = ['Verifier', 'Committee', 'Trustee'].includes(role) && withOffice;
  const decidesAmount = canAct && (app.CurrentStep === 2 || app.CurrentStep === 3);
  const lowerThanAsked = decidesAmount && Number(amount) > 0 && Number(amount) < app.AmountRequested;

  const act = async (action) => {
    setActionError(null);
    if (action !== 'approve' && !note.trim()) {
      setActionError(action === 'return' ? 'Please say what the family needs to fix.' : 'Please give the reason. The family will read it.');
      return;
    }
    if (lowerThanAsked && action === 'approve' && !note.trim()) {
      setActionError('Please give a reason for approving less than was asked.');
      return;
    }
    setBusy(action);
    try {
      const res = await reviewApplication(appId, {
        action,
        remarks: note,
        approvedAmount: decidesAmount && action === 'approve' ? Number(amount) : undefined,
      });
      onDone(`${app.AppUID}: ${res.message}`);
    } catch (err) {
      setActionError(err.message || 'We could not save your decision.');
    } finally {
      setBusy(null);
    }
  };

  const approveLabel = role === 'Verifier' ? 'Pass to the committee' : 'Approve';
  const details = [
    ['Student', app.ApplicantName],
    ['Applying for', app.Category],
    ['Amount asked', formatAmount(app.AmountRequested)],
    app.ApprovedAmount ? ['Amount approved so far', formatAmount(app.ApprovedAmount)] : null,
    ['Sent on', formatDate(app.SubmittedDate)],
    ['Waiting', app.WaitingDays === 0 ? 'Since today' : `${app.WaitingDays} ${app.WaitingDays === 1 ? 'day' : 'days'}`],
    ['Academic year', app.AcademicYear],
    app.CourseName ? ['Course', app.CourseName] : null,
    app.InstitutionName ? ['Institution', app.InstitutionName] : null,
    app.MarksPercent ? ['Last result', `${app.MarksPercent}%`] : null,
  ].filter(Boolean);

  return (
    <FormPage
      backLabel="Back to the queue"
      onBack={onBack}
      title={`${app.Category} for ${app.ApplicantName}`}
      subtitle={app.AppUID}
      headerExtra={
        <div className="mt-4 flex items-center gap-3">
          <Badge variant={statusVariant(app.Status)} size="sm">{statusLabel(app.Status)}</Badge>
          <span className="text-xl font-semibold text-white tabular-nums">{formatAmount(app.AmountRequested)}</span>
        </div>
      }
    >
      {/* The decision, first, because it is what the staff member came to do */}
      {canAct && app.CurrentStep < 4 && (
        <section className="rounded-xl border border-brand-900 bg-brand-950/40 p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white">Your decision</h3>
          <p className="mt-1 text-sm text-slate-300">
            {role === 'Verifier' && 'Check each document below. When every document is accepted, pass the application to the committee.'}
            {role === 'Committee' && 'Check the details and set the amount. Amounts above the approval limit also need the Trustee / Treasurer.'}
            {role === 'Trustee' && 'Give final approval for the amount, or send it back.'}
          </p>

          {decidesAmount && (
            <div className="mt-4 sm:max-w-xs">
              <label htmlFor="amount" className="block text-sm font-medium text-slate-200 mb-1.5">Amount to approve</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" aria-hidden="true">₹</span>
                <input
                  id="amount"
                  type="text"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 9))}
                  className={`${fieldCls} h-11 pl-7 tabular-nums`}
                />
              </div>
              <p className="mt-1.5 text-xs text-slate-400">Asked for {formatAmount(app.AmountRequested)}. You can approve less, with a reason.</p>
            </div>
          )}

          <div className="mt-4">
            <label htmlFor="note" className="block text-sm font-medium text-slate-200 mb-1.5">
              Reason or note <span className="font-normal text-slate-500">(needed to send back, not approve, or approve less)</span>
            </label>
            <textarea
              id="note"
              rows={3}
              maxLength={300}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className={`${fieldCls} py-2`}
              placeholder="The family will read this."
            />
          </div>

          {actionError && <p role="alert" className="mt-3 text-sm text-danger-400">{actionError}</p>}

          <div className="mt-4 flex flex-wrap gap-3">
            <Button variant="primary" onClick={() => act('approve')} isLoading={busy === 'approve'} disabled={busy !== null}>
              {approveLabel}
            </Button>
            <Button variant="secondary" onClick={() => act('return')} isLoading={busy === 'return'} disabled={busy !== null}>
              Send back to the family
            </Button>
            <Button variant="danger" onClick={() => act('reject')} isLoading={busy === 'reject'} disabled={busy !== null}>
              Do not approve
            </Button>
          </div>
        </section>
      )}

      {paidMessage && <Alert type="success" onDismiss={() => setPaidMessage(null)}>{paidMessage}</Alert>}
      {(canAct && app.CurrentStep === 4 || payments.length > 0 || app.Status === 'Paid') && (
        <PaymentPanel
          key={`${app.PaidAmount}-${payments.length}`}
          app={app}
          payments={payments}
          canPay={canAct && app.CurrentStep === 4 && role === 'Trustee'}
          onRecorded={(message) => { setPaidMessage(message); load(); }}
        />
      )}
      {!canAct && waitingFor && (
        <Alert type="info">
          This application is waiting for the {ROLE_LABELS[waitingFor]}. You can look at it, but the decision is theirs.
        </Alert>
      )}
      {!canAct && !waitingFor && app.Status === 'Returned for corrections' && (
        <Alert type="info">This application is with the family for corrections.</Alert>
      )}

      <section className="rounded-xl glass-panel p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white mb-4">Application</h3>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
          {details.map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs text-slate-500">{label}</dt>
              <dd className="text-slate-200 break-words">{value}</dd>
            </div>
          ))}
        </dl>

        {app.Eligibility && (
          <div className="mt-5 pt-5 border-t border-slate-800">
            <h4 className="text-sm font-medium text-slate-200">What the policy says</h4>
            <p className="mt-1.5 text-sm text-slate-300">
              {app.Eligibility.eligible ? 'Meets the rules' : 'May not meet the rules'}
              {app.Eligibility.eligibleAmount > 0 && `, up to ${formatAmount(app.Eligibility.eligibleAmount)}`}
              {app.Eligibility.specialCase && '. Special case: lower-income family.'}
              {app.Eligibility.loanOnly && '. Loan only.'}
            </p>
            {[...app.Eligibility.errors, ...app.Eligibility.warnings].length > 0 && (
              <ul className="mt-2 flex flex-col gap-1 text-sm text-warning-400 list-disc pl-5">
                {[...app.Eligibility.errors, ...app.Eligibility.warnings].map((line) => <li key={line}>{line}</li>)}
              </ul>
            )}
            {app.Costs?.totalExpenses > 0 && (
              <p className="mt-2 text-sm text-slate-400">
                Costs for the year {formatAmount(app.Costs.totalExpenses)}
                {app.Costs.otherScholarship > 0 && `, other scholarships ${formatAmount(app.Costs.otherScholarship)}`}
                {app.Costs.parentContrib > 0 && `, family’s contribution ${formatAmount(app.Costs.parentContrib)}`}
                {app.Costs.hostelMonths > 0 && `, hostel for ${app.Costs.hostelMonths} months`}.
              </p>
            )}
          </div>
        )}
      </section>

      <StaffDocuments
        appId={app.AppID}
        checklist={docs.checklist}
        documents={docs.documents}
        canCheck={canCheck}
        onChanged={(updated) => {
          setDocs((prev) => ({ ...prev, documents: prev.documents.map((d) => (d.DocID === updated.DocID ? { ...d, ...updated } : d)) }));
          // The counts on this page follow the documents
          setDetail((prev) => prev && ({ ...prev }));
          load();
        }}
      />

      <section className="rounded-xl glass-panel p-5 sm:p-6">
        <h3 className="text-base font-semibold text-white mb-4">Progress</h3>
        <ApplicationProgress app={app} />
      </section>

      {history.length > 0 && (
        <section className="rounded-xl glass-panel p-5 sm:p-6">
          <h3 className="text-base font-semibold text-white mb-4">History</h3>
          <ol className="flex flex-col gap-3 text-sm">
            {[...history].reverse().map((h, i) => (
              <li key={`${h.At}-${i}`} className="grid grid-cols-[7rem_1fr] gap-3">
                <span className="text-slate-500">{formatDate(h.At)}</span>
                <span className="text-slate-200">
                  <span className="font-medium text-white">{h.By}</span> ({h.ByRole === 'Family' ? 'family' : ROLE_LABELS[h.ByRole] || h.ByRole}) {h.Action}
                  {h.Stage && h.Action !== 'submitted' && h.Action !== 'sent in again' ? ` at ${h.Stage}` : ''}
                  {h.Comment && <span className="block text-slate-400">“{h.Comment}”</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </FormPage>
  );
}
