// src/services/staffService.js — The staff side and the Administrator screens

import { apiRequest, apiBlob } from './api';

// How many applications are waiting for the signed-in role
export async function fetchSummary() {
  return apiRequest('/api/officer/summary');
}

// Families (Verifier and Administrator). params: status ('Pending', 'Accepted', 'Not accepted'), q, page, limit
export async function fetchFamilies(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return apiRequest(`/api/officer/families${query ? `?${query}` : ''}`);
}

// One family in full (recorded in the activity log)
export async function fetchFamily(familyId) {
  return apiRequest(`/api/officer/families/${encodeURIComponent(familyId)}`);
}

// The Verifier checked that a person here and one in another family are not the same person (spec R17)
export async function markNotSame(personId, otherId) {
  return apiRequest(`/api/officer/people/${personId}/not-same`, { method: 'POST', body: JSON.stringify({ otherId }) });
}

// The Verifier found they are the same person, and chose the entry (`keep`) in the family they belong to (spec §4.1)
export async function markSame(personId, otherId, keep) {
  return apiRequest(`/api/officer/people/${personId}/same`, { method: 'POST', body: JSON.stringify({ otherId, keep }) });
}

// The Verifier corrects a person's details on the call, while the family waits (spec §4.5)
export async function correctPerson(familyId, personId, body) {
  return apiRequest(`/api/officer/families/${encodeURIComponent(familyId)}/people/${personId}/correction`, { method: 'PUT', body: JSON.stringify(body) });
}

// The Verifier corrects the household's own details (address, business, number of people; spec §4.5)
export async function correctHousehold(familyId, body) {
  return apiRequest(`/api/officer/families/${encodeURIComponent(familyId)}/household/correction`, { method: 'PUT', body: JSON.stringify(body) });
}

// Undo what a Verifier decided about two people, for example after a mistake (spec §4.1)
export async function undoSameCheck(personId, otherId) {
  return apiRequest(`/api/officer/people/${personId}/undo-check`, { method: 'POST', body: JSON.stringify({ otherId }) });
}

export async function decideHousehold(familyId, decision, reason = '') {
  return apiRequest(`/api/officer/households/${encodeURIComponent(familyId)}/decision`, {
    method: 'POST',
    body: JSON.stringify({ decision, reason }),
  });
}

// Accepted families whose changes to checked details wait for a Verifier (spec R73)
export async function fetchHouseholdChanges() {
  const data = await apiRequest('/api/officer/household-changes');
  return { families: data.families || [], canDecide: !!data.canDecide };
}

export async function decideHouseholdChanges(familyId, decision, version, reason = '') {
  return apiRequest(`/api/officer/household-changes/${encodeURIComponent(familyId)}/decision`, {
    method: 'POST',
    body: JSON.stringify({ decision, version, reason }),
  });
}

// Record a payment on an approved application (Trustee / Treasurer only)
export async function recordPayment(appId, body) {
  return apiRequest(`/api/officer/applications/${appId}/payments`, { method: 'POST', body: JSON.stringify(body) });
}

// Totals only: households, people, applications and money
export async function fetchOverview() {
  return apiRequest('/api/officer/overview');
}

// The applications at this role's stage, and how many the signed-in person holds out of how many they may
export async function fetchQueue() {
  const data = await apiRequest('/api/officer/queue');
  return { applications: data.applications || [], held: data.held || 0, maxHeld: data.maxHeld || 0 };
}

export async function fetchLoanDisbursements() {
  const data = await apiRequest('/api/officer/loan-disbursements');
  return data.applications || [];
}

// The full number for one loan, asked for only when the Account Trustee wants it: the list carries the last four digits
export async function fetchLoanAccountNumber(appId) {
  const data = await apiRequest(`/api/officer/loan-disbursements/${appId}/account-number`);
  return data.AccountNumber;
}

export async function decideLoanDisbursement(appId, action, comment = '') {
  return apiRequest(`/api/officer/loan-disbursements/${appId}/decision`, { method: 'POST', body: JSON.stringify({ action, comment }) });
}

export async function recordLoanTransfer(appId, transfer) {
  if (transfer.receipt) {
    const form = new FormData();
    Object.entries(transfer).forEach(([key, value]) => { if (key !== 'receipt' && value !== undefined) form.append(key, value); });
    form.append('receipt', transfer.receipt, transfer.receipt.name);
    return apiRequest(`/api/officer/loan-disbursements/${appId}/transfers`, { method: 'POST', body: form, timeout: 60000 });
  }
  return apiRequest(`/api/officer/loan-disbursements/${appId}/transfers`, { method: 'POST', body: JSON.stringify(transfer) });
}

