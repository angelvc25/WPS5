import { PSIcons } from '@/constants/psIcons';
import { useTranslation } from '@/contexts/LanguageContext';
import { LANGUAGE_OPTIONS, Language } from '@/i18n/translations';
import { soundService } from '@/services/soundService';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions
} from 'react-native';
import Animated, { Easing, Extrapolation, interpolate, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import {
  FIELD_SOURCE_OPTIONS,
  SOURCE_LABELS,
  resolveFieldSyncPreferences,
  type SyncFieldKey,
} from '../services/metadataPreferences';
import { syncProfileMediaToOnline } from '../services/onlineAccountService';
import {
  SteamDeckRepoPost,
  SteamDeckRepoSort,
  SteamDeckRepoVideoType,
  searchSteamDeckRepo,
} from '../services/steamDeckRepoService';
import { toastService } from '../services/toastService';
import BackgroundVideo from './BackgroundVideo';
import { EmulationView } from './EmulationView';

import { AnimatedSpinningBorderSearch as SpinningBorderSearch, AnimatedSpinningBorderSettings as SpinningBorderSettings } from './AnimatedSpinningBorders';
import OnlineAuthView from './OnlineAuthView';
import PSIcon from './PSIcon';
import ThemeSettingsView from './ThemeSettingsView';
import UserProfileView, { resolveImageSource } from './UserProfileView';
import { UserProfile } from './UserSelectScreen';
import VirtualKeyboard from './VirtualKeyboard';

import {
  type SettingsScreenType,
  OVERLAY_COMBO_OPTIONS,
  formatCustomCombo,
  type SplashFilterType,
  type DownloadedSplashPost,
  type SplashModalAction,
  SPLASH_DOWNLOADED_STORAGE_KEY,
  applyOverlaySettingsToElectron,
  type LauncherPlayBehavior,
  LAUNCHER_BEHAVIOR_OPTIONS,
  applyLauncherBehaviorToElectron,
  HIGH_REFRESH_OPTIONS,
} from './settings/settingsConstants';
import { createSettingsStyles as createStyles, type ScaleFn } from './settings/SettingsView.styles';
import { LinkedServicesScreen } from './settings/LinkedServicesScreen';
import { SettingsGuideScreen } from './settings/SettingsGuideScreen';
import { SettingsSystemScreen } from './settings/SettingsSystemScreen';
import {
  EpicPlatformSettingsPanel,
  type EpicPlatformSettingsPanelHandle,
} from './settings/EpicPlatformSettingsPanel';

export type { SettingsScreenType };

// Valores por defecto estables: un `[]` nuevo en cada render invalidaría los useMemo.
const NO_GAMES: any[] = [];
const NO_USERS: UserProfile[] = [];

interface SettingsViewProps {
  visible: boolean;
  onClose: () => void;
  activeUser: UserProfile | null;
  updateUser: (updates: Partial<UserProfile>) => void;
  allUsers?: UserProfile[];
  onSwitchUser?: (user: UserProfile) => void;
  libraryGames?: any[];
  media?: any[];
  language: Language;
  gamepadConnected: boolean;
  changeLanguage: (lang: Language) => void;
  onOpenBgModal: () => void;
  onSelectWallpaperFolder: () => void;
  onSelectCaptureFolder: () => void;
  onSelectRpcs3Folder: () => void;
  onOpenAvatarModal?: () => void;
  onSelectAvatarFolder?: () => void;
  onToggleSteamAvatar?: () => void;
  initialScreen?: SettingsScreenType;
  // Se dispara al presionar Enter / tocar un juego en el perfil (Actividad
  // reciente o Biblioteca). Opcional: si no se pasa, esos items solo se enfocan.
  onGamePress?: (game: any) => void;
  // Se dispara cuando Emulación importa juegos nuevos, para recargar la lista.
  onGamesImported?: () => void;
}

export default function SettingsView({
  visible,
  onClose,
  activeUser,
  updateUser,
  allUsers = NO_USERS,
  onSwitchUser,
  libraryGames = NO_GAMES,
  media = [],
  language,
  gamepadConnected,
  changeLanguage,
  onOpenBgModal,
  onSelectWallpaperFolder,
  onSelectCaptureFolder,
  onSelectRpcs3Folder,
  onOpenAvatarModal,
  onSelectAvatarFolder,
  onToggleSteamAvatar,
  initialScreen = 'main',
  onGamePress,
  onGamesImported,
}: SettingsViewProps) {
  const { t } = useTranslation();

  // Escala de UI en función de la resolución real de la ventana.
  // Usa el eje MAS grande (no el mas chico) respecto a 1920x1080, para que
  // ventanas ultra-wide (mucho ancho, alto normal) no encojan todo el panel.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const s = useMemo<ScaleFn>(() => {
    const scaleW = windowWidth / 1920;
    const scaleH = windowHeight / 1080;
    const scale = Math.min(Math.max(Math.max(scaleW, scaleH), 0.6), 1.25);
    return (px: number) => {
      if (px === 0) return 0;
      const scaled = Math.round(px * scale);
      return scaled === 0 ? Math.sign(px) : scaled;
    };
  }, [windowWidth, windowHeight]);
  const styles = useMemo(() => createStyles(s), [s]);

  const [currentScreen, setCurrentScreen] = useState<SettingsScreenType>(initialScreen);
  const [screenHistory, setScreenHistory] = useState<SettingsScreenType[]>([]);

  // Focus navigation state
  const [mainFocusIndex, setMainFocusIndex] = useState(0);
  const [subFocusIndex, setSubFocusIndex] = useState(0);
  const [subColumnIndex, setSubColumnIndex] = useState(0); // columna dentro de la fila (para filas con 2 botones)
  const [accessibilityLeftIndex, setAccessibilityLeftIndex] = useState(0);

  const [accessibilityFocusArea, setAccessibilityFocusArea] = useState<'left' | 'right'>('left');
  const [platformsLeftIndex, setPlatformsLeftIndex] = useState(0);
  const [platformsFocusArea, setPlatformsFocusArea] = useState<'left' | 'right'>('left');
  const epicPanelRef = useRef<EpicPlatformSettingsPanelHandle>(null);
  const [systemLeftIndex, setSystemLeftIndex] = useState(0);
  const [systemFocusArea, setSystemFocusArea] = useState<'left' | 'right'>('left');

  // HDMI toggles state for System sub-screen
  const [hdmiDeviceLink, setHdmiDeviceLink] = useState(true);
  const [hdmiHdcp, setHdmiHdcp] = useState(false);

  // GPU / Hardware Acceleration info
  const [gpuInfo, setGpuInfo] = useState<any>(null);
  const [gpuLoading, setGpuLoading] = useState(false);

  // Info de displays / frecuencia de refresco (alto refresco)
  const [displayInfo, setDisplayInfo] = useState<any>(null);
  const [displayLoading, setDisplayLoading] = useState(false);
  const displayInfoRequestedRef = useRef(false);

  // Splash Videos (SteamDeckRepo) state
  const [splashQuery, setSplashQuery] = useState('');
  const [splashType, setSplashType] = useState<SplashFilterType>('all');
  const [splashSort, setSplashSort] = useState<SteamDeckRepoSort>('newest');
  const [splashPage, setSplashPage] = useState(1);
  const [splashItems, setSplashItems] = useState<SteamDeckRepoPost[]>([]);
  const [splashTotalPages, setSplashTotalPages] = useState(1);
  const [splashLoading, setSplashLoading] = useState(false);
  const [splashError, setSplashError] = useState<string | null>(null);
  const [splashDownloadingId, setSplashDownloadingId] = useState<string | null>(null);
  // Historial local de videos ya descargados ("Descargados" / "Propios").
  // Se persiste en localStorage porque el archivo final en disco
  // (userData/WConsole/splash/{boot|suspend}.webm) se sobreescribe en cada
  // descarga y no guarda de qué post de SteamDeckRepo vino.
  const [splashDownloadedItems, setSplashDownloadedItems] = useState<DownloadedSplashPost[]>(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      try {
        const raw = window.localStorage.getItem(SPLASH_DOWNLOADED_STORAGE_KEY);
        if (raw) return JSON.parse(raw);
      } catch {
        // Ignora datos corruptos/inaccesibles y arranca con lista vacía.
      }
    }
    return [];
  });
  // Navegación con mando/teclado dentro de la sección Splash Videos
  const [showSplashVK, setShowSplashVKState] = useState(false);
  const splashInputRef = useRef<TextInput>(null);

  // Abrir el teclado virtual solo si hay mando conectado. Sin mando se enfoca
  // el input nativo para escribir con teclado físico / del sistema.
  const setShowSplashVK = (show: boolean) => {
    if (show && !gamepadConnected) {
      splashInputRef.current?.focus();
      return;
    }
    setShowSplashVKState(show);
  };

  // Si el mando se desconecta con el teclado virtual abierto, ciérralo y
  // devuelve el foco al input nativo.
  useEffect(() => {
    if (!gamepadConnected && showSplashVK) {
      setShowSplashVKState(false);
      setTimeout(() => splashInputRef.current?.focus(), 60);
    }
  }, [gamepadConnected, showSplashVK]);
  const [splashFocusZone, setSplashFocusZone] = useState<'search' | 'filters' | 'grid' | 'pager'>('filters');
  const [splashFilterIndex, setSplashFilterIndex] = useState(0);
  const [splashGridFlatIndex, setSplashGridFlatIndex] = useState(0); // índice de tarjeta enfocada
  const [splashPagerIndex, setSplashPagerIndex] = useState(0); // 0=anterior, 1=siguiente
  const [splashGridCols, setSplashGridCols] = useState(3);
  // Modal de preview: tarjeta seleccionada (reproduce su video) e índice del
  // botón enfocado dentro del modal (Usar en Boot / Usar en Suspend / Quitar).
  const [splashPreviewPost, setSplashPreviewPost] = useState<SteamDeckRepoPost | null>(null);
  const [splashModalFocusIndex, setSplashModalFocusIndex] = useState(0);

  // ── Captura de combo de mando para el overlay ──────────────────────────────
  const [captureState, setCaptureState] = useState<'idle' | 'capturing' | 'captured' | 'error'>('idle');

  // Guarda (o actualiza) un post en el historial local de descargas y lo
  // persiste en localStorage.
  const registerDownloadedSplash = (post: SteamDeckRepoPost, target: 'boot' | 'suspend') => {
    setSplashDownloadedItems((prev) => {
      const next: DownloadedSplashPost[] = [
        { ...post, downloadedAt: Date.now(), lastTarget: target },
        ...prev.filter((p) => p.id !== post.id),
      ];
      if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem(SPLASH_DOWNLOADED_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Si localStorage falla (cuota, modo privado, etc.) seguimos igual
          // con el estado en memoria de esta sesión.
        }
      }
      return next;
    });
  };

  // Quita un post del historial local de descargas (no borra el archivo
  // .webm ya usado, solo deja de listarlo en el filtro "Descargados").
  const removeDownloadedSplash = (postId: string) => {
    setSplashDownloadedItems((prev) => {
      const next = prev.filter((p) => p.id !== postId);
      if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
        try {
          window.localStorage.setItem(SPLASH_DOWNLOADED_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // Ver comentario en registerDownloadedSplash.
        }
      }
      return next;
    });
  };

  // ── Configuración de Trofeos y Logros (Steam / RetroAchievements / Externos) ──
  const [trophyConfig, setTrophyConfig] = useState({
    position: 'topright',
    durationMs: 6000,
    scale: 100,
    soundEnabled: true,
  });

  useEffect(() => {
    if (Platform.OS === 'web' && (window as any).electronAPI?.getTrophyNotificationConfig) {
      (window as any).electronAPI.getTrophyNotificationConfig().then((cfg: any) => {
        if (cfg) setTrophyConfig(cfg);
      }).catch(() => { });
    }
  }, []);

  const updateTrophyConfig = (partial: any) => {
    const next = { ...trophyConfig, ...partial };
    setTrophyConfig(next);
    if (Platform.OS === 'web' && (window as any).electronAPI?.setTrophyNotificationConfig) {
      (window as any).electronAPI.setTrophyNotificationConfig(next).catch(() => { });
    }
  };

  const testTrophy = (rarity: string) => {
    soundService.playTrophy?.(rarity).catch(() => { });
    if (Platform.OS === 'web' && (window as any).electronAPI?.testTrophyNotification) {
      (window as any).electronAPI.testTrophyNotification(rarity, language).catch(() => { });
    }
  };

  // Lista de "Descargados" filtrada por el buscador y ordenada según el
  // mismo selector de orden que se usa para los resultados de la API.
  const filteredDownloadedSplashItems = useMemo(() => {
    const q = splashQuery.trim().toLowerCase();
    const filtered = q
      ? splashDownloadedItems.filter(
        (p) => p.title?.toLowerCase().includes(q) || p.author?.toLowerCase().includes(q)
      )
      : splashDownloadedItems;

    return [...filtered].sort((a, b) => {
      switch (splashSort) {
        case 'oldest':
          return a.downloadedAt - b.downloadedAt;
        case 'likes':
          return (b.likes || 0) - (a.likes || 0);
        case 'downloads':
          return (b.downloads || 0) - (a.downloads || 0);
        case 'title':
          return (a.title || '').localeCompare(b.title || '');
        case 'newest':
        default:
          return b.downloadedAt - a.downloadedAt;
      }
    });
  }, [splashDownloadedItems, splashQuery, splashSort]);

  const isShowingDownloadedSplash = splashType === 'downloaded';
  // Items que efectivamente se muestran en la grilla: los resultados de la
  // API de SteamDeckRepo, o el historial local cuando el filtro activo es
  // "Descargados".
  const displayedSplashItems: SteamDeckRepoPost[] = isShowingDownloadedSplash
    ? filteredDownloadedSplashItems
    : splashItems;

  // Refs a los nodos de cada tarjeta de Splash Videos (indexados por su
  // posición en la grilla) para poder hacer scroll automático hacia la
  // tarjeta enfocada por mando/teclado.
  const splashCardRefs = useRef<Record<number, any>>({});
  // Refs para scroll automático al cambiar de zona (filtros / pager)
  const splashFiltersRef = useRef<any>(null);
  const splashPagerRef = useRef<any>(null);

  useEffect(() => {
    if (visible) {
      setCurrentScreen(initialScreen);
      setScreenHistory([]);
      setMainFocusIndex(0);
      setSubFocusIndex(0);
      setSubColumnIndex(0);
      setAccessibilityLeftIndex(0);
      setAccessibilityFocusArea('left');
      setSystemLeftIndex(0);
      setSystemFocusArea('left');
    }
  }, [visible, initialScreen]);

  useEffect(() => {
    if (activeUser) {
      // Sincroniza con el proceso principal de Electron el comportamiento de
      // suspensión guardado, para que aplique aunque el usuario no entre a
      // Ajustes en esta sesión (p.ej. al reabrir la app tras reiniciarla).
      applyLauncherBehaviorToElectron(
        ((activeUser.settings as any)?.launcherPlayBehavior || 'hide') as LauncherPlayBehavior
      );
    }
  }, [activeUser]);



  // Busca en SteamDeckRepo cuando la sección "Splash Videos" está activa
  // y cambian los filtros. Se debounce el texto de búsqueda para no
  // disparar una petición por cada tecla.
  useEffect(() => {
    if (currentScreen !== 'accessibility' || accessibilityLeftIndex !== 9) return;
    // "Descargados" es un filtro 100% local (historial en localStorage),
    // no dispara ninguna búsqueda contra SteamDeckRepo.
    if (splashType === 'downloaded') {
      setSplashLoading(false);
      setSplashError(null);
      return;
    }

    let cancelled = false;
    setSplashLoading(true);
    setSplashError(null);

    const timeout = setTimeout(async () => {
      try {
        const result = await searchSteamDeckRepo({
          query: splashQuery,
          type: splashType as SteamDeckRepoVideoType,
          sort: splashSort,
          page: splashPage,
          limit: 24,
        });
        if (!cancelled) {
          setSplashItems(result.items);
          setSplashTotalPages(result.totalPages || 1);
        }
      } catch (err: any) {
        if (!cancelled) {
          setSplashItems([]);
          setSplashError(err?.message || 'No se pudo cargar SteamDeckRepo.');
        }
      } finally {
        if (!cancelled) setSplashLoading(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [currentScreen, accessibilityLeftIndex, splashQuery, splashType, splashSort, splashPage]);

  // Vuelve a la página 1 cada vez que cambian los filtros (no en cada cambio de página).
  useEffect(() => {
    setSplashPage(1);
  }, [splashQuery, splashType, splashSort]);

  // Reinicia el foco de mando al entrar a la sección Splash Videos.
  useEffect(() => {
    if (accessibilityLeftIndex === 9) {
      setSplashFocusZone('filters');
      setSplashFilterIndex(0);
      setSplashGridFlatIndex(0);
      setSplashPagerIndex(0);
      setSplashPreviewPost(null);
    }
  }, [accessibilityLeftIndex]);

  // ── Perfil: ver UserProfileView.tsx ────────────────────────────────────

  // Mantiene el índice de la grilla dentro de rango cuando cambian los resultados
  // (ya sean de la API o del historial local de "Descargados"). Un índice por
  // tarjeta, ya que ahora se enfoca la tarjeta completa (no un botón por lado).
  useEffect(() => {
    const maxFlat = Math.max(0, displayedSplashItems.length - 1);
    setSplashGridFlatIndex((prev) => Math.min(prev, maxFlat));
  }, [displayedSplashItems.length]);

  // Hace scroll automático hacia la tarjeta enfocada por mando/teclado, ya
  // que el ScrollView no la sigue solo (el foco es lógico, no de teclado
  // real del navegador).
  useEffect(() => {
    if (accessibilityLeftIndex !== 9 || splashFocusZone !== 'grid') return;
    const node: any = splashCardRefs.current[splashGridFlatIndex];
    const targetNode = node?.scrollIntoView ? node : node?._touchableNode;
    if (targetNode && typeof targetNode.scrollIntoView === 'function') {
      targetNode.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
  }, [accessibilityLeftIndex, splashFocusZone, splashGridFlatIndex, displayedSplashItems]);

  // Scroll automático a la zona de filtros o pager cuando el foco cambia entre zonas.
  useEffect(() => {
    if (accessibilityLeftIndex !== 9) return;
    if (splashFocusZone === 'filters') {
      const node: any = splashFiltersRef.current;
      const targetNode = node?.scrollIntoView ? node : node?._touchableNode;
      if (targetNode && typeof targetNode.scrollIntoView === 'function') {
        targetNode.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    } else if (splashFocusZone === 'pager') {
      const node: any = splashPagerRef.current;
      const targetNode = node?.scrollIntoView ? node : node?._touchableNode;
      if (targetNode && typeof targetNode.scrollIntoView === 'function') {
        targetNode.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [accessibilityLeftIndex, splashFocusZone]);

  /**
   * Descarga un video de SteamDeckRepo vía Electron IPC y lo asigna
   * como splash de boot o de suspend para el usuario activo.
   *
   * Requiere que electron/main.js exponga un handler
   * `downloadSplashVideo(url, target)` que descargue el .webm a
   * userData/WConsole/splash/{boot|suspend}.webm y devuelva la ruta final.
   */
  const handleSetSplashVideo = async (post: SteamDeckRepoPost, target: 'boot' | 'suspend') => {
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.downloadSplashVideo) {
      toastService.show('La descarga de splash requiere la app de escritorio.');
      return;
    }
    setSplashDownloadingId(`${post.id}:${target}`);
    try {
      const res = await (window as any).electronAPI.downloadSplashVideo(post.downloadUrl, target);
      if (res?.success && res.path) {
        // `updateUser` hace deep-merge de `settings` sobre el estado previo,
        // así que basta con escribir el campo de video correspondiente; no hay
        // que esparcir `activeUser?.settings` (que puede estar obsoleto por
        // stale closure) y se evita borrar bootVideoPath/suspendVideoPath al
        // cambiar de idioma u otra configuración.
        updateUser({
          settings: {
            [target === 'boot' ? 'bootVideoPath' : 'suspendVideoPath']: res.path,
          },
        });
        registerDownloadedSplash(post, target);
        toastService.show(
          target === 'boot' ? t('settings.bootVideoUpdated') : t('settings.suspendVideoUpdated')
        );
      } else {
        toastService.show(res?.error || t('settings.videoUpdateError'));
      }
    } catch (err: any) {
      toastService.show(err?.message || t('settings.videoUpdateError'));
    } finally {
      setSplashDownloadingId(null);
    }
  };

  // Acciones disponibles en el modal de preview, según si el post viene de
  // la búsqueda o del historial local de "Descargados".
  const splashModalActions: SplashModalAction[] = useMemo(() => {
    if (!splashPreviewPost) return [];
    const actions: SplashModalAction[] = [
      { id: 'boot', label: t('settings.chooseBootVideo') },
      { id: 'suspend', label: t('settings.chooseSuspendVideo') },
    ];
    if (isShowingDownloadedSplash) {
      actions.push({ id: 'remove', label: t('settings.removeDownloaded') });
    }
    return actions;
  }, [splashPreviewPost, isShowingDownloadedSplash]);

  // Ejecuta una acción del modal de preview. Si se pasa explícitamente
  // (click/touch), se usa esa; si no, se usa la que está enfocada por
  // teclado/mando (evita depender del estado recién actualizado).
  const runSplashModalAction = async (action?: SplashModalAction) => {
    const post = splashPreviewPost;
    const targetAction = action || splashModalActions[splashModalFocusIndex];
    if (!post || !targetAction || splashDownloadingId) return;
    if (targetAction.id === 'remove') {
      removeDownloadedSplash(post.id);
      setSplashPreviewPost(null);
      return;
    }
    await handleSetSplashVideo(post, targetAction.id);
    setSplashPreviewPost(null);
  };

  const openSplashPreview = (post: SteamDeckRepoPost) => {
    setSplashPreviewPost(post);
    setSplashModalFocusIndex(0);
  };

  const navigateToScreen = (screen: SettingsScreenType) => {
    soundService.playActivation?.();
    setScreenHistory((prev) => [...prev, currentScreen]);
    setCurrentScreen(screen);
    setSubFocusIndex(0);
    if (screen === 'system') {
      setSystemFocusArea('left');
      setSystemLeftIndex(0);
    } else if (screen === 'accessibility') {
      setAccessibilityFocusArea('left');
      setAccessibilityLeftIndex(0);
    } else if (screen === 'platforms') {
      setPlatformsFocusArea('left');
      setPlatformsLeftIndex(0);
      setSubColumnIndex(0);
    }
  };

  const handleBack = () => {
    soundService.playBack?.();
    if (currentScreen === 'main') {
      setScreenHistory([]);
      onClose();
      return;
    }
    if (screenHistory.length > 0) {
      const prevScreen = screenHistory[screenHistory.length - 1];
      setScreenHistory((prev) => prev.slice(0, -1));
      setCurrentScreen(prevScreen);
    } else {
      setCurrentScreen('main');
      setScreenHistory([]);
    }
  };

  // ── Perfil: ver UserProfileView.tsx ────────────────────────────────────

  const handleSteamLogin = async () => {
    if (Platform.OS === 'web' && (window as any).electronAPI) {
      const res = await (window as any).electronAPI.steamLogin();
      if (res.success && res.steamId) {
        updateUser({ settings: { ...activeUser?.settings, steamId: res.steamId } as any });
        // Sube el SteamID64 al perfil online para matchear amigos.
        syncProfileMediaToOnline({ ...activeUser, settings: { ...activeUser?.settings, steamId: res.steamId } } as any).catch(() => { });
      } else if (res.error && res.error !== 'Ventana de inicio de sesión cerrada') {
        toastService.show(t('settings.steamLoginError', { error: res.error }));
      }
    } else {
      toastService.show(t('settings.desktopOnly'));
    }
  };

  // ── Accessibility screen: right-column focus helpers ─────────────────────
  const getAccessibilityRightMaxIndex = () => {
    if (accessibilityLeftIndex === 0) return 2;
    if (accessibilityLeftIndex === 1) {
      // Filas: 0=ChooseWallpaper, 1=WallpaperFolder, 2=CapturesFolder, 3=RPCS3Folder
      return 3;
    }
    if (accessibilityLeftIndex === 2) {
      // Filas: 0=ChooseAvatar, 1=AvatarFolder
      return 1;
    }
    if (accessibilityLeftIndex === 3) return 0; // Steam: conectar/desvincular
    if (accessibilityLeftIndex === 4) return 1; // RetroAchievements: 2 inputs
    if (accessibilityLeftIndex === 5) return 7; // Smart Sync: 8 campos
    if (accessibilityLeftIndex === 6) return 1; // Panel del juego: 2 toggles
    if (accessibilityLeftIndex === 7) return 2; // Overlay: 0=toggle, 1=presets, 2=capturar custom
    if (accessibilityLeftIndex === 8) return 4; // Trofeos y Notificaciones (0=Sonido, 1=Posición, 2=Tiempo, 3=Escala, 4=Probar)
    if (accessibilityLeftIndex === 9) return 0; // Splash Videos: navegación por mouse/touch en la grilla
    return 0;
  };

  const persistOverlaySettings = (partial: { overlayEnabled?: boolean; overlayCombo?: string }) => {
    const nextEnabled = partial.overlayEnabled ?? (activeUser?.settings?.overlayEnabled !== false);
    const nextCombo = partial.overlayCombo ?? activeUser?.settings?.overlayCombo ?? 'SELECT_START';
    updateUser({
      settings: {
        ...activeUser?.settings,
        overlayEnabled: nextEnabled,
        overlayCombo: nextCombo,
      } as any,
    });
    applyOverlaySettingsToElectron(nextEnabled, nextCombo);
  };

  // Captura interactiva: lanza xinput-watcher en modo --capture y aplica el combo
  const captureCombo = async () => {
    if (captureState === 'capturing') return;
    setCaptureState('capturing');
    try {
      const result = await (window as any).electronAPI?.captureOverlayCombo?.();
      if (result?.success && result.combo) {
        persistOverlaySettings({ overlayCombo: result.combo });
        setCaptureState('captured');
        setTimeout(() => setCaptureState('idle'), 2500);
      } else {
        setCaptureState('error');
        setTimeout(() => setCaptureState('idle'), 3000);
      }
    } catch {
      setCaptureState('error');
      setTimeout(() => setCaptureState('idle'), 3000);
    }
  };

  const persistLauncherBehavior = (behavior: LauncherPlayBehavior) => {
    updateUser({
      settings: {
        ...activeUser?.settings,
        launcherPlayBehavior: behavior,
      } as any,
    });
    applyLauncherBehaviorToElectron(behavior);
  };

  // ── Alto refresco (elimina el tope de 60 fps de Chromium) ───────────────
  const persistHighRefreshMode = (mode: 'auto' | 'on' | 'off') => {
    if (Platform.OS === 'web' && (window as any).electronAPI?.setHighRefreshMode) {
      (window as any).electronAPI
        .setHighRefreshMode(mode)
        .then((result: any) => {
          if (result?.success) {
            setDisplayInfo((prev: any) => ({
              ...(prev || {}),
              highRefreshMode: result.highRefreshMode,
              highRefreshApplied: result.highRefreshMode !== 'off',
            }));
          }
        })
        .catch(() => { });
    }
  };

  const activateAccessibilityRightItem = () => {
    if (accessibilityLeftIndex === 0) {
      if (subFocusIndex === 0) {
        updateUser({
          settings: {
            ...activeUser?.settings,
            autoPlayVideo: !(activeUser?.settings?.autoPlayVideo !== false),
          },
        });
      } else if (subFocusIndex === 1) {
        updateUser({
          settings: {
            ...activeUser?.settings,
            invertTransitionDirection: !activeUser?.settings?.invertTransitionDirection,
          },
        });
      } else if (subFocusIndex === 2) {
        const current = activeUser?.settings?.storeSource || 'ps5';
        updateUser({
          settings: { ...activeUser?.settings, storeSource: current === 'ps5' ? 'steam' : 'ps5' } as any,
        });
      }
      return;
    }

    if (accessibilityLeftIndex === 1) {
      // Modelo fila/columna:
      //   fila 0 = Choose Wallpaper (1 botón)
      //   fila 1 = Wallpaper Folder: col 0=Select, col 1=Restore (si existe)
      //   fila 2 = Captures Folder:  col 0=Select, col 1=Restore (si existe)
      //   fila 3 = RPCS3 Folder:     col 0=Select, col 1=Restore (si existe)
      const hasWallpaperPath = !!activeUser?.settings?.wallpaperPath;
      const hasCapturePath = !!activeUser?.settings?.capturePath;
      const hasRpcs3Path = !!(activeUser?.settings as any)?.rpcs3Path;

      if (subFocusIndex === 0) {
        onClose();
        onOpenBgModal();
        return;
      }
      if (subFocusIndex === 1) {
        if (subColumnIndex === 0) { onSelectWallpaperFolder(); }
        else if (subColumnIndex === 1 && hasWallpaperPath) {
          updateUser({ settings: { ...activeUser?.settings, wallpaperPath: '' } as any });
        }
        return;
      }
      if (subFocusIndex === 2) {
        if (subColumnIndex === 0) { onSelectCaptureFolder(); }
        else if (subColumnIndex === 1 && hasCapturePath) {
          updateUser({ settings: { ...activeUser?.settings, capturePath: '' } as any });
        }
        return;
      }
      if (subFocusIndex === 3) {
        if (subColumnIndex === 0) { onSelectRpcs3Folder(); }
        else if (subColumnIndex === 1 && hasRpcs3Path) {
          updateUser({ settings: { ...activeUser?.settings, rpcs3Path: '' } as any });
        }
        return;
      }
      return;
    }

    if (accessibilityLeftIndex === 4) {
      // RetroAchievements — text inputs handled inline; Enter here is a no-op
      return;
    }

    if (accessibilityLeftIndex === 2) {
      const hasAvatarPath = !!activeUser?.settings?.avatarPath;
      if (subFocusIndex === 0) {
        onClose();
        onOpenAvatarModal?.();
        return;
      }
      if (subFocusIndex === 1) {
        if (subColumnIndex === 0) { onSelectAvatarFolder?.(); }
        else if (subColumnIndex === 1 && hasAvatarPath) {
          updateUser({ settings: { ...activeUser?.settings, avatarPath: '' } as any });
        }
        return;
      }
      return;
    }

    if (accessibilityLeftIndex === 3) {
      // Steam
      if (activeUser?.settings?.steamId) {
        updateUser({ settings: { ...activeUser?.settings, steamId: '' } as any });
      } else {
        handleSteamLogin();
      }
      return;
    }

    if (accessibilityLeftIndex === 5) {
      const fieldKeys = Object.keys(FIELD_SOURCE_OPTIONS) as SyncFieldKey[];
      const pref = fieldKeys[subFocusIndex];
      if (pref) {
        const currentSync = resolveFieldSyncPreferences(activeUser?.settings?.syncPreferences);
        const options = FIELD_SOURCE_OPTIONS[pref];
        const currentValue = currentSync[pref];
        const curIdx = options.indexOf(currentValue);
        const nextValue = options[(curIdx + 1) % options.length];
        updateUser({
          settings: {
            ...activeUser?.settings,
            syncPreferences: { ...currentSync, [pref]: nextValue } as any,
          },
        });
      }
      return;
    }

    if (accessibilityLeftIndex === 6) {
      if (subFocusIndex === 0) {
        updateUser({
          settings: {
            ...activeUser?.settings,
            showNews: !(activeUser?.settings?.showNews !== false),
          } as any,
        });
      } else if (subFocusIndex === 1) {
        updateUser({
          settings: {
            ...activeUser?.settings,
            showGameMetadata: !(activeUser?.settings?.showGameMetadata !== false),
          } as any,
        });
      }
      return;
    }

    if (accessibilityLeftIndex === 7) {
      const overlayEnabled = activeUser?.settings?.overlayEnabled !== false;
      const overlayCombo = activeUser?.settings?.overlayCombo || 'SELECT_START';
      if (subFocusIndex === 0) {
        persistOverlaySettings({ overlayEnabled: !overlayEnabled });
      } else if (subFocusIndex === 1) {
        const curIdx = OVERLAY_COMBO_OPTIONS.findIndex((opt) => opt.id === overlayCombo);
        const next = OVERLAY_COMBO_OPTIONS[(curIdx + 1) % OVERLAY_COMBO_OPTIONS.length];
        persistOverlaySettings({ overlayCombo: next.id });
      } else if (subFocusIndex === 2) {
        captureCombo();
      }
      return;
    }

    if (accessibilityLeftIndex === 8) {
      // Trofeos y Notificaciones
      if (subFocusIndex === 0) {
        updateTrophyConfig({ soundEnabled: !trophyConfig.soundEnabled });
      } else if (subFocusIndex === 1) {
        const positions = ['topright', 'topcenter', 'topleft', 'bottomright', 'bottomcenter', 'bottomleft'];
        const idx = positions.indexOf(trophyConfig.position);
        updateTrophyConfig({ position: positions[(idx + 1) % positions.length] });
      } else if (subFocusIndex === 2) {
        const durations = [4000, 6000, 8000, 10000];
        const idx = durations.indexOf(trophyConfig.durationMs);
        updateTrophyConfig({ durationMs: durations[(idx + 1) % durations.length] });
      } else if (subFocusIndex === 3) {
        const scales = [80, 100, 120, 140];
        const idx = scales.indexOf(trophyConfig.scale);
        updateTrophyConfig({ scale: scales[(idx + 1) % scales.length] });
      } else if (subFocusIndex === 4) {
        testTrophy('gold');
      }
      return;
    }

    if (accessibilityLeftIndex === 9) {
      // Splash Videos — la búsqueda, filtros y tarjetas se manejan con
      // mouse/touch directamente (onPress de cada control).
      return;
    }
  };

  // ── System screen: right-column focus helpers ────────────────────────────
  const getSystemRightMaxIndex = () => {
    if (systemLeftIndex === 1) return 1; // HDMI toggles
    if (systemLeftIndex === 2) return Math.max(0, LANGUAGE_OPTIONS.length - 1);
    if (systemLeftIndex === 4) return LAUNCHER_BEHAVIOR_OPTIONS.length - 1; // Comportamiento del launcher
    if (systemLeftIndex === 5) return HIGH_REFRESH_OPTIONS.length; // 3 modos + toggle del contador de fps
    return 0;
  };

  const activateSystemRightItem = () => {
    if (systemLeftIndex === 1) {
      if (subFocusIndex === 0) setHdmiDeviceLink((prev) => !prev);
      else if (subFocusIndex === 1) setHdmiHdcp((prev) => !prev);
    } else if (systemLeftIndex === 2) {
      const opt = LANGUAGE_OPTIONS[subFocusIndex];
      if (opt) changeLanguage(opt.id);
    } else if (systemLeftIndex === 4) {
      const opt = LAUNCHER_BEHAVIOR_OPTIONS[subFocusIndex];
      if (opt) persistLauncherBehavior(opt.id);
    } else if (systemLeftIndex === 5) {
      // Las tres primeras filas son los modos de alto refresco; la cuarta
      // activa/desactiva el contador de fps.
      if (subFocusIndex === HIGH_REFRESH_OPTIONS.length) {
        updateUser({
          settings: {
            ...activeUser?.settings,
            showFpsCounter: !activeUser?.settings?.showFpsCounter,
          } as any,
        });
      } else {
        const opt = HIGH_REFRESH_OPTIONS[subFocusIndex];
        if (opt) persistHighRefreshMode(opt.id);
      }
    }
  };

  // Cuando el modal de preview de splash está abierto, el elemento DOM
  // enfocado (p.ej. el botón ✕ de cerrar) recibiría Enter en fase de target
  // y dispararía su click nativo ANTES de que el handler de burbuja (abajo)
  // pueda llamar a runSplashModalAction. Registramos un listener en fase de
  // CAPTURA que llama a preventDefault() en Enter para cancelar ese click
  // nativo, dejando que el handler de burbuja ejecute la acción correcta.
  useEffect(() => {
    if (!visible || !splashPreviewPost) return;

    const preventNativeEnterOnSplashModal = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault();
      }
    };

    window.addEventListener('keydown', preventNativeEnterOnSplashModal, true);
    return () => window.removeEventListener('keydown', preventNativeEnterOnSplashModal, true);
  }, [visible, splashPreviewPost]);

  // Keyboard navigation handler
  useEffect(() => {
    if (!visible) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept if user is typing in an input
      const target = e.target as HTMLElement | null;
      const isInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (showSplashVK) {
        if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
          e.preventDefault();
          setShowSplashVK(false);
          soundService.playNavigation?.();
        }
        return;
      }

      // Modal de preview de Splash Video: mientras está abierto, captura el
      // teclado por completo (no se mezcla con la navegación de la grilla).
      if (splashPreviewPost) {
        if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
          if (!isInput) {
            e.preventDefault();
            setSplashPreviewPost(null);
          }
          return;
        }
        if (isInput) return;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
          e.preventDefault();
          setSplashModalFocusIndex((prev) => Math.max(0, prev - 1));
          soundService.playNavigation();
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
          e.preventDefault();
          setSplashModalFocusIndex((prev) => Math.min(splashModalActions.length - 1, prev + 1));
          soundService.playNavigation();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          runSplashModalAction();
          soundService.playActivation?.();
        }
        return;
      }

      // El perfil, los servicios vinculados y los temas gestionan su propio teclado.
      if (currentScreen === 'profile' || currentScreen === 'users_and_accounts' || currentScreen === 'themes') return;

      if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
        if (!isInput) {
          e.preventDefault();
          handleBack();
        }
        return;
      }

      if (isInput) return;

      if (currentScreen === 'main') {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setMainFocusIndex((prev) => Math.min(prev + 1, 6));
          soundService.playNavigation();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setMainFocusIndex((prev) => Math.max(prev - 1, 0));
          soundService.playNavigation();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          if (mainFocusIndex === 0) navigateToScreen('guide');
          else if (mainFocusIndex === 1) navigateToScreen('accessibility');
          else if (mainFocusIndex === 2) navigateToScreen('users_and_accounts');
          else if (mainFocusIndex === 3) navigateToScreen('platforms');
          else if (mainFocusIndex === 4) navigateToScreen('emulation');
          else if (mainFocusIndex === 5) navigateToScreen('themes');
          else if (mainFocusIndex === 6) navigateToScreen('system');
        }
      } else if (currentScreen === 'platforms') {
        if (platformsFocusArea === 'left') {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setPlatformsLeftIndex((prev) => Math.min(prev + 1, 1));
            setSubFocusIndex(0);
            setSubColumnIndex(0);
            soundService.playNavigation();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setPlatformsLeftIndex((prev) => Math.max(prev - 1, 0));
            setSubFocusIndex(0);
            setSubColumnIndex(0);
            soundService.playNavigation();
          } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
            e.preventDefault();
            setPlatformsFocusArea('right');
            setSubFocusIndex(0);
            setSubColumnIndex(0);
            soundService.playNavigation();
          }
        } else if (platformsLeftIndex === 0) {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            if (subColumnIndex > 0) {
              setSubColumnIndex(0);
            } else {
              setPlatformsFocusArea('left');
            }
            soundService.playNavigation();
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            if (epicPanelRef.current?.hasSecondCol(subFocusIndex)) {
              setSubColumnIndex(1);
            }
            soundService.playNavigation();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            const maxRow = epicPanelRef.current?.getMaxFocusRow() ?? 5;
            setSubFocusIndex((prev) => Math.min(prev + 1, maxRow));
            setSubColumnIndex(0);
            soundService.playNavigation();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSubFocusIndex((prev) => Math.max(prev - 1, 0));
            setSubColumnIndex(0);
            soundService.playNavigation();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            epicPanelRef.current?.activateRow(subFocusIndex, subColumnIndex);
            soundService.playActivation?.();
          }
        } else if (platformsLeftIndex === 1) {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setPlatformsFocusArea('left');
            soundService.playNavigation();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (activeUser?.settings?.steamId) {
              updateUser({ settings: { ...activeUser?.settings, steamId: '' } as any });
            } else {
              handleSteamLogin();
            }
            soundService.playActivation?.();
          }
        }
      } else if (currentScreen === 'accessibility') {
        // L1 / R1 (Q / E / PageUp / PageDown): Cambiar página de resultados (Paginación de la grilla de videos)
        if (accessibilityLeftIndex === 9) {
          const isQ = e.key === 'q' || e.key === 'Q' || e.key === 'PageUp';
          const isE = e.key === 'e' || e.key === 'E' || e.key === 'PageDown';
          if (isQ || isE) {
            e.preventDefault();
            if (isShowingDownloadedSplash) return;
            if (isQ) {
              if (splashPage > 1) {
                setSplashPage((p) => Math.max(1, p - 1));
                setSplashGridFlatIndex(0);
                soundService.playNavigation();
              }
            } else {
              if (splashPage < splashTotalPages) {
                setSplashPage((p) => Math.min(splashTotalPages, p + 1));
                setSplashGridFlatIndex(0);
                soundService.playNavigation();
              }
            }
            return;
          }
        }

        if (accessibilityFocusArea === 'left') {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setAccessibilityLeftIndex((prev) => Math.min(prev + 1, 9));
            setSubFocusIndex(0);
            setSubColumnIndex(0);
            soundService.playNavigation();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setAccessibilityLeftIndex((prev) => Math.max(prev - 1, 0));
            setSubFocusIndex(0);
            setSubColumnIndex(0);
            soundService.playNavigation();
          } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
            e.preventDefault();
            setAccessibilityFocusArea('right');
            setSubFocusIndex(0);
            setSubColumnIndex(0);
            soundService.playNavigation();
          }
        } else if (accessibilityLeftIndex === 9) {
          // Splash Videos: navegación en zonas (buscador -> filtros [tipo + orden] -> grilla -> pager)
          const cols = Math.max(1, splashGridCols);
          const maxFlat = Math.max(0, displayedSplashItems.length - 1);

          if (showSplashVK) return;

          if (gamepadConnected && (e.key === 'x' || e.key === 'X')) {
            if (splashFocusZone === 'search') {
              e.preventDefault();
              setShowSplashVK(true);
              soundService.playActivation?.();
              return;
            }
          }

          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            if (splashFocusZone === 'search') {
              setAccessibilityFocusArea('left');
              soundService.playNavigation();
            } else if (splashFocusZone === 'filters') {
              if (splashFilterIndex < 4) {
                // Fila 1 (Tipo: 0..3)
                if (splashFilterIndex === 0) {
                  setAccessibilityFocusArea('left');
                } else {
                  setSplashFilterIndex((prev) => prev - 1);
                }
              } else {
                // Fila 2 (Orden: 4..8)
                if (splashFilterIndex === 4) {
                  setAccessibilityFocusArea('left');
                } else {
                  setSplashFilterIndex((prev) => prev - 1);
                }
              }
              soundService.playNavigation();
            } else if (splashFocusZone === 'grid') {
              if (splashGridFlatIndex % cols === 0) {
                setAccessibilityFocusArea('left');
              } else {
                setSplashGridFlatIndex((prev) => Math.max(0, prev - 1));
              }
              soundService.playNavigation();
            } else if (splashFocusZone === 'pager') {
              if (splashPagerIndex === 0) {
                setAccessibilityFocusArea('left');
              } else {
                setSplashPagerIndex(0);
              }
              soundService.playNavigation();
            }
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            if (splashFocusZone === 'search') {
              soundService.playNavigation();
            } else if (splashFocusZone === 'filters') {
              if (splashFilterIndex < 4) {
                if (splashFilterIndex < 3) {
                  setSplashFilterIndex((prev) => prev + 1);
                  soundService.playNavigation();
                }
              } else {
                if (splashFilterIndex < 8) {
                  setSplashFilterIndex((prev) => prev + 1);
                  soundService.playNavigation();
                }
              }
            } else if (splashFocusZone === 'grid') {
              if (splashGridFlatIndex < maxFlat) {
                setSplashGridFlatIndex((prev) => prev + 1);
                soundService.playNavigation();
              }
            } else if (splashFocusZone === 'pager') {
              if (splashPagerIndex === 0) {
                setSplashPagerIndex(1);
                soundService.playNavigation();
              }
            }
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            if (splashFocusZone === 'search') {
              setSplashFocusZone('filters');
              const typeIdx = SPLASH_TYPE_FILTERS.findIndex((f) => f.id === splashType);
              setSplashFilterIndex(typeIdx >= 0 ? typeIdx : 0);
              soundService.playNavigation();
            } else if (splashFocusZone === 'filters') {
              if (splashFilterIndex < 4) {
                // De Fila 1 (Tipo) bajar a Fila 2 (Orden)
                const targetCol = Math.min(4, splashFilterIndex);
                setSplashFilterIndex(4 + targetCol);
                soundService.playNavigation();
              } else {
                // De Fila 2 (Orden) bajar a Grilla
                if (displayedSplashItems.length > 0) {
                  setSplashFocusZone('grid');
                  const col = splashFilterIndex - 4;
                  setSplashGridFlatIndex(Math.min(cols - 1, Math.min(maxFlat, col)));
                  soundService.playNavigation();
                }
              }
            } else if (splashFocusZone === 'grid') {
              const next = splashGridFlatIndex + cols;
              if (next <= maxFlat) {
                setSplashGridFlatIndex(next);
                soundService.playNavigation();
              } else if (!isShowingDownloadedSplash && splashTotalPages > 1) {
                setSplashFocusZone('pager');
                setSplashPagerIndex(0);
                soundService.playNavigation();
              }
            }
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (splashFocusZone === 'pager') {
              setSplashFocusZone('grid');
              setSplashGridFlatIndex(maxFlat);
              soundService.playNavigation();
            } else if (splashFocusZone === 'grid') {
              const prev = splashGridFlatIndex - cols;
              if (prev >= 0) {
                setSplashGridFlatIndex(prev);
                soundService.playNavigation();
              } else {
                // De primera fila de Grilla subir a Fila 2 de Filtros (Orden)
                setSplashFocusZone('filters');
                const col = splashGridFlatIndex % cols;
                setSplashFilterIndex(Math.min(8, 4 + col));
                soundService.playNavigation();
              }
            } else if (splashFocusZone === 'filters') {
              if (splashFilterIndex >= 4) {
                // De Fila 2 (Orden) subir a Fila 1 (Tipo)
                const col = splashFilterIndex - 4;
                setSplashFilterIndex(Math.min(3, col));
                soundService.playNavigation();
              } else {
                // De Fila 1 (Tipo) subir al Buscador
                setSplashFocusZone('search');
                soundService.playNavigation();
              }
            }
          } else if (e.key === 'Enter') {
            e.preventDefault();
            if (splashFocusZone === 'search') {
              setShowSplashVK(true);
            } else if (splashFocusZone === 'filters') {
              const item = SPLASH_FILTER_ITEMS[splashFilterIndex];
              if (item?.kind === 'type') {
                setSplashType(item.id as SplashFilterType);
                setSplashGridFlatIndex(0);
              } else if (item?.kind === 'sort') {
                setSplashSort(item.id as SteamDeckRepoSort);
                setSplashGridFlatIndex(0);
              }
            } else if (splashFocusZone === 'grid') {
              const post = displayedSplashItems[splashGridFlatIndex];
              if (post) openSplashPreview(post);
            } else if (splashFocusZone === 'pager') {
              if (splashPagerIndex === 0) setSplashPage((p) => Math.max(1, p - 1));
              else setSplashPage((p) => Math.min(splashTotalPages, p + 1));
            }
            soundService.playActivation?.();
          }
        } else {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            // Si estamos en sección con filas de 2 botones y hay columna derecha activa, ir a columna izquierda
            if ((accessibilityLeftIndex === 1 || accessibilityLeftIndex === 2) && subFocusIndex > 0 && subColumnIndex > 0) {
              setSubColumnIndex(0);
            } else {
              setAccessibilityFocusArea('left');
            }
            soundService.playNavigation();
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            // En sección Wallpapers, filas 1-3 tienen botón derecho (Restore): ir a columna 1
            if (accessibilityLeftIndex === 1 && subFocusIndex >= 1 && subColumnIndex === 0) {
              const hasWallpaperPath = !!activeUser?.settings?.wallpaperPath;
              const hasCapturePath = !!activeUser?.settings?.capturePath;
              const hasRpcs3Path = !!(activeUser?.settings as any)?.rpcs3Path;
              const rowHasSecond =
                (subFocusIndex === 1 && hasWallpaperPath) ||
                (subFocusIndex === 2 && hasCapturePath) ||
                (subFocusIndex === 3 && hasRpcs3Path);
              if (rowHasSecond) setSubColumnIndex(1);
            }
            // En sección Avatares, fila 1 tiene botón Restore
            if (accessibilityLeftIndex === 2 && subFocusIndex === 1 && subColumnIndex === 0) {
              const hasAvatarPath = !!activeUser?.settings?.avatarPath;
              if (hasAvatarPath) setSubColumnIndex(1);
            }
            soundService.playNavigation();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            const maxIdx = getAccessibilityRightMaxIndex();
            setSubFocusIndex((prev) => Math.min(prev + 1, maxIdx));
            setSubColumnIndex(0); // reset columna al cambiar de fila
            soundService.playNavigation();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSubFocusIndex((prev) => Math.max(prev - 1, 0));
            setSubColumnIndex(0); // reset columna al cambiar de fila
            soundService.playNavigation();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            activateAccessibilityRightItem();
            soundService.playActivation?.();
          }
        }
      } else if (currentScreen === 'system') {
        if (systemFocusArea === 'left') {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSystemLeftIndex((prev) => Math.min(prev + 1, 5));
            soundService.playNavigation();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSystemLeftIndex((prev) => Math.max(prev - 1, 0));
            soundService.playNavigation();
          } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
            e.preventDefault();
            setSystemFocusArea('right');
            setSubFocusIndex(0);
            soundService.playNavigation();
          }
        } else {
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            setSystemFocusArea('left');
            soundService.playNavigation();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            const maxIdx = getSystemRightMaxIndex();
            setSubFocusIndex((prev) => Math.min(prev + 1, maxIdx));
            soundService.playNavigation();
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSubFocusIndex((prev) => Math.max(prev - 1, 0));
            soundService.playNavigation();
          } else if (e.key === 'Enter') {
            e.preventDefault();
            activateSystemRightItem();
            soundService.playActivation?.();
          }
        }
      } else {
        // Other sub-screens
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSubFocusIndex((prev) => prev + 1);
          soundService.playNavigation();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSubFocusIndex((prev) => Math.max(prev - 1, 0));
          soundService.playNavigation();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    visible,
    currentScreen,
    mainFocusIndex,
    subFocusIndex,
    subColumnIndex,
    accessibilityLeftIndex,
    accessibilityFocusArea,
    splashFocusZone,
    gamepadConnected,
    splashFilterIndex,
    splashGridFlatIndex,
    splashGridCols,
    splashPagerIndex,
    splashPage,
    splashType,
    displayedSplashItems,
    isShowingDownloadedSplash,
    splashTotalPages,
    splashDownloadingId,
    splashPreviewPost,
    splashModalFocusIndex,
    splashModalActions,
    systemLeftIndex,
    systemFocusArea,
    platformsLeftIndex,
    platformsFocusArea,
    allUsers,
    onSwitchUser,
    onGamePress,
    screenHistory,
    activeUser,
    hdmiDeviceLink,
    hdmiHdcp,
    updateUser,
    changeLanguage,
    onOpenBgModal,
    onSelectWallpaperFolder,
    onSelectCaptureFolder,
    onOpenAvatarModal,
    onSelectAvatarFolder,
    onClose,
  ]);

  const [renderMounted, setRenderMounted] = useState(visible);
  const elementsAnim = useSharedValue(visible ? 1 : 0);

  useEffect(() => {
    if (visible) {
      setRenderMounted(true);
      elementsAnim.value = 0;
      elementsAnim.value = withTiming(1, {
        duration: 560,
        easing: Easing.bezier(0.16, 1, 0.3, 1),
      });
    } else if (renderMounted) {
      elementsAnim.value = withTiming(
        0,
        {
          duration: 160,
          easing: Easing.bezier(0.4, 0, 0.2, 1),
        },
        (finished) => {
          if (finished) {
            runOnJS(setRenderMounted)(false);
          }
        }
      );
    }
  }, [visible]);

  const settingsRootStyle = useAnimatedStyle(() => ({
    opacity: elementsAnim.value,
  }));

  const settingsElementsStyle = useAnimatedStyle(() => ({
    opacity: elementsAnim.value,
    transform: [
      {
        scale: interpolate(
          elementsAnim.value,
          [0, 1],
          [0.96, 1],
          Extrapolation.CLAMP
        ),
      },
    ],
  }));

  if (!renderMounted && !visible) return null;

  // Active user avatar URL
  const userAvatarUri =
    activeUser?.settings?.useSteamAvatar && activeUser?.steamAvatarUrl
      ? activeUser.steamAvatarUrl
      : (activeUser as any)?.avatarBase64 || activeUser?.avatar || null;

  // ==========================================
  // SCREEN: MAIN (Vertical PS5 Settings List)
  // ==========================================


  const renderMainScreen = () => {
    const mainMenuItems = [
      {
        id: 'guide',
        title: t('settings.userGuideShort'),
        icon: 'information-circle-outline' as const,
        onPress: () => navigateToScreen('guide'),
      },
      {
        id: 'accessibility',
        title: t('settings.accessibility'),
        icon: 'accessibility' as const,
        onPress: () => navigateToScreen('accessibility'),
      },
      {
        id: 'users_and_accounts',
        title: t('settings.usersAndAccounts'),
        icon: 'person-circle-outline' as const,
        onPress: () => navigateToScreen('users_and_accounts'),
      },
      {
        id: 'platforms',
        title: t('settings.platforms'),
        icon: 'layers-outline' as const,
        onPress: () => navigateToScreen('platforms'),
      },
      {
        id: 'emulation',
        title: t('emu.title'),
        icon: 'game-controller-outline' as const,
        onPress: () => navigateToScreen('emulation'),
      },
      {
        id: 'themes',
        title: t('settings.themes'),
        icon: 'color-palette-outline' as const,
        onPress: () => navigateToScreen('themes'),
      },
      {
        id: 'system',
        title: t('settings.system'),
        icon: 'cube-outline' as const,
        onPress: () => navigateToScreen('system'),
      },
    ];

    return (
      <View style={styles.contentWrapper}>
        <Text style={styles.mainHeaderTitle}>{t('settings.title')}</Text>

        <View style={styles.elongatedListWrap}>
          <View style={styles.psMenuList}>
            {mainMenuItems.map((item, index) => {
              const isFocused = mainFocusIndex === index;
              return (
                <TouchableOpacity
                  key={item.id}
                  style={[styles.psMenuRow, isFocused && styles.psMenuRowFocused]}
                  activeOpacity={0.8}
                  {...(Platform.OS === 'web' ? { onMouseEnter: () => setMainFocusIndex(index) } : {}) as any}
                  onPress={item.onPress}
                >
                  {isFocused && (
                    <SpinningBorderSearch size={s(180)} spread={1} borderRadius={0} />
                  )}
                  <View style={styles.psMenuRowLeft}>
                    {item.id === 'users_and_accounts' && userAvatarUri ? (
                      <Image
                        source={resolveImageSource(userAvatarUri)}
                        style={styles.mainMenuUserAvatar}
                      />
                    ) : (
                      <Ionicons
                        name={item.icon}
                        size={s(26)}
                        color="#FFFFFF"
                        style={styles.mainMenuItemIcon}
                      />
                    )}
                    <Text style={[styles.psMenuRowText, isFocused && styles.psMenuRowTextFocused]}>
                      {item.title}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>
    );
  };

  // ==========================================
  // SCREEN: GUIDE (User's guide & Other info)
  // ==========================================
  const renderGuideScreen = () => (
    <SettingsGuideScreen styles={styles} s={s} onBack={handleBack} />
  );

  // Filtros de la sección Splash Videos, aplanados en una sola lista para que
  // el mando pueda recorrerlos con Izquierda/Derecha en una sola fila lógica.
  const SPLASH_TYPE_FILTERS: { kind: 'type'; id: SplashFilterType; label: string }[] = [
    { kind: 'type', id: 'all', label: t('settings.filterAll') },
    { kind: 'type', id: 'boot', label: t('settings.filterBootVideos') },
    { kind: 'type', id: 'suspend', label: t('settings.filterSuspendVideos') },
    { kind: 'type', id: 'downloaded', label: t('settings.filterDownloaded') },
  ];
  const SPLASH_SORT_FILTERS: { kind: 'sort'; id: SteamDeckRepoSort; label: string }[] = [
    { kind: 'sort', id: 'newest', label: t('settings.filterNewest') },
    { kind: 'sort', id: 'oldest', label: t('settings.filterOldest') },
    { kind: 'sort', id: 'likes', label: t('settings.filterLikes') },
    { kind: 'sort', id: 'downloads', label: t('settings.filterDownloads') },
    { kind: 'sort', id: 'title', label: t('settings.filterTitle') },
  ];
  const SPLASH_FILTER_ITEMS = [...SPLASH_TYPE_FILTERS, ...SPLASH_SORT_FILTERS];

  // ==========================================
  // SCREEN: ACCESSIBILITY (Two Columns: Visual & Animations, Wallpapers & Captures, Smart Sync)
  // ==========================================
  const renderAccessibilityScreen = () => {
    const accessibilitySections = [
      { id: 'visual', title: t('settings.accVisual') },
      { id: 'wallpapers', title: t('settings.accWallpapers') },
      { id: 'avatars', title: t('settings.avatars') },
      { id: 'steam', title: 'Steam' },
      { id: 'retroachievements', title: 'RetroAchievements' },
      { id: 'sync', title: t('settings.smartSync') },
      { id: 'gamepanel', title: t('settings.gamePanel') },
      { id: 'overlay', title: t('settings.overlay') },
      { id: 'trophies', title: t('settings.trophyNotifTitle') },
      { id: 'splash', title: t('settings.steamDeckRepo') },
    ];

    return (
      <View style={styles.contentWrapper}>
        <View style={styles.subScreenHeader}>
          <TouchableOpacity style={styles.backButtonInline} onPress={handleBack}>
            <Ionicons name="arrow-back" size={s(24)} color="#FFF" />
          </TouchableOpacity>
          <Text style={styles.subScreenHeaderTitle}>{t('settings.accessibility')}</Text>
        </View>

        <View style={styles.twoColumnContainer}>
          {/* Left Column (Submenu items) */}
          <View style={styles.systemLeftColumn}>
            {accessibilitySections.map((sec, idx) => {
              const isSelected = accessibilityLeftIndex === idx;
              const isFocused = accessibilityFocusArea === 'left' && accessibilityLeftIndex === idx;
              return (
                <TouchableOpacity
                  key={sec.id}
                  style={[
                    styles.systemLeftItem,
                    isSelected && styles.systemLeftItemActive,
                    isFocused && styles.systemLeftItemFocused,
                  ]}
                  onPress={() => {
                    setAccessibilityLeftIndex(idx);
                    soundService.playNavigation();
                  }}
                >
                  {isFocused && <SpinningBorderSearch size={s(200)} spread={1} borderRadius={0} />}
                  <Text
                    style={[
                      styles.systemLeftItemText,
                      isSelected && styles.systemLeftItemTextActive,
                    ]}
                  >
                    {sec.title}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Right Column (Submenu Content) */}
          <View style={styles.systemRightColumn}>
            {accessibilityLeftIndex === 0 && (
              <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                <Text style={styles.rightSectionTitle}>{t('settings.accVisual')}</Text>

                {/* Auto Play Video Toggle */}
                <View
                  style={[
                    styles.toggleRowSection,
                    accessibilityFocusArea === 'right' && subFocusIndex === 0 && styles.rightItemFocused,
                  ]}
                >
                  {accessibilityFocusArea === 'right' && subFocusIndex === 0 && <SpinningBorderSettings size={s(200)} spread={0} borderRadius={0} />}
                  <View style={{ flex: 1, paddingRight: 20 }}>
                    <Text style={styles.toggleRowTitle}>{t('settings.autoPlayVideo')}</Text>
                    <Text style={styles.toggleRowDesc}>{t('settings.autoPlayVideoDesc')}</Text>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.psSwitch,
                      activeUser?.settings?.autoPlayVideo !== false && styles.psSwitchActive,
                    ]}
                    onPress={() =>
                      updateUser({
                        settings: {
                          ...activeUser?.settings,
                          autoPlayVideo: !(activeUser?.settings?.autoPlayVideo !== false),
                        },
                      })
                    }
                  >
                    <View
                      style={[
                        styles.psSwitchThumb,
                        activeUser?.settings?.autoPlayVideo !== false && styles.psSwitchThumbActive,
                      ]}
                    />
                  </TouchableOpacity>
                </View>

                {/* Invert Transition Toggle */}
                <View
                  style={[
                    styles.toggleRowSection,
                    accessibilityFocusArea === 'right' && subFocusIndex === 1 && styles.rightItemFocused,
                  ]}
                >
                  {accessibilityFocusArea === 'right' && subFocusIndex === 1 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                  <View style={{ flex: 1, paddingRight: 20 }}>
                    <Text style={styles.toggleRowTitle}>{t('settings.invertTransition')}</Text>
                    <Text style={styles.toggleRowDesc}>{t('settings.invertTransitionDesc')}</Text>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.psSwitch,
                      activeUser?.settings?.invertTransitionDirection === true && styles.psSwitchActive,
                    ]}
                    onPress={() =>
                      updateUser({
                        settings: {
                          ...activeUser?.settings,
                          invertTransitionDirection: !activeUser?.settings?.invertTransitionDirection,
                        },
                      })
                    }
                  >
                    <View
                      style={[
                        styles.psSwitchThumb,
                        activeUser?.settings?.invertTransitionDirection === true && styles.psSwitchThumbActive,
                      ]}
                    />
                  </TouchableOpacity>
                </View>

                {/* Fuente de la tienda: PS5 Store o Steam */}
                <View
                  style={[
                    styles.toggleRowSection,
                    accessibilityFocusArea === 'right' && subFocusIndex === 2 && styles.rightItemFocused,
                  ]}
                >
                  {accessibilityFocusArea === 'right' && subFocusIndex === 2 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                  <View style={{ flex: 1, paddingRight: 20 }}>
                    <Text style={styles.toggleRowTitle}>{t('settings.storeSource')}</Text>
                    <Text style={styles.toggleRowDesc}>{t('settings.storeSourceDesc')}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    {(['ps5', 'steam'] as const).map((opt) => {
                      const isActive = (activeUser?.settings?.storeSource || 'ps5') === opt;
                      return (
                        <TouchableOpacity
                          key={opt}
                          style={[styles.platformBtn, isActive && styles.platformBtnActive]}
                          onPress={() => updateUser({ settings: { ...activeUser?.settings, storeSource: opt } as any })}
                        >
                          <Text style={[styles.platformBtnText, isActive && styles.platformBtnTextActive]}>
                            {opt === 'ps5' ? 'PS5 Store' : 'Steam'}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>
              </ScrollView>
            )}

            {accessibilityLeftIndex === 1 && (() => {
              const hasWallpaperPath = !!activeUser?.settings?.wallpaperPath;
              const hasCapturePath = !!activeUser?.settings?.capturePath;
              const hasRpcs3Path = !!(activeUser?.settings as any)?.rpcs3Path;
              const isRightFocused = accessibilityFocusArea === 'right';
              // Helper: ¿está enfocado el botón en (fila, col)?
              const isFocused = (row: number, col: number) =>
                isRightFocused && subFocusIndex === row && subColumnIndex === col;

              return (
                <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                  <Text style={styles.rightSectionTitle}>{t('settings.accWallpapers')}</Text>

                  {/* Wallpaper Selection */}
                  <View style={styles.cardSection}>
                    <Text style={styles.sectionLabel}>{t('settings.wallpaper')}</Text>
                    <TouchableOpacity
                      style={[
                        styles.actionBtnSecondary,
                        isFocused(0, 0) && styles.rightItemFocused,
                      ]}
                      onPress={() => {
                        onClose();
                        onOpenBgModal();
                      }}
                    >
                      {isFocused(0, 0) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                      <Ionicons name="image-outline" size={s(20)} color="#FFF" />
                      <Text style={styles.actionBtnSecondaryText}>{t('settings.chooseWallpaper')}</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Wallpaper Folder */}
                  <View style={styles.cardSection}>
                    <Text style={styles.sectionLabel}>{t('settings.wallpaperFolder')}</Text>
                    <Text style={styles.pathDesc}>
                      {t('settings.currentPath', {
                        path: activeUser?.settings?.wallpaperPath || t('settings.defaultWallpapers'),
                      })}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                      <TouchableOpacity
                        style={[
                          styles.actionBtnSecondary,
                          isFocused(1, 0) && styles.rightItemFocused,
                        ]}
                        onPress={onSelectWallpaperFolder}
                      >
                        {isFocused(1, 0) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                        <Ionicons name="folder-open-outline" size={s(20)} color="#FFF" />
                        <Text style={styles.actionBtnSecondaryText}>{t('settings.selectFolder')}</Text>
                      </TouchableOpacity>
                      {hasWallpaperPath ? (
                        <TouchableOpacity
                          style={[
                            styles.actionBtnSecondary,
                            { backgroundColor: '#3D1E24', borderColor: '#772233' },
                            isFocused(1, 1) && styles.rightItemFocused,
                          ]}
                          onPress={() =>
                            updateUser({
                              settings: { ...activeUser?.settings, wallpaperPath: '' } as any,
                            })
                          }
                        >
                          {isFocused(1, 1) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                          <Ionicons name="trash-outline" size={s(18)} color="#FF5566" />
                          <Text style={[styles.actionBtnSecondaryText, { color: '#FF5566' }]}>
                            {t('settings.restoreDefault')}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>

                  {/* Captures Folder */}
                  <View style={styles.cardSection}>
                    <Text style={styles.sectionLabel}>{t('settings.capturesFolder')}</Text>
                    <Text style={styles.pathDesc}>
                      {t('settings.currentPath', {
                        path: activeUser?.settings?.capturePath || t('settings.defaultCaptures'),
                      })}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                      <TouchableOpacity
                        style={[
                          styles.actionBtnSecondary,
                          isFocused(2, 0) && styles.rightItemFocused,
                        ]}
                        onPress={onSelectCaptureFolder}
                      >
                        {isFocused(2, 0) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                        <Ionicons name="folder-open-outline" size={s(20)} color="#FFF" />
                        <Text style={styles.actionBtnSecondaryText}>{t('settings.selectFolder')}</Text>
                      </TouchableOpacity>
                      {hasCapturePath ? (
                        <TouchableOpacity
                          style={[
                            styles.actionBtnSecondary,
                            { backgroundColor: '#3D1E24', borderColor: '#772233' },
                            isFocused(2, 1) && styles.rightItemFocused,
                          ]}
                          onPress={() =>
                            updateUser({
                              settings: { ...activeUser?.settings, capturePath: '' } as any,
                            })
                          }
                        >
                          {isFocused(2, 1) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                          <Ionicons name="trash-outline" size={s(18)} color="#FF5566" />
                          <Text style={[styles.actionBtnSecondaryText, { color: '#FF5566' }]}>
                            {t('settings.restoreDefault')}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>

                  {/* RPCS3 Folder */}
                  <View style={styles.cardSection}>
                    <Text style={styles.sectionLabel}>{t('settings.rpcs3Folder')}</Text>
                    <Text style={styles.pathDesc}>
                      {t('settings.rpcs3FolderDesc')}
                    </Text>
                    <Text style={[styles.pathDesc, { marginTop: 4, opacity: 0.6 }]}>
                      {t('settings.rpcs3Path', {
                        path: (activeUser?.settings as any)?.rpcs3Path || t('settings.rpcs3NotConfigured'),
                      })}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                      <TouchableOpacity
                        style={[
                          styles.actionBtnSecondary,
                          isFocused(3, 0) && styles.rightItemFocused,
                        ]}
                        onPress={onSelectRpcs3Folder}
                      >
                        {isFocused(3, 0) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                        <Ionicons name="folder-open-outline" size={s(20)} color="#FFF" />
                        <Text style={styles.actionBtnSecondaryText}>{t('settings.selectFolder')}</Text>
                      </TouchableOpacity>
                      {hasRpcs3Path ? (
                        <TouchableOpacity
                          style={[
                            styles.actionBtnSecondary,
                            { backgroundColor: '#3D1E24', borderColor: '#772233' },
                            isFocused(3, 1) && styles.rightItemFocused,
                          ]}
                          onPress={() =>
                            updateUser({
                              settings: { ...activeUser?.settings, rpcs3Path: '' } as any,
                            })
                          }
                        >
                          {isFocused(3, 1) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                          <Ionicons name="trash-outline" size={s(18)} color="#FF5566" />
                          <Text style={[styles.actionBtnSecondaryText, { color: '#FF5566' }]}>
                            {t('settings.restoreDefault')}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                </ScrollView>
              );
            })()}

            {accessibilityLeftIndex === 2 && (() => {
              const hasAvatarPath = !!activeUser?.settings?.avatarPath;
              const isRightFocused = accessibilityFocusArea === 'right';
              const isFocused = (row: number, col: number) =>
                isRightFocused && subFocusIndex === row && subColumnIndex === col;

              return (
                <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                  <Text style={styles.rightSectionTitle}>{t('settings.avatars')}</Text>

                  <Text style={styles.pathDesc}>
                    {t('settings.pickAvatarDesc')}
                  </Text>

                  {/* Avatar Selection */}
                  <View style={styles.cardSection}>
                    <Text style={styles.sectionLabel}>{t('settings.pickAvatar')}</Text>
                    <TouchableOpacity
                      style={[
                        styles.actionBtnSecondary,
                        isFocused(0, 0) && styles.rightItemFocused,
                      ]}
                      onPress={() => {
                        onClose();
                        onOpenAvatarModal?.();
                      }}
                    >
                      {isFocused(0, 0) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                      <Ionicons name="person-circle-outline" size={s(20)} color="#FFF" />
                      <Text style={styles.actionBtnSecondaryText}>{t('settings.chooseAvatar')}</Text>
                    </TouchableOpacity>
                  </View>

                  {/* Avatar Folder */}
                  <View style={styles.cardSection}>
                    <Text style={styles.sectionLabel}>{t('settings.avatarFolder')}</Text>
                    <Text style={styles.pathDesc}>
                      {t('settings.currentPath', {
                        path: activeUser?.settings?.avatarPath || t('settings.defaultAvatars'),
                      })}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
                      <TouchableOpacity
                        style={[
                          styles.actionBtnSecondary,
                          isFocused(1, 0) && styles.rightItemFocused,
                        ]}
                        onPress={onSelectAvatarFolder}
                      >
                        {isFocused(1, 0) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                        <Ionicons name="folder-open-outline" size={s(20)} color="#FFF" />
                        <Text style={styles.actionBtnSecondaryText}>{t('settings.selectFolder')}</Text>
                      </TouchableOpacity>
                      {hasAvatarPath ? (
                        <TouchableOpacity
                          style={[
                            styles.actionBtnSecondary,
                            { backgroundColor: '#3D1E24', borderColor: '#772233' },
                            isFocused(1, 1) && styles.rightItemFocused,
                          ]}
                          onPress={() =>
                            updateUser({
                              settings: { ...activeUser?.settings, avatarPath: '' } as any,
                            })
                          }
                        >
                          {isFocused(1, 1) && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                          <Ionicons name="trash-outline" size={s(18)} color="#FF5566" />
                          <Text style={[styles.actionBtnSecondaryText, { color: '#FF5566' }]}>
                            {t('settings.restoreDefault')}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                </ScrollView>
              );
            })()}

            {accessibilityLeftIndex === 3 && (() => {
              const isRightFocused = accessibilityFocusArea === 'right';
              const isConnected = !!activeUser?.settings?.steamId;

              return (
                <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                  <Text style={styles.rightSectionTitle}>Steam</Text>
                  <Text style={[styles.pathDesc, { marginBottom: 16 }]}>
                    {t('settings.Steam')}
                  </Text>

                  <View style={styles.cardSection}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Ionicons name="logo-steam" size={s(26)} color="#FFF" />
                        <View>
                          <Text style={styles.toggleRowTitle}>Steam</Text>
                          {isConnected && (
                            <Text style={styles.toggleRowDesc}>
                              Conectado (ID: {activeUser?.settings?.steamId})
                            </Text>
                          )}
                        </View>
                      </View>

                      <TouchableOpacity
                        style={[
                          isConnected
                            ? [styles.actionBtnSecondary, { backgroundColor: '#3D1E24', borderColor: '#772233' }]
                            : styles.actionBtnSecondary,
                          isRightFocused && subFocusIndex === 0 && styles.rightItemFocused,
                        ]}
                        onPress={() => {
                          if (isConnected) {
                            updateUser({ settings: { ...activeUser?.settings, steamId: '' } as any });
                          } else {
                            handleSteamLogin();
                          }
                        }}
                      >
                        {isConnected ? (
                          <>
                            {isRightFocused && subFocusIndex === 0 && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                            <Ionicons name="unlink-outline" size={s(18)} color="#ffffffff" />
                            <Text style={[styles.actionBtnSecondaryText, { color: '#ffffffff' }]}>{t('settings.unlink')}</Text>
                          </>
                        ) : (
                          <>
                            <Ionicons name="log-in-outline" size={s(18)} color="#FFF" />
                            <Text style={styles.actionBtnSecondaryText}>{t('settings.steamLink')}</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    </View>
                  </View>
                </ScrollView>
              );
            })()}

            {accessibilityLeftIndex === 4 && (() => {
              const isRightFocused = accessibilityFocusArea === 'right';
              const raUsername = activeUser?.settings?.raUsername || '';
              const raApiKey = activeUser?.settings?.raApiKey || '';
              return (
                <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                  <Text style={styles.rightSectionTitle}>RetroAchievements</Text>
                  <Text style={[styles.pathDesc, { marginBottom: 16 }]}>
                    {t('settings.achievementDesc')}
                  </Text>

                  {/* RA Username */}
                  <View style={styles.cardSection}>
                    <Text style={styles.sectionLabel}>{t('settings.achievementUsername')}</Text>
                    <TextInput
                      style={[styles.raInput, isRightFocused && subFocusIndex === 0 && styles.rightItemFocused]}
                      placeholder={t('settings.achievementUsernamePlaceholder')}
                      placeholderTextColor="rgba(255,255,255,0.3)"
                      value={raUsername}
                      autoCapitalize="none"
                      autoCorrect={false}
                      onChangeText={(val) =>
                        updateUser({ settings: { ...activeUser?.settings, raUsername: val } as any })
                      }
                    />
                  </View>

                  {/* RA API Key */}
                  <View style={styles.cardSection}>
                    <Text style={styles.sectionLabel}>{t('settings.achievementApiKey')}</Text>
                    <Text style={[styles.pathDesc, { marginBottom: 6 }]}>
                      {t('settings.achievementGetApiKey')}
                    </Text>
                    <TextInput
                      style={[styles.raInput, isRightFocused && subFocusIndex === 1 && styles.rightItemFocused]}
                      placeholder={t('settings.achievementApiKeyPlaceholder')}
                      placeholderTextColor="rgba(255,255,255,0.3)"
                      value={raApiKey}
                      autoCapitalize="none"
                      autoCorrect={false}
                      secureTextEntry={false}
                      onChangeText={(val) =>
                        updateUser({ settings: { ...activeUser?.settings, raApiKey: val } as any })
                      }
                    />
                  </View>

                  {/* Connection status */}
                  <View style={[styles.cardSection, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
                    <Ionicons
                      name={raUsername && raApiKey ? 'checkmark-circle' : 'alert-circle-outline'}
                      size={s(22)}
                      color={raUsername && raApiKey ? '#1DB954' : '#FF5566'}
                    />
                    <Text style={[styles.pathDesc, { flex: 1 }]}>
                      {raUsername && raApiKey
                        ? `${t('settings.achievementLoginSuccess', { raUsername })}`
                        : t('settings.achievementNotConfigured')}
                    </Text>
                  </View>
                </ScrollView>
              );
            })()}

            {accessibilityLeftIndex === 6 && (
              <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                <Text style={styles.rightSectionTitle}>{t('settings.gamePanel')}</Text>
                <Text style={[styles.pathDesc, { marginBottom: 16 }]}>{t('settings.gamePanelDesc')}</Text>

                {/* Mostrar noticias */}
                <View
                  style={[
                    styles.toggleRowSection,
                    accessibilityFocusArea === 'right' && subFocusIndex === 0 && styles.rightItemFocused,
                  ]}
                >
                  {accessibilityFocusArea === 'right' && subFocusIndex === 0 && <SpinningBorderSettings size={s(200)} spread={0.5} borderRadius={0} />}
                  <View style={{ flex: 1, paddingRight: 20 }}>
                    <Text style={styles.toggleRowTitle}>{t('settings.showNews')}</Text>
                    <Text style={styles.toggleRowDesc}>{t('settings.showNewsDesc')}</Text>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.psSwitch,
                      activeUser?.settings?.showNews !== false && styles.psSwitchActive,
                    ]}
                    onPress={() =>
                      updateUser({
                        settings: {
                          ...activeUser?.settings,
                          showNews: !(activeUser?.settings?.showNews !== false),
                        } as any,
                      })
                    }
                  >
                    <View
                      style={[
                        styles.psSwitchThumb,
                        activeUser?.settings?.showNews !== false && styles.psSwitchThumbActive,
                      ]}
                    />
                  </TouchableOpacity>
                </View>

                {/* Ficha de metadatos */}
                <View
                  style={[
                    styles.toggleRowSection,
                    accessibilityFocusArea === 'right' && subFocusIndex === 1 && styles.rightItemFocused,
                  ]}
                >
                  {accessibilityFocusArea === 'right' && subFocusIndex === 1 && <SpinningBorderSettings size={s(200)} spread={0.5} borderRadius={0} />}
                  <View style={{ flex: 1, paddingRight: 20 }}>
                    <Text style={styles.toggleRowTitle}>{t('settings.showGameMetadata')}</Text>
                    <Text style={styles.toggleRowDesc}>{t('settings.showGameMetadataDesc')}</Text>
                  </View>
                  <TouchableOpacity
                    style={[
                      styles.psSwitch,
                      activeUser?.settings?.showGameMetadata !== false && styles.psSwitchActive,
                    ]}
                    onPress={() =>
                      updateUser({
                        settings: {
                          ...activeUser?.settings,
                          showGameMetadata: !(activeUser?.settings?.showGameMetadata !== false),
                        } as any,
                      })
                    }
                  >
                    <View
                      style={[
                        styles.psSwitchThumb,
                        activeUser?.settings?.showGameMetadata !== false && styles.psSwitchThumbActive,
                      ]}
                    />
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}

            {accessibilityLeftIndex === 7 && (() => {
              const overlayEnabled = activeUser?.settings?.overlayEnabled !== false;
              const overlayCombo = activeUser?.settings?.overlayCombo || 'SELECT_START';
              const isRightFocused = accessibilityFocusArea === 'right';

              return (
                <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                  <Text style={styles.rightSectionTitle}>{t('settings.overlay')}</Text>

                  <View
                    style={[
                      styles.toggleRowSection,
                      isRightFocused && subFocusIndex === 0 && styles.rightItemFocused,
                    ]}
                  >
                    {isRightFocused && subFocusIndex === 0 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                    <View style={{ flex: 1, paddingRight: 20 }}>
                      <Text style={styles.toggleRowTitle}>{t('settings.enableOverlay')}</Text>
                      <Text style={styles.toggleRowDesc}>{t('settings.enableOverlayDesc')}</Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.psSwitch, overlayEnabled && styles.psSwitchActive]}
                      onPress={() => persistOverlaySettings({ overlayEnabled: !overlayEnabled })}
                    >
                      <View
                        style={[
                          styles.psSwitchThumb,
                          overlayEnabled && styles.psSwitchThumbActive,
                        ]}
                      />
                    </TouchableOpacity>
                  </View>

                  <View
                    style={[
                      styles.toggleRowSection,
                      { alignItems: 'flex-start' },
                      isRightFocused && subFocusIndex === 1 && styles.rightItemFocused,
                    ]}
                  >
                    {isRightFocused && subFocusIndex === 1 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                    <View style={{ flex: 1, paddingRight: 20 }}>
                      <Text style={styles.toggleRowTitle}>{t('settings.overlayCombo')}</Text>
                      <Text style={styles.toggleRowDesc}>{t('settings.overlayComboDesc')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, maxWidth: 420, justifyContent: 'flex-end' }}>
                      {OVERLAY_COMBO_OPTIONS.map((opt) => {
                        const isActive = overlayCombo === opt.id;
                        return (
                          <TouchableOpacity
                            key={opt.id}
                            style={[styles.platformBtn, isActive && styles.platformBtnActive]}
                            onPress={() => persistOverlaySettings({ overlayCombo: opt.id })}
                          >
                            <Text style={[styles.platformBtnText, isActive && styles.platformBtnTextActive]}>
                              {t(opt.labelKey)}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                      {overlayCombo.startsWith('RAW:') && (
                        <View style={[styles.platformBtn, styles.platformBtnActive]}>
                          <Text style={[styles.platformBtnText, styles.platformBtnTextActive]}>
                            {formatCustomCombo(overlayCombo)}
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  {/* Fila 2: Mapeo interactivo personalizado */}
                  {Platform.OS === 'web' && (window as any).electronAPI?.captureOverlayCombo && (
                    <View
                      style={[
                        styles.toggleRowSection,
                        { alignItems: 'center' },
                        isRightFocused && subFocusIndex === 2 && styles.rightItemFocused,
                      ]}
                    >
                      {isRightFocused && subFocusIndex === 2 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                      <View style={{ flex: 1, paddingRight: 20 }}>
                        <Text style={styles.toggleRowTitle}>{t('settings.customMapping')}</Text>
                        <Text style={styles.toggleRowDesc}>{t('settings.captureComboDesc')}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', minWidth: 220 }}>
                        <TouchableOpacity
                          style={[
                            styles.platformBtn,
                            { paddingHorizontal: 16, paddingVertical: 10 },
                            overlayCombo.startsWith('RAW:') && styles.platformBtnActive,
                            captureState === 'capturing' && { opacity: 0.85, borderColor: '#3b82f6', backgroundColor: 'rgba(59,130,246,0.2)' },
                            captureState === 'captured' && { borderColor: '#10b981', backgroundColor: 'rgba(16,185,129,0.2)' },
                            captureState === 'error' && { borderColor: '#ef4444', backgroundColor: 'rgba(239,68,68,0.2)' },
                          ]}
                          onPress={captureCombo}
                          disabled={captureState === 'capturing'}
                        >
                          <Text style={[
                            styles.platformBtnText,
                            overlayCombo.startsWith('RAW:') && styles.platformBtnTextActive,
                            captureState === 'capturing' && { color: '#60a5fa' },
                            captureState === 'captured' && { color: '#34d399' },
                            captureState === 'error' && { color: '#f87171' },
                          ]}>
                            {captureState === 'capturing'
                              ? t('settings.captureComboPressButtons')
                              : captureState === 'captured'
                                ? `${t('settings.comboCaptured')}: ${formatCustomCombo(overlayCombo)}`
                                : captureState === 'error'
                                  ? t('settings.comboCaptureError')
                                  : overlayCombo.startsWith('RAW:')
                                    ? `🎮 ${formatCustomCombo(overlayCombo)}`
                                    : `🎮 ${t('settings.captureCombo')}`}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </ScrollView>
              );
            })()}

            {accessibilityLeftIndex === 8 && (() => {
              const isRightFocused = accessibilityFocusArea === 'right';

              const TROPHY_POSITIONS = [
                { id: 'topright', label: t('settings.trophyPos.topright') },
                { id: 'topcenter', label: t('settings.trophyPos.topcenter') },
                { id: 'topleft', label: t('settings.trophyPos.topleft') },
                { id: 'bottomright', label: t('settings.trophyPos.bottomright') },
                { id: 'bottomcenter', label: t('settings.trophyPos.bottomcenter') },
                { id: 'bottomleft', label: t('settings.trophyPos.bottomleft') },
              ];

              const TROPHY_DURATIONS = [
                { ms: 4000, label: '4s' },
                { ms: 6000, label: '6s (Normal)' },
                { ms: 8000, label: '8s' },
                { ms: 10000, label: '10s' },
              ];

              const TROPHY_SCALES = [
                { scale: 80, label: '80%' },
                { scale: 100, label: '100%' },
                { scale: 120, label: '120%' },
                { scale: 140, label: '140%' },
              ];

              return (
                <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                  <Text style={styles.rightSectionTitle}>{t('settings.trophyNotifTitle')} (Estilo PS5)</Text>
                  <Text style={[styles.pathDesc, { marginBottom: 16 }]}>
                    {t('settings.trophyNotifDesc')}
                  </Text>

                  {/* Fila 0: Sonidos de Trofeo */}
                  <View
                    style={[
                      styles.toggleRowSection,
                      isRightFocused && subFocusIndex === 0 && styles.rightItemFocused,
                    ]}
                  >
                    {isRightFocused && subFocusIndex === 0 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                    <View style={{ flex: 1, paddingRight: 20 }}>
                      <Text style={styles.toggleRowTitle}>{t('settings.trophySound')}</Text>
                      <Text style={styles.toggleRowDesc}>{t('settings.trophySoundDesc')}</Text>
                    </View>
                    <TouchableOpacity
                      style={[styles.psSwitch, trophyConfig.soundEnabled && styles.psSwitchActive]}
                      onPress={() => updateTrophyConfig({ soundEnabled: !trophyConfig.soundEnabled })}
                    >
                      <View
                        style={[
                          styles.psSwitchThumb,
                          trophyConfig.soundEnabled && styles.psSwitchThumbActive,
                        ]}
                      />
                    </TouchableOpacity>
                  </View>

                  {/* Fila 1: Posición */}
                  <View
                    style={[
                      styles.toggleRowSection,
                      { alignItems: 'flex-start' },
                      isRightFocused && subFocusIndex === 1 && styles.rightItemFocused,
                    ]}
                  >
                    {isRightFocused && subFocusIndex === 1 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                    <View style={{ flex: 1, paddingRight: 20 }}>
                      <Text style={styles.toggleRowTitle}>{t('settings.trophyPosition')}</Text>
                      <Text style={styles.toggleRowDesc}>{t('settings.trophyPositionDesc')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, maxWidth: 440, justifyContent: 'flex-end' }}>
                      {TROPHY_POSITIONS.map((opt) => {
                        const isActive = trophyConfig.position === opt.id;
                        return (
                          <TouchableOpacity
                            key={opt.id}
                            style={[styles.platformBtn, isActive && styles.platformBtnActive]}
                            onPress={() => updateTrophyConfig({ position: opt.id })}
                          >
                            <Text style={[styles.platformBtnText, isActive && styles.platformBtnTextActive]}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* Fila 2: Duración */}
                  <View
                    style={[
                      styles.toggleRowSection,
                      { alignItems: 'flex-start' },
                      isRightFocused && subFocusIndex === 2 && styles.rightItemFocused,
                    ]}
                  >
                    {isRightFocused && subFocusIndex === 2 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                    <View style={{ flex: 1, paddingRight: 20 }}>
                      <Text style={styles.toggleRowTitle}>{t('settings.trophyDuration')}</Text>
                      <Text style={styles.toggleRowDesc}>{t('settings.trophyDurationDesc')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, maxWidth: 380, justifyContent: 'flex-end' }}>
                      {TROPHY_DURATIONS.map((opt) => {
                        const isActive = trophyConfig.durationMs === opt.ms;
                        return (
                          <TouchableOpacity
                            key={opt.ms}
                            style={[styles.platformBtn, isActive && styles.platformBtnActive]}
                            onPress={() => updateTrophyConfig({ durationMs: opt.ms })}
                          >
                            <Text style={[styles.platformBtnText, isActive && styles.platformBtnTextActive]}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* Fila 3: Escala */}
                  <View
                    style={[
                      styles.toggleRowSection,
                      { alignItems: 'flex-start' },
                      isRightFocused && subFocusIndex === 3 && styles.rightItemFocused,
                    ]}
                  >
                    {isRightFocused && subFocusIndex === 3 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                    <View style={{ flex: 1, paddingRight: 20 }}>
                      <Text style={styles.toggleRowTitle}>{t('settings.trophyScale')}</Text>
                      <Text style={styles.toggleRowDesc}>{t('settings.trophyScaleDesc')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, maxWidth: 380, justifyContent: 'flex-end' }}>
                      {TROPHY_SCALES.map((opt) => {
                        const isActive = (trophyConfig.scale || 100) === opt.scale;
                        return (
                          <TouchableOpacity
                            key={opt.scale}
                            style={[styles.platformBtn, isActive && styles.platformBtnActive]}
                            onPress={() => updateTrophyConfig({ scale: opt.scale })}
                          >
                            <Text style={[styles.platformBtnText, isActive && styles.platformBtnTextActive]}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* Fila 4: Probar Notificación */}
                  <View
                    style={[
                      styles.toggleRowSection,
                      { alignItems: 'center' },
                      isRightFocused && subFocusIndex === 4 && styles.rightItemFocused,
                    ]}
                  >
                    {isRightFocused && subFocusIndex === 4 && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                    <View style={{ flex: 1, paddingRight: 20 }}>
                      <Text style={styles.toggleRowTitle}>{t('settings.trophyTest')}</Text>
                      <Text style={styles.toggleRowDesc}>{t('settings.trophyTestDesc')}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <TouchableOpacity
                        style={[styles.platformBtn, { borderColor: '#cd7f32' }]}
                        onPress={() => testTrophy('bronze')}
                      >
                        <Text style={[styles.platformBtnText, { color: '#cd7f32' }]}>{t('settings.trophyRarity.bronze')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.platformBtn, { borderColor: '#c0c5cc' }]}
                        onPress={() => testTrophy('silver')}
                      >
                        <Text style={[styles.platformBtnText, { color: '#c0c5cc' }]}>{t('settings.trophyRarity.silver')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.platformBtn, { borderColor: '#e5b842', backgroundColor: 'rgba(229,184,66,0.15)' }]}
                        onPress={() => testTrophy('gold')}
                      >
                        <Text style={[styles.platformBtnText, { color: '#e5b842' }]}>{t('settings.trophyRarity.gold')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.platformBtn, { borderColor: '#00c8ff', backgroundColor: 'rgba(0,200,255,0.15)' }]}
                        onPress={() => testTrophy('platinum')}
                      >
                        <Text style={[styles.platformBtnText, { color: '#00c8ff' }]}>{t('settings.trophyRarity.platinum')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </ScrollView>
              );
            })()}

            {accessibilityLeftIndex === 9 && (() => {
              const currentBoot = activeUser?.settings?.bootVideoPath;
              const currentSuspend = activeUser?.settings?.suspendVideoPath;
              const isRightFocused = accessibilityFocusArea === 'right';
              const isFiltersFocused = isRightFocused && splashFocusZone === 'filters';
              const isGridFocused = isRightFocused && splashFocusZone === 'grid';
              const isPagerFocused = isRightFocused && splashFocusZone === 'pager';

              return (
                <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                  <Text style={styles.rightSectionTitle}>{t('settings.steamDeckRepo')}</Text>
                  <Text style={[styles.pathDesc, { marginBottom: 16 }]}>
                    {t('settings.steamDeckRepoDesc')}
                  </Text>

                  {/* Estado actual */}
                  <View style={[styles.cardSection, { flexDirection: 'row', gap: 24 }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sectionLabel}>{t('settings.bootCurrent')}</Text>
                      <Text style={[styles.pathDesc, { opacity: 0.7 }]} numberOfLines={1}>
                        {currentBoot || t('settings.default')}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.sectionLabel}>{t('settings.suspendCurrent')}</Text>
                      <Text style={[styles.pathDesc, { opacity: 0.7 }]} numberOfLines={1}>
                        {currentSuspend || t('settings.default')}
                      </Text>
                    </View>
                  </View>

                  {/* Buscador */}
                  <View style={styles.cardSection}>
                    <TouchableOpacity
                      activeOpacity={0.8}
                      onPress={() => {
                        setSplashFocusZone('search');
                        setShowSplashVK(true);
                      }}
                      style={[
                        styles.raInput,
                        { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12 },
                        isRightFocused && splashFocusZone === 'search' && styles.rightItemFocused,
                      ]}
                    >
                      <Ionicons name="search" size={s(18)} color="rgba(255,255,255,0.4)" style={{ marginRight: 8 }} />
                      <TextInput
                        ref={splashInputRef}
                        style={{ flex: 1, color: '#FFF', fontSize: 15, fontFamily: 'SSTLight', padding: 0 }}
                        placeholder={t('settings.bootPlaceholder')}
                        placeholderTextColor="rgba(255,255,255,0.3)"
                        value={splashQuery}
                        onChangeText={setSplashQuery}
                        autoCapitalize="none"
                        autoCorrect={false}
                        showSoftInputOnFocus={!gamepadConnected}
                        onFocus={() => {
                          setSplashFocusZone('search');
                          setShowSplashVK(true);
                          if (gamepadConnected) setTimeout(() => splashInputRef.current?.blur(), 60);
                        }}
                      />
                      {splashQuery.length > 0 && (
                        <TouchableOpacity onPress={() => setSplashQuery('')}>
                          <Ionicons name="close-circle" size={s(16)} color="rgba(255,255,255,0.5)" />
                        </TouchableOpacity>
                      )}
                    </TouchableOpacity>

                    {/* Filtro por tipo + orden, aplanados para navegación con mando */}
                    <View ref={splashFiltersRef} style={{ flexDirection: 'row', gap: 10, marginTop: 12, flexWrap: 'wrap' }}>
                      {SPLASH_TYPE_FILTERS.map((opt, i) => {
                        const isActive = splashType === opt.id;
                        const isFocused = isFiltersFocused && splashFilterIndex === i;
                        return (
                          <TouchableOpacity
                            key={opt.id}
                            style={[styles.platformBtn, isActive && styles.platformBtnActive, isFocused && styles.rightItemFocused]}
                            onPress={() => {
                              setSplashType(opt.id);
                              setSplashFocusZone('filters');
                              setSplashFilterIndex(i);
                            }}
                          >
                            {isFocused && <SpinningBorderSettings size={s(140)} spread={0.5} borderRadius={8} />}
                            <Text style={[styles.platformBtnText, isActive && styles.platformBtnTextActive]}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 10, flexWrap: 'wrap' }}>
                      {SPLASH_SORT_FILTERS.map((opt, i) => {
                        const flatIdx = SPLASH_TYPE_FILTERS.length + i;
                        const isActive = splashSort === opt.id;
                        const isFocused = isFiltersFocused && splashFilterIndex === flatIdx;
                        return (
                          <TouchableOpacity
                            key={opt.id}
                            style={[styles.platformBtn, isActive && styles.platformBtnActive, isFocused && styles.rightItemFocused]}
                            onPress={() => {
                              setSplashSort(opt.id);
                              setSplashFocusZone('filters');
                              setSplashFilterIndex(flatIdx);
                            }}
                          >
                            {isFocused && <SpinningBorderSettings size={s(140)} spread={0.5} borderRadius={8} />}
                            <Text style={[styles.platformBtnText, isActive && styles.platformBtnTextActive]}>
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {/* Estado de carga / error */}
                  {splashLoading && (
                    <Text style={[styles.pathDesc, { marginBottom: 12 }]}>{t('settings.loading')}</Text>
                  )}
                  {!splashLoading && splashError && (
                    <Text style={[styles.pathDesc, { color: '#FF5566', marginBottom: 12 }]}>
                      {splashError}
                    </Text>
                  )}
                  {!splashLoading && !splashError && displayedSplashItems.length === 0 && (
                    <Text style={[styles.pathDesc, { marginBottom: 12 }]}>
                      {isShowingDownloadedSplash
                        ? t('settings.notDownloadedYet')
                        : t('search.noResults')}
                    </Text>
                  )}

                  {/* Resultados */}
                  <View
                    style={styles.mediaGrid}
                    onLayout={(e) => {
                      const cardW = s(320);
                      const gap = s(14);
                      const width = e.nativeEvent.layout.width;
                      const cols = Math.max(1, Math.floor((width + gap) / (cardW + gap)));
                      setSplashGridCols(cols);
                    }}
                  >
                    {displayedSplashItems.map((post, cardIdx) => {
                      const isCardFocused = isGridFocused && splashGridFlatIndex === cardIdx;
                      const isDownloadingThis =
                        splashDownloadingId === `${post.id}:boot` || splashDownloadingId === `${post.id}:suspend`;
                      return (
                        <TouchableOpacity
                          key={post.id}
                          ref={(el: any) => {
                            if (el) splashCardRefs.current[cardIdx] = el;
                          }}
                          activeOpacity={0.85}
                          style={[
                            styles.mediaCard,
                            styles.mediaCardLarge,
                            { width: s(320) },
                            isCardFocused && styles.mediaCardFocused,
                          ]}
                          onPress={() => {
                            setSplashFocusZone('grid');
                            setSplashGridFlatIndex(cardIdx);
                            openSplashPreview(post);
                          }}
                        >
                          {isCardFocused && <SpinningBorderSettings size={s(220)} spread={1} borderRadius={0} />}
                          <Image
                            source={resolveImageSource(post.previewImage)}
                            style={styles.mediaThumbLarge}
                            contentFit="cover"
                          />
                          {isDownloadingThis && (
                            <View style={styles.mediaCardBusyOverlay}>
                              <Text style={styles.platformBtnText}>{t('settings.downloading')}</Text>
                            </View>
                          )}
                          <Text style={styles.mediaTitle} numberOfLines={1}>
                            {post.title}
                          </Text>
                          <Text style={[styles.pathDesc, { paddingHorizontal: s(10), marginTop: -6, marginBottom: 10 }]}>
                            {isShowingDownloadedSplash
                              ? `${t('settings.videoUpdate')}${(post as DownloadedSplashPost).lastTarget === 'boot' ? t('settings.videoUpdateBoot') : t('settings.videoUpdateSuspend')}`
                              : `${post.author} · ❤ ${post.likes} · ⬇ ${post.downloads}`}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Paginación (solo aplica a resultados de la API; el
                      historial local de "Descargados" no pagina). */}
                  {!isShowingDownloadedSplash && splashTotalPages > 1 && (
                    <View ref={splashPagerRef} style={{ flexDirection: 'row', gap: 12, marginTop: 16, alignItems: 'center' }}>
                      <TouchableOpacity
                        style={[
                          styles.actionBtnSecondary,
                          splashPage <= 1 && { opacity: 0.4 },
                          isPagerFocused && splashPagerIndex === 0 && styles.rightItemFocused,
                        ]}
                        disabled={splashPage <= 1}
                        onPress={() => {
                          setSplashFocusZone('pager');
                          setSplashPagerIndex(0);
                          setSplashPage((p) => Math.max(1, p - 1));
                        }}
                      >
                        {isPagerFocused && splashPagerIndex === 0 && <SpinningBorderSettings size={s(140)} spread={0.5} borderRadius={0} />}
                        <Ionicons name="chevron-back" size={s(18)} color="#FFF" />
                        <Text style={styles.actionBtnSecondaryText}>{t('musicExpanded.previous')}</Text>
                      </TouchableOpacity>
                      <Text style={styles.pathDesc}>
                        Página {splashPage} de {splashTotalPages}
                      </Text>
                      <TouchableOpacity
                        style={[
                          styles.actionBtnSecondary,
                          splashPage >= splashTotalPages && { opacity: 0.4 },
                          isPagerFocused && splashPagerIndex === 1 && styles.rightItemFocused,
                        ]}
                        disabled={splashPage >= splashTotalPages}
                        onPress={() => {
                          setSplashFocusZone('pager');
                          setSplashPagerIndex(1);
                          setSplashPage((p) => Math.min(splashTotalPages, p + 1));
                        }}
                      >
                        {isPagerFocused && splashPagerIndex === 1 && <SpinningBorderSettings size={s(140)} spread={0.5} borderRadius={0} />}
                        <Text style={styles.actionBtnSecondaryText}>{t('musicExpanded.next')}</Text>
                        <Ionicons name="chevron-forward" size={s(18)} color="#FFF" />
                      </TouchableOpacity>
                    </View>
                  )}
                </ScrollView>
              );
            })()}

            {/* Modal de preview de Splash Video: reproduce el video de la
                tarjeta seleccionada y muestra ahí las acciones (Usar en
                Boot / Usar en Suspend / Quitar de Descargados). */}
            {splashPreviewPost && (() => {
              const post = splashPreviewPost;
              const isDownloadingBoot = splashDownloadingId === `${post.id}:boot`;
              const isDownloadingSuspend = splashDownloadingId === `${post.id}:suspend`;
              return (
                <Modal
                  visible
                  transparent
                  animationType="fade"
                  onRequestClose={() => setSplashPreviewPost(null)}
                >
                  <TouchableOpacity
                    style={styles.splashModalOverlay}
                    activeOpacity={1}
                    onPress={() => setSplashPreviewPost(null)}
                  >
                    <TouchableOpacity activeOpacity={1} style={styles.splashModalCard} onPress={() => { }}>
                      <View style={styles.splashModalVideoWrap}>
                        <BackgroundVideo
                          source={{ uri: post.downloadUrl }}
                          style={StyleSheet.absoluteFillObject}
                          resizeMode="contain"
                          shouldPlay
                          isLooping
                          muted={false}
                        />
                      </View>

                      <TouchableOpacity
                        style={styles.splashModalCloseBtn}
                        onPress={() => setSplashPreviewPost(null)}
                      >
                        <Ionicons name="close" size={s(20)} color="#FFF" />
                      </TouchableOpacity>

                      <View style={styles.splashModalInfo}>
                        <Text style={styles.mediaTitle} numberOfLines={1}>
                          {post.title}
                        </Text>
                        <Text style={[styles.pathDesc, { marginBottom: 4 }]}>
                          {isShowingDownloadedSplash
                            ? `Usado en ${(post as DownloadedSplashPost).lastTarget === 'boot' ? 'Boot' : 'Suspend'}`
                            : `${post.author} · ❤ ${post.likes} · ⬇ ${post.downloads}`}
                        </Text>

                        <View style={styles.splashModalActions}>
                          {splashModalActions.map((action, i) => {
                            const isFocused = splashModalFocusIndex === i;
                            const isBusy =
                              (action.id === 'boot' && isDownloadingBoot) ||
                              (action.id === 'suspend' && isDownloadingSuspend);
                            const label =
                              action.id === 'boot'
                                ? (isDownloadingBoot ? t('settings.downloading') : action.label)
                                : action.id === 'suspend'
                                  ? (isDownloadingSuspend ? t('settings.downloading') : action.label)
                                  : action.label;
                            return (
                              <TouchableOpacity
                                key={action.id}
                                style={[
                                  action.id === 'remove' ? styles.actionBtnSecondary : styles.platformBtn,
                                  { opacity: isBusy ? 0.6 : 1 },
                                  isFocused && styles.rightItemFocused,
                                ]}
                                disabled={!!splashDownloadingId}
                                onPress={() => {
                                  setSplashModalFocusIndex(i);
                                  runSplashModalAction(action);
                                }}
                              >
                                {isFocused && <SpinningBorderSettings size={s(140)} spread={0.5} borderRadius={8} />}
                                <Text
                                  style={
                                    action.id === 'remove'
                                      ? [styles.actionBtnSecondaryText, { color: '#FF8899' }]
                                      : styles.platformBtnText
                                  }
                                >
                                  {label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    </TouchableOpacity>
                  </TouchableOpacity>
                </Modal>
              );
            })()}

            {accessibilityLeftIndex === 5 && (
              <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                <Text style={styles.rightSectionTitle}>{t('settings.smartSync')}</Text>
                <Text style={[styles.pathDesc, { marginBottom: 16 }]}>{t('settings.smartSyncDesc')}</Text>

                {([
                  { key: 'description', label: t('settings.fieldDescription') },
                  { key: 'rating', label: t('settings.fieldRating') },
                  { key: 'publisher', label: t('settings.fieldPublisher') },
                  { key: 'genres', label: t('settings.fieldGenres') },
                  { key: 'releaseDate', label: t('settings.fieldReleaseDate') },
                  { key: 'cover', label: t('settings.cover') },
                  { key: 'background', label: t('settings.background') },
                  { key: 'logo', label: t('settings.logo') },
                ] as { key: SyncFieldKey; label: string }[]).map((pref, prefIdx) => {
                  const currentSync = resolveFieldSyncPreferences(activeUser?.settings?.syncPreferences);
                  const currentValue = currentSync[pref.key];
                  const options = FIELD_SOURCE_OPTIONS[pref.key].map((id) => ({
                    id,
                    label: id === 'none' ? t('settings.none') : (SOURCE_LABELS[id] || id),
                  }));
                  const isRowFocused = accessibilityFocusArea === 'right' && subFocusIndex === prefIdx;
                  return (
                    <View
                      key={pref.key}
                      style={[styles.syncItemRow, isRowFocused && styles.rightItemFocused]}
                    >
                      {isRowFocused && subFocusIndex === prefIdx && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
                      <Text style={styles.syncItemLabel}>{pref.label}</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                        {options.map((opt) => (
                          <TouchableOpacity
                            key={opt.id}
                            style={[
                              styles.platformBtn,
                              currentValue === opt.id && styles.platformBtnActive,
                            ]}
                            onPress={() =>
                              updateUser({
                                settings: {
                                  ...activeUser?.settings,
                                  syncPreferences: {
                                    ...currentSync,
                                    [pref.key]: opt.id,
                                  } as any,
                                },
                              })
                            }
                          >
                            <Text
                              style={[
                                styles.platformBtnText,
                                currentValue === opt.id && styles.platformBtnTextActive,
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </View>
    );
  };

  // ── Perfil: ver UserProfileView.tsx ────────────────────────────────────
  // SCREEN: SYSTEM (Image 3 - Two Columns: Software, HDMI, Language, Date)
  // =========================================================================
  const renderSystemScreen = () => (
    <SettingsSystemScreen
      styles={styles}
      s={s}
      onBack={handleBack}
      activeUser={activeUser}
      language={language}
      changeLanguage={changeLanguage}
      systemLeftIndex={systemLeftIndex}
      setSystemLeftIndex={setSystemLeftIndex}
      systemFocusArea={systemFocusArea}
      subFocusIndex={subFocusIndex}
      hdmiDeviceLink={hdmiDeviceLink}
      setHdmiDeviceLink={setHdmiDeviceLink}
      hdmiHdcp={hdmiHdcp}
      setHdmiHdcp={setHdmiHdcp}
      persistLauncherBehavior={persistLauncherBehavior}
      gpuInfo={gpuInfo}
      setGpuInfo={setGpuInfo}
      gpuLoading={gpuLoading}
      setGpuLoading={setGpuLoading}
      displayInfo={displayInfo}
      setDisplayInfo={setDisplayInfo}
      displayLoading={displayLoading}
      setDisplayLoading={setDisplayLoading}
      displayInfoRequestedRef={displayInfoRequestedRef}
    />
  );

  const renderPlatformsScreen = () => {
    const platformSections = [
      { id: 'epic', title: t('epic.title') },
      { id: 'steam', title: 'Steam' },
    ];

    return (
      <View style={styles.contentWrapper}>
        <View style={styles.subScreenHeader}>
          <TouchableOpacity style={styles.backButtonInline} onPress={handleBack}>
            <Ionicons name="arrow-back" size={s(24)} color="#FFF" />
          </TouchableOpacity>
          <Text style={styles.subScreenHeaderTitle}>{t('settings.platforms')}</Text>
        </View>

        <View style={styles.twoColumnContainer}>
          <View style={styles.systemLeftColumn}>
            {platformSections.map((sec, idx) => {
              const isSelected = platformsLeftIndex === idx;
              const isFocused = platformsFocusArea === 'left' && platformsLeftIndex === idx;
              return (
                <TouchableOpacity
                  key={sec.id}
                  style={[
                    styles.systemLeftItem,
                    isSelected && styles.systemLeftItemActive,
                    isFocused && styles.systemLeftItemFocused,
                  ]}
                  onPress={() => {
                    setPlatformsLeftIndex(idx);
                    setPlatformsFocusArea('left');
                    setSubFocusIndex(0);
                    setSubColumnIndex(0);
                    soundService.playNavigation();
                  }}
                >
                  {isFocused && <SpinningBorderSearch size={s(200)} spread={1} borderRadius={0} />}
                  <Text
                    style={[
                      styles.systemLeftItemText,
                      isSelected && styles.systemLeftItemTextActive,
                    ]}
                  >
                    {sec.title}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.systemRightColumn}>
            {platformsLeftIndex === 0 && (
              <EpicPlatformSettingsPanel
                ref={epicPanelRef}
                userId={activeUser?.id}
                isRightFocused={platformsFocusArea === 'right'}
                subFocusIndex={subFocusIndex}
                subColumnIndex={subColumnIndex}
                s={s}
                styles={styles}
                onSyncCompleted={onGamesImported}
              />
            )}

            {platformsLeftIndex === 1 && (() => {
              const isRightFocused = platformsFocusArea === 'right';
              const isConnected = !!activeUser?.settings?.steamId;
              return (
                <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                  <Text style={styles.rightSectionTitle}>Steam</Text>
                  <Text style={[styles.pathDesc, { marginBottom: 16 }]}>
                    {t('settings.Steam')}
                  </Text>
                  <View style={styles.cardSection}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Ionicons name="logo-steam" size={s(26)} color="#FFF" />
                        <View>
                          <Text style={styles.toggleRowTitle}>Steam</Text>
                          {isConnected && (
                            <Text style={styles.toggleRowDesc}>
                              {t('settings.steamConnected', { id: activeUser?.settings?.steamId || '' })}
                            </Text>
                          )}
                        </View>
                      </View>
                      <TouchableOpacity
                        style={[
                          isConnected
                            ? [styles.actionBtnSecondary, { backgroundColor: '#3D1E24', borderColor: '#772233' }]
                            : styles.actionBtnSecondary,
                          isRightFocused && subFocusIndex === 0 && styles.rightItemFocused,
                        ]}
                        onPress={() => {
                          if (isConnected) {
                            updateUser({ settings: { ...activeUser?.settings, steamId: '' } as any });
                          } else {
                            handleSteamLogin();
                          }
                        }}
                      >
                        {isRightFocused && subFocusIndex === 0 && <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={8} />}
                        <Ionicons name={isConnected ? 'unlink-outline' : 'log-in-outline'} size={s(18)} color="#FFF" />
                        <Text style={styles.actionBtnSecondaryText}>
                          {isConnected ? t('settings.unlink') : t('settings.steamLink')}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </ScrollView>
              );
            })()}
          </View>
        </View>
      </View>
    );
  };

  return (
    <Animated.View
      style={[styles.fullScreenContainer, settingsRootStyle]}
    >
      {/* Background Video */}
      <BackgroundVideo
        source={require('@/assets/video/waves_ajustes.mp4')}
        style={StyleSheet.absoluteFillObject}
        resizeMode="cover"
        shouldPlay
        isLooping
        muted
      />

      {/* Dark Ambient Overlay */}
      <View style={styles.darkOverlay} />

      {/* Main Container with Subtle Scale Pop-Up */}
      <Animated.View style={[{ flex: 1 }, settingsElementsStyle]}>
        <View style={styles.settingsBody}>
          {currentScreen === 'main' && renderMainScreen()}
          {currentScreen === 'guide' && renderGuideScreen()}
          {currentScreen === 'accessibility' && renderAccessibilityScreen()}
          {currentScreen === 'platforms' && renderPlatformsScreen()}
          {visible && currentScreen === 'users_and_accounts' && (
            <LinkedServicesScreen
              key={activeUser?.id}
              userId={activeUser?.id}
              steamId={activeUser?.settings?.steamId}
              onActiveDeleted={() => { if (activeUser) onSwitchUser?.(activeUser); }}
              onSteamLogin={handleSteamLogin}
              onSteamLogout={() => updateUser({ settings: { ...activeUser?.settings, steamId: '' } as any })}
              onSyncCompleted={onGamesImported}
              onBack={handleBack}
              styles={styles}
              s={s}
            />
          )}
          {currentScreen === 'profile' && (
            <UserProfileView
              visible={visible}
              activeUser={activeUser}
              updateUser={updateUser}
              allUsers={allUsers}
              onSwitchUser={onSwitchUser}
              libraryGames={libraryGames}
              language={language}
              changeLanguage={changeLanguage}
              onClose={onClose}
              onOpenAvatarModal={onOpenAvatarModal}
              onToggleSteamAvatar={onToggleSteamAvatar}
              onGamePress={onGamePress}
              onRequestBack={handleBack}
              onOpenOnlineAuth={() => navigateToScreen('online_auth')}
              s={s}
              styles={styles}
            />
          )}
          {currentScreen === 'emulation' && (
            <EmulationView
              activeUser={activeUser}
              updateUser={updateUser}
              libraryGames={libraryGames}
              onBack={handleBack}
              onGamesImported={onGamesImported}
            />
          )}
          {currentScreen === 'online_auth' && (
            <OnlineAuthView
              activeUser={activeUser}
              updateUser={updateUser}
              libraryGames={libraryGames}
              onBack={handleBack}
            />
          )}
          {currentScreen === 'system' && renderSystemScreen()}
          {currentScreen === 'themes' && (
            <View style={styles.contentWrapper}>
              {/* ThemeSettingsView dibuja su propio encabezado y gestiona su navegación (menú → lista/preview, acento, audio). */}
              <ThemeSettingsView
                gamepadConnected={gamepadConnected}
                focused={true}
                onExit={handleBack}
                bleed={{ top: s(56), horizontal: s(72), bottom: s(60) }}
              />
            </View>
          )}
        </View>

        {/* Control Prompt Bar at Bottom */}
        {currentScreen === 'accessibility' && accessibilityLeftIndex === 9 && (
          <View style={styles.bottomControlBarContainer2}>
            <View style={[styles.bottomControlBar, {}]}>
              <PSIcon
                char={PSIcons.r1}
                size={s(26)}
                color={'#fff'}
              />
              <Text style={styles.bottomBarText}>/</Text>
              <PSIcon
                char={PSIcons.l1}
                size={s(26)}
                color={'#fff'}
              />
              <Text style={styles.bottomBarText}>Cambiar página</Text>
            </View>
          </View>
        )
        }



        {/* Control Prompt Bar at Bottom */}
        <View style={styles.bottomControlBarContainer}>
          <View style={[styles.bottomControlBar, {}]}>
            <PSIcon
              char={PSIcons.cross}
              size={s(26)}
              color={'#fff'}
            />
            <Text style={styles.bottomBarText}>{t('common.select')}</Text>
            <PSIcon
              char={PSIcons.circle}
              size={s(26)}
              color={'#fff'}
            />
            <Text style={styles.bottomBarText}>{t('common.back')}</Text>
          </View>
        </View>
      </Animated.View>

      <VirtualKeyboard
        visible={showSplashVK && gamepadConnected}
        value={splashQuery}
        onChange={setSplashQuery}
        onClose={() => setShowSplashVK(false)}
      />
    </Animated.View>
  );
}
