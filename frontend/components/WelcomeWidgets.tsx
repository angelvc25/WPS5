import { useTranslation } from '@/contexts/LanguageContext';
import { useIntroDone } from '@/hooks/useLauncherSettled';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { openWebLink } from '../services/linkService';
import { getOnlineSession, subscribeOnlineSession } from '../services/onlineAccountService';
import { fetchUserTrophies, type TrophyGameSummary } from '../services/onlineTrophiesService';
import { formatPlaytime } from '../services/playtimeService';
import { fetchSteamFriends, SteamFriend } from '../services/steamFriendsService';
import { buildSteamRunUrl } from '../services/steamLaunchService';
import { fetchSteamNewsByName, formatSteamDate, SteamNewsItem } from '../services/steamNewsService';
import { fetchSteamStoreOffers } from '../services/steamSpecialsService';
import { fetchStoreOffers, StoreOffer } from '../services/storeService';
import { toastService } from '../services/toastService';
import { ScaleFadeBorder } from './AnimatedSpinningBorders';
import PSIcon from './PSIcon';
import { PSIcons } from '@/constants/psIcons';
import SpinningBorderWidgets from './SpinningBorderWidgets';
import type { WidgetLayoutItem } from '@/services/widgetLayout';
import { getWidgetMaxSize } from './WidgetEditPanel';

/** Borde giratorio animado para widgets del home. Usa ScaleFadeBorder (enter/exit) + SpinningBorderSearch. */
const WidgetFocusBorder: React.FC<{ cardH: number }> = ({ cardH }) => {
  if (Platform.OS !== 'web') return null;
  // spread pequeño para que el borde no sobresalga demasiado en widgets pequeños
  const spread = Math.round(cardH * 6 / 152);
  const radius = Math.round(cardH * 22 / 152);
  return (
    <ScaleFadeBorder fromScaleX={1.02} fromScaleY={1.08}>
      <SpinningBorderWidgets size={cardH} spread={spread} borderRadius={radius} />
    </ScaleFadeBorder>
  );
};

export interface WelcomeWidgetsHandle {
  /** Ejecuta sobre el amigo actualmente mostrado la misma acciÃ³n que el clic del widget
   * (lanzar el mismo juego que estÃ¡ jugando, o abrir su perfil de Steam). Pensado para
   * ser invocado desde el manejador de teclado/mando de index.tsx. */
  triggerFriendAction: () => void;
  cycleResult: (id: 'store' | 'news', direction: -1 | 1) => void;
  openResult: (id: 'store' | 'news') => void;
}

interface WelcomeWidgetsProps {
  notices: import('@/services/systemNotices').SystemNotice[];
  focusArea: string;
  focusIndex: number;
  setFocusArea: (area: any) => void;
  setFocusIndex: (index: number) => void;
  setHomeBgModalVisible: (visible: boolean) => void;
  setAddModalVisible: (visible: boolean) => void;
  setRandomSelectorVisible: (visible: boolean) => void;
  gamepadInfo: { connected: boolean; name: string; battery: number };
  storageInfo: {
    percent: number;
    freeGB: number;
    /** Lista de discos locales detectados (máx. 3). Si está vacía, se usa percent/freeGB como fallback. */
    disks?: { name: string; percent: number; freeGB: number; totalGB: number }[];
    /** Opcionales: si los tienes, el widget ampliado los usa en vez de estimarlos. */
    totalGB?: number;
    gamesGB?: number;
    mediaGB?: number;
    savesGB?: number;
    otherGB?: number;
  };
  lastPlayedGame: any;
  activeUser: any;
  handleLaunchApp: (item: any) => void;
  windowWidth: number;
  windowHeight: number;
  // Styles passed from index
  columns: WidgetLayoutItem[][];
  onMoveTo: (slot: number) => void;
  /** Map of widget id -> size (0 normal, 1 ampliado, 2 ampliado al máximo). */
  widgetSizes?: Record<string, number>;
  isMoveMode?: boolean;
  movingWidgetId?: string | null;
  /** Id del widget que se está editando en WidgetEditPanel (con foco). Si viene definido y está
   *  visible en el grid, el resto de widgets se atenúan para resaltarlo. null = sin atenuar. */
  editingWidgetId?: string | null;
  editingSlot: number;
  /** Ofertas de tienda ya resueltas desde index.tsx (respeta storeSource del usuario). */
  externalStoreOffers?: StoreOffer[];
  /** Fuente de la tienda configurada en ajustes ('ps5' | 'steam'). */
  storeSource?: 'ps5' | 'steam';
  /** Abre la vista de trofeos completa al pulsar el widget de trofeos. */
  onOpenTrophies?: () => void;
}

/** Opacidad de los widgets NO enfocados mientras el panel de edición está abierto. */
const EDIT_DIM_OPACITY = 0.25;
/** Duración (ms) y curva de las transiciones: atenuado y cambio de tamaño (alto de la tarjeta). */
const EDIT_FADE_MS = 280;
const RESIZE_MS = 380;
const EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

/** Margen (px) que se deja alrededor de los widgets para que el ScrollView no recorte bordes/brillos/flechas. */
const SCROLL_BLEED = 8;

/** "Hace 1 día", "Hace 3 horas"... a partir de un timestamp (segundos o ms). Usa el idioma del navegador. */
const formatTimeAgo = (ts?: number): string => {
  if (!ts || !isFinite(ts)) return '';
  try {
    const ms = ts < 1e12 ? ts * 1000 : ts;
    const diffSec = Math.round((ms - Date.now()) / 1000);
    const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'always' });
    const units: [Intl.RelativeTimeFormatUnit, number][] = [['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [unit, secs] of units) {
      if (Math.abs(diffSec) >= secs) return rtf.format(Math.round(diffSec / secs), unit);
    }
    return new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(0, 'second');
  } catch { return ''; }
};

/** Datos de trofeos del usuario (se cargan dinámicamente desde el backend). */


// ─── PS5 Move Mode Arrows ────────────────────────────────────────────────────
function MoveModeArrows({ scale }: { scale: number }) {
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', zIndex: 30 }]}>
      {(['top', 'right', 'bottom', 'left'] as const).map((edge, i) => (
        <View key={edge} style={{
          position: 'absolute', [edge]: -(i % 2 ? 45 : 41) * scale,
          borderLeftWidth: 11 * scale, borderRightWidth: 11 * scale, borderBottomWidth: 15 * scale,
          borderColor: 'transparent', borderBottomColor: '#eee', transform: [{ rotate: (i * 90) + 'deg' }],
        }} />
      ))}
    </View>
  );
}

// Caché a nivel de módulo para los amigos de Steam.
// Persiste aunque WelcomeWidgets se desmonte y monte al navegar entre la tarjeta de Bienvenida y los juegos en el carrusel.
const globalFriendsGameCache = new Map<string, string>(); // steamid -> gameextrainfo
let globalFriendsInitializedForSteamId: string | null = null;
let globalCachedFriends: SteamFriend[] = [];

