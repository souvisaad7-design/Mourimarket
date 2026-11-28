import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setToken, getToken } from '../lib/api.js';
import { connectRealtime, disconnectRealtime, onPing } from '../lib/realtime.js';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [categories, setCategories] = useState([]);
  const [meta, setMeta] = useState({ cities: [], reportReasons: [] });
  const [counts, setCounts] = useState({ notifications: 0, messages: 0 });
  const [toast, setToast] = useState(null);
  const toastTimer = useRef();

  const notify = useCallback((message, type = 'success') => {
    clearTimeout(toastTimer.current);
    setToast({ message, type });
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  const refreshUser = useCallback(async () => {
    if (!getToken()) { setUser(null); return null; }
    try {
      const { user: u } = await api('/auth/me');
      setUser(u || null);
      return u || null;
    } catch (err) {
      // Only an invalid or disabled session signs the user out; a network hiccup keeps them in.
      if (err.status === 401 || err.status === 403) {
        setToken(null);
        setUser(null);
      }
      return null;
    }
  }, []);

  const refreshCounts = useCallback(async () => {
    if (!getToken()) return;
    try { setCounts(await api('/notifications/summary')); } catch { /* ignore */ }
  }, []);

  const loadCategories = useCallback(async () => {
    try { setCategories((await api('/categories')).items); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    Promise.all([refreshUser(), loadCategories(), api('/meta').then(setMeta).catch(() => {})]).finally(() => setReady(true));
    const onUnauthorized = () => { setToken(null); setUser(null); };
    window.addEventListener('mm:unauthorized', onUnauthorized);
    return () => window.removeEventListener('mm:unauthorized', onUnauthorized);
  }, [refreshUser, loadCategories]);

  // Poll badge counts while logged in.
  useEffect(() => {
    if (!user) { setCounts({ notifications: 0, messages: 0 }); return undefined; }
    refreshCounts();
    // With the instant connection, counts refresh on each signal; the timer is only a fallback.
    const id = setInterval(refreshCounts, 20000);
    return () => clearInterval(id);
  }, [user, refreshCounts]);

  // Instant updates for signed-in users (see lib/realtime.js).
  const rtTopic = user?.realtime_topic;
  const rt = meta?.realtime;
  useEffect(() => {
    if (!rtTopic || !rt) { disconnectRealtime(); return undefined; }
    connectRealtime({ url: rt.url, key: rt.key, topic: rtTopic });
    const off = onPing(() => refreshCounts());
    return () => { off(); disconnectRealtime(); };
  }, [rtTopic, rt?.url, rt?.key, refreshCounts]); // eslint-disable-line react-hooks/exhaustive-deps

  const login = useCallback((token, u) => { setToken(token); setUser(u); refreshUser(); }, [refreshUser]);
  const logout = useCallback(() => {
    // This phone stops receiving the account's notifications.
    import('../lib/push.js').then((m) => m.disablePush()).catch(() => {});
    setToken(null); setUser(null);
    // Forget this account's data kept for offline reading.
    navigator.serviceWorker?.controller?.postMessage({ type: 'clear-user-cache' });
  }, []);
  const reloadMeta = useCallback(() => api('/meta').then(setMeta).catch(() => {}), []);
  // Cities, prices and categories are edited in /admin: refresh them when the visitor comes back to the tab.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') { reloadMeta(); loadCategories(); } };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [reloadMeta, loadCategories]);

  const value = useMemo(
    () => ({ user, ready, login, logout, refreshUser, categories, loadCategories, meta, reloadMeta, counts, refreshCounts, notify, toast }),
    [user, ready, login, logout, refreshUser, categories, loadCategories, meta, reloadMeta, counts, refreshCounts, notify, toast],
  );
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export const useApp = () => useContext(AppContext);
