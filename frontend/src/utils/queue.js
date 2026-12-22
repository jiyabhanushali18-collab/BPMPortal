// src/utils/queue.js — How the staff work queue is grouped, filtered and sorted

import { formatDate } from './applications';
import { i18nT } from '../i18n';
import { isCommitteeRole, isTrusteeRole } from './roles';

// "2 hours ago", "yesterday", "3 days ago"
export function timeAgo(date) {
  const minutes = Math.floor((Date.now() - new Date(date).getTime()) / 60000);
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return i18nT('just now');
  if (minutes < 60) return i18nT('{{count}} min ago', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return i18nT(hours === 1 ? '{{count}} hour ago' : '{{count}} hours ago', { count: hours });
  const days = Math.floor(hours / 24);
  if (days === 1) return i18nT('yesterday');
  if (days < 30) return i18nT('{{count}} days ago', { count: days });
  return formatDate(date);
}

// Where a document check stands, for the Verifier: ready to pass on, still missing documents, or documents to check
export function documentState(app) {
  const required = app.DocsRequired || 0;
  if ((app.DocsUploaded || 0) < required) return 'missing';
  if ((app.DocsAccepted || 0) >= required) return 'ready';
  return 'tocheck';
}

const waitingDays = (a) => a.WaitingDays || 0;
const amount = (a) => Number(a.AmountRequested) || 0;
const completeness = (a) => ((a.DocsRequired || 0) > 0 ? (a.DocsAccepted || 0) / a.DocsRequired : 1);

export const SORTS = [
  { id: 'oldest', label: 'Waiting longest first', compare: (a, b) => waitingDays(b) - waitingDays(a) || amount(b) - amount(a) },
  { id: 'newest', label: 'Newest first', compare: (a, b) => waitingDays(a) - waitingDays(b) },
  { id: 'high', label: 'Largest amount first', compare: (a, b) => amount(b) - amount(a) },
  { id: 'low', label: 'Smallest amount first', compare: (a, b) => amount(a) - amount(b) },
  { id: 'ready', label: 'Closest to done first', compare: (a, b) => completeness(b) - completeness(a) || waitingDays(b) - waitingDays(a), roles: ['Verifier'] },
  { id: 'least', label: 'Least done first', compare: (a, b) => completeness(a) - completeness(b) || waitingDays(b) - waitingDays(a), roles: ['Verifier'] },
];

export const sortsFor = (role) => SORTS.filter((s) => !s.roles || s.roles.includes(role));

export function sortApplications(list, sortId) {
  const sort = SORTS.find((s) => s.id === sortId) || SORTS[0];
  return [...list].sort(sort.compare);
}

// The groups each role can narrow the list to
export function filtersFor(role) {
  if (role === 'Verifier') {
    return [
      { id: 'all', label: 'All', test: () => true },
      { id: 'ready', label: 'Ready to pass on', test: (a) => documentState(a) === 'ready' },
      { id: 'tocheck', label: 'Documents to check', test: (a) => documentState(a) === 'tocheck' },
      { id: 'missing', label: 'Documents missing', test: (a) => documentState(a) === 'missing' },
    ];
  }
  if (isCommitteeRole(role)) {
    return [
      { id: 'all', label: 'All', test: () => true },
      { id: 'meets', label: 'Meets the rules', test: (a) => Boolean(a.Eligibility?.eligible) },
      { id: 'may-not', label: 'May not meet the rules', test: (a) => !a.Eligibility?.eligible },
    ];
  }
  if (isTrusteeRole(role)) {
    return [
      { id: 'all', label: 'All', test: () => true },
      { id: 'approval', label: 'Needs your approval', test: (a) => a.Status !== 'Approved' },
      { id: 'payment', label: 'Waiting for payment', test: (a) => a.Status === 'Approved' },
    ];
  }
  return [
    { id: 'all', label: 'All', test: () => true },
    { id: 'step1', label: 'Document check', test: (a) => a.CurrentStep === 1 },
    { id: 'step2', label: 'Committee review', test: (a) => a.CurrentStep === 2 },
    { id: 'step3', label: 'Financial approval', test: (a) => a.CurrentStep === 3 },
    { id: 'step4', label: 'Disbursement', test: (a) => a.CurrentStep === 4 },
  ];
}
