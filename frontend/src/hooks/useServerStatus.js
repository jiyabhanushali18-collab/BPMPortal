// src/hooks/useServerStatus.js — Server connectivity monitor hook

import { useState, useEffect } from 'react';
import { checkServerHealth } from '../services/authService';

export function useServerStatus(intervalMs = 12000) {
  const [isOnline, setIsOnline] = useState(true);
  const [isChecking, setIsChecking] = useState(false);
  const [lastChecked, setLastChecked] = useState(null);

  useEffect(() => {
    let isMounted = true;

    async function ping() {
      if (!isMounted) return;
      setIsChecking(true);
      const res = await checkServerHealth();
      if (isMounted) {
        setIsOnline(res.online);
        setLastChecked(new Date());
        setIsChecking(false);
      }
    }

    ping();
    // No checks while the tab is in the background; one straight away when it is looked at again (like the bell)
    const timer = setInterval(() => { if (!document.hidden) ping(); }, intervalMs);
    const onVisible = () => { if (!document.hidden) ping(); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      isMounted = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [intervalMs]);

  return { isOnline, isChecking, lastChecked };
}
