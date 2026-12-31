import { useState, useEffect } from 'react';
import { Platform } from 'react-native';

export interface EpicInstallItem {
  appName: string;
  title: string;
  percent: number;
  estimated?: boolean;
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
  useEffect(() => {
    if (!hasElectronAPI()) return;
    const api = (window as any).electronAPI;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const data: Record<string, EpicInstallItem> = await api.getEpicInstallProgress();
        if (!live || !data) return;
        const entries = Object.values(data);
        setDownloadsByAppName(prev => {
          if (prev.size === entries.length && entries.every(item => {
            const old = prev.get(item.appName);
            return old && old.percent === item.percent && old.estimated === item.estimated &&
              old.bytesDownloaded === item.bytesDownloaded && old.installSize === item.installSize && old.title === item.title;
          })) return prev;
          return new Map(entries.map(item => [item.appName, item]));
        });
      } catch { /* Retry after a transient read error. */ }
      finally { if (live) timer = setTimeout(refresh, 3000); }
    }
    void refresh();
    const unsubscribe = api.onEpicInstallCompleted((item: EpicInstallCompletion) => {
      if (live) setCompletedInstalls(prev => [...prev.filter(p => p.appName !== item.appName), item]);
    });
    return () => {
      live = false;
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, []);

  const downloads: EpicInstallItem[] = Array.from(downloadsByAppName.values());

  return {
    downloads,
    downloadsByAppName,
    completedInstalls,
  };
}