export const WelcomeWidgets = forwardRef<WelcomeWidgetsHandle, WelcomeWidgetsProps>(({
  focusArea,
  focusIndex,
  setFocusArea,
  setFocusIndex,
  setHomeBgModalVisible,
  setAddModalVisible,
  setRandomSelectorVisible,
  gamepadInfo,
  storageInfo,
  lastPlayedGame,
  activeUser,
  handleLaunchApp,
  windowWidth,
  windowHeight,
  columns,
  onMoveTo,
  widgetSizes,
  isMoveMode = false,
  movingWidgetId = null,
  editingWidgetId = null,
  editingSlot,
  notices,
  externalStoreOffers,
  storeSource = 'ps5',
  onOpenTrophies,
}: WelcomeWidgetsProps, ref) => {

  /** 0 | 1 | 2, respetando el máximo permitido para ese widget. */
  const getSize = (id: string): 0 | 1 | 2 => {
    const v = Math.round(widgetSizes?.[id] ?? 0);
    return Math.max(0, Math.min(getWidgetMaxSize(id), v)) as 0 | 1 | 2;
  };
  const editing = editingWidgetId != null;
  const previewScale = Math.min(windowWidth / 1920, windowHeight / 1080);
  const px = (n: number) => Math.round(n * previewScale);
  const widgetWidth = px(504);
  const columnGap = px(24);
  const inset = isMoveMode ? (windowWidth - widgetWidth) / 2 : px(180);
  // Keep looking at the same column after the selected widget is switched off.
  const focusedColumn = Math.floor((editing ? editingSlot : focusIndex) / 3);
  const { t, language } = useTranslation();
  const horizontalScrollRef = useRef<ScrollView>(null);

  const scrollColumn = editing || isMoveMode ? Math.max(0, focusedColumn)
    : focusArea === 'welcome_widgets' ? Math.max(0, focusedColumn - 2) : 0;
  const scrollX = scrollColumn * (widgetWidth + columnGap);
  React.useLayoutEffect(() => {
    horizontalScrollRef.current?.scrollTo({ x: scrollX, animated: !isMoveMode });
  }, [scrollX, isMoveMode]);

  const introDone = useIntroDone();
  const [newsIndex, setNewsIndex] = useState(0);
  const [realNews, setRealNews] = useState<SteamNewsItem[]>([]);
  // Usa las ofertas externas pasadas desde index.tsx (que ya respetan storeSource del usuario).
  // Si no vienen externas (backward compat), carga PS5 Store como fallback.
  const [internalStoreOffers, setInternalStoreOffers] = useState<StoreOffer[]>([]);
  const storeOffers = externalStoreOffers && externalStoreOffers.length > 0 ? externalStoreOffers : internalStoreOffers;
  const [activeOfferIndex, setActiveOfferIndex] = useState(0);

  // --- Mandos conectados (todos los que reporta la Gamepad API) ---
  // La Gamepad API NO expone la batería: se obtiene aparte por HID (ver psBatteries más abajo).
  // Los mandos sin dato real muestran su anillo y número sin porcentaje.
  const [pads, setPads] = useState<{ index: number; id: string; name: string }[]>([]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.getGamepads) return;

    const scan = () => {
      const list = Array.from(navigator.getGamepads())
        .filter((g): g is Gamepad => !!g && g.connected)
        .map((g) => ({ index: g.index, id: g.id, name: (g.id || '').split('(')[0].trim() }));
      setPads((prev) => {
        const key = (l: typeof list) => l.map((p) => `${p.index}:${p.id}`).join('|');
        return key(prev) === key(list) ? prev : list;
      });
    };

    scan();
    const timer = setInterval(scan, 1500);
    window.addEventListener('gamepadconnected', scan);
    window.addEventListener('gamepaddisconnected', scan);
    return () => {
      clearInterval(timer);
      window.removeEventListener('gamepadconnected', scan);
      window.removeEventListener('gamepaddisconnected', scan);
    };
  }, []);

  // Batería real de mandos PlayStation (DualShock 4 / DualSense) leída por HID en el proceso
  // principal de Electron (electronAPI.getPsBatteries, ver psBattery.js). Se refresca cada 30 s.
  const [psBatteries, setPsBatteries] = useState<
    { productId: number; battery: number | null; charging: boolean }[]
  >([]);

  useEffect(() => {
    if (!introDone) return;
    const api = Platform.OS === 'web' ? (window as any)?.electronAPI : null;
    if (!api?.getPsBatteries) return;
    let cancelled = false;
    const load = () =>
      api.getPsBatteries()
        .then((list: any) => { if (!cancelled && Array.isArray(list)) setPsBatteries(list); })
        .catch(() => { });
    load();
    const timer = setInterval(load, 30000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [introDone]);

  // Si el escaneo no ve nada pero el hook sí, se usa el del hook como mando 1.
  // El mando activo (el que lee el hook, identificado por gamepadInfo.name === g.id) va primero.
  // La batería se empareja por Product ID (el id de la Gamepad API trae "Product: 09cc"); si hay
  // varios mandos iguales se asignan en orden. Sin dato real queda null (el anillo muestra "—").
  const effectivePads: { index: number; name: string; battery: number | null; charging: boolean }[] = (() => {
    const pool = [...psBatteries];
    const takeFor = (id: string) => {
      const m = /Product:\s*([0-9a-f]{4})/i.exec(id || '');
      if (!m) return null;
      const pid = parseInt(m[1], 16);
      const i = pool.findIndex((b) => b.productId === pid);
      return i >= 0 ? pool.splice(i, 1)[0] : null;
    };
    if (pads.length === 0) {
      if (!gamepadInfo.connected) return [];
      const hit = takeFor(gamepadInfo.name);
      return [{
        index: 0,
        name: gamepadInfo.name.split('(')[0].trim(),
        battery: hit?.battery ?? null,
        charging: hit?.charging ?? false,
      }];
    }
    const activeFirst = [...pads].sort(
      (a, b) => Number(b.id === gamepadInfo.name) - Number(a.id === gamepadInfo.name)
    );
    return activeFirst.map((p) => {
      const hit = takeFor(p.id);
      return { index: p.index, name: p.name, battery: hit?.battery ?? null, charging: hit?.charging ?? false };
    });
  })();

  // Batería del mando activo (el primero de effectivePads) para el widget de tamaño normal.
  // null = conectado pero sin dato real (DS4Windows/Steam Input, mando no PlayStation…).
  const mainPad = effectivePads[0];
  const batteryReal: number | null = mainPad && mainPad.battery != null ? mainPad.battery : null;
  const batteryPct = batteryReal != null ? Math.round(batteryReal * 100) : null;
  const batteryColor = batteryPct == null ? '#FFFFFF' : batteryPct <= 20 ? '#FF3B30' : batteryPct <= 50 ? '#FF9500' : '#4CD964';
  const batteryIcon = mainPad?.charging
    ? 'battery-charging'
    : batteryPct == null || batteryPct > 50 ? 'battery-full' : batteryPct > 20 ? 'battery-half' : 'battery-dead';


  useEffect(() => {
    if (!introDone) return;
    fetchSteamNewsByName('Helldivers 2', language).then(data => {
      if (data && data.length > 0) {
        setRealNews(data);
      }
    });
  }, [introDone, language]);

  // Solo carga internamente si no vienen ofertas externas (fallback para uso sin index.tsx)
  useEffect(() => {
    if (!introDone || externalStoreOffers?.length) return;
    const loader = storeSource === 'steam' ? fetchSteamStoreOffers() : fetchStoreOffers();
    loader.then(data => {
      if (data && data.length > 0) {
        setInternalStoreOffers(data);
      }
    });
  }, [introDone, externalStoreOffers, storeSource]);

  // --- Trofeos de la cuenta con sesión iniciada ---
  const [userTrophies, setUserTrophies] = useState<TrophyGameSummary[]>([]);
  const [trophiesLoading, setTrophiesLoading] = useState(false);

  useEffect(() => {
    if (!introDone) return;
    let cancelled = false;
    const loadTrophies = async () => {
      setTrophiesLoading(true);
      try {
        const session = getOnlineSession();
        const onlineUserId = session?.user?.id || (activeUser?.settings as any)?.onlineUserId as string | undefined;
        let summaries: TrophyGameSummary[] = [];
        if (onlineUserId) {
          const res = await fetchUserTrophies(onlineUserId).catch(() => null);
          if (res?.visible && Array.isArray(res.trophies)) {
            summaries = res.trophies;
          }
        }
        if (!cancelled) {
          setUserTrophies(summaries);
        }
      } catch {
        if (!cancelled) setUserTrophies([]);
      } finally {
        if (!cancelled) setTrophiesLoading(false);
      }
    };

    loadTrophies();
    const unsubscribe = subscribeOnlineSession(() => {
      loadTrophies();
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [introDone, activeUser?.id]);

  const trophyTotals = useMemo(() => {
    const acc = { total: 0, unlocked: 0, platinum: 0, gold: 0, silver: 0, bronze: 0 };
    for (const g of userTrophies) {
      acc.total += Number(g.total || 0);
      acc.unlocked += Number(g.unlocked || 0);
      acc.platinum += Number(g.platinum || 0);
      acc.gold += Number(g.gold || 0);
      acc.silver += Number(g.silver || 0);
      acc.bronze += Number(g.bronze || 0);
    }
    return acc;
  }, [userTrophies]);

  const trophyPct = trophyTotals.total > 0
    ? Math.round((trophyTotals.unlocked * 100) / trophyTotals.total)
    : 0;

  // --- Amigos de Steam ---
  const steamId = activeUser?.settings?.steamId;
  const [friends, setFriends] = useState<SteamFriend[]>(() => {
    return globalFriendsInitializedForSteamId === steamId ? globalCachedFriends : [];
  });
  const [loadingFriends, setLoadingFriends] = useState(false);

  const FRIENDS_REFRESH_MS = 30000; // refresca cada 30s para no saturar memoria/red

  useEffect(() => {
    if (!introDone) return;
    if (!steamId) {
      setFriends([]);
      globalFriendsGameCache.clear();
      globalFriendsInitializedForSteamId = null;
      globalCachedFriends = [];
      return;
    }

    if (globalFriendsInitializedForSteamId && globalFriendsInitializedForSteamId !== steamId) {
      globalFriendsGameCache.clear();
      globalFriendsInitializedForSteamId = null;
      globalCachedFriends = [];
      setFriends([]);
    }

    const GLOBAL_STEAM_API_KEY = process.env.EXPO_PUBLIC_STEAM_API_KEY || 'B1F361EA3C07B455DC8B0D06ED179B00';

    let cancelled = false;
    const load = (showLoading: boolean) => {
      if (showLoading && globalCachedFriends.length === 0) setLoadingFriends(true);
      fetchSteamFriends(GLOBAL_STEAM_API_KEY, steamId)
        .then((data) => {
          if (cancelled) return;

          if (data && data.length > 0) {
            const isFirstRun = globalFriendsInitializedForSteamId !== steamId;

            // Solo notificamos cambios de juego en comprobaciones posteriores (no en la carga inicial
            // ni cada vez que se vuelve a montar el widget al pasar por la tarjeta de bienvenida)
            if (!isFirstRun) {
              data.forEach((friend) => {
                const wasPlaying = globalFriendsGameCache.get(friend.steamid);
                const nowPlaying = friend.gameextrainfo;
                // Solo notifica si ya teníamos registro del amigo, antes NO jugaba (o jugaba otra cosa) y ahora sí
                if (nowPlaying && wasPlaying !== undefined && wasPlaying !== nowPlaying) {
                  toastService.show(t('notifiactions.friendPlaying', { friendName: friend.personaname, gameName: nowPlaying }), {
                    icon: require('@/assets/images/amigos.png'),
                    source: 'steam',
                  });
                }
              });
            }

            // Actualizamos la caché con el juego actual de cada amigo
            data.forEach((f) => {
              globalFriendsGameCache.set(f.steamid, f.gameextrainfo || '');
            });
            globalFriendsInitializedForSteamId = steamId;
          }

          globalCachedFriends = data;
          setFriends(data);
        })
        .finally(() => { if (!cancelled && showLoading) setLoadingFriends(false); });
    };

    load(true);
    const interval = setInterval(() => load(false), FRIENDS_REFRESH_MS);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [introDone, steamId]);

  const topFriend = friends[0] || null;
  const onlineFriendsCount = friends.filter(f => f.personastate > 0 || f.gameextrainfo).length;

  // Función extra: Steam no expone públicamente el lobbyid de la partida de un
  // amigo, así que "unirse" directo a su sesión no es posible vía URL (por eso
  // "steam://friends/joingame/..." nunca hacía nada). En su lugar, si el amigo
  // está jugando algo, lanzamos TU copia de ese mismo juego (steam://rungameid,
  // el mismo mecanismo que ya usa el resto de la app para lanzar juegos). Si no
  // está jugando, abrimos su perfil de amigo dentro del cliente de Steam.
  const handleFriendAction = async (friend: SteamFriend | null) => {
    if (!friend) {
      // Sin amigo específico (o sin cuenta conectada): abre el panel general de amigos de Steam.
      const ok = await openWebLink('steam://friends/status');
      if (!ok) toastService.show(t('notifications.noFriendSteam'), { source: 'steam' });
      return;
    }

    if (friend.gameextrainfo && friend.gameid) {
      const url = buildSteamRunUrl(friend.gameid);
      console.log('[Friends widget] Lanzando el mismo juego que', friend.personaname, '→', url);
      const ok = await openWebLink(url);
      if (!ok) toastService.show(t('notifications.noLaunchFriendGame', { friendGame: friend.gameextrainfo }), { source: 'steam' });
    } else {
      const url = `steam://url/SteamIDFriendsPage/${friend.steamid}`;
      console.log('[Friends widget] Abriendo perfil de', friend.personaname, '→', url);
      const ok = await openWebLink(url);
      if (!ok) toastService.show(t('notifications.friendProfile'), { source: 'steam' });
    }
  };

  // Permite que index.tsx dispare esta misma acción desde el manejador de
  // teclado/mando (Enter / botón X), igual que ya se hace con LibraryGridHandle.
  const activeNews = realNews[newsIndex] ?? realNews[0];
  const activeOffer = storeOffers[activeOfferIndex] ?? storeOffers[0];
  const cycleResult = (id: 'store' | 'news', delta: -1 | 1) => {
    const count = id === 'news' ? realNews.length : storeOffers.length;
    if (count < 2) return;
    const setIndex = id === 'news' ? setNewsIndex : setActiveOfferIndex;
    setIndex(i => ((i < count ? i : 0) + count + delta) % count);
  };
  const openResult = (id: 'store' | 'news') => {
    const url = id === 'news' ? activeNews?.url : activeOffer?.url ||
      (storeSource === 'steam' ? 'https://store.steampowered.com' : 'https://store.playstation.com');
    if (url) Linking.openURL(url);
  };
  useImperativeHandle(ref, () => ({
    cycleResult, openResult,
    triggerFriendAction: () => {
      handleFriendAction(topFriend);
    },
  }));

  useEffect(() => {
    if (storeOffers.length <= 1 || focusArea === 'welcome_widgets' || editing) return;
    const timer = setInterval(() => {
      setActiveOfferIndex(prev => (prev + 1) % storeOffers.length);
    }, 8000);
    return () => clearInterval(timer);
  }, [storeOffers.length, focusArea, editing]);

  const styles = useMemo(() => {
    const scaleW = windowWidth / 1920;
    const scaleH = windowHeight / 1080;

    const scale = previewScale * 1.3;

    const s = (px: number) => Math.max(1, Math.round(px * scale));
    const sH = (px: number) => Math.max(1, Math.round(px * Math.min(Math.max(scaleH, 0.6), 1.25)));
    const sW = (px: number) => Math.max(1, Math.round(px * Math.min(Math.max(scaleW, 0.6), 1.25)));


    /// ANCHO WIDGETS

    return StyleSheet.create({
      widgetGrid: {
        paddingHorizontal: 0,
        paddingTop: s(10),
        gap: s(10),
        width: 'auto',
      },
      widgetTouchable: {
        width: widgetWidth,
      },
      widgetRow: {
        flexDirection: 'row',
        gap: s(15),
        marginBottom: s(10),
      },
      welcomeWidgetCard: {
        // Alto fijo e idéntico para TODOS los widgets (evita que el contenido lo cambie).
        // Nota: en react-native-web `flex: 1` pone flex-basis 0 y anula `height`.
        width: '100%',
        height: sH(100),
        minHeight: sH(100),
        maxHeight: sH(100),
        flexGrow: 0,
        flexShrink: 0,
        borderRadius: s(12),
        padding: s(13),
        overflow: 'visible',
        position: 'relative',
        justifyContent: 'center',
        backgroundColor: 'var(--wps-accent-widgets, #0d1015)',
        // Animación suave al ampliar / reducir (los 3 tamaños). El alto real llega inline desde cardSizeStyle.
        ...(Platform.OS === 'web'
          ? {
            transitionProperty: 'height, min-height, max-height',
            transitionDuration: `${RESIZE_MS}ms`,
            transitionTimingFunction: EASING,
          }
          : null),
      } as any,
      welcomeWidgetCardFocused: {
        //borderColor: '#FFFFFF',
        //borderWidth: 1.5,
      } as any,
      welcomeWidgetCardBeingMoved: {

        borderRadius: s(12),
        backgroundColor: '#121622',
      } as any,
      widgetTitle: {
        color: '#FFFFFF',
        fontSize: s(17),
        fontFamily: 'SSTMedium',
        fontWeight: '500',
        letterSpacing: 0.1,
      },
      widgetSubtitle: {
        color: 'rgba(224, 224, 224, 1)',
        fontFamily: 'SSTRg',
        fontSize: s(14),
        marginTop: 1,
      },
      textStack: {
        flex: 1,
        justifyContent: 'center',
      },
      widgetBadge: {
        color: 'rgba(224, 224, 224, 1)',
        fontFamily: 'SSTMedium',
        fontSize: s(15),
        fontWeight: '500',
      },
      widgetIconWrap: {
        width: s(37),
        height: s(37),
        borderRadius: s(18),
        backgroundColor: 'rgba(255,255,255,0.07)',
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.06)',
      },
      avatarMensajes: {
        width: '100%',
        height: '100%',
        borderRadius: 100,
      },
      quickOptionsContainer: {
        width: sW(200),
        position: 'absolute',
        right: sW(50),
        bottom: 0,
        gap: s(25),
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'flex-end',
      },
    });
  }, [windowWidth, windowHeight, editing, previewScale, widgetWidth]);

  // ─── Tamaños (L1/R1) ───────────────────────────────────────────────────────
  const metrics = useMemo(() => {
    const scaleW = windowWidth / 1920;
    const scaleH = windowHeight / 1080;
    const scale = previewScale * 1.3;
    const s = (px: number) => Math.max(1, Math.round(px * scale));
    const sH = (px: number) => Math.max(1, Math.round(px * Math.min(Math.max(scaleH, 0.6), 1.25)));
    return {
      s,
      cardH: Math.round(152 * previewScale),
      // Escala de medidas FIJAS del contenido (iconos, avatares, imágenes) en proporción al alto de la tarjeta.
      // Con 'cardH' se encogen igual que la tarjeta; antes quedaban en px fijos y se salían por debajo de 1080p.
      vs: (px: number) => Math.max(1, Math.round((px * 150 * previewScale) / 100)),
      vGap: columnGap,
      colGap: columnGap,           // separación horizontal entre columnas
    };
  }, [windowWidth, windowHeight, editing, previewScale, columnGap]);

  /** Tamaño 0 = 1 fila, 1 = 2 filas, 2 = 3 filas de alto. */
  const rowsFor = (id: string) => getSize(id) + 1;
  const heightForRows = (rows: number) => rows * metrics.cardH + (rows - 1) * metrics.vGap;
  const cardSizeStyle = (id: string) => {
    const h = heightForRows(rowsFor(id));
    return { height: h, minHeight: h, maxHeight: h } as any;
  };

  const editDimStyle = (dimmed: boolean): any => ({
    opacity: dimmed ? EDIT_DIM_OPACITY : 1,
    ...(Platform.OS === 'web'
      ? {
        transitionProperty: 'opacity',
        transitionDuration: `${EDIT_FADE_MS}ms`,
        transitionTimingFunction: EASING,
      }
      : null),
  });

  // Fade-in del contenido ampliado. Cada raíz lleva key={id-tamaño}, así que al cambiar de nivel
  // se remonta y reproduce la animación mientras la tarjeta crece / se encoge.
  const expandedIn: any =
    Platform.OS === 'web'
      ? {
        animationName: 'wc-expand-in',
        animationDuration: `${RESIZE_MS}ms`,
        animationDelay: '70ms',
        animationTimingFunction: EASING,
        animationFillMode: 'backwards',
      }
      : null;

  // Trofeos ampliado (tamaños 1 y 2): trofeos grandes + nivel con barra de progreso
  const renderTrophiesExpanded = () => {
    const { s } = metrics;
    const items = [
      { img: require('@/assets/images/platino.png'), n: trophyTotals.platinum },
      { img: require('@/assets/images/oro.png'), n: trophyTotals.gold },
      { img: require('@/assets/images/plata.png'), n: trophyTotals.silver },
      { img: require('@/assets/images/bronce.png'), n: trophyTotals.bronze },
    ];
    return (
      <View key={`trophies-${getSize('trophies')}`} style={[{ flex: 1, zIndex: 10, position: 'relative' }, expandedIn]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <Image source={require('@/assets/images/logo-trophy.png')} contentFit="contain" style={{ width: 20, height: 20 }} />
            <Text style={styles.widgetTitle}>{t('widgets.trophies')}</Text>
          </View>
          <Text style={styles.widgetBadge}>Total: {trophyTotals.unlocked}</Text>
        </View>

        {/* Cuerpo: ocupa el espacio sobrante y centra los trofeos verticalmente */}
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' }}>
          {items.map((it, i) => (
            <View key={i} style={{ alignItems: 'center', gap: 6 }}>
              <Image source={it.img} contentFit="contain" style={{ width: s(46), height: s(46) }} />
              <Text style={{ color: '#FFF', fontSize: s(17), fontFamily: 'SSTBold' }}>{it.n}</Text>
            </View>
          ))}
        </View>

        {/* Pie: nivel + % + barra de progreso */}
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: s(24), height: s(24), borderRadius: s(12), backgroundColor: '#a9483f', alignItems: 'center', justifyContent: 'center' }}>
                <MaterialCommunityIcons name="trophy" size={s(14)} color="#FFF" />
              </View>
              <Text style={styles.widgetSubtitle}>{t('onlineProfile.trophiesWon')}: {trophyTotals.unlocked}</Text>
            </View>
            <Text style={styles.widgetSubtitle}>{trophyPct} %</Text>
          </View>
          <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.2)', overflow: 'hidden' }}>
            <View style={{ height: '100%', width: `${trophyPct}%`, backgroundColor: '#FFFFFF' }} />
          </View>
        </View>
      </View>
    );
  };

  // Tienda ampliada (tamaños 1 y 2): la imagen ocupa la tarjeta; título arriba, oferta abajo
  const renderStoreExpanded = () => {
    const { s } = metrics;
    return (
      <View key={`store-${getSize('store')}`} style={[{ flex: 1, justifyContent: 'space-between', zIndex: 10, position: 'relative' }, expandedIn]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {storeSource === 'steam' ? (
            <Image source={require('@/assets/images/SteamStore.png')} contentFit="contain" style={{ width: 18, height: 18 }} />
          ) : (
            <Image source={require('@/assets/images/PlaystationStore_copi.png')} contentFit="cover" style={{ width: 18, height: 18 }} />
          )}
          <Text style={styles.widgetTitle}>{storeSource === 'steam' ? 'Steam Store' : t('widgets.store')}</Text>
        </View>
        <View>
          <Text style={{ color: '#FFF', fontSize: s(15), fontFamily: 'SSTLight' }} numberOfLines={1}>
            {activeOffer ? activeOffer.title : t('widgets.latestOffers')}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 }}>
            {activeOffer?.discountPercent && (
              <View style={{ backgroundColor: '#0070D1', paddingHorizontal: 3, paddingVertical: 1, borderRadius: 3 }}>
                <Text style={{ color: '#fff', fontSize: 10, fontFamily: 'SSTBold' }}>-{activeOffer.discountPercent}%</Text>
              </View>
            )}
            <Text style={{ fontSize: 13, fontFamily: 'SSTBold', color: '#fff' }} numberOfLines={1}>
              {activeOffer ? activeOffer.price : 'US$69.99'}
            </Text>
            {activeOffer?.originalPrice && (
              <Text style={{ fontSize: 11, fontFamily: 'SSTLight', color: 'rgba(255,255,255,0.5)', textDecorationLine: 'line-through' }} numberOfLines={1}>
                {activeOffer.originalPrice}
              </Text>
            )}
          </View>
        </View>
      </View>
    );
  };

  // Batería ampliada (tamaño 1 = 6 anillos, tamaño 2 = 9 anillos; 3 por fila)
  const renderControllersExpanded = () => {
    const { s } = metrics;
    const size = getSize('controller');
    const nRows = size + 1;
    const perRow = 3;
    const pad = s(13);
    const gapV = s(10);
    const innerW = widgetWidth - pad * 2;
    const availH = heightForRows(nRows) - pad * 2;
    const diam = Math.max(
      20,
      Math.min(s(84), Math.floor((availH - (nRows - 1) * gapV) / nRows), Math.floor(innerW / perRow) - 6)
    );
    const k = diam / 80;

    const colorFor = (pct: number) => (pct <= 20 ? '#FF3B30' : pct <= 50 ? '#FF9500' : '#4CD964');

    const renderRing = (idx: number) => {
      const p = effectivePads[idx];
      const pct = p && p.battery != null ? Math.round(p.battery * 100) : null;
      const color = pct != null ? colorFor(pct) : '#FFFFFF';
      const icon = p?.charging
        ? 'battery-charging'
        : pct == null || pct > 50 ? 'battery-full' : pct > 20 ? 'battery-half' : 'battery-dead';
      return (
        <View key={idx} style={{ width: diam, height: diam, justifyContent: 'center', alignItems: 'center' }}>
          {Platform.OS === 'web' ? (
            <>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  borderRadius: '50%',
                  background: p
                    ? pct != null
                      ? `conic-gradient(${color} ${pct}%, rgba(255,255,255,0.1) 0)`
                      : 'rgba(255,255,255,0.35)' // conectado, sin dato de batería
                    : 'rgba(255,255,255,0.1)',
                  zIndex: 0,
                }}
              />
              <div style={{ position: 'absolute', inset: Math.max(3, Math.round(4 * k)), borderRadius: '50%', background: 'var(--wps-accent-widgets, #0d1015)', zIndex: 1 }} />
            </>
          ) : (
            <View
              style={{
                position: 'absolute',
                top: 0, left: 0, right: 0, bottom: 0,
                borderRadius: diam / 2,
                borderWidth: 3,
                borderColor: p ? color : 'rgba(255,255,255,0.12)',
                backgroundColor: 'var(--wps-accent-widgets, #0d1015)',
              }}
            />
          )}
          {p && (
            <View style={{ zIndex: 2, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#FFF', fontSize: Math.round(14 * k), fontFamily: 'SSTMedium', marginBottom: 2 }}>
                {idx + 1}
              </Text>
              <Image
                source={require('@/assets/images/controller2.png')}
                style={{ width: Math.round(35 * k), height: Math.round(35 * k), tintColor: '#FFF' }}
                contentFit="contain"
              />
              {pct != null ? (
                <Ionicons name={icon as any} size={Math.round(16 * k)} color={color} />
              ) : (
                <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: Math.round(11 * k), fontFamily: 'SSTLight' }}>—</Text>
              )}
            </View>
          )}
        </View>
      );
    };

    return (
      <View key={`controller-${getSize('controller')}`} style={[{ flex: 1, zIndex: 10, position: 'relative', justifyContent: 'center', gap: gapV }, expandedIn]}>
        {Array.from({ length: nRows }).map((_, r) => (
          <View key={r} style={{ flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center' }}>
            {Array.from({ length: perRow }).map((__, c) => renderRing(r * perRow + c))}
          </View>
        ))}
      </View>
    );
  };

  // Almacenamiento ampliado
  // · Size 1 → layout original PS5: 1 disco, barra multicolor + categorías
  // · Size 2/3 → multi-disco (hasta 3), elementos pegados arriba + consejo en size 2
  const renderStorageExpanded = () => {
    const { s } = metrics;
    const size = getSize('storage');
    const fmt = (gb: number) => `${gb >= 100 ? gb.toFixed(1) : gb.toFixed(2)} GB`;

    // ── SIZE 1: layout original (un solo disco, estilo PS5) ──────────────────
    if (size === 1) {
      const free = storageInfo.freeGB > 0 ? storageInfo.freeGB : 36.47;
      const usedPct = storageInfo.percent > 0 && storageInfo.percent < 100 ? storageInfo.percent : 65;
      const total = storageInfo.totalGB && storageInfo.totalGB > 0
        ? storageInfo.totalGB
        : free / (1 - usedPct / 100);
      const used = Math.max(0, total - free);
      const games = storageInfo.gamesGB ?? used * 0.78;
      const media = storageInfo.mediaGB ?? used * 0.04;
      const saves = storageInfo.savesGB ?? used * 0.03;
      const other = storageInfo.otherGB ?? used * 0.15;
      const parts = [
        { key: 'games', label: t('widgetEdit.storageGames'), gb: games, color: '#3aa0ff' },
        { key: 'media', label: t('widgetEdit.storageMedia'), gb: media, color: '#5b1fd1' },
        { key: 'saves', label: t('widgetEdit.storageSaves'), gb: saves, color: '#e8720c' },
        { key: 'other', label: t('widgetEdit.storageOthers'), gb: other, color: '#d9d9d9' },
      ];
      return (
        <View key={`storage-${getSize('storage')}`} style={[{ flex: 1, zIndex: 10, position: 'relative' }, expandedIn]}>
          {/* Cabecera */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: s(12) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <MaterialCommunityIcons name="harddisk" size={s(16)} color="#FFF" />
              <Text style={styles.widgetTitle}>{t('widgets.storage')}</Text>
            </View>
            <Ionicons name="information-circle" size={s(20)} color="#FFF" />
          </View>
          {/* Espacio libre + barra */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.35)' }} />
              <Text style={{ color: '#FFF', fontSize: s(15), fontFamily: 'SSTLight' }}>{t('widgets.freeSpace')}</Text>
            </View>
            <Text style={{ color: '#FFF', fontSize: s(15), fontFamily: 'SSTBold' }}>{fmt(free)}</Text>
          </View>
          <View style={{ height: s(10), borderRadius: s(5), backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden', flexDirection: 'row', marginBottom: s(10) }}>
            {parts.map((p) => (
              <View key={p.key} style={{ height: '100%', width: `${Math.max(0, Math.min(100, (p.gb / total) * 100))}%`, backgroundColor: p.color }} />
            ))}
          </View>
          {/* Categorías */}
          <View style={{ gap: s(6) }}>
            {parts.map((p) => (
              <View key={p.key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: p.color }} />
                  <Text style={{ color: '#FFF', fontSize: s(14), fontFamily: 'SSTLight' }}>{p.label}</Text>
                </View>
                <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: s(14), fontFamily: 'SSTLight' }}>{fmt(p.gb)}</Text>
              </View>
            ))}
          </View>
        </View>
      );
    }

    // ── SIZE 2 / 3: multi-disco, pegado arriba ───────────────────────────────
    const DISK_COLORS = ['#3aa0ff', '#5b1fd1', '#e8720c'];
    const disks = storageInfo.disks && storageInfo.disks.length > 0
      ? storageInfo.disks
      : [{
        name: 'C:',
        percent: storageInfo.percent > 0 ? storageInfo.percent : 65,
        freeGB: storageInfo.freeGB > 0 ? storageInfo.freeGB : 36.47,
        totalGB: storageInfo.totalGB ?? (storageInfo.freeGB > 0
          ? storageInfo.freeGB / (1 - (storageInfo.percent > 0 ? storageInfo.percent : 65) / 100)
          : 100),
      }];

    return (
      <View key={`storage-${getSize('storage')}`} style={[{ flex: 1, zIndex: 10, position: 'relative' }, expandedIn]}>
        {/* Cabecera */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: s(12) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MaterialCommunityIcons name="harddisk" size={s(16)} color="#FFF" />
            <Text style={styles.widgetTitle}>{t('widgets.storage')}</Text>
          </View>
          <Ionicons name="information-circle" size={s(20)} color="#FFF" />
        </View>

        {/* Bloques de discos — pegados arriba, sin flex:1/center */}
        <View style={{ gap: s(14) }}>
          {disks.map((disk, idx) => {
            const diskColor = DISK_COLORS[idx % DISK_COLORS.length];
            return (
              <View key={disk.name}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: diskColor }} />
                    <Text style={{ color: '#FFF', fontSize: s(14), fontFamily: 'SSTBold' }}>{disk.name}</Text>
                    <Text style={{ color: 'rgba(255,255,255,0.5)', fontSize: s(13), fontFamily: 'SSTLight' }}>— {t('widgets.freeSpace')}</Text>
                  </View>
                  <Text style={{ color: '#FFF', fontSize: s(14), fontFamily: 'SSTBold' }}>{fmt(disk.freeGB)}</Text>
                </View>
                <View style={{ height: s(10), borderRadius: s(5), backgroundColor: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
                  <View style={{ height: '100%', width: (Math.min(100, disk.percent) + '%') as any, backgroundColor: diskColor, borderRadius: s(5) }} />
                </View>
              </View>
            );
          })}
        </View>

        {/* Solo size 2: separador + consejo */}
        {size === 2 && (
          <View style={{ marginTop: 'auto' as any }}>
            <View style={{ height: 1, backgroundColor: 'rgba(255,255,255,0.2)', marginBottom: s(10) }} />
            <Text style={{ color: '#FFF', fontSize: s(13), fontFamily: 'SSTLight', lineHeight: s(20) }} numberOfLines={3}>
              {t('widgetEdit.storageHint')}
            </Text>
          </View>
        )}
      </View>
    );
  };


  // Amigos ampliado. Tamaño 1: fila de avatares + nombres (estilo PS5). Tamaño 2: lista con lo que juega cada uno.
  // Orden: jugando > en línea > desconectado.
  const renderFriendsExpanded = () => {
    const { s } = metrics;
    const size = getSize('friends');
    const rank = (f: SteamFriend) => (f.gameextrainfo ? 0 : f.personastate > 0 ? 1 : 2);
    const sorted = [...friends].sort((a, b) => rank(a) - rank(b));
    const pad = s(13);
    const innerW = widgetWidth - pad * 2;
    const availH = heightForRows(size + 1) - pad * 2;
    const isActive = (f: SteamFriend) => Boolean(f.gameextrainfo || f.personastate > 0);
    const avatarSrc = (f: SteamFriend) => (f.avatar ? { uri: f.avatar } : require('@/assets/images/amigos.png'));

    const header = (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
        <Image source={require('@/assets/images/amigos.png')} contentFit="contain" style={{ width: 30, height: 30, borderRadius: 5 }} />
        <Text style={styles.widgetTitle}>{t('widgets.friends')}</Text>
        {onlineFriendsCount > 0 && (
          <View style={{ marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: '#4CD964' }} />
            <Text style={{ color: '#FFFFFF', fontSize: 12, fontFamily: 'SSTBold' }}>{onlineFriendsCount}</Text>
          </View>
        )}
      </View>
    );

    if (sorted.length === 0) {
      return (
        <View key={`friends-${getSize('friends')}`} style={[{ flex: 1, zIndex: 10, position: 'relative' }, expandedIn]}>
          {header}
          <View style={{ flex: 1, justifyContent: 'center' }}>
            <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 12, fontFamily: 'SSTMediumIt' }} numberOfLines={2}>
              {!steamId ? t('widgets.connectSteamFriends') : (loadingFriends ? t('widgets.loadingFriends') : t('widgets.noFriends'))}
            </Text>
          </View>
        </View>
      );
    }

    if (size === 1) {
      const list = sorted.slice(0, 5);
      const gap = s(10);
      const diam = Math.max(24, Math.min(s(52), Math.floor((innerW - (list.length - 1) * gap) / list.length)));
      return (
        <View key={`friends-${getSize('friends')}`} style={[{ flex: 1, zIndex: 10, position: 'relative' }, expandedIn]}>
          {header}
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap }}>
            {list.map((f) => (
              <View
                key={f.steamid}
                style={{
                  width: diam, height: diam, borderRadius: diam / 2, overflow: 'hidden',
                  borderWidth: 2, borderColor: isActive(f) ? '#4CD964' : 'rgba(255,255,255,0.15)',
                  backgroundColor: 'rgba(255,255,255,0.08)',
                }}
              >
                <Image source={avatarSrc(f)} style={{ width: '100%', height: '100%' }} contentFit="cover" />
              </View>
            ))}
          </View>
          <Text style={styles.widgetSubtitle} numberOfLines={2}>
            {list.map((f) => f.personaname).join(', ')}
          </Text>
        </View>
      );
    }

    // Tamaño 2: tantas filas como quepan
    const avatarD = s(34);
    const rowH = avatarD + s(8);
    const headerH = s(34);
    const maxRows = Math.max(1, Math.floor((availH - headerH) / rowH));
    const list = sorted.slice(0, maxRows);
    return (
      <View key={`friends-${getSize('friends')}`} style={[{ flex: 1, zIndex: 10, position: 'relative' }, expandedIn]}>
        {header}
        <View style={{ flex: 1, justifyContent: 'center', gap: s(8) }}>
          {list.map((f) => (
            <View key={f.steamid} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View
                style={{
                  width: avatarD, height: avatarD, borderRadius: avatarD / 2, overflow: 'hidden',
                  borderWidth: 1, borderColor: isActive(f) ? '#4CD964' : 'rgba(255,255,255,0.1)',
                  backgroundColor: 'rgba(255,255,255,0.08)',
                }}
              >
                <Image source={avatarSrc(f)} style={{ width: '100%', height: '100%' }} contentFit="cover" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#FFF', fontSize: s(13), fontFamily: 'SSTMedium' }} numberOfLines={1}>{f.personaname}</Text>
                <Text style={styles.widgetSubtitle} numberOfLines={1}>
                  {f.gameextrainfo
                    ? t('widgets.playing', { game: f.gameextrainfo })
                    : (f.personastate > 0 ? t('widgets.online') : t('widgets.disconnected'))}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </View>
    );
  };

  // Degradado inferior para que el texto se lea sobre la imagen (solo web, como el resto de efectos)
  const renderScrim = () =>
    Platform.OS === 'web' ? (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          borderRadius: 12,
          background: 'linear-gradient(to top, rgba(0,0,0,0.9) 0%, rgba(0,0,0,0.4) 45%, rgba(0,0,0,0) 100%)',
          pointerEvents: 'none',
          zIndex: 2,
        }}
      />
    ) : null;

  // Noticias ampliado (tamaños 1 y 2): imagen a tarjeta completa, titular abajo
  const renderNewsExpanded = () => {
    const { s } = metrics;
    const item = activeNews;
    const imgSrc = item?.image_url ? { uri: item.image_url } : require('@/assets/images/Store.png');
    return (
      <>
        <Image
          source={imgSrc}
          style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 12, zIndex: 1 }}
          contentFit="cover"
          transition={300}
        />
        {renderScrim()}
        <View key={`news-${getSize('news')}`} style={[{ flex: 1, justifyContent: 'space-between', zIndex: 10, position: 'relative' }, expandedIn]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="megaphone" size={s(17)} color="#FFF" />
            <Text style={styles.widgetTitle}>{t('widgets.news')}</Text>
          </View>
          <View>
            <Text style={{ color: '#FFF', fontSize: s(17), fontFamily: 'SSTBold' }} numberOfLines={2}>
              {item ? item.title : t('widgets.discoverGames')}
            </Text>
            <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: s(14), fontFamily: 'SSTLight', marginTop: 4 }} numberOfLines={1}>
              {item ? `Helldivers 2 | ${formatSteamDate(item.date, language)}` : 'Apex Legends | Ayer'}
            </Text>
          </View>
        </View>
      </>
    );
  };

  // Jugados recientemente ampliado (tamaño 1: datos + trofeos en línea · tamaño 2: anillo de trofeos)
  const renderRecentExpanded = () => {
    const { s } = metrics;
    const g: any = lastPlayedGame;
    const size = getSize('recently_played');
    const minutes = Number(g?.playtimeMinutes ?? g?.playtime_forever ?? 0);
    const ago = formatTimeAgo(g?.lastPlayed);
    const sessions = typeof g?.sessions === 'number' ? g.sessions : (typeof g?.sessionCount === 'number' ? g.sessionCount : null);
    const trophiesEarned = Number(g?.trophiesEarned ?? 0);
    const trophiesTotal = Number(g?.trophiesTotal ?? 0);
    const hasTrophies = trophiesTotal > 0;
    const pct = hasTrophies ? Math.min(100, Math.round((trophiesEarned / trophiesTotal) * 100)) : 0;

    const stat = (icon: React.ReactNode, label: string, value: string) => (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: s(22), alignItems: 'center' }}>{icon}</View>
        <View>
          <Text style={{ color: '#FFF', fontSize: s(13), fontFamily: 'SSTMedium' }}>{label}</Text>
          <Text style={{ color: 'rgba(255,255,255,0.75)', fontSize: s(13), fontFamily: 'SSTLight' }}>{value}</Text>
        </View>
      </View>
    );

    return (
      <>
        {g?.image ? (
          <Image
            source={g.image}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 12, zIndex: 1 }}
            contentFit="cover"
            transition={300}
          />
        ) : null}
        {renderScrim()}
        <View key={`recently_played-${getSize('recently_played')}`} style={[{ flex: 1, justifyContent: 'space-between', zIndex: 10, position: 'relative' }, expandedIn]}>
          {/* Cabecera */}
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Image source={require('@/assets/images/controller.png')} contentFit="contain" style={{ width: 16, height: 16, tintColor: '#FFF' }} />
              <Text style={styles.widgetTitle}>{t('widgets.recentlyPlayed')}</Text>
            </View>
            {ago ? <Text style={styles.widgetBadge}>{ago}</Text> : null}
          </View>

          {g ? (
            <View>
              <Text style={{ color: '#FFF', fontSize: s(17), fontFamily: 'SSTBold', marginBottom: size === 2 ? 14 : 8 }} numberOfLines={1}>
                {g.title}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                <View style={{ gap: 6 }}>
                  {stat(
                    <MaterialCommunityIcons name="clock" size={s(20)} color="#FFF" />,
                    t('widgetEdit.playtime'),
                    formatPlaytime(minutes, t)
                  )}
                  {sessions !== null && stat(
                    <Image source={require('@/assets/images/controller.png')} contentFit="contain" style={{ width: s(22), height: s(22), tintColor: '#FFF' }} />,
                    t('widgetEdit.sessionsPlayed'),
                    String(sessions)
                  )}
                </View>

                {hasTrophies && size === 1 && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <MaterialCommunityIcons name="trophy" size={s(16)} color="#FFF" />
                    <Text style={{ color: '#FFF', fontSize: s(13), fontFamily: 'SSTMedium' }}>{trophiesEarned}/{trophiesTotal}</Text>
                  </View>
                )}

                {hasTrophies && size === 2 && (
                  <View style={{ width: s(78), height: s(78), alignItems: 'center', justifyContent: 'center' }}>
                    {Platform.OS === 'web' && (
                      <>
                        <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: `conic-gradient(#FFF ${pct}%, rgba(255,255,255,0.2) 0)` }} />
                        <div style={{ position: 'absolute', inset: 3, borderRadius: '50%', background: 'rgba(8,10,14,0.92)' }} />
                      </>
                    )}
                    <MaterialCommunityIcons name="trophy" size={s(24)} color="#FFF" />
                    <Text style={{ color: '#FFF', fontSize: s(12), fontFamily: 'SSTMedium' }}>{trophiesEarned}/{trophiesTotal}</Text>
                  </View>
                )}
              </View>
            </View>
          ) : (
            <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: s(14), fontFamily: 'SSTMediumIt' }}>{t('widgets.noRecent')}</Text>
          )}
        </View>
      </>
    );
  };

  const renderWidget = (id: string, slotIndex: number, isBeingMoved: boolean) => {
    const { s, vs } = metrics;
    switch (id) {
      case 'controller':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* DEGRADADO */}
              {Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `
                      linear-gradient(
                        90deg,
                        rgba(207, 241, 253, 0.14) 0%,
                        rgba(207, 240, 255, 0.06) 35%,
                        rgba(255,255,255,0.02) 50%,
                        rgba(255,255,255,0.00) 65%,
                        rgba(0, 0, 0, 0) 100%
                      )
                    `,
                    pointerEvents: 'none',
                    borderRadius: 10,
                    overflow: "hidden",
                    zIndex: 1,
                    opacity: focusArea === 'welcome_widgets' ? 1 : 0,
                    transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              )}

              {/* SHIMMER */}
              {Platform.OS === 'web' && focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 1,
                    right: 1,
                    bottom: 0,
                    borderRadius: 10,
                    zIndex: 5,
                    overflow: 'hidden',
                  } as any}
                  pointerEvents="none"
                >
                  {/* @ts-ignore */}
                  <div className="wc-shimmer-line2" />
                </View>
              )}
              {getSize('controller') === 0 ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: vs(10), justifyContent: 'space-between' }}>
                    <View style={{ width: vs(80), height: vs(80), justifyContent: 'center', alignItems: 'center' }}>
                      {Platform.OS === 'web' && (
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            borderRadius: '50%',
                            background: !gamepadInfo.connected ? 'rgba(255,255,255,0.1)' : batteryPct != null ? `conic-gradient(${batteryColor} ${batteryPct}%, rgba(255,255,255,0.1) 0)` : 'rgba(255,255,255,0.35)',
                            zIndex: 0,
                          }}
                        />
                      )}
                      {Platform.OS === 'web' && (
                        <div
                          style={{
                            position: 'absolute',
                            inset: vs(4),
                            borderRadius: '50%',
                            background: 'var(--wps-accent-widgets, #0d1015)',
                            zIndex: 1,
                          }}
                        />
                      )}
                      <View style={{ zIndex: 2, alignItems: 'center', justifyContent: 'center' }}>
                        <Text style={{ color: "#FFF", fontSize: s(14), fontFamily: 'SSTMedium', marginBottom: vs(2) }}>{gamepadInfo.connected ? "1" : "-"}</Text>
                        <Image source={require('@/assets/images/controller2.png')} style={{ width: vs(35), height: vs(35), tintColor: "#FFF" }} contentFit="contain" />
                        {gamepadInfo.connected && batteryPct == null ? (
                          <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: s(11), fontFamily: 'SSTLight' }}>—</Text>
                        ) : (
                          <Ionicons name={(gamepadInfo.connected ? batteryIcon : 'battery-dead') as any} size={vs(16)} color={gamepadInfo.connected ? batteryColor : "#fff"} />
                        )}
                      </View>
                    </View>
                    {[1, 2].map(slot => (
                      <View key={slot} style={{ width: vs(80), height: vs(80), borderRadius: vs(40), borderWidth: vs(4), borderColor: 'rgba(255,255,255,.1)' }} />
                    ))}
                  </View>
                </>
              ) : renderControllersExpanded()}
            </View>
          </TouchableOpacity>
        );
      case 'trophies':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
              onOpenTrophies?.();
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* DEGRADADO */}
              {Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `
                      linear-gradient(
                        90deg,
                        rgba(207, 241, 253, 0.14) 0%,
                        rgba(207, 240, 255, 0.06) 35%,
                        rgba(255,255,255,0.02) 50%,
                        rgba(255,255,255,0.00) 65%,
                        rgba(0, 0, 0, 0) 100%
                      )
                    `,
                    pointerEvents: 'none',
                    borderRadius: 10,
                    overflow: "hidden",
                    zIndex: 1,
                    opacity: focusArea === 'welcome_widgets' ? 1 : 0,
                    transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              )}

              {/* SHIMMER */}
              {Platform.OS === 'web' && focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 1,
                    right: 1,
                    bottom: 0,
                    borderRadius: 10,
                    zIndex: 5,
                    overflow: 'hidden',
                  } as any}
                  pointerEvents="none"
                >
                  {/* @ts-ignore */}
                  <div className="wc-shimmer-line2" />
                </View>
              )}
              {getSize('trophies') === 0 ? (
                <View style={{ flex: 1, justifyContent: 'space-around' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: px(9) }}>
                    <Image source={require('@/assets/images/logo-trophy.png')} contentFit="contain" style={{ width: px(30), height: px(30) }} />
                    <Text style={[styles.widgetTitle, { flex: 1 }]}>{t('widgets.trophies')}</Text>
                    <Text style={styles.widgetTitle}>Total: {trophyTotals.unlocked}</Text>
                  </View>
                  <View style={{ flexDirection: 'row' }}>
                    {[
                      [require('@/assets/images/platino.png'), trophyTotals.platinum],
                      [require('@/assets/images/oro.png'), trophyTotals.gold],
                      [require('@/assets/images/plata.png'), trophyTotals.silver],
                      [require('@/assets/images/bronce.png'), trophyTotals.bronze],
                    ].map(([image, count], i) => (
                      <View key={i} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: px(6) }}>
                        <Image source={image} contentFit="contain" style={{ width: px(35), height: px(35) }} />
                        <Text style={styles.widgetTitle}>{count}</Text>
                      </View>
                    ))}
                  </View>
                </View>
              ) : renderTrophiesExpanded()}
            </View>
          </TouchableOpacity>
        );
      case 'store':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
              openResult('store');
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* Background Image - always visible; overlay opacity adapts on focus */}
              <Image
                source={{ uri: activeOffer?.backgroundImage || activeOffer?.image || 'https://clan.akamai.steamstatic.com/images/34133273/15c8c42be7ab69aa6a47a2dcf73a945383e0a07f.jpg' }}
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  borderRadius: 12,
                  zIndex: 0,
                }}
                contentFit="cover"
                transition={300}
              />
              {/* Dark overlay - lighter when focused so the image stays visible */}
              <View
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  borderRadius: 10,
                  backgroundColor: (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved))
                    ? 'rgba(13, 16, 21, 0.20)'
                    : 'rgba(13, 16, 21, 0.45)',
                  zIndex: 1,
                } as any}
              />
              {getSize('store') > 0 && Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: 12,
                    background: 'linear-gradient(to top, rgba(0,0,0,0.88) 0%, rgba(0,0,0,0.35) 45%, rgba(0,0,0,0) 100%)',
                    pointerEvents: 'none',
                    zIndex: 2,
                  }}
                />
              )}
              {getSize('store') === 0 ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 5 }}>
                    {storeSource === 'steam' ? (
                    <Image source={require('@/assets/images/SteamStore.png')} contentFit="contain" style={{ width: px(28), height: px(28) }} />
                  ) : (
                    <Image source={require('@/assets/images/PlaystationStore_copi.png')} contentFit="cover" style={{ width: px(28), height: px(28) }} />
                  )}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.widgetTitle}>{storeSource === 'steam' ? 'Steam Store' : t('widgets.store')}</Text>
                      <Text style={styles.widgetSubtitle} numberOfLines={1}>
                        {activeOffer ? activeOffer.title : t('widgets.latestOffers')}
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 10, zIndex: 10 }}>
                    {activeOffer?.discountPercent && (
                      <View style={{ backgroundColor: '#0070D1', paddingHorizontal: 3, paddingVertical: 1, borderRadius: 3 }}>
                        <Text style={{ color: '#fff', fontSize: px(15), fontFamily: 'SSTBold' }}>-{activeOffer.discountPercent}%</Text>
                      </View>
                    )}
                    <Text style={{ fontSize: px(18), fontFamily: 'SSTBold', color: "#fff" }} numberOfLines={1}>
                      {activeOffer ? activeOffer.price : 'US$69.99'}
                    </Text>
                    {activeOffer?.originalPrice && (
                      <Text style={{ fontSize: px(15), fontFamily: 'SSTLight', color: "rgba(255,255,255,0.5)", textDecorationLine: 'line-through' }} numberOfLines={1}>
                        {activeOffer.originalPrice}
                      </Text>
                    )}
                  </View>
                </>
              ) : renderStoreExpanded()}
            </View>
          </TouchableOpacity>
        );
      case 'news':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
              openResult('news');
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, { flexDirection: 'row', justifyContent: 'space-between' }, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* DEGRADADO */}
              {Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `
                      linear-gradient(
                        90deg,
                        rgba(207, 241, 253, 0.14) 0%,
                        rgba(207, 240, 255, 0.06) 35%,
                        rgba(255,255,255,0.02) 50%,
                        rgba(255,255,255,0.00) 65%,
                        rgba(0, 0, 0, 0) 100%
                      )
                    `,
                    pointerEvents: 'none',
                    borderRadius: 10,
                    zIndex: 1,
                    opacity: focusArea === 'welcome_widgets' ? 1 : 0,
                    transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              )}

              {/* SHIMMER */}
              {Platform.OS === 'web' && focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 1,
                    right: 1,
                    bottom: 0,
                    borderRadius: 10,
                    zIndex: 5,
                    overflow: 'hidden',
                  } as any}
                  pointerEvents="none"
                >
                  {/* @ts-ignore */}
                  <div className="wc-shimmer-line2" />
                </View>
              )}
              {getSize('news') === 0 ? (
                <>
                  <View style={{ flex: 1, marginRight: vs(10) }}>
                    <Text style={styles.widgetTitle}>{t('widgets.news')}</Text>
                    <Text style={styles.widgetSubtitle} numberOfLines={1}>
                      {realNews.length > 0 ? activeNews.title : t('widgets.discoverGames')}
                    </Text>
                    <Text style={[styles.widgetSubtitle, { opacity: 0.6 }]} numberOfLines={1}>
                      {realNews.length > 0 ? `Helldivers 2 | ${formatSteamDate(activeNews.date, language)}` : 'Apex Legends | Ayer'}
                    </Text>
                  </View>
                  <Image
                    source={realNews.length > 0 && activeNews.image_url ? { uri: activeNews.image_url } : require("@/assets/images/Store.png")}
                    style={{ width: vs(70), height: vs(70), borderRadius: vs(6) }}
                    contentFit="cover"
                  />
                </>
              ) : renderNewsExpanded()}
            </View>
          </TouchableOpacity>
        );
      case 'add_game':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
              setAddModalVisible(true);
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* DEGRADADO */}
              {Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `
                      linear-gradient(
                        90deg,
                        rgba(207, 241, 253, 0.14) 0%,
                        rgba(207, 240, 255, 0.06) 35%,
                        rgba(255,255,255,0.02) 50%,
                        rgba(255,255,255,0.00) 65%,
                        rgba(0, 0, 0, 0) 100%
                      )
                    `,
                    pointerEvents: 'none',
                    borderRadius: 10,
                    zIndex: 1,
                    opacity: focusArea === 'welcome_widgets' ? 1 : 0,
                    transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              )}

              {/* SHIMMER */}
              {Platform.OS === 'web' && focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 1,
                    right: 1,
                    bottom: 0,
                    borderRadius: 10,
                    zIndex: 5,
                    overflow: 'hidden',
                  } as any}
                  pointerEvents="none"
                >
                  {/* @ts-ignore */}
                  <div className="wc-shimmer-line2" />
                </View>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={styles.widgetIconWrap}>
                  <Ionicons name="add" size={20} color="#FFF" />
                </View>
                <View>
                  <Text style={styles.widgetTitle}>{t('widgets.addGame')}</Text>
                  <Text style={styles.widgetSubtitle} numberOfLines={1}>{t('widgets.shortcuts')}</Text>
                </View>
              </View>
            </View>
          </TouchableOpacity>
        );
      case 'recently_played':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
              if (lastPlayedGame) handleLaunchApp(lastPlayedGame);
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, { flexDirection: 'row', justifyContent: 'space-between' }, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* DEGRADADO */}
              {Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `
                      linear-gradient(
                        90deg,
                        rgba(207, 241, 253, 0.14) 0%,
                        rgba(207, 240, 255, 0.06) 35%,
                        rgba(255,255,255,0.02) 50%,
                        rgba(255,255,255,0.00) 65%,
                        rgba(0, 0, 0, 0) 100%
                      )
                    `,
                    pointerEvents: 'none',
                    borderRadius: 10,
                    zIndex: 1,
                    opacity: focusArea === 'welcome_widgets' ? 1 : 0,
                    transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              )}

              {/* SHIMMER */}
              {Platform.OS === 'web' && focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 1,
                    right: 1,
                    bottom: 0,
                    borderRadius: 10,
                    zIndex: 5,
                    overflow: 'hidden',
                  } as any}
                  pointerEvents="none"
                >
                  {/* @ts-ignore */}
                  <div className="wc-shimmer-line2" />
                </View>
              )}
              {getSize('recently_played') === 0 ? (
                <>
                  <View style={{ flexDirection: 'column', alignItems: 'flex-start', gap: vs(5), marginBottom: vs(6), maxWidth: s(180) }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: vs(5) }}>
                      <Image source={require('@/assets/images/controller.png')} contentFit="contain" style={{ width: vs(13), height: vs(13), tintColor: "#FFF" }} />
                      <Text style={styles.widgetTitle}>{t('widgets.recentlyPlayed')}</Text>
                    </View>
                    <Text style={{ color: '#FFF', fontSize: s(13), fontFamily: 'SSTMedium', flex: 1 }} numberOfLines={1}>{lastPlayedGame ? lastPlayedGame.title : t('widgets.noRecent')}</Text>
                    <Text style={{ color: '#FFF', fontSize: s(12), fontFamily: 'SSTMedium', flex: 1 }}>
                      <MaterialCommunityIcons name="clock" size={s(13)} color="rgba(255,255,255,0.8)" style={{ marginRight: vs(5) }} />
                      {lastPlayedGame
                        ? formatPlaytime(Number(lastPlayedGame.playtimeMinutes ?? lastPlayedGame.playtime_forever ?? 0), t)
                        : t('lastPlayed.never')}
                    </Text>
                  </View>
                  {lastPlayedGame ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Image source={lastPlayedGame.image} style={{ width: vs(70), height: vs(70), borderRadius: 0 }} contentFit="cover" />
                    </View>
                  ) : (
                    <Text style={{ color: 'rgba(255,255,255,0.25)', fontSize: s(11), fontFamily: 'SSTMediumIt' }}>{t('widgets.noRecent')}</Text>
                  )}
                </>
              ) : renderRecentExpanded()}
            </View>
          </TouchableOpacity>
        );
      case 'friends':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
              handleFriendAction(topFriend);
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* DEGRADADO */}
              {Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `
                      linear-gradient(
                        90deg,
                        rgba(207, 241, 253, 0.14) 0%,
                        rgba(207, 240, 255, 0.06) 35%,
                        rgba(255,255,255,0.02) 50%,
                        rgba(255,255,255,0.00) 65%,
                        rgba(0, 0, 0, 0) 100%
                      )
                    `,
                    pointerEvents: 'none',
                    borderRadius: 10,
                    zIndex: 1,
                    opacity: focusArea === 'welcome_widgets' ? 1 : 0,
                    transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              )}

              {/* SHIMMER */}
              {Platform.OS === 'web' && focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 1,
                    right: 1,
                    bottom: 0,
                    borderRadius: 10,
                    zIndex: 5,
                    overflow: 'hidden',
                  } as any}
                  pointerEvents="none"
                >
                  {/* @ts-ignore */}
                  <div className="wc-shimmer-line2" />
                </View>
              )}
              {getSize('friends') === 0 ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: vs(5), marginBottom: vs(6) }}>
                    <Image source={require('@/assets/images/amigos.png')} contentFit="contain" style={{ width: vs(30), height: vs(30), borderRadius: vs(5) }} />
                    <Text style={[styles.widgetTitle, { marginBottom: vs(9) }]}>{t('widgets.friends')}</Text>
                    {onlineFriendsCount > 0 && (
                      <View
                        style={{
                          marginLeft: 'auto',
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 5,
                        }}
                      >
                        {/* Punto verde */}
                        <View
                          style={{
                            width: vs(8),
                            height: vs(8),
                            borderRadius: vs(4),
                            backgroundColor: '#4CD964',
                          }}
                        />

                        {/* NÃºmero */}
                        <Text
                          style={{
                            color: '#FFFFFF',
                            fontSize: s(12),
                            fontFamily: 'SSTBold',
                          }}
                        >
                          {onlineFriendsCount}
                        </Text>
                      </View>
                    )}
                  </View>
                  {topFriend ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <View style={{ width: vs(36), height: vs(36), borderRadius: vs(23), backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: (topFriend.gameextrainfo || topFriend.personastate > 0) ? '#4CD964' : 'rgba(255,255,255,0.1)' }}>
                        {topFriend.avatar ? (
                          <Image source={{ uri: topFriend.avatar }} style={styles.avatarMensajes} />
                        ) : (
                          <Image source={require('@/assets/images/amigos.png')} style={styles.avatarMensajes} />

                        )}
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: '#FFF', fontSize: s(13), fontFamily: 'SSTMedium' }} numberOfLines={1}>{topFriend.personaname}</Text>
                        <Text style={styles.widgetSubtitle} numberOfLines={1}>
                          {topFriend.gameextrainfo
                            ? t('widgets.playing', { game: topFriend.gameextrainfo })
                            : (topFriend.personastate > 0 ? t('widgets.online') : t('widgets.disconnected'))}
                        </Text>
                        <Image
                          source={require('@/assets/images/consola.png')}
                          style={{ width: vs(40), height: vs(40), position: 'absolute', bottom: vs(2), right: vs(15), tintColor: '#FFFFFF' }}
                          contentFit="contain"
                        />
                      </View>
                    </View>
                  ) : (
                    <Text style={{ color: 'rgba(255,255,255,0.25)', fontSize: s(12), fontFamily: 'SSTMediumIt' }} numberOfLines={2}>
                      {!steamId
                        ? t('widgets.connectSteamFriends')
                        : (loadingFriends ? t('widgets.loadingFriends') : t('widgets.noFriends'))}
                    </Text>
                  )}
                </>
              ) : renderFriendsExpanded()}
            </View>
          </TouchableOpacity>
        );
      case 'storage':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* DEGRADADO */}
              {Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `
                      linear-gradient(
                        90deg,
                        rgba(207, 241, 253, 0.14) 0%,
                        rgba(207, 240, 255, 0.06) 35%,
                        rgba(255,255,255,0.02) 50%,
                        rgba(255,255,255,0.00) 65%,
                        rgba(0, 0, 0, 0) 100%
                      )
                    `,
                    pointerEvents: 'none',
                    borderRadius: 10,
                    zIndex: 1,
                    opacity: focusArea === 'welcome_widgets' ? 1 : 0,
                    transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              )}

              {/* SHIMMER */}
              {Platform.OS === 'web' && focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 1,
                    right: 1,
                    bottom: 0,
                    borderRadius: 10,
                    zIndex: 5,
                    overflow: 'hidden',
                  } as any}
                  pointerEvents="none"
                >
                  {/* @ts-ignore */}
                  <div className="wc-shimmer-line2" />
                </View>
              )}
              {getSize('storage') === 0 ? (
                <>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                      <MaterialCommunityIcons name="harddisk" size={13} color="rgba(255,255,255,0.8)" />
                      <Text style={styles.widgetTitle}>{t('widgets.storage')}</Text>
                    </View>
                  </View>

                  {/* Solo primer disco (C:) con el layout original */}
                  {(() => {
                    const firstDisk = storageInfo.disks && storageInfo.disks.length > 0
                      ? storageInfo.disks[0]
                      : { percent: storageInfo.percent > 0 ? storageInfo.percent : 65, freeGB: storageInfo.freeGB > 0 ? storageInfo.freeGB : 36.47 };
                    const pct = firstDisk.percent;
                    return (
                      <>
                        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                            <MaterialCommunityIcons name="circle" size={13} color="rgba(255,255,255,0.4)" />
                            <Text style={styles.widgetSubtitle}>{t('widgets.freeSpace')}</Text>
                          </View>
                          <Text style={{ color: '#FFF', fontSize: 12, fontFamily: 'SSTBold' }}>
                            {firstDisk.freeGB.toFixed(1) + ' GB'}
                          </Text>
                        </View>
                        <View style={{ height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden', flexDirection: 'row' }}>
                          <View style={{ height: '100%', width: (pct * 0.14 + '%') as any, backgroundColor: '#0070D1' }} />
                          <View style={{ height: '100%', width: (pct * 0.03 + '%') as any, backgroundColor: '#9B5DE5' }} />
                          <View style={{ height: '100%', width: (pct * 0.01 + '%') as any, backgroundColor: '#FF8C42' }} />
                          <View style={{ height: '100%', width: (pct * 0.11 + '%') as any, backgroundColor: '#C2C2C2', borderTopRightRadius: 4, borderBottomRightRadius: 4 }} />
                        </View>
                      </>
                    );
                  })()}
                </>
              ) : renderStorageExpanded()}
            </View>
          </TouchableOpacity>
        );
      case 'random_pick':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
              setRandomSelectorVisible(true);
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* DEGRADADO */}
              {Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `
                      linear-gradient(
                        90deg,
                        rgba(207, 241, 253, 0.14) 0%,
                        rgba(207, 240, 255, 0.06) 35%,
                        rgba(255,255,255,0.02) 50%,
                        rgba(255,255,255,0.00) 65%,
                        rgba(0, 0, 0, 0) 100%
                      )
                    `,
                    pointerEvents: 'none',
                    borderRadius: 10,
                    zIndex: 1,
                    opacity: focusArea === 'welcome_widgets' ? 1 : 0,
                    transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              )}

              {/* SHIMMER */}
              {Platform.OS === 'web' && focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 1,
                    right: 1,
                    bottom: 0,
                    borderRadius: 10,
                    zIndex: 5,
                    overflow: 'hidden',
                  } as any}
                  pointerEvents="none"
                >
                  {/* @ts-ignore */}
                  <div className="wc-shimmer-line2" />
                </View>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 5 }}>
                <Ionicons name="shuffle" size={17} color="#ffffff" />
                <Text style={styles.widgetTitle}>{t('widgets.surpriseMe')}</Text>
              </View>
              <Text style={styles.widgetSubtitle}>{t('widgets.surpriseMeDesc')}</Text>
            </View>
          </TouchableOpacity>
        );
      case 'change_bg':
        return (
          <TouchableOpacity
            activeOpacity={0.85}
            style={styles.widgetTouchable}
            onPress={() => {
              setFocusArea('welcome_widgets');
              setFocusIndex(slotIndex);
              setHomeBgModalVisible(true);
            }}
          >
            <View style={[styles.welcomeWidgetCard, cardSizeStyle(id), isBeingMoved && styles.welcomeWidgetCardBeingMoved, (focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved)) && styles.welcomeWidgetCardFocused]}>
              {/* SPINNING BORDER */}
              {focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <WidgetFocusBorder cardH={metrics.cardH} />
              )}
              {/* DEGRADADO */}
              {Platform.OS === 'web' && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: `
                      linear-gradient(
                        90deg,
                        rgba(207, 241, 253, 0.14) 0%,
                        rgba(207, 240, 255, 0.06) 35%,
                        rgba(255,255,255,0.02) 50%,
                        rgba(255,255,255,0.00) 65%,
                        rgba(0, 0, 0, 0) 100%
                      )
                    `,
                    pointerEvents: 'none',
                    borderRadius: 10,
                    zIndex: 1,
                    opacity: focusArea === 'welcome_widgets' ? 1 : 0,
                    transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                />
              )}

              {/* SHIMMER */}
              {Platform.OS === 'web' && focusArea === 'welcome_widgets' && (focusIndex === slotIndex || isBeingMoved) && (
                <View
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 1,
                    right: 1,
                    bottom: 0,
                    borderRadius: 10,
                    zIndex: 5,
                    overflow: 'hidden',
                  } as any}
                  pointerEvents="none"
                >
                  {/* @ts-ignore */}
                  <div className="wc-shimmer-line2" />
                </View>
              )}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View style={styles.widgetIconWrap}>
                  <Image source={require('@/assets/images/cambioFondo.png')} contentFit="contain" style={{ width: 30, height: 30 }} />
                </View>
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <Text style={styles.widgetTitle}>{t('widgets.changeBg')}</Text>
                  <Text style={styles.widgetSubtitle} numberOfLines={1}>{t('widgets.customize')}</Text>
                </View>
              </View>
            </View>
          </TouchableOpacity>
        );
      default:
        return null;
    }
  };



  const showTopRow = editing || isMoveMode || columns.some(col => col.some(item => item.slot % 3 === 0));
  const gridRows = showTopRow ? 3 : 2;
  const step = metrics.cardH + metrics.vGap;

  const bleed = px(60);
  return (
    <>
        <style>{`
        @keyframes wc-expand-in {
          from { opacity: 0; transform: translateY(8px) scale(0.98); }
          to   { opacity: 1; transform: translateY(0) scale(1); }
        }
      `}</style>

      {!editing && !isMoveMode && notices.length > 0 && (
        <View style={{ position: 'absolute', bottom: step * 3, left: inset, right: inset, zIndex: 3,
          flexDirection: 'row', gap: px(24) }}>
          {notices.map(({ slot, icon, label, open }) => {
            const focused = focusArea === 'welcome_widgets' && focusIndex === slot;
            const color = focused ? '#101216' : slot === -2 ? '#ffb86b' : '#f9da53';
            return (
              <TouchableOpacity key={slot} accessibilityRole="button" accessibilityLabel={label}
                onPress={() => {
                  setFocusArea('welcome_widgets');
                  setFocusIndex(slot);
                  open();
                }}
                style={{
                  flexDirection: 'row', alignItems: 'center', flexShrink: 1,
                  height: px(56), borderRadius: px(28), paddingHorizontal: px(18), gap: px(12),
                  backgroundColor: focused ? '#eee' : 'var(--wps-accent-widgets, #0d1015)',
                }}>
                <Ionicons name={icon} size={px(26)} color={color} />
                <Text numberOfLines={1} style={{ flexShrink: 1, fontFamily: 'SSTLight', fontSize: px(21), color }}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
      <ScrollView
        ref={horizontalScrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ width: '100%', marginVertical: -bleed, height: heightForRows(gridRows) + 2 * bleed, flexGrow: 0, flexShrink: 0 }}
        contentContainerStyle={{
          paddingVertical: bleed,
          paddingLeft: editing ? px(SCROLL_BLEED) : inset,
          paddingRight: editing ? Math.max(px(SCROLL_BLEED), windowWidth * 0.632 - widgetWidth - px(SCROLL_BLEED)) : inset,
        }}
      >
        <View style={[styles.widgetGrid, {
          height: heightForRows(gridRows),
          width: columns.length * (widgetWidth + columnGap) - columnGap,
        }]}>
          {columns.map((col, k) => (editing || isMoveMode) && [0, 1, 2].map(row => {
            if (col.some(item => row >= item.slot % 3 && row < item.slot % 3 + item.rows)) return null;
            const slot = k * 3 + row;
            const fits = movingWidgetId && row + rowsFor(movingWidgetId) <= 3;
            return (
              <TouchableOpacity key={slot} disabled={!isMoveMode || !fits} onPress={() => onMoveTo(slot)}
                style={{
                  position: 'absolute', bottom: (2 - row) * step, left: k * (widgetWidth + columnGap),
                  width: widgetWidth, height: metrics.cardH,
                }} />
            );
          }))}
          {columns.flat().map(({ id, slot, rows }) => (
            <View key={id} pointerEvents={isMoveMode ? 'none' : 'auto'} style={[
              {
                position: 'absolute', bottom: (3 - slot % 3 - rows) * step,
                left: Math.floor(slot / 3) * (widgetWidth + columnGap),
                overflow: 'visible', zIndex: movingWidgetId === id || slot === focusIndex ? 2 : 1,
              },
              editDimStyle((editing && id !== editingWidgetId) || (isMoveMode && id !== movingWidgetId)),
              isMoveMode && { transitionProperty: 'left, bottom, opacity', transitionDuration: '170ms' },
            ]}>
              {renderWidget(id, slot, Boolean(isMoveMode && movingWidgetId === id))}
              {isMoveMode && movingWidgetId === id && <MoveModeArrows scale={previewScale} />}
              {!editing && !isMoveMode && focusArea === 'welcome_widgets' && focusIndex === slot &&
                (id === 'store' || id === 'news') && (id === 'store' ? storeOffers : realNews).length > 1 && (
                <View style={{
                  position: 'absolute', left: -px(6), right: -px(6), bottom: -px(52),
                  height: px(44), paddingHorizontal: px(10), borderRadius: px(4),
                  backgroundColor: 'rgba(0,0,0,.94)', flexDirection: 'row', alignItems: 'center',
                }}>
                  <Text numberOfLines={1} style={[styles.widgetTitle, { flex: 1 }]}>
                    {id === 'news' ? t('widgets.news') : storeSource === 'steam' ? 'Steam Store' : t('widgets.store')}
                  </Text>
                  {([-1, 1] as const).map(delta => (
                    <TouchableOpacity key={delta} onPress={() => cycleResult(id, delta)} style={{ padding: px(6) }}>
                      <PSIcon char={delta < 0 ? PSIcons.l1 : PSIcons.r1} size={px(30)} color="#eee" />
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </View>
          ))}
        </View>
      </ScrollView>
    </>
  );
});

WelcomeWidgets.displayName = 'WelcomeWidgets';

export default WelcomeWidgets;
