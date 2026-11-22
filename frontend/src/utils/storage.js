// src/utils/storage.js — Secure local storage helpers for session handling

export const STORAGE_KEYS = {
  TOKEN: 'ks_token',
  USER: 'ks_user',
  LANGUAGE: 'ks_lang',
  REMEMBER_ME: 'ks_remember',
  LAST_ACTIVE: 'ks_last_active',
};

// When this person last used the portal (shared by every open tab), for the inactivity sign-out
export function getLastActive() {
  try {
    const value = Number(localStorage.getItem(STORAGE_KEYS.LAST_ACTIVE));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function setLastActive(time = Date.now()) {
  try {
    localStorage.setItem(STORAGE_KEYS.LAST_ACTIVE, String(time));
  } catch { /* storage unavailable; this tab still keeps its own timer */ }
}

export function getStoredToken() {
  try {
    return localStorage.getItem(STORAGE_KEYS.TOKEN);
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  try {
    if (token) {
      localStorage.setItem(STORAGE_KEYS.TOKEN, token);
    } else {
      localStorage.removeItem(STORAGE_KEYS.TOKEN);
    }
  } catch (err) {
    console.error('Failed to save token to storage:', err);
  }
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.USER);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn('Failed to parse stored user:', err);
    return null;
  }
}

export function setStoredUser(user) {
  try {
    if (user) {
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
    } else {
      localStorage.removeItem(STORAGE_KEYS.USER);
    }
  } catch (err) {
    console.error('Failed to save user to storage:', err);
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.USER);
    localStorage.removeItem(STORAGE_KEYS.LAST_ACTIVE);
  } catch (err) {
    console.error('Failed to clear session storage:', err);
  }
}

export function getStoredRememberMe() {
  try {
    return localStorage.getItem(STORAGE_KEYS.REMEMBER_ME) === 'true';
  } catch {
    return false;
  }
}

export function setStoredRememberMe(remember) {
  try {
    localStorage.setItem(STORAGE_KEYS.REMEMBER_ME, remember ? 'true' : 'false');
  } catch (err) {
    console.error('Failed to save remember me preference:', err);
  }
}
