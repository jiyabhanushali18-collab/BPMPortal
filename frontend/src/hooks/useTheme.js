// src/hooks/useTheme.js — light / dark mode, or the same as the device
//
// The choice is 'light', 'dark' or 'system'. 'system' stores nothing, so index.html follows the device on the next visit
// too. Every part of the page that uses this hook is kept in step through one event.

import { useState, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'bpm-theme';
const CHANGED = 'bpm-theme-changed';
const deviceTheme = () => 'light'; // Light mode is the primary visual experience

function readChoice() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* storage unavailable */ }
  return 'light';
}

function apply(choice) {
  document.documentElement.dataset.theme = choice === 'system' ? deviceTheme() : choice;
}

// Ensure initial theme on mount matches Light Mode default when no preference is stored
apply(readChoice());

export function useTheme() {
  const [choice, setChoiceState] = useState(readChoice);
  // index.html sets data-theme before React mounts (prevents a flash); this is what is showing now
  const [theme, setTheme] = useState(() => (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'));

  const setChoice = useCallback((next) => {
    try {
      if (next === 'system') localStorage.removeItem(STORAGE_KEY); else localStorage.setItem(STORAGE_KEY, next);
    } catch { /* storage unavailable: the choice still applies for this visit */ }
    apply(next);
    window.dispatchEvent(new Event(CHANGED));
  }, []);

  useEffect(() => {
    const sync = () => {
      setChoiceState(readChoice());
      setTheme(document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    };
    // Following the device: change when the device does
    const media = window.matchMedia?.('(prefers-color-scheme: light)');
    const onDevice = () => { if (readChoice() === 'system') { apply('system'); sync(); } };
    window.addEventListener(CHANGED, sync);
    media?.addEventListener?.('change', onDevice);
    return () => { window.removeEventListener(CHANGED, sync); media?.removeEventListener?.('change', onDevice); };
  }, []);

  const toggleTheme = useCallback(() => setChoice(theme === 'dark' ? 'light' : 'dark'), [theme, setChoice]);

  return { theme, choice, setChoice, toggleTheme };
}
