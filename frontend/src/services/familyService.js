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
  return { status: data.status || 'None', reason: data.reason || '', decidedBy: data.decidedBy || null, decidedAt: data.decidedAt || null };
}

// The family says everyone who lives in the home is listed
export async function registerHousehold() {
  return apiRequest('/api/family/register', { method: 'POST', body: JSON.stringify({ allListed: true }) });
}

// The person who verified (or reviewed) this household, and what they decided for this family
export async function fetchHouseholdPerson(memberId) {
  return apiRequest(`/api/family/people/${memberId}`);
}

// The household's one home address (house, street, area, landmark, pincode)
export async function fetchAddress() {
  const data = await apiRequest('/api/family/address');
  return data.address || null;
}

export async function saveAddress(address) {
  return apiRequest('/api/family/address', { method: 'PUT', body: JSON.stringify(address) });
}

// One person with the applications made for them, and whether they can be removed
export async function fetchMemberProfile(familyMemberId) {
  return apiRequest(`/api/family/member/${familyMemberId}`);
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
