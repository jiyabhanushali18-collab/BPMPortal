// src/utils/applications.js — Application status helpers

import { isCommitteeRole, isTrusteeRole } from './roles';

// The four stages families see, named as in the spec (§6.3) and on the server
export const WORKFLOW_STEPS = ['Document check', 'Committee review', 'Financial approval', 'Disbursement'];
export const V2_WORKFLOW_STEPS = ['Document check', 'Education Committee review', 'Education Trustee review', 'Account Committee review', 'Account Trustee final approval'];
export const workflowStepsFor = (app) => Number(app?.WorkflowVersion) === 2 ? V2_WORKFLOW_STEPS : WORKFLOW_STEPS;

const STEP_MESSAGES = [
  'Documents are being checked',
  'With the committee for review',
  'Waiting for financial approval',
  'Payment is being arranged',
];

export function normalizeStatus(status) {
  const s = (status || '').toLowerCase();
  if (s === 'loan approved' || s === 'loan sanctioned') return 'approved';
  if (s === 'bank details submitted') return 'review';
  if (s === 'bank details returned' || s === 'bank details rejected') return 'review';
  if (s === 'paid') return 'paid';
  if (s === 'approved' || s === 'disbursed') return 'approved';
  if (s === 'rejected') return 'rejected';
  if (s === 'withdrawn') return 'withdrawn';
  if (s.includes('returned')) return 'returned';
  if (s.includes('review') || s.includes('progress')) return 'review';
  return 'submitted';
}

export function statusVariant(status) {
  return { paid: 'success', approved: 'success', rejected: 'danger', withdrawn: 'default', returned: 'warning', review: 'info', submitted: 'brand' }[normalizeStatus(status)];
}

// The status in the spec's words (§6.1). "In Review" is told apart by its step, when the step is known.
export function statusLabel(status, step) {
  const normal = normalizeStatus(status);
  if (status === 'Loan Approved') return 'Loan approved · bank details needed';
  if (status === 'Bank Details Submitted') return 'Bank details awaiting verification';
  if (status === 'Bank Details Returned') return 'Bank details need correction';
  if (status === 'Bank Details Rejected') return 'Bank details rejected';
  if (status === 'Loan Sanctioned') return 'Loan Sanctioned';
  if (normal === 'review' && Number(step) === 2) return 'Committee review';
  if (normal === 'review' && Number(step) === 3) return 'Awaiting final approval';
  return { paid: 'Paid', approved: 'Approved', rejected: 'Not approved', withdrawn: 'Withdrawn', returned: 'Returned for corrections', review: 'In review', submitted: 'Submitted' }[normal];
}

/** 1-based current step, clamped to the workflow. An approved application waits at the last step, for payment. */
export function currentStepOf(app) {
  return Math.min(Math.max(Number(app.CurrentStep) || 1, 1), workflowStepsFor(app).length);
}
export const stageNameOf = (app) => workflowStepsFor(app)[currentStepOf(app) - 1];

export function progressMessage(app) {
  const status = normalizeStatus(app.Status);
  if (app.Status === 'Loan Approved') return 'Your loan has final application approval. Submit bank details for Account Trustee verification; it is not sanctioned yet.';
  if (app.Status === 'Bank Details Submitted') return 'Your bank details and repayment start date are awaiting Account Trustee verification.';
  if (app.Status === 'Bank Details Returned') return 'The Account Trustee returned your bank details for correction. Review the note in Loan disbursement and submit them again.';
  if (app.Status === 'Bank Details Rejected') return 'The submitted bank details were not accepted. Contact the Mandal office for help.';
  if (app.Status === 'Loan Sanctioned') return 'Your loan is sanctioned. No funds transfer or repayment completion has been recorded.';
  const sub = app.SubStatus || '';
  if (status === 'paid') return 'Paid in full.';
  if (status === 'approved') {
    if (Number(app.PaidAmount) > 0) {
      return `Approved. ${formatAmount(app.PaidAmount)} of ${formatAmount(app.ApprovedAmount)} has been paid so far.`;
    }
    return 'Approved. Payment is being arranged.';
  }
  if (status === 'rejected') {
    if (isCommitteeRole(app.RejectedByRole)) return 'Not approved by the Committee. The reason is below.';
    if (isTrusteeRole(app.RejectedByRole)) return 'Not approved by the Trustee. The reason is below.';
    return 'Not approved. If you have questions, please contact the office.';
  }
  if (status === 'withdrawn') return 'You withdrew this application.';
  if (status === 'returned') {
    if (sub === 'Missing Documents') return 'Sent back by the office. Please add the documents listed below, then send it in again.';
    if (sub === 'Document Discrepancy') return 'Sent back by the office. There is a problem with a document: please read the note below.';
    if (sub === 'Clarification Requested') return 'Sent back by the office with a question. Please answer it below, then send it in again.';
    return 'Sent back by the office. Please fix what it asks.';
  }
  const step = currentStepOf(app);
  if (step === 2) return 'The Committee is looking at it.';
  if (step === 3) {
    return 'With the Trustee for the final decision.';
  }
  return STEP_MESSAGES[step - 1];
}

export function formatAmount(amount) {
  const n = parseFloat(amount);
  return Number.isFinite(n) ? `₹${n.toLocaleString('en-IN')}` : null;
}

