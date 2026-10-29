// src/services/familyService.js — Family registry services

import { apiRequest } from './api';

export async function fetchFamilyMembers(familyId) {
  if (!familyId) return [];
  const data = await apiRequest(`/api/family/${encodeURIComponent(familyId)}`);
  return data.success ? data.members || [] : [];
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
