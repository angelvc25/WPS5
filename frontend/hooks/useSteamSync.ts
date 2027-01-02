import type { ConsoleItem } from '@/app/(tabs)/index';
import { UserProfile } from '@/components/UserSelectScreen';
import { useIntroDone } from '@/hooks/useLauncherSettled';
import { TranslationKey } from '@/i18n/translations';
import { fetchEpicInstalledGames } from '@/services/epicInstallService';
import { buildEpicRunUrl, isEpicGameInstalled } from '@/services/epicLaunchService';
import { fetchStoredEpicGames, getEpicLibrarySettings, syncEpicLibrary } from '@/services/epicLibraryService';
import { fetchSteamGridData } from '@/services/steamGridService';
import { fetchSteamInstalledAppIds, fetchSteamInstalledGamesDetailed } from '@/services/steamInstallService';
import { buildSteamRunUrl, getSteamAppId, resolveLaunchPath } from '@/services/steamLaunchService';
import { fetchSteamOwnedGames } from '@/services/steamUserService';
import { fetchWishlistDeals, WishlistDeal } from '@/services/steamWishlistService';
import { toastService } from '@/services/toastService';
import { fetchXboxInstalledGames } from '@/services/xboxInstallService';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type { EpicInstallItem } from './useEpicInstalls';
import { useEpicInstalls } from './useEpicInstalls';
import type { SteamDownloadItem } from './useSteamDownloads';
import { useSteamDownloads } from './useSteamDownloads';

type Vars = Record<string, string | number>;
type TFunction = (key: TranslationKey, vars?: Vars) => string;

interface UseSteamSyncParams {
  activeUser: UserProfile | null;
  /** Lista completa de juegos manuales (games) — necesaria para detectar overrides y orphan installs. */
  games: ConsoleItem[];
  t: TFunction;
  language: string;
  /** Pestaña activa de la librería ('installed' | 'collection'). Necesaria para refrescar installedSteamAppIds y la colección Steam bajo demanda. */
  libraryTab: string;
  /** Se dispara tras sincronizar Epic para mantener database.json y el estado de useLibrary alineados. */
  onEpicSynced?: () => void;
}

interface UseSteamSyncResult {
  steamGames: ConsoleItem[];
  setSteamGames: React.Dispatch<React.SetStateAction<ConsoleItem[]>>;
  steamGamesRef: React.MutableRefObject<ConsoleItem[]>;
  epicGames: ConsoleItem[];
  setEpicGames: React.Dispatch<React.SetStateAction<ConsoleItem[]>>;
  epicGamesRef: React.MutableRefObject<ConsoleItem[]>;
  xboxGames: ConsoleItem[];
  setXboxGames: React.Dispatch<React.SetStateAction<ConsoleItem[]>>;
  xboxGamesRef: React.MutableRefObject<ConsoleItem[]>;
  installedSteamAppIds: Set<string> | null;
  loadingSteam: boolean;
  loadingEpic: boolean;
  loadingXbox: boolean;
  wishlistDeals: WishlistDeal[];
  steamDownloads: SteamDownloadItem[];
  downloadsByAppId: Map<string, SteamDownloadItem>;
  downloadingSteamGames: ConsoleItem[];
  isSteamTrackedGame: (item: ConsoleItem | null | undefined) => boolean;
  getEffectiveSteamGames: (steamId?: string) => ConsoleItem[];
  epicInstalls: EpicInstallItem[];
  downloadsByAppName: Map<string, EpicInstallItem>;
  /**
   * Marca que se debe hacer un sync de Epic la próxima vez que el launcher
   * vuelva a tener foco (tras abrir Epic para instalar o desinstalar un juego).
   */
  scheduleEpicSyncOnResume: () => void;
}

// ── Utilidades puras (exportadas para que useLibrary pueda usarlas) ──────────

/** Devuelve true si el item es un juego rastreado por Steam. */
export function isSteamTrackedGame(item: ConsoleItem | null | undefined): boolean {
  if (!item) return false;
  const path = typeof item.path === 'string' ? item.path : '';
  return Boolean(
    item.id?.toString().startsWith('steam_') ||
    item.platform === 'Steam' ||
    (typeof (item as any).steamAppId !== 'undefined') ||
    path.startsWith('steam://rungameid/')
  );
}

// ─────────────────────────────────────────────────────────────────────────────

const migrateSteamArtUrl = (url: any): any =>
  typeof url === 'string'
    ? url.replace('library_600x900_2x.jpg', 'library_600x900.jpg')
    : url;

// Apps de Steam que nunca deben aparecer en la biblioteca.
const IGNORED_STEAM_APP_IDS = new Set(['228980']); // Steamworks Common Redistributables
const IGNORED_STEAM_NAME_RE = /^steamworks common redistributables/i;