export function formatDate(date) {
  const d = new Date(date);
  return isNaN(d.getTime())
    ? null
    : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(d);
}

/** Groups for the filter on the Applications page. */
export const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'attention', label: 'Needs attention' },
  { id: 'progress', label: 'In progress' },
  { id: 'approved', label: 'Approved' },
  { id: 'closed', label: 'Closed' },
];

export function filterOf(app) {
  const status = normalizeStatus(app.Status);
  if (status === 'returned') return 'attention';
  if (status === 'approved') return 'approved';
  if (status === 'paid' || status === 'rejected' || status === 'withdrawn') return 'closed';
  return 'progress';
}

/** Needs attention first, then the ones still moving, then the finished ones; the newest first within each. */
export function sortApplications(applications) {
  const rank = (a) => ({ attention: 0, closed: 2 }[filterOf(a)] ?? 1);
  return [...applications].sort(
    (a, b) => rank(a) - rank(b) || new Date(b.SubmittedDate || 0) - new Date(a.SubmittedDate || 0)
  );
}

/** The figure to show the family: only the approved amount, and only once the application is approved or paid. Nothing before that. */
export function amountOf(app) {
  const status = normalizeStatus(app.Status);
  if ((status === 'approved' || status === 'paid') && Number(app.ApprovedAmount) > 0) {
    return { main: formatAmount(app.ApprovedAmount), note: status === 'paid' ? 'approved and paid' : 'approved' };
  }
  return { main: null, note: '' };
}

/**
 * What the saved amount (AmountRequested) is, for staff. A family never names an amount for a scholarship (spec §5.3):
 * it is the costs still to cover. Only a loan is an amount the family chose, the amount to borrow.
 */
export const isLoanApp = (app) => app.Category === 'Education Loan';
export const neededLabel = (app) => (isLoanApp(app) ? 'To borrow' : 'Costs still to cover');

/** Can the family still withdraw it? Only before a decision. */
export const canWithdraw = (app) => !['Loan Approved', 'Bank Details Submitted', 'Bank Details Returned', 'Bank Details Rejected', 'Loan Sanctioned'].includes(app.Status)
  && ['submitted', 'review', 'returned'].includes(normalizeStatus(app.Status));

// What the family still has to do before sending a sent-back application in again, by what the office asked for, counted
// from when it was sent back (the server checks the same: backend/routes/applications.js, stillToDo; owner, 19 Dec 2026).
// Returns { message: '' when ready, waitingDocs: the asked-for documents not uploaded again yet, explain: 'required' or '' }.
export const MIN_EXPLANATION = 10;
export function resendNeeds(app, docs, explanation) {
  const entry = [...(app.History || [])].reverse().find((h) => h.To === 'Returned for corrections' && h.ByRole !== 'Family');
  const since = entry?.At ? new Date(entry.At).getTime() : 0;
  const fresh = (docs.documents || []).filter((d) => d.UploadedAt && new Date(d.UploadedAt).getTime() > since);
  const explained = explanation.trim().length >= MIN_EXPLANATION;
  const uploadable = new Set((docs.checklist || []).filter((c) => !c.inPerson && !c.handIn).map((c) => c.name));
  const waitingDocs = app.SubStatus === 'Missing Documents'
    ? (app.MissingDocs || []).filter((name) => uploadable.has(name) && !fresh.some((d) => d.DocType === name))
    : [];
  if (waitingDocs.length > 0) {
    return { message: `Upload ${waitingDocs.join(', ')} again first.`, waitingDocs, explain: '' };
  }
  if (app.SubStatus === 'Document Discrepancy') {
    return { message: fresh.length === 0 && !explained ? 'Upload a corrected document, or explain the problem in a few words, first.' : '', waitingDocs, explain: fresh.length === 0 ? 'required' : '' };
  }
  if (app.SubStatus === 'Clarification Requested') {
    return { message: explained ? '' : 'Answer the office’s question in a few words first.', waitingDocs, explain: 'required' };
  }
  return { message: '', waitingDocs, explain: '' };
}

/** What was done, in plain words, without saying who did it (the page puts the name in front). */
export function eventPhrase(h) {
  const amount = h.Amount ? ` for ${formatAmount(h.Amount)}` : '';
  switch (h.Action) {
    case 'submitted': return 'sent in the application';
    case 'sent in again': return 'sent the application in again';
    case 'withdrawn': return 'withdrew the application';
    case 'sent back': return 'sent it back to you';
    case 'documents requested': return 'asked you for more documents';
    case 'discrepancy found': return 'found a problem with a document';
    case 'clarification requested': return 'asked you a question';
    case 'returned to committee': return 'sent it back to the Committee';
    case 'amount revised': return `proposed a revised amount${h.NewAmount ? ` (${formatAmount(h.NewAmount)})` : ''}`;
    case 'revision accepted': return 'accepted the revised amount';
    case 'revision declined': return 'declined the revised amount';
    case 'not approved': return 'did not approve it';
    case 'approved':
      if (h.Stage === 'Document check') return 'checked the documents and passed it to the committee';
      if (h.Stage === 'Committee review') return `approved it${amount}`;
      if (h.Stage === 'Financial approval') return `gave final approval${amount}`;
      return `approved it${amount}`;
    case 'paid': return `paid${amount} and finished paying it`;
    case 'part paid': return `paid${amount}, part of the amount`;
    default: return h.Action;
  }
}
