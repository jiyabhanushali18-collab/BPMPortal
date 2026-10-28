// src/services/applicationService.js — Member applications services

import { apiRequest } from './api';

export async function fetchMemberApplications(memberId) {
  if (!memberId) return [];
  const data = await apiRequest(`/api/applications/member/${memberId}`);
  return data.success ? data.applications || [] : [];
}

export async function fetchApplicationWorkflow(appId) {
  if (!appId) return [];
  const data = await apiRequest(`/api/applications/${appId}/workflow`);
  return data.success ? data.steps || [] : [];
}

export async function submitApplication(appData) {
  const data = await apiRequest('/api/applications/submit', {
    method: 'POST',
    body: JSON.stringify(appData),
  });
  return data;
}
