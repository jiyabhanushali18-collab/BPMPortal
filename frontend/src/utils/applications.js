// src/utils/applications.js — Application status helpers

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
  return { paid: 'success', approved: 'success', rejected: 'danger', withdrawn: 'default', returned: 'warning', review: 'warning', submitted: 'brand' }[normalizeStatus(status)];
}

export function statusLabel(status) {
  return { paid: 'Paid', approved: 'Approved', rejected: 'Not approved', withdrawn: 'Withdrawn', returned: 'Returned for corrections', review: 'In review', submitted: 'Submitted' }[normalizeStatus(status)];
}

/** 1-based current step, clamped to the workflow. An approved application waits at the last step, for payment. */
export function currentStepOf(app) {
  return Math.min(Math.max(Number(app.CurrentStep) || 1, 1), WORKFLOW_STEPS.length);
}

export function progressMessage(app) {
  const status = normalizeStatus(app.Status);
  if (status === 'paid') return 'Paid in full.';
  if (status === 'approved') {
    return Number(app.PaidAmount) > 0
      ? `Approved. ${formatAmount(app.PaidAmount)} of ${formatAmount(app.ApprovedAmount)} has been paid so far.`
      : 'Approved. Payment is being arranged.';
  }
  if (status === 'rejected') return 'Not approved';
  if (status === 'withdrawn') return 'You withdrew this application.';
  if (status === 'returned') return 'Sent back by the office. Please fix what it asks.';
  return STEP_MESSAGES[currentStepOf(app) - 1];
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

/** Needs attention first, then the newest. */
export function sortApplications(applications) {
  const rank = (a) => (filterOf(a) === 'attention' ? 0 : 1);
  return [...applications].sort(
    (a, b) => rank(a) - rank(b) || new Date(b.SubmittedDate || 0) - new Date(a.SubmittedDate || 0)
  );
}

/** The amount to show: what was approved once it is approved (and what was asked, if that differs), otherwise what was asked. */
export function amountOf(app) {
  const asked = formatAmount(app.AmountRequested);
  const status = normalizeStatus(app.Status);
  if ((status === 'approved' || status === 'paid') && Number(app.ApprovedAmount) > 0) {
    const approved = formatAmount(app.ApprovedAmount);
    const word = status === 'paid' ? 'paid' : 'approved';
    return {
      main: approved,
      note: Number(app.ApprovedAmount) === Number(app.AmountRequested) ? word : `${word} of ${asked} asked`,
    };
  }
  return { main: asked, note: 'asked' };
}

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
