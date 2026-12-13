import { useTranslation } from '@/contexts/LanguageContext';
import type { EpicInstallItem } from '@/hooks/useEpicInstalls';
import { useAnimClockReady, useLauncherSettled } from '@/hooks/useLauncherSettled';
import type { SteamDownloadItem } from '@/hooks/useSteamDownloads';
import { toastService } from '@/services/toastService';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { Easing, FadeInDown, interpolate, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { ConsoleItem } from '../app/(tabs)/index';
import { useAchievementWatcher } from '../hooks/useAchievementWatcher';
import { getRpcs3AppId } from '../services/achievementWatcherService';
import {
    fetchGameTrophies,
    getCachedGameTrophies,
    getTrophyContextFromUser,
} from '../services/gameTrophiesService';
import { resolveFieldSyncPreferences } from '../services/metadataPreferences';
import { formatPlaytime } from '../services/playtimeService';
import { fetchSteamDescription, isPlaytimePlaceholder } from '../services/steamDescriptionService';
import { STEAM_API_LANG } from '../services/steamLanguage';
import { getGameActionLabel, getSteamAppId, isSteamGame } from '../services/steamLaunchService';
import { SteamGameAchievementsSummary } from '../services/steamUserService';
import { ScaleFadeBorder, AnimatedSpinningBorderLogros as SpinningBorderLogros } from './AnimatedSpinningBorders';
import { GameMetadataSection } from './GameMetadataSection';
import MusicPlayerCard from './MusicPlayerCard';


// ─── Indeterminate progress bar for Epic installs where size is not yet known ─
function EpicIndeterminateBar() {
  const translateX = useSharedValue(-1);
  React.useEffect(() => {
    translateX.value = withRepeat(
      withSequence(
        withTiming(1, { duration: 1200, easing: Easing.inOut(Easing.ease) }),
        withTiming(-1, { duration: 0 })
      ),
      -1,
      false
    );
  }, []);
  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: `${translateX.value * 100}%` as unknown as number }],
    width: '45%',
    height: '100%',
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderRadius: 2,
  }));
  return <Animated.View style={animStyle} />;
}

// ─── Shimmer skeleton placeholder (usado mientras cargan capturas/noticias) ──
// Evita que las filas de "Capturas y trailers" / "Últimas noticias" aparezcan
// de golpe: muestra cards vacías con un barrido de brillo hasta que llegan
// los datos reales, en vez de un simple ícono de "cargando".
function ShimmerSkeletonCard({
  width,
  height,
  borderRadius = 8,
  style,
}: {
  width: number;
  height: number;
  borderRadius?: number;
  style?: any;
}) {
  return (
    <View
      style={[
        {
          width,
          height,
          borderRadius,
          overflow: 'hidden',
          backgroundColor: 'rgba(255,255,255,0.06)',
          position: 'relative',
        },
        style,
      ]}
    >
      {Platform.OS === 'web' && (
        <>
          <style>
            {`
              @keyframes gip-skeleton-sweep {
                0% { background-position: -150% 0; }
                100% { background-position: 250% 0; }
              }
              .gip-skeleton-sweep {
                position: absolute;
                inset: 0;
                background: linear-gradient(
                  90deg,
                  rgba(255,255,255,0.02) 0%,
                  rgba(255,255,255,0.02) 35%,
                  rgba(255,255,255,0.15) 50%,
                  rgba(255,255,255,0.02) 65%,
                  rgba(255,255,255,0.02) 100%
                );
                background-size: 260% 100%;
                animation: gip-skeleton-sweep 1.6s ease-in-out infinite;
              }
            `}
          </style>
          {/* @ts-ignore */}
          <div className="gip-skeleton-sweep" />
        </>
      )}
    </View>
  );
}

interface GameInfoPanelProps {
  activeItem: ConsoleItem;
  activeIndex: number;
  lastPlayedGame: ConsoleItem | null;
  focusArea: string;
  gamePanelFocusIndex: number;
  setGamePanelFocusIndex: (index: number) => void;
  setFocusArea: (area: any) => void;
  handleLaunchApp: (item: ConsoleItem) => void;
  setSelectedItem: (item: ConsoleItem) => void;
  setDetailVisible: (visible: boolean) => void;
  steamMedia: any[];
  mediaLoading: boolean;
  setSelectedMediaIndex: (index: number | null) => void;
  steamNews: any[];
  newsLoading: boolean;
  activeUser: any;
  windowWidth: number;
  windowHeight: number;

  // Animated Styles passed from parent
  gameInfoPanelStyle: any;
  spacerStyle: any;
  infoCardsStyle: any;
  topPanelStyle: any;
  installedSteamAppIds?: Set<string> | null;
  activeDownload?: SteamDownloadItem | null;
  activeEpicInstall?: EpicInstallItem | null;
  onAchievementCountChange?: (count: number) => void;
  onOpenMediaGallery?: () => void;
  onOpenConfig?: (item: ConsoleItem) => void;
  /** Abre la vista de trofeos con la lista de logros del juego. */
  onOpenTrophies?: () => void;
}