export async function retryLoanEmail(appId, kind) {
  return apiRequest(`/api/officer/applications/${appId}/loan-email/retry`, { method: 'POST', body: JSON.stringify({ kind }) });
}

// One application as the signed-in staff member may see it
export async function fetchStaffApplication(appId) {
  return apiRequest(`/api/officer/applications/${appId}`);
}

// The team chat for all staff: the people in it, the messages, and sending one
export async function fetchTeam() {
  const data = await apiRequest('/api/officer/team');
  return data.team || [];
}

// Your own Busy or Away (spec R74), set from the menu on your picture in the top bar. Your current one comes with the top
// bar's regular check (fetchSummary → myStatus).
// choice: { kind: 'Busy', for: '1h' | '2h' | '4h' | 'today' }, { kind: 'Away', days: 1 | 3 | 7 },
// { kind: 'Away', until: 'YYYY-MM-DD' }, or { kind: null } to clear. The server works out when it ends.
export async function setMyStatus(choice) {
  const data = await apiRequest('/api/officer/status', { method: 'PUT', body: JSON.stringify(choice) });
  // The top bar shows it on your profile button, so it is told at once (useReviewSummary)
  window.dispatchEvent(new CustomEvent(STATUS_CHANGED, { detail: data.status || null }));
  return data;
}
export const STATUS_CHANGED = 'setu:status-changed';

// Reading the chat marks it as read for the signed-in staff member.
// No parameters: the latest messages. { after }: only what is newer (with { since } to learn what was hidden meanwhile).
// { before }: an older set, for "Load earlier messages".
export async function fetchChat(params = {}) {
  const query = new URLSearchParams(params).toString();
  return apiRequest(`/api/officer/chat${query ? `?${query}` : ''}`);
}

// Just the two counts for the badge on the Team tab
export async function fetchChatUnread() {
  return apiRequest('/api/officer/chat/unread');
}

// Report a message for private details; an Administrator can then remove it
export async function reportChatMessage(messageId) {
  return apiRequest(`/api/officer/chat/${messageId}/report`, { method: 'POST', body: JSON.stringify({}) });
}

export async function hideChatMessage(messageId) {
  return apiRequest(`/api/officer/chat/${messageId}/hide`, { method: 'POST', body: JSON.stringify({}) });
}

// body: { text, mentions } — mentions are the MemberIDs of the staff mentioned with @
export async function sendChat(body) {
  return apiRequest('/api/officer/chat', { method: 'POST', body: JSON.stringify(body) });
}

// Who works on an application: one person at a time (spec §7.1.2)
export async function takeApplication(appId) {
  return apiRequest(`/api/officer/applications/${appId}/take`, { method: 'POST', body: JSON.stringify({}) });
}

export async function handBack(appId) {
  return apiRequest(`/api/officer/applications/${appId}/release`, { method: 'POST', body: JSON.stringify({}) });
}

export async function passApplication(appId, memberId) {
  return apiRequest(`/api/officer/applications/${appId}/pass`, { method: 'POST', body: JSON.stringify({ memberId }) });
}

// Administrator only. memberId null puts it back on the shared list.
export async function reassignApplication(appId, memberId, reason) {
  return apiRequest(`/api/officer/applications/${appId}/assign`, { method: 'POST', body: JSON.stringify({ memberId, reason }) });
}

// action: 'approve', 'return' or 'reject'
export async function reviewApplication(appId, body) {
  return apiRequest(`/api/officer/applications/${appId}/review`, { method: 'POST', body: JSON.stringify(body) });
}

// status: 'Accepted' or 'Needs another look' (with a note)
export async function checkDocument(appId, docId, body) {
  return apiRequest(`/api/applications/${appId}/documents/${docId}`, { method: 'PATCH', body: JSON.stringify(body) });
}

// kind: 'staff' or 'family' (or empty for everyone). 10 a page.
// Gives { members, matching (how many match), counts: { staff, family }, page, pages }.
export async function fetchPeople(query = '', kind = '', page = 1) {
  const data = await apiRequest(`/api/admin/members?q=${encodeURIComponent(query)}${kind ? `&kind=${kind}` : ''}&page=${page}`);
  const members = data.members || [];
  return { members, matching: data.matching ?? members.length, counts: data.counts || null, page: data.page || 1, pages: data.pages || 1 };
}

// Rebuild or remove the test accounts (Administrator, development setup only; else "not found")
export async function fetchTestDataStatus() {
  return apiRequest('/api/admin/demo-seed');
}
export async function runTestData(action) {
  return apiRequest('/api/admin/demo-seed', { method: 'POST', body: JSON.stringify({ action }) });
}

