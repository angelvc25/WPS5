import { computeWidgetColumns, placeWidget } from '@/services/widgetLayout';
import { AnimatedSpinningBorderTabs } from '@/components/AnimatedSpinningBorders';
import { ResizeMode, Video } from '@/components/AppVideo';
import BackgroundVideo from '@/components/BackgroundVideo';
import ClockText from '@/components/ClockText';
import FavoritesView from '@/components/FavoritesView';
import PSIcon from '@/components/PSIcon';
import RadarFocusWrapper from '@/components/RadarFocusWrapper';
import RandomSelectorView from '@/components/RandomSelectorView';
import YoutubePlayer from '@/components/YoutubePlayer';
import { PSIcons } from '@/constants/psIcons';
import { checkLauncherUpdate, useRelease, useThemeNotice, type SystemNotice } from '@/services/systemNotices';
import { useTheme } from '@/contexts/ThemeContext';
import { recordSession, updateSessionTrophies } from '@/services/monthlyActivity';
import { sessionTrophies } from '@/services/sessionRecap';
import { useSessionRecap } from '@/hooks/useSessionRecap';
import { useUser } from '@/contexts/UserContext';
import { fetchAwGameAchievements, fetchPcGameAchievements } from '@/services/achievementWatcherService';
import { isEpicGame, isEpicGameInstalled, resolveEpicUninstallPath } from '@/services/epicLaunchService';
import { fetchGameVideosByName, GameVideoResult } from '@/services/gameVideoService';
import { fetchGamingNews } from '@/services/newsService';
import { syncProfileMediaToOnline } from '@/services/onlineAccountService';
import { extractSteamAppId as extractTrophySteamAppId, syncLocalTrophiesToOnline } from '@/services/onlineTrophiesService';
import { soundService } from '@/services/soundService';
import { handleStoreInstall } from '@/services/storeInstaller';
import { getGameActionLabel, resolveSteamLaunchPath } from '@/services/steamLaunchService';
import { resolveGameScreenshots, SteamMediaItem } from '@/services/steamMediaService';
import { fetchSteamNewsByName, SteamNewsItem } from '@/services/steamNewsService';
import { fetchSteamGameAchievements } from '@/services/steamUserService';
import { toastService } from '@/services/toastService';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Modal, Platform, SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import Animated, { cancelAnimation, Easing, Extrapolation, FadeIn, FadeOut, interpolate, measure, runOnJS, useAnimatedRef, useAnimatedStyle, useDerivedValue, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

// WPS5 UI Expansion Components
import DeleteConfirmView from '@/components/DeleteConfirmView';
import FloatingSystemNav from '@/components/FloatingSystemNav';
import { MenuPresence } from '@/components/FocusMotion';
import GameContextMenu from '@/components/GameContextMenu';
import GameDetailView from '@/components/GameDetailView';
import LibraryGrid, { LibraryGridHandle } from '@/components/LibraryGrid';
import ProfileDropdownMenu from '@/components/ProfileDropdownMenu';
import { BG_SLIDE_PX, CarouselBackground } from '@/components/home/CarouselBackground';
import { panelStyles } from '@/components/home/panelMotion';

// Modular components
import AddAppModal from '@/components/AddAppModal';
import AvatarPickerModal from '@/components/AvatarPickerModal';
import BackgroundPickerModal from '@/components/BackgroundPickerModal';
import ConsoleCarousel from '@/components/ConsoleCarousel';
import ErrorBoundary from '@/components/ErrorBoundary';
import GameInfoPanel from '@/components/GameInfoPanel';
import MediaGalleryView from '@/components/MediaGalleryView';
import { OnlineUserFullProfile } from '@/components/OnlineUserFullProfile';
import SearchView from '@/components/SearchView';
import SettingsView, { SettingsScreenType } from '@/components/SettingsView';
import StoreFrontPanel from '@/components/StoreFrontPanel';
import ThemeCharacterOverlay from '@/components/ThemeCharacterOverlay';
import TrophiesView from '@/components/TrophiesView';
import VirtualKeyboard from '@/components/VirtualKeyboard';
import WelcomeSettingsView from '@/components/WelcomeSettingsView';
import WelcomeWidgets, { WelcomeWidgetsHandle } from '@/components/WelcomeWidgets';
import WidgetEditPanel, {
    clampWidgetSize,
    loadWidgetOrder,
    loadWidgetSizes,
    loadWidgetVisibility,
    PANEL_WIDGETS,
    saveWidgetOrder,
    saveWidgetSizes,
    saveWidgetVisibility,
    WidgetSizes,
    WidgetVisibility
} from '@/components/WidgetEditPanel';
import { type PowerAction } from '@/components/PowerExpandedCard';
import { LaunchingOverlayModal, ShutdownOverlayModal, UserPowerModal } from '@/components/home/PowerAndLaunchModals';
import { SlideshowOverlay } from '@/components/home/SlideshowOverlay';
import { homeStyles as styles } from '@/components/home/homeStyles';
import { PLATFORMS } from '@/constants/platforms';
import { useCollections } from '@/contexts/CollectionsContext';
import { useTranslation } from '@/contexts/LanguageContext';
import { useFocusNavigation, type UseFocusNavigationOptions } from '@/hooks/useFocusNavigation';
import { useGamepadInput } from '@/hooks/useGamepadInput';
import { useAnimClockReady, useIntroDone, useLauncherSettled } from '@/hooks/useLauncherSettled';
import { useLibrary } from '@/hooks/useLibrary';
import { usePresentationMode } from '@/hooks/usePresentationMode';
import { useSteamSync } from '@/hooks/useSteamSync';
import { Language } from '@/i18n/translations';
import {
    initOnlineLibraryAutoSync,
} from '@/services/onlineAutoSync';
import { initOnlineFriendWatcher } from '@/services/onlineFriendWatcher';
import { psnLocaleForLanguage } from '@/services/psnMetadataService';
import { getSteamAppId } from '@/services/steamLaunchService';
import { fetchSteamStoreOffers } from '@/services/steamSpecialsService';
import { enrichOffersWithHeroes, enrichOffersWithPsnBackgrounds, extractSteamAppId, fetchStoreOffers, LOCAL_FALLBACK_OFFERS, StoreOffer } from '@/services/storeService';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';

const TABS: { id: string; labelKey: 'tabs.games' | 'tabs.media' }[] = [
  { id: 'Games', labelKey: 'tabs.games' },
  { id: 'Media', labelKey: 'tabs.media' },
];

export interface ConsoleItem {
  id: string;
  title: string;
  time: string;
  image?: any;
  logo?: any;
  backgroundImage?: any;
  backgroundVideo?: any;
  video?: any;
  /** Audio opcional que se reproduce al mantener este juego enfocado en Inicio. */
  focusAudio?: string;
  isFolder?: boolean;
  isGrid?: boolean;
  path?: string;
  /** Argumentos extra pasados al ejecutable al lanzar (solo .exe externos, ej: "-dx11 -windowed"). */
  launchArgs?: string;
  description?: string;
  rating?: number;
  publisher?: string;
  genres?: string[];
  releaseDate?: string;
  isFavorite?: boolean;
  isLastPlayed?: boolean;
  lastPlayed?: number;
  playtime_forever?: number;
  playtimeMinutes?: number;
  youtubeId?: string;
  type?: 'game' | 'media' | 'web';
  platform?: string;
  platformId?: string;
  source?: string;
  appName?: string;
  namespace?: string;
  catalogItemId?: string;
  sandboxType?: string;
  isInstalled?: boolean;
  installDir?: string;
  executable?: string;
  lastSyncedAt?: number;
  /** Sistema retro espec�fico cuando platform === 'Retro'. Ej: "SNES", "Sega Genesis", "Arcade - MAME" */
  retroSystem?: string;
  isPinned?: boolean;
}

export type StoreSource = 'ps5' | 'steam';


const HomeLightboxImage = React.memo(({
  uri,
  thumbnail,
}: {
  uri: string;
  thumbnail?: string;
}) => {
  const opacity = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  const animateIn = useCallback(() => {
    opacity.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) });
  }, []);

  useEffect(() => {
    animateIn();
  }, [animateIn]);

  return (
    <Animated.View style={[{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }, animatedStyle]}>
      {Platform.OS === 'web' && (
        <style>
          {`
            @keyframes wps5-lightbox-fade {
              0% { opacity: 0; }
              100% { opacity: 1; }
            }
          `}
        </style>
      )}
      <Image
        source={{ uri }}
        placeholder={thumbnail ? { uri: thumbnail } : undefined}
        placeholderContentFit="contain"
        style={[
          { width: '100%', height: '100%' },
          Platform.OS === 'web' && ({
            animation: 'wps5-lightbox-fade 300ms ease-out both',
          } as any)
        ]}
        contentFit="contain"
        cachePolicy="memory-disk"
        onLoad={animateIn}
        onError={animateIn}
      />
    </Animated.View>
  );
});
HomeLightboxImage.displayName = 'HomeLightboxImage';

// Animar el panel ya montado conserva el estado y los efectos de sus widgets.
function WelcomePanel({ layout, children }: React.PropsWithChildren<{ layout: React.ComponentProps<typeof Animated.View>['style'] }>) {
  const ready = useAnimClockReady();
  const progress = useSharedValue(0);
  useEffect(() => {
    progress.value = ready ? withDelay(150, withTiming(1, { duration: 500 })) : 0;
    return () => cancelAnimation(progress);
  }, [ready, progress]);
  const entry = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateY: 25 * (1 - progress.value) }],
  }));
  return <Animated.View style={[styles.welcomePanel, layout, entry]}>{children}</Animated.View>;
}

