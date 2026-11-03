import { useState, useEffect, useCallback } from 'react';
import { AuthContext } from './AuthContextDefinition';
import { 
  getStoredToken, 
  getStoredUser, 
  getStoredRememberMe, 
  setStoredRememberMe 
} from '../utils/storage';
import { 
  loginWithGoogle as apiLoginWithGoogle, 
  loginAsDemo as apiLoginAsDemo,
  fetchCurrentUser, 
  logout as apiLogout 
} from '../services/authService';

export { AuthContext };

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => getStoredToken());
  const [user, setUser] = useState(() => getStoredUser());
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [rememberMe, setRememberMeState] = useState(() => getStoredRememberMe());

  // Keep rememberMe persisted
  const setRememberMe = useCallback((value) => {
    setRememberMeState(value);
    setStoredRememberMe(value);
  }, []);

  // Verify and sync stored session on startup
  useEffect(() => {
    let isMounted = true;

    async function initSession() {
      const storedToken = getStoredToken();
      if (!storedToken) {
        if (isMounted) setIsLoading(false);
        return;
      }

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
      const result = await apiLoginWithGoogle(credential, rememberMe);
      if (result.success && result.token && result.user) {
        setToken(result.token);
        setUser(result.user);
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
  }, [rememberMe]);

  // Test sign-in as one of the demo accounts (development only; the server refuses it otherwise)
  const loginAsDemo = useCallback(async (memberId) => {
    setIsAuthenticating(true);
    setAuthError(null);
    try {
      const result = await apiLoginAsDemo(memberId);
      if (result.success && result.token && result.user) {
        setToken(result.token);
        setUser(result.user);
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
    apiLogout();
    setUser(null);
    setToken(null);
    setAuthError(null);
  }, []);

  const value = {
    user,
    token,
    isAuthenticated: !!token && !!user,
    isLoading,
    isAuthenticating,
    authError,
    setAuthError,
    rememberMe,
    setRememberMe,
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
