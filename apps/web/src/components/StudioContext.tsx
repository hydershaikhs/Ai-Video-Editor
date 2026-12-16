'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { DeepHealth, Project, WorkerHealth } from '@hyder/shared';
import {
  type DesktopSupervisorStatus,
  type WebHealthResponse,
  exchangePairingCode,
  fetchDeepHealth,
  fetchProjects,
  fetchWebHealth,
  fetchWorkerHealth,
  getDefaultWorkerUrl,
  invokeTauriAutoPair,
  invokeTauriDesktopStatus,
  isTauriEnvironment,
  refreshSessionToken,
  revokeSessionToken,
} from '@/lib/worker-client';

const STORAGE_WORKER_URL = 'hyder.workerUrl';
const STORAGE_SESSION_TOKEN = 'hyder.sessionToken';
const STORAGE_SESSION_EXP = 'hyder.sessionExpiresAt';
const STORAGE_ACTIVE_PROJECT = 'hyder.activeProjectId';

interface StudioContextValue {
  workerUrl: string;
  setWorkerUrl: (url: string) => void;
  sessionToken: string | null;
  sessionExpiresAt: string | null;
  isPaired: boolean;
  isTauri: boolean;
  desktopStatus: DesktopSupervisorStatus | null;
  webHealth: WebHealthResponse | null;
  workerHealth: WorkerHealth | null;
  deepHealth: DeepHealth | null;
  workerReachable: boolean;
  lastError: string | null;
  projects: Project[];
  activeProjectId: string;
  setActiveProjectId: (id: string) => void;
  pairWithCode: (code: string) => Promise<void>;
  autoPairDesktop: () => Promise<void>;
  disconnectWorker: () => Promise<void>;
  refreshAllHealth: () => Promise<void>;
  refreshProjects: () => Promise<void>;
}

const StudioContext = createContext<StudioContextValue | null>(null);

