// src/services/familyService.js — Family registry services

import { apiRequest } from './api';

export async function fetchFamilyMembers(familyId) {
  if (!familyId) return [];
  const data = await apiRequest(`/api/family/${encodeURIComponent(familyId)}`);
  return data.success ? data.members || [] : [];
}

// Where the household stands: None, Pending, Accepted or Not accepted (with the reason). Nothing else opens until Accepted.
export async function fetchRegistration() {
  const data = await apiRequest('/api/family/registration/status');
  return {
    status: data.status || 'None', reason: data.reason || '', decidedBy: data.decidedBy || null, decidedAt: data.decidedAt || null,
    // How many people the family says it has, its reference once accepted, and when someone joined (were dropped here before)
    memberCount: data.memberCount || 0, familyRef: data.familyRef || '', joinedAt: data.joinedAt || null,
    applicationsOpen: data.applicationsOpen === true, // spec R18a
    emailCodes: data.emailCodes === true, // email codes are on hold until the server turns them on (§0.1)
    detailsCheck: data.detailsCheck || { due: false, lastCheckedAt: null, byName: '' }, // the yearly check-up (spec R14)
    // Changes to checked details waiting for a Verifier, or why the last ones were sent back (spec R73)
    recheck: data.recheck || { waiting: null, sentBack: null },
  };
}

// Someone in the household confirms the family's details are still correct (the yearly check-up, spec R14)
export async function confirmFamilyDetails() {
  return apiRequest('/api/family/details-check', { method: 'POST' });
}

// The family says everyone who lives in the home is listed
// familyAgreed: a Registration helper sending it for the family, with the family's agreement (spec §4.7)
// How many people live in the family (spec R55a). In an accepted family the change waits for the office (R73).
export async function saveMemberCount(memberCount) {
  return apiRequest('/api/family/member-count', { method: 'PUT', body: JSON.stringify({ memberCount }) });
}

export async function registerHousehold({ agreeNotice, familyAgreed }) {
  return apiRequest('/api/family/register', { method: 'POST', body: JSON.stringify({ allListed: true, agreeNotice, ...(familyAgreed ? { familyAgreed: true } : {}) }) });
}

// The person who verified (or reviewed) this household, and what they decided for this family
export async function fetchHouseholdPerson(memberId) {
  return apiRequest(`/api/family/people/${memberId}`);
}

// The home address together with the family details given with it (business, number of members)
export async function fetchAddressAndFamily() {
  const data = await apiRequest('/api/family/address');
  return { address: data.address || null, family: data.family || {} };
}

// Who changed what in the household, newest first (spec R16)
export async function fetchHouseholdChanges() {
  const data = await apiRequest('/api/family/changes');
  return data.success ? data.changes || [] : [];
}

export async function saveAddress(address) {
  return apiRequest('/api/family/address', { method: 'PUT', body: JSON.stringify(address) });
}

// One person with the applications made for them, and whether they can be removed
export async function fetchMemberProfile(familyMemberId) {
  return apiRequest(`/api/family/member/${familyMemberId}`);
}

// The half-filled form, kept on the server so it follows the family to another phone (personId 0 = someone new)
// The committee positions and the terms that may be chosen now
export async function fetchCommittee() {
  const data = await apiRequest('/api/family/committee');
  return data.success ? { positions: data.positions || [], terms: data.terms || [] } : { positions: [], terms: [] };
}
export async function fetchMemberDrafts() {
  const data = await apiRequest('/api/family/member-drafts');
  return data.success ? data.drafts || [] : [];
}
export async function fetchMemberDraft(personId) {
  const data = await apiRequest(`/api/family/member-draft/${personId}`);
  return data.success ? data.draft || null : null;
}
export async function saveMemberDraft(personId, draft) {
  return apiRequest(`/api/family/member-draft/${personId}`, { method: 'PUT', body: JSON.stringify({ data: draft }) });
}
export async function deleteMemberDraft(personId) {
  return apiRequest(`/api/family/member-draft/${personId}`, { method: 'DELETE' });
}

export async function addFamilyMember(memberData) {
  const data = await apiRequest('/api/family/add', {
    method: 'POST',
    body: JSON.stringify(memberData),
  });
  return data;
}

export async function updateFamilyMember(familyMemberId, memberData) {
  const data = await apiRequest(`/api/family/${familyMemberId}`, {
    method: 'PUT',
    body: JSON.stringify(memberData),
  });
  return data;
}

export async function deleteFamilyMember(familyMemberId) {
  const data = await apiRequest(`/api/family/${familyMemberId}`, {
    method: 'DELETE',
  });
  return data;
}

// Everything the portal holds about the family, as one file (spec P10)
export async function fetchMyData() {
  const data = await apiRequest('/api/family/my-data');
  return data.data;
}

// The family's requests to the office about its data, and who answers privacy questions (spec P11, P13)
export async function fetchPrivacyRequests() {
  const data = await apiRequest('/api/family/requests');
  return { requests: data.requests || [], privacyContact: data.privacyContact || null };
}

// Whether a family has verified this account's email (spec §4.1): { offer: 'join' | 'office' | 'none', byName }
export async function fetchJoinOffer() {
  const data = await apiRequest('/api/family/join');
  return { offer: data.offer || 'none', byName: data.byName || '' };
}

// "Join my family": the server finds the family from the verified email, never from the browser
export async function joinFamily() {
  return apiRequest('/api/family/join', { method: 'POST', body: JSON.stringify({}) });
}

// A one-time code to the email on this person's entry, and checking the code the family types in (spec §4.1)
export async function sendEmailCode(personId) {
  // Sending an email can take a few seconds more than other requests; the server gives up within about 25 (mailer.js)
  return apiRequest(`/api/family/email-code/${personId}/send`, { method: 'POST', body: JSON.stringify({}), timeout: 40000 });
}
export async function verifyEmailCode(personId, code) {
  return apiRequest(`/api/family/email-code/${personId}/verify`, { method: 'POST', body: JSON.stringify({ code }) });
}
// The same for someone not saved yet, when they started a family of their own (verifying closes it, spec §4.1)
export async function sendCodeToEmail(email) {
  return apiRequest('/api/family/email-code/new/send', { method: 'POST', body: JSON.stringify({ email }), timeout: 40000 });
}
export async function verifyCodeForEmail(email, code) {
  return apiRequest('/api/family/email-code/new/verify', { method: 'POST', body: JSON.stringify({ email, code }) });
}

export async function sendPrivacyRequest(body) {
  return apiRequest('/api/family/requests', { method: 'POST', body: JSON.stringify(body) });
}

// Which office reply this person last saw, on this device only. It only decides whether to show a
// small "new reply" dot in the top bar; nothing depends on it, so a missing value is fine.
const repliesSeenKey = (memberId) => `privacy-replies-seen:${memberId}`;
export const newestReplyAt = (requests) =>
  (requests || []).filter((r) => r.Reply && r.DecidedAt).map((r) => String(r.DecidedAt)).sort().pop() || '';
export function lastSeenReplyAt(memberId) {
  try { return localStorage.getItem(repliesSeenKey(memberId)) || ''; } catch { return ''; }
}
export function markRepliesSeen(memberId, at) {
  try { if (memberId && at) localStorage.setItem(repliesSeenKey(memberId), at); } catch { /* not available, ignore */ }
}