export async function changeRole(memberId, role) {
  return apiRequest(`/api/admin/members/${memberId}/role`, { method: 'PUT', body: JSON.stringify({ role }) });
}

// What a staff member is called in the Mandal; families see it on their profile
export async function saveDesignation(memberId, designation) {
  return apiRequest(`/api/admin/members/${memberId}/designation`, { method: 'PUT', body: JSON.stringify({ designation }) });
}

export async function fetchSettings() {
  const data = await apiRequest('/api/admin/settings');
  return data.settings;
}

export async function saveSettings(settings) {
  return apiRequest('/api/admin/settings', { method: 'PUT', body: JSON.stringify(settings) });
}

// Administrator: families' requests about their data (spec P11 to P14)
export async function fetchPrivacyRequestsForAdmin(status = 'Open') {
  const data = await apiRequest(`/api/admin/requests?status=${encodeURIComponent(status)}`);
  return data.requests || [];
}

export async function decidePrivacyRequest(requestId, decision, reply = '') {
  return apiRequest(`/api/admin/requests/${requestId}/decision`, { method: 'POST', body: JSON.stringify({ decision, reply }) });
}

// Administrator: payments made, 10 or 25 at a time with totals. params: from, to, kind, method, page, limit
const paymentQuery = (params) => new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
export async function fetchAdminPayments(params = {}) {
  const q = paymentQuery(params);
  return apiRequest(`/api/admin/payments${q ? `?${q}` : ''}`);
}

// Administrator: a file Excel opens, of everything that matches the filters (each download is recorded in the activity log)
async function saveCsv(what, params = {}, path = `/api/admin/${what}/export`) {
  const q = paymentQuery({ ...params, page: '', limit: '', familyPage: '' });
  const blob = await apiBlob(`${path}${q ? `?${q}` : ''}`);
  saveBlob(blob, `bharapar-setu-${what}-${new Date().toLocaleDateString('en-CA')}.csv`); // today, YYYY-MM-DD, on this device
}
function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const downloadPayments = (params) => saveCsv('payments', params); // from, to, kind, method
export const downloadApplications = (params) => saveCsv('applications', params); // year, kind
export const downloadFamilies = (params) => saveCsv('families', params); // status
export const downloadHelperFamilies = (params) => saveCsv('helper-families', params); // status (spec §4.7)
// The whole database, locked with the password typed (spec P7). The password goes in the request body, never the address.
export async function downloadBackup(password) {
  const blob = await apiBlob('/api/admin/backup', { method: 'POST', body: JSON.stringify({ password }) });
  saveBlob(blob, `bharapar-setu-backup-${new Date().toLocaleDateString('en-CA')}.setubak`);
}
export const downloadActivity = (params) => saveCsv('activity', params); // action, by, from, to

// Overview (Trustee / Treasurer and Administrator): every application, a page at a time, with totals by family.
// params: q, kind, status, level, payment, from, to, page, limit, familyPage
export async function fetchEntries(params = {}) {
  const q = paymentQuery(params);
  return apiRequest(`/api/entries${q ? `?${q}` : ''}`);
}
// The same filters, as a file: every matching application, or each family's totals
export const downloadEntries = (params) => saveCsv('applications', params, '/api/entries/export');
export const downloadFamilyTotals = (params) => saveCsv('family-totals', params, '/api/entries/families/export');

// Overview: payments made, 10 a page
export async function fetchPaymentsPage(page = 1) {
  return apiRequest(`/api/officer/payments?page=${encodeURIComponent(page)}&limit=10`);
}

// Administrator: everyone with an account, 10 or 25 a page. params: q, role, status, sort, page, limit
export async function fetchUsers(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return apiRequest(`/api/admin/users${query ? `?${query}` : ''}`);
}

// Administrator: one account in full (recorded in the activity log)
export async function fetchUser(memberId) {
  return apiRequest(`/api/admin/users/${encodeURIComponent(memberId)}`);
}

// Administrator: the activity log, newest first (spec P16)
export async function fetchActivity(params = {}) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return apiRequest(`/api/admin/activity${query ? `?${query}` : ''}`);
}

// Administrator: end every sign-in of one account (spec P17)
export async function signOutMember(memberId) {
  return apiRequest(`/api/admin/members/${memberId}/sign-out`, { method: 'POST' });
}

// Moves between families waiting for a Verifier (spec §4.8)
export async function fetchMoves(status = 'Waiting') {
  return apiRequest(`/api/officer/moves?status=${encodeURIComponent(status)}`);
}
export async function decideMove(moveId, decision, reason = '') {
  return apiRequest(`/api/officer/moves/${moveId}`, { method: 'POST', body: JSON.stringify({ decision, reason }) });
}
