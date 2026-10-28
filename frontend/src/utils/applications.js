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
  if (s.includes('review') || s.includes('progress')) return 'review';
  return 'submitted';
}

export function statusVariant(status) {
  return { approved: 'success', rejected: 'danger', review: 'warning', submitted: 'brand' }[normalizeStatus(status)];
}

export function statusLabel(status) {
  return { approved: 'Approved', rejected: 'Not approved', review: 'In review', submitted: 'Submitted' }[normalizeStatus(status)];
}

/** 1-based current step, clamped to the workflow; approved apps count as fully complete. */
export function currentStepOf(app) {
  if (normalizeStatus(app.Status) === 'approved') return WORKFLOW_STEPS.length + 1;
  return Math.min(Math.max(Number(app.CurrentStep) || 1, 1), WORKFLOW_STEPS.length);
}

export function progressMessage(app) {
  const status = normalizeStatus(app.Status);
  if (status === 'approved') return 'Approved';
  if (status === 'rejected') return 'Not approved';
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
