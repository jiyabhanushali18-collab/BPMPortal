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
  if (s === 'approved' || s === 'disbursed') return 'approved';
  if (s === 'rejected') return 'rejected';
  if (s.includes('returned')) return 'returned';
  if (s.includes('review') || s.includes('progress')) return 'review';
  return 'submitted';
}

export function statusVariant(status) {
  return { approved: 'success', rejected: 'danger', returned: 'warning', review: 'warning', submitted: 'brand' }[normalizeStatus(status)];
}

export function statusLabel(status) {
  return { approved: 'Approved', rejected: 'Not approved', returned: 'Returned for corrections', review: 'In review', submitted: 'Submitted' }[normalizeStatus(status)];
}

/** 1-based current step, clamped to the workflow. An approved application waits at the last step, for payment. */
export function currentStepOf(app) {
  return Math.min(Math.max(Number(app.CurrentStep) || 1, 1), WORKFLOW_STEPS.length);
}

export function progressMessage(app) {
  const status = normalizeStatus(app.Status);
  if (status === 'approved') return 'Approved. Payment is being arranged.';
  if (status === 'rejected') return 'Not approved';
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
