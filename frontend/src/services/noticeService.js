// src/services/noticeService.js — The signed-in person's own notices about their applications (in the portal only)

import { apiRequest } from './api';

export async function fetchNotices() {
  const data = await apiRequest('/api/notices');
  return { notices: data.notices || [], unread: data.unread || 0 };
}

// Everything, or only the notices about one application. Tells the bell to update.
export async function markNoticesRead(appId) {
  await apiRequest('/api/notices/read', { method: 'POST', body: JSON.stringify(appId ? { appId } : {}) });
  window.dispatchEvent(new Event('notices-changed'));
}
