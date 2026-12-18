// src/utils/applications.js — Application status helpers

// The four stages families see, named as in the spec (§6.3) and on the server
export const WORKFLOW_STEPS = ['Document check', 'Committee review', 'Financial approval', 'Disbursement'];

const STEP_MESSAGES = [
  'Documents are being checked',
  'With the committee for review',
  'Waiting for financial approval',
  'Payment is being arranged',
];

export function normalizeStatus(status) {
  const s = (status || '').toLowerCase();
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
  if (normal === 'review' && Number(step) === 2) return 'Committee review';
  if (normal === 'review' && Number(step) === 3) return 'Awaiting final approval';
  return { paid: 'Paid', approved: 'Approved', rejected: 'Not approved', withdrawn: 'Withdrawn', returned: 'Returned for corrections', review: 'In review', submitted: 'Submitted' }[normal];
}

/** 1-based current step, clamped to the workflow. An approved application waits at the last step, for payment. */
export function currentStepOf(app) {
  return Math.min(Math.max(Number(app.CurrentStep) || 1, 1), WORKFLOW_STEPS.length);
}

export function progressMessage(app) {
  const status = normalizeStatus(app.Status);
  const sub = app.SubStatus || '';
  if (status === 'paid') return 'Paid in full.';
  if (status === 'approved') {
    if (Number(app.PaidAmount) > 0) {
      return `Approved. ${formatAmount(app.PaidAmount)} of ${formatAmount(app.ApprovedAmount)} has been paid so far.`;
    }
    return `Congratulations! Your ${isLoanApp(app) ? 'loan' : 'scholarship'} application has been approved.`;
  }
  if (status === 'rejected') {
    if (app.RejectedByRole === 'Committee') return 'Your application has not been approved by the Committee Member. Please review the rejection remarks for further details.';
    if (app.RejectedByRole === 'Trustee') return 'Your application has not been approved by the Trustee. Please review the rejection remarks for further details.';
    return 'Not approved. If you have questions, please contact the office.';
  }
  if (status === 'withdrawn') return 'You withdrew this application.';
  if (status === 'returned') {
    if (sub === 'Missing Documents') return 'Your application is incomplete. Please upload the missing documents.';
    if (sub === 'Document Discrepancy') return 'A discrepancy was identified in your submitted documents. Please review the remarks and provide clarification.';
    if (sub === 'Clarification Requested') return 'Your application requires additional information before it can be reconsidered.';
    return 'Sent back by the office. Please fix what it asks.';
  }
  const step = currentStepOf(app);
  if (step === 2) return 'Your application is currently under review by the Committee Member.';
  if (step === 3) {
    if (app.RevisionConsentStatus === 'Pending') return 'The Trustee has proposed a revised amount. Please review and respond below.';
    return 'Your application has been forwarded to the Trustee for final review.';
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
export const canWithdraw = (app) => ['submitted', 'review', 'returned'].includes(normalizeStatus(app.Status));

/** What was done, in plain words, without saying who did it (the page puts the name in front). */
export function eventPhrase(h) {
  const amount = h.Amount ? ` for ${formatAmount(h.Amount)}` : '';
  switch (h.Action) {
    case 'submitted': return 'sent in the application';
    case 'sent in again': return 'sent the application in again';
    case 'withdrawn': return 'withdrew the application';
    case 'sent back': return 'sent it back to you';
    case 'documents requested': return 'requested additional documents';
    case 'discrepancy found': return 'reported a document discrepancy';
    case 'clarification requested': return 'requested clarification';
    case 'returned to committee': return 'returned it to the Committee Member';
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
