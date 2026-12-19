// src/services/authService.js — Authentication services

import { apiRequest } from './api';
import { setStoredToken, setStoredUser, setLastActive, clearSession } from '../utils/storage';

/**
 * Authenticate with Google ID token credential
 * @param {string} credential - JWT token provided by Google Identity Services
 */
export async function loginWithGoogle(credential) {
  const data = await apiRequest('/api/auth/google', {
    method: 'POST',
    body: JSON.stringify({ credential }),
  });

  if (data.success && data.token && data.user) {
    setStoredToken(data.token);
    setLastActive();
    setStoredUser(data.user);
  }

  return data;
}

/**
 * Test accounts for trying each role without Google. The server answers "not found" unless it is
 * a development setup with DEV_LOGIN=true, so this only ever shows up on a developer's own computer.
 */
export async function fetchDemoAccounts() {
  const data = await apiRequest('/api/auth/dev-accounts', { method: 'GET', timeout: 4000 });
  return data.accounts || [];
}

// Creating the test accounts from the sign-in page when there are none (development setup only; else "not found")
export async function fetchDemoSeedStatus() {
  const data = await apiRequest('/api/auth/demo-seed', { method: 'GET', timeout: 4000 });
  return { state: data.state || 'idle', canCreate: Boolean(data.canCreate) };
}
export async function createDemoAccounts() {
  return apiRequest('/api/auth/demo-seed', { method: 'POST', body: JSON.stringify({}) });
}

export async function loginAsDemo(memberId) {
  const data = await apiRequest('/api/auth/dev-login', {
    method: 'POST',
    body: JSON.stringify({ memberId }),
  });
  if (data.success && data.token && data.user) {
    setStoredToken(data.token);
    setLastActive();
    setStoredUser(data.user);
  }
  return data;
}

/**
 * Validate existing session token and fetch freshest user profile
 */
export async function fetchCurrentUser() {
  const data = await apiRequest('/api/auth/me', {
    method: 'GET',
  });

  if (data.success && data.user) {
    setStoredUser(data.user);
  }

  return data.user;
}

/**
 * Ping backend health status
 */
export async function checkServerHealth() {
  try {
    const data = await apiRequest('/api/health', {
      method: 'GET',
      timeout: 4000,
    });
    return { online: true, data };
  } catch (err) {
    return { online: false, error: err.message };
  }
}

/** Swap the sign-in pass for a fresh one while the person is using the portal (spec A4) */
export async function refreshSession() {
  const data = await apiRequest('/api/auth/refresh', { method: 'POST' });
  if (data.success && data.token) setStoredToken(data.token);
  return data.token;
}

/** End every sign-in of this account, on every device (spec P17). The caller then signs out here too. */
export async function signOutEverywhere() {
  return apiRequest('/api/auth/sign-out-everywhere', { method: 'POST' });
}

/** End this sign-in on the server too (spec P17). Call it before logout(), which forgets the pass it sends. */
export async function signOutHere() {
  return apiRequest('/api/auth/sign-out', { method: 'POST' });
}

/**
 * Perform logout and clear storage
 */
export function logout() {
  clearSession();
}
