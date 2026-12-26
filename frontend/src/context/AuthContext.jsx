import { useState, useEffect, useCallback } from 'react';
import { AuthContext } from './AuthContextDefinition';
import {
  STORAGE_KEYS,
  getStoredToken,
  getStoredUser,
  getLastActive,
  setLastActive
} from '../utils/storage';
import { 
  loginWithGoogle as apiLoginWithGoogle, 
  loginAsDemo as apiLoginAsDemo,
  fetchCurrentUser,
  logout as apiLogout,
  refreshSession,
  signOutHere
} from '../services/authService';
import { SESSION_ENDED, setShownFamily } from '../services/api';

export { AuthContext };

// Signed out after this long without using the portal (MASTER_SPEC A4)
const IDLE_LIMIT_MS = 30 * 60 * 1000;
const IDLE_CHECK_MS = 30 * 1000;
const ACTIVITY_SAVE_MS = 15 * 1000;
// The server's pass lasts 32 minutes; while the person is active it is swapped for a fresh one at most this often
const REFRESH_EVERY_MS = 2 * 60 * 1000;
const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'scroll', 'touchstart', 'mousemove'];
const IDLE_NOTICE = 'You were signed out because the portal was not used for 30 minutes. Please sign in again.';
const ENDED_NOTICE = 'Your sign-in has ended. Please sign in again.';

// Sign out on this device: the server ends this sign-in too (spec P17), then the browser forgets it. The pass is read
// for the request before it is forgotten; if the server cannot be reached, the pass still runs out within 32 minutes.
const endSignIn = () => {
  signOutHere().catch(() => {});
  apiLogout();
};

const idleTooLong = () => {
  const last = getLastActive();
  return last !== null && Date.now() - last > IDLE_LIMIT_MS;
};

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(() => getStoredUser());
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [signedOutNotice, setSignedOutNotice] = useState(null);

  // Verify and sync stored session on startup
  useEffect(() => {
    let isMounted = true;

    async function initSession() {
      const storedToken = getStoredToken();
      if (!storedToken) {
        if (isMounted) setIsLoading(false);
        return;
      }

      // Coming back to the portal after 30 minutes away ends the old session
      if (idleTooLong()) {
        endSignIn();
        if (isMounted) {
          setUser(null);
          setToken(null);
          setSignedOutNotice(IDLE_NOTICE);
          setIsLoading(false);
        }
        return;
      }
      if (getLastActive() === null) setLastActive();

      try {
        const freshUser = await fetchCurrentUser();
        if (isMounted) {
          setUser(freshUser);
          setToken(storedToken);
        }
      } catch (err) {
        console.warn('Session verification error:', err.message);
        // If offline or network error, keep offline user from storage if available
        const localUser = getStoredUser();
        if (isMounted && localUser) {
          setUser(localUser);
          setToken(storedToken);
        } else if (isMounted) {
          apiLogout();
          setUser(null);
          setToken(null);
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    initSession();

    return () => {
      isMounted = false;
    };
  }, []);

  // Handle Google OAuth login
  const login = useCallback(async (credential) => {
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const result = await apiLoginWithGoogle(credential);
      if (result.success && result.token && result.user) {
        setToken(result.token);
        setUser(result.user);
        setSignedOutNotice(null);
        return { success: true, user: result.user };
      } else {
        throw new Error(result.message || 'Login failed');
      }
    } catch (err) {
      const msg = err.message || 'Failed to authenticate with Google';
      setAuthError(msg);
      return { success: false, error: msg };
    } finally {
      setIsAuthenticating(false);
    }
  }, []);

  // Test sign-in as one of the demo accounts (development only; the server refuses it otherwise)
  const loginAsDemo = useCallback(async (memberId) => {
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const result = await apiLoginAsDemo(memberId);
      if (result.success && result.token && result.user) {
        setToken(result.token);
        setUser(result.user);
        setSignedOutNotice(null);
        return { success: true, user: result.user };
      }
      throw new Error(result.message || 'Test sign-in failed');
    } catch (err) {
      const msg = err.message || 'Test sign-in failed';
      setAuthError(msg);
      return { success: false, error: msg };
    } finally {
      setIsAuthenticating(false);
    }
  }, []);

  // Handle Logout
  const logout = useCallback(() => {
    endSignIn();
    setUser(null);
    setToken(null);
    setAuthError(null);
    setSignedOutNotice(null);
  }, []);

  const isAuthenticated = !!token && !!user;

  // Inactivity sign-out. The last-used time is shared by every open tab, so using the portal
  // in one tab keeps the others signed in too, and signing out in one tab signs out all of them.
  useEffect(() => {
    if (!isAuthenticated) return undefined;

    let lastSaved = 0;
    let lastRefresh = Date.now();
    const markActive = () => {
      const now = Date.now();
      if (now - lastSaved < ACTIVITY_SAVE_MS) return;
      lastSaved = now;
      setLastActive(now);
      // Using the portal keeps the server's pass fresh; a failed swap is left to the next activity or the idle check
      if (now - lastRefresh >= REFRESH_EVERY_MS) {
        lastRefresh = now;
        refreshSession().then((fresh) => { if (fresh) setToken(fresh); }).catch(() => {});
      }
    };
    const checkIdle = () => {
      if (!idleTooLong()) return;
      endSignIn();
      setUser(null);
      setToken(null);
      setSignedOutNotice(IDLE_NOTICE);
    };
    // The server no longer accepts this sign-in (it ran out, or "Sign out everywhere" was used on another device or by
    // an Administrator): the sign-in page replaces what was on screen, so it does not stay up on a shared phone
    const onEnded = () => {
      setUser(null);
      setToken(null);
      setSignedOutNotice(ENDED_NOTICE);
    };
    const onStorage = (e) => {
      if (e.key === STORAGE_KEYS.TOKEN && !e.newValue) {
        setUser(null);
        setToken(null);
      }
    };
    // A laptop waking from sleep is checked straight away, before any activity counts
    const onVisible = () => { if (document.visibilityState === 'visible') checkIdle(); };

    checkIdle();
    ACTIVITY_EVENTS.forEach((name) => window.addEventListener(name, markActive, { passive: true }));
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('storage', onStorage);
    window.addEventListener(SESSION_ENDED, onEnded);
    const timer = setInterval(checkIdle, IDLE_CHECK_MS);

    return () => {
      ACTIVITY_EVENTS.forEach((name) => window.removeEventListener(name, markActive));
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(SESSION_ENDED, onEnded);
      clearInterval(timer);
    };
  }, [isAuthenticated]);

  // Every change carries the family this tab shows, so one from an out-of-date tab (another family opened or joined
  // meanwhile) is refused instead of landing in the wrong family (spec §4.1, §4.7)
  useEffect(() => {
    setShownFamily(user?.FamilyID || null);
  }, [user]);

  // The account as the server has it now, after something there changed it (joining a family, spec §4.1)
  const refreshUser = useCallback(async () => {
    const fresh = await fetchCurrentUser();
    if (fresh) setUser(fresh);
    return fresh;
  }, []);

  const value = {
    user,
    refreshUser,
    token,
    isAuthenticated,
    signedOutNotice,
    setSignedOutNotice,
    isLoading,
    isAuthenticating,
    authError,
    setAuthError,
    login,
    loginAsDemo,
    logout,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
