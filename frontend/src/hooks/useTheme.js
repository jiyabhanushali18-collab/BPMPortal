// src/hooks/useTheme.js — light / dark mode state

import { useState, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'bpm-theme';

function readInitialTheme() {
  // index.html sets data-theme before React mounts (prevents a flash)
  const current = document.documentElement.dataset.theme;
  return current === 'light' ? 'light' : 'dark';
}

export function useTheme() {
  const [theme, setTheme] = useState(readInitialTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Storage unavailable (private mode) — theme still applies for this visit
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  return { theme, toggleTheme };
}
