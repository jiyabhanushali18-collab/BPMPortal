// src/pages/ApplicationPage.jsx — One application: progress, documents and details

import { useState, useEffect, useCallback } from 'react';
import { FormPage } from '../components/layout/FormPage';
import { ApplicationProgress } from '../components/applications/ApplicationProgress';
import { LoanDisbursementPanel } from '../components/applications/LoanDisbursementPanel';
import { DocumentChecklist } from '../components/applications/DocumentChecklist';
import { Badge } from '../components/common/Badge';
import { Button } from '../components/common/Button';
import { Alert } from '../components/common/Alert';
import { Spinner } from '../components/common/Spinner';
import { useDocumentViewer } from '../hooks/useDocumentViewer';
import {
  fetchApplication,
  fetchDocuments,
  uploadDocument,
  deleteDocument,
  fetchDocumentFile,
  resubmitApplication,
  withdrawApplication,
} from '../services/applicationService';
import {
  normalizeStatus,
  statusVariant,
  statusLabel,
  progressMessage,
  formatAmount,
  formatDate,
  amountOf,
  canWithdraw,
  eventPhrase,
  resendNeeds,
} from '../utils/applications';
import { LEVELS } from '../utils/apply';
import { isCommitteeRole, isTrusteeRole } from '../utils/roles';
import { prepareFile } from '../utils/files';
import { Trash2, Lock, CheckCircle2, Circle } from 'lucide-react';