export function StudioProvider({ children }: { children: React.ReactNode }) {
  const [workerUrl, setWorkerUrlState] = useState<string>(getDefaultWorkerUrl);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [isTauri, setIsTauri] = useState(false);
  const [desktopStatus, setDesktopStatus] = useState<DesktopSupervisorStatus | null>(null);
  const [webHealth, setWebHealth] = useState<WebHealthResponse | null>(null);
  const [workerHealth, setWorkerHealth] = useState<WorkerHealth | null>(null);
  const [deepHealth, setDeepHealth] = useState<DeepHealth | null>(null);
  const [workerReachable, setWorkerReachable] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectIdState] = useState<string>('proj_default');

  useEffect(() => {
    setIsTauri(isTauriEnvironment());
    if (typeof window !== 'undefined') {
      const savedUrl = window.sessionStorage.getItem(STORAGE_WORKER_URL);
      const savedTok = window.sessionStorage.getItem(STORAGE_SESSION_TOKEN);
      const savedExp = window.sessionStorage.getItem(STORAGE_SESSION_EXP);
      const savedProj = window.sessionStorage.getItem(STORAGE_ACTIVE_PROJECT);
      if (savedUrl) setWorkerUrlState(savedUrl);
      if (savedTok) setSessionToken(savedTok);
      if (savedExp) setSessionExpiresAt(savedExp);
      if (savedProj) setActiveProjectIdState(savedProj);
    }
  }, []);

  const persistSession = useCallback((token: string | null, expiresAt: string | null) => {
    setSessionToken(token);
    setSessionExpiresAt(expiresAt);
    if (typeof window !== 'undefined') {
      if (token) {
        window.sessionStorage.setItem(STORAGE_SESSION_TOKEN, token);
      } else {
        window.sessionStorage.removeItem(STORAGE_SESSION_TOKEN);
      }
      if (expiresAt) {
        window.sessionStorage.setItem(STORAGE_SESSION_EXP, expiresAt);
      } else {
        window.sessionStorage.removeItem(STORAGE_SESSION_EXP);
      }
    }
  }, []);

  const setWorkerUrl = useCallback((url: string) => {
    const clean = url.trim().replace(/\/+$/, '') || getDefaultWorkerUrl();
    setWorkerUrlState(clean);
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(STORAGE_WORKER_URL, clean);
    }
  }, []);

  const setActiveProjectId = useCallback((id: string) => {
    setActiveProjectIdState(id);
    if (typeof window !== 'undefined') {
      window.sessionStorage.setItem(STORAGE_ACTIVE_PROJECT, id);
    }
  }, []);

  const refreshProjectsWith = useCallback(
    async (url: string, token: string) => {
      try {
        const list = await fetchProjects(url, token);
        setProjects(list);
        if (list.length > 0 && !list.some((p) => p.id === activeProjectId)) {
          setActiveProjectId(list[0].id);
        }
      } catch {
        // Handled by caller health refresh
      }
    },
    [activeProjectId, setActiveProjectId],
  );

  const refreshAllHealth = useCallback(async () => {
    try {
      const wh = await fetchWebHealth();
      setWebHealth(wh);
    } catch {
      setWebHealth(null);
    }

    if (isTauriEnvironment()) {
      try {
        const ds = await invokeTauriDesktopStatus();
        setDesktopStatus(ds);
        if (ds?.worker_url && ds.worker_url !== workerUrl) {
          setWorkerUrl(ds.worker_url);
        }
      } catch (err) {
        setLastError(err instanceof Error ? err.message : 'Desktop bridge error');
      }
    }

    try {
      const lh = await fetchWorkerHealth(workerUrl);
      setWorkerHealth(lh);
      setWorkerReachable(true);
      setLastError(null);

      if (sessionToken) {
        try {
          if (sessionExpiresAt) {
            const msLeft = new Date(sessionExpiresAt).getTime() - Date.now();
            if (msLeft < 120_000) {
              const refreshed = await refreshSessionToken(workerUrl, sessionToken);
              persistSession(refreshed.session_token, refreshed.expires_at);
              const deep = await fetchDeepHealth(workerUrl, refreshed.session_token);
              setDeepHealth(deep);
              await refreshProjectsWith(workerUrl, refreshed.session_token);
              return;
            }
          }
          const deep = await fetchDeepHealth(workerUrl, sessionToken);
          setDeepHealth(deep);
          await refreshProjectsWith(workerUrl, sessionToken);
        } catch {
          // Session expired or worker restarted
          persistSession(null, null);
          setDeepHealth(null);
        }
      } else {
        setDeepHealth(null);
      }
    } catch (err) {
      setWorkerHealth(null);
      setDeepHealth(null);
      setWorkerReachable(false);
      setLastError(err instanceof Error ? err.message : 'Local worker unreachable');
    }
  }, [persistSession, refreshProjectsWith, sessionExpiresAt, sessionToken, setWorkerUrl, workerUrl]);

  const autoPairDesktop = useCallback(async () => {
    if (!isTauriEnvironment()) return;
    const res = await invokeTauriAutoPair();
    if (res) {
      persistSession(res.session_token, res.expires_at);
      setLastError(null);
      await refreshAllHealth();
    }
  }, [persistSession, refreshAllHealth]);

  const pairWithCode = useCallback(
    async (code: string) => {
      const res = await exchangePairingCode(workerUrl, code, 'web-dashboard');
      persistSession(res.session_token, res.expires_at);
      setLastError(null);
      const deep = await fetchDeepHealth(workerUrl, res.session_token);
      setDeepHealth(deep);
      await refreshProjectsWith(workerUrl, res.session_token);
    },
    [persistSession, refreshProjectsWith, workerUrl],
  );

  const disconnectWorker = useCallback(async () => {
    if (sessionToken) {
      await revokeSessionToken(workerUrl, sessionToken);
    }
    persistSession(null, null);
    setDeepHealth(null);
    setProjects([]);
  }, [persistSession, sessionToken, workerUrl]);

  const refreshProjects = useCallback(async () => {
    if (sessionToken) {
      await refreshProjectsWith(workerUrl, sessionToken);
    }
  }, [refreshProjectsWith, sessionToken, workerUrl]);

  useEffect(() => {
    void refreshAllHealth();
    const timer = setInterval(() => {
      void refreshAllHealth();
    }, 15_000);
    return () => clearInterval(timer);
  }, [refreshAllHealth]);

  useEffect(() => {
    if (isTauri && workerReachable && !sessionToken) {
      void autoPairDesktop().catch((err) => {
        setLastError(err instanceof Error ? err.message : 'Desktop auto-pair failed');
      });
    }
  }, [autoPairDesktop, isTauri, sessionToken, workerReachable]);

  return (
    <StudioContext.Provider
      value={{
        workerUrl,
        setWorkerUrl,
        sessionToken,
        sessionExpiresAt,
        isPaired: Boolean(sessionToken && workerReachable),
        isTauri,
        desktopStatus,
        webHealth,
        workerHealth,
        deepHealth,
        workerReachable,
        lastError,
        projects,
        activeProjectId,
        setActiveProjectId,
        pairWithCode,
        autoPairDesktop,
        disconnectWorker,
        refreshAllHealth,
        refreshProjects,
      }}
    >
      {children}
    </StudioContext.Provider>
  );
}

export function useStudio(): StudioContextValue {
  const ctx = useContext(StudioContext);
  if (!ctx) throw new Error('useStudio must be used inside StudioProvider');
  return ctx;
}