export const GameInfoPanel = ({
  activeItem,
  activeIndex,
  lastPlayedGame,
  focusArea,
  gamePanelFocusIndex,
  setGamePanelFocusIndex,
  setFocusArea,
  handleLaunchApp,
  setSelectedItem,
  setDetailVisible,
  steamMedia,
  mediaLoading,
  setSelectedMediaIndex,
  steamNews,
  newsLoading,
  activeUser,
  windowWidth,
  windowHeight,
  gameInfoPanelStyle,
  spacerStyle,
  infoCardsStyle,
  topPanelStyle,
  installedSteamAppIds = null,
  activeDownload = null,
  activeEpicInstall = null,
  onAchievementCountChange,
  onOpenMediaGallery,
  onOpenConfig,
  onOpenTrophies,
}: GameInfoPanelProps) => {
  const { t, language } = useTranslation();
  const displayTitle = activeItem?.isLastPlayed ? (lastPlayedGame ? lastPlayedGame.title : t('lastPlayed.title')) : activeItem?.title;
  const displayLogo = activeItem?.isLastPlayed ? lastPlayedGame?.logo : activeItem?.logo;
  const playtimeItem = activeItem?.isLastPlayed ? lastPlayedGame : activeItem;
  const canPlay = activeItem && (!activeItem.isFolder || activeItem.id === 'media_gallery') && !activeItem.isGrid && activeItem.id !== '1' && activeItem.id !== '5' && activeItem.id !== 'more_library' && (!activeItem.isLastPlayed || (!!lastPlayedGame && lastPlayedGame.id !== '1' && lastPlayedGame.id !== '5'));
  const isSpotify = activeItem?.title?.toLowerCase()?.includes('spotify');
  const isMediaSection = (activeItem?.type === 'media' || activeItem?.type === 'web' || isSpotify) && activeItem?.id !== 'media_gallery';
  const isMediaGallery = activeItem?.id === 'media_gallery';

  const descGame = activeItem?.isLastPlayed ? lastPlayedGame : activeItem;
  const descAppId = descGame && isSteamGame(descGame) ? getSteamAppId(descGame as any) : null;
  const baseDesc = descGame?.description;
  const hasOwnDesc = !isPlaytimePlaceholder(baseDesc);
  const descKey = descAppId ? `${descAppId}_${language}` : null;
  const [fetchedDesc, setFetchedDesc] = React.useState<{ key: string; text: string } | null>(null);

  React.useEffect(() => {
    if (hasOwnDesc || !descAppId || !descKey || !canPlay || isMediaSection || isMediaGallery) return;
    let cancelled = false;
    // debounce: evita pedir descripciones mientras se recorre el carrusel
    const timer = setTimeout(() => {
      fetchSteamDescription(descAppId, language).then((text) => {
        if (!cancelled && text) setFetchedDesc({ key: descKey, text });
      });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [descKey, hasOwnDesc, canPlay, isMediaSection, isMediaGallery]);

  const shortDescription = hasOwnDesc
    ? (baseDesc ?? '').replace(/\s+/g, ' ').trim()
    : (fetchedDesc?.key === descKey ? fetchedDesc.text : '');

  // Scale factor: 1.0 at 1080p, shrinks proportionally for smaller screens.
  const scale = Math.min(
    Math.max(Math.max(windowWidth / 1920, windowHeight / 1080), 0.6),
    1.25
  );
  const s = (v: number) => Math.round(v * scale);
  const achievementGame = activeItem?.isLastPlayed ? lastPlayedGame : activeItem;
  const achievementAppId = achievementGame ? getSteamAppId(achievementGame) : null;
  const rpcs3AppId = achievementGame ? getRpcs3AppId(achievementGame) : null;
  const steamId = activeUser?.settings?.steamId;
  // Idioma de los logros = idioma del launcher (nombre que entiende la Steam Web API)
  const steamLang = STEAM_API_LANG[language] ?? 'english';

  // ── AchievementWatcher: detectar si el servidor local está corriendo ──────
  const { isAvailable: awAvailable } = useAchievementWatcher();

  // ── Indicador de fuente de logros para mostrar badge en la UI ─────────────
  // 'steam'  → logros de Steam API (cuenta legítima)
  // 'aw'     → logros leídos por AchievementWatcher (juego emulado/externo)
  // 'rpcs3'  → trofeos de RPCS3
  // null     → sin logros
  const [achievementsSource, setAchievementsSource] = React.useState<'steam' | 'aw' | 'rpcs3' | 'retro' | null>(null);

  // ── Contexto de resolución de trofeos (compartido con la vista de Trofeos) ─
  const trophyContext = React.useMemo(
    () => getTrophyContextFromUser(activeUser, steamLang, awAvailable),
    [activeUser, steamLang, awAvailable]
  );

  // Inicialización sincrónica desde caché ─────────────────────────────────────
  const [steamAchievements, setSteamAchievements] = React.useState<SteamGameAchievementsSummary | null>(() => {
    const cached = getCachedGameTrophies(
      achievementGame,
      getTrophyContextFromUser(activeUser, steamLang, awAvailable)
    );
    return cached?.summary ?? null;
  });
  const [achievementsLoading, setAchievementsLoading] = React.useState(false);

  React.useEffect(() => {
    if (!achievementGame) {
      setSteamAchievements(null);
      setAchievementsSource(null);
      setAchievementsLoading(false);
      return;
    }

    let cancelled = false;

    // 1) Caché en memoria: respuesta instantánea.
    const cached = getCachedGameTrophies(achievementGame, trophyContext);
    if (cached) {
      setSteamAchievements(cached.summary);
      setAchievementsSource(cached.source);
      setAchievementsLoading(false);
      return;
    }

    setSteamAchievements(null);
    setAchievementsSource(null);
    setAchievementsLoading(false);

    // 2) Red / disco con debounce de 300 ms.
    const timer = setTimeout(() => {
      setAchievementsLoading(true);
      fetchGameTrophies(achievementGame, trophyContext)
        .then((result) => {
          if (cancelled) return;
          setSteamAchievements(result.summary);
          setAchievementsSource(result.source);
        })
        .catch(() => {
          if (cancelled) return;
          setSteamAchievements(null);
          setAchievementsSource(null);
        })
        .finally(() => {
          if (!cancelled) setAchievementsLoading(false);
        });
    }, 300);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [achievementAppId, rpcs3AppId, steamId, awAvailable, steamLang,
    (activeUser?.settings as any)?.rpcs3Path,
    (activeUser?.settings as any)?.raUsername,
    (activeUser?.settings as any)?.raApiKey,
    achievementGame?.path,      // juegos PC: el path del exe identifica el juego
    achievementGame?.platform,  // cambio de plataforma re-ejecuta el fetch
    (achievementGame as any)?.retroSystem, // RetroAchievements: consola concreta (SNES, GBA...)
    achievementGame?.title,     // RetroAchievements: el título identifica el juego
  ]);

  const trophyCounts = steamAchievements?.rarityCounts ?? { platinum: 0, gold: 0, silver: 0, bronze: 0 };
  const trophyProgress = steamAchievements?.total
    ? Math.round((steamAchievements.unlocked / steamAchievements.total) * 100)
    : 0;

  const mediaScrollRef = React.useRef<ScrollView>(null);
  const newsScrollRef = React.useRef<ScrollView>(null);
  const achievementsScrollRef = React.useRef<ScrollView>(null);
  const scrollDebounceRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const mediaItemRefs = React.useRef<any[]>([]);
  const newsItemRefs = React.useRef<any[]>([]);

  React.useEffect(() => {
    if (focusArea !== 'game_panel') return;

    if (scrollDebounceRef.current) {
      clearTimeout(scrollDebounceRef.current);
    }

    scrollDebounceRef.current = setTimeout(() => {
      if (gamePanelFocusIndex >= 200) {
        const idx = gamePanelFocusIndex - 200;
        achievementsScrollRef.current?.scrollTo({ x: idx * Math.round(266 * scale), animated: true });
      } else if (gamePanelFocusIndex >= 100) {
        const idx = gamePanelFocusIndex - 100;
        // Solo mueve el ScrollView horizontal; scrollIntoView también desplaza
        // contenedores padre y puede sacar toda la pantalla del viewport.
        mediaScrollRef.current?.scrollTo({ x: idx * Math.round(516 * scale), animated: true });
      } else if (gamePanelFocusIndex >= 300) {
        // Ficha de metadatos: el scroll vertical lo manejan los contenedores
        // padre (mainScrollRef en inicio, bottomScrollRef en detalle).
      } else if (gamePanelFocusIndex >= 4) {
        const idx = gamePanelFocusIndex - 4;
        newsScrollRef.current?.scrollTo({ x: idx * Math.round(336 * scale), animated: true });
      }
    }, 80);

    return () => {
      if (scrollDebounceRef.current) {
        clearTimeout(scrollDebounceRef.current);
      }
    };
  }, [gamePanelFocusIndex, focusArea, scale, steamMedia.length, mediaLoading]);

  React.useEffect(() => {
    if (!canPlay || isMediaSection) {
      onAchievementCountChange?.(0);
      return;
    }
    if (steamAchievements) {
      onAchievementCountChange?.(steamAchievements.achievements.length);
    }
  }, [canPlay, isMediaSection, onAchievementCountChange, steamAchievements, achievementsSource]);

  const buttonLabel = isMediaGallery
    ? t('mediaGallery.open')
    : getGameActionLabel(activeItem, installedSteamAppIds, {
      play: t('action.play'),
      playMedia: t('action.playMedia'),
      assignPath: t('action.assignPath'),
      download: t('action.download'),
      notInstalled: t('action.notInstalled'),
    });

  // ── Section-level progressive hide animations ─────────────────────────────
  // Mirrors the infoCardsStyle pattern from the parent. Orden visual de las secciones:
  //   capturas/trailers (100+) → logros (200+) → noticias (4..99) → ficha de descripción/metadatos (300)
  // Cada sección se oculta cuando se enfoca cualquiera de las posteriores:
  //   - Capturas: se ocultan al enfocar logros, noticias o metadatos
  //   - Logros:   se ocultan al enfocar noticias o metadatos
  //   - Noticias: se ocultan al enfocar metadatos
  const inGamePanel = focusArea === 'game_panel';
  const newsFocusedSection = inGamePanel && gamePanelFocusIndex >= 4 && gamePanelFocusIndex < 100;
  const metadataFocusedSection = inGamePanel && gamePanelFocusIndex >= 300;
  const mediaFocused = inGamePanel && (gamePanelFocusIndex >= 200 || newsFocusedSection);
  const achieveFocused = newsFocusedSection || metadataFocusedSection;
  const newsHidden = metadataFocusedSection;

  const mediaHideAnim = useSharedValue(0);
  const achieveHideAnim = useSharedValue(0);
  const newsHideAnim = useSharedValue(0);

  React.useEffect(() => {
    mediaHideAnim.value = withTiming(mediaFocused ? 1 : 0, { duration: 300 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaFocused]);

  React.useEffect(() => {
    achieveHideAnim.value = withTiming(achieveFocused ? 1 : 0, { duration: 300 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [achieveFocused]);

  React.useEffect(() => {
    newsHideAnim.value = withTiming(newsHidden ? 1 : 0, { duration: 300 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newsHidden]);

  const sectionMediaStyle = useAnimatedStyle(() => ({
    opacity: interpolate(mediaHideAnim.value, [0, 1], [1, 0]),
    maxHeight: interpolate(mediaHideAnim.value, [0, 1], [2000, 0]),
    overflow: 'hidden',
    transform: [{ translateY: interpolate(mediaHideAnim.value, [0, 1], [0, -16]) }],
  }));

  const sectionAchieveStyle = useAnimatedStyle(() => ({
    opacity: interpolate(achieveHideAnim.value, [0, 1], [1, 0]),
    maxHeight: interpolate(achieveHideAnim.value, [0, 1], [2000, 0]),
    overflow: 'hidden',
    transform: [{ translateY: interpolate(achieveHideAnim.value, [0, 1], [0, -16]) }],
  }));

  const sectionNewsStyle = useAnimatedStyle(() => ({
    opacity: interpolate(newsHideAnim.value, [0, 1], [1, 0]),
    maxHeight: interpolate(newsHideAnim.value, [0, 1], [2000, 0]),
    overflow: 'hidden',
    transform: [{ translateY: interpolate(newsHideAnim.value, [0, 1], [0, -16]) }],
  }));

  // El panel se pre-monta al asentarse (imágenes/layout) con opacity 0.
  // Al marcar animReady se remonta para que las entering actuales corran
  // ya con el hilo estable, sin cambiar duraciones ni delays.
  const settled = useLauncherSettled();
  const animReady = useAnimClockReady();

  return (
    <Animated.View style={[styles.gameInfoPanel, gameInfoPanelStyle, { paddingLeft: s(150) }, !animReady && { opacity: 0 }]}>
      {settled ? (
        <React.Fragment key={animReady ? 'intro' : 'pre'}>
          <Animated.View style={spacerStyle}>
            <Animated.View style={topPanelStyle}>
              {/* Logo or title — para isLastPlayed mostramos el encabezado estilo PS5 */}
              {activeItem?.isLastPlayed ? (
                <Animated.View key={`continue-${activeIndex}`} entering={FadeInDown.duration(400)}>
                  {lastPlayedGame ? (
                    <View style={{ flexDirection: 'column', gap: s(8) }}>
                      {/* Etiqueta pequeña superior */}
                      <View style={{
                        alignSelf: 'flex-start',
                        borderColor: 'rgba(255, 255, 255, 0.81)',
                        borderWidth: s(1),
                        borderRadius: s(2),
                        paddingHorizontal: s(10),
                        paddingVertical: s(3),
                        marginBottom: s(4),
                      }}>
                        <Text style={{
                          color: 'rgba(255,255,255,0.75)',
                          fontSize: s(12),
                          fontFamily: 'SSTMedium',
                          letterSpacing: 0.5,
                        }}>
                          {lastPlayedGame.platform ?? lastPlayedGame.time ?? ''}
                        </Text>
                      </View>
                      {/* Título principal */}
                      <Text style={{
                        color: '#FFFFFF',
                        fontSize: s(40),
                        fontFamily: 'SSTLight',
                        fontWeight: '300',
                        letterSpacing: -0.5,
                        lineHeight: s(62),
                        textShadowColor: 'rgba(0,0,0,0.7)',
                        textShadowOffset: { width: 0, height: 2 },
                        textShadowRadius: 8,
                        maxWidth: s(600),
                      }} numberOfLines={2}>
                        {t('lastPlayed.continueHeading')}
                      </Text>
                      {/* Subtítulo con nombre del juego */}
                      <Text style={{
                        color: 'rgba(255, 255, 255, 0.78)',
                        fontSize: s(16),
                        fontFamily: 'SSTLight',
                        marginTop: s(12),
                        marginBottom: s(32),
                        letterSpacing: 0.2,
                      }} numberOfLines={1}>
                        {lastPlayedGame.title}
                      </Text>
                    </View>
                  ) : (
                    /* Sin juego jugado aún — título genérico */
                    <Text style={[styles.gameTitle, { fontSize: s(32) }]} numberOfLines={2}>
                      {t('lastPlayed.continueHeading')}
                    </Text>
                  )}
                </Animated.View>
              ) : isMediaGallery ? (
                <Animated.View key={`media-gallery-title-${activeIndex}`} entering={FadeInDown.duration(400)}>
                  <Text style={[styles.gameTitle, { fontSize: s(38), marginBottom: s(10), marginTop: s(-80) }]} numberOfLines={2}>
                    {t('mediaGallery.descriptionPrev')}
                  </Text>
                  <Text style={[styles.gameTitle, { fontSize: s(38), opacity: 1, marginBottom: s(15), lineHeight: s(38) }]} numberOfLines={2}>
                    {t('mediaGallery.description')}
                  </Text>
                  <Text style={[styles.gameTitle, { fontSize: s(27), opacity: 0.8, marginBottom: s(50) }]} numberOfLines={1}>
                    {t('mediaGallery.subtitle')}
                  </Text>
                </Animated.View>
              ) : displayLogo ? (
                <Animated.View key={`logo-${activeIndex}`} entering={FadeInDown.duration(400)}>
                  <Image source={displayLogo} style={[styles.gameLogo, { width: s(400), height: s(220) }]} contentFit="contain" />
                </Animated.View>
              ) : (
                <Animated.View key={`title-${activeIndex}`} entering={FadeInDown.duration(400)}>
                  {activeItem?.id !== '1' && (
                    <Text style={[styles.gameTitle, { fontSize: s(38) }]} numberOfLines={2}>{displayTitle}</Text>
                  )}
                </Animated.View>
              )}

              {/* Descripción corta (máx. 2 líneas con "...") */}
              {canPlay && !isMediaGallery && !isMediaSection && !activeItem?.isLastPlayed && !!shortDescription && (
                <Animated.View key={`desc-${activeIndex}`} entering={FadeInDown.duration(400).delay(30)}>
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={{
                      color: 'rgba(255, 255, 255, 0.86)',
                      fontSize: s(25),
                      lineHeight: s(32),
                      fontFamily: 'SSTLight',
                      fontWeight: '600',
                      letterSpacing: -0.5,
                      maxWidth: s(520),
                      marginBottom: s(55),
                      textShadowColor: 'rgba(0,0,0,0.8)',
                      textShadowOffset: { width: 0, height: 1 },
                      textShadowRadius: 4,
                    }}
                  >
                    {shortDescription}
                  </Text>
                </Animated.View>
              )}

              {/* Action Buttons */}
              {canPlay && (
                <Animated.View
                  key={`buttons-${activeIndex}`}
                  entering={FadeInDown.duration(400).delay(60)}
                  style={[styles.actionButtons, activeItem?.isLastPlayed && { marginTop: s(22) }]}
                >
                  {/* PLAY + ... */}
                  <View style={styles.mainActions}>
                    {activeDownload ? (
                      <View
                        style={[
                          styles.downloadContainer,
                          { width: s(320), height: s(65), borderRadius: s(28), paddingHorizontal: s(24) },
                        ]}
                      >
                        <View style={styles.downloadHeaderRow}>
                          <Text style={[styles.downloadLabel, { fontSize: s(17) }]}>
                            {t('action.downloading')}
                          </Text>
                          <Text style={[styles.downloadPercent, { fontSize: s(17) }]}>
                            {Math.round(activeDownload.percent)}%
                          </Text>
                        </View>
                        <View style={styles.downloadTrack}>
                          <View
                            style={[
                              styles.downloadFill,
                              { width: `${Math.max(2, Math.round(activeDownload.percent))}%` },
                            ]}
                          />
                        </View>
                      </View>
                    ) : activeEpicInstall ? (
                      <View
                        style={[
                          styles.downloadContainer,
                          { width: s(320), height: s(65), borderRadius: s(28), paddingHorizontal: s(24) },
                        ]}
                      >
                        <View style={styles.downloadHeaderRow}>
                          <Text style={[styles.downloadLabel, { fontSize: s(17) }]}>
                            {t('action.downloading')}
                          </Text>
                          {activeEpicInstall.percent !== -1 && (
                            <Text style={[styles.downloadPercent, { fontSize: s(17) }]}>
                              {Math.round(activeEpicInstall.percent)}%
                            </Text>
                          )}
                        </View>
                        <View style={styles.downloadTrack}>
                          {activeEpicInstall.percent === -1 ? (
                            <EpicIndeterminateBar />
                          ) : (
                            <View
                              style={[
                                styles.downloadFill,
                                { width: `${Math.max(2, Math.round(activeEpicInstall.percent))}%` },
                              ]}
                            />
                          )}
                        </View>
                      </View>
                    ) : (
                      <TouchableOpacity
                        id="play-btn"
                        style={[
                          styles.playBtn,
                          {
                            width: s(320),
                            height: s(65),
                            paddingHorizontal: s(52),
                            paddingVertical: s(14),
                            borderRadius: s(28),
                          },
                          focusArea === 'game_panel' && gamePanelFocusIndex === 0 && styles.playBtnFocused
                        ]}
                        activeOpacity={0.85}
                        onPress={() => {
                          if (isMediaGallery) {
                            onOpenMediaGallery?.();
                          } else if (activeItem) {
                            if (activeItem.id === '1' || activeItem.id === '5' || activeItem.id === 'more_library') return;
                            handleLaunchApp(activeItem);
                          }
                        }}
                      >
                        <Text style={[
                          styles.playBtnText,
                          { fontSize: s(25) },
                          focusArea === 'game_panel' && gamePanelFocusIndex === 0 && styles.playBtnTextFocused
                        ]}>
                          {buttonLabel}
                        </Text>

                        {Platform.OS === 'web' &&
                          focusArea === 'game_panel' &&
                          gamePanelFocusIndex === 0 && (
                            <ScaleFadeBorder fromScaleX={1.03} fromScaleY={1.08}>
                              <style>
                                {`
                          /* --- ANIMACIÓN 1: BORDE GIRATORIO CON BASE VISIBLE --- */
                        @keyframes wc-spin-border {
                          0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
                          100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
                        }
                        
                        .wc-spinning-container2 {
                          position: absolute;
                          top: -5px;
                          left: -6px;
                          right: -6px;
                          bottom: -5px;
                          border-radius: 32px;
                          z-index: 9999;
                          overflow: visible !important;

                          /* ─── AQUÍ OCURRE LA MAGIA DE LA MÁSCARA CUADRADA ─── */
                          /* 1. Definimos dos capas de gradientes básicos como máscaras */
                          -webkit-mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);
                          mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);

                          /* 2. El primer gradiente se expande hasta el borde (border-box). 
                                El segundo gradiente se queda solo en el contenido (padding-box) */
                          -webkit-mask-clip: border-box, padding-box;
                          mask-clip: border-box, padding-box;

                          /* 3. ¡RESTAR! Le decimos que excluya la capa del padding-box (el centro).
                                Nota: Webkit usa 'destination-out' y la propiedad estándar usa 'exclude' */
                          -webkit-mask-composite: destination-out;
                          mask-composite: exclude;

                          /* 4. El grosor del anillo se define por el "border" del contenedor */
                          border: 3px solid transparent; 
                        }

                        .wc-spinning-inner {
                          position: absolute;
                          top: 50%;
                          left: 50%;
                          width: 300%;
                          height: 600%;
                          animation: wc-spin-border 9.8s linear infinite;
                          
                          background: conic-gradient(
                            from 0deg,
                            rgba(255, 255, 255, 0.15) 0%,
                            rgba(255, 255, 255, 0.79) 28%,
                            rgba(180, 210, 255, 0.86) 33%,
                            rgba(220, 235, 255, 0.95) 48%,
                            rgba(255, 255, 255, 1.0) 50%,
                            rgba(223, 248, 182, 0.95) 52%,
                            rgba(180, 210, 255, 0.88) 57%,
                            rgba(255, 255, 255, 0.75) 62%,
                            rgba(255, 255, 255, 0.15) 100%
                          );
                          border-radius: 50%;
                        }

                          /* --- ANIMACIÓN 2: DESTELLO DIAGONAL MÁS LARGO Y SUAVE --- */
                          @keyframes wc-content-shimmer {
                            0% { transform: translate3d(-160%, -50%, 0) rotate(48deg); opacity: 0; }
                            15% { opacity: 1; }
                            50% { opacity: 1; }
                            70% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
                            100% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
                          }
                          .wc-shimmer-line2 {
                            position: absolute;
                            top: 50%;
                            left: 50%;
                            width: 160%; 
                            height: 420%; 
                            background: linear-gradient(
                              to right,
                              transparent 0%,
                              rgba(255, 255, 255, 0.01) 20%,
                              rgba(255, 255, 255, 0.18) 50%, 
                              rgba(255, 255, 255, 0.01) 80%,
                              transparent 100%
                            );
                            animation: wc-content-shimmer 5s cubic-bezier(0.42, 0, 0.58, 1) infinite;
                          }
                      `}
                              </style>

                              <div className="wc-spinning-container2">
                                {/* El gradiente cónico gira aquí adentro, siendo recortado perfectamente por el padre */}
                                <div className="wc-spinning-inner" />
                              </div>
                            </ScaleFadeBorder>
                          )}

                        {/* SHIMMER */}
                        {Platform.OS === 'web' && focusArea === 'game_panel' && gamePanelFocusIndex === 0 && (
                          <View
                            style={{
                              position: 'absolute',
                              top: 0,
                              left: 1,
                              right: 1,
                              bottom: 0,
                              borderRadius: 30,
                              zIndex: 5,
                              overflow: 'hidden',
                            } as any}
                            pointerEvents="none"
                          >
                            {/* @ts-ignore */}
                            <div className="wc-shimmer-line2" />
                          </View>
                        )}
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity
                      id="more-btn"
                      style={[
                        styles.moreBtn,
                        {
                          width: s(62),
                          height: s(62),
                          borderRadius: s(31),
                        },
                        focusArea === 'game_panel' && gamePanelFocusIndex === 1 && styles.moreBtnFocused
                      ]}
                      activeOpacity={0.8}
                      onPress={() => {
                        if (activeItem) {
                          const target = activeItem.isLastPlayed ? lastPlayedGame : activeItem;
                          if (target) {
                            if (onOpenConfig) {
                              onOpenConfig(target);
                            } else {
                              setSelectedItem(target);
                              setDetailVisible(true);
                            }
                          } else {
                            toastService.show(t('game.noPlayedGame'));
                          }
                        }
                      }}
                    >
                      {Platform.OS === 'web' &&
                        focusArea === 'game_panel' &&
                        gamePanelFocusIndex === 1 && (
                          <ScaleFadeBorder fromScaleX={1.03} fromScaleY={1.08}>
                            <style>
                              {`
                          /* --- ANIMACIÓN 1: BORDE GIRATORIO CON BASE VISIBLE --- */
                        @keyframes wc-spin-border {
                          0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
                          100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
                        }
                        
                        .wc-spinning-container2 {
                          position: absolute;
                          top: -5px;
                          left: -6px;
                          right: -6px;
                          bottom: -5px;
                          border-radius: 32px;
                          z-index: 9999;
                          overflow: visible !important;

                          /* ─── AQUÍ OCURRE LA MAGIA DE LA MÁSCARA CUADRADA ─── */
                          /* 1. Definimos dos capas de gradientes básicos como máscaras */
                          -webkit-mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);
                          mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);

                          /* 2. El primer gradiente se expande hasta el borde (border-box). 
                                El segundo gradiente se queda solo en el contenido (padding-box) */
                          -webkit-mask-clip: border-box, padding-box;
                          mask-clip: border-box, padding-box;

                          /* 3. ¡RESTAR! Le decimos que excluya la capa del padding-box (el centro).
                                Nota: Webkit usa 'destination-out' y la propiedad estándar usa 'exclude' */
                          -webkit-mask-composite: destination-out;
                          mask-composite: exclude;

                          /* 4. El grosor del anillo se define por el "border" del contenedor */
                          border: 3px solid transparent; 
                        }

                        .wc-spinning-inner {
                          position: absolute;
                          top: 50%;
                          left: 50%;
                          width: 300%;
                          height: 600%;
                          animation: wc-spin-border 9.8s linear infinite;
                          
                          background: conic-gradient(
                            from 0deg,
                            rgba(255, 255, 255, 0.15) 0%,
                            rgba(255, 255, 255, 0.79) 28%,
                            rgba(180, 210, 255, 0.86) 33%,
                            rgba(220, 235, 255, 0.95) 48%,
                            rgba(255, 255, 255, 1.0) 50%,
                            rgba(223, 248, 182, 0.95) 52%,
                            rgba(180, 210, 255, 0.88) 57%,
                            rgba(255, 255, 255, 0.75) 62%,
                            rgba(255, 255, 255, 0.15) 100%
                          );
                          border-radius: 50%;
                        }

                          /* --- ANIMACIÓN 2: DESTELLO DIAGONAL MÁS LARGO Y SUAVE --- */
                          @keyframes wc-content-shimmer {
                            0% { transform: translate3d(-160%, -50%, 0) rotate(48deg); opacity: 0; }
                            15% { opacity: 1; }
                            50% { opacity: 1; }
                            70% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
                            100% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
                          }
                          .wc-shimmer-line2 {
                            position: absolute;
                            top: 50%;
                            left: 50%;
                            width: 160%; 
                            height: 420%; 
                            background: linear-gradient(
                              to right,
                              transparent 0%,
                              rgba(255, 255, 255, 0.01) 20%,
                              rgba(255, 255, 255, 0.18) 50%, 
                              rgba(255, 255, 255, 0.01) 80%,
                              transparent 100%
                            );
                            animation: wc-content-shimmer 5s cubic-bezier(0.42, 0, 0.58, 1) infinite;
                          }
                      `}
                            </style>

                            <div className="wc-spinning-container2" style={{ borderRadius: 999 }}>
                              {/* El gradiente cónico gira aquí adentro, siendo recortado perfectamente por el padre */}
                              <div className="wc-spinning-inner" />
                            </div>
                          </ScaleFadeBorder>
                        )}
                      <Text style={[
                        styles.moreBtnText,
                        { fontSize: s(22) },
                        focusArea === 'game_panel' && gamePanelFocusIndex === 1 && styles.moreBtnTextFocused
                      ]}>···</Text>
                    </TouchableOpacity>
                  </View>
                  <View style={styles.playtimeWrapper}>
                    <View style={[styles.playtimeContainer, { minHeight: s(62), minWidth: s(100) }]}>
                      <MaterialCommunityIcons name="clock" size={s(22)} color="rgba(255, 255, 255, 0.97)" />
                      <Text style={[styles.playtimeText, { fontSize: s(16) }]} numberOfLines={1}>
                        {formatPlaytime(Number(playtimeItem?.playtimeMinutes ?? playtimeItem?.playtime_forever ?? 0), t as any)}
                      </Text>
                    </View>
                  </View>
                </Animated.View>
              )}
            </Animated.View>
          </Animated.View>

          {/* Info Cards (Trophies & Friends) */}
          {canPlay && !isMediaGallery && (
            <Animated.View
              key={`cards-${activeIndex}`}
              entering={FadeInDown.duration(400).delay(120)}
            >
              <Animated.View
                style={[
                  styles.infoCardsRow,
                  infoCardsStyle,
                  // Margen de "sangrado": el contenedor animado recorta (overflow hidden), así que damos
                  // espacio extra para que el borde giratorio no se corte al escalar. Los márgenes
                  // negativos compensan el padding y el diseño no se mueve.
                  {
                    paddingHorizontal: s(18),
                    paddingVertical: s(18),
                    marginLeft: -s(18),
                    marginTop: s(20) - s(18),
                    marginBottom: -s(18),
                    width: `calc(90% + ${s(36)}px)` as any,
                  },
                ]}
              >
                {/* Trophies Card */}
                <TouchableOpacity
                  activeOpacity={0.9}
                  onPress={() => onOpenTrophies?.()}
                  style={[
                    styles.infoCard,
                    { padding: s(16), minWidth: s(350), borderRadius: s(16) },
                    focusArea === 'game_panel' &&
                    gamePanelFocusIndex === 2 &&
                    styles.infoCardFocused,
                  ]}
                >
                  {Platform.OS === 'web' &&
                    focusArea === 'game_panel' &&
                    gamePanelFocusIndex === 2 && (
                      <ScaleFadeBorder fromScaleX={1.03} fromScaleY={1.08}>
                        <style>
                          {`
                          /* --- ANIMACIÓN 1: BORDE GIRATORIO CON BASE VISIBLE --- */
                        @keyframes wc-spin-border {
                          0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
                          100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
                        }
                        
                        .wc-spinning-container2 {
                          position: absolute;
                          top: 0px;
                          left: 0px;
                          right: 0px;
                          bottom: 0px;
                          border-radius: 15px;
                          z-index: 9999;
                          overflow: visible !important;

                          /* ─── AQUÍ OCURRE LA MAGIA DE LA MÁSCARA CUADRADA ─── */
                          /* 1. Definimos dos capas de gradientes básicos como máscaras */
                          -webkit-mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);
                          mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);

                          /* 2. El primer gradiente se expande hasta el borde (border-box). 
                                El segundo gradiente se queda solo en el contenido (padding-box) */
                          -webkit-mask-clip: border-box, padding-box;
                          mask-clip: border-box, padding-box;

                          /* 3. ¡RESTAR! Le decimos que excluya la capa del padding-box (el centro).
                                Nota: Webkit usa 'destination-out' y la propiedad estándar usa 'exclude' */
                          -webkit-mask-composite: destination-out;
                          mask-composite: exclude;

                          /* 4. El grosor del anillo se define por el "border" del contenedor */
                          border: 3px solid transparent; 
                        }

                        .wc-spinning-inner {
                          position: absolute;
                          top: 50%;
                          left: 50%;
                          width: 300%;
                          height: 600%;
                          animation: wc-spin-border 9.8s linear infinite;
                          
                          background: conic-gradient(
                            from 0deg,
                            rgba(255, 255, 255, 0.15) 0%,
                            rgba(255, 255, 255, 0.79) 28%,
                            rgba(180, 210, 255, 0.86) 33%,
                            rgba(220, 235, 255, 0.95) 48%,
                            rgba(255, 255, 255, 1.0) 50%,
                            rgba(223, 248, 182, 0.95) 52%,
                            rgba(180, 210, 255, 0.88) 57%,
                            rgba(255, 255, 255, 0.75) 62%,
                            rgba(255, 255, 255, 0.15) 100%
                          );
                          border-radius: 50%;
                        }

                          /* --- ANIMACIÓN 2: DESTELLO DIAGONAL MÁS LARGO Y SUAVE --- */
  @keyframes wc-content-shimmer {
    0% { transform: translate3d(-160%, -50%, 0) rotate(48deg); opacity: 0; }
    15% { opacity: 1; }
    50% { opacity: 1; }
    70% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
    100% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
  }
  .wc-shimmer-line2 {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 160%; 
    height: 420%; 
    background: linear-gradient(
      to right,
      transparent 0%,
      rgba(255, 255, 255, 0.01) 20%,
      rgba(255, 255, 255, 0.18) 50%, 
      rgba(255, 255, 255, 0.01) 80%,
      transparent 100%
    );
    animation: wc-content-shimmer 5s cubic-bezier(0.42, 0, 0.58, 1) infinite;
  }
                      `}
                        </style>

                        <div className="wc-spinning-container2">
                          {/* El gradiente cónico gira aquí adentro, siendo recortado perfectamente por el padre */}
                          <div className="wc-spinning-inner" />
                        </div>
                      </ScaleFadeBorder>
                    )}

                  {/* SHIMMER */}
                  {Platform.OS === 'web' && focusArea === 'game_panel' && gamePanelFocusIndex === 2 && (
                    <View
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 1,
                        right: 1,
                        bottom: 0,
                        borderRadius: 15,
                        zIndex: 5,
                        overflow: 'hidden',
                      } as any}
                      pointerEvents="none"
                    >
                      {/* @ts-ignore */}
                      <div className="wc-shimmer-line2" />
                    </View>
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
                      rgba(207, 240, 255, 0.06) 50%,
                      rgba(255,255,255,0.02) 70%,
                      rgba(255,255,255,0.00) 90%,
                      rgba(0, 0, 0, 0) 100%
                    )
                  `,
                        pointerEvents: 'none',
                        borderRadius: 15,
                        zIndex: 1,
                        opacity: (focusArea === 'game_panel' && gamePanelFocusIndex === 2) ? 1 : 0,
                        transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    />
                  )}

                  {/* CONTENIDO */}
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      marginBottom: s(12),
                      gap: s(25),
                      zIndex: 2,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Image
                        source={require('@/assets/images/platino.png')}
                        style={{
                          width: s(28),
                          height: s(28),
                          resizeMode: 'contain',
                        }}
                      />
                      <Text style={{ color: '#FFF', fontSize: s(14), fontFamily: 'SSTBold', marginTop: s(15) }}>
                        {trophyCounts.platinum}
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Image
                        source={require('@/assets/images/oro.png')}
                        style={{
                          width: s(28),
                          height: s(28),
                          resizeMode: 'contain',
                        }}
                      />
                      <Text style={{ color: '#FFF', fontSize: s(14), fontFamily: 'SSTBold', marginTop: s(15) }}>
                        {trophyCounts.gold}
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Image
                        source={require('@/assets/images/plata.png')}
                        style={{
                          width: s(28),
                          height: s(28),
                          resizeMode: 'contain',
                        }}
                      />
                      <Text style={{ color: '#FFF', fontSize: s(14), fontFamily: 'SSTBold', marginTop: s(15) }}>
                        {trophyCounts.silver}
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Image
                        source={require('@/assets/images/bronce.png')}
                        style={{
                          width: s(28),
                          height: s(28),
                          resizeMode: 'contain',
                        }}
                      />
                      <Text style={{ color: '#FFF', fontSize: s(14), fontFamily: 'SSTBold', marginTop: s(15) }}>
                        {trophyCounts.bronze}
                      </Text>
                    </View>
                  </View>

                  <View style={{ zIndex: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(8), marginBottom: s(4) }}>
                      <Text
                        style={{
                          color: '#FFF',
                          fontSize: s(16),
                          fontFamily: 'SSTBold',
                        }}
                      >
                        {t('game.trophies')}
                      </Text>
                      {/* Source badge */}
                      {/* {achievementsSource === 'retro' && (
                    <View style={{
                      backgroundColor: 'rgba(255, 160, 0, 0.18)',
                      borderWidth: 1,
                      borderColor: 'rgba(255, 160, 0, 0.5)',
                      borderRadius: s(6),
                      paddingHorizontal: s(7),
                      paddingVertical: s(2),
                    }}>
                      <Text style={{ color: '#FFA000', fontSize: s(10), fontFamily: 'SSTBold', letterSpacing: 0.5 }}>
                        RetroAchievements
                      </Text>
                    </View>
                  )}
                  {achievementsSource === 'rpcs3' && (
                    <View style={{
                      backgroundColor: 'rgba(100, 180, 255, 0.15)',
                      borderWidth: 1,
                      borderColor: 'rgba(100, 180, 255, 0.4)',
                      borderRadius: s(6),
                      paddingHorizontal: s(7),
                      paddingVertical: s(2),
                    }}>
                      <Text style={{ color: '#64B4FF', fontSize: s(10), fontFamily: 'SSTBold', letterSpacing: 0.5 }}>
                        RPCS3
                      </Text>
                    </View>
                  )}
                  {achievementsSource === 'aw' && (
                    <View style={{
                      backgroundColor: 'rgba(120, 220, 120, 0.15)',
                      borderWidth: 1,
                      borderColor: 'rgba(120, 220, 120, 0.4)',
                      borderRadius: s(6),
                      paddingHorizontal: s(7),
                      paddingVertical: s(2),
                    }}>
                      <Text style={{ color: '#78DC78', fontSize: s(10), fontFamily: 'SSTBold', letterSpacing: 0.5 }}>
                        AchievementWatcher
                      </Text>
                    </View>
                  )}
                  {achievementsSource === 'steam' && (
                    <View style={{
                      backgroundColor: 'rgba(103, 193, 245, 0.15)',
                      borderWidth: 1,
                      borderColor: 'rgba(103, 193, 245, 0.4)',
                      borderRadius: s(6),
                      paddingHorizontal: s(7),
                      paddingVertical: s(2),
                    }}>
                      <Text style={{ color: '#67C1F5', fontSize: s(10), fontFamily: 'SSTBold', letterSpacing: 0.5 }}>
                        Steam
                      </Text>
                    </View>
                  )} */}
                    </View>

                    <Text style={{ color: '#ddddddff', fontFamily: 'SSTLight', fontSize: s(17) }}>
                      {t('game.trophiesCount', { count: achievementsLoading ? '…' : `${steamAchievements?.unlocked ?? 0}/${steamAchievements?.total ?? 0}` })}
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(10), marginTop: s(8) }}>
                      <View style={{ flex: 1, height: s(4), borderRadius: s(2), backgroundColor: 'rgba(255,255,255,0.22)', overflow: 'hidden' }}>
                        <View style={{ width: `${achievementsLoading ? 0 : trophyProgress}%`, height: '100%', backgroundColor: '#E7E9EE', borderRadius: s(2) }} />
                      </View>
                      <Text style={{ color: '#FFF', fontSize: s(16), fontFamily: 'SSTBold', minWidth: s(40), textAlign: 'right' }}>
                        {achievementsLoading ? '…' : `${trophyProgress}%`}
                      </Text>
                    </View>
                  </View>
                </TouchableOpacity>

                {/* Friends Playing Card */}
                <View
                  style={[
                    styles.infoCard,
                    { padding: s(16), minWidth: s(350), borderRadius: s(16) },
                    focusArea === 'game_panel' &&
                    gamePanelFocusIndex === 3 &&
                    styles.infoCardFocused,
                  ]}
                >
                  {Platform.OS === 'web' &&
                    focusArea === 'game_panel' &&
                    gamePanelFocusIndex === 3 && (
                      <ScaleFadeBorder fromScaleX={1.03} fromScaleY={1.08}>
                        <style>
                          {`
                          /* --- ANIMACIÓN 1: BORDE GIRATORIO CON BASE VISIBLE --- */
                        @keyframes wc-spin-border {
                          0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
                          100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
                        }
                        
                        .wc-spinning-container2 {
                          position: absolute;
                          top: 0px;
                          left: 0px;
                          right: 0px;
                          bottom: 0px;
                          border-radius: 15px;
                          z-index: 9999;
                          overflow: visible !important;

                          /* ─── AQUÍ OCURRE LA MAGIA DE LA MÁSCARA CUADRADA ─── */
                          /* 1. Definimos dos capas de gradientes básicos como máscaras */
                          -webkit-mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);
                          mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);

                          /* 2. El primer gradiente se expande hasta el borde (border-box). 
                                El segundo gradiente se queda solo en el contenido (padding-box) */
                          -webkit-mask-clip: border-box, padding-box;
                          mask-clip: border-box, padding-box;

                          /* 3. ¡RESTAR! Le decimos que excluya la capa del padding-box (el centro).
                                Nota: Webkit usa 'destination-out' y la propiedad estándar usa 'exclude' */
                          -webkit-mask-composite: destination-out;
                          mask-composite: exclude;

                          /* 4. El grosor del anillo se define por el "border" del contenedor */
                          border: 3px solid transparent; 
                        }

                        .wc-spinning-inner {
                          position: absolute;
                          top: 50%;
                          left: 50%;
                          width: 300%;
                          height: 600%;
                          animation: wc-spin-border 9.8s linear infinite;
                          
                          background: conic-gradient(
                            from 0deg,
                            rgba(255, 255, 255, 0.15) 0%,
                            rgba(255, 255, 255, 0.79) 28%,
                            rgba(180, 210, 255, 0.86) 33%,
                            rgba(220, 235, 255, 0.95) 48%,
                            rgba(255, 255, 255, 1.0) 50%,
                            rgba(223, 248, 182, 0.95) 52%,
                            rgba(180, 210, 255, 0.88) 57%,
                            rgba(255, 255, 255, 0.75) 62%,
                            rgba(255, 255, 255, 0.15) 100%
                          );
                          border-radius: 50%;
                        }

                          /* --- ANIMACIÓN 2: DESTELLO DIAGONAL MÁS LARGO Y SUAVE --- */
  @keyframes wc-content-shimmer {
    0% { transform: translate3d(-160%, -50%, 0) rotate(48deg); opacity: 0; }
    15% { opacity: 1; }
    50% { opacity: 1; }
    70% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
    100% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
  }
  .wc-shimmer-line2 {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 160%; 
    height: 420%; 
    background: linear-gradient(
      to right,
      transparent 0%,
      rgba(255, 255, 255, 0.01) 20%,
      rgba(255, 255, 255, 0.18) 50%, 
      rgba(255, 255, 255, 0.01) 80%,
      transparent 100%
    );
    animation: wc-content-shimmer 5s cubic-bezier(0.42, 0, 0.58, 1) infinite;
  }
                      `}
                        </style>

                        <div className="wc-spinning-container2">
                          {/* El gradiente cónico gira aquí adentro, siendo recortado perfectamente por el padre */}
                          <div className="wc-spinning-inner" />
                        </div>
                      </ScaleFadeBorder>
                    )}

                  {/* SHIMMER */}
                  {Platform.OS === 'web' && focusArea === 'game_panel' && gamePanelFocusIndex === 3 && (
                    <View
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 1,
                        right: 1,
                        bottom: 0,
                        borderRadius: 15,
                        zIndex: 5,
                        overflow: 'hidden',
                      } as any}
                      pointerEvents="none"
                    >
                      {/* @ts-ignore */}
                      <div className="wc-shimmer-line2" />
                    </View>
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
                      rgba(207, 240, 255, 0.06) 50%,
                      rgba(255,255,255,0.02) 70%,
                      rgba(255,255,255,0.00) 90%,
                      rgba(0, 0, 0, 0) 100%
                    )
                  `,
                        pointerEvents: 'none',
                        zIndex: 1,
                        borderRadius: 15,
                        opacity: (focusArea === 'game_panel' && gamePanelFocusIndex === 3) ? 1 : 0,
                        transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                        backdropFilter: 'blur(2px)',
                      }}
                    />
                  )}

                  {/* CONTENIDO */}
                  <View style={{ flexDirection: 'row', marginBottom: s(12), zIndex: 2 }}>
                    <Image
                      source={require('@/assets/images/amigos.png')}
                      style={{
                        width: s(35),
                        height: s(35),
                        resizeMode: 'contain',
                      }}
                    />
                  </View>

                  <View style={{ zIndex: 2 }}>
                    <Text
                      style={{
                        color: '#FFF',
                        fontSize: s(16),
                        fontFamily: 'SSTBold',
                        marginBottom: s(4),
                      }}
                    >
                      {t('game.friendsPlaying')}
                    </Text>

                    <Text style={{ color: '#ddddddff', fontFamily: 'SSTLight', fontSize: s(17) }}>
                      {t('game.friendsCount', { count: 5 })}
                    </Text>
                  </View>
                </View>

                {/* Music Player Card (only visible on media/spotify) */}
                {isMediaSection && (
                  <MusicPlayerCard
                    isFocused={focusArea === 'game_panel' && gamePanelFocusIndex === 4}
                  />
                )}
              </Animated.View>
            </Animated.View>
          )}

          {/* Phrase for media/spotify items */}
          {canPlay && isMediaSection && (
            <Animated.View
              key={`phrase-${activeIndex}`}
              entering={FadeInDown.duration(400).delay(120)}
              style={{ marginTop: s(20), paddingHorizontal: s(50), alignItems: 'flex-start' }}
            >
              <Text style={{ color: 'rgba(255,255,255,0.35)', fontSize: s(14), fontFamily: 'SSTMediumIt' }}>
                {t('game.musicQuote')}
              </Text>
            </Animated.View>
          )}

          {!canPlay && (
            <Animated.View style={[styles.musicQuoteContainer, { width: windowWidth }]} entering={FadeInDown.duration(800).delay(300)}>
              <Ionicons name="musical-notes-outline" size={s(28)} color="rgba(255,255,255,0.4)" style={{ marginBottom: s(12) }} />
              <Text style={{ color: 'rgba(255,255,255,0.35)', fontSize: s(14), fontFamily: 'SSTMediumIt' }}>
                {t('game.musicQuote')}
              </Text>
            </Animated.View>
          )}

          {/* Screenshots and Trailers row — hidden when achievements, news or metadata are focused */}
          {canPlay && !isMediaSection && !isMediaGallery && (
            <Animated.View style={sectionMediaStyle}>
              <View style={[styles.newsSectionWrapper, { width: windowWidth, marginTop: s(50) }]}>
                <Text style={{ color: '#FFF', fontSize: s(18), fontFamily: 'SSTMedium', marginBottom: s(16), paddingLeft: s(50) }}>{t('game.capturesAndTrailers')}</Text>

                <ScrollView
                  ref={mediaScrollRef}
                  horizontal
                  showsHorizontalScrollIndicator={steamMedia.length > 0}
                  scrollEnabled={steamMedia.length > 0}
                  nestedScrollEnabled
                  directionalLockEnabled
                  persistentScrollbar
                  contentContainerStyle={[styles.newsScrollContent, { paddingLeft: s(50), paddingRight: s(50) }]}
                >
                  {steamMedia.length === 0 && mediaLoading ? (
                    [0, 1, 2, 3].map((i) => (
                      <Animated.View key={`media-skeleton-${i}`} entering={FadeInDown.duration(350).delay(i * 60)}>
                        <ShimmerSkeletonCard width={s(500)} height={s(281)} borderRadius={8} />
                      </Animated.View>
                    ))
                  ) : steamMedia.length === 0 ? (
                    <View style={styles.newsLoadingRow}>
                      <Ionicons name="images-outline" size={14} color="rgba(255,255,255,0.25)" />
                      <Text style={styles.newsEmptyText}>{t('game.noCaptures')}</Text>
                    </View>
                  ) : (
                    steamMedia.map((item, idx) => {
                      const isMediaFocused = focusArea === 'game_panel' && gamePanelFocusIndex === 100 + idx;
                      return (
                        <Animated.View key={item.id} entering={FadeInDown.duration(380).delay(Math.min(idx, 8) * 45)}>
                          <TouchableOpacity
                            style={[styles.newsCard, { width: s(500), height: s(281) }, isMediaFocused && styles.newsCardFocused]}
                            activeOpacity={0.8}
                            onPress={() => {
                              setGamePanelFocusIndex(100 + idx);
                              setSelectedMediaIndex(idx);
                            }}
                          >

                            {Platform.OS === 'web' &&
                              focusArea === 'game_panel' &&
                              gamePanelFocusIndex === 100 + idx && (
                                <ScaleFadeBorder fromScaleX={1.03} fromScaleY={1.08}>
                                  <style>
                                    {`
                          /* --- ANIMACIÓN 1: BORDE GIRATORIO CON BASE VISIBLE --- */
                        @keyframes wc-spin-border {
                          0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
                          100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
                        }
                        
                        .wc-spinning-container2 {
                          position: absolute;
                          top: 0px;
                          left: 0px;
                          right: 0px;
                          bottom: 0px;
                          border-radius: 8px;
                          z-index: 9999;
                          overflow: visible !important;

                          /* ─── AQUÍ OCURRE LA MAGIA DE LA MÁSCARA CUADRADA ─── */
                          /* 1. Definimos dos capas de gradientes básicos como máscaras */
                          -webkit-mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);
                          mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);

                          /* 2. El primer gradiente se expande hasta el borde (border-box). 
                                El segundo gradiente se queda solo en el contenido (padding-box) */
                          -webkit-mask-clip: border-box, padding-box;
                          mask-clip: border-box, padding-box;

                          /* 3. ¡RESTAR! Le decimos que excluya la capa del padding-box (el centro).
                                Nota: Webkit usa 'destination-out' y la propiedad estándar usa 'exclude' */
                          -webkit-mask-composite: destination-out;
                          mask-composite: exclude;

                          /* 4. El grosor del anillo se define por el "border" del contenedor */
                          border: 3px solid transparent; 
                        }

                        .wc-spinning-inner {
                          position: absolute;
                          top: 50%;
                          left: 50%;
                          width: 300%;
                          height: 600%;
                          animation: wc-spin-border 9.8s linear infinite;
                          
                          background: conic-gradient(
                            from 0deg,
                            rgba(255, 255, 255, 0.15) 0%,
                            rgba(255, 255, 255, 0.79) 28%,
                            rgba(180, 210, 255, 0.86) 33%,
                            rgba(220, 235, 255, 0.95) 48%,
                            rgba(255, 255, 255, 1.0) 50%,
                            rgba(223, 248, 182, 0.95) 52%,
                            rgba(180, 210, 255, 0.88) 57%,
                            rgba(255, 255, 255, 0.75) 62%,
                            rgba(255, 255, 255, 0.15) 100%
                          );
                          border-radius: 50%;
                        }

                          /* --- ANIMACIÓN 2: DESTELLO DIAGONAL MÁS LARGO Y SUAVE --- */
  @keyframes wc-content-shimmer {
    0% { transform: translate3d(-160%, -50%, 0) rotate(48deg); opacity: 0; }
    15% { opacity: 1; }
    50% { opacity: 1; }
    70% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
    100% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
  }
  .wc-shimmer-line2 {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 160%; 
    height: 420%; 
    background: linear-gradient(
      to right,
      transparent 0%,
      rgba(255, 255, 255, 0.01) 20%,
      rgba(255, 255, 255, 0.18) 50%, 
      rgba(255, 255, 255, 0.01) 80%,
      transparent 100%
    );
    animation: wc-content-shimmer 5s cubic-bezier(0.42, 0, 0.58, 1) infinite;
  }
                      `}
                                  </style>

                                  <div className="wc-spinning-container2">
                                    {/* El gradiente cónico gira aquí adentro, siendo recortado perfectamente por el padre */}
                                    <div className="wc-spinning-inner" />
                                  </div>
                                </ScaleFadeBorder>
                              )}

                            {/* SHIMMER */}
                            {Platform.OS === 'web' && focusArea === 'game_panel' && gamePanelFocusIndex === 100 + idx && (
                              <View
                                style={{
                                  position: 'absolute',
                                  top: 0,
                                  left: 1,
                                  right: 1,
                                  bottom: 0,
                                  borderRadius: 8,
                                  zIndex: 5,
                                  overflow: 'hidden',
                                } as any}
                                pointerEvents="none"
                              >
                                {/* @ts-ignore */}
                                <div className="wc-shimmer-line2" />
                              </View>
                            )}
                            {/* DEGRADADO NEGRO (al estar enfocadas) */}
                            {Platform.OS === 'web' && (
                              <div
                                style={{
                                  position: 'absolute',
                                  inset: 0,
                                  background: 'linear-gradient(180deg, rgba(0, 0, 0, 0) 30%, rgba(0, 0, 0, 0.85) 100%)',
                                  pointerEvents: 'none',
                                  zIndex: 1,
                                  opacity: isMediaFocused ? 1 : 0,
                                  transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                                }}
                              />
                            )}
                            {/* Thumbnail */}
                            <View style={[styles.newsCardThumbnail, { height: s(281) }]}>
                              <Image
                                source={{ uri: item.thumbnail }}
                                style={{ width: '100%', height: '100%' }}
                                contentFit="cover"
                                cachePolicy="memory-disk"
                                transition={{ effect: 'cross-dissolve', duration: 250 }}
                              />
                              {/* Play badge para trailers */}
                              {item.type === 'movie' && (
                                <View style={styles.mediaPlayBadge}>
                                  <Ionicons name="play-circle" size={s(32)} color="rgba(255,255,255,0.92)" />
                                </View>
                              )}
                            </View>
                          </TouchableOpacity>
                        </Animated.View>
                      );
                    })
                  )}
                </ScrollView>
              </View>
            </Animated.View>
          )}

          {/* Achievements row — hidden when news or metadata are focused */}
          {canPlay && !isMediaSection && !isMediaGallery && steamAchievements && steamAchievements.achievements.length > 0 && (
            <Animated.View style={sectionAchieveStyle}>
              <View style={[styles.newsSectionWrapper, { width: windowWidth, marginTop: s(30) }]}>
                {/* Título + badge de fuente */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(10), marginBottom: s(16), paddingLeft: s(50) }}>
                  <Text style={{ color: '#FFF', fontSize: s(18), fontFamily: 'SSTMedium' }}>
                    {t('game.trophies')}
                  </Text>
                  {achievementsSource === 'aw' && (
                    <View style={{ backgroundColor: 'rgba(255,200,80,0.18)', borderRadius: s(6), paddingHorizontal: s(8), paddingVertical: s(2) }}>
                      <Text style={{ color: 'rgba(255,200,80,0.9)', fontSize: s(11), fontFamily: 'SSTMedium' }}>
                        AchievementWatcher
                      </Text>
                    </View>
                  )}
                  {achievementsSource === 'retro' && (
                    <View style={{ backgroundColor: 'rgba(255,160,0,0.18)', borderRadius: s(6), paddingHorizontal: s(8), paddingVertical: s(2) }}>
                      <Text style={{ color: 'rgba(255,190,80,0.95)', fontSize: s(11), fontFamily: 'SSTMedium' }}>
                        RetroAchievements
                      </Text>
                    </View>
                  )}
                  {achievementsSource === 'rpcs3' && (
                    <View style={{ backgroundColor: 'rgba(0,160,255,0.18)', borderRadius: s(6), paddingHorizontal: s(8), paddingVertical: s(2) }}>
                      <Text style={{ color: 'rgba(100,200,255,0.9)', fontSize: s(11), fontFamily: 'SSTMedium' }}>
                        RPCS3
                      </Text>
                    </View>
                  )}
                </View>
                <ScrollView
                  ref={achievementsScrollRef}
                  horizontal
                  showsHorizontalScrollIndicator
                  scrollEnabled
                  nestedScrollEnabled
                  directionalLockEnabled
                  persistentScrollbar
                  contentContainerStyle={[styles.newsScrollContent, { paddingLeft: s(50), paddingRight: s(50) }]}
                >
                  {steamAchievements.achievements.map((achievement, idx) => {
                    const globalPercentage = Number(achievement.globalPercentage);
                    const hasGlobalPercentage = Number.isFinite(globalPercentage);
                    const isAchievementFocused = focusArea === 'game_panel' && gamePanelFocusIndex === 200 + idx;
                    return (
                      <TouchableOpacity
                        key={achievement.apiName}
                        onPress={() => setGamePanelFocusIndex(200 + idx)}
                        activeOpacity={0.8}
                        style={{
                          width: s(250),
                          height: s(180),
                          borderRadius: s(12),
                          overflow: 'hidden',
                          padding: s(16),
                          justifyContent: 'flex-end',
                          backgroundColor: achievement.achieved ? 'rgba(29, 37, 52, 0.96)' : 'rgba(18, 20, 27, 0.96)',
                          position: 'relative',
                        }}
                      >
                        {isAchievementFocused && <SpinningBorderLogros size={s(250)} fromScaleX={1.03} fromScaleY={1.08} />}
                        <Image
                          source={{ uri: achievement.achieved ? achievement.icon : achievement.lockedIcon }}
                          style={{ position: 'absolute', top: s(16), right: s(16), width: s(68), height: s(68), borderRadius: s(8), opacity: achievement.achieved ? 1 : 0.34 }}
                          contentFit="cover"
                          cachePolicy="memory-disk"
                          transition={{ effect: 'cross-dissolve', duration: 250 }}
                        />
                        {!achievement.achieved && (
                          <View style={{ position: 'absolute', top: s(35), right: s(35), zIndex: 1 }}>
                            <Ionicons name="lock-closed" size={s(28)} color="rgba(255,255,255,0.88)" />
                          </View>
                        )}
                        <Text style={{ color: achievement.achieved ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.45)', fontSize: s(11), fontFamily: 'SSTMedium', marginBottom: s(4) }}>
                          {achievement.achieved ? t('game.trophiesUnlock') : t('game.trophiesLock')}{hasGlobalPercentage ? ` · ${globalPercentage.toFixed(1)}%` : ''}
                        </Text>
                        <Text numberOfLines={1} style={{ color: '#FFF', fontSize: s(17), fontFamily: 'SSTBold', marginBottom: s(5) }}>
                          {achievement.name}
                        </Text>
                        <Text numberOfLines={2} style={{ color: 'rgba(255,255,255,0.62)', fontSize: s(12), lineHeight: s(16), fontFamily: 'SSTLight' }}>
                          {achievement.description || (achievement.achieved ? 'Logro conseguido' : t('game.trophiesDesc'))}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            </Animated.View>
          )}

          {/* Steam News row — hidden when metadata (descripciones) is focused */}
          {canPlay && !isMediaSection && !isMediaGallery && activeUser?.settings?.showNews !== false && (
            <Animated.View style={sectionNewsStyle}>
              <View style={[styles.newsSectionWrapper, { width: windowWidth }]}>
                <Text style={{ color: '#FFF', fontSize: s(18), fontFamily: 'SSTMedium', marginBottom: s(16), paddingLeft: s(50) }}>{t('game.latestNews')}</Text>

                {steamNews.length === 0 ? (
                  <View style={[styles.newsLoadingRow, { paddingLeft: s(50) }]}>
                    <Ionicons name="newspaper-outline" size={14} color="rgba(255,255,255,0.25)" />
                    <Text style={styles.newsEmptyText}>{t('game.noNews')}</Text>
                  </View>
                ) : (
                  <ScrollView
                    ref={newsScrollRef}
                    horizontal
                    showsHorizontalScrollIndicator
                    scrollEnabled
                    nestedScrollEnabled
                    directionalLockEnabled
                    persistentScrollbar
                    contentContainerStyle={[styles.newsScrollContent, { paddingLeft: s(50), paddingRight: s(50) }]}
                  >
                    {steamNews.slice(0, 8).map((news, idx) => {
                      const isNewsFocused = focusArea === 'game_panel' && gamePanelFocusIndex === 4 + idx;
                      const fallbackItem = activeItem?.isLastPlayed ? lastPlayedGame : activeItem;
                      return (
                        <TouchableOpacity
                          key={news.gid}
                          style={[styles.newsCard2, { width: s(320) }, isNewsFocused && styles.newsCardFocused]}
                          activeOpacity={0.8}
                          onPress={() => { if (news.url) Linking.openURL(news.url); }}
                        >
                          {Platform.OS === 'web' &&
                            focusArea === 'game_panel' &&
                            gamePanelFocusIndex === 4 + idx && (
                              <ScaleFadeBorder fromScaleX={1.03} fromScaleY={1.08}>
                                <style>
                                  {`
                          /* --- ANIMACIÓN 1: BORDE GIRATORIO CON BASE VISIBLE --- */
                        @keyframes wc-spin-border {
                          0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
                          100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
                        }
                        
                        .wc-spinning-container2 {
                          position: absolute;
                          top: 0px;
                          left: 0px;
                          right: 0px;
                          bottom: 0px;
                          border-radius: 8px;
                          z-index: 9999;
                          overflow: visible !important;

                          /* ─── AQUÍ OCURRE LA MAGIA DE LA MÁSCARA CUADRADA ─── */
                          /* 1. Definimos dos capas de gradientes básicos como máscaras */
                          -webkit-mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);
                          mask-image: linear-gradient(#fff, #fff), linear-gradient(#fff, #fff);

                          /* 2. El primer gradiente se expande hasta el borde (border-box). 
                                El segundo gradiente se queda solo en el contenido (padding-box) */
                          -webkit-mask-clip: border-box, padding-box;
                          mask-clip: border-box, padding-box;

                          /* 3. ¡RESTAR! Le decimos que excluya la capa del padding-box (el centro).
                                Nota: Webkit usa 'destination-out' y la propiedad estándar usa 'exclude' */
                          -webkit-mask-composite: destination-out;
                          mask-composite: exclude;

                          /* 4. El grosor del anillo se define por el "border" del contenedor */
                          border: 3px solid transparent; 
                        }

                        .wc-spinning-inner {
                          position: absolute;
                          top: 50%;
                          left: 50%;
                          width: 300%;
                          height: 600%;
                          animation: wc-spin-border 9.8s linear infinite;
                          
                          background: conic-gradient(
                            from 0deg,
                            rgba(255, 255, 255, 0.15) 0%,
                            rgba(255, 255, 255, 0.79) 28%,
                            rgba(180, 210, 255, 0.86) 33%,
                            rgba(220, 235, 255, 0.95) 48%,
                            rgba(255, 255, 255, 1.0) 50%,
                            rgba(223, 248, 182, 0.95) 52%,
                            rgba(180, 210, 255, 0.88) 57%,
                            rgba(255, 255, 255, 0.75) 62%,
                            rgba(255, 255, 255, 0.15) 100%
                          );
                          border-radius: 50%;
                        }

                          /* --- ANIMACIÓN 2: DESTELLO DIAGONAL MÁS LARGO Y SUAVE --- */
  @keyframes wc-content-shimmer {
    0% { transform: translate3d(-160%, -50%, 0) rotate(48deg); opacity: 0; }
    15% { opacity: 1; }
    50% { opacity: 1; }
    70% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
    100% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
  }
  .wc-shimmer-line2 {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 160%; 
    height: 420%; 
    background: linear-gradient(
      to right,
      transparent 0%,
      rgba(255, 255, 255, 0.01) 20%,
      rgba(255, 255, 255, 0.18) 50%, 
      rgba(255, 255, 255, 0.01) 80%,
      transparent 100%
    );
    animation: wc-content-shimmer 5s cubic-bezier(0.42, 0, 0.58, 1) infinite;
  }
                      `}
                                </style>

                                <div className="wc-spinning-container2">
                                  {/* El gradiente cónico gira aquí adentro, siendo recortado perfectamente por el padre */}
                                  <div className="wc-spinning-inner" />
                                </div>
                              </ScaleFadeBorder>
                            )}

                          {/* SHIMMER */}
                          {Platform.OS === 'web' && focusArea === 'game_panel' && gamePanelFocusIndex === 4 + idx && (
                            <View
                              style={{
                                position: 'absolute',
                                top: 0,
                                left: 1,
                                right: 1,
                                bottom: 0,
                                borderRadius: 8,
                                zIndex: 5,
                                overflow: 'hidden',
                              } as any}
                              pointerEvents="none"
                            >
                              {/* @ts-ignore */}
                              <div className="wc-shimmer-line2" />
                            </View>
                          )}
                          {/* DEGRADADO NEGRO (al estar enfocadas) */}
                          {Platform.OS === 'web' && (
                            <div
                              style={{
                                position: 'absolute',
                                inset: 0,
                                background: 'linear-gradient(180deg, rgba(0, 0, 0, 0) 30%, rgba(0, 0, 0, 0.85) 100%)',
                                pointerEvents: 'none',
                                zIndex: 1,
                                opacity: isNewsFocused ? 1 : 0,
                                transition: 'opacity 450ms cubic-bezier(0.22, 1, 0.36, 1)',
                              }}
                            />
                          )}

                          {/* SHIMMER (al estar enfocadas) */}
                          {Platform.OS === 'web' && isNewsFocused && (
                            <div
                              className="widget-shimmer-line"
                              style={{
                                animationDuration: '7s',
                                opacity: 0.8,
                              }}
                            />
                          )}
                          <View style={[styles.newsCardThumbnail, { height: s(281) }]}>
                            <Image
                              source={
                                news.image_url
                                  ? { uri: news.image_url }
                                  : (fallbackItem?.backgroundImage ?? fallbackItem?.image ?? require('@/assets/images/FondoDefault2.jpg'))
                              }
                              style={{ width: '100%', height: '100%', opacity: news.image_url ? 1 : 0.4 }}
                              contentFit="cover"
                            />
                          </View>
                          <View style={styles.newsCardContent}>
                            <Text style={styles.newsCardTitle} numberOfLines={1}>{news.title}</Text>
                          </View>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            </Animated.View>
          )}

          {/* Ficha de metadatos estilo PS5 (opcional desde Accesibilidad) */}
          {canPlay && !isMediaSection && !isMediaGallery && activeUser?.settings?.showGameMetadata !== false && playtimeItem && (
            <GameMetadataSection
              item={playtimeItem}
              language={language}
              windowWidth={windowWidth}
              windowHeight={windowHeight}
              sources={resolveFieldSyncPreferences(activeUser?.settings?.syncPreferences)}
              isFocused={focusArea === 'game_panel' && gamePanelFocusIndex === 300}
            />
          )}
        </React.Fragment>
      ) : null}
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  gameInfoPanel: {
    paddingLeft: 150,
    paddingTop: 1,
    maxWidth: '100%' as any,
  },
  gameLogo: {
    width: 400,
    height: 220,
    marginBottom: 15,
  },
  gameTitle: {
    color: '#FFFFFF',
    fontSize: 38,
    fontFamily: 'SSTLight',
    fontWeight: '300',
    letterSpacing: -0.5,
    marginBottom: 10,
    textShadowColor: 'rgba(0,0,0,0.8)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },
  actionButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },

  mainActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },

  playtimeWrapper: {
    alignItems: 'flex-start',
    marginRight: 100,
  },
  playBtn: {
    backgroundColor: '#9999991c',
    paddingHorizontal: 52,
    paddingVertical: 14,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
    width: 320,
    height: 65,
  },
  playBtnText: {
    color: '#FFFFFF',
    fontSize: 25,
    fontFamily: 'SSTBold',
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  moreBtn: {
    backgroundColor: '#9999991c',
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0,
  },
  moreBtnText: {
    color: '#FFFFFF',
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 20,
    marginTop: -4,
  },
  playBtnFocused: {
    backgroundColor: '#FFFFFF',
    //outlineStyle: 'solid',
    //outlineWidth: 2,
    //outlineColor: '#929292ff',
    //outlineOffset: 1,
  } as any,
  playBtnTextFocused: {
    color: '#111111',
  },
  moreBtnFocused: {
    backgroundColor: '#FFFFFF',
  } as any,
  moreBtnTextFocused: {
    color: '#111111',
  },
  playtimeContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: 'rgba(1, 1, 2, 0.84)',
  },
  playtimeText: {
    color: 'rgba(255, 255, 255, 0.97)',
    fontFamily: 'SSTLight',
    fontWeight: '600',
  },
  infoCardsRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 20,
    width: '90%',
  },
  infoCard: {
    padding: 16,
    borderRadius: 16,
    backgroundColor: 'var(--wps-accent-widgets, #0d1015)',
    //borderWidth: 1,
    //borderColor: 'rgba(255,255,255,0.05)',
    minWidth: 350,
    justifyContent: 'center',
    overflow: 'visible',
    position: 'relative',
  } as any,
  infoCardFocused: {
    //borderColor: 'rgba(255, 255, 255, 0.64)',
    //borderWidth: 1.5,
  } as any,
  newsSectionWrapper: {
    marginTop: 30,
    marginLeft: -50,
  },
  newsScrollContent: {
    gap: 16,
  },
  newsCard: {
    width: 500,
    height: 250,
    borderRadius: 8,
    backgroundColor: 'rgba(199, 199, 226, 0.04)',
    overflow: 'hidden',
    //borderWidth: 1.5,
    borderColor: 'transparent',
    position: 'relative',
  } as any,
  newsCard2: {
    width: 320,
    borderRadius: 8,
    backgroundColor: 'rgba(20,20,30,0.4)',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'transparent',
    position: 'relative',
  } as any,
  newsCardFocused: {
    //borderColor: 'rgba(255, 255, 255, 0.49)',
    //borderWidth: 2,
    backgroundColor: 'rgba(35,35,45,0.6)',
  } as any,
  newsCardThumbnail: {
    width: '100%',
    height: 281,
    backgroundColor: '#333',
    position: 'relative',
  },
  newsCardContent: {
    padding: 12,
    zIndex: 2,
  },
  newsCardTitle: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '500',
    lineHeight: 20,
    marginBottom: 6,
  },
  newsLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
  },
  newsEmptyText: {
    color: 'rgba(255,255,255,0.25)',
    fontSize: 11,
    fontStyle: 'italic',
  },
  musicQuoteContainer: {
    marginTop: 20,
    paddingHorizontal: 50,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaPlayBadge: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
    zIndex: 2,
  },
  downloadContainer: {
    backgroundColor: '#9999991c',
    justifyContent: 'center',
    width: 320,
    height: 65,
    borderRadius: 28,
    paddingHorizontal: 24,
  },
  downloadHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  downloadLabel: {
    color: '#FFFFFF',
    fontFamily: 'SSTBold',
    letterSpacing: 0.3,
  },
  downloadPercent: {
    color: 'rgba(255,255,255,0.85)',
    fontFamily: 'SSTBold',
  },
  downloadTrack: {
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
    overflow: 'hidden',
  },
  downloadFill: {
    height: '100%',
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
  },
});

export default React.memo(GameInfoPanel);