// The documents of an application, kept on the server.
// They can be changed only while the office has sent the application back (canChange).
function ServerDocuments({ appId, checklist, documents, canChange, onChanged }) {
  const { open: openViewer, viewer } = useDocumentViewer();
  const [busy, setBusy] = useState(null);
  const [errors, setErrors] = useState({});

  const fail = (name, message) => setErrors((prev) => ({ ...prev, [name]: message }));

  const items = checklist.map(({ name, inPerson, handIn }) => ({
    name,
    inPerson,
    handIn,
    busy: busy === name,
    error: errors[name],
    files: documents
      .filter((d) => d.DocType === name)
      .map((d) => ({ id: d.DocID, name: d.FileName, size: d.Size, status: d.Status, note: d.Note })),
  }));

  const handleAdd = async (name, fileList) => {
    const chosen = Array.from(fileList || []);
    if (chosen.length === 0) return;
    fail(name, null);
    setBusy(name);
    try {
      for (const original of chosen) {
        const file = await prepareFile(original);
        const res = await uploadDocument(appId, name, file);
        onChanged((prev) => [...prev, res.document]);
      }
    } catch (err) {
      fail(name, err.message || 'We could not upload this file. Please try again.');
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async (name, file) => {
    fail(name, null);
    try {
      await deleteDocument(appId, file.id);
      onChanged((prev) => prev.filter((d) => d.DocID !== file.id));
    } catch (err) {
      fail(name, err.message || 'We could not remove this file.');
    }
  };

  const handleView = async (name, file) => {
    fail(name, null);
    openViewer(file.name, () => fetchDocumentFile(appId, file.id));
  };

  return (
    <>
      {viewer}
      <DocumentChecklist
      items={items}
      canChange={canChange}
      addedLabel="Added"
      intro={
        canChange
          ? 'The office asked for changes. Fix the documents below, then send the application in again.'
          : 'These documents were sent with your application and cannot be changed.'
      }
      emptyMessage="This application was made before documents were collected with it, so it has no document list."
      onAdd={handleAdd}
      onRemove={handleRemove}
      onView={handleView}
      />
    </>
  );
}

// The kind of document problem the office chose, in the family's words (the same choices as on the review page)
const PROBLEM_WORDS = {
  'Name mismatch between documents': 'The name is different between the documents.',
  'Income certificate mismatch': 'The income certificate does not match your answers.',
  'Bank details mismatch': 'The bank details do not match.',
  'Inconsistent academic information': 'The study details do not match.',
};

// A staff member's name, which opens their profile. The family's own steps just say "You".
// Everything the family answered, in plain words. It is the family's own data, so the income is shown to them.
const RESULT_WORDS = { known: 'Result known', awaited: 'Result awaited', first: 'First year, no earlier result' };
function answerRows(x) {
  if (!x) return [];
  const money = (v) => (Number(v) > 0 ? formatAmount(v) : '');
  const yes = (v) => (v ? 'Yes' : 'No');
  const yesNo = (v) => (typeof v === 'boolean' ? yes(v) : '');
  const school = x.eduLevel === 'std1to8' || x.eduLevel === 'std9to12';
  const threeYears = Array.isArray(x.last3YearPcts) && x.last3YearPcts.length === 3
    ? x.last3YearPcts.map((v) => `${v}%`).join(', ')
    : '';
  const splitProperty = typeof x.ownsFourWheeler === 'boolean' || typeof x.ownsHouseProperty === 'boolean' || typeof x.bigAgriculture === 'boolean';
  return [
    ['Studying', LEVELS.find((l) => l.value === x.eduLevel)?.label || ''],
    ['Class', school && x.currentStd ? `Std ${x.currentStd}` : ''],
    ['Type of course', x.eduLevel === 'graduation' ? (x.stream === 'science' ? 'Science, Engineering, Medical' : 'Commerce, Arts, Law, Management') : ''],
    ['Stream or faculty', x.streamDetail],
    ['Education board', x.board],
    ['Course length', x.courseYears ? `${x.courseYears} ${x.courseYears === 1 ? 'year' : 'years'}` : ''],
    ['Last result', [RESULT_WORDS[x.resultStatus], Number(x.lastResultPct) > 0 && `${x.lastResultPct}%`].filter(Boolean).join(', ')],
    ["Last 3 years' results", threeYears],
    ['Promoted with pending subjects (ATKT)', x.promoted_atkt ? 'Yes' : ''],
    ['Special achievements or awards', x.achievements],
    ['Total costs for the year', money(x.totalExpenses)],
    ['School costs counted', school ? money(x.eligibleExpenses) : ''],
    ['Tuition fees', money(x.tuitionFees)],
    ['Other scholarships', money(x.otherScholarship)],
    ['Family’s own contribution', money(x.parentContrib)],
    ['Lives away from home', x.studyingRemote ? `Yes, ${x.hostelMonths} ${x.hostelMonths === 1 ? 'month' : 'months'}` : ''],
    ['Hostel cost each month', x.studyingRemote ? money(x.hostelMonthlyCost) : ''],
    ['Fees already paid', x.feesPaid === true ? `Yes${x.feePaymentDate ? `, on ${formatDate(x.feePaymentDate)}` : ''}` : x.feesPaid === false ? 'No' : ''],
    ['Current or coming term', typeof x.termAhead === 'boolean' ? yes(x.termAhead) : ''],
    ['Father’s monthly income', x.fatherMonthlyIncome !== undefined ? formatAmount(x.fatherMonthlyIncome) || '₹0' : ''],
    ['Father’s occupation', x.fatherOccupation],
    ['Mother’s monthly income', money(x.motherMonthlyIncome)],
    ['Mother’s occupation', x.motherOccupation],
    ['Other monthly income', money(x.otherMonthlyIncome)],
    ['Lives in a big city', x.isMetroCity ? 'Yes' : ''],
    ['Owns a four-wheeler', splitProperty ? yesNo(x.ownsFourWheeler) : ''],
    ['Owns a house or property in the city', splitProperty ? yesNo(x.ownsHouseProperty) : ''],
    ['Large-scale farming', splitProperty ? yesNo(x.bigAgriculture) : ''],
    ['Owns a house or a four-wheeler', !splitProperty && typeof x.ownsProperty === 'boolean' ? yes(x.ownsProperty) : ''],
    ['People depending on the income', x.dependents ? String(x.dependents) : ''],
    ['Brothers or sisters in college', x.siblingsInCollege ? String(x.siblingsInCollege) : ''],
    ['Student’s mobile number', x.studentMobile],
    ['Years the parent has been a Mandal member', x.bpmYears ? String(x.bpmYears) : ''],
  ].filter(([, value]) => value);
}

function Actor({ h, onOpenPerson }) {
  if (!h.ByMemberID) return <span className="font-medium text-white">You</span>;
  return (
    <>
      <button
        type="button"
        onClick={() => onOpenPerson(h.ByMemberID)}
        className="font-medium text-brand-300 hover:text-brand-200 hover:underline underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
      >
        {h.By}
      </button>
      <span className="text-slate-500"> ({h.RoleTitle})</span>
    </>
  );
}

export function ApplicationPage({ appId, notice, onBack, onEditAnswers, onOpenPerson }) {
  const [app, setApp] = useState(null);
  const [docs, setDocs] = useState({ checklist: [], documents: [], canChange: false });
  const [error, setError] = useState(null);
  const [resending, setResending] = useState(false);
  const [resendError, setResendError] = useState(null);
  const [resent, setResent] = useState(false);
  const [clarification, setClarification] = useState('');
  const [confirmingWithdraw, setConfirmingWithdraw] = useState(false);
  const [withdrawReason, setWithdrawReason] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [withdrawError, setWithdrawError] = useState(null);
  const [withdrawn, setWithdrawn] = useState(false);

  const load = useCallback(async () => {
    try {
      const [application, documentData] = await Promise.all([fetchApplication(appId), fetchDocuments(appId)]);
      setApp(application);
      setDocs(documentData);
    } catch (err) {
      setError(err.message || 'We could not load this application.');
    }
  }, [appId]);

  useEffect(() => {
    load();
  }, [load]);

  if (error || !app) {
    return (
      <FormPage backLabel="Back to applications" onBack={onBack} title="Application">
        {error ? (
          <Alert type="error">{error}</Alert>
        ) : (
          <div className="py-16 flex flex-col items-center gap-3">
            <Spinner size="lg" className="text-brand-400" />
            <p className="text-sm text-slate-400">Loading your application…</p>
          </div>
        )}
      </FormPage>
    );
  }

  const status = normalizeStatus(app.Status);
  const returned = status === 'returned';
  const withOffice = status === 'submitted' || status === 'review';
  const docsComplete = docs.checklist.every(
    (c) => c.inPerson || c.handIn || docs.documents.some((d) => d.DocType === c.name)
  );
  // What the office's request still needs before it can go back (a new upload, or an explanation)
  const needs = returned ? resendNeeds(app, docs, clarification) : { message: '', waitingDocs: [], explain: '' };

  const handleResubmit = async () => {
    setResending(true);
    setResendError(null);
    try {
      await resubmitApplication(app.AppID, clarification.trim() ? { clarification: clarification.trim() } : {});
      setClarification('');
      setResent(true);
      await load();
    } catch (err) {
      setResendError(err.message || 'We could not send the application in again.');
    } finally {
      setResending(false);
    }
  };

  const handleWithdraw = async () => {
    setWithdrawing(true);
    setWithdrawError(null);
    try {
      await withdrawApplication(app.AppID, withdrawReason);
      setConfirmingWithdraw(false);
      setWithdrawn(true);
      await load();
    } catch (err) {
      setWithdrawError(err.message || 'We could not withdraw the application.');
    } finally {
      setWithdrawing(false);
    }
  };

  const amount = amountOf(app);

  // Who made the decision, once there is one
  const finalDecision = [...(app.History || [])].reverse().find((h) => h.ByMemberID && ['approved', 'not approved'].includes(h.Action) && (status === 'approved' || status === 'paid' || status === 'rejected'));

  const details = [
    ['Student', app.ApplicantName],
    ['Institution', app.InstitutionName],
    ['Course', app.CourseName],
    ['Academic year', app.AcademicYear],
    ['Filed on', formatDate(app.SubmittedDate)],
    (status === 'approved' || status === 'paid') && app.ApprovedAmount ? ['Amount approved', formatAmount(app.ApprovedAmount)] : null,
    Number(app.PaidAmount) > 0 ? ['Paid so far', formatAmount(app.PaidAmount)] : null,
  ].filter(Boolean).filter(([, value]) => value);

  // A short section in the side column
  const side = 'rounded-xl glass-panel p-5';

  return (
    <FormPage
      wide
      backLabel="Back to applications"
      onBack={onBack}
      title={`${app.Category} for ${app.ApplicantName}`}
      subtitle={<>{app.CourseName && <>{app.CourseName} · </>}<span className="font-mono text-xs">{app.AppUID}</span></>}
      headerExtra={
        <div className="mt-4 flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Badge variant={statusVariant(app.Status)} size="sm">{statusLabel(app.Status, app.CurrentStep)}</Badge>
            {amount.main && (
              <span className="text-lg font-semibold text-white tabular-nums">
                {amount.main} <span className="text-sm font-normal text-slate-400">{amount.note}</span>
              </span>
            )}
            {finalDecision && (
              <span className="text-sm text-slate-400">
                {finalDecision.Action === 'approved' ? 'Approved by' : 'Decided by'}{' '}
                <button
                  type="button"
                  onClick={() => onOpenPerson(finalDecision.ByMemberID)}
                  className="font-medium text-brand-300 hover:text-brand-200 hover:underline underline-offset-2 cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
                >
                  {finalDecision.By}
                </button>
              </span>
            )}
          </div>
          {/* Where it has reached, in the header so it is the first thing read */}
          <div className="max-w-2xl">
            <ApplicationProgress app={app} />
            <p className="mt-3 text-sm text-slate-400">{progressMessage(app)}</p>
          </div>
        </div>
      }
    >
      <LoanDisbursementPanel app={app} onChanged={load} />
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_20rem] gap-6 items-start">
        {/* What needs doing, and what was sent */}
        <div className="min-w-0 flex flex-col gap-6">
          {notice && <Alert type="success">{notice}</Alert>}
          {resent && <Alert type="success">Your application has been sent in again. The office will check it.</Alert>}
          {withdrawn && <Alert type="success">The application was withdrawn.</Alert>}

          {returned && (
            <section className="rounded-xl border border-warning-700/60 bg-warning-950/30 p-5">
              <h3 className="text-base font-semibold text-white">
                {app.SubStatus === 'Missing Documents'
                  ? 'Please add some documents'
                  : app.SubStatus === 'Document Discrepancy'
                    ? 'There is a problem with a document'
                    : app.SubStatus === 'Clarification Requested'
                      ? 'The office has a question'
                      : 'The office sent this back to you'}
              </h3>
              {app.Remarks && <p className="mt-2 text-sm text-slate-200">“{app.Remarks}”</p>}
              {Array.isArray(app.MissingDocs) && app.MissingDocs.length > 0 && (
                <div className="mt-3">
                  <p className="text-xs font-medium text-warning-300">Documents to upload again:</p>
                  <ul className="mt-1 flex flex-col gap-1 text-sm text-slate-200">
                    {app.MissingDocs.map((d) => {
                      const done = !needs.waitingDocs.includes(d);
                      return (
                        <li key={d} className="flex items-center gap-2">
                          {done
                            ? <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-success-400" aria-hidden="true" />
                            : <Circle className="w-4 h-4 flex-shrink-0 text-slate-500" aria-hidden="true" />}
                          <span>{d}</span>
                          <span className="text-xs text-slate-500">{done ? 'uploaded' : 'not yet'}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
              {/* The kind of problem, in plain words; the office's note is already shown above */}
              {app.SubStatus === 'Document Discrepancy' && PROBLEM_WORDS[app.Discrepancy?.Type] && (
                <p className="mt-2 text-sm font-medium text-warning-200">{PROBLEM_WORDS[app.Discrepancy.Type]}</p>
              )}
              <p className="mt-2 text-sm text-slate-400">
                Fix what is asked, in your answers or in the documents below, then send the application in again.
                {[2, 3].includes(app.ReturnToStep) && ' If you add a document or change an answer, the office checks it again from the start; if you only answer here, it goes straight back to the person who asked.'}
              </p>
              <div className="mt-3">
                <label htmlFor="clarification" className="block text-xs font-medium text-slate-300 mb-1">
                  {app.SubStatus === 'Clarification Requested' ? 'Your answer to the office' : 'Your explanation, or a note for the office'}
                  {' '}
                  <span className="text-slate-500">
                    {needs.explain === 'required'
                      ? (app.SubStatus === 'Clarification Requested' ? '(needed)' : '(needed unless you upload a corrected document)')
                      : '(optional)'}
                  </span>
                </label>
                <textarea
                  id="clarification"
                  rows={2}
                  maxLength={1000}
                  value={clarification}
                  onChange={(e) => setClarification(e.target.value)}
                  placeholder={app.SubStatus === 'Clarification Requested' ? 'Write your answer here' : app.SubStatus === 'Document Discrepancy' ? 'For example: the certificate shows the yearly income, the form asked for the monthly income' : 'Anything the office should know (optional)'}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-brand-400"
                />
              </div>
              {resendError && <p role="alert" className="mt-3 text-sm text-danger-400">{resendError}</p>}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button variant="primary" onClick={handleResubmit} isLoading={resending} disabled={!docsComplete || Boolean(needs.message)}>
                  Send the application in again
                </Button>
                <Button variant="secondary" onClick={() => onEditAnswers?.(app)}>
                  Change my answers
                </Button>
                {!docsComplete
                  ? <span className="text-sm text-slate-400">Add every document first.</span>
                  : needs.message && <span className="text-sm text-slate-400">{needs.message}</span>}
              </div>
            </section>
          )}

          {(app.CommitteeRemarks || app.TrusteeRemarks) && status !== 'rejected' && (
            <section className="rounded-xl glass-panel p-5 flex flex-col gap-2">
              <h3 className="text-sm font-semibold text-white">Reviewer remarks</h3>
              {app.CommitteeRemarks && (
                <p className="text-sm text-slate-300"><span className="font-medium text-slate-200">Committee:</span> {app.CommitteeRemarks}</p>
              )}
              {app.TrusteeRemarks && (
                <p className="text-sm text-slate-300"><span className="font-medium text-slate-200">Trustee:</span> {app.TrusteeRemarks}</p>
              )}
            </section>
          )}

          {withOffice && (
            <p className="flex items-start gap-2 rounded-lg border border-slate-800 px-4 py-3 text-sm text-slate-400">
              <Lock className="w-4 h-4 mt-0.5 flex-shrink-0 text-slate-500" strokeWidth={1.75} aria-hidden="true" />
              <span><span className="font-medium text-slate-200">Sent to the office.</span> It cannot be changed now. If the office needs something fixed, it will send it back to you here.</span>
            </p>
          )}

          {status === 'rejected' && (
            <section className="rounded-xl border border-danger-800/50 bg-danger-950/30 p-5">
              <h3 className="text-base font-semibold text-white">
                {isCommitteeRole(app.RejectedByRole)
                  ? 'Not approved by the Committee'
                  : isTrusteeRole(app.RejectedByRole)
                    ? 'Not approved by the Trustee'
                    : 'Not approved'}
              </h3>
              {app.Remarks && <p className="mt-2 text-sm text-slate-200">Reason: “{app.Remarks}”</p>}
              {app.CommitteeRemarks && isTrusteeRole(app.RejectedByRole) && (
                <p className="mt-2 text-xs text-slate-400">The Committee&apos;s note: “{app.CommitteeRemarks}”</p>
              )}
              <p className="mt-2 text-sm text-slate-400">If your situation changes, you can start a new application.</p>
            </section>
          )}

          {status === 'withdrawn' && (
            <p className="rounded-lg border border-slate-800 px-4 py-3 text-sm text-slate-400">
              <span className="font-medium text-slate-200">You withdrew this application.</span> It cannot be reopened. To apply again, start a new application.
            </p>
          )}

          <ServerDocuments
            appId={app.AppID}
            checklist={docs.checklist}
            documents={docs.documents}
            canChange={docs.canChange}
            onChanged={(update) => setDocs((prev) => ({ ...prev, documents: update(prev.documents) }))}
          />

          {(answerRows(app.Details?.answers).length > 0 || app.Details?.answers?.reason) && (
            <section className="rounded-xl glass-panel p-5">
              <h3 className="text-base font-semibold text-white">Your answers</h3>
              <p className="mt-1 text-sm text-slate-400">What you sent with this application. The office does not see your income.</p>
              <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-sm">
                {answerRows(app.Details?.answers).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs text-slate-500">{label}</dt>
                    <dd className="text-slate-200 break-words">{value}</dd>
                  </div>
                ))}
                {app.Details?.answers?.reason && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-slate-500">How this scholarship will help</dt>
                    <dd className="text-slate-200 whitespace-pre-line break-words">{app.Details.answers.reason}</dd>
                  </div>
                )}
              </dl>
            </section>
          )}
        </div>

        {/* About it: the facts, the money, who did what */}
        <aside className="min-w-0 flex flex-col gap-6" aria-label="About this application">
          <section className={side}>
            <h3 className="text-sm font-semibold text-white">Details</h3>
            <dl className="mt-3 flex flex-col gap-3 text-sm">
              {details.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-xs text-slate-500">{label}</dt>
                  <dd className="text-slate-200 break-words">{value}</dd>
                </div>
              ))}
            </dl>
          </section>

          {(app.Payments || []).length > 0 && (
            <section className={side}>
              <h3 className="text-sm font-semibold text-white">Payments</h3>
              <ul className="mt-3 divide-y divide-slate-800">
                {app.Payments.map((p) => (
                  <li key={p.PaymentID} className="py-3 first:pt-0 last:pb-0 text-sm">
                    <span className="block text-base font-semibold text-white tabular-nums">{formatAmount(p.Amount)}</span>
                    <span className="block text-slate-400">{formatDate(p.PaidOn)} · {p.Method} · paid to {p.PaidTo}</span>
                    <span className="block text-xs text-slate-500">Reference <span className="font-mono">{p.Reference}</span></span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {(app.History || []).length > 0 && (
            <section className={side}>
              <h3 className="text-sm font-semibold text-white">What has happened</h3>
              <p className="mt-0.5 text-xs text-slate-500">Choose a name to see who they are and what they decided for your family.</p>
              <ol className="mt-3 flex flex-col gap-3 text-sm">
                {[...app.History].reverse().map((h, i) => (
                  <li key={`${h.At}-${i}`}>
                    <span className="block text-xs text-slate-500 tabular-nums">{formatDate(h.At)}</span>
                    <span className="block text-slate-200">
                      <Actor h={h} onOpenPerson={onOpenPerson} /> {eventPhrase(h)}
                    </span>
                    {h.Comment && <span className="block text-slate-400">“{h.Comment}”</span>}
                  </li>
                ))}
              </ol>
            </section>
          )}

          {canWithdraw(app) && (
            <section className="px-1">
              <h3 className="text-sm font-medium text-slate-300">No longer needed?</h3>
              <p className="mt-0.5 text-xs text-slate-500">Withdrawing cannot be undone, but you can always start a new application.</p>
              <Button size="sm" variant="ghost" icon={Trash2} className="mt-2 -ml-3" onClick={() => { setWithdrawError(null); setConfirmingWithdraw(true); }}>
                Withdraw application
              </Button>
            </section>
          )}
        </aside>
      </div>

      {confirmingWithdraw && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="withdraw-title" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 animate-fade-in">
          <div className="glass-panel rounded-xl p-6 max-w-sm w-full flex flex-col gap-4 shadow-raised">
            <h3 id="withdraw-title" className="text-base font-semibold text-white">Withdraw this application?</h3>
            <p className="text-sm text-slate-300">The office will stop working on it. This cannot be undone.</p>
            <div>
              <label htmlFor="withdraw-reason" className="block text-sm font-medium text-slate-200 mb-1.5">
                Why? <span className="font-normal text-slate-500">(optional)</span>
              </label>
              <textarea
                id="withdraw-reason"
                rows={2}
                maxLength={300}
                value={withdrawReason}
                onChange={(e) => setWithdrawReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-base sm:text-sm text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40"
              />
            </div>
            {withdrawError && <p role="alert" className="text-sm text-danger-400">{withdrawError}</p>}
            <div className="flex items-center justify-end gap-3">
              <Button autoFocus variant="secondary" size="sm" onClick={() => setConfirmingWithdraw(false)} disabled={withdrawing}>Keep it</Button>
              <Button variant="danger" size="sm" onClick={handleWithdraw} isLoading={withdrawing}>Withdraw</Button>
            </div>
          </div>
        </div>
      )}
    </FormPage>
  );
}