export default function ConsoleHome() {
  const { activeUser, changeUser, updateUser } = useUser();
  const { visualTheme, setVisualTheme, foregroundOverWidgets, visualThemeOnlyHome } = useTheme();
  const { collections, createCollection, addGameToCollection } = useCollections();
  // Zona del carrusel (borde inferior en px de pantalla): sirve para recortar el personaje cuando no debe cubrir los widgets.
  const carouselSectionRef = useRef<any>(null);
  const [carouselClipBottom, setCarouselClipBottom] = useState<number | null>(null);
  const { t, language, setLanguage } = useTranslation();
  const introDone = useIntroDone();
  const changeLanguage = (lang: Language) => {
    setLanguage(lang);
    // Solo se persiste el idioma. `updateUser` hace deep-merge de `settings`
    // sobre el estado previo, así que bootVideoPath/suspendVideoPath y el
    // resto de ajustes del usuario se conservan al cambiar de idioma, sin
    // depender de una captura anticuada de `activeUser` (stale closure). De
    // este modo no hay discriminación por idioma al elegir el video de boot.
    updateUser({ settings: { language: lang } });
  };
  // -- Video de suspensi�n al cerrar la app ----------------------------------
  // Misma idea que el video de arranque en _layout.tsx: si el usuario activo
  // configur� un video de suspensi�n (Settings -> Splash Videos -> "Usar en
  // Suspend"), lo reproducimos entero (con audio) antes de cerrar realmente
  // la aplicaci�n, en vez de matarla de golpe con electronAPI.closeApp().
  const [isShuttingDown, setIsShuttingDown] = useState(false);
  const shutdownFinishedRef = useRef(false);
  const pendingPowerActionRef = useRef<PowerAction>('close');
  const suspendVideoPath = activeUser?.settings?.suspendVideoPath;

  // Debe coincidir con `toLocalFileUri` en electron/main.js y en _layout.tsx.
  const toLocalFileUri = (filePath: string) => `local-file:///${filePath.replace(/\\/g, '/')}`;

  // Video de suspensi�n: el personalizado del usuario; si no tiene (o falla),
  // el video por defecto empaquetado; si ese tambi�n falla, se cierra directo.
  const [suspendCustomFailed, setSuspendCustomFailed] = useState(false);
  const [suspendDefaultFailed, setSuspendDefaultFailed] = useState(false);
  const suspendCustomActive = !!suspendVideoPath && !suspendCustomFailed;
  const suspendVideoSource = useMemo(
    () => (suspendCustomActive ? { uri: toLocalFileUri(suspendVideoPath as string) } : require('@/assets/splash/suspend.webm')),
    [suspendCustomActive, suspendVideoPath]
  );

  const executePendingPowerAction = async (action: PowerAction) => {
    const api = (window as any).electronAPI;
    if (Platform.OS !== 'web' || !api) return;
    if (action === 'close' || typeof api.powerAction !== 'function') {
      api.closeApp?.();
      return;
    }
    try {
      const res = await api.powerAction(action);
      if (res && res.success === false) {
        shutdownFinishedRef.current = false;
        setIsShuttingDown(false);
        toastService.show(t('power.actionError', { error: res.error || 'unknown' }));
      }
    } catch (err: any) {
      shutdownFinishedRef.current = false;
      setIsShuttingDown(false);
      toastService.show(t('power.actionError', { error: err?.message || 'unknown' }));
    }
  };

  const finishShutdown = () => {
    if (shutdownFinishedRef.current) return;
    shutdownFinishedRef.current = true;
    void executePendingPowerAction(pendingPowerActionRef.current);
  };

  // Punto �nico de salida: reemplaza las llamadas directas a
  // electronAPI.closeApp() en los men�s de "Apagar"/"Salir". Si no hay video
  // de suspensi�n configurado, cierra directo (comportamiento anterior).
  const requestAppShutdown = (action: PowerAction = 'close') => {
    if (Platform.OS !== 'web' || !(window as any).electronAPI) return;
    pendingPowerActionRef.current = action;
    if (suspendCustomActive === false && suspendDefaultFailed) {
      // Ni el video personalizado ni el de por defecto est�n disponibles.
      void executePendingPowerAction(action);
      return;
    }
    shutdownFinishedRef.current = false;
    setIsShuttingDown(true);
  };
  // Red de seguridad: si el video de suspensi�n nunca dispara "onEnd"
  // (archivo corrupto, c�dec no soportado, etc.), cerramos igual a los 20s.
  useEffect(() => {
    if (!isShuttingDown) return;
    const safetyTimer = setTimeout(finishShutdown, 20000);
    return () => clearTimeout(safetyTimer);
  }, [isShuttingDown]);

  const [activeTab, setActiveTab] = useState('Games');
  const [currentRenderedTab, setCurrentRenderedTab] = useState('Games');
  // carouselKey: incrementing this forces AnimatedCardWrapper instances to remount,
  // re-triggering the staggered entrance animation on tab change.
  const [carouselKey, setCarouselKey] = useState(0);

  // Steam news
  const [steamNews, setSteamNews] = useState<SteamNewsItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(false);

  // Storefront offers
  const [storeOffers, setStoreOffers] = useState<StoreOffer[]>(LOCAL_FALLBACK_OFFERS);
  const [storeLoading, setStoreLoading] = useState(true);

  // Steam screenshots & trailers
  const [steamMedia, setSteamMedia] = useState<SteamMediaItem[]>([]);
  const [gameVideos, setGameVideos] = useState<GameVideoResult[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [selectedMediaIndex, setSelectedMediaIndex] = useState<number | null>(null);
  const [achievementCount, setAchievementCount] = useState(0);
  const selectedLightboxMedia = selectedMediaIndex !== null ? steamMedia[selectedMediaIndex] ?? null : null;


  const scrollRef = useRef<ScrollView>(null);
  const mainScrollRef = useRef<any>(null);
  const newsScrollRef = useRef<ScrollView>(null);
  const mediaScrollRef = useRef<ScrollView>(null);
  const focusAudioSoundRef = useRef<AudioPlayer | null>(null);
  const focusAudioDelayRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusAudioRequestRef = useRef(0);
  const isLaunchingRef = useRef(false);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  // Dimensiones en p�xeles reales del lightbox de medios (16:9), calculadas a
  // partir del ancho de ventana. Coincide con styles.lightboxContent
  // ('82%', maxWidth 1060). YoutubePlayer (WebView por debajo) necesita
  // height/width num�ricos � no acepta '100%' como styles.lightboxVideo.
  const lightboxPlayerWidth = Math.min(windowWidth * 0.82, 1060);
  const lightboxPlayerHeight = lightboxPlayerWidth * (9 / 16);

  // PS5-style card sizing: responsive based on window dimensions
  const homeScale = Math.min(windowWidth / 1920, windowHeight / 1080);
  const CARD_SIZE = Math.round(106 * homeScale);
  const ITEM_WIDTH = CARD_SIZE * 114 / 106;
  const LEFT_PADDING = Math.round(windowWidth * (172 / 1920) - 6 * CARD_SIZE / 106);
  const RIGHT_PADDING = Math.max(windowWidth - ITEM_WIDTH - LEFT_PADDING, 60);

  // States for dynamic data
  const [gamepadInfo, setGamepadInfo] = useState({ connected: false, name: '', battery: 0 });
  const [storageInfo, setStorageInfo] = useState<{
    percent: number;
    freeGB: number;
    disks: { name: string; percent: number; freeGB: number; totalGB: number }[];
  }>({ percent: 0, freeGB: 0, disks: [] });

  // States for Add App Modal
  const [isAddModalVisible, setAddModalVisible] = useState(false);
  const [newApp, setNewApp] = useState({ title: '', path: '', image: '', type: 'game', platform: '' });
  const [isSaving, setIsSaving] = useState(false);

  // States for Game Detail View
  const [isUserModalVisible, setUserModalVisible] = useState(false);
  const [modalSelectedIndex, setModalSelectedIndex] = useState(0);
  const [isHomeBgModalVisible, setHomeBgModalVisible] = useState(false);
  const [isAvatarModalVisible, setAvatarModalVisible] = useState(false);
  const [isSearchVisible, setSearchVisible] = useState(false);
  const [onlineProfileUsername, setOnlineProfileUsername] = useState<string | null>(null);
  const [addModalFocusIndex, setAddModalFocusIndex] = useState(0);
  const [settingsFocusArea, setSettingsFocusArea] = useState<'sidebar' | 'content'>('sidebar');
  const [settingsFocusIndex, setSettingsFocusIndex] = useState(0);

  const addModalTitleRef = useRef<TextInput>(null);
  const addModalPlatformScrollRef = useRef<ScrollView>(null);
  const addModalPlatformOffsets = useRef<number[]>([]);

  const [isFavoritesVisible, setFavoritesVisible] = useState(false);
  const [isSettingsVisible, setSettingsVisible] = useState(false);
  // Vista de trofeos: se abre desde el widget de logros del panel del juego
  // o del detalle del juego.
  const [isTrophiesVisible, setTrophiesVisible] = useState(false);
  const [trophiesItem, setTrophiesItem] = useState<ConsoleItem | null>(null);
  const [isWelcomeSettingsVisible, setWelcomeSettingsVisible] = useState(false);
  const [widgetVisibility, setWidgetVisibility] = useState<WidgetVisibility>(() => loadWidgetVisibility());
  const [widgetSizes, setWidgetSizes] = useState<WidgetSizes>(() => loadWidgetSizes());
  const [widgetOrder, setWidgetOrder] = useState<string[]>(() => loadWidgetOrder(widgetSizes));

  // R1 (+1) ampl�a, L1 (-1) reduce. Tama�os: 0 ? 1 ? 2 (m�ximo por widget en WIDGET_MAX_SIZE).
  const resizeWidget = useCallback((id: string, delta: 1 | -1) => {
    const current = widgetSizes[id] ?? 0;
    const next = clampWidgetSize(id, current + delta);
    if (next === current) return; // ya est� en el m�nimo / m�ximo
    const updated: WidgetSizes = { ...widgetSizes, [id]: next };
    const slot = widgetOrder.indexOf(id);
    // Grow into the free cell above first, or below when the top is occupied.
    const above = slot % 3 > 0 && !widgetOrder[slot - 1];
    const target = delta > 0 && (above || slot % 3 + next >= 3) ? slot - 1 : slot;
    const layout = placeWidget(widgetOrder, id, target, updated);
    setWidgetOrder(layout);
    saveWidgetOrder(layout);
    setWidgetSizes(updated);
    saveWidgetSizes(updated);
    soundService.playNavigation();
  }, [widgetSizes, widgetOrder]);

  const widgetColumns = useMemo(
    () => computeWidgetColumns(
      widgetOrder,
      (id) => widgetVisibility[id] !== false,
      widgetSizes
    ),
    [widgetOrder, widgetVisibility, widgetSizes]
  );
  const [isMediaGalleryVisible, setMediaGalleryVisible] = useState(false);
  const [isSlidesModalVisible, setIsSlidesModalVisible] = useState(false);


  const [settingsInitialScreen, setSettingsInitialScreen] = useState<SettingsScreenType>('main');

  const [settingsTab, setSettingsTab] = useState<'profile' | 'home' | 'sync' | 'support'>('profile');
  // Lectura s�ncrona: si se cargara en un efecto tras montar, el fondo cambiar�a
  // justo durante el arranque y disparar�a una transici�n innecesaria.
  const [homeBackground, setHomeBackground] = useState<any>(() => {
    if (Platform.OS !== 'web') return null;
    try {
      const savedBg = localStorage.getItem('home_background');
      return savedBg ? { uri: savedBg } : null;
    } catch {
      return null;
    }
  });
  const [isLaunching, setIsLaunching] = useState(false);
  const [launchingItem, setLaunchingItem] = useState<ConsoleItem | null>(null);
  const [backgroundedGame, setBackgroundedGame] = useState<ConsoleItem | null>(null);
  const backgroundedGameRef = useRef<ConsoleItem | null>(null);
  backgroundedGameRef.current = backgroundedGame;
  const launchingItemRef = useRef<ConsoleItem | null>(null);
  launchingItemRef.current = launchingItem;

  // --- Modo presentaci�n (estados, refs y effects extra�dos) ----------------
  const {
    presentationEnabled,
    inactivityTime,
    isPresentationMode,
    presentationAnim,
    slideshowAlbumName,
    setSlideshowAlbumName,
    slideshowDuration,
    slideshowTransition,
    slideshowImages,
    setSlideshowImages,
    currentSlideIndex,
    setCurrentSlideIndex,
    handlePresentationSettingsChange,
    handleSlidesSettingsChange,
    resetInteraction,
  } = usePresentationMode({ isLaunching });
  const [isRandomSelectorVisible, setRandomSelectorVisible] = useState(false);

  // Mantiene una copia sincr�nica de isLaunching accesible desde callbacks
  // async (ej. setTimeout) sin depender de closures potencialmente obsoletas.
  useEffect(() => {
    isLaunchingRef.current = isLaunching;
  }, [isLaunching]);

  // States for new UI features (WPS5 UI Expansion)
  const libraryGridRef = useRef<LibraryGridHandle>(null);
  const welcomeWidgetsRef = useRef<WelcomeWidgetsHandle>(null);

  // -- useSteamSync: estados de Steam, Epic y Xbox ---------------------------
  // Necesitamos declarar estos estados temporalmente para poder pasar los
  // setters a useLibrary. useSteamSync los retorna, pero useLibrary los
  // necesita para mergeGameIntoState / markGameAsLastPlayed.
  // La declaraci�n definitiva de games/gamesRef ocurre en useLibrary (ver abajo).

  // -- selectedItem y visibilidad del detalle (permanecen en index.tsx) ------
  const [selectedItem, setSelectedItem] = useState<ConsoleItem | null>(null);
  const [isDetailVisible, setDetailVisible] = useState(false);
  const [detailInitialEditMode, setDetailInitialEditMode] = useState(false);
  const [deleteConfirmItem, setDeleteConfirmItem] = useState<ConsoleItem | null>(null);
  const [uiReady, setUiReady] = useState(false);

  // --- Subtle scale transition between views ------------------
  const homeTransitionAnim = useSharedValue(1);

  const isAnyFullViewOpen =
    isSettingsVisible ||
    isSearchVisible ||
    isDetailVisible ||
    isFavoritesVisible ||
    isMediaGalleryVisible ||
    isTrophiesVisible ||
    isWelcomeSettingsVisible;

  useEffect(() => {
    if (!isAnyFullViewOpen) {
      homeTransitionAnim.value = withTiming(1, {
        duration: 560,
        easing: Easing.bezier(0.16, 1, 0.3, 1),
      });
    }
  }, [isAnyFullViewOpen]);

  const homeElementsAnimatedStyle = useAnimatedStyle(() => {
    return {
      opacity: homeTransitionAnim.value,
      transform: [
        {
          scale: interpolate(
            homeTransitionAnim.value,
            [0, 1],
            [0.96, 1],
            Extrapolation.CLAMP
          ),
        },
      ],
    };
  });

  const openSettings = useCallback((initialScreen: SettingsScreenType = 'main') => {
    setSettingsInitialScreen(initialScreen);
    homeTransitionAnim.value = withTiming(0, {
      duration: 160,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
    });
    setTimeout(() => {
      setSettingsVisible(true);
    }, 140);
  }, []);

  const availableRelease = useRelease();
  const unseenTheme = useThemeNotice(activeUser?.id ?? 'default');
  const notices = useMemo(() => {
    const items: SystemNotice[] = [];
    if (availableRelease) items.push({
      slot: -1, icon: 'cloud-download', label: t('settings.updateAvailable') + ' ' + availableRelease.version,
      open: () => openSettings('system'),
    });
    if (storageInfo.disks.some(disk => disk.totalGB > 0 && disk.freeGB / disk.totalGB < 0.1)) items.push({
      slot: -2, icon: 'server', label: t('widgets.lowStorage'), open: () => openSettings('storage'),
    });
    if (unseenTheme !== null) items.push({
      slot: -3, icon: 'color-palette', label: t(unseenTheme ? 'widgets.newTheme' : 'widgets.exploreThemes'),
      open: () => openSettings('themes'),
    });
    return items;
  }, [availableRelease, storageInfo.disks, unseenTheme, openSettings, t]);

  const openSearch = useCallback(() => {
    homeTransitionAnim.value = withTiming(0, {
      duration: 160,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
    });
    setTimeout(() => {
      setSearchVisible(true);
    }, 140);
  }, []);

  const openDetail = useCallback((item?: ConsoleItem, editMode?: boolean) => {
    if (item) setSelectedItem(item);
    if (editMode !== undefined) {
      setDetailInitialEditMode(editMode);
    }
    homeTransitionAnim.value = withTiming(0, {
      duration: 160,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
    });
    setTimeout(() => {
      setDetailVisible(true);
    }, 140);
  }, []);

  const openMediaGallery = useCallback(() => {
    homeTransitionAnim.value = withTiming(0, {
      duration: 160,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
    });
    setTimeout(() => {
      setMediaGalleryVisible(true);
    }, 140);
  }, []);

  const openFavorites = useCallback(() => {
    homeTransitionAnim.value = withTiming(0, {
      duration: 160,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
    });
    setTimeout(() => {
      setFavoritesVisible(true);
    }, 140);
  }, []);

  const openTrophies = useCallback((item?: ConsoleItem) => {
    if (item) setTrophiesItem(item);
    homeTransitionAnim.value = withTiming(0, {
      duration: 160,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
    });
    setTimeout(() => {
      setTrophiesVisible(true);
    }, 140);
  }, []);

  const openWelcomeSettings = useCallback(() => {
    homeTransitionAnim.value = withTiming(0, {
      duration: 160,
      easing: Easing.bezier(0.4, 0, 0.2, 1),
    });
    setTimeout(() => {
      setWelcomeSettingsVisible(true);
    }, 140);
  }, []);

  // libraryTab: se declara aqu� para pasarlo a useSteamSync, useLibrary y useFocusNavigation
  const [libraryTab, setLibraryTab] = useState<string>('installed');

  // -- useSteamSync ----------------------------------------------------------
  // Nota: games no est� disponible a�n (lo provee useLibrary m�s abajo), as�
  // que pasamos un array vac�o inicialmente. useSteamSync lo usa para overrides
  // y orphan installs, que pueden cargarse ligeramente m�s tarde sin problema.
  // Se inicializa con array temporal; useLibrary proveer� games real.
  const [_gamesForSteam, _setGamesForSteam] = useState<ConsoleItem[]>([]);
  const _loadAppsRef = useRef<() => void>(() => { });
  const {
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
    loadingEpic: _loadingEpic,
    loadingXbox: _loadingXbox,
    wishlistDeals: _wishlistDeals,
    steamDownloads: _steamDownloads,
    downloadsByAppId,
    downloadingSteamGames,
    isSteamTrackedGame,
    getEffectiveSteamGames,
    epicInstalls,
    downloadsByAppName,
    scheduleEpicSyncOnResume,
  } = useSteamSync({
    activeUser,
    games: _gamesForSteam,
    t,
    language,
    libraryTab,
    onEpicSynced: () => _loadAppsRef.current(),
  });

  // -- useLibrary ------------------------------------------------------------
  const {
    games,
    setGames,
    gamesRef: _gamesRef,
    media,
    setMedia: _setMedia,
    lastPlayedGame,
    setLastPlayedGame: _setLastPlayedGame,
    currentData,
    displayedLibraryGames,
    searchableLibraryGames,
    searchableMedia,
    nonSteamGames: _nonSteamGames,
    savedGames: _savedGames,
    loadApps,
    mergeGameIntoState,
    mergeGameIntoStateRef,
    syncGamePlaytime,
    markGameAsLastPlayed,
    handleConfirmDeleteGame: _handleConfirmDeleteGame,
    appsLoaded: _appsLoaded,
  } = useLibrary({
    activeUser,
    steamGames,
    steamGamesRef,
    epicGames,
    epicGamesRef,
    xboxGames,
    xboxGamesRef,
    downloadsByAppId,
    downloadingSteamGames,
    t,
    language,
    uiReady,
    libraryTab,
    setLibraryTab,
    setSteamGames,
    setEpicGames,
    setXboxGames,
    selectedItem,
    setSelectedItem,
    setDetailVisible,
    getEffectiveSteamGames,
    currentRenderedTab,
  });

  // Sincroniza games al state auxiliar usado por useSteamSync para overrides/orphans
  useEffect(() => {
    _loadAppsRef.current = loadApps;
    _setGamesForSteam(games);
  }, [games, loadApps]);

  // Wrapper con firma () => void para el JSX (DeleteConfirmView.onConfirm)
  const handleConfirmDeleteGame = useCallback(() => {
    _handleConfirmDeleteGame(deleteConfirmItem, setDeleteConfirmItem);
  }, [_handleConfirmDeleteGame, deleteConfirmItem]);

  const { card: sessionCard, setSession } = useSessionRecap(isLaunching || !!backgroundedGame || isSettingsVisible || isUserModalVisible);
  const sessionOwner = useRef(new Map<string, { profile: string; start: number; title: string }>());
  const launchStartTimeRef = useRef<Record<string, number>>({});
  const sessionPlaytimeRef = useRef<Record<string, number>>({});
  const initialUnlockedRef = useRef<Record<string, number>>({});
  // Trofeos ya notificados en tiempo real durante la sesi�n actual del juego.
  // Al cerrar el juego usamos este contador para evitar duplicar el toast de conteo.
  const realtimeTrophiesNotifiedRef = useRef<Record<string, number>>({});

  const [isContextMenuOpen, setIsContextMenuOpen] = useState(false);
  const [contextMenuFocusIndex, setContextMenuFocusIndex] = useState(0);
  const [contextMenuSource, setContextMenuSource] = useState<'carousel' | 'library'>('carousel');
  // Submenu state for collections
  const [contextMenuSubmenuMode, setContextMenuSubmenuMode] = useState<'collections' | 'create' | null>(null);
  const [contextMenuSubmenuFocusIndex, setContextMenuSubmenuFocusIndex] = useState(0);
  const [newCollectionName, setNewCollectionName] = useState('');
  const [isCollectionKeyboardVisible, setIsCollectionKeyboardVisible] = useState(false);
  const [contextMenuTargetItem, setContextMenuTargetItem] = useState<ConsoleItem | null>(null);
  const activeCardRef = useAnimatedRef<View>();
  const [contextMenuCoords, setContextMenuCoords] = useState({ top: 250, left: 335 });
  const [isLibraryDetailVisible, setIsLibraryDetailVisible] = useState(false);

  const [isOnline, setIsOnline] = useState(true);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [profileMenuFocusIndex, setProfileMenuFocusIndex] = useState(0);

  const [systemNavLevel, setSystemNavLevel] = useState(0); // 0 = menu, 1 = cards
  const [systemNavCardIndex, setSystemNavCardIndex] = useState(0);
  const [systemNavMaxCardIndex, setSystemNavMaxCardIndex] = useState(2);
  useEffect(() => {
    setSystemNavCardIndex(index => Math.min(index, systemNavMaxCardIndex));
  }, [systemNavMaxCardIndex]);
  const [isSystemNavCardExpanded, setSystemNavCardExpanded] = useState(false);
  const [isFriendsCardOpen, setIsFriendsCardOpen] = useState(false);
  const [isNotificationsCardOpen, setIsNotificationsCardOpen] = useState(false);
  const [isMusicCardOpen, setIsMusicCardOpen] = useState(false);
  const [isDownloadsCardOpen, setIsDownloadsCardOpen] = useState(false);
  const [accessoriesOpen, setAccessoriesOpen] = useState(false);
  const [isSoundCardOpen, setIsSoundCardOpen] = useState(false);
  const [isPowerCardOpen, setIsPowerCardOpen] = useState(false);

  // Declaraciones anticipadas necesarias por useFocusNavigation antes de su llamada
  const [inputMode, setInputMode] = useState<'keyboard' | 'gamepad'>('keyboard');
  const mountTimeRef = useRef(Date.now());

  // Logros también puede abrirse antes de terminar la sincronización de las tiendas.
  // TrophiesView elimina duplicados por id y conserva la primera ficha válida.
  const trophyGames = useMemo(() => isTrophiesVisible
    ? [...searchableLibraryGames, ...games]
    : [], [isTrophiesVisible, searchableLibraryGames, games]);

  // --- Datos derivados de storeOffers que necesita useFocusNavigation -------
  const storeDeals = useMemo(() => storeOffers.filter(o => o.type === 'offer'), [storeOffers]);
  const storeUpcoming = useMemo(() => storeOffers.filter(o => o.type === 'release'), [storeOffers]);

  // --- Refs para romper dependencia circular con useFocusNavigation ---------
  // handleLaunchApp y otros callbacks se definen m�s abajo pero usan valores
  // del hook (setActiveIndex, setFocusArea). Como el hook los lee siempre desde
  // optionsRef.current (actualizada en cada render), basta con wrappers estables.
  const _handleLaunchAppRef = useRef<UseFocusNavigationOptions['handleLaunchApp']>(() => { });
  const _openContextMenuRef = useRef<UseFocusNavigationOptions['openContextMenu']>(() => { });
  const _openLibraryContextMenuRef = useRef<(item: ConsoleItem, index?: number) => void>(() => { });
  const _handleContextMenuActionRef = useRef<UseFocusNavigationOptions['handleContextMenuAction']>(() => { });
  const _handleProfileMenuActionRef = useRef<UseFocusNavigationOptions['handleProfileMenuAction']>(() => { });
  const _handleSystemNavActionRef = useRef<UseFocusNavigationOptions['handleSystemNavAction']>(() => { });
  const _handleToggleFavoriteRef = useRef<UseFocusNavigationOptions['handleToggleFavorite']>(() => { });
  const _handleTogglePinRef = useRef<UseFocusNavigationOptions['handleTogglePin']>(() => { });

  // --- useFocusNavigation ---------------------------------------------------
  const {
    focusArea, setFocusArea,
    focusIndex, setFocusIndex,
    activeIndex, setActiveIndex,
    gamePanelFocusIndex, setGamePanelFocusIndex,
    toolbarFocusIndex, setToolbarFocusIndex,
    isLibraryFocused, setIsLibraryFocused,
    libraryGridFocusIndex, setLibraryGridFocusIndex,
    visibleLibraryGames: _visibleLibraryGames, setVisibleLibraryGames,
    libraryTabsFocused, setLibraryTabsFocused,
    libraryFilterFocused, setLibraryFilterFocused,
    libraryFilterFromTabs: _libraryFilterFromTabs, setLibraryFilterFromTabs: _setLibraryFilterFromTabs,
    libraryReloadFocused, setLibraryReloadFocused: _setLibraryReloadFocused,
    isLibraryFilterPanelOpen: _isLibraryFilterPanelOpen, setIsLibraryFilterPanelOpen,
    isWidgetEditOpen, setIsWidgetEditOpen,
    widgetEditFocusIndex, setWidgetEditFocusIndex,
    isWidgetMoveMode, setIsWidgetMoveMode: _setIsWidgetMoveMode,
    movingWidgetId, setMovingWidgetId: _setMovingWidgetId,
    preMoveOrderBackup: _preMoveOrderBackup, setPreMoveOrderBackup: _setPreMoveOrderBackup,
    startWidgetMove, previewWidgetMove, resizeMovingWidget, finishWidgetMove,
    getWidgetNeighbor: _getWidgetNeighbor,
  } = useFocusNavigation({
    activeTab,
    storeOffers,
    steamMedia,
    steamNews,
    achievementCount,
    lastPlayedGame,
    isLaunching,
    isSettingsVisible,
    isWelcomeSettingsVisible,
    isAddModalVisible,
    isHomeBgModalVisible,
    isSlidesModalVisible,
    isSearchVisible,
    isMediaGalleryVisible,
    isTrophiesVisible,
    isDetailVisible,
    isLibraryDetailVisible,
    isContextMenuOpen,
    isProfileMenuOpen,
    isFavoritesVisible,
    isRandomSelectorVisible,
    deleteConfirmItem,
    selectedMediaIndex,
    isSystemNavCardExpanded,
    quickPanelOpen: accessoriesOpen || isSoundCardOpen || isDownloadsCardOpen || isMusicCardOpen,
    isFriendsCardOpen,
    isNotificationsCardOpen,
    isUserModalVisible,
    activeUser,
    widgetVisibility,
    widgetOrder,
    widgetSizes, setWidgetSizes, welcomeWidgetsRef, notices,
    isPresentationMode,
    widgetColumns,
    PANEL_WIDGETS,
    storeDeals,
    storeUpcoming,
    currentData,
    libraryTab,
    mountTimeRef,
    mainScrollRef,
    mediaScrollRef,
    newsScrollRef,
    libraryGridRef,
    systemNavLevel,
    systemNavMaxCardIndex,
    profileMenuFocusIndex,
    contextMenuFocusIndex,
    contextMenuMode: contextMenuSource,
    contextMenuIsEpicInstalled: isEpicGame(contextMenuTargetItem) && isEpicGameInstalled(contextMenuTargetItem),
    modalSelectedIndex,
    setActiveTab,
    handleLaunchApp: (item: ConsoleItem) => _handleLaunchAppRef.current(item),
    openContextMenu: () => _openContextMenuRef.current(),
    openLibraryContextMenu: (item, idx) => _openLibraryContextMenuRef.current(item, idx),
    handleContextMenuAction: (idx: string | number) => _handleContextMenuActionRef.current(idx as number),
    handleToggleFavorite: () => _handleToggleFavoriteRef.current(),
    handleTogglePin: () => _handleTogglePinRef.current(),
    handleProfileMenuAction: (idx: number) => _handleProfileMenuActionRef.current(idx),
    handleSystemNavAction: (idx: number) => _handleSystemNavActionRef.current(idx),
    triggerLibraryReload: () => libraryGridRef.current?.activateReloadButton(),
    setAddModalVisible,
    setFavoritesVisible: (v: boolean) => {
      if (v) openFavorites();
      else setFavoritesVisible(false);
    },
    setRandomSelectorVisible,
    setHomeBgModalVisible,
    setWelcomeSettingsVisible: (v: boolean) => {
      if (v) openWelcomeSettings();
      else setWelcomeSettingsVisible(false);
    },
    setDetailVisible: (v: boolean) => {
      if (v) openDetail();
      else setDetailVisible(false);
    },
    setDetailInitialEditMode,
    setSelectedItem,
    setSearchVisible: (v: boolean) => {
      if (v) openSearch();
      else setSearchVisible(false);
    },
    setUserModalVisible,
    setSettingsVisible: (v: boolean) => {
      if (v) openSettings();
      else setSettingsVisible(false);
    },
    setIsProfileMenuOpen,
    setProfileMenuFocusIndex,
    setIsContextMenuOpen,
    setContextMenuFocusIndex,
    setModalSelectedIndex,
    setSystemNavLevel,
    setSystemNavCardIndex,
    setSystemNavCardExpanded,
    setInputMode,
    setSelectedMediaIndex,
    setTrophiesVisible: (action: React.SetStateAction<boolean>) => {
      const nextVal = typeof action === 'function' ? action(isTrophiesVisible) : action;
      if (nextVal) openTrophies();
      else setTrophiesVisible(false);
    },
    saveWidgetOrder,
    saveWidgetVisibility,
    setWidgetVisibility,
    setWidgetOrder,
    setIsWidgetEditOpen: () => { }, // el hook gestiona este estado internamente
    setWidgetEditFocusIndex: () => { }, // el hook gestiona este estado internamente
    resizeWidget,
    resetInteraction,
    setLibraryTab,
    setIsFriendsCardOpen,
    setIsNotificationsCardOpen,
    windowWidth,
    windowHeight,
    collections,
  });

  // Widget con foco en WidgetEditPanel (null si el panel est� cerrado). WelcomeWidgets aten�a el resto.
  const editingWidgetId = isWidgetEditOpen ? (PANEL_WIDGETS[widgetEditFocusIndex]?.id ?? null) : null;

  const [showTrailer, setShowTrailer] = useState(false);
  const tabFade = useSharedValue(1);
  const gamePanelFocusAnim = useSharedValue(0);
  const welcomeWidgetsFocusAnim = useSharedValue(0);
  // Overlay negro que cubre la splash de lanzamiento antes de abrir el juego.
  // 0 = transparente (splash visible), 1 = negro total (juego lanz?ndose).
  const launchFadeToBlack = useSharedValue(0);
  const launchFadeToBlackStyle = useAnimatedStyle(() => ({
    opacity: launchFadeToBlack.value,
  }));


  useEffect(() => {
    setShowTrailer(false);
    const autoPlay = activeUser?.settings?.autoPlayVideo !== false;
    if (!autoPlay) return;
    const item = currentData[activeIndex];
    if (item?.youtubeId) {
      const timer = setTimeout(() => { setShowTrailer(true); }, 3000);
      return () => clearTimeout(timer);
    }
  }, [activeIndex, currentRenderedTab, activeUser?.settings?.autoPlayVideo]);

  // ── Anclar activeIndex al mismo juego cuando currentData crece/cambia ──────
  // Steam y Epic se cargan de forma asíncrona: cuando llegan insertan juegos
  // delante del índice actual y el carrusel "salta" a otro juego. Este efecto
  // localiza el id del juego activo en la nueva lista y actualiza el índice
  // sin producir un salto visual perceptible (el carrusel sigue mostrando
  // el mismo juego). Solo actúa si el índice actual ya no apunta al mismo id.
  const prevCurrentDataLengthRef = useRef(currentData.length);
  const anchoredItemIdRef = useRef<string | null>(null);

  // Se actualiza en cada render (sincrónicamente), antes de que el efecto
  // de abajo corra. Así el efecto siempre lee el id que había ANTES del
  // cambio de currentData.
  const lastKnownActiveIdRef = useRef<string | null>(currentData[activeIndex]?.id ?? null);
  lastKnownActiveIdRef.current = currentData[activeIndex]?.id ?? lastKnownActiveIdRef.current;

  useEffect(() => {
    const prevLen = prevCurrentDataLengthRef.current;
    const newLen = currentData.length;
    prevCurrentDataLengthRef.current = newLen;

    // Sin cambio de longitud: no hay inserción, nada que corregir.
    if (newLen === prevLen) return;

    // id que queremos preservar: el último conocido antes del cambio.
    const targetId = lastKnownActiveIdRef.current;
    if (!targetId) return;

    const newIdx = currentData.findIndex(item => item.id === targetId);
    if (newIdx !== -1 && newIdx !== activeIndex) {
      setActiveIndex(newIdx);
      setFocusIndex(newIdx);
    }
  }, [currentData]);

  const raf2Ref = useRef<number | null>(null);
  useEffect(() => {
    // Doble rAF: deja que el primer commit se pinte y que Reanimated
    // termine de registrar sus worklets/estilos antes de montar el contenido animado
    const raf1 = requestAnimationFrame(() => {
      raf2Ref.current = requestAnimationFrame(() => setUiReady(true));
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2Ref.current !== null) {
        cancelAnimationFrame(raf2Ref.current);
        raf2Ref.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.onGameBackgrounded) return;
    const remove = (window as any).electronAPI.onGameBackgrounded((payload: any) => {
      if (payload?.backgrounded) {
        // El juego sigue vivo, pero el launcher vuelve a ser interactivo
        const item = launchingItemRef.current
          ?? ({ id: payload.game?.id, title: payload.game?.title } as ConsoleItem);
        setBackgroundedGame(item);
        setIsLaunching(false);
        setLaunchingItem(null);
        launchFadeToBlack.value = 0;
        setDetailVisible(false);
        libraryGridRef.current?.closeDetail();
        setIsLibraryDetailVisible(false);
        setFocusArea('main_carousel');
      } else {
        // Reanudando: el launcher vuelve a modo "juego en curso"
        setLaunchingItem(backgroundedGameRef.current);
        setIsLaunching(true);
        setBackgroundedGame(null);
      }
    });
    return () => { remove?.(); };
  }, []);

  // Evita que el efecto de cambio de pesta�a corra en el primer render
  // (desmontaba y volv�a a montar todas las tarjetas del carrusel al arrancar).
  const firstTabRun = useRef(true);
  useEffect(() => {
    if (firstTabRun.current) { firstTabRun.current = false; return; }
    // Fade out old content
    tabFade.value = withTiming(0, { duration: 150, easing: Easing.out(Easing.quad) }, (isFinished) => {
      if (isFinished) {
        runOnJS(setCurrentRenderedTab)(activeTab);
        // Bump carouselKey so cards remount and replay the entrance animation
        runOnJS(setCarouselKey)((prev: number) => prev + 1);
      }
    });
  }, [activeTab]);

  useEffect(() => {
    // Fade in new content once swap happens
    tabFade.value = withTiming(1, { duration: 250, easing: Easing.out(Easing.quad) });
  }, [currentRenderedTab]);

  // Fetch PlayStation Storefront offers
  useEffect(() => {
    if (!introDone) return;
    const source = activeUser?.settings?.storeSource || 'ps5';
    setStoreLoading(true);
    const loader = source === 'steam'
      ? fetchSteamStoreOffers()
      : fetchStoreOffers();

    loader
      .then((data) => {
        const base = data.length > 0 ? data : LOCAL_FALLBACK_OFFERS;
        setStoreOffers(base);
        if (source === 'steam') {
          // Fuente Steam: fondos + logos de SteamGrid.
          enrichOffersWithHeroes(base).then((enriched) => {
            setStoreOffers(enriched);
          });
        } else {
          // Fuente PS5 Store: fondos de PSN en lugar de SteamGrid.
          enrichOffersWithPsnBackgrounds(base, psnLocaleForLanguage(language)).then((enriched) => {
            setStoreOffers(enriched);
          });
        }
      })
      .finally(() => setStoreLoading(false));
  }, [introDone, activeUser?.settings?.storeSource, language]);

  const isTopHidden = focusArea === 'game_panel' || focusArea === 'library_grid';
  const {
    headerStyle, carouselStyle, topBarMiniStyle, gameInfoPanelStyle,
    spacerStyle, topPanelStyle, infoCardsStyle, darkOverlayStyle,
  } = panelStyles({
    focusArea, panelIndex: gamePanelFocusIndex, cardId: currentData[activeIndex]?.id,
    height: windowHeight, scale: homeScale, cardSize: CARD_SIZE, presentation: isPresentationMode,
  });

  useEffect(() => {
    gamePanelFocusAnim.value = withTiming(isTopHidden ? 1 : 0, { duration: 300 });
  }, [isTopHidden]);

  useEffect(() => {
    welcomeWidgetsFocusAnim.value = withTiming(
      (focusArea === 'welcome_widgets' || focusArea === 'welcome_toolbar') ? 1 : 0,
      { duration: 280, easing: Easing.out(Easing.quad) }
    );
  }, [focusArea]);

  const animatedTabContentStyle = useAnimatedStyle(() => ({
    opacity: tabFade.value,
    transform: [{ translateY: interpolate(tabFade.value, [0, 1], [10, 0]) }]
  }));

  const welcomePanelLayout = useAnimatedStyle(() => ({
    position: 'absolute' as const, left: 0, right: 0,
    zIndex: 3, bottom: (48 + 128 * welcomeWidgetsFocusAnim.value) * homeScale,
  }));

  const mainScrollContentStyle = useMemo(() => ({
    ...styles.mainScrollContent,
    minHeight: windowHeight - 40,
    paddingTop: 10 * homeScale,
  }), [windowHeight, homeScale]);

  // --- Presentation mode: hide/show animations ---------------
  const presentationWidgetsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(presentationAnim.value, [0, 1], [1, 0]),
    transform: [{ translateY: interpolate(presentationAnim.value, [0, 1], [0, 100]) }],
  }));
  useEffect(() => {
    if (Platform.OS === 'web') {
      const savedBg = localStorage.getItem('home_background');
      if (savedBg) setHomeBackground({ uri: savedBg });
    }
  }, []);

  const focusedCarouselItem = currentData[activeIndex];
  // La tarjeta "�ltimo jugado" hereda la m�sica del juego que representa.
  const focusedCarouselAudio = focusedCarouselItem?.isLastPlayed
    ? lastPlayedGame?.focusAudio
    : focusedCarouselItem?.focusAudio;

  useEffect(() => {
    const currentItem = currentData[activeIndex];
    setIsLibraryFocused(
      currentItem?.id === 'more_library' ||
      focusArea === 'library_grid'
    );
  }, [activeIndex, focusArea, currentData]);

  // t() depende del idioma actual: se accede v�a ref para que los toasts
  // en segundo plano (p. ej. solicitudes de amistad) salgan traducidos.
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    loadApps();
    // La m�sica de la interfaz espera al fin del splash/video de booteo
    // (el _layout avisa con 'wps5-splash-done') para no pisar su audio.
    soundService.init();
    const startInterfaceAudio = () => {
      soundService.playBackground();
    };
    const splashDone =
      typeof window === 'undefined' || (window as any).WPS5_SPLASH_DONE === true;
    let stopSplashListener: (() => void) | undefined;
    if (splashDone) {
      startInterfaceAudio();
    } else {
      const onSplashDone = () => startInterfaceAudio();
      window.addEventListener('wps5-splash-done', onSplashDone, { once: true });
      stopSplashListener = () => window.removeEventListener('wps5-splash-done', onSplashDone);
    }
    return stopSplashListener;
  }, []);

  useEffect(() => {
    if (isSettingsVisible || Platform.OS !== 'web') return;
    const api = (window as any).electronAPI;
    if (!api?.getStorageInfo) return;
    let live = true;
    api.getStorageInfo().then((res: any) => {
      if (live && res.success) setStorageInfo({
        percent: res.percent,
        freeGB: res.freeGB,
        disks: Array.isArray(res.disks) ? res.disks : [],
      });
    }).catch(() => {});
    return () => { live = false; };
  }, [isSettingsVisible]);

  useEffect(() => {
    if (!introDone) return;
    // Escalonar las tareas de inicio para que sus respuestas no lleguen
    // todas juntas y provoquen un corte de scroll por re-renders en r?faga.
    // initOnlineLibraryAutoSync solo registra suscriptores, no hace red.
    initOnlineLibraryAutoSync();
    // fetchGamingNews: IPC + red ? 1 s de margen tras introDone
    const t1 = setTimeout(() => fetchGamingNews().then(() => { }), 1000);
    // initOnlineFriendWatcher: posible IPC ? 2 s de margen
    const t2 = setTimeout(() => initOnlineFriendWatcher((key, params) => tRef.current(key as any, params)), 2000);
    // CheckUpdates: fetch de versi?n ? 5 s de margen (antes: 3 s, coincid?a con noticias/amigos)
    const t3 = setTimeout(() => { checkLauncherUpdate().catch(error => console.warn('Update check failed', error)); }, 5000);
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [introDone]);

  // La m�sica tem�tica solo se activa en Inicio y despu�s de mantener el foco
  // sobre un juego. As� no se dispara durante una navegaci�n r�pida del carrusel.
  // Tambi�n se desactiva por completo mientras `isLaunching` es true (launcher
  // suspendido con un juego en curso): de lo contrario, si el juego lanzado
  // queda enfocado en el carrusel (ej. como "�ltimo jugado"), este efecto se
  // dispara igual porque activeIndex/focusArea cambian al lanzar, y el
  // setTimeout de 2.5s sigue corriendo aunque la ventana est� oculta �
  // haciendo sonar el tema del juego mientras ya est�s jugando.
  const stopFocusAudio = useCallback(async (resumeBackground: boolean) => {
    if (focusAudioDelayRef.current) {
      clearTimeout(focusAudioDelayRef.current);
      focusAudioDelayRef.current = null;
    }
    const sound = focusAudioSoundRef.current;
    focusAudioSoundRef.current = null;
    soundService.setCurrentGameAudio(null);
    if (sound) {
      try { sound.remove(); } catch (_) { }
    }
    if (resumeBackground && !isLaunching) await soundService.playBackground();
  }, [isLaunching]);

  useEffect(() => {
    const requestId = ++focusAudioRequestRef.current;
    const shouldPlayFocusAudio =
      activeTab === 'Games' &&
      focusArea === 'main_carousel' &&
      !!focusedCarouselAudio &&
      !isLaunching &&
      !isDetailVisible; // No iniciar audio del carrusel mientras el detalle est� abierto

    void stopFocusAudio(!shouldPlayFocusAudio || !!focusAudioSoundRef.current);
    if (!shouldPlayFocusAudio) return;

    const audioPath = focusedCarouselAudio;
    focusAudioDelayRef.current = setTimeout(async () => {
      if (focusAudioRequestRef.current !== requestId) return;
      if (isLaunchingRef.current) return; // el juego pudo lanzarse durante la espera de 2.5s
      try {
        await soundService.pauseBackground();
        const uri = audioPath.startsWith('http') || audioPath.startsWith('local-file://') || audioPath.startsWith('data:')
          ? audioPath
          : `local-file:///${audioPath.replace(/\\/g, '/')}`;
        const sound = createAudioPlayer(uri);
        sound.loop = true;
        sound.volume = soundService.getGameVolume();
        const playPromise = sound.play() as any;
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => { });
        }
        if (focusAudioRequestRef.current !== requestId) {
          try { sound.remove(); } catch (_) { }
          return;
        }
        focusAudioSoundRef.current = sound;
        soundService.setCurrentGameAudio(sound);
      } catch (error) {
        console.warn('No se pudo reproducir el audio de foco:', error);
        if (!isLaunchingRef.current) await soundService.playBackground();
      }
    }, 500);

    return () => { void stopFocusAudio(true); };
  }, [activeIndex, activeTab, focusArea, focusedCarouselAudio, isLaunching, isDetailVisible, stopFocusAudio]);

  const openContextMenu = () => {
    const item = currentData[activeIndex];
    if (!item || item.id === 'more_library' || item.id === '1' || item.id === '5' || item.isLastPlayed) return;

    setContextMenuSource('carousel');
    setContextMenuTargetItem(item);

    if (activeCardRef.current) {
      activeCardRef.current.measureInWindow((x, y, width, height) => {
        setContextMenuCoords({
          left: Math.min(windowWidth - 550 * homeScale, x + width + 11 * homeScale),
          top: Math.max(0, y - 7 * homeScale),
        });
        setIsContextMenuOpen(true);
        setContextMenuFocusIndex(0);
        soundService.playNavigation();
      });
    } else {
      setContextMenuCoords({
        left: 357 * homeScale,
        top: 119 * homeScale,
      });
      setIsContextMenuOpen(true);
      setContextMenuFocusIndex(0);
      soundService.playNavigation();
    }
  };

  const openLibraryContextMenu = (
    item: ConsoleItem,
    index?: number,
    cardRect?: { left: number; top: number; width: number; height: number }
  ) => {
    if (!item || item.id === 'media_gallery') return;

    setContextMenuSource('library');
    setContextMenuTargetItem(item);
    if (typeof index === 'number') {
      setLibraryGridFocusIndex(index);
    }

    const MENU_WIDTH = 320;
    const MENU_HEIGHT = 190;
    const GAP = 8; // separaci?n entre la tarjeta y el men?

    // Funci?n com?n para calcular left/top dado el rect de la tarjeta
    const positionFromRect = (rect: { left: number; top: number; width: number; height: number }) => {
      let left: number;
      // Si cabe a la derecha de la tarjeta, posicionar all?; si no, a la izquierda
      if (rect.left + rect.width + GAP + MENU_WIDTH <= windowWidth - 10) {
        left = rect.left + rect.width + GAP;
      } else {
        left = Math.max(10, rect.left - MENU_WIDTH - GAP);
      }
      // Alinear verticalmente con la parte superior de la tarjeta, ajustando si se sale de pantalla
      const top = Math.max(10, Math.min(rect.top, windowHeight - MENU_HEIGHT - 20));
      return { left, top };
    };

    if (cardRect) {
      // Clic derecho: recibimos el rect real de la tarjeta
      const { left, top } = positionFromRect(cardRect);
      setContextMenuCoords({ left, top });
      setIsContextMenuOpen(true);
      setContextMenuFocusIndex(0);
      soundService.playContextMenu();
      return;
    }

    // Teclado / Mando: medir la tarjeta enfocada
    libraryGridRef.current?.getActiveCardCoords((coords) => {
      const { left, top } = positionFromRect(coords);
      setContextMenuCoords({ left, top });
      setIsContextMenuOpen(true);
      setContextMenuFocusIndex(0);
      soundService.playContextMenu();
    });
  };

  const handleContextMenuAction = async (idx: number | string) => {
    // 'addToCollection' opens submenu — don't close the menu
    if (idx === 'addToCollection') {
      setContextMenuSubmenuMode('collections');
      setContextMenuSubmenuFocusIndex(0);
      return;
    }

    setIsContextMenuOpen(false);
    setContextMenuSubmenuMode(null);
    const item = contextMenuSource === 'library' ? contextMenuTargetItem : currentData[activeIndex];
    if (!item) return;

    if (idx === 'manage' || (idx === 0 && contextMenuSource !== 'library')) {
      // Editar Datos
      setSelectedItem(item);
      setDetailInitialEditMode(true);
      setDetailVisible(true);
    } else if (
      idx === 'location' ||
      (idx === 1 && contextMenuSource !== 'library') ||
      (idx === 1 && contextMenuSource === 'library')
    ) {
      // Ubicaci?n
      if (Platform.OS === 'web' && (window as any).electronAPI) {
        if (item.path) {
          const result = await (window as any).electronAPI.openGameLocation(item.path);

          if (!result.success) {
            toastService.show(t('toast.error') + ": " + result.error);
          }
        } else {
          toastService.show(t('toast.noPath'));
        }
      }
    } else if (
      idx === 'delete' ||
      (idx === 2 && contextMenuSource !== 'library') ||
      (idx === 0 && contextMenuSource === 'library')
    ) {
      // Eliminar juego
      setDeleteConfirmItem(item);
    } else if (idx === 'epicUninstall') {
      // Desinstalar desde Epic: abre el Epic Launcher en la pantalla de desinstalación
      // del juego. Cuando el usuario vuelve al launcher, el sync de Epic actualizará
      // el estado instalado y el juego dejará de aparecer en "Instalados".
      const uninstallUrl = resolveEpicUninstallPath(item);
      if (uninstallUrl && Platform.OS === 'web' && (window as any).electronAPI?.openUrl) {
        scheduleEpicSyncOnResume();
        (window as any).electronAPI.openUrl(uninstallUrl);
      } else if (uninstallUrl) {
        // Fallback para plataformas no-Electron (abre la URL del sistema)
        if (typeof window !== 'undefined') {
          scheduleEpicSyncOnResume();
          window.open(uninstallUrl, '_blank');
        }
      }
    }
  };

  const handleSystemNavAction = (idx: number) => {
    if (idx === 8) {
      setAccessoriesOpen(true);
      soundService.playActivation?.();
      return;
    }
    if (idx === 0) {
      // Inicio
      setFocusArea('main_carousel');
    } else if (idx === 2) {
      setIsNotificationsCardOpen(true);
      soundService.playActivation?.();
    } else if (idx === 3) {
      // Game Base � abrir card de amigos (responsive, scrollable, oscurece fondo)
      setIsFriendsCardOpen(true);
      soundService.playActivation?.();
    } else if (idx === 4) {
      // M�sica � abrir card de m�sica expandida
      setIsMusicCardOpen(true);
      soundService.playActivation?.();
    } else if (idx === 5) {
      // Descargas ? abrir card de descargas expandida
      setIsDownloadsCardOpen(true);
      soundService.playActivation?.();
    } else if (idx === 6) {
      // Sonido ? abrir card de sonido expandida
      setIsSoundCardOpen(true);
      soundService.playActivation?.();
    } else if (idx === 9) {
      // Perfil (Cambiar usuario)
      changeUser();
    } else if (idx === 10) {
      // Alimentaci�n (Apagar)
      if (isFriendsCardOpen) setIsFriendsCardOpen(false);
      if (isNotificationsCardOpen) setIsNotificationsCardOpen(false);
      if (isMusicCardOpen) setIsMusicCardOpen(false);
      if (isDownloadsCardOpen) setIsDownloadsCardOpen(false);
      if (isSoundCardOpen) setIsSoundCardOpen(false);
      setIsPowerCardOpen((prev) => !prev);
      soundService.playActivation?.();
    } else {
      // Placeholder para otras opciones
      console.log('Acci�n no implementada a�n para el �ndice:', idx);
    }
  };

  const handleProfileMenuAction = (idx: number) => {
    setIsProfileMenuOpen(false);
    if (idx === 0) {
      // Toggle Estado Online
      setIsOnline(prev => !prev);
      soundService.playNavigation();
    } else if (idx === 1) {
      const isLinked = !!(activeUser?.settings as any)?.onlineUserId;
      if (isLinked) {
        // Perfil (Abre Configuraci�n -> Perfil)
        setSettingsInitialScreen('profile');
      } else {
        // Iniciar sesi�n (Abre pantalla de autenticaci�n online con dise�o manual PS5)
        setSettingsInitialScreen('online_auth');
      }
      setSettingsVisible(true);
      soundService.playActivation?.();
    } else if (idx === 2) {
      // Trofeos
      soundService.playActivation?.();
      setTrophiesItem(null);
      openTrophies();
    } else if (idx === 3) {
      // Cambiar usuario
      changeUser();
    } else if (idx === 4) {
      // Salir
      if (Platform.OS === 'web' && (window as any).electronAPI) {
        requestAppShutdown();
      } else {
        alert(t('alert.closingConsole'));
      }
    }
  };

  useEffect(() => {
    mountTimeRef.current = Date.now();
  }, []);

  useGamepadInput({
    onInputModeChange: setInputMode,
    onGamepadChange: setGamepadInfo,
    onConnected: () => {
      toastService.show(t('toast.controllerConnected'), {
        duration: 2500,
        icon: require('@/assets/images/controller.png'),
        source: 'system',
      });
    },
    onStaleGamepad: () => {
      toastService.show(t('toast.controllerNotResponding'), {
        duration: 5000, // un poco m�s largo, es un mensaje accionable, dale tiempo a leerlo
        icon: require('@/assets/images/controller.png'),
        source: 'system',
      });
    },
  });

  // ─── Submenu keyboard/gamepad navigation ─────────────────────────────────
  // Handles navigation when context menu is open in submenu mode.
  // This runs BEFORE useFocusNavigation's listener (capture phase) so we can
  // intercept arrow keys while the submenu is active.
  useEffect(() => {
    if (Platform.OS !== 'web') return;

    const handleSubmenuKey = (e: KeyboardEvent) => {
      if (!isContextMenuOpen || !contextMenuSubmenuMode) return;

      if (contextMenuSubmenuMode === 'collections') {
        const totalRows = collections.length + 2; // back + collections + create
        if (e.key === 'ArrowDown') {
          e.stopImmediatePropagation();
          e.preventDefault();
          setContextMenuSubmenuFocusIndex(prev => Math.min(prev + 1, totalRows - 1));
          soundService.playNavigation();
        } else if (e.key === 'ArrowUp') {
          e.stopImmediatePropagation();
          e.preventDefault();
          setContextMenuSubmenuFocusIndex(prev => Math.max(prev - 1, 0));
          soundService.playNavigation();
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.stopImmediatePropagation();
          e.preventDefault();
          const idx = contextMenuSubmenuFocusIndex;
          if (idx === 0) {
            // back
            setContextMenuSubmenuMode(null);
          } else if (idx <= collections.length) {
            // collection row
            const col = collections[idx - 1];
            if (col) {
              addGameToCollection(col.id, contextMenuTargetItem?.id ?? '');
              setIsContextMenuOpen(false);
              setContextMenuSubmenuMode(null);
            }
          } else {
            // create collection
            setContextMenuSubmenuMode('create');
            setIsCollectionKeyboardVisible(true);
          }
          soundService.playActivation();
        } else if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
          e.stopImmediatePropagation();
          setContextMenuSubmenuMode(null);
          soundService.playBack();
        }
      } else if (contextMenuSubmenuMode === 'create') {
        if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
          e.stopImmediatePropagation();
          setContextMenuSubmenuMode('collections');
          setIsCollectionKeyboardVisible(false);
          soundService.playBack();
        }
      }
    };

    window.addEventListener('keydown', handleSubmenuKey, true);
    return () => window.removeEventListener('keydown', handleSubmenuKey, true);
  }, [isContextMenuOpen, contextMenuSubmenuMode, contextMenuSubmenuFocusIndex, collections, contextMenuTargetItem, addGameToCollection]);

  useEffect(() => {
    if (selectedItem) {
      const updated = currentData.find(i => i.id === selectedItem.id);
      if (updated) setSelectedItem(updated);
    }
  }, [games, media, activeTab]);

  useEffect(() => {
    if (!isUserModalVisible && focusArea === 'header_user') {
      setFocusArea('main_carousel');
    }
  }, [isUserModalVisible]);

  useEffect(() => {
    if (focusArea !== 'header_user') {
      setSystemNavLevel(0);
      setSystemNavCardExpanded(false);
    }
  }, [focusArea]);

  useEffect(() => {
    if (!isAddModalVisible && focusArea === 'footer') setFocusArea('main_carousel');
    if (isAddModalVisible) {
      setAddModalFocusIndex(0);
      setTimeout(() => addModalTitleRef.current?.focus(), 100);
    }
  }, [isAddModalVisible]);

  useEffect(() => {
    if (isSettingsVisible) { setSettingsFocusArea('sidebar'); setSettingsFocusIndex(0); }
  }, [isSettingsVisible]);

  // Auto-scroll platform row in Add App modal so the focused platform stays visible
  useEffect(() => {
    if (!isAddModalVisible || newApp.type !== 'game') return;
    const platformIdx = addModalFocusIndex - 4;
    if (platformIdx < 0 || platformIdx >= PLATFORMS.length) return;
    const offset = addModalPlatformOffsets.current[platformIdx];
    if (offset !== undefined && addModalPlatformScrollRef.current) {
      addModalPlatformScrollRef.current.scrollTo({ x: Math.max(0, offset - 12), animated: true });
    }
  }, [addModalFocusIndex, isAddModalVisible, newApp.type]);


  // Obtener noticias de Steam cuando cambia el juego activo (con debounce)
  useEffect(() => {
    if (!introDone) return;
    const item = currentData[activeIndex];
    const playable = item && !item.isFolder && !item.isGrid && item.id !== '1';
    if (!playable) { setSteamNews([]); return; }
    if (activeUser?.settings?.showNews === false) { setSteamNews([]); setNewsLoading(false); return; }
    const title = item.isLastPlayed ? (lastPlayedGame?.title || '') : (item.title || '');
    if (!title || title === '�ltimo Jugado') { setSteamNews([]); return; }
    let cancelled = false;
    const timer = setTimeout(() => {
      setNewsLoading(true);
      setSteamNews([]);
      fetchSteamNewsByName(title, language).then(news => {
        if (!cancelled) { setSteamNews(news); setNewsLoading(false); }
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [introDone, activeIndex, currentRenderedTab, lastPlayedGame?.id, language, activeUser?.settings?.showNews]);

  // Obtener capturas y tr�ilers cuando cambia el juego activo (con debounce)
  useEffect(() => {
    if (!introDone) return;
    const item = currentData[activeIndex];
    const playable = item && !item.isFolder && !item.isGrid && item.id !== '1';
    if (!playable) { setSteamMedia([]); return; }
    const title = item.isLastPlayed ? (lastPlayedGame?.title || '') : (item.title || '');
    if (!title || title === '�ltimo Jugado') { setSteamMedia([]); return; }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setMediaLoading(true);
      setSteamMedia([]);
      try {
        const srcItem = item.isLastPlayed ? lastPlayedGame : item;
        const [images, igdbVideos] = await Promise.all([
          resolveGameScreenshots(title, { platform: srcItem?.platform, language }),
          fetchGameVideosByName(title),
        ]);
        if (cancelled) return;
        const videos: SteamMediaItem[] = (igdbVideos as unknown as SteamMediaItem[]) || [];
        if (!cancelled) {
          setSteamMedia([...videos, ...images]);
          setGameVideos(igdbVideos as any);
        }
      } catch (error) {
        console.error('[Media] Error obteniendo capturas:', error);
        if (!cancelled) { setSteamMedia([]); }
      } finally {
        if (!cancelled) { setMediaLoading(false); }
      }
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [introDone, activeIndex, currentRenderedTab, lastPlayedGame?.id, language]);

  const handleLaunchApp = (item: ConsoleItem) => {
    if (!item || item.id === '1' || item.id === '5' || item.id === 'more_library' || item.isFolder || item.isGrid) return;
    if (item.isLastPlayed && (!lastPlayedGame || lastPlayedGame.id === '1' || lastPlayedGame.id === '5')) {
      toastService.show('toast.noGameLaunched');
      return;
    }
    const targetItem = item.isLastPlayed ? lastPlayedGame! : item;
    if (!targetItem || targetItem.id === '1' || targetItem.id === '5' || targetItem.id === 'more_library') return;

    const artwork = {
      title: targetItem.title,
      cover: targetItem.image?.uri ?? (typeof targetItem.image === 'string' ? targetItem.image : null),
      backdrop: targetItem.backgroundImage?.uri ?? (typeof targetItem.backgroundImage === 'string' ? targetItem.backgroundImage : null),
    };
    const launchPath = resolveSteamLaunchPath(targetItem, installedSteamAppIds);
    if (handleStoreInstall(targetItem, launchPath, t, scheduleEpicSyncOnResume)) {
      soundService.playActivation();
      return;
    }
    if (!launchPath) {
      setSelectedItem(targetItem);
      setDetailVisible(true);
      return;
    }

    const handleResumeGame = async () => {
      soundService.playActivation();
      const res = await (window as any).electronAPI?.resumeGame?.();
      if (!res?.success) {
        // El juego ya no existe: limpiar estado
        setBackgroundedGame(null);
        setIsLaunching(false);
        setLaunchingItem(null);
        toastService.show(t('toast.error'));
      }
    };

    // dentro de handleLaunchApp, tras validar targetItem:
    if (backgroundedGameRef.current) {
      if (String(backgroundedGameRef.current.id) === String(targetItem.id)) {
        void handleResumeGame();
      } else {
        toastService.show(t('toast.gameAlreadyRunning'));
      }
      return;
    }

    if (targetItem?.id && (!targetItem.type || targetItem.type === 'game') && !launchStartTimeRef.current[targetItem.id]) {
      launchStartTimeRef.current[targetItem.id] = Date.now();
      sessionPlaytimeRef.current[targetItem.id] = Number(targetItem.playtimeMinutes ?? targetItem.playtime_forever ?? 0);

      // Guardar cantidad de logros desbloqueados antes de jugar + enviar
      // credenciales Steam al main process para el poller en tiempo real.
      const appId = extractTrophySteamAppId(targetItem);
      const steamId = activeUser?.settings?.steamId;
      const apiKey = activeUser?.settings?.steamApiKey || process.env.EXPO_PUBLIC_STEAM_API_KEY || 'B1F361EA3C07B455DC8B0D06ED179B00';

      if (appId && steamId) {
        fetchSteamGameAchievements(apiKey, steamId, appId).then(summary => {
          if (summary && typeof summary.unlocked === 'number') {
            initialUnlockedRef.current[targetItem.id] = summary.unlocked;
          }
        }).catch(() => { });
        // Enviar credenciales al main para que el poller de trofeos funcione
        if (Platform.OS === 'web' && (window as any).electronAPI?.setActiveSteamCredentials) {
          (window as any).electronAPI.setActiveSteamCredentials({ steamId, apiKey });
        }
      } else if (appId) {
        fetchAwGameAchievements(appId, 'local', 'english', apiKey).then(summary => {
          if (summary && typeof summary.unlocked === 'number') {
            initialUnlockedRef.current[targetItem.id] = summary.unlocked;
          }
        }).catch(() => { });
      } else if (targetItem.path && targetItem.path.endsWith('.exe')) {
        fetchPcGameAchievements(targetItem.path, apiKey).then(summary => {
          if (summary && typeof summary.unlocked === 'number') {
            initialUnlockedRef.current[targetItem.id] = summary.unlocked;
          }
        }).catch(() => { });
      }
    }

    if (targetItem?.id && (!targetItem.type || targetItem.type === 'game')) {
      markGameAsLastPlayed(targetItem);
    }

    soundService.playActivation();
    // Resetear el fade-to-black antes de mostrar la splash
    launchFadeToBlack.value = 0;
    setLaunchingItem(targetItem);
    setIsLaunching(true);

    // Funci?n auxiliar: anima la splash a negro y luego ejecuta la acci?n de lanzamiento real.
    // splashDuration: tiempo que la splash permanece visible antes del fade (ms).
    // fadeDuration: duraci?n del fade a negro (ms).
    const doFadeThenLaunch = (launchAction: () => void, splashDuration = 1400, fadeDuration = 700) => {
      setTimeout(() => {
        launchFadeToBlack.value = withTiming(1, {
          duration: fadeDuration,
          easing: Easing.in(Easing.cubic),
        });
        setTimeout(launchAction, fadeDuration);
      }, splashDuration);
    };

    if (launchPath.startsWith('http')) {
      doFadeThenLaunch(() => {
        if (Platform.OS === 'web' && (window as any).electronAPI) {
          (window as any).electronAPI.launchApp(targetItem.id, launchPath, targetItem.launchArgs, artwork).then(() => {
            loadApps();
            setTimeout(() => {
              setIsLaunching(false);
              setLaunchingItem(null);
            }, 1500);
          });
        } else {
          Linking.openURL(launchPath);
          setTimeout(() => {
            setIsLaunching(false);
            setLaunchingItem(null);
          }, 1500);
        }
      });
      return;
    }
    if (Platform.OS === 'web' && (window as any).electronAPI) {
      // Cerrar cualquier detalle abierto (carrusel o librer?a) para que al
      // volver del juego ning?n modal ni flag atrape el teclado.
      setDetailVisible(false);
      libraryGridRef.current?.closeDetail();
      setIsLibraryDetailVisible(false);
      doFadeThenLaunch(() => {
      (window as any).electronAPI.launchApp(targetItem.id, launchPath, targetItem.launchArgs, artwork).then((result: any) => {
        if (result?.success === false) throw new Error(result.error || 'launch');
        if (activeUser?.id && launchStartTimeRef.current[targetItem.id]) {
          sessionOwner.current.set(targetItem.id, { profile: activeUser.id, start: Date.now(), title: targetItem.title });
        }
        loadApps();
        console.log('Juego lanzado');
        soundService.stopBackground();
        if (activeTab === 'Games') {
          const lpIdx = currentData.findIndex(x => x.id === 'last_played');
          if (lpIdx !== -1) {
            setActiveIndex(lpIdx);
          } else {
            setActiveIndex(2);
          }
        }
        setFocusArea('main_carousel');
        setDetailVisible(false);
        libraryGridRef.current?.closeDetail();
        setIsLibraryDetailVisible(false);
        setFavoritesVisible(false);
        setRandomSelectorVisible(false);

        if (!result?.suspended) {
          setTimeout(() => {
            setIsLaunching(false);
            setLaunchingItem(null);
            launchFadeToBlack.value = 0;
          }, 5000);
        }
      }).catch((e: any) => {
        console.error('[Launch] Error lanzando el juego:', e);
        setIsLaunching(false);
        setLaunchingItem(null);
        launchFadeToBlack.value = 0;
        toastService.show(t('toast.error'));
      });
      }); // end doFadeThenLaunch
    }
  };

  // Escuchar trofeos desbloqueados en tiempo real durante la sesi�n de juego.
  // El main process env�a este evento cuando el poller detecta un logro nuevo.
  // Reproducimos el sonido y mostramos el toast / guardamos en el historial de notificaciones.
  useEffect(() => {
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.onTrophyUnlocked) return;
    const removeListener = (window as any).electronAPI.onTrophyUnlocked((data: any) => {
      soundService.playNotification?.();
      // Contabilizar para no duplicar el toast al cerrar el juego
      const gameId = data?.gameInfo?.id;
      if (gameId) {
        realtimeTrophiesNotifiedRef.current[gameId] =
          (realtimeTrophiesNotifiedRef.current[gameId] ?? 0) + 1;
      }
      const ach = data?.achievement;
      const game = data?.gameInfo;
      if (ach) {
        const achTitle = ach.name || 'Logro desbloqueado';
        const gameTitle = game?.title ? ` ? ${game.title}` : '';
        const desc = ach.description ? `\n${ach.description}` : '';
        toastService.show(`?? ${achTitle}${gameTitle}${desc}`, {
          duration: 6000,
          source: 'trophies',
          icon: ach.icon ? { uri: ach.icon } : undefined,
          coverImage: ach.icon
            ? { uri: ach.icon }
            : (game?.image ? (typeof game.image === 'string' ? { uri: game.image } : game.image) : undefined),
          saveToHistory: true,
        });
      }
    });
    return () => {
      if (removeListener) removeListener();
    };
  }, []);

  // Escuchar suspensi�n del launcher para pausar videos en el DOM y sonido mientras se juega
  useEffect(() => {
    if (Platform.OS === 'web' && (window as any).electronAPI?.onLauncherSuspended) {
      const removeListener = (window as any).electronAPI.onLauncherSuspended(async (suspended: boolean) => {
        if (suspended) {
          if (typeof document !== 'undefined') {
            document.querySelectorAll('video').forEach((v) => {
              try { v.pause(); } catch (_) { }
            });
          }
          try { soundService.pauseBackground(); } catch (_) { }
          // Silenciar la m�sica de fondo mientras el juego est� en foco
          try { await soundService.setBackgroundMuted(true); } catch (_) { }
          void stopFocusAudio(false);
          if (typeof (window as any).gc === 'function') {
            try { (window as any).gc(); } catch (_) { }
          }
        } else {
          if (typeof document !== 'undefined') {
            document.querySelectorAll('video').forEach((v) => {
              try { v.play().catch(() => { }); } catch (_) { }
            });
          }
          // Reactivar la m�sica de fondo al volver al Home
          try { await soundService.setBackgroundMuted(false); } catch (_) { }
          try { soundService.playBackground(); } catch (_) { }
        }
      });
      return () => {
        if (removeListener) removeListener();
      };
    }
  }, [stopFocusAudio]);

  // Escuchar actualizaciones de apps desde el proceso principal (ej. migraci�n de im�genes a local para offline)
  useEffect(() => {
    if (Platform.OS === 'web' && (window as any).electronAPI?.onAppUpdated) {
      const removeListener = (window as any).electronAPI.onAppUpdated((updatedApp: any) => {
        if (updatedApp && updatedApp.id) {
          mergeGameIntoStateRef.current(updatedApp);
        }
      });
      return () => {
        if (removeListener) removeListener();
      };
    }
  }, []);

  // Escuchar evento game-closed del proceso principal (launcher resume tras cerrar juego)
  useEffect(() => {
    if (Platform.OS === 'web' && (window as any).electronAPI?.onGameClosed) {
      (window as any).electronAPI.onGameClosed((id: string) => {
        console.log('Juego cerrado, restaurando launcher:', id);
        const startedAt = launchStartTimeRef.current[id];
        if (startedAt) {
          const elapsedMinutes = Math.max(1, Math.round((Date.now() - startedAt) / 60000));

          // Las tiendas pueden tener juegos sin registro local en games.json.
          const trackedItem =
            games.find(item => item.id === id) ||
            steamGames.find(item => item.id === id) ||
            epicGames.find(item => item.id === id) ||
            xboxGames.find(item => item.id === id) ||
            (lastPlayedGame && lastPlayedGame.id === id ? lastPlayedGame : null);

          const owner = sessionOwner.current.get(id);
          sessionOwner.current.delete(id);
          const alreadyNotified = realtimeTrophiesNotifiedRef.current[id] ?? 0;
          delete realtimeTrophiesNotifiedRef.current[id];
          const prevUnlocked = initialUnlockedRef.current[id];
          delete initialUnlockedRef.current[id];
          const session = owner && {
            game: id, title: owner.title || id, start: owner.start, end: Date.now(),
            ...sessionTrophies(prevUnlocked, alreadyNotified),
          };
          if (owner && session) {
            recordSession(owner.profile, session);
            const image = trackedItem?.image;
            setSession({ ...session, profile: owner.profile, cover: typeof image === 'string' ? { uri: image } : image });
          }
          if (trackedItem) {
            const currentMinutes = Number(trackedItem.playtimeMinutes ?? trackedItem.playtime_forever ?? 0);
            const updatedMinutes = currentMinutes + elapsedMinutes;
            sessionPlaytimeRef.current[id] = updatedMinutes;
            syncGamePlaytime(id, updatedMinutes);

            // Comprobar si se desbloquearon nuevos logros al cerrar el juego
            const appId = extractTrophySteamAppId(trackedItem);
            const steamId = activeUser?.settings?.steamId;
            const apiKey = activeUser?.settings?.steamApiKey || process.env.EXPO_PUBLIC_STEAM_API_KEY || 'B1F361EA3C07B455DC8B0D06ED179B00';

            const handleNewAchievements = async (summary: any) => {
              if (summary && typeof summary.unlocked === 'number') {
                if (owner && session) {
                  const stats = sessionTrophies(prevUnlocked, alreadyNotified, summary, session.start);
                  updateSessionTrophies(owner.profile, { ...session, ...stats });
                  setSession(current => current?.profile === owner.profile && current.start === session.start && current.game === id
                    ? { ...current, ...stats } : current);
                }
                const newUnlocked = summary.unlocked;
                if (typeof prevUnlocked === 'number' && newUnlocked > prevUnlocked) {
                  const diff = newUnlocked - prevUnlocked;
                  // Descuentar los trofeos ya notificados en tiempo real
                  // para no duplicar el popup al volver al launcher.
                  const pendingDiff = diff - alreadyNotified;

                  if (pendingDiff > 0) {
                    // Mostrar popup PS5 por cada logro nuevo no notificado a�n.
                    // Usamos los datos completos del summary (con icon, rarity, etc.).
                    const newlyUnlocked = (summary.achievements || [])
                      .filter((a: any) => a.achieved)
                      .sort((a: any, b: any) => (b.unlockTime ?? 0) - (a.unlockTime ?? 0))
                      .slice(0, pendingDiff);

                    const gameInfo = { id, title: trackedItem.title, image: trackedItem.image };

                    for (const ach of newlyUnlocked) {
                      if (Platform.OS === 'web' && (window as any).electronAPI?.showTrophyNotification) {
                        try {
                          await (window as any).electronAPI.showTrophyNotification(ach, gameInfo);
                        } catch (err) {
                          console.warn('[Trophy] Error mostrando notificaci�n desktop:', err);
                        }
                      }
                      soundService.playNotification?.();
                      const achTitle = ach.name || 'Logro desbloqueado';
                      const gameTitle = trackedItem.title ? ` � ${trackedItem.title}` : '';
                      const desc = ach.description ? `\n${ach.description}` : '';
                      toastService.show(`?? ${achTitle}${gameTitle}${desc}`, {
                        duration: 6000,
                        source: 'trophies',
                        icon: ach.icon ? { uri: ach.icon } : undefined,
                        coverImage: ach.icon
                          ? { uri: ach.icon }
                          : (trackedItem.image ? (typeof trackedItem.image === 'string' ? { uri: trackedItem.image } : trackedItem.image) : undefined),
                        saveToHistory: true,
                      });
                    }
                  }
                }
                // Sincronizar trofeos locales a la cuenta online para refrescar widgets y perfil
                if (steamId) {
                  const allGames = [...(games || []), ...(steamGames || [])];
                  syncLocalTrophiesToOnline(allGames as any, { apiKey, steamId }).catch(() => { });
                }
              }
            };

            if (appId && steamId) {
              fetchSteamGameAchievements(apiKey, steamId, appId, true /* forceRefresh */)
                .then(handleNewAchievements)
                .catch(() => { });
            } else if (appId) {
              fetchAwGameAchievements(appId, 'local', 'english', apiKey)
                .then(handleNewAchievements)
                .catch(() => { });
            } else if (trackedItem.path && trackedItem.path.endsWith('.exe')) {
              fetchPcGameAchievements(trackedItem.path, apiKey)
                .then(handleNewAchievements)
                .catch(() => { });
            }
          } else {
            console.warn('[Playtime] No se encontr� el item para actualizar tiempo jugado:', id);
          }

          delete launchStartTimeRef.current[id];
        }

        soundService.playBackground();
        setIsLaunching(false);
        setBackgroundedGame(null);
        setLaunchingItem(null);
        launchFadeToBlack.value = 0;
        // Higiene al volver: ning�n modal ni flag debe atrapar el teclado.
        setDetailVisible(false);
        libraryGridRef.current?.closeDetail();
        setIsLibraryDetailVisible(false);
        loadApps();
      });
      return () => {
        (window as any).electronAPI?.removeGameClosedListener?.();
      };
    }
  }, [games, steamGames, epicGames, xboxGames, lastPlayedGame]);

  const handleAppPress = (index: number, item: ConsoleItem) => {
    setFocusArea('main_carousel');
    setActiveIndex(index);
    setFocusIndex(index);
    if (activeIndex === index) {
      if (item.id === 'more_library' || item.id === '1' || item.id === '5') return;
      if (item.isFolder || item.isGrid) { setFavoritesVisible(true); return; }
      if (item.isLastPlayed) {
        if (lastPlayedGame && lastPlayedGame.id !== '1' && lastPlayedGame.id !== '5') {
          handleLaunchApp(lastPlayedGame);
        } else {
          toastService.show('toast.noGameLaunched');
        }
        return;
      }
      if (!item.isGrid) { handleLaunchApp(item); }
    }
  };

  const handleApplyHomeBg = (uri: string) => {
    setVisualTheme('none');
    setHomeBackground({ uri });
    localStorage.setItem('home_background', uri);
    if (slideshowAlbumName) {
      setSlideshowAlbumName(null);
      setSlideshowImages([]);
      setCurrentSlideIndex(0);
      localStorage.removeItem('slideshow_album');
      localStorage.setItem('slideshow_duration', slideshowDuration);
      localStorage.setItem('slideshow_transition', slideshowTransition);
    }
  };

  const handleSelectWallpaperFolder = async () => {
    if (Platform.OS === 'web' && (window as any).electronAPI?.selectCaptureFolder) {
      const folderPath = await (window as any).electronAPI.selectCaptureFolder();
      if (folderPath) {
        updateUser({ settings: { ...activeUser?.settings, wallpaperPath: folderPath } as any });
      }
    }
  };

  const handleSelectRpcs3Folder = async () => {
    if (Platform.OS === 'web' && (window as any).electronAPI?.selectCaptureFolder) {
      const folderPath = await (window as any).electronAPI.selectCaptureFolder();
      if (folderPath) {
        updateUser({ settings: { ...activeUser?.settings, rpcs3Path: folderPath } as any });
      }
    }
  };

  const handleSelectCaptureFolder = async () => {
    if (Platform.OS === 'web' && (window as any).electronAPI && typeof (window as any).electronAPI.selectCaptureFolder === 'function') {
      const folderPath = await (window as any).electronAPI.selectCaptureFolder();
      if (folderPath) {
        updateUser({ settings: { ...activeUser?.settings, capturePath: folderPath } as any });
      }
    }
  };

  const handleSelectAvatarFolder = async () => {
    if (Platform.OS === 'web' && (window as any).electronAPI?.selectCaptureFolder) {
      const folderPath = await (window as any).electronAPI.selectCaptureFolder();
      if (folderPath) {
        updateUser({ settings: { ...activeUser?.settings, avatarPath: folderPath } as any });
      }
    }
  };

  const handleApplyAvatar = (uri: string) => {
    updateUser({
      avatar: uri,
      avatarBase64: uri,
      settings: { ...activeUser?.settings, useSteamAvatar: false } as any,
    });
  };

  const fetchSteamAvatar = async (apiKey: string, steamId: string) => {
    try {
      const res = await fetch(`https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/?key=${apiKey}&steamids=${steamId}`);
      if (res.ok) {
        const data = await res.json();
        if (data.response?.players?.length > 0) {
          const avatarUrl = data.response.players[0].avatarfull;
          updateUser({ steamAvatarUrl: avatarUrl });
          return avatarUrl;
        }
      }
    } catch (err) {
      console.error('Error fetching Steam avatar:', err);
    }
    return null;
  };

  const handleToggleSteamAvatar = async () => {
    const isCurrentlyUsingSteam = !!activeUser?.settings?.useSteamAvatar;
    const newSettings = { ...activeUser?.settings, useSteamAvatar: !isCurrentlyUsingSteam };
    updateUser({ settings: newSettings as any });

    let avatarUrl = activeUser?.steamAvatarUrl;
    const GLOBAL_STEAM_API_KEY = process.env.EXPO_PUBLIC_STEAM_API_KEY || 'TU_API_KEY_AQUI';
    if (!isCurrentlyUsingSteam && activeUser?.settings?.steamId) {
      avatarUrl = (await fetchSteamAvatar(GLOBAL_STEAM_API_KEY, activeUser.settings.steamId)) || avatarUrl;
    }
    // Si se activ�, intentar subirla a la cuenta online (URL http visible).
    if (!isCurrentlyUsingSteam) {
      syncProfileMediaToOnline({ ...activeUser, steamAvatarUrl: avatarUrl, settings: newSettings } as any).catch(() => { });
    }
  };

  const handleTogglePin = async () => {
    const item = contextMenuSource === 'library' ? contextMenuTargetItem : currentData[activeIndex];
    if (!item) return;
    const newPinned = !item.isPinned;

    // El �tem enfocado puede venir de `games` (manuales) o de `steamGames`/`epicGames`/`xboxGames`
    if (isSteamTrackedGame(item)) {
      setSteamGames(prev => prev.map(g => g.id === item.id ? { ...g, isPinned: newPinned } : g));
    } else if (item.id?.toString().startsWith('epic_')) {
      setEpicGames(prev => prev.map(g => g.id === item.id ? { ...g, isPinned: newPinned } : g));
    } else if (item.id?.toString().startsWith('xbox_')) {
      setXboxGames(prev => prev.map(g => g.id === item.id ? { ...g, isPinned: newPinned } : g));
    } else {
      setGames(prev => prev.map(g => g.id === item.id ? { ...g, isPinned: newPinned } : g));
    }

    if (Platform.OS === 'web' && (window as any).electronAPI?.updateApp) {
      await (window as any).electronAPI.updateApp({ id: item.id, isPinned: newPinned });
    }
    soundService.playNavigation();
  };

  const handleToggleFavorite = async () => {
    const item = contextMenuSource === 'library' ? contextMenuTargetItem : currentData[activeIndex];
    if (!item) return;
    const newFav = !item.isFavorite;

    if (isSteamTrackedGame(item)) {
      // Steam: la fuente de verdad es `steamGames` + su cach? en localStorage.
      // Hay que persistirla, o el favorito se pierde al recargar/cambiar de usuario.
      setSteamGames(prev => {
        const updated = prev.map(g => g.id === item.id ? { ...g, isFavorite: newFav } : g);
        steamGamesRef.current = updated;
        const steamId = activeUser?.settings?.steamId;
        if (steamId) {
          try { localStorage.setItem(`steam_games_${steamId}`, JSON.stringify(updated)); } catch (e) { /* noop */ }
        }
        return updated;
      });
      // Si el usuario edit? este juego, existe un registro en `games` que pisa
      // a `steamGames` en `displayedLibraryGames`: mantenerlo sincronizado.
      setGames(prev => prev.map(g => g.id === item.id ? { ...g, isFavorite: newFav } : g));
    } else if (item.id?.toString().startsWith('epic_')) {
      setEpicGames(prev => {
        const updated = prev.map(g => g.id === item.id ? { ...g, isFavorite: newFav } : g);
        epicGamesRef.current = updated;
        try { localStorage.setItem('epic_games_cache', JSON.stringify(updated)); } catch { /* noop */ }
        return updated;
      });
      setGames(prev => prev.map(g => g.id === item.id ? { ...g, isFavorite: newFav } : g));
    } else if (item.id?.toString().startsWith('xbox_')) {
      setXboxGames(prev => {
        const updated = prev.map(g => g.id === item.id ? { ...g, isFavorite: newFav } : g);
        xboxGamesRef.current = updated;
        return updated;
      });
      setGames(prev => prev.map(g => g.id === item.id ? { ...g, isFavorite: newFav } : g));
    } else {
      setGames(prev => prev.map(g => g.id === item.id ? { ...g, isFavorite: newFav } : g));
    }

    if (contextMenuTargetItem && contextMenuTargetItem.id === item.id) {
      setContextMenuTargetItem(prev => (prev ? { ...prev, isFavorite: newFav } : prev));
    }

    // Para Steam/Xbox evitamos crear registros "fantasma"; para Epic persistimos si ya existe en DB.
    const isSteamOrXboxId = item.id?.toString().startsWith('steam_') || item.id?.toString().startsWith('xbox_');
    if (!isSteamOrXboxId && Platform.OS === 'web' && (window as any).electronAPI?.updateApp) {
      await (window as any).electronAPI.updateApp({ id: item.id, isFavorite: newFav });
    }
    soundService.playNavigation();
  };

  // Actualizar refs de callbacks para useFocusNavigation (rompe la dependencia circular)
  _handleLaunchAppRef.current = handleLaunchApp;
  _openContextMenuRef.current = openContextMenu;
  _openLibraryContextMenuRef.current = openLibraryContextMenu;
  _handleContextMenuActionRef.current = handleContextMenuAction;
  _handleProfileMenuActionRef.current = handleProfileMenuAction;
  _handleSystemNavActionRef.current = handleSystemNavAction;
  _handleToggleFavoriteRef.current = handleToggleFavorite;
  _handleTogglePinRef.current = handleTogglePin;

  // Background del StoreFrontPanel: se computa sincr�nicamente para evitar parpadeos
  const storeFocusedBackground = useMemo(() => {
    if (currentData[activeIndex]?.id !== '5') return null;
    let focused: StoreOffer | undefined;
    if (gamePanelFocusIndex < 10) {
      focused = storeDeals[gamePanelFocusIndex];
    } else if (gamePanelFocusIndex >= 10 && gamePanelFocusIndex < 20) {
      focused = storeUpcoming[gamePanelFocusIndex - 10];
    }
    const focusedSteamAppId = extractSteamAppId(focused);
    return (
      focused?.backgroundImage ||
      (focusedSteamAppId
        ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${focusedSteamAppId}/library_hero.jpg`
        : null) ||
      storeOffers[0]?.backgroundImage ||
      null
    );
  }, [gamePanelFocusIndex, currentData, activeIndex, storeOffers]);

  const activeCard = currentData[activeIndex];
  const isLastPlayedCard = activeCard?.isLastPlayed || activeCard?.id === 'last_played';
  const lastPlayedAppId = lastPlayedGame ? getSteamAppId(lastPlayedGame as any) : null;
  const lastPlayedBg = lastPlayedGame
    ? (lastPlayedGame.backgroundImage ||
      (lastPlayedAppId ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${lastPlayedAppId}/library_hero.jpg` : null) ||
      lastPlayedGame.image ||
      require('@/assets/images/FondoDefault2.jpg'))
    : require('@/assets/images/FondoDefault2.jpg');

  const regularCardAppId = activeCard ? getSteamAppId(activeCard as any) : null;
  const regularCardBg = activeCard?.backgroundImage ||
    (regularCardAppId ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${regularCardAppId}/library_hero.jpg` : null) ||
    activeCard?.image ||
    require('@/assets/images/FondoDefault2.jpg');

  const isWelcomeCard = currentRenderedTab === 'Games' && activeCard?.id === '1';
  const isThemeActiveForCurrentCard = visualTheme && (!visualThemeOnlyHome || isWelcomeCard);

  const currentBg = (isThemeActiveForCurrentCard && currentRenderedTab === 'Games' && activeCard?.id !== '5')
    ? visualTheme.background
    : ((currentRenderedTab === 'Games' && activeCard?.id === '1')
      ? (homeBackground || require('@/assets/images/FondoDefault2.jpg'))
      : (activeCard?.id === '5' && storeFocusedBackground
        ? storeFocusedBackground
        : (isLastPlayedCard ? lastPlayedBg : regularCardBg)));
  const currentBackgroundVideo =
    isThemeActiveForCurrentCard
      ? null
      : (currentRenderedTab === 'Games' && activeCard?.id === '5'
        ? activeCard?.backgroundVideo
        : null);

  const slideshowActive = !isThemeActiveForCurrentCard && slideshowImages.length > 0 && (isWelcomeCard || isPresentationMode);

  // "Sobre los widgets" desactivado: en la tarjeta de bienvenida el personaje se recorta a la zona del carrusel.
  const clipForegroundToCarousel = !foregroundOverWidgets && isWelcomeCard;

  // Mide d�nde empieza el carrusel en pantalla. Se hace en reposo (sin transform/colapso de por medio).
  useEffect(() => {
    if (!clipForegroundToCarousel || !visualTheme?.foreground) return;
    if (focusArea === 'game_panel' || focusArea === 'welcome_widgets' || focusArea === 'welcome_toolbar') return;
    const timer = setTimeout(() => {
      const node = carouselSectionRef.current;
      if (!node) return;
      const apply = (top: number) => {
        if (Number.isFinite(top)) setCarouselClipBottom(Math.round(top + CARD_SIZE + 80));
      };
      if (Platform.OS === 'web' && typeof node.getBoundingClientRect === 'function') {
        apply(node.getBoundingClientRect().top);
      } else if (typeof node.measureInWindow === 'function') {
        node.measureInWindow((_x: number, y: number) => apply(y));
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [clipForegroundToCarousel, visualTheme?.foreground, focusArea, activeIndex, windowWidth, windowHeight, CARD_SIZE]);

  const showThemeForeground =
    !!visualTheme?.foreground &&
    (!visualThemeOnlyHome || isWelcomeCard) &&
    currentRenderedTab === 'Games' &&
    currentData[activeIndex]?.id !== '5' &&
    !isSettingsVisible &&
    !isLibraryFocused &&
    !isPresentationMode &&
    !isLaunching &&
    !isSearchVisible &&
    !isDetailVisible &&
    !slideshowActive &&
    // Al bajar a las secciones inferiores del GameInfoPanel (trofeos, capturas, noticias) el personaje se oculta.
    focusArea !== 'game_panel' &&
    focusArea !== 'welcome_widgets' &&
    focusArea !== 'welcome_toolbar';

  const launcherSettled = useLauncherSettled();
  // Reproduce openHome.mp3 cuando el carrusel se revela y el JS se estabiliza.
  // Cubre tanto el arranque inicial como los cambios de perfil (el componente
  // se remonta al cambiar de usuario, asi que launcherSettled vuelve false->true).
  useEffect(() => {
    if (!launcherSettled) return;
    soundService.playStartHome();
  }, [launcherSettled]);

  // Get the active item info for the bottom panel
  const activeItem = currentData[activeIndex];
  const activeItemForDownload = activeItem?.isLastPlayed ? lastPlayedGame : activeItem;
  const activeItemAppId = activeItemForDownload ? getSteamAppId(activeItemForDownload as any) : null;
  const activeDownload = activeItemAppId ? downloadsByAppId.get(activeItemAppId) ?? null : null;
  const activeEpicInstall = (() => {
    if (!activeItemForDownload) return null;
    const item = activeItemForDownload as any;
    if (item.appName) {
      const found = downloadsByAppName.get(item.appName);
      if (found !== undefined) return found;
    }
    // Fallback: try stripping the 'epic_' prefix from the item id
    const idStr = String(item.id || '');
    if (idStr.startsWith('epic_')) {
      const bare = idStr.slice(5);
      const found = downloadsByAppName.get(bare);
      if (found !== undefined) return found;
    }
    return null;
  })();
  const displayTitle = activeItem?.isLastPlayed ? (lastPlayedGame ? lastPlayedGame.title : '�ltimo Jugado') : activeItem?.title;
  const displayLogo = activeItem?.isLastPlayed ? lastPlayedGame?.logo : activeItem?.logo;
  const displayDesc = activeItem?.isLastPlayed ? (lastPlayedGame?.description || '') : (activeItem?.description || '');
  const canPlay = activeItem && !activeItem.isFolder && !activeItem.isGrid && activeItem.id !== '1' && activeItem.id !== 'more_library';
  const isSpotify =
    activeItem?.title?.toLowerCase()?.includes('spotify');

  const buttonLabel = getGameActionLabel(activeItem, installedSteamAppIds, {
    play: t('action.play'),
    playMedia: t('action.playMedia'),
    assignPath: t('action.assignPath'),
    download: t('action.download'),
    notInstalled: t('action.notInstalled'),
  });

  const collapseAnim = useDerivedValue(() => {
    return Math.max(gamePanelFocusAnim.value, welcomeWidgetsFocusAnim.value);
  });

  const activeCardReady = useSharedValue(false);

  useEffect(() => {
    activeCardReady.value = false;
  }, [activeIndex, carouselKey]);

  const startX = useSharedValue(140);
  const startY = useSharedValue(187);
  const startW = useSharedValue(180);
  const startH = useSharedValue(180);
  const cardMounted = useSharedValue(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      cardMounted.value = true;
    }, 100);

    return () => clearTimeout(timer);
  }, [activeIndex, currentRenderedTab]);

  useDerivedValue(() => {
    if (collapseAnim.value !== 0 || !activeCardReady.value) {
      return;
    }

    const measurement = measure(activeCardRef);

    if (
      measurement &&
      measurement.width > 0 &&
      measurement.height > 0
    ) {
      startX.value = measurement.pageX;
      startY.value = measurement.pageY;
      startW.value = measurement.width;
      startH.value = measurement.height;
    }
  });

  const getTransitionImageSource = () => {
    if (focusArea === 'library_grid') {
      return require('@/assets/images/Libreria.jpeg');
    }
    if (focusArea === 'welcome_widgets') {
      return currentData[activeIndex]?.image;
    }
    if (!activeItem) return null;
    if (activeItem.id === 'more_library') {
      return require('@/assets/images/Libreria.jpeg');
    }
    if (activeItem.isLastPlayed) {
      return lastPlayedGame?.image ?? activeItem.image;
    }
    return activeItem.image;
  };

  const floatingImageStyle = useAnimatedStyle(() => {
    const c = collapseAnim.value;

    const width = interpolate(c, [0, 1], [startW.value, 60]);
    const height = interpolate(c, [0, 1], [startH.value, 60]);
    const left = interpolate(c, [0, 1], [startX.value, 50]);
    const top = interpolate(c, [0, 1], [startY.value, 40]);
    const borderRadius = interpolate(c, [0, 1], [30, 8]);

    const opacity = c;

    return {
      position: 'absolute',
      left,
      top,
      width,
      height,
      borderRadius,
      opacity,
      zIndex: 9999,
      pointerEvents: 'none',
      overflow: 'hidden',
    };
  });



  const welcomeWidgets = (
    <WelcomeWidgets
      ref={welcomeWidgetsRef}
      notices={notices}
      focusArea={focusArea}
      focusIndex={focusIndex}
      setFocusArea={setFocusArea}
      setFocusIndex={setFocusIndex}
      setHomeBgModalVisible={setHomeBgModalVisible}
      setAddModalVisible={setAddModalVisible}
      setRandomSelectorVisible={setRandomSelectorVisible}
      gamepadInfo={gamepadInfo}
      storageInfo={storageInfo}
      lastPlayedGame={lastPlayedGame}
      activeUser={activeUser}
      handleLaunchApp={handleLaunchApp}
      windowWidth={windowWidth}
      windowHeight={windowHeight}
      columns={widgetColumns}
      onMoveTo={previewWidgetMove}
      widgetSizes={widgetSizes}
      isMoveMode={isWidgetMoveMode}
      movingWidgetId={movingWidgetId}
      editingWidgetId={editingWidgetId}
      editingSlot={editingWidgetId ? widgetOrder.indexOf(editingWidgetId) : -1}
      storeSource={(activeUser?.settings?.storeSource as StoreSource) || 'ps5'}
      externalStoreOffers={storeOffers}
      onOpenTrophies={() => setTrophiesVisible(true)}
    />
  );

  return (
    <SafeAreaView style={styles.container}>
      <style>{'@media (prefers-reduced-motion: reduce) { :root { --wps5-panel-time: 0ms; } }'}</style>
      <View
        style={[
          StyleSheet.absoluteFill,
          {
            zIndex: 0,
            elevation: 0,
          },
        ]}
      >

        {/* VIDEO DE FONDO */}
        {currentBackgroundVideo ? (
          <BackgroundVideo
            source={currentBackgroundVideo}
            style={StyleSheet.absoluteFillObject}
            resizeMode="cover"
            shouldPlay
            isLooping
            muted
          />
        ) : showTrailer && currentData[activeIndex]?.youtubeId ? (

          <View style={{ width: windowWidth, height: windowHeight, overflow: 'hidden' }}>
            <YoutubePlayer
              height={windowHeight}
              width={windowWidth}
              play={true}
              videoId={currentData[activeIndex].youtubeId!}
              mute={true}
            />
          </View>

        ) : (
          <CarouselBackground
            source={currentBg}
            index={activeIndex}
            inverted={activeUser?.settings?.invertTransitionDirection === true}
          />
        )}
      </View>

      {/* === SLIDESHOW: POR ENCIMA DEL BACKGROUND ORIGINAL === */}
      {slideshowActive && (
        <View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              zIndex: 0,
              elevation: 0,
            },
          ]}
        >
          <SlideshowOverlay
            images={slideshowImages}
            currentIndex={currentSlideIndex}
            transition={slideshowTransition}
            windowWidth={windowWidth}
            windowHeight={windowHeight}
          />
        </View>
      )}

      {/* === GRADIENT OVERLAY (PS5 style: dark on left, transparent on right) === */}
      <View style={[styles.gradientOverlay, isThemeActiveForCurrentCard && { opacity: 0.28 }]} pointerEvents="none" />
      <View style={[styles.gradientOverlayTop, isThemeActiveForCurrentCard && { opacity: 0.45 }]} pointerEvents="none" />

      {/* === BOTTOM-TO-TOP GRADIENT � visible when welcome_widgets is focused === */}
      {Platform.OS === 'web' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'linear-gradient(to top, rgba(0, 0, 0, 1) 10%, rgba(0,0,0,0.55) 50%, rgba(0,0,0,0.15) 100%)',
            opacity: !isWidgetMoveMode && (focusArea === 'welcome_widgets' || focusArea === 'welcome_toolbar') ? 1 : 0,
            transition: 'opacity 350ms cubic-bezier(0.22, 1, 0.36, 1)',
            pointerEvents: 'none',
            zIndex: 2,
          }}
        />
      )}

      {/* DARK OVERLAY � se oscurece al enfocar cards, capturas y noticias */}
      {Platform.OS === 'web' && (
        <View style={[{
          position: 'absolute', inset: 0, zIndex: 1,
          backgroundColor: '#000',
          pointerEvents: 'none',
        } as any, darkOverlayStyle]} />
      )}

      {/* === CONTEXT MENU BACKGROUND DIM === */}
      {Platform.OS === 'web' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0,0,0,0.55)',
            opacity: isContextMenuOpen ? 1 : 0,
            transition: 'opacity 280ms cubic-bezier(0.22, 1, 0.36, 1)',
            pointerEvents: isContextMenuOpen ? 'auto' : 'none',
            zIndex: 9990,
          }}
          onClick={() => setIsContextMenuOpen(false)}
        />
      )}

      {/* Absolutely positioned context menu rendered at root level */}
      <MenuPresence>
      {isContextMenuOpen && (
        <View
          style={{
            position: 'absolute',
            pointerEvents: 'auto',
            left: contextMenuCoords.left,
            top: contextMenuCoords.top,
            zIndex: 9999,
          }}
        >
          <GameContextMenu
            focusedIndex={contextMenuFocusIndex}
            onPressItem={handleContextMenuAction}
            isPinned={(() => {
              if (contextMenuSource === 'carousel') return !!currentData[activeIndex]?.isPinned;
              const id = contextMenuTargetItem?.id;
              if (!id) return false;
              return !!(
                steamGames.find(g => g.id === id) ??
                epicGames.find(g => g.id === id) ??
                xboxGames.find(g => g.id === id) ??
                games.find(g => g.id === id)
              )?.isPinned;
            })()}
            onTogglePin={handleTogglePin}
            isFavorite={(() => {
              if (contextMenuSource === 'carousel') return !!currentData[activeIndex]?.isFavorite;
              const id = contextMenuTargetItem?.id;
              if (!id) return false;
              return !!(
                steamGames.find(g => g.id === id) ??
                epicGames.find(g => g.id === id) ??
                xboxGames.find(g => g.id === id) ??
                games.find(g => g.id === id)
              )?.isFavorite;
            })()}
            onToggleFavorite={handleToggleFavorite}
            mode={contextMenuSource === 'library' ? 'library' : 'carousel'}
            leftOffset={contextMenuSource === 'library' ? 0 : undefined}
            isEpicInstalled={isEpicGame(contextMenuTargetItem) && isEpicGameInstalled(contextMenuTargetItem)}
            submenuMode={contextMenuSubmenuMode}
            collections={collections}
            onAddToCollection={(collectionId) => {
              addGameToCollection(collectionId, contextMenuTargetItem?.id ?? '');
              setIsContextMenuOpen(false);
              setContextMenuSubmenuMode(null);
            }}
            onCreateCollection={() => {
              setContextMenuSubmenuMode('create');
              setIsCollectionKeyboardVisible(true);
            }}
            onBackFromSubmenu={() => {
              setContextMenuSubmenuMode(null);
            }}
            submenuFocusIndex={contextMenuSubmenuFocusIndex}
            newCollectionName={newCollectionName}
          />
        </View>
      )}

      </MenuPresence>

      {/* === HOME UI ELEMENTS WRAPPER (Contracts subtly on view transition, backgrounds stay fixed) === */}
      <Animated.View
        style={[
          styles.homeElementsContainer,
          (isWidgetEditOpen || isWidgetMoveMode) && { display: 'none' },
          homeElementsAnimatedStyle,
        ]}
        pointerEvents={isAnyFullViewOpen ? 'none' : 'auto'}
      >
        {/* MINI HEADER FOR GAME PANEL FOCUS */}
        <View style={[styles.miniHeader, topBarMiniStyle]} pointerEvents="none">
          {focusArea === 'library_grid' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Image source={require('@/assets/images/Libreria.jpeg')} style={{ width: 60, height: 60, borderRadius: 8, marginRight: 12, opacity: 0 }} />
              <Text style={{ color: '#FFF', fontSize: 25, fontWeight: '200', textShadow: '0px 0px 4px rgba(0,0,0,0.5)' }}>{t('library.title')}</Text>
            </View>
          ) : (focusArea === 'welcome_widgets' || focusArea === 'welcome_toolbar') ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Image source={currentData[activeIndex]?.image} style={{ width: 60, height: 60, borderRadius: 8, marginRight: 12, opacity: 0 }} contentFit="cover" />
              <Text style={{ color: '#FFF', fontSize: 25, fontWeight: '200', textShadow: '0px 0px 4px rgba(0,0,0,0.5)' }}>{t('home.welcome')}</Text>
            </View>
          ) : (canPlay && activeItem && (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Image source={activeItem.isLastPlayed ? (lastPlayedGame?.image ?? activeItem.image) : activeItem.image} style={{ width: 60, height: 60, borderRadius: 8, marginRight: 12, opacity: 0 }} />
              <Text style={{ color: '#FFF', fontSize: 25, fontWeight: '200', textShadow: '0px 0px 4px rgba(0,0,0,0.5)' }}>{displayTitle}</Text>
            </View>
          ))}
        </View>

        {/* MINI TOOLBAR � visible when welcome widgets are focused (PS5 style) */}
        <View style={[styles.miniHeaderToolbar, { top: 138 * homeScale, right: 222 * homeScale }, topBarMiniStyle]}>
          {focusArea === 'welcome_widgets' || focusArea === 'welcome_toolbar' ? (
            <View style={[styles.miniToolbarRow, { transform: [{ scale: homeScale }] }]}>
              {[
                { id: 'edit', icon: 'create-outline' as const, type: 'ion' as const },
                { id: 'grid', icon: require('@/assets/images/gamesGrid2.png'), type: 'img' as const },
                { id: 'background', icon: require('@/assets/images/cambioFondo.png'), type: 'img' as const },
                { id: 'settings', icon: require('@/assets/images/settings.png'), type: 'img' as const },
              ].map((item, idx) => (
                <RadarFocusWrapper
                  key={item.id}
                  id={`wtoolbar-${item.id}`}
                  isFocused={focusArea === 'welcome_toolbar' && toolbarFocusIndex === idx}
                  size={52}
                  innerSize={40}
                  borderRadius="50%"
                >
                  <TouchableOpacity
                    style={[
                      styles.headerIconBtn,
                      focusArea === 'welcome_toolbar' && toolbarFocusIndex === idx && styles.headerIconBtnFocused,
                    ]}
                    activeOpacity={0.7}
                    onPress={() => {
                      setFocusArea('welcome_toolbar');
                      setToolbarFocusIndex(idx);
                      if (idx === 0) {
                        setIsWidgetEditOpen(prev => !prev);
                        setWidgetEditFocusIndex(0);
                      } else if (idx === 2) setHomeBgModalVisible(true);
                      else if (idx === 3) openWelcomeSettings();
                    }}
                  >
                    {item.type === 'ion' ? (
                      <Ionicons
                        name={item.icon}
                        size={30}
                        color={focusArea === 'welcome_toolbar' && toolbarFocusIndex === idx ? '#000' : '#FFF'}
                      />
                    ) : (
                      <Image
                        source={item.icon}
                        contentFit="contain" style={{ width: 30, height: 30 }}
                        tintColor={focusArea === 'welcome_toolbar' && toolbarFocusIndex === idx ? '#000' : '#FFF'}
                      />
                    )}
                  </TouchableOpacity>
                </RadarFocusWrapper>
              ))}
            </View>
          ) : null}
        </View>

        {/* === HEADER (PS5 style) � fixed on top === */}
        <View style={[styles.header, headerStyle, { paddingHorizontal: windowWidth * 0.043 }]}>
          {/* Left: Navigation Tabs */}
          <View style={[styles.headerLeft, { transformOrigin: 'left center', transform: [{ scale: homeScale }] }]}>
            {/* <ControlPrompt btn="L" label="" inputMode={inputMode} /> */}
            {TABS.map((tab, idx) => (
              <View key={tab.id} style={styles.tabTouchable}>
                {focusArea === 'header_tabs' && focusIndex === idx && <AnimatedSpinningBorderTabs size={100} />}
                <TouchableOpacity
                  id={`tab-${tab.id.toLowerCase()}`}
                  onPress={(e) => {
                    (e.currentTarget as any)?.blur?.();
                    setActiveTab(tab.id);
                    const targetIdx = tab.id === 'Games' ? 1 : 0;
                    setActiveIndex(targetIdx);
                    setFocusArea('main_carousel');
                  }}
                  activeOpacity={0.7}
                >
                  <Text style={[
                    styles.navItem,
                    activeTab === tab.id && styles.navItemActive,
                    (focusArea === 'header_tabs' && focusIndex === idx) && styles.tabFocused
                  ]}>
                    {t(tab.labelKey)}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}
            {/* <ControlPrompt btn="R" label="" inputMode={inputMode} /> */}
          </View>

          {/* Right: Icons + Avatar + Clock */}
          <View style={[styles.headerRight, { transformOrigin: 'right center', transform: [{ scale: homeScale }] }]}>

            {/* Search Icon � RadarFocusWrapper */}
            <RadarFocusWrapper id="hdr-search" isFocused={focusArea === 'header_avatar' && focusIndex === 0} size={52} innerSize={40} borderRadius="50%">
              <TouchableOpacity
                style={[styles.headerIconBtn, focusArea === 'header_avatar' && focusIndex === 0 && styles.headerIconBtnFocused]}
                activeOpacity={0.7}
                onPress={() => { setFocusArea('header_avatar'); setFocusIndex(0); openSearch(); }}
              >
                {/* <Ionicons name="search" size={22} color="rgba(255,255,255,0.85)" /> */}
                <Image
                  source={require('@/assets/images/PS5_SearchIcon.png')}
                  contentFit="contain"
                  style={{
                    width: 32,
                    height: 32,
                  }}
                  tintColor={
                    focusArea === 'header_avatar' && focusIndex === 0
                      ? '#000'
                      : '#FFF'
                  }
                />
              </TouchableOpacity>
            </RadarFocusWrapper>

            {/* Settings Icon � RadarFocusWrapper */}
            <RadarFocusWrapper id="hdr-settings" isFocused={focusArea === 'header_avatar' && focusIndex === 1} size={52} innerSize={40} borderRadius="50%">
              <TouchableOpacity
                style={[styles.headerIconBtn, focusArea === 'header_avatar' && focusIndex === 1 && styles.headerIconBtnFocused]}
                activeOpacity={0.7}
                onPress={() => { setUserModalVisible(false); openSettings(); }}
              >
                {/* <Ionicons name="settings-sharp" size={30} color="#fff" /> */}
                <Image
                  source={require('@/assets/images/settings.png')}
                  contentFit="contain"
                  style={{
                    width: 32,
                    height: 32,
                  }}
                  tintColor={
                    focusArea === 'header_avatar' && focusIndex === 1
                      ? '#000'
                      : '#FFF'
                  }
                />
              </TouchableOpacity>
            </RadarFocusWrapper>

            {/* Avatar / Profile � RadarFocusWrapper */}
            <View style={{ position: 'relative' }}>
              <RadarFocusWrapper id="hdr-avatar" isFocused={focusArea === 'header_avatar' && focusIndex === 2} size={52} innerSize={48} borderRadius="50%">
                <TouchableOpacity
                  id="avatar-btn"
                  onPress={() => {
                    setIsProfileMenuOpen(true);
                    setProfileMenuFocusIndex(0);
                    soundService.playNavigation();
                  }}
                  style={[styles.avatarContainer, { width: 48, height: 48, borderRadius: 24 }]}
                  activeOpacity={0.75}
                >
                  {activeUser?.avatar ? (
                    <Image
                      source={{ uri: (activeUser?.settings?.useSteamAvatar && activeUser?.steamAvatarUrl) ? activeUser.steamAvatarUrl : ((activeUser as any).avatarBase64 || activeUser.avatar) }}
                      style={styles.avatar}
                      contentFit="cover"
                    />
                  ) : (
                    <View style={styles.defaultAvatarHeader}>
                      {/* <Ionicons name="person" size={18} color="#FFF" /> */}
                      <Image
                        source={require('@/assets/images/ProfilePicture.png')}
                        contentFit="contain"
                        style={{
                          width: 35,
                          height: 35,
                        }}
                      />
                    </View>
                  )}
                </TouchableOpacity>
              </RadarFocusWrapper>
              {/* Status dot � posicionado sobre la esquina inferior-derecha del avatar (36px), dentro del wrapper de 52px, offset = (52-36)/2 = 8px */}
              <View style={[
                styles.activeStatusDot,
                { backgroundColor: isOnline ? '#4CD964' : '#8E8E93', bottom: 2, right: 2 }
              ]} />
            </View>

            <ClockText clock24={activeUser?.settings?.clock24} style={styles.timeText2} />
          </View>
        </View>

        {/* Presentation mode clock � shown when UI is hidden */}
        {isPresentationMode && (
          <Animated.View style={styles.presentationClock} entering={FadeIn.duration(600)}>
            <ClockText clock24={activeUser?.settings?.clock24} style={styles.timeText2} />
          </Animated.View>
        )}

        {/* === MAIN SCROLLABLE CONTENT === */}
        <Animated.ScrollView
          ref={mainScrollRef}
          scrollEnabled={!isWelcomeSettingsVisible && !isWidgetEditOpen} // <--- Deshabilita el scroll del fondo cuando la configuraci�n o edici�n est� abierta
          style={[styles.mainContent, animatedTabContentStyle]}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={mainScrollContentStyle}
          scrollEventThrottle={16}
        >
          {/* CAROUSEL ROW */}
          <View ref={carouselSectionRef} style={[styles.carouselSection, carouselStyle]}>
            <ConsoleCarousel
              currentData={currentData}
              downloadsByAppId={downloadsByAppId}
              activeIndex={activeIndex}
              carouselKey={carouselKey}
              lastPlayedGame={lastPlayedGame}
              focusArea={focusArea}
              isContextMenuOpen={isContextMenuOpen}
              activeCardRef={activeCardRef}
              activeCardReady={activeCardReady}
              scrollRef={scrollRef}
              handleAppPress={handleAppPress}
              openContextMenu={openContextMenu}
              setIsContextMenuOpen={setIsContextMenuOpen}
              CARD_SIZE={CARD_SIZE}
              ITEM_WIDTH={ITEM_WIDTH}
              LEFT_PADDING={LEFT_PADDING}
              RIGHT_PADDING={RIGHT_PADDING}
              media={media}
              games={games}
              collapseAnim={collapseAnim}
              isLaunching={isLaunching}
            />
          </View>

          {/* LIBRARY GRID SECTION */}
          {isLibraryFocused && (
            <LibraryGrid
              ref={libraryGridRef}
              games={displayedLibraryGames}
              activeTab={libraryTab}
              onTabChange={(tab) => { setLibraryTab(tab); setLibraryGridFocusIndex(0); setLibraryTabsFocused(false); setLibraryFilterFocused(false); _setLibraryReloadFocused(false); }}
              isLoading={loadingSteam}
              isFocused={focusArea === 'library_grid'}
              gridActive={focusArea === 'library_grid' && !libraryTabsFocused && !libraryFilterFocused && !libraryReloadFocused}
              tabsFocused={focusArea === 'library_grid' && libraryTabsFocused}
              filterButtonFocused={focusArea === 'library_grid' && libraryFilterFocused}
              onFilterPanelVisibilityChange={setIsLibraryFilterPanelOpen}
              reloadButtonFocused={focusArea === 'library_grid' && libraryReloadFocused}
              focusedIndex={libraryGridFocusIndex}
              onItemPress={(index, game) => {
                if (game.id === 'media_gallery') {
                  setMediaGalleryVisible(true);
                  return;
                }
                setSelectedItem(game);
                setDetailVisible(true);
              }}
              onDetailVisibilityChange={(visible) => setIsLibraryDetailVisible(visible)}
              onOpenContextMenu={(index, game, cardRect) => openLibraryContextMenu(game, index, cardRect)}
              installedSteamAppIds={installedSteamAppIds}
              onVisibleGamesChange={setVisibleLibraryGames}
              onRefresh={(updatedGame) => {
                if (updatedGame) mergeGameIntoState(updatedGame);
                else loadApps();
              }}
              onLaunch={(id, path) => {
                const game = displayedLibraryGames.find(g => g.id === id) || (selectedItem?.id === id ? selectedItem : null);
                if (game) handleLaunchApp(game);
                else handleLaunchApp({ id, path } as any);
              }}
              collections={collections}
              collectionGameIds={
                libraryTab !== 'installed' && libraryTab !== 'collection'
                  ? (collections.find(c => c.id === libraryTab)?.gameIds ?? [])
                  : undefined
              }
              onReloadLibrary={async () => {
                const userId = activeUser?.id || 'default';
                const { syncEpicLibrary } = await import('@/services/epicLibraryService');
                try {
                  const syncRes = await syncEpicLibrary(userId);
                  if (Array.isArray(syncRes?.games) && syncRes.games.length > 0) {
                    setEpicGames((prev) => {
                      // Preserva el merge con los datos ya cacheados
                      const existing = new Map(prev.map(g => [g.id, g]));
                      return syncRes.games.map((g: any) => existing.get(g.id ?? `epic_${g.appName}`) ?? g);
                    });
                  }
                } catch { /* no-op */ }
                loadApps();
              }}
            />
          )}

          {/* GAME INFO PANEL (bottom-left, PS5 style) */}
          {!isLibraryFocused && uiReady && (
            activeItem?.id === '1' ? null : activeItem?.id === '5' ? (
              <StoreFrontPanel
                windowWidth={windowWidth}
                windowHeight={windowHeight}
                gameInfoPanelStyle={gameInfoPanelStyle}
                focusArea={focusArea}
                gamePanelFocusIndex={gamePanelFocusIndex}
                offers={storeOffers}
                loading={storeLoading}
              />
            ) : (
              <GameInfoPanel
                activeItem={activeItem}
                activeIndex={activeIndex}
                lastPlayedGame={lastPlayedGame}
                focusArea={focusArea}
                gamePanelFocusIndex={gamePanelFocusIndex}
                setGamePanelFocusIndex={setGamePanelFocusIndex}
                setFocusArea={setFocusArea}
                handleLaunchApp={handleLaunchApp}
                setSelectedItem={setSelectedItem}
                setDetailVisible={setDetailVisible}
                onOpenConfig={(target) => {
                  openDetail(target, true);
                }}
                onOpenTrophies={() => {
                  const target = activeItem?.isLastPlayed ? lastPlayedGame : activeItem;
                  setTrophiesItem(target ?? null);
                  setTrophiesVisible(true);
                }}
                steamMedia={steamMedia}
                mediaLoading={mediaLoading}
                setSelectedMediaIndex={setSelectedMediaIndex}
                steamNews={steamNews}
                newsLoading={newsLoading}
                activeUser={activeUser}
                windowWidth={windowWidth}
                windowHeight={windowHeight}
                gameInfoPanelStyle={gameInfoPanelStyle}
                activeDownload={activeDownload}
                onAchievementCountChange={setAchievementCount}
                spacerStyle={spacerStyle}
                infoCardsStyle={infoCardsStyle}
                topPanelStyle={topPanelStyle}
                installedSteamAppIds={installedSteamAppIds}
                activeEpicInstall={activeEpicInstall}
              />
            )
          )}
        </Animated.ScrollView>
        {!isLibraryFocused && uiReady && launcherSettled && activeItem?.id === '1' && !isWidgetEditOpen && !isWidgetMoveMode && (
          <WelcomePanel layout={welcomePanelLayout}>
            <Animated.View style={presentationWidgetsStyle}>{welcomeWidgets}</Animated.View>
          </WelcomePanel>
        )}

        <ThemeCharacterOverlay
          theme={visualTheme}
          visible={showThemeForeground}
          bleed={BG_SLIDE_PX}
          clipBottom={clipForegroundToCarousel ? (carouselClipBottom ?? CARD_SIZE + 80 + Math.round(windowHeight * 0.12)) : null}
        />
      </Animated.View>

      {/* WPS5 UI EXPANSION COMPONENTS */}
      <ErrorBoundary
        fallbackTitle="Error en la vista de detalles del juego"
        onReset={() => {
          setDetailVisible(false);
          setDetailInitialEditMode(false);
        }}
      >
        <GameDetailView
          isVisible={isDetailVisible}
          item={selectedItem}
          initialEditMode={detailInitialEditMode}
          gamepadConnected={gamepadInfo.connected}
          onClose={() => {
            setDetailVisible(false);
            setDetailInitialEditMode(false);
          }}
          onRefresh={(updatedGame) => {
            if (updatedGame) mergeGameIntoState(updatedGame);
            else loadApps();
          }}
          inputMode={inputMode}
          isLaunching={isLaunching}
          installedSteamAppIds={installedSteamAppIds}
          onOpenMediaGallery={() => {
            setDetailVisible(false);
            setDetailInitialEditMode(false);
            setMediaGalleryVisible(true);
          }}
          onOpenTrophies={() => {
            // La vista de trofeos se monta por encima del detalle del juego.
            setTrophiesItem(selectedItem);
            setTrophiesVisible(true);
          }}
          onLaunch={(_id, _path) => {
            if (selectedItem) handleLaunchApp(selectedItem);
          }}
        />
      </ErrorBoundary>

      <DeleteConfirmView
        visible={!!deleteConfirmItem}
        item={deleteConfirmItem ? { title: deleteConfirmItem.title, image: deleteConfirmItem.image } : null}
        onCancel={() => setDeleteConfirmItem(null)}
        onConfirm={handleConfirmDeleteGame}
      />

      {/* VirtualKeyboard for collection name input */}
      <VirtualKeyboard
        visible={isCollectionKeyboardVisible}
        value={newCollectionName}
        onChange={setNewCollectionName}
        onClose={() => {
          setIsCollectionKeyboardVisible(false);
          setContextMenuSubmenuMode('collections');
        }}
        onConfirm={(name) => {
          if (name.trim()) {
            createCollection(name.trim(), contextMenuTargetItem?.id);
            setIsContextMenuOpen(false);
            setContextMenuSubmenuMode(null);
            setNewCollectionName('');
            setIsCollectionKeyboardVisible(false);
          }
        }}
      />

      <FloatingSystemNav
        sessionCard={sessionCard}
        focusedIndex={modalSelectedIndex}
        isFocused={focusArea === 'header_user'}
        onPressItem={(index) => {
          setSystemNavLevel(0);
          setModalSelectedIndex(index);
          handleSystemNavAction(index);
        }}
        onClose={() => setFocusArea('main_carousel')}
        navLevel={systemNavLevel}
        cardIndex={systemNavCardIndex}
        isCardExpanded={isSystemNavCardExpanded}
        onPressCard={(index) => {
          setSystemNavCardIndex(index);
          setSystemNavLevel(1);
          setSystemNavCardExpanded(true);
        }}
        onCloseExpanded={() => setSystemNavCardExpanded(false)}
        onRefreshApps={loadApps}
        onCardsCountChange={setSystemNavMaxCardIndex}
        isFriendsOpen={isFriendsCardOpen}
        onFriendsOpenChange={setIsFriendsCardOpen}
        isNotificationsOpen={isNotificationsCardOpen}
        onNotificationsOpenChange={setIsNotificationsCardOpen}
        isMusicOpen={isMusicCardOpen}
        onMusicOpenChange={setIsMusicCardOpen}
        isDownloadsOpen={isDownloadsCardOpen}
        onDownloadsOpenChange={setIsDownloadsCardOpen}
        accessoriesOpen={accessoriesOpen}
        onAccessoriesChange={setAccessoriesOpen}
        isSoundOpen={isSoundCardOpen}
        onSoundOpenChange={setIsSoundCardOpen}
        isPowerOpen={isPowerCardOpen}
        onPowerOpenChange={setIsPowerCardOpen}
        onSelectPowerAction={(action) => requestAppShutdown(action)}
      />

      <FavoritesView
        isVisible={isFavoritesVisible}
        isLaunching={isLaunching}
        inputMode={inputMode}
        favorites={currentData[activeIndex]?.isGrid ? media.filter(m => m.isFavorite) : games.filter(g => g.isFavorite)}
        onClose={() => setFavoritesVisible(false)}
        onLaunch={handleLaunchApp}
      />

      {/* Vista de trofeos: lista de logros juego a juego */}
      <TrophiesView
        visible={isTrophiesVisible}
        onClose={() => setTrophiesVisible(false)}
        activeUser={activeUser}
        inputMode={inputMode}
        gamepadConnected={gamepadInfo.connected}
        initialItem={trophiesItem}
        libraryGames={trophyGames}
      />

      <RandomSelectorView
        isVisible={isRandomSelectorVisible}
        games={games}
        inputMode={inputMode}
        onClose={() => setRandomSelectorVisible(false)}
        onLaunch={(item) => {
          setRandomSelectorVisible(false);
          handleLaunchApp(item);
        }}
      />

      {/* ADD APP MODAL */}
      <AddAppModal
        visible={isAddModalVisible}
        onClose={() => setAddModalVisible(false)}
        onAppsAdded={() => loadApps()}
      />

      {/* MEDIA LIGHTBOX MODAL */}
      <Modal
        visible={selectedMediaIndex !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setSelectedMediaIndex(null)}
      >
        <View style={styles.lightboxOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFillObject}
            activeOpacity={1}
            onPress={() => setSelectedMediaIndex(null)}
          />

          <View style={styles.lightboxContent} pointerEvents="box-none">
            {selectedLightboxMedia?.type === 'movie' && selectedLightboxMedia.mp4_url ? (
              <Video
                source={{ uri: selectedLightboxMedia.mp4_url }}
                style={styles.lightboxVideo}
                resizeMode={ResizeMode.CONTAIN}
                shouldPlay
                useNativeControls
              />
            ) : selectedLightboxMedia?.type === 'movie' && (selectedLightboxMedia as any).youtube_id ? (
              // Videos de IGDB: no hay archivo .mp4, solo un video_id de
              // YouTube. Se reproduce con el wrapper YoutubePlayer.
              <YoutubePlayer
                key={(selectedLightboxMedia as any).youtube_id}
                height={lightboxPlayerHeight}
                width={lightboxPlayerWidth}
                videoId={(selectedLightboxMedia as any).youtube_id}
                play
              />
            ) : selectedLightboxMedia?.full ? (
              <HomeLightboxImage
                key={selectedLightboxMedia.id || selectedLightboxMedia.full}
                uri={selectedLightboxMedia.full}
                thumbnail={selectedLightboxMedia.thumbnail}
              />
            ) : null}

            <TouchableOpacity
              style={styles.lightboxCloseBtn}
              onPress={() => setSelectedMediaIndex(null)}
            >
              <Ionicons name="close" size={24} color="#FFF" />
            </TouchableOpacity>

            {selectedLightboxMedia?.type === 'movie' && (
              <View style={styles.lightboxBadge}>
                <Ionicons name="play-circle" size={14} color="#FFF" />
                <Text style={styles.lightboxBadgeText}>Trailer</Text>
              </View>
            )}

            {steamMedia.length > 1 && selectedMediaIndex !== null && (
              <View style={styles.lightboxCounter}>
                <Text style={styles.lightboxCounterText}>
                  {selectedMediaIndex + 1} / {steamMedia.length}
                </Text>
              </View>
            )}
          </View>

          {selectedMediaIndex !== null && selectedMediaIndex > 0 && (
            <TouchableOpacity
              style={[styles.lightboxArrow, styles.lightboxArrowLeft]}
              onPress={() => setSelectedMediaIndex(prev => prev !== null ? prev - 1 : prev)}
            >
              <Ionicons name="chevron-back" size={28} color="#FFF" />
            </TouchableOpacity>
          )}

          {selectedMediaIndex !== null && selectedMediaIndex < steamMedia.length - 1 && (
            <TouchableOpacity
              style={[styles.lightboxArrow, styles.lightboxArrowRight]}
              onPress={() => setSelectedMediaIndex(prev => prev !== null ? prev + 1 : prev)}
            >
              <Ionicons name="chevron-forward" size={28} color="#FFF" />
            </TouchableOpacity>
          )}

          {steamMedia.length > 1 && (
            <View style={styles.lightboxStrip} pointerEvents="box-none">
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.lightboxStripContent}
              >
                {steamMedia.map((m, i) => (
                  <TouchableOpacity
                    key={m.id}
                    onPress={() => setSelectedMediaIndex(i)}
                    style={[
                      styles.lightboxThumb,
                      selectedMediaIndex === i && styles.lightboxThumbActive,
                    ]}
                  >
                    <Image
                      source={{ uri: m.thumbnail }}
                      style={{ width: '100%', height: '100%' }}
                      contentFit="cover"
                    />
                    {m.type === 'movie' && (
                      <View style={styles.lightboxThumbPlay}>
                        <Ionicons name="play" size={10} color="#FFF" />
                      </View>
                    )}
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}
        </View>
      </Modal>

      {/* SEARCH VIEW */}
      <SearchView
        visible={isSearchVisible}
        gamepadConnected={gamepadInfo.connected}
        onClose={() => setSearchVisible(false)}
        libraryGames={searchableLibraryGames}
        mediaItems={searchableMedia.length > 0 ? searchableMedia : media}
        storeOffers={storeOffers}
        onOpenGameDetail={(item) => {
          setSelectedItem(item as ConsoleItem);
          setDetailVisible(true);
        }}
        onOpenOnlineUser={(username) => setOnlineProfileUsername(username)}
      />

      <OnlineUserFullProfile
        username={onlineProfileUsername}
        onClose={() => setOnlineProfileUsername(null)}
      />

      {/* BACKGROUND PICKER */}
      <BackgroundPickerModal
        visible={isHomeBgModalVisible}
        onClose={() => setHomeBgModalVisible(false)}
        onSelectBackground={handleApplyHomeBg}
        currentBackgroundUri={homeBackground?.uri}
        backdropUri={
          homeBackground?.uri ??
          (Platform.OS === 'web' ? localStorage.getItem('home_background') : null)
        }
        wallpaperPath={activeUser?.settings?.wallpaperPath}
        capturePath={activeUser?.settings?.capturePath}
      />

      {/* Background Picker for Slideshow Album Selection */}
      <BackgroundPickerModal
        visible={isSlidesModalVisible}
        onClose={() => setIsSlidesModalVisible(false)}
        onSelectBackground={() => { }}
        initialTab="slides"
        onSelectAlbum={(albumName: string, items: string[]) => {
          setIsSlidesModalVisible(false);
          handleSlidesSettingsChange({ albumName, duration: slideshowDuration, transition: slideshowTransition });
        }}
      />

      {/* MEDIA GALLERY */}
      <MediaGalleryView
        visible={isMediaGalleryVisible}
        onClose={() => setMediaGalleryVisible(false)}
        capturePath={activeUser?.settings?.capturePath}
        wallpaperPath={activeUser?.settings?.wallpaperPath}
      />

      {/* AVATAR PICKER */}
      <AvatarPickerModal
        visible={isAvatarModalVisible}
        onClose={() => setAvatarModalVisible(false)}
        onSelectAvatar={handleApplyAvatar}
        currentAvatarUri={
          (activeUser?.settings?.useSteamAvatar && activeUser?.steamAvatarUrl)
            ? activeUser.steamAvatarUrl
            : ((activeUser as any)?.avatarBase64 || activeUser?.avatar || null)
        }
        avatarPath={activeUser?.settings?.avatarPath}
      />

      {/* SETTINGS VIEW */}
      <SettingsView
        visible={isSettingsVisible}
        gamepadConnected={gamepadInfo.connected}
        onClose={() => {
          setSettingsVisible(false);
          setSettingsInitialScreen('main');
          setFocusArea('header_avatar');
          setFocusIndex(1);
        }}
        activeUser={activeUser}
        updateUser={updateUser}
        allUsers={activeUser ? [activeUser] : []}
        onSwitchUser={() => changeUser()}
        libraryGames={games}
        media={media}
        language={language}
        changeLanguage={changeLanguage}
        onOpenBgModal={() => setHomeBgModalVisible(true)}
        onSelectWallpaperFolder={handleSelectWallpaperFolder}
        onSelectCaptureFolder={handleSelectCaptureFolder}
        onSelectRpcs3Folder={handleSelectRpcs3Folder}
        onOpenAvatarModal={() => setAvatarModalVisible(true)}
        onSelectAvatarFolder={handleSelectAvatarFolder}
        onToggleSteamAvatar={handleToggleSteamAvatar}
        initialScreen={settingsInitialScreen}
        onGamesImported={() => loadApps()}
      />

      {/* WELCOME SETTINGS VIEW */}
      <WelcomeSettingsView
        visible={isWelcomeSettingsVisible}
        onClose={() => {
          setWelcomeSettingsVisible(false);
          setFocusArea('welcome_toolbar');
          setToolbarFocusIndex(3);
        }}
        presentationEnabled={presentationEnabled}
        inactivityTime={inactivityTime}
        onSettingsChange={handlePresentationSettingsChange}
        selectedAlbumName={slideshowAlbumName}
        onOpenAlbumPicker={() => {
          setIsSlidesModalVisible(true);
        }}
        onSlidesSettingsChange={handleSlidesSettingsChange}
        isAlbumPickerOpen={isSlidesModalVisible}
      />

      {/* WIDGET EDIT PANEL */}
      <WidgetEditPanel
        visible={isWidgetEditOpen}
        preview={isWidgetEditOpen ? welcomeWidgets : null}
        onFocusIndex={setWidgetEditFocusIndex}
        windowWidth={windowWidth}
        focusedWidgetIndex={widgetEditFocusIndex}
        visibility={widgetVisibility}
        sizes={widgetSizes}
        onResize={resizeWidget}
        onToggle={(id) => {
          setWidgetVisibility(prev => {
            const next = { ...prev, [id]: prev[id] === false ? true : false };
            saveWidgetVisibility(next);
            return next;
          });
        }}
        onClose={() => {
          setIsWidgetEditOpen(false);
          setFocusArea('welcome_toolbar');
          setToolbarFocusIndex(0);
        }}
        onStartMove={(id) => startWidgetMove(id)}
        windowHeight={windowHeight}
      />

      {isWidgetMoveMode && movingWidgetId && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 9999, backgroundColor: 'rgba(0,0,0,.34)' }]}>
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: 176 * homeScale }}>
            {welcomeWidgets}
          </View>
          <View style={{ position: 'absolute', bottom: 95 * homeScale, right: '3%', flexDirection: 'row', gap: 32 * homeScale }}>
            {[
              { icon: PSIcons.cross, label: t('common.confirm'), disabled: false, press: () => finishWidgetMove(true) },
              { icon: PSIcons.circle, label: t('widgetEdit.hintExit'), disabled: false, press: () => finishWidgetMove(false) },
              ...([-1, 1] as const).map(delta => {
                const size = widgetSizes[movingWidgetId] ?? 0;
                return {
                  icon: delta < 0 ? PSIcons.l1 : PSIcons.r1,
                  label: t(delta < 0 ? 'widgetEdit.hintShrink' : 'widgetEdit.hintExpand'),
                  press: () => resizeMovingWidget(delta),
                  disabled: clampWidgetSize(movingWidgetId, size + delta) === size,
                };
              }),
            ].map(hint => (
              <TouchableOpacity key={hint.icon} onPress={hint.press} disabled={hint.disabled}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 7 * homeScale, opacity: hint.disabled ? .5 : 1 }}>
                <PSIcon char={hint.icon} size={30 * homeScale} color="#eee" />
                <Text style={{ color: '#eee', fontSize: 23 * homeScale, fontFamily: 'SSTMedium' }}>{hint.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      <UserPowerModal
        visible={isUserModalVisible}
        onClose={() => setUserModalVisible(false)}
        activeUser={activeUser}
        modalSelectedIndex={modalSelectedIndex}
        setModalSelectedIndex={setModalSelectedIndex}
        onOpenSettings={() => openSettings()}
        onChangeUser={changeUser}
        onRequestShutdown={() => requestAppShutdown('close')}
        styles={styles}
      />

      <LaunchingOverlayModal
        visible={isLaunching}
        launchingItem={launchingItem}
        launchFadeToBlackStyle={launchFadeToBlackStyle}
        styles={styles}
      />

      <ShutdownOverlayModal
        visible={isShuttingDown}
        suspendCustomActive={suspendCustomActive}
        suspendDefaultFailed={suspendDefaultFailed}
        suspendVideoSource={suspendVideoSource}
        onFinishShutdown={finishShutdown}
        onCustomFailed={() => setSuspendCustomFailed(true)}
        onDefaultFailed={() => setSuspendDefaultFailed(true)}
      />
      {/* PROFILE DROPDOWN MENU & BACKDROP */}
      {isProfileMenuOpen && (
        <View style={[StyleSheet.absoluteFill, { zIndex: 9999 }]}>
          {/* Backdrop for partially darkening background */}
          <TouchableOpacity
            style={styles.profileMenuBackdrop}
            activeOpacity={1}
            onPress={() => setIsProfileMenuOpen(false)}
          />
          {/* Dropdown Menu wrapper */}
          <View style={styles.profileMenuDropdownWrapper}>
            <ProfileDropdownMenu
              focusedIndex={profileMenuFocusIndex}
              onPressItem={handleProfileMenuAction}
              activeUser={activeUser}
              isOnline={isOnline}
            />
          </View>
        </View>
      )}
      {/* FLOATING TRANSITION COVER */}
      {!isWidgetMoveMode && !isWidgetEditOpen && getTransitionImageSource() && (
        <Animated.View style={floatingImageStyle}>
          <Image
            source={getTransitionImageSource()}
            style={{ width: '100%', height: '100%' }}
            contentFit="cover"
          />
        </Animated.View>
      )}

    </SafeAreaView >
  );
}