const isIgnoredSteamGame = (g: any): boolean =>
  IGNORED_STEAM_APP_IDS.has(String(g?.id ?? '').replace(/^steam_/, '')) ||
  IGNORED_STEAM_NAME_RE.test(String(g?.title ?? g?.name ?? '').trim());

const migrateCachedSteamGames = (parsed: any): ConsoleItem[] =>
  (Array.isArray(parsed) ? parsed : [])
    .filter((g: any) => g?.id && !isIgnoredSteamGame(g))
    .map((g: any) => ({
      ...g,
      image: migrateSteamArtUrl(g?.image),
    }));

// Una lista obtenida de los manifiestos locales no sustituye la colección de la cuenta.
const hasSteamCollection = (games: (ConsoleItem & { localManifestOnly?: boolean })[]) =>
  games.some(game => !game.localManifestOnly);

function readSteamCache(steamId?: string): ConsoleItem[] {
  if (!steamId) return [];
  try {
    const raw = localStorage.getItem(`steam_games_${steamId}`);
    return raw ? migrateCachedSteamGames(JSON.parse(raw)) : [];
  } catch { return []; }
}

function readEpicCachedMap(): Map<string, ConsoleItem> {
  const map = new Map<string, ConsoleItem>();
  try {
    const raw = localStorage.getItem('epic_games_cache');
    const list = raw && JSON.parse(raw);
    if (Array.isArray(list)) list.forEach(g => { if (g?.id) map.set(g.id, g); });
  } catch { /* La base local puede recuperar una caché dañada. */ }
  return map;
}

