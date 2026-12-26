// src/services/api.js — Modern production fetch client

import { getStoredToken, clearSession } from '../utils/storage';

const BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
// Sent on `window` when the server no longer accepts this sign-in (AuthContext listens)
export const SESSION_ENDED = 'setu:session-ended';

// The family this tab's screens show (AuthContext sets it). Sent with every change, so the server refuses one meant for
// a family that is no longer the caller's: another tab joined or opened a different family, or the family closed for a
// Registration helper (spec §4.1, §4.7).
let shownFamily = null;
export const setShownFamily = (familyId) => { shownFamily = familyId || null; };

/**
 * Universal API fetch wrapper with token injection and structured error handling.
 * @param {string} endpoint - API path (e.g. '/api/auth/google')
 * @param {RequestInit} [options={}] - Fetch configuration
 * @returns {Promise<any>}
 */
export async function apiRequest(endpoint, options = {}) {
  const url = endpoint.startsWith('http') ? endpoint : `${BASE_URL}${endpoint}`;
  const token = getStoredToken();

  // A file upload sets its own content type
  const headers = {
    ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(shownFamily && (options.method || 'GET').toUpperCase() !== 'GET' ? { 'X-Family-Shown': shownFamily } : {}),
    ...(options.headers || {}),
  };

  const controller = new AbortController();
  const timeoutMs = options.timeout || 15000;
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      ...options,
      headers,
      signal: options.signal || controller.signal,
    });

    clearTimeout(timeoutId);

    // The sign-in has ended on the server (it ran out, or was signed out elsewhere): forget it, and tell the app so the
    // sign-in page replaces whatever was on screen. Only for the pass still in use: one already forgotten (a sign-out
    // a moment ago) changes nothing.
    if (response.status === 401 && token && getStoredToken() === token) {
      clearSession();
      window.dispatchEvent(new Event(SESSION_ENDED));
    }

    let data;
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      data = await response.json();
    } else {
      const text = await response.text();
      data = { success: response.ok, message: text };
    }

    if (!response.ok) {
      const errorMsg = data?.message || `Request failed with status ${response.status}`;
      const err = new Error(errorMsg);
      err.status = response.status;
      err.data = data;
      throw err;
    }

    return data;
  } catch (error) {
    clearTimeout(timeoutId);

    if (error.name === 'AbortError') {
      throw new Error('Request timed out. Please check your network connection.');
    }
    if (error.message && error.message.includes('Failed to fetch')) {
      throw new Error('We can’t reach the portal right now. Please check your internet and try again.');
    }
    throw error;
  }
}

/** Fetch a file (for example a document) with the session token, and return it as a Blob. */
export async function apiBlob(endpoint, options = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const token = getStoredToken();
  const response = await fetch(url, {
    ...options,
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(options.headers || {}) },
  });
  if (response.status === 401 && token && getStoredToken() === token) {
    clearSession();
    window.dispatchEvent(new Event(SESSION_ENDED));
  }
  if (!response.ok) {
    let message = `Request failed with status ${response.status}`;
    try { message = (await response.json()).message || message; } catch { /* not json */ }
    throw new Error(message);
  }
  return response.blob();
}
