import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from './api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out

  useEffect(() => {
    api.me().then((d) => setUser(d.user)).catch(() => setUser(null));
    const onExpired = () => setUser(null);
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, []);

  const login = useCallback(async (email, password) => setUser((await api.login({ email, password })).user), []);
  const signup = useCallback(async (name, email, password) => setUser((await api.signup({ name, email, password })).user), []);
  const logout = useCallback(async () => {
    await api.logout().catch(() => {});
    setUser(null);
  }, []);
  const update = useCallback(async (patch) => {
    const { user: u } = await api.updateMe(patch);
    setUser(u);
    return u;
  }, []);

  return <AuthContext.Provider value={{ user, setUser, login, signup, logout, update }}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);