export function useSteamSync({ activeUser, games, t, language: _language, libraryTab, onEpicSynced }: UseSteamSyncParams): UseSteamSyncResult {
  // ── Steam ─────────────────────────────────────────────────────────────────
  const settled = useIntroDone();
  // La primera fila debe existir antes de la entrada, incluso sin conexión.
  const steamProfile = activeUser?.settings?.steamId;
  const loadedProfile = useRef(steamProfile);
  const [steamGames, setSteamGames] = useState(() => readSteamCache(steamProfile));
  const steamGamesRef = useRef<ConsoleItem[]>([]);
  steamGamesRef.current = steamGames;

  const [installedSteamAppIds, setInstalledSteamAppIds] = useState<Set<string> | null>(null);
  const [loadingSteam, setLoadingSteam] = useState(false);

  // ── Epic ──────────────────────────────────────────────────────────────────
  const [epicGames, setEpicGames] = useState(() => Array.from(readEpicCachedMap().values()));
  const epicGamesRef = useRef<ConsoleItem[]>([]);
  epicGamesRef.current = epicGames;
  const [loadingEpic, setLoadingEpic] = useState(false);

  // ── Xbox ──────────────────────────────────────────────────────────────────
  const [xboxGames, setXboxGames] = useState<ConsoleItem[]>([]);
  const xboxGamesRef = useRef<ConsoleItem[]>([]);
  xboxGamesRef.current = xboxGames;
  const [loadingXbox, setLoadingXbox] = useState(false);

  // ── Wishlist ──────────────────────────────────────────────────────────────
  const [wishlistDeals, setWishlistDeals] = useState<WishlistDeal[]>([]);
  const knownWishlistDealIdsRef = useRef<Set<number> | null>(null);

  // ── Steam downloads ───────────────────────────────────────────────────────
  const { downloads: steamDownloads } = useSteamDownloads();

  // ── Epic installs (seguimiento de instalaciones en curso) ─────────────────
  const { downloads: epicInstalls, downloadsByAppName } = useEpicInstalls();

  // ── downloadsByAppId ──────────────────────────────────────────────────────
  const downloadsByAppId = useMemo(() => {
    const map = new Map<string, SteamDownloadItem>();
    steamDownloads.forEach(d => map.set(d.appId, d));
    return map;
  }, [steamDownloads]);

  // ── downloadingSteamGames ─────────────────────────────────────────────────
  const downloadingSteamGames = useMemo(() => {
    if (downloadsByAppId.size === 0) return [] as ConsoleItem[];
    return steamGames
      .filter(sg => {
        const appId = getSteamAppId(sg as any);
        return !!appId && downloadsByAppId.has(appId);
      })
      .map(sg => ({ ...sg, path: resolveLaunchPath(sg) }));
  }, [steamGames, downloadsByAppId]);

  // ── Función pura: obtiene los juegos Steam efectivos (memoria o caché) ────
  const getEffectiveSteamGames = useCallback((steamId?: string): ConsoleItem[] => {
    const sid = steamId ?? activeUser?.settings?.steamId;
    return sid === loadedProfile.current ? steamGamesRef.current : readSteamCache(sid);
  }, [activeUser?.settings?.steamId]);

  // ── Effect: cargar caché de Steam al montar o cambiar de usuario ──────────
  useEffect(() => {
    if (loadedProfile.current === steamProfile) return;
    loadedProfile.current = steamProfile;
    steamGamesRef.current = readSteamCache(steamProfile);
    setSteamGames(steamGamesRef.current);
  }, [steamProfile]);

  // ── Effect: refresco silencioso de playtimes en segundo plano ─────────────
  useEffect(() => {
    if (!settled) return;
    const steamId = activeUser?.settings?.steamId;
    if (!steamId || steamGames.length === 0) return;

    const GLOBAL_STEAM_API_KEY = process.env.EXPO_PUBLIC_STEAM_API_KEY || 'B1F361EA3C07B455DC8B0D06ED179B00';

    const refreshTimeout = setTimeout(() => {
      fetchSteamOwnedGames(GLOBAL_STEAM_API_KEY, steamId)
        .then((freshList) => {
          if (!freshList || freshList.length === 0) return;

          const playtimeMap = new Map<string, number>();
          freshList.forEach((g: any) => {
            playtimeMap.set(`steam_${g.appid}`, Number(g.playtime_forever || 0));
          });

          setSteamGames(prev => {
            const updated = prev.map(game => {
              const freshMinutes = playtimeMap.get(game.id);
              if (game.manualPlaytime || freshMinutes === undefined || freshMinutes === (game.playtime_forever ?? game.playtimeMinutes ?? 0)) {
                return game;
              }
              return { ...game, playtime_forever: freshMinutes, playtimeMinutes: freshMinutes };
            });

            try {
              localStorage.setItem(`steam_games_${steamId}`, JSON.stringify(updated));
            } catch (_) { }

            return updated;
          });
        })
        .catch((e) => {
          console.warn('[Steam] No se pudo refrescar playtime:', e?.message);
        });
    }, 2500);

    return () => clearTimeout(refreshTimeout);
  }, [settled, activeUser?.settings?.steamId, steamGames.length]);

  // ── Effect: carga inicial de installedSteamAppIds ─────────────────────────
  useEffect(() => {
    if (!settled) return;
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.getSteamInstalledApps) return;
    let cancelled = false;
    fetchSteamInstalledAppIds().then(ids => {
      if (!cancelled) setInstalledSteamAppIds(ids);
    });
    return () => { cancelled = true; };
  }, [settled, steamProfile]);

  // Al vincular Steam, Inicio no debe esperar a que el usuario abra Colección.
  useEffect(() => {
    if (!settled || !steamProfile || libraryTab === 'collection' || Platform.OS !== 'web') return;
    if (!(window as any).electronAPI?.getSteamInstalledAppsDetailed) return;
    let cancelled = false;
    fetchSteamInstalledGamesDetailed().then(entries => {
      if (cancelled) return;
      setSteamGames(previous => {
        const known = new Set(previous.map(game => game.id));
        const additions = entries.flatMap(({ appId, name }) => {
          const id = 'steam_' + appId;
          if (known.has(id) || isIgnoredSteamGame({ id, name })) return [];
          known.add(id);
          return [{
            id, title: name, platform: 'Steam', time: 'Steam', localManifestOnly: true,
            path: buildSteamRunUrl(appId),
            image: 'https://steamcdn-a.akamaihd.net/steam/apps/' + appId + '/library_600x900.jpg',
          }];
        });
        return additions.length ? [...previous, ...additions] : previous;
      });
    });
    return () => { cancelled = true; };
  }, [settled, steamProfile, libraryTab]);

  // ── Effect: detectar fin de instalación de un juego de Steam ─────────────
  useEffect(() => {
    if (!settled) return;
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.getSteamInstalledApps) return;

    const interval = setInterval(async () => {
      const freshIds = await fetchSteamInstalledAppIds();

      setInstalledSteamAppIds(prevIds => {
        if (prevIds) {
          freshIds.forEach(id => {
            if (!prevIds.has(id)) {
              const game =
                steamGamesRef.current.find(g => g.id === `steam_${id}`) ||
                games.find(g => g.id === `steam_${id}`);
              if (game) {
                toastService.show(t('notifications.steam', { gameTitle: game.title }), {
                  icon: require('@/assets/images/install.png'),
                  source: 'steam',
                  coverImage: game.image,
                });
              }
            }
          });
        }
        return freshIds;
      });
    }, 5000);

    return () => clearInterval(interval);
  }, [settled, games, t]);

  // ── Effect: wishlist watcher ──────────────────────────────────────────────
  useEffect(() => {
    if (!settled) return;
    const steamId = activeUser?.settings?.steamId;
    if (!steamId) return;

    const checkWishlist = () => {
      fetchWishlistDeals(steamId).then(deals => {
        setWishlistDeals(deals);

        const known = knownWishlistDealIdsRef.current;

        if (known) {
          deals.forEach(deal => {
            if (!known.has(deal.appid)) {
              toastService.show(
                t('notifiactions.wishlist', {
                  gameTitle: deal.title,
                  discountPercent: deal.discountPercent,
                }),
                {
                  icon: require('@/assets/images/Steamico.png'),
                  source: 'steam',
                }
              );
            }
          });

          knownWishlistDealIdsRef.current = new Set(deals.map(d => d.appid));
        } else {
          // Primera carga: esperar 15s antes de mostrar las notificaciones
          setTimeout(() => {
            deals.slice(0, 5).forEach(deal => {
              toastService.show(
                t('notifiactions.wishlist', {
                  gameTitle: deal.title,
                  discountPercent: deal.discountPercent,
                }),
                {
                  icon: require('@/assets/images/Steamico.png'),
                  source: 'steam',
                }
              );
            });
          }, 15000);

          knownWishlistDealIdsRef.current = new Set(deals.map(d => d.appid));
        }
      });
    };

    checkWishlist();
    const interval = setInterval(checkWishlist, 30 * 60 * 1000);
    return () => clearInterval(interval);
  }, [settled, activeUser?.settings?.steamId, t]);

  // ── Effect: carga inicial rápida y suscripción en vivo de Epic ────────────
  const epicAutoSyncedUserRef = useRef<string | null>(null);
  const epicAutoSyncInFlightRef = useRef(false);
  const onEpicSyncedRef = useRef(onEpicSynced);
  onEpicSyncedRef.current = onEpicSynced;

  // Flag que indica que se debe hacer sync al retomar el foco (tras
  // abrir Epic para instalar o desinstalar un juego).
  const pendingEpicSyncOnResumeRef = useRef(false);
  const activeUserRef = useRef(activeUser);
  activeUserRef.current = activeUser;

  const toEpicImageSource = useCallback((val: any) => {
    if (!val) return null;
    if (typeof val === 'object' && typeof val.uri === 'string') return val;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return null;
      if (/^(https?:|data:|blob:|local-file:)/i.test(trimmed)) return { uri: trimmed };
      return { uri: `local-file:///${trimmed.replace(/\\/g, '/')}` };
    }
    return val;
  }, []);

  const formatEpicList = useCallback((gamesList: any[], cachedMap: Map<string, ConsoleItem>): ConsoleItem[] =>
    (gamesList || []).map((g: any) => {
      const id = g.id || `epic_${g.appName}`;
      const existing = cachedMap.get(id);
      const isInstalled = isEpicGameInstalled(g);
      const appName = g.appName || String(id).replace(/^epic_/, '');

      // Respetar siempre portadas personalizadas guardadas por el usuario o en caché local
      const dbImg = toEpicImageSource(g.image);
      const catalogCover = toEpicImageSource(g.cover);
      const img = dbImg || existing?.image || catalogCover || null;

      const dbBg = toEpicImageSource(g.backgroundImage);
      const catalogBg = toEpicImageSource(g.background);
      const bg = dbBg || existing?.backgroundImage || catalogBg || null;

      const logo = toEpicImageSource(g.logo) || existing?.logo || null;

      return {
        ...g,
        id,
        title: g.title,
        time: 'Epic',
        platform: 'Epic',
        platformId: 'Epic',
        source: 'epic',
        type: 'game',
        appName,
        namespace: g.namespace || existing?.namespace || '',
        catalogItemId: g.catalogItemId || existing?.catalogItemId || '',
        sandboxType: g.sandboxType || existing?.sandboxType || 'LIVE',
        isInstalled,
        installDir: isInstalled ? (g.installDir || g.installLocation || '') : '',
        executable: isInstalled ? (g.executable || g.launchExecutable || '') : '',
        path: isInstalled ? (g.path || buildEpicRunUrl(appName, g.namespace, g.catalogItemId)) : '',
        image: img,
        backgroundImage: bg,
        logo,
        description: g.description || existing?.description || '',
        publisher: g.publisher || existing?.publisher || '',
        releaseDate: g.releaseDate || existing?.releaseDate || '',
        playtimeMinutes: Number(g.playtimeMinutes ?? g.playtime_forever ?? existing?.playtimeMinutes ?? 0),
        playtime_forever: Number(g.playtime_forever ?? g.playtimeMinutes ?? existing?.playtime_forever ?? 0),
        isFavorite: g.isFavorite ?? existing?.isFavorite,
        isPinned: g.isPinned ?? existing?.isPinned,
        lastPlayed: g.lastPlayed ?? existing?.lastPlayed,
      };
    }), [toEpicImageSource]);

  const applyEpicGamesAndEnrichMissing = useCallback(async (rawList: any[], notifyNew: boolean, isCancelled: () => boolean) => {
    const cachedMap = readEpicCachedMap();
    const formatted = formatEpicList(rawList, cachedMap);
    if (isCancelled()) return;

    // Mostrar al instante los resultados reales (instalados + catálogo) sin esperar a SteamGridDB
    setEpicGames(formatted);
    epicGamesRef.current = formatted;
    try {
      if (notifyNew) {
        const knownRaw = localStorage.getItem('epic_known_games');
        const known: string[] | null = knownRaw ? JSON.parse(knownRaw) : null;
        if (Array.isArray(known)) {
          const newOnes = formatted.filter((g) => !known.includes(g.id));
          newOnes.forEach((g) => {
            toastService.show(t('notifications.epicGames', { gameTitle: g.title }), {
              icon: require('@/assets/images/Epicico.png'),
              source: 'epic',
              coverImage: g.image,
            });
          });
        }
      }
      localStorage.setItem('epic_known_games', JSON.stringify(formatted.map((g) => g.id)));
      localStorage.setItem('epic_games_cache', JSON.stringify(formatted));
    } catch { /* noop */ }

    // Completar arte vía SteamGridDB SOLO para juegos sin portada (o instalados sin fondo) que no se hayan consultado aún
    let sgdbChecked = new Set<string>();
    try {
      const rawChecked = localStorage.getItem('epic_sgdb_checked');
      if (rawChecked) sgdbChecked = new Set(JSON.parse(rawChecked));
    } catch { /* noop */ }

    const needsSgdb = formatted.filter(
      (g) => !sgdbChecked.has(g.id) && (!g.image || (g.isInstalled && !g.backgroundImage))
    );
    if (needsSgdb.length === 0) return;

    const updatesById = new Map<string, Partial<ConsoleItem>>();
    for (const game of needsSgdb) {
      if (isCancelled()) return;
      sgdbChecked.add(game.id);
      try {
        const res = (window as any).electronAPI?.fetchSteamGridData
          ? await (window as any).electronAPI.fetchSteamGridData(game.title)
          : await fetchSteamGridData(game.title);
        if (res?.success && res.data) {
          updatesById.set(game.id, {
            image: game.image || res.data.grid || null,
            backgroundImage: game.backgroundImage || res.data.hero || null,
            logo: game.logo || res.data.logo || null,
          });
        }
      } catch (e) {
        console.error('[Epic] Error fetching metadata for:', game.title, e);
      }
    }

    if (isCancelled()) return;
    try {
      localStorage.setItem('epic_sgdb_checked', JSON.stringify(Array.from(sgdbChecked)));
    } catch { /* noop */ }

    if (updatesById.size > 0) {
      setEpicGames((prev) => {
        const next = prev.map((g) => {
          const patch = updatesById.get(g.id);
          return patch ? { ...g, ...patch } : g;
        });
        epicGamesRef.current = next;
        try {
          localStorage.setItem('epic_games_cache', JSON.stringify(next));
        } catch { /* noop */ }
        return next;
      });
    }
  }, [formatEpicList, t]);

  // Fase 1: carga instantánea desde caché/database.json + escucha de eventos de sincronización
  useEffect(() => {
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.getEpicInstalledGames) return;
    let cancelled = false;

    fetchStoredEpicGames().then((stored) => {
      if (cancelled || stored.length === 0) return;
      const formattedStored = formatEpicList(stored, readEpicCachedMap());
      setEpicGames(formattedStored);
      epicGamesRef.current = formattedStored;
      try {
        localStorage.setItem('epic_games_cache', JSON.stringify(formattedStored));
      } catch { /* noop */ }
    }).catch(() => { });

    const removeEpicUpdatedListener = (window as any).electronAPI?.onEpicLibraryUpdated
      ? (window as any).electronAPI.onEpicLibraryUpdated((updatedGames: any[]) => {
        if (cancelled || !Array.isArray(updatedGames)) return;
        void applyEpicGamesAndEnrichMissing(updatedGames, false, () => cancelled);
        onEpicSyncedRef.current?.();
      })
      : null;

    const removeInstallCompletedListener = (window as any).electronAPI?.onEpicInstallCompleted
      ? (window as any).electronAPI.onEpicInstallCompleted(() => {
        if (cancelled) return;
        setTimeout(async () => {
          if (cancelled) return;
          try {
            const userId = activeUserRef.current?.id || 'default';
            const syncRes = await syncEpicLibrary(userId);
            if (!cancelled && Array.isArray(syncRes?.games)) {
              await applyEpicGamesAndEnrichMissing(syncRes.games, false, () => cancelled);
              onEpicSyncedRef.current?.();
            }
          } catch (err) {
            console.warn('[Epic] Error en sincronización post-instalación:', (err as any)?.message || err);
          }
        }, 3000);
      })
      : null;

    // Sync al recuperar el foco tras abrir Epic para instalar/desinstalar.
    // scheduleEpicSyncOnResume() activa el flag; este handler lo consume.
    const handleEpicResumeFocus = async () => {
      if (cancelled || !pendingEpicSyncOnResumeRef.current) return;
      pendingEpicSyncOnResumeRef.current = false;
      // Breve pausa para que Epic termine de registrar el cambio antes de leer.
      await new Promise(resolve => setTimeout(resolve, 2500));
      if (cancelled) return;
      try {
        const userId = activeUserRef.current?.id || 'default';
        const syncRes = await syncEpicLibrary(userId);
        if (!cancelled && Array.isArray(syncRes?.games)) {
          await applyEpicGamesAndEnrichMissing(syncRes.games, false, () => cancelled);
          onEpicSyncedRef.current?.();
        }
      } catch (err) {
        console.warn('[Epic] Error en sincronización post-acción:', (err as any)?.message || err);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void handleEpicResumeFocus();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (removeEpicUpdatedListener) removeEpicUpdatedListener();
      if (removeInstallCompletedListener) removeInstallCompletedListener();
    };
  }, [applyEpicGamesAndEnrichMissing, formatEpicList]);

  // Fase 2: auto-sincronización al iniciar DESPUÉS de que Steam termine para no saturar el launcher
  useEffect(() => {
    if (!settled) return;
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.epicSyncLibrary) return;
    if (loadingSteam) return;

    const userId = activeUser?.id || 'default';
    if (epicAutoSyncedUserRef.current === userId) return;

    let cancelled = false;
    // Esperar a que Steam complete su ventana inicial (installedAppIds + playtime refresh a 2.5s)
    const startupDelayMs = 4500;
    const timer = setTimeout(async () => {
      if (cancelled) return;
      epicAutoSyncedUserRef.current = userId;
      epicAutoSyncInFlightRef.current = true;
      setLoadingEpic(true);
      try {
        const settingsRes = await getEpicLibrarySettings(userId);
        const shouldAutoSync = settingsRes.settings?.autoSyncOnStartup !== false;
        if (shouldAutoSync) {
          const syncRes = await syncEpicLibrary(userId);
          if (!cancelled && Array.isArray(syncRes?.games)) {
            await applyEpicGamesAndEnrichMissing(syncRes.games, true, () => cancelled);
            onEpicSyncedRef.current?.();
          }
        } else if (epicGamesRef.current.length === 0 && settingsRes.settings?.detectLocalInstalls !== false) {
          const localGames = await fetchEpicInstalledGames();
          if (!cancelled && localGames.length > 0) {
            await applyEpicGamesAndEnrichMissing(localGames, true, () => cancelled);
          }
        }
      } catch (err) {
        console.warn('[Epic] Error en auto-sincronización tras Steam:', (err as any)?.message || err);
      } finally {
        epicAutoSyncInFlightRef.current = false;
        if (!cancelled) setLoadingEpic(false);
      }
    }, startupDelayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [settled, loadingSteam, activeUser?.id, applyEpicGamesAndEnrichMissing]);

  // ── Effect: carga inicial de juegos Xbox ──────────────────────────────────
  useEffect(() => {
    if (!settled) return;
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.getXboxInstalledGames) return;
    if (xboxGames.length > 0 || loadingXbox) return;

    // Cargar de inmediato desde la caché local para no demorar el inicio
    try {
      const cachedRaw = localStorage.getItem('xbox_games_cache');
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (Array.isArray(cached) && cached.length > 0) {
          setXboxGames(cached);
          xboxGamesRef.current = cached;
        }
      }
    } catch { /* noop */ }

    setLoadingXbox(true);
    fetchXboxInstalledGames().then(async (gamesList) => {
      let cachedMap = new Map<string, ConsoleItem>();
      try {
        const cachedRaw = localStorage.getItem('xbox_games_cache');
        if (cachedRaw) {
          const list: ConsoleItem[] = JSON.parse(cachedRaw);
          list.forEach(g => cachedMap.set(g.id, g));
        }
      } catch { /* noop */ }

      const baseFormatted: ConsoleItem[] = gamesList.map((g: any) => {
        const existing = cachedMap.get(g.id);
        return {
          id: g.id,
          title: g.title,
          time: 'Xbox',
          manualPlaytime: existing?.manualPlaytime,
          playtimeMinutes: existing?.playtimeMinutes,
          playtime_forever: existing?.playtime_forever,
          platform: 'Xbox',
          type: 'game',
          path: g.launchPath || (g.aumid ? `shell:AppsFolder\\${g.aumid}` : ''),
          image: existing?.image || g.icon || null,
          backgroundImage: existing?.backgroundImage || null,
          logo: existing?.logo || null,
        };
      });

      // Solo consultar SteamGridDB para juegos que NO tengan arte guardado aún
      const withMetadata: ConsoleItem[] = [];
      for (const game of baseFormatted) {
        if (game.backgroundImage && game.logo && game.image) {
          withMetadata.push(game);
          continue;
        }
        try {
          const res = (window as any).electronAPI?.fetchSteamGridData
            ? await (window as any).electronAPI.fetchSteamGridData(game.title)
            : await fetchSteamGridData(game.title);
          if (res?.success && res.data) {
            withMetadata.push({
              ...game,
              image: res.data.grid || game.image,
              backgroundImage: res.data.hero || game.backgroundImage,
              logo: res.data.logo || game.logo,
            });
            continue;
          }
        } catch (e) {
          console.error('[Xbox] Error fetching metadata for:', game.title, e);
        }
        withMetadata.push(game);
      }

      // Notifica solo los juegos de Xbox nuevos desde el último escaneo
      try {
        const knownRaw = localStorage.getItem('xbox_known_games');
        const known: string[] = knownRaw ? JSON.parse(knownRaw) : null;
        if (known) {
          const newOnes = withMetadata.filter(g => !known.includes(g.id));
          newOnes.forEach(g => {
            toastService.show(t('notifications.xboxGames', { gameTitle: g.title }), {
              icon: require('@/assets/images/Xboxico.png'),
              source: 'xbox',
              coverImage: g.image,
            });
          });
        }
        localStorage.setItem('xbox_known_games', JSON.stringify(withMetadata.map(g => g.id)));
        localStorage.setItem('xbox_games_cache', JSON.stringify(withMetadata));
      } catch (e) { /* noop */ }

      setXboxGames(withMetadata);
      setLoadingXbox(false);
    }).catch(() => setLoadingXbox(false));
  }, [settled]);

  // ── Effect: refresco de installedSteamAppIds al cambiar a colección ─────────
  useEffect(() => {
    if (!settled) return;
    if (libraryTab !== 'collection') return;
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.getSteamInstalledApps) return;

    fetchSteamInstalledAppIds().then(setInstalledSteamAppIds);
  }, [settled, libraryTab, steamGames.length]);

  // ── Effect: carga de juegos Steam al cambiar a colección (bajo demanda) ───
  useEffect(() => {
    if (!settled) return;
    if (libraryTab !== 'collection') return;
    if (hasSteamCollection(steamGamesRef.current)) return;

    const GLOBAL_STEAM_API_KEY = process.env.EXPO_PUBLIC_STEAM_API_KEY || 'B1F361EA3C07B455DC8B0D06ED179B00';
    const steamId = activeUser?.settings?.steamId;
    if (!steamId) return;

    // Si ya existen juegos en la caché de este usuario, no volvemos a consultar la API ni a re-sincronizar portadas
    const cachedRaw = localStorage.getItem(`steam_games_${steamId}`);
    if (cachedRaw) {
      try {
        const cached = migrateCachedSteamGames(JSON.parse(cachedRaw));
        if (hasSteamCollection(cached)) {
          setSteamGames(cached);
          return;
        }
      } catch (e) { /* noop */ }
    }

    let cancelled = false;
    setLoadingSteam(true);
    fetchSteamOwnedGames(GLOBAL_STEAM_API_KEY, steamId).then(async (gamesList) => {
      if (cancelled) return;
      const baseFormatted: ConsoleItem[] = gamesList
        .filter((g: any) => !isIgnoredSteamGame({ id: `steam_${g.appid}`, title: g.name }))
        .map((g: any) => ({
          id: `steam_${g.appid}`,
          title: g.name,
          time: 'Steam',
          image: `https://steamcdn-a.akamaihd.net/steam/apps/${g.appid}/library_600x900.jpg`,
          description: '',
          playtime_forever: Number(g.playtime_forever || 0),
          playtimeMinutes: Number(g.playtime_forever || 0),
          platform: 'Steam',
          path: buildSteamRunUrl(g.appid),
        }));

      const withMetadata = await Promise.all(
        baseFormatted.map(async (game) => {
          // Respetar portadas o metadatos personalizados previamente guardados por el usuario
          const existingOverride = games.find(g => g.id === game.id);
          if (existingOverride?.image || existingOverride?.manualPlaytime) {
            return { ...game, ...existingOverride };
          }

          try {
            const res = (window as any).electronAPI?.fetchSteamGridData
              ? await (window as any).electronAPI.fetchSteamGridData(game.title)
              : await fetchSteamGridData(game.title);
            if (res?.success && res.data) {
              return {
                ...game,
                image: res.data.grid || game.image,
                backgroundImage: res.data.hero || game.backgroundImage,
                logo: res.data.logo || game.logo,
              };
            }
          } catch (e) {
            console.error('[Steam] Error fetching metadata for:', game.title, e);
          }
          return game;
        })
      );

      if (cancelled || loadedProfile.current !== steamId) return;
      const local = new Map(steamGamesRef.current.map(game => [game.id, game]));
      const collection: ConsoleItem[] = withMetadata.map(game => {
        const previous = local.get(game.id);
        local.delete(game.id);
        return previous ? { ...previous, ...game, localManifestOnly: false } : game;
      });
      collection.push(...local.values());
      setSteamGames(collection);
      try {
        localStorage.setItem(`steam_games_${steamId}`, JSON.stringify(collection));
      } catch (e) { /* noop */ }
      setLoadingSteam(false);
    }).catch(() => { if (!cancelled) setLoadingSteam(false); });
    return () => {
      cancelled = true;
      setLoadingSteam(false);
    };
  }, [settled, libraryTab, steamProfile]);

  // ── Effect: orphan installs (juegos instalados fuera de GetOwnedGames) ─────
  useEffect(() => {
    if (!settled) return;
    if (libraryTab !== 'collection') return;
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.getSteamInstalledAppsDetailed) return;
    if (!hasSteamCollection(steamGames)) return;

    fetchSteamInstalledGamesDetailed().then(async (rawDetailed) => {
      const detailed = rawDetailed.filter(
        d => !isIgnoredSteamGame({ id: `steam_${d.appId}`, title: d.name })
      );
      if (detailed.length === 0) return;

      const knownIds = new Set(
        steamGames.map(g => getSteamAppId(g as any)).filter(Boolean)
      );
      const orphans = detailed.filter(d => !knownIds.has(d.appId));
      if (orphans.length === 0) return;

      console.log('[Steam] Juegos detectados localmente fuera de GetOwnedGames:', orphans.map(o => o.name));

      const steamIdForNotify = activeUser?.settings?.steamId;
      const notifiedKey = steamIdForNotify ? `steam_orphans_notified_${steamIdForNotify}` : null;
      let alreadyNotified: string[] = [];
      if (notifiedKey) {
        try {
          const raw = localStorage.getItem(notifiedKey);
          alreadyNotified = raw ? JSON.parse(raw) : [];
        } catch (e) { /* noop */ }
      }
      const newlyFound = orphans.filter(o => !alreadyNotified.includes(o.appId));

      const withMetadata = await Promise.all(
        orphans.map(async (o) => {
          const base: ConsoleItem = {
            id: `steam_${o.appId}`,
            title: o.name,
            time: 'Steam',
            image: `https://steamcdn-a.akamaihd.net/steam/apps/${o.appId}/library_600x900.jpg`,
            description: t('game.playedTime', { hours: 0 }),
            playtime_forever: 0,
            playtimeMinutes: 0,
            platform: 'Steam',
            path: buildSteamRunUrl(o.appId),
          };

          try {
            const res = (window as any).electronAPI?.fetchSteamGridData
              ? await (window as any).electronAPI.fetchSteamGridData(o.name)
              : await fetchSteamGridData(o.name);
            if (res?.success && res.data) {
              return {
                ...base,
                image: res.data.grid || base.image,
                backgroundImage: res.data.hero,
                logo: res.data.logo,
              };
            }
          } catch (e) {
            console.error('[Steam] Error fetching metadata for orphan game:', o.name, e);
          }
          return base;
        })
      );

      setSteamGames(prev => {
        const existingIds = new Set(prev.map(g => g.id));
        const toAdd = withMetadata.filter(g => !existingIds.has(g.id));
        if (toAdd.length === 0) return prev;

        const updated = [...prev, ...toAdd];
        const steamId = activeUser?.settings?.steamId;
        if (steamId) {
          try { localStorage.setItem(`steam_games_${steamId}`, JSON.stringify(updated)); } catch (e) { /* noop */ }
        }
        return updated;
      });

      if (newlyFound.length > 0) {
        newlyFound.forEach(o => {
          const gameWithMeta = withMetadata.find(g => g.id === `steam_${o.appId}`);
          toastService.show(
            t('notifications.steamOrphanDetected', { gameTitle: o.name }),
            {
              icon: require('@/assets/images/Steamico.png'),
              source: 'steam',
              coverImage: gameWithMeta?.image,
            }
          );
        });

        if (notifiedKey) {
          try {
            const updatedNotified = [...alreadyNotified, ...newlyFound.map(o => o.appId)];
            localStorage.setItem(notifiedKey, JSON.stringify(updatedNotified));
          } catch (e) { /* noop */ }
        }
      }
    });
  }, [settled, libraryTab, steamGames.length, activeUser?.settings?.steamId, t]);

  return {
    steamGames,
    setSteamGames,
    steamGamesRef,
    epicGames,
    setEpicGames,
    epicGamesRef,
    xboxGames,
    setXboxGames,
    xboxGamesRef,
    installedSteamAppIds,
    loadingSteam,
    loadingEpic,
    loadingXbox,
    wishlistDeals,
    steamDownloads,
    downloadsByAppId,
    downloadingSteamGames,
    isSteamTrackedGame,
    getEffectiveSteamGames,
    epicInstalls,
    downloadsByAppName,
    scheduleEpicSyncOnResume: () => { pendingEpicSyncOnResumeRef.current = true; },
  };
}
