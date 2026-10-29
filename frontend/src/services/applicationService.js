// src/services/applicationService.js — Member applications services

import { apiRequest, apiBlob } from './api';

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

// What the Mandal's policy allows for these answers (used for the live estimate and the result)
export async function checkEligibility(answers) {
  return apiRequest('/api/eligibility/check-policy', {
    method: 'POST',
    body: JSON.stringify(answers),
  });
}

export async function submitApplication(appData) {
  const data = await apiRequest('/api/applications/submit', {
    method: 'POST',
    body: JSON.stringify(appData),
  });
  return data;
}

export async function fetchApplication(appId) {
  const data = await apiRequest(`/api/applications/${appId}`);
  return data.application;
}

// The checklist for an application and the files uploaded so far
export async function fetchDocuments(appId) {
  return apiRequest(`/api/applications/${appId}/documents`);
}

export async function uploadDocument(appId, docType, file) {
  const form = new FormData();
  form.append('docType', docType);
  form.append('file', file, file.name);
  return apiRequest(`/api/applications/${appId}/documents`, { method: 'POST', body: form, timeout: 60000 });
}

export async function deleteDocument(appId, docId) {
  return apiRequest(`/api/applications/${appId}/documents/${docId}`, { method: 'DELETE' });
}

// Open a document in a new tab
export async function openDocument(appId, docId) {
  // Open the tab first, from the click, so the browser doesn't block it
  const tab = window.open('', '_blank');
  try {
    const blob = await apiBlob(`/api/applications/${appId}/documents/${docId}/file`);
    const url = URL.createObjectURL(blob);
    if (tab) tab.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}
