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

// The application and its documents are sent together: files is [{ type, file }], handIn is a list of document names
export async function submitApplication({ files = [], handIn = [], ...appData }) {
  const form = new FormData();
  form.append('payload', JSON.stringify({ ...appData, docTypes: files.map((f) => f.type), handIn }));
  files.forEach((f) => form.append('files', f.file, f.file.name));
  return apiRequest('/api/applications/submit', { method: 'POST', body: form, timeout: 120000 });
}

// While the office has sent an application back, the family can correct the answers
export async function updateApplicationAnswers(appId, data) {
  return apiRequest(`/api/applications/${appId}/answers`, { method: 'PUT', body: JSON.stringify(data) });
}

// After the office sends an application back, the family sends it in again
export async function resubmitApplication(appId) {
  return apiRequest(`/api/applications/${appId}/resubmit`, { method: 'POST' });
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

// The file of an uploaded document, to show in the page's viewer
export async function fetchDocumentFile(appId, docId) {
  return apiBlob(`/api/applications/${appId}/documents/${docId}/file`);
}
