import { useState, useEffect, useRef, useCallback } from 'react';
import { Platform } from 'react-native';

export interface SteamDownloadItem {
  appId: string;
  name: string;
  bytesToDownload: number;
  bytesDownloaded: number;
  bytesToStage: number;
  bytesStaged: number;
  stateFlags: number;
  downloading: boolean;
  validating: boolean;
  paused: boolean;
  percent: number;
  downloadSpeed: number;
  staging?: boolean;
  estimated?: boolean;
}

// Apps de Steam que nunca deben mostrarse como descarga.
const IGNORED_APP_IDS = new Set(['228980']); // Steamworks Common Redistributables
const IGNORED_NAME_RE = /^steamworks common redistributables/i;
const isIgnored = (d: { appId: string; name: string }) =>
  IGNORED_APP_IDS.has(String(d.appId)) || IGNORED_NAME_RE.test((d.name || '').trim());

export interface DownloadCompletion {
  appId: string;
  name: string;
}

// Quantize progress and speed to avoid repainting Home for tiny changes.
function areDownloadListsEqual(a: SteamDownloadItem[], b: SteamDownloadItem[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (
      x.appId !== y.appId ||
      x.downloading !== y.downloading ||
      x.validating !== y.validating ||
      x.paused !== y.paused ||
      x.staging !== y.staging || x.estimated !== y.estimated ||
      Math.round(x.downloadSpeed / 100000) !== Math.round(y.downloadSpeed / 100000) ||
      Math.round(x.percent) !== Math.round(y.percent)
    ) {
      return false;
    }
  }
  return true;
}

export function useSteamDownloads(pollIntervalMs: number = 2000) {
  const [downloads, setDownloads] = useState<SteamDownloadItem[]>([]);
  const [completedDownloads, setCompletedDownloads] = useState<DownloadCompletion[]>([]);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);
  const prevDownloadsRef = useRef<Map<string, SteamDownloadItem>>(new Map());
  // Recuerda qué appIds ya notificamos como completados, para no duplicarlos
  // aunque el estado "activo" parpadee entre polls.
  const notifiedCompletedRef = useRef<Set<string>>(new Set());

  const fetchDownloads = useCallback((): void => {
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.getSteamDownloadProgress) return;
    (window as any).electronAPI
      .getSteamDownloadProgress()
      .then((result: any) => {
        if (!mountedRef.current) return;
        const list: SteamDownloadItem[] = (Array.isArray(result) ? result : []).filter(
          (d: SteamDownloadItem) => !isIgnored(d)
        );
        // Evita re-renders si nada cambió: el poll corre cada ~2s y cada
        // setState con un array nuevo re-renderiza el carrusel completo.
        // Como las portadas de Steam son URLs remotas, re-renderizar a mitad
        // de la animación de scale produce el tirón visible.
        setDownloads((prev) => (areDownloadListsEqual(prev, list) ? prev : list));

        const prevMap = prevDownloadsRef.current;
        const currentIds = new Set(list.map((d) => d.appId));
        const completions: DownloadCompletion[] = [];

        for (const [appId, prev] of prevMap) {
          const current = list.find((d) => d.appId === appId);
          const justFinished = !current || (current.percent >= 100 && !current.downloading && !current.validating);
          if (justFinished && !notifiedCompletedRef.current.has(appId)) {
            notifiedCompletedRef.current.add(appId);
            completions.push({ appId, name: prev.name });
          }
        }

        // Si vuelve a aparecer descargando (ej. una nueva actualización),
        // lo liberamos para poder notificar su próxima finalización.
        for (const appId of currentIds) {
          notifiedCompletedRef.current.delete(appId);
        }

        if (completions.length > 0) {
          // Losing a manifest (cancel, partial write) isn't proof of completion.
          (window as any).electronAPI.getSteamInstalledApps().then(({ appIds: ids }: { appIds: string[] }) => {
            if (!mountedRef.current || !Array.isArray(ids)) return;
            const installed = new Set(ids.map(String));
            const confirmed = completions.filter(c => installed.has(c.appId) && !prevDownloadsRef.current.has(c.appId));
            if (confirmed.length) setCompletedDownloads(prev => [...prev, ...confirmed]);
          }).catch(() => {});

        }

        prevDownloadsRef.current = new Map(list.map((d) => [d.appId, d]));
      })
      .catch((err: any) => {
        console.error('Error fetching Steam download progress:', err);
      });
  }, []);


  const dismissCompletion = useCallback((appId: string): void => {
    setCompletedDownloads((prev) => prev.filter((c) => c.appId !== appId));
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    fetchDownloads();

    let removeListener: (() => void) | undefined;
    const hasIpc = Platform.OS === 'web' && typeof (window as any).electronAPI?.onSteamDownloadUpdated === 'function';

    if (hasIpc) {
      removeListener = (window as any).electronAPI.onSteamDownloadUpdated(fetchDownloads);
    }
    if (!hasIpc || window.location.pathname.includes('overlay')) {
      intervalRef.current = setInterval(fetchDownloads, pollIntervalMs);
    }

    return () => {
      mountedRef.current = false;
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      if (removeListener) removeListener();
    };
  }, [fetchDownloads, pollIntervalMs]);

  return {
    downloads,
    hasActiveDownloads: downloads.length > 0,
    completedDownloads,
    dismissCompletion,
  };
}