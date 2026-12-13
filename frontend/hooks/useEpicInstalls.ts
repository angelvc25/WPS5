import { useState, useEffect, useRef, useCallback } from 'react';
import { Platform } from 'react-native';

export interface EpicInstallItem {
  appName: string;
  title: string;
  percent: number;
  isComplete: boolean;
  installSize: number;
  bytesDownloaded: number;
}

export interface EpicInstallCompletion {
  appName: string;
  title: string;
}

const hasElectronAPI = (): boolean =>
  Platform.OS === 'web' && typeof (window as any).electronAPI?.getEpicInstallProgress === 'function';

export function useEpicInstalls() {
  const [downloadsByAppName, setDownloadsByAppName] = useState<Map<string, EpicInstallItem>>(new Map());
  const [completedInstalls, setCompletedInstalls] = useState<EpicInstallCompletion[]>([]);
  const mountedRef = useRef(true);

  // Seed from main process on mount
  useEffect(() => {
    mountedRef.current = true;
    if (!hasElectronAPI()) return;

    (window as any).electronAPI
      .getEpicInstallProgress()
      .then((result: Record<string, EpicInstallItem> | null) => {
        if (!mountedRef.current) return;
        if (!result || typeof result !== 'object') return;
        const entries = Object.values(result) as EpicInstallItem[];
        if (entries.length === 0) return;
        setDownloadsByAppName((prev) => {
          const next = new Map(prev);
          entries.forEach((item) => next.set(item.appName, item));
          return next;
        });
      })
      .catch(() => { /* noop — no hay installs activas */ });

    return () => {
      mountedRef.current = false;
    };
  }, []);

  const handleProgress = useCallback((data: EpicInstallItem) => {
    if (!mountedRef.current) return;
    setDownloadsByAppName((prev) => {
      const next = new Map(prev);
      if (data.isComplete) {
        // Mantener 3 s y luego eliminar
        setTimeout(() => {
          setDownloadsByAppName((m) => {
            const updated = new Map(m);
            updated.delete(data.appName);
            return updated;
          });
        }, 3000);
        next.set(data.appName, data);
      } else {
        next.set(data.appName, data);
      }
      return next;
    });
  }, []);

  const handleCompleted = useCallback((data: { appName: string }) => {
    if (!mountedRef.current) return;
    // Buscar el título en el estado actual
    setDownloadsByAppName((prev) => {
      const item = prev.get(data.appName);
      if (item) {
        setCompletedInstalls((c) => [...c, { appName: data.appName, title: item.title }]);
      }
      return prev;
    });
  }, []);

  useEffect(() => {
    if (!hasElectronAPI()) return;

    const removeProgress = (window as any).electronAPI.onEpicInstallProgress(handleProgress);
    const removeCompleted = (window as any).electronAPI.onEpicInstallCompleted(handleCompleted);

    return () => {
      if (typeof removeProgress === 'function') removeProgress();
      if (typeof removeCompleted === 'function') removeCompleted();
    };
  }, [handleProgress, handleCompleted]);

  const downloads: EpicInstallItem[] = Array.from(downloadsByAppName.values());

  return {
    downloads,
    downloadsByAppName,
    completedInstalls,
  };
}
