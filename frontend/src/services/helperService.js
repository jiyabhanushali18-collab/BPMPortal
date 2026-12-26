// src/services/helperService.js — a Registration helper's families (spec §4.7)

import { apiRequest } from './api';

// { families, notSignedInDays }: the days after which a family nobody has signed in to is marked to phone
export async function fetchHelperFamilies() {
  const data = await apiRequest('/api/helper/families');
  return { families: data.families || [], notSignedInDays: data.notSignedInDays || 14 };
}

// Starts a new family (or opens an empty one already started) and opens it
export async function startHelperFamily() {
  return apiRequest('/api/helper/families', { method: 'POST' });
}

export async function openHelperFamily(familyId) {
  return apiRequest(`/api/helper/families/${encodeURIComponent(familyId)}/open`, { method: 'POST' });
}

// Back to the helper's own account
export async function closeHelperFamily() {
  return apiRequest('/api/helper/close', { method: 'POST' });
}
