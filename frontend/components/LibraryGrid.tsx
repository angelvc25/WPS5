import { PLATFORM_ICONS, PLATFORM_IDS, RETRO_SYSTEMS, isRetroPlatform } from '@/constants/platforms';
import { useTranslation } from '@/contexts/LanguageContext';
import { isEpicGame, isEpicGameInstalled } from '@/services/epicLaunchService';
import { isSteamGame, isSteamGameInstalled } from '@/services/steamLaunchService';
import { isXboxGame } from '@/services/xboxLaunchService';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import React, { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Image as RNImage, ScrollView, StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import Animated, { FadeInDown, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { ConsoleItem } from '../app/(tabs)/index';
import ErrorBoundary from './ErrorBoundary';
import GameDetailView from './GameDetailView';
import RadarFocusWrapper from './RadarFocusWrapper';

interface LibraryGridProps {
  games: ConsoleItem[];
  isFocused?: boolean;
  focusedIndex?: number;
  onItemPress?: (index: number, game: ConsoleItem) => void;
  onLaunch?: (id: string, path: string) => void;
  onRefresh?: (updatedGame?: any) => void;
  isLaunching?: boolean;
  inputMode?: 'keyboard' | 'gamepad';
  onDetailVisibilityChange?: (isVisible: boolean) => void;
  activeTab?: string;
  onTabChange?: (tab: string) => void;
  isLoading?: boolean;
  installedSteamAppIds?: Set<string> | null;
  // gridActive: true cuando el foco real está sobre las tarjetas del grid
  // (no sobre las pestañas). isFocused sigue indicando "estás dentro de la
  // sección de biblioteca" (controla si se muestran las pestañas).
  gridActive?: boolean;
  // tabsFocused: true cuando el foco de teclado/mando está sobre la fila de
  // pestañas (Instalados | Tu Colección) en lugar de sobre el grid.
  tabsFocused?: boolean;
  // filterButtonFocused: true cuando el foco de teclado/mando está sobre el
  // botón de filtro (nueva zona de foco, a la izquierda del grid).
  filterButtonFocused?: boolean;
  // Avisa al padre cuando el panel de filtros se abre/cierra, para que
  // pueda pausar su propio manejo de teclado/mando mientras está abierto
  // (mismo patrón que onDetailVisibilityChange).
  onFilterPanelVisibilityChange?: (isVisible: boolean) => void;
  // Notifica al padre la lista de juegos REALMENTE visible (ya ordenada y
  // filtrada por pestaña/plataforma/fuente). El padre debe usar esta lista
  // — y no la prop `games` original — para resolver índices de foco
  // (teclado/mando), o el juego abierto no coincidirá con la tarjeta
  // resaltada cuando haya un filtro activo.
  onVisibleGamesChange?: (games: ConsoleItem[]) => void;
  // Callback para abrir el menú contextual en un juego de la biblioteca.
  // cardRect: bounding rect de la tarjeta (para posicionar el menú al lado).
  onOpenContextMenu?: (index: number, game: ConsoleItem, cardRect?: { left: number; top: number; width: number; height: number }) => void;
  // Callback para recargar la librería (sincronización manual de Epic/Steam/Xbox)
  onReloadLibrary?: () => Promise<void> | void;
  // true cuando el foco de teclado/mando está sobre el botón de recarga
  reloadButtonFocused?: boolean;
  // Custom user collections to show as extra tabs
  collections?: Array<{ id: string; name: string }>;
  // Game IDs for the currently active collection tab
  collectionGameIds?: string[];
}

// Métodos expuestos para que el componente padre (dueño del estado de foco
// y del listener de teclado/mando) pueda controlar el botón de filtro y su
// panel como una zona de foco más, igual que ya hace con el grid y las
// pestañas.
export interface LibraryGridHandle {
  // Abre/cierra el panel de filtros (equivalente a "pulsar" el botón
  // cuando filterButtonFocused === true).
  activateFilterButton: () => void;
  // Mueve la selección dentro del panel de filtros ya abierto.
  movePanelSelection: (direction: 'up' | 'down') => void;
  // Activa la fila actualmente seleccionada dentro del panel
  // (equivalente a pulsar Cross/A o Enter sobre ella).
  activatePanelSelection: () => void;
  // Cierra el panel de filtros (equivalente a Circle/B o Escape).
  closeFilterPanel: () => void;
  isFilterPanelOpen: () => boolean;
  // Cierra el detalle interno del juego.
  closeDetail: () => void;
  isDetailOpen: () => boolean;
  // Obtiene las coordenadas en ventana de la tarjeta enfocada
  getActiveCardCoords: (callback: (coords: { left: number; top: number; width: number; height: number }) => void) => void;
  // Activa el botón de recarga de librería (equivalente a pulsar Enter sobre él)
  activateReloadButton: () => void;
}

const COLUMNS = 5;
const FILTER_RAIL_WIDTH = 88;

// ─── SpinningBorder Component (adapted for square/library cards) ──────────────
// Web-only: conic-gradient spinning halo + diagonal shimmer sweep.
// Placed INSIDE the card's TouchableOpacity so it inherits transforms.
//
// Los keyframes se inyectan UNA sola vez para toda la app. Antes se creaba un
// <style> por tarjeta con 2 @keyframes únicos, de modo que cada cambio de
// foco montaba y desmontaba ese <style> y obligaba al navegador a reparsear
// la hoja de estilos (keyframes + conic-gradient) entero.
const LIB_SPIN_STYLE_ID = 'wps5-library-spin-styles';

const LIB_SPIN_CSS = `
  /* --- SPINNING HALO ANIMATION --- */
  @keyframes lib-spin-border {
    0%   { transform: translate3d(-50%, -50%, 0) rotate(0deg); }
    100% { transform: translate3d(-50%, -50%, 0) rotate(360deg); }
  }
  .lib-spinning-inner {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 250%;
    height: 250%;
    will-change: transform;
    animation: lib-spin-border 9.8s linear infinite;
    background: conic-gradient(
      from 0deg,
      rgba(255, 255, 255, 0.10) 0%,
      var(--wps-accent, rgba(255, 255, 255, 0.79)) 28%,
      var(--wps-accent-glow, rgba(180, 210, 255, 0.86)) 33%,
      rgba(220, 235, 255, 0.95) 48%,
      rgba(255, 255, 255, 1.0)  50%,
      var(--wps-accent, rgba(223, 248, 182, 0.95)) 52%,
      var(--wps-accent-glow, rgba(180, 210, 255, 0.88)) 57%,
      rgba(255, 255, 255, 0.75) 62%,
      rgba(255, 255, 255, 0.10) 100%
    );
    border-radius: 50%;
  }

  /* --- DIAGONAL SHIMMER SWEEP ANIMATION --- */
  @keyframes lib-shimmer {
    0%   { transform: translate3d(-160%, -50%, 0) rotate(48deg); opacity: 0; }
    15%  { opacity: 1; }
    50%  { opacity: 1; }
    70%  { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
    100% { transform: translate3d(130%, -50%, 0) rotate(48deg); opacity: 0; }
  }
  .lib-shimmer-line {
    position: absolute;
    top: 50%;
    left: 50%;
    width: 140%;
    height: 420%;
    background: linear-gradient(
      to right,
      transparent 0%,
      rgba(255, 255, 255, 0.01) 20%,
      rgba(255, 255, 255, 0.15) 50%,
      rgba(255, 255, 255, 0.01) 80%,
      transparent 100%
    );
    animation: lib-shimmer 5s cubic-bezier(0.42, 0, 0.58, 1) infinite;
  }
`;

const SpinningBorder = () => {
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    if (document.getElementById(LIB_SPIN_STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = LIB_SPIN_STYLE_ID;
    style.textContent = LIB_SPIN_CSS;
    document.head.appendChild(style);
  }, []);

  if (Platform.OS !== 'web') return null;

  // Fase global de las animaciones: el ángulo del halo y la posición del
  // shimmer se derivan de la hora actual, no del tiempo de vida del elemento.
  // Antes cada tarjeta nueva reiniciaba sus animaciones desde 0, así que al
  // mover el foco el barrido saltaba de golpe (se veía como un parpadeo).
  // Con el retardo negativo todas las tarjetas van en fase y el movimiento
  // entre ellas es continuo.
  const now = Date.now();
  const haloDelay = `-${(now % 9800) / 1000}s`;
  const shimmerDelay = `-${(now % 5000) / 1000}s`;

  return (
    <>
      {/* LAYER 1: Spinning halo behind the card */}
      <View
        style={{
          position: 'absolute',
          top: -5,
          left: -5,
          right: -5,
          bottom: -5,
          borderRadius: 10,
          zIndex: -1,
          overflow: 'hidden',
        } as any}
        pointerEvents="none"
      >
        {/* @ts-ignore */}
        <div className="lib-spinning-inner" style={{ animationDelay: haloDelay }} />
      </View>

      {/* LAYER 2: Diagonal shimmer sweep over the card surface */}
      <View
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: 16,
          zIndex: 5,
          overflow: 'hidden',
        } as any}
        pointerEvents="none"
      >
        {/* @ts-ignore */}
        <div className="lib-shimmer-line" style={{ animationDelay: shimmerDelay }} />
      </View>
    </>
  );
};

// ─── CardSurface ─────────────────────────────────────────────────────────────
// Antes TODAS las tarjetas de la rejilla usaban <BlurView>, es decir
// `backdrop-filter: saturate(180%) blur(Npx)`. Cada elemento con
// backdrop-filter crea su propia "backdrop root", que hay que rasterizar de
// nuevo cada vez que cambia lo que hay detrás (vídeo de fondo, animaciones
// de las tarjetas contiguas...). Con ~35 tarjetas visibles eso hundía el
// compositor.
//
// Ahora solo la tarjeta enfocada mantiene el desenfoque (que es la que se
// está viendo en detalle); el resto usa un fondo equivalente sin
// backdrop-filter, con el mismo tinte oscuro que aplicaba el BlurView.
const CardSurface = ({
  focused,
  style,
  children,
}: {
  focused: boolean;
  style: any;
  children: React.ReactNode;
}) => {
  // IMPORTANTE: el tipo de elemento NO puede cambiar entre enfocada y no
  // enfocada. Antes se alternaba <BlurView> y <View>: al ser componentes
  // distintos, React DESMONTABA y REMONTABA todo el contenido de la tarjeta
  // (imagen, iconos y overlays) en cada cambio de foco. La imagen se
  // volvía a crear y durante un frame se veía el fondo negro de la tarjeta,
  // además de aparecer un backdrop-filter nuevo (que Chromium rasteriza en
  // negro el primer frame). De ahí el "espabilón" al moverse entre juegos.
  //
  // Ahora la tarjeta es siempre un <View> y el desenfoque se pinta como una
  // capa aparte sólo en la tarjeta enfocada: el contenido nunca se remonta
  // y sigue habiendo un único backdrop-filter en toda la rejilla.
  return (
    <View style={[style, !focused && styles.gameCardFlat]}>
      {focused && (
        <BlurView
          intensity={45}
          tint="dark"
          style={StyleSheet.absoluteFill}
          pointerEvents="none"
        />
      )}
      {children}
    </View>
  );
};

const SlidingGameTitle = ({
  title,
  focused,
}: {
  title: string;
  focused: boolean;
}) => {
  const shouldScroll = title.length > 18;

  const translateX = useSharedValue(0);

  useEffect(() => {
    if (!shouldScroll) return;

    if (focused) {
      translateX.value = 0;

      translateX.value = withDelay(
        2000,
        withTiming(-300, {
          duration: 8000,
        })
      );
    } else {
      translateX.value = withTiming(0, {
        duration: 250,
      });
    }
  }, [focused, shouldScroll]);

  useEffect(() => {
    if (!focused || !shouldScroll) return;

    const interval = setInterval(() => {
      translateX.value = 0;

      translateX.value = withDelay(
        100,
        withTiming(-300, {
          duration: 8000,
        })
      );
    }, 8100);

    return () => clearInterval(interval);
  }, [focused, shouldScroll]);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  // ─── Texto corto: normal ─────────────────────────────
  if (!shouldScroll) {
    return (
      <View style={styles.gameTitleWrapper}>
        <Text
          numberOfLines={1}
          style={styles.gameTitleCentered}
        >
          {title}
        </Text>
      </View>
    );
  }

  // ─── Texto largo: marquee infinito ──────────────────
  return (
    <View style={styles.gameTitleWrapper}>
      <Animated.View
        style={[
          {
            flexDirection: 'row',
            width: 1000,
          },
          animatedStyle,
        ]}
      >
        <Text style={styles.gameTitleMarquee}>
          {title}
        </Text>

        <Text style={styles.gameTitleMarquee}>
          {title}
        </Text>
      </Animated.View>
    </View>
  );
};

const LibraryGrid = forwardRef<LibraryGridHandle, LibraryGridProps>(function LibraryGrid({
  games = [], // Aseguramos un fallback vacío por si viene undefined
  isFocused = false,
  focusedIndex = 0,
  onItemPress,
  onLaunch,
  onRefresh,
  isLaunching = false,
  inputMode = 'keyboard',
  onDetailVisibilityChange,
  activeTab = 'installed',
  onTabChange,
  isLoading = false,
  installedSteamAppIds = null,
  gridActive = isFocused,
  tabsFocused = false,
  filterButtonFocused = false,
  onFilterPanelVisibilityChange,
  onVisibleGamesChange,
  onOpenContextMenu,
  collections = [],
  collectionGameIds,
  onReloadLibrary,
  reloadButtonFocused = false,
}: LibraryGridProps, ref) {
  const { t } = useTranslation();
  const { height: windowHeight, width: windowWidth } = useWindowDimensions();
  const [selectedGame, setSelectedGame] = useState<ConsoleItem | null>(null);
  const [isReloading, setIsReloading] = useState(false);
  const reloadRotation = useSharedValue(0);

  // Ref de la tarjeta actualmente enfocada para medir su posición en pantalla
  const focusedCardRef = useRef<any>(null);

  // Ref + posición medida del botón de filtro, usados para anclar el panel
  // (renderizado en un Modal) justo debajo del botón, sin quedar tapado
  // por las tarjetas del grid (que crean su propio stacking context al
  // usar `transform`).
  const filterButtonRef = useRef<any>(null);
  const [filterPanelPos, setFilterPanelPos] = useState({ top: 140, left: 100 });
  const retroScrollRef = useRef<ScrollView>(null);
  const platformScrollRef = useRef<ScrollView>(null);

  // 1. Estado para controlar la dirección del ordenamiento: 'none' (Más reciente) | 'asc' (A-Z) | 'desc' (Z-A)
  const [sortDirection, setSortDirection] = useState<'newest' | 'oldest' | 'asc' | 'desc'>('newest');

  // 2. Estado del panel de filtros/ordenamiento (dropdown estilo PS5)
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const [isPlatformSectionOpen, setIsPlatformSectionOpen] = useState(false);
  const [isRetroSectionOpen, setIsRetroSectionOpen] = useState(false);
  const [isSourceSectionOpen, setIsSourceSectionOpen] = useState(false);
  const [selectedPlatforms, setSelectedPlatforms] = useState<Set<string>>(new Set());
  const [selectedRetroPlatforms, setSelectedRetroPlatforms] = useState<Set<string>>(new Set());
  const [selectedSources, setSelectedSources] = useState<Set<'steam' | 'local' | 'epic' | 'xbox'>>(new Set());
  const [filterFavorites, setFilterFavorites] = useState(false);
  // Evita notificar al padre repetidamente cuando el filtrado produce la
  // misma lista. Sin este guard, un padre que reconstruye `games` durante
  // su render puede entrar en un ciclo: efecto -> setState del padre ->
  // nuevo render -> efecto.
  const lastNotifiedVisibleGamesRef = useRef<ConsoleItem[] | null>(null);

  const sortLabel = sortDirection === 'newest' ? t('settings.filterNewest') : sortDirection === 'oldest' ? t('settings.filterOldest') : sortDirection === 'asc' ? 'A-Z' : 'Z-A';

  // 2b. Índice de la fila resaltada dentro del panel (navegación por
  // teclado/mando). Se recalcula la lista de filas cada vez que cambian
  // las secciones expandidas, para que las filas de checkboxes entren y
  // salgan de la navegación junto con su sección.
  const [panelFocusIndex, setPanelFocusIndex] = useState(0);

  type PanelRow =
    | { type: 'sort' }
    | { type: 'platformHeader' }
    | { type: 'platformOption'; id: string }
    | { type: 'retroHeader' }
    | { type: 'retroOption'; id: string; label: string }
    | { type: 'sourceHeader' }
    | { type: 'sourceOption'; id: 'steam' | 'local' | 'epic' | 'xbox' }
    | { type: 'favoriteToggle' }
    | { type: 'reset' };

  // Ciclo del ordenamiento: Más reciente -> A-Z -> Z-A -> Más antiguo -> Más reciente
  const cycleSort = () => {
    setSortDirection((prev) => {
      if (prev === 'newest') return 'asc';
      if (prev === 'asc') return 'desc';
      if (prev === 'desc') return 'oldest';
      return 'newest';
    });
  };

  // Determina si un juego del grid ya está instalado/descargado.
  const isGameInstalled = (game: ConsoleItem) => {
    if (isEpicGame(game)) return isEpicGameInstalled(game);
    if (!isSteamGame(game)) return true;
    return isSteamGameInstalled(game as { id: string }, installedSteamAppIds);
  };

  // Plataformas presentes realmente en la lista de juegos (evita mostrar
  // checkboxes de plataformas que no tienen ningún juego asociado).
  const availablePlatforms = PLATFORM_IDS.filter((id) =>
    games.some((g) => {
      const p = g.platform || (isSteamGame(g) ? 'Steam' : 'PC');
      if (id === 'Retro') {
        return p === 'Retro' || Boolean((g as any).retroSystem) || isRetroPlatform(p);
      }
      return p === id;
    })
  );
  const platformOptions = availablePlatforms.length > 0 ? availablePlatforms : PLATFORM_IDS;

  // Plataformas retro presentes en la lista de juegos
  const availableRetroPlatforms = useMemo(() => {
    return RETRO_SYSTEMS.filter((sys) => {
      const sysIdUpper = sys.id.toUpperCase();
      const sysLabelUpper = sys.label.toUpperCase();
      return games.some((g) => {
        const gRetro = ((g as any).retroSystem || '').toString().trim().toUpperCase();
        const gPlat = (g.platform || '').toString().trim().toUpperCase();
        return (
          gRetro === sysIdUpper ||
          gRetro === sysLabelUpper ||
          gPlat === sysIdUpper ||
          gPlat === sysLabelUpper
        );
      });
    });
  }, [games]);

  const retroPlatformOptions =
    availableRetroPlatforms.length > 0 ? availableRetroPlatforms : RETRO_SYSTEMS;

  // Lista de filas navegables del panel de filtros. Se recalcula cuando
  // cambian las secciones expandidas, para que las filas de checkboxes
  // entren y salgan de la navegación junto con su sección.
  const panelRows: PanelRow[] = useMemo(() => {
    const rows: PanelRow[] = [{ type: 'sort' }, { type: 'platformHeader' }];
    if (isPlatformSectionOpen) {
      platformOptions.forEach((id) => rows.push({ type: 'platformOption', id }));
    }
    rows.push({ type: 'retroHeader' });
    if (isRetroSectionOpen) {
      retroPlatformOptions.forEach((sys) =>
        rows.push({ type: 'retroOption', id: sys.id, label: sys.label })
      );
    }
    rows.push({ type: 'sourceHeader' });
    if (isSourceSectionOpen) {
      rows.push(
        { type: 'sourceOption', id: 'steam' },
        { type: 'sourceOption', id: 'local' },
        { type: 'sourceOption', id: 'epic' },
        { type: 'sourceOption', id: 'xbox' }
      );
    }
    rows.push({ type: 'favoriteToggle' });
    rows.push({ type: 'reset' });
    return rows;
  }, [
    isPlatformSectionOpen,
    isRetroSectionOpen,
    isSourceSectionOpen,
    platformOptions,
    retroPlatformOptions,
  ]);

  // Mantiene el índice resaltado dentro de rango si la lista de filas
  // cambia de tamaño (p.ej. al cerrar una sección expandida).
  useEffect(() => {
    setPanelFocusIndex((prev) => Math.min(prev, panelRows.length - 1));
  }, [panelRows.length]);

  // Auto-scroll del contenedor de consolas retro o plataformas cuando se navega con teclado/mando
  useEffect(() => {
    const currentRow = panelRows[panelFocusIndex];
    if (isRetroSectionOpen && currentRow?.type === 'retroOption') {
      const idx = retroPlatformOptions.findIndex((s) => s.id === currentRow.id);
      if (idx >= 0 && retroScrollRef.current) {
        const targetY = Math.max(0, (idx - 2) * 34);
        retroScrollRef.current.scrollTo({ y: targetY, animated: true });
      }
    } else if (isPlatformSectionOpen && currentRow?.type === 'platformOption') {
      const idx = platformOptions.findIndex((id) => id === currentRow.id);
      if (idx >= 0 && platformScrollRef.current) {
        const targetY = Math.max(0, (idx - 2) * 34);
        platformScrollRef.current.scrollTo({ y: targetY, animated: true });
      }
    }
  }, [
    panelFocusIndex,
    isRetroSectionOpen,
    isPlatformSectionOpen,
    retroPlatformOptions,
    platformOptions,
    panelRows,
  ]);

  // Ejecuta la acción de la fila actualmente resaltada del panel
  // (equivalente a "activar" con Enter / Cross / A).
  const activateCurrentPanelRow = () => {
    const row = panelRows[panelFocusIndex];
    if (!row) return;
    switch (row.type) {
      case 'sort':
        cycleSort();
        break;
      case 'platformHeader':
        setIsPlatformSectionOpen((v) => !v);
        break;
      case 'platformOption':
        togglePlatformFilter(row.id);
        break;
      case 'retroHeader':
        setIsRetroSectionOpen((v) => !v);
        break;
      case 'retroOption':
        toggleRetroPlatformFilter(row.id);
        break;
      case 'sourceHeader':
        setIsSourceSectionOpen((v) => !v);
        break;
      case 'sourceOption':
        toggleSourceFilter(row.id);
        break;
      case 'favoriteToggle':
        setFilterFavorites((v) => !v);
        break;
      case 'reset':
        if (hasActiveFilters) resetFilters();
        break;
    }
  };

  const movePanelFocus = (direction: 'up' | 'down') => {
    setPanelFocusIndex((prev) => {
      const delta = direction === 'down' ? 1 : -1;
      const next = (prev + delta + panelRows.length) % panelRows.length;
      return next;
    });
  };

  const togglePlatformFilter = (platformId: string) => {
    setSelectedPlatforms((prev) => {
      const next = new Set(prev);
      if (next.has(platformId)) next.delete(platformId);
      else next.add(platformId);
      return next;
    });
  };

  const toggleRetroPlatformFilter = (systemId: string) => {
    setSelectedRetroPlatforms((prev) => {
      const next = new Set(prev);
      if (next.has(systemId)) next.delete(systemId);
      else next.add(systemId);
      return next;
    });
  };

  const toggleSourceFilter = (source: 'steam' | 'local' | 'epic' | 'xbox') => {
    setSelectedSources((prev) => {
      const next = new Set(prev);
      if (next.has(source)) next.delete(source);
      else next.add(source);
      return next;
    });
  };

  const hasActiveFilters =
    selectedPlatforms.size > 0 ||
    selectedRetroPlatforms.size > 0 ||
    selectedSources.size > 0 ||
    filterFavorites ||
    sortDirection !== 'newest';

  const resetFilters = () => {
    setSortDirection('newest');
    setSelectedPlatforms(new Set());
    setSelectedRetroPlatforms(new Set());
    setSelectedSources(new Set());
    setFilterFavorites(false);
  };

  // Mide la posición real del botón en pantalla antes de abrir el panel,
  // para anclarlo justo debajo (el panel se renderiza en un Modal aparte).
  const openFilterPanel = () => {
    filterButtonRef.current?.measureInWindow((x: number, y: number, _width: number, height: number) => {
      setFilterPanelPos({ top: y + height + 8, left: x });
    });
    setPanelFocusIndex(0);
    setIsFilterPanelOpen(true);
    onFilterPanelVisibilityChange?.(true);
  };

  const closeFilterPanel = () => {
    setIsFilterPanelOpen(false);
    onFilterPanelVisibilityChange?.(false);
  };

  useImperativeHandle(ref, () => ({
    activateFilterButton: () => {
      if (isFilterPanelOpen) closeFilterPanel();
      else openFilterPanel();
    },
    movePanelSelection: (direction: 'up' | 'down') => movePanelFocus(direction),
    activatePanelSelection: () => activateCurrentPanelRow(),
    closeFilterPanel: () => closeFilterPanel(),
    isFilterPanelOpen: () => isFilterPanelOpen,
    // Cierra el detalle interno (usado al lanzar un juego para no dejar
    // el modal ni el flag isLibraryDetailVisible atrapados al volver).
    closeDetail: () => {
      setSelectedGame(null);
      onDetailVisibilityChange?.(false);
    },
    isDetailOpen: () => selectedGame !== null,
    activateReloadButton: () => {
      void handleReloadLibrary();
    },
    getActiveCardCoords: (callback: (coords: { left: number; top: number; width: number; height: number }) => void) => {      const node: any = focusedCardRef.current;
      // Web: getBoundingClientRect es lo más fiable (coordenadas de ventana)
      const domRect = typeof node?.getBoundingClientRect === 'function' ? node.getBoundingClientRect() : null;
      if (domRect && domRect.width > 0 && domRect.height > 0) {
        callback({ left: domRect.left, top: domRect.top, width: domRect.width, height: domRect.height });
        return;
      }
      if (node?.measureInWindow) {
        node.measureInWindow((x: number, y: number, width: number, height: number) => {
          if (width > 0 && height > 0) {
            callback({ left: x, top: y, width, height });
          } else {
            callback({ left: 300, top: 250, width: cardWidth, height: cardHeight });
          }
        });
      } else {
        callback({ left: 300, top: 250, width: cardWidth, height: cardHeight });
      }
    },
  }));

  // 3. Ordenar los juegos basados en el estado actual
  const sortedGames = useMemo(() => {
    if (sortDirection === 'newest') return [...games].reverse();
    if (sortDirection === 'oldest') return [...games];

    return [...games].sort((a, b) => {
      const titleA = (a.title || '').toLowerCase();
      const titleB = (b.title || '').toLowerCase();
      if (sortDirection === 'asc') return titleA.localeCompare(titleB);
      return titleB.localeCompare(titleA);
    });
  }, [games, sortDirection]);

  // 4. Filtrar los juegos basados en la pestaña activa, la plataforma y la fuente elegidas
  const filteredGames = useMemo(() => {
    return sortedGames.filter((game) => {
      // For custom collection tabs (not 'installed' and not 'collection'), filter by collectionGameIds
      if (activeTab !== 'installed' && activeTab !== 'collection') {
        return (collectionGameIds ?? []).includes(game.id);
      }

      if (activeTab === 'installed' && !isGameInstalled(game)) return false;

      // 1. Filtro por plataforma general (PC, PS1, PS2, Xbox, Switch, Steam, Retro, etc.)
      if (selectedPlatforms.size > 0) {
        const gamePlatform = game.platform || (isSteamGame(game) ? 'Steam' : 'PC');
        const isRetro =
          gamePlatform === 'Retro' ||
          Boolean((game as any).retroSystem) ||
          isRetroPlatform(gamePlatform);

        const matchesPlatform =
          selectedPlatforms.has(gamePlatform) ||
          (isRetro && selectedPlatforms.has('Retro'));

        if (!matchesPlatform) return false;
      }

      // 2. Filtro por plataforma/consola retro específica (PSP, NES, SNES, N64, etc.)
      if (selectedRetroPlatforms.size > 0) {
        const gRetro = ((game as any).retroSystem || '').toString().trim().toUpperCase();
        const gPlat = (game.platform || '').toString().trim().toUpperCase();
        const matchesRetro = Array.from(selectedRetroPlatforms).some((id) => {
          const targetUpper = id.toUpperCase();
          const targetLabelUpper =
            RETRO_SYSTEMS.find((s) => s.id === id)?.label.toUpperCase() || targetUpper;
          return (
            gRetro === targetUpper ||
            gRetro === targetLabelUpper ||
            gPlat === targetUpper ||
            gPlat === targetLabelUpper
          );
        });

        if (!matchesRetro) return false;
      }

      // 3. Filtro por fuente (steam / local / epic / xbox)
      if (selectedSources.size > 0) {
        const source: 'steam' | 'local' | 'epic' | 'xbox' = isSteamGame(game)
          ? 'steam'
          : isEpicGame(game)
            ? 'epic'
            : isXboxGame(game)
              ? 'xbox'
              : 'local';
        if (!selectedSources.has(source)) return false;
      }

      // 4. Filtro por favoritos
      if (filterFavorites && !game.isFavorite) return false;

      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    sortedGames,
    activeTab,
    selectedPlatforms,
    selectedRetroPlatforms,
    selectedSources,
    filterFavorites,
    installedSteamAppIds,
    collectionGameIds,
  ]);

  // Avisa al padre cada vez que la lista visible (filtrada+ordenada)
  // cambia, para que su propio índice de foco (teclado/mando) resuelva
  // el juego correcto en vez de indexar sobre la lista sin filtrar.
  useEffect(() => {
    const previousGames = lastNotifiedVisibleGamesRef.current;
    const hasSameVisibleGames =
      previousGames?.length === filteredGames.length &&
      previousGames.every((game, index) => game === filteredGames[index]);

    if (hasSameVisibleGames) return;

    lastNotifiedVisibleGamesRef.current = filteredGames;
    onVisibleGamesChange?.(filteredGames);
  }, [filteredGames, onVisibleGamesChange]);

  const handleItemPress = (index: number, game: ConsoleItem) => {
    setSelectedGame(game);
    onDetailVisibilityChange?.(true);
    onItemPress?.(index, game);
  };

  const translateY = useSharedValue(0);

  const GAP = 20;
  const gridWidth = windowWidth - 200 - FILTER_RAIL_WIDTH;
  const cardWidth = (gridWidth - GAP * (COLUMNS - 1)) / COLUMNS;
  const cardHeight = cardWidth;
  const rowHeight = Platform.OS === 'web' ? cardHeight + GAP : 180;

  useEffect(() => {
    if (isFocused) {
      const row = Math.floor(focusedIndex / COLUMNS);
      const targetY = -(row * rowHeight);
      translateY.value = withTiming(targetY, { duration: 300 });
    } else {
      translateY.value = withTiming(0, { duration: 300 });
    }
  }, [focusedIndex, isFocused, rowHeight]);

  const animatedGridStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }]
  }));

  const currentRow = isFocused ? Math.floor(focusedIndex / COLUMNS) : 0;
  const hasScrolled = isFocused && currentRow > 0;
  const totalRows = Math.ceil(filteredGames.length / COLUMNS);
  const visibleRowCount = Math.ceil((windowHeight - 220) / rowHeight);
  const VIRTUALIZATION_BUFFER_ROWS = 2;
  const startRow = Math.max(0, currentRow - VIRTUALIZATION_BUFFER_ROWS);
  const endRow = Math.min(totalRows - 1, currentRow + visibleRowCount + VIRTUALIZATION_BUFFER_ROWS);


  // Teclado (web) - panel-navigation handled by parent via imperative ref
  // El padre (index.tsx) maneja la navegacion dentro del panel cuando
  // esta abierto (via metodos imperativos del ref). Aqui solo capturamos
  // Enter/Espacio sobre el boton de filtro para abrir el panel.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!isFilterPanelOpen && filterButtonFocused && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        openFilterPanel();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isFilterPanelOpen, filterButtonFocused]);

  const handleReloadLibrary = async () => {
    if (isReloading || !onReloadLibrary) return;
    setIsReloading(true);
    // Animación de rotación continua mientras recarga
    reloadRotation.value = withTiming(360 * 3, { duration: 1500 });
    try {
      await onReloadLibrary();
    } finally {
      setIsReloading(false);
      reloadRotation.value = 0;
    }
  };

  const reloadAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${reloadRotation.value}deg` }],
  }));

  return (
    <Animated.View entering={FadeInDown.duration(500)} style={styles.container}>
      <View style={styles.contentRow}>
        {/* ─── Riel del botón de filtro, a la izquierda del grid ─── */}
        <View style={styles.filterRail}>
          <RadarFocusWrapper id="library-filter" isFocused={filterButtonFocused} size={64} innerSize={48}>
            <TouchableOpacity
              ref={filterButtonRef}
              onPress={() => (isFilterPanelOpen ? closeFilterPanel() : openFilterPanel())}
              style={[
                styles.filterButton,
                hasActiveFilters && { backgroundColor: 'rgba(70, 103, 119, 0.1)' },
                filterButtonFocused && styles.filterButtonFocused,
              ]}
            >
              {filterButtonFocused ? (
                <Image
                  source={require('@/assets/images/PS5_Filters_Dark.png')}
                  style={{ width: 48, height: 48 }}
                  contentFit="contain"
                />
              ) : (
                <Image
                  source={require('@/assets/images/PS5_Filters.png')}
                  style={{ width: 48, height: 48 }}
                  contentFit="contain"
                />
              )}
            </TouchableOpacity>
          </RadarFocusWrapper>

          {/* ─── Botón de recarga de librería ─── */}
          {onReloadLibrary && (
            <RadarFocusWrapper id="library-reload" isFocused={reloadButtonFocused} size={64} innerSize={48}>
              <TouchableOpacity
                onPress={handleReloadLibrary}
                disabled={isReloading}
                style={[
                  styles.reloadButton,
                  reloadButtonFocused && styles.reloadButtonFocused,
                ]}
                activeOpacity={0.7}
              >
                <Animated.View style={reloadAnimatedStyle}>
                  <Ionicons
                    name="refresh"
                    size={24}
                    color={
                      isReloading
                        ? 'rgba(255,255,255,0.4)'
                        : reloadButtonFocused
                          ? 'rgba(0,0,0,0.85)'
                          : 'rgba(255,255,255,0.65)'
                    }
                  />
                </Animated.View>
              </TouchableOpacity>
            </RadarFocusWrapper>
          )}

          <Modal
            visible={isFilterPanelOpen}
            transparent
            animationType="fade"
            onRequestClose={() => closeFilterPanel()}
          >
            {/* Backdrop invisible para cerrar el panel al tocar fuera */}
            <TouchableOpacity
              style={StyleSheet.absoluteFillObject}
              activeOpacity={1}
              onPress={() => closeFilterPanel()}
              accessible={false}
              focusable={false}
            />

            <View
              style={[
                styles.filterPanel,
                {
                  top: filterPanelPos.top,
                  left: filterPanelPos.left,
                  maxHeight: Math.min(540, windowHeight - filterPanelPos.top - 16),
                },
              ]}
            >
              <ScrollView
                showsVerticalScrollIndicator={true}
                nestedScrollEnabled={true}
                contentContainerStyle={{ paddingBottom: 6 }}
              >
                {/* SORT BY */}
                <View
                  style={[
                    styles.filterPanelSortRow,
                    panelRows[panelFocusIndex]?.type === 'sort' && styles.filterPanelRowFocused,
                  ]}
                >
                  <Text style={styles.filterPanelSortLabel}>Sort by</Text>
                  <TouchableOpacity onPress={cycleSort}>
                    <Text style={styles.filterPanelSortValue}>{sortLabel}</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.filterPanelDivider} />

                <Text style={styles.filterPanelHeading}>Filters</Text>

                {/* PLATFORM */}
                <TouchableOpacity
                  style={[
                    styles.filterPanelOptionRow,
                    panelRows[panelFocusIndex]?.type === 'platformHeader' &&
                    styles.filterPanelRowFocused,
                  ]}
                  onPress={() => setIsPlatformSectionOpen((v) => !v)}
                >
                  <Text style={styles.filterPanelOptionText}>{t('library.sortPlatform')}</Text>
                  <Ionicons
                    name={isPlatformSectionOpen ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color="rgba(255,255,255,0.5)"
                  />
                </TouchableOpacity>

                {isPlatformSectionOpen && (
                  <ScrollView
                    ref={platformScrollRef}
                    style={[
                      styles.sectionScrollContainer,
                      Platform.OS === 'web' ? ({ overflowY: 'auto' } as any) : null,
                    ]}
                    contentContainerStyle={styles.filterPanelCheckList}
                    nestedScrollEnabled={true}
                    showsVerticalScrollIndicator={true}
                  >
                    {platformOptions.map((platformId) => {
                      const checked = selectedPlatforms.has(platformId);
                      const currentRow = panelRows[panelFocusIndex];
                      const rowFocused =
                        currentRow?.type === 'platformOption' && currentRow.id === platformId;
                      return (
                        <TouchableOpacity
                          key={platformId}
                          style={[
                            styles.filterPanelCheckRow,
                            rowFocused && styles.filterPanelRowFocused,
                          ]}
                          onPress={() => togglePlatformFilter(platformId)}
                          activeOpacity={0.7}
                        >
                          <View
                            style={[
                              styles.filterPanelCheckbox,
                              checked && styles.filterPanelCheckboxChecked,
                            ]}
                          >
                            {checked && <Ionicons name="checkmark" size={14} color="#000" />}
                          </View>
                          <Text style={styles.filterPanelCheckLabel}>{platformId}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                {/* RETRO CONSOLES */}
                <TouchableOpacity
                  style={[
                    styles.filterPanelOptionRow,
                    panelRows[panelFocusIndex]?.type === 'retroHeader' &&
                    styles.filterPanelRowFocused,
                  ]}
                  onPress={() => setIsRetroSectionOpen((v) => !v)}
                >
                  <Text style={styles.filterPanelOptionText}>{t('library.retroPlatforms')}</Text>
                  <Ionicons
                    name={isRetroSectionOpen ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color="rgba(255,255,255,0.5)"
                  />
                </TouchableOpacity>

                {isRetroSectionOpen && (
                  <ScrollView
                    ref={retroScrollRef}
                    style={[
                      styles.sectionScrollContainer,
                      Platform.OS === 'web' ? ({ overflowY: 'auto' } as any) : null,
                    ]}
                    contentContainerStyle={styles.filterPanelCheckList}
                    nestedScrollEnabled={true}
                    showsVerticalScrollIndicator={true}
                  >
                    {retroPlatformOptions.map((sys) => {
                      const checked = selectedRetroPlatforms.has(sys.id);
                      const currentRow = panelRows[panelFocusIndex];
                      const rowFocused =
                        currentRow?.type === 'retroOption' && currentRow.id === sys.id;
                      return (
                        <TouchableOpacity
                          key={sys.id}
                          style={[
                            styles.filterPanelCheckRow,
                            rowFocused && styles.filterPanelRowFocused,
                          ]}
                          onPress={() => toggleRetroPlatformFilter(sys.id)}
                          activeOpacity={0.7}
                        >
                          <View
                            style={[
                              styles.filterPanelCheckbox,
                              checked && styles.filterPanelCheckboxChecked,
                            ]}
                          >
                            {checked && <Ionicons name="checkmark" size={14} color="#000" />}
                          </View>
                          <Text style={styles.filterPanelCheckLabel}>{sys.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )}

                {/* SOURCE */}
                <TouchableOpacity
                  style={[
                    styles.filterPanelOptionRow,
                    panelRows[panelFocusIndex]?.type === 'sourceHeader' &&
                    styles.filterPanelRowFocused,
                  ]}
                  onPress={() => setIsSourceSectionOpen((v) => !v)}
                >
                  <Text style={styles.filterPanelOptionText}>{t('library.source')}</Text>
                  <Ionicons
                    name={isSourceSectionOpen ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color="rgba(255,255,255,0.5)"
                  />
                </TouchableOpacity>

                {isSourceSectionOpen && (
                  <View style={styles.filterPanelCheckList}>
                    {(
                      [
                        { id: 'steam', label: 'Steam' },
                        { id: 'local', label: 'Local' },
                        { id: 'epic', label: 'Epic' },
                        { id: 'xbox', label: 'Xbox' },
                      ] as const
                    ).map((opt) => {
                      const checked = selectedSources.has(opt.id);
                      const currentRow = panelRows[panelFocusIndex];
                      const rowFocused =
                        currentRow?.type === 'sourceOption' && currentRow.id === opt.id;
                      return (
                        <TouchableOpacity
                          key={opt.id}
                          style={[
                            styles.filterPanelCheckRow,
                            rowFocused && styles.filterPanelRowFocused,
                          ]}
                          onPress={() => toggleSourceFilter(opt.id)}
                          activeOpacity={0.7}
                        >
                          <View
                            style={[
                              styles.filterPanelCheckbox,
                              checked && styles.filterPanelCheckboxChecked,
                            ]}
                          >
                            {checked && <Ionicons name="checkmark" size={14} color="#000" />}
                          </View>
                          <Text style={styles.filterPanelCheckLabel}>{opt.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}

                {/* FAVORITES TOGGLE */}
                <TouchableOpacity
                  style={[
                    styles.filterPanelCheckRow,
                    panelRows[panelFocusIndex]?.type === 'favoriteToggle' && styles.filterPanelRowFocused,
                  ]}
                  onPress={() => setFilterFavorites((v) => !v)}
                  activeOpacity={0.7}
                >
                  <View
                    style={[
                      styles.filterPanelCheckbox,
                      filterFavorites && styles.filterPanelCheckboxChecked,
                    ]}
                  >
                    {filterFavorites && <Ionicons name="checkmark" size={14} color="#000" />}
                  </View>
                  <Text style={styles.filterPanelCheckLabel}>{t('library.filterFavorites')}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.filterPanelResetBtn,
                    panelRows[panelFocusIndex]?.type === 'reset' && styles.filterPanelRowFocused,
                  ]}
                  onPress={resetFilters}
                  disabled={!hasActiveFilters}
                >
                  <Text
                    style={[
                      styles.filterPanelResetText,
                      !hasActiveFilters && styles.filterPanelResetTextDisabled,
                    ]}
                  >
                    {t('library.resetFilters')}
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </View>
          </Modal>
        </View>

        {/* ─── Columna principal: pestañas + contador + grid ─── */}
        <View style={styles.mainColumn}>
          <View style={styles.tabsRow}>
            {isFocused && (
              <View style={styles.tabsContainer}>
                <TouchableOpacity onPress={() => { setSortDirection('newest'); onTabChange?.('installed'); }}>
                  <View style={[styles.tabPill, tabsFocused && activeTab === 'installed' && styles.tabPillFocused]}>
                    <Text style={[styles.tabText, activeTab === 'installed' && styles.tabTextActive]}>{t('library.installed')}</Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => { setSortDirection('newest'); onTabChange?.('collection'); }}>
                  <View style={[styles.tabPill, tabsFocused && activeTab === 'collection' && styles.tabPillFocused]}>
                    <Text style={[styles.tabText, activeTab === 'collection' && styles.tabTextActive]}>{t('library.collection')}</Text>
                  </View>
                </TouchableOpacity>
                {collections.map((col) => (
                  <TouchableOpacity key={col.id} onPress={() => { setSortDirection('newest'); onTabChange?.(col.id); }}>
                    <View style={[styles.tabPill, tabsFocused && activeTab === col.id && styles.tabPillFocused]}>
                      <Text style={[styles.tabText, activeTab === col.id && styles.tabTextActive]}>{col.name}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}
          </View>

          <View style={styles.header}>
            {filteredGames.length > 0 && (
              <Text style={styles.headerTitle}>
                {activeTab === 'installed'
                  ? t('library.consoleStorage', { count: filteredGames.length })
                  : (games.some(isEpicGame)
                    ? t('library.collectionGames', { count: filteredGames.length })
                    : t('library.steamGames', { count: filteredGames.length }))}
              </Text>
            )}
          </View>

          <View style={{ height: windowHeight - 220, overflow: 'hidden', paddingTop: 20, marginTop: -20, paddingHorizontal: 20, marginHorizontal: -20 }}>
            {hasScrolled && (
              <View
                pointerEvents="none"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  zIndex: 100,
                  ...(Platform.OS === 'web' ? { boxShadow: 'inset 0px 26px 15px -10px rgb(0 0 0 / 90%)' } : {}),
                }}
              />
            )}

            {filteredGames.length === 0 ? (
              <View style={styles.emptyContainer}>
                {isLoading ? (
                  <Text style={styles.emptyText}>{t('library.loadingSteam')}</Text>
                ) : (
                  <>
                    <MaterialCommunityIcons name="folder-outline" size={64} color="rgba(255,255,255,0.3)" />
                    <Text style={styles.emptyText}>
                      {activeTab !== 'installed' && activeTab !== 'collection'
                        ? t('library.collection.empty')
                        : t('library.empty')}
                    </Text>
                  </>
                )}
              </View>
            ) : (
              <Animated.View style={animatedGridStyle}>
                <View style={[styles.grid, { paddingTop: startRow * rowHeight }]}>
                  {(() => {
                    const firstVisibleIndex = startRow * COLUMNS;
                    const lastVisibleIndex = (endRow + 1) * COLUMNS;

                    return filteredGames.slice(firstVisibleIndex, lastVisibleIndex).map((game, relativeIndex) => {
                      const index = firstVisibleIndex + relativeIndex;

                      const isItemFocused = gridActive && focusedIndex === index;
                      const isInstalled = isGameInstalled(game);
                      const staggerDelay = Math.min(index * 24, 220);

                      return (
                        <Animated.View
                          key={game.id ?? index}
                          entering={FadeInDown.delay(staggerDelay).duration(360)}
                          style={styles.gameCardAnimationWrapper}
                        >
                          {/* Web: div wrapper to capture right-click context menu */}
                          {Platform.OS === 'web' ? (
                            <div
                              onContextMenu={(e: any) => {
                                if (game.id === 'media_gallery') return;
                                e?.preventDefault?.();
                                // OJO: este div usa `display: contents`, por lo que NO tiene caja
                                // propia y su getBoundingClientRect() devuelve todo en 0
                                // (→ el menú salía en la esquina). Medimos la tarjeta real (hijo).
                                const cardEl = e.currentTarget?.firstElementChild as HTMLElement | null;
                                const rect = cardEl?.getBoundingClientRect?.();
                                onOpenContextMenu?.(index, game, rect && rect.width > 0 && rect.height > 0
                                  ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
                                  : undefined);
                              }}
                              style={{ position: 'relative', display: 'contents' }}
                            >
                              <TouchableOpacity
                                ref={isItemFocused ? focusedCardRef : undefined}
                                activeOpacity={0.8}
                                onPress={() => handleItemPress(index, game)}
                                style={[
                                  styles.gameCardWrapper,
                                  isItemFocused && styles.gameCardWrapperFocused,
                                ]}
                              >
                                {isItemFocused && <SpinningBorder />}

                                <CardSurface
                                  focused={isItemFocused}
                                  style={[
                                    styles.gameCard,
                                    isItemFocused && styles.gameCardFocused,
                                  ]}
                                >
                                  <View style={styles.imageContainer}>
                                    {game.id === 'media_gallery' ? (
                                      <View style={[styles.gameImage, { backgroundColor: '#0d0d0fff', justifyContent: 'center', alignItems: 'center' }]}>
                                        <Image
                                          source={game.image}
                                          style={{ width: '70%', height: '70%' }}
                                          contentFit="contain"
                                        />
                                      </View>
                                    ) : game.image ? (
                                      <Image source={game.image} style={styles.gameImage} contentFit="cover" />
                                    ) : (
                                      <View style={styles.placeholderImage}>
                                        <MaterialCommunityIcons name="controller-classic" size={48} color="rgba(255,255,255,0.2)" />
                                      </View>
                                    )}

                                    {!isInstalled && (
                                      <View style={styles.notInstalledDarken} pointerEvents="none" />
                                    )}

                                    {!isInstalled && (
                                      <View style={styles.installBadge} pointerEvents="none">
                                        <RNImage
                                          source={require('@/assets/images/install.png')}
                                          style={styles.installBadgeIcon}
                                          resizeMode="contain"
                                        />
                                      </View>
                                    )}

                                    {isItemFocused && (
                                      <View style={styles.focusedOverlay}>
                                        <View style={styles.gradientOverlay} />

                                        <View style={styles.gameInfoContainer}>
                                          {game.id !== 'media_gallery' && (() => {
                                            const steamGame = isSteamGame(game);
                                            const platformId = game.platform || (steamGame ? 'Steam' : 'PC');
                                            const iconName = PLATFORM_ICONS[platformId] || 'controller-classic';
                                            const isRetro =
                                              platformId === 'Retro' ||
                                              Boolean((game as any).retroSystem) ||
                                              isRetroPlatform(platformId);
                                            const isPS3 = platformId === 'PS3';
                                            const isPS5 =
                                              !isRetro &&
                                              (platformId === 'PS5' ||
                                                platformId === 'PS1' ||
                                                platformId === 'PS2' ||
                                                platformId === 'PS4' ||
                                                platformId === 'PC');
                                            const isXbox = platformId === 'Xbox';
                                            const isSwitch = platformId === 'Switch';
                                            const badgeLabel = isRetro
                                              ? ((game as any).retroSystem?.trim() || platformId)
                                              : platformId;

                                            const isEpicGame = platformId === 'Epic';
                                            const isSteam = steamGame || platformId === 'Steam';
                                            const platformBgColor = isEpicGame ? '#000000' : steamGame ? 'rgba(2, 15, 36, 1)' : isPS3 ? 'rgba(0, 0, 0, 1)' : isXbox ? 'rgba(88, 151, 69, 1)' : isSwitch ? 'rgba(255, 40, 40, 1)' : isRetro ? 'rgba(175, 202, 21, 1)' : 'white';

                                            return (
                                              <View style={[styles.platformRow, { backgroundColor: platformBgColor }]}>
                                                {steamGame ? (
                                                  <Image
                                                    source={require('@/assets/images/SteamBadge.png')}
                                                    style={styles.platformBadgeImage}
                                                    contentFit="contain"
                                                  />
                                                ) : isEpicGame ? (
                                                  <Image
                                                    source={require('@/assets/images/EpicBadge.png')}
                                                    style={styles.platformBadgeImage}
                                                    contentFit="contain"
                                                  />
                                                ) : isPS3 ? (
                                                  <Text
                                                    style={{
                                                      color: '#ffffffff',
                                                      fontFamily: 'SSTBadge',
                                                      fontSize: 13,
                                                      alignItems: 'center',
                                                      justifyContent: 'center',
                                                    }}
                                                  >
                                                    {' '}{badgeLabel}
                                                  </Text>
                                                ) : isSwitch ? (
                                                  <Image
                                                    source={require('@/assets/images/SwitchBadge.png')}
                                                    style={styles.platformBadgeImage}
                                                    contentFit="contain"
                                                  />
                                                ) : isXbox ? (
                                                  <Image
                                                    source={require('@/assets/images/XboxBadgeWhite.png')}
                                                    style={styles.platformBadgeImage}
                                                    contentFit="contain"
                                                  />
                                                ) : isPS5 ? (
                                                  <Text
                                                    style={{
                                                      color: '#000000',
                                                      fontFamily: 'SSTBadge',
                                                      fontSize: 13,
                                                      alignItems: 'center',
                                                      justifyContent: 'center',
                                                    }}
                                                  >
                                                    {' '}{badgeLabel}
                                                  </Text>
                                                ) : isRetro ? (
                                                  <View style={[styles.platformRow2, { backgroundColor: 'transparent' }]}>
                                                    <Image
                                                      source={require('@/assets/images/retroBadge.png')}
                                                      style={styles.platformBadgeImage3}
                                                      contentFit="contain"
                                                    />
                                                    <Text style={[styles.platformBadgeText, { fontFamily: 'SSTMediumIt', fontSize: 14, color: 'white' }]}>
                                                      {badgeLabel}
                                                    </Text>
                                                  </View>
                                                ) : (
                                                  <Text
                                                    style={{
                                                      color: '#000000',
                                                      fontFamily: 'SSTMediumIt',
                                                      fontSize: 14,
                                                      alignItems: 'center',
                                                      justifyContent: 'center',
                                                    }}
                                                  >
                                                    {' '}{badgeLabel}
                                                  </Text>
                                                )}
                                              </View>
                                            );
                                          })()}

                                          <SlidingGameTitle
                                            title={game.title || 'Juego'}
                                            focused={isItemFocused}
                                          />
                                        </View>
                                      </View>
                                    )}

                                    {gridActive && !isItemFocused && (
                                      <View style={styles.unfocusedOverlay} />
                                    )}
                                  </View>
                                </CardSurface>
                              </TouchableOpacity>
                            </div>
                          ) : (
                            <TouchableOpacity
                              ref={isItemFocused ? focusedCardRef : undefined}
                              activeOpacity={0.8}
                              onPress={() => handleItemPress(index, game)}
                              style={[
                                styles.gameCardWrapper,
                                isItemFocused && styles.gameCardWrapperFocused,
                              ]}
                            >
                              {isItemFocused && <SpinningBorder />}

                              <CardSurface
                                focused={isItemFocused}
                                style={[
                                  styles.gameCard,
                                  isItemFocused && styles.gameCardFocused,
                                ]}
                              >
                                <View style={styles.imageContainer}>
                                  {game.id === 'media_gallery' ? (
                                    <View style={[styles.gameImage, { backgroundColor: '#0d0d0fff', justifyContent: 'center', alignItems: 'center' }]}>
                                      <Image
                                        source={game.image}
                                        style={{ width: '70%', height: '70%' }}
                                        contentFit="contain"
                                      />
                                    </View>
                                  ) : game.image ? (
                                    <Image source={game.image} style={styles.gameImage} contentFit="cover" />
                                  ) : (
                                    <View style={styles.placeholderImage}>
                                      <MaterialCommunityIcons name="controller-classic" size={48} color="rgba(255,255,255,0.2)" />
                                    </View>
                                  )}

                                  {!isInstalled && (
                                    <View style={styles.notInstalledDarken} pointerEvents="none" />
                                  )}

                                  {!isInstalled && (
                                    <View style={styles.installBadge} pointerEvents="none">
                                      <RNImage
                                        source={require('@/assets/images/install.png')}
                                        style={styles.installBadgeIcon}
                                        resizeMode="contain"
                                      />
                                    </View>
                                  )}

                                  {isItemFocused && (
                                    <View style={styles.focusedOverlay}>
                                      <View style={styles.gradientOverlay} />

                                      <View style={styles.gameInfoContainer}>
                                        {game.id !== 'media_gallery' && (() => {
                                          const steamGame = isSteamGame(game);
                                          const platformId = game.platform || (steamGame ? 'Steam' : 'PC');
                                          const iconName = PLATFORM_ICONS[platformId] || 'controller-classic';
                                          const isRetro =
                                            platformId === 'Retro' ||
                                            Boolean((game as any).retroSystem) ||
                                            isRetroPlatform(platformId);
                                          const isPS3 = platformId === 'PS3';
                                          const isPS5 =
                                            !isRetro &&
                                            (platformId === 'PS5' ||
                                              platformId === 'PS1' ||
                                              platformId === 'PS2' ||
                                              platformId === 'PS4' ||
                                              platformId === 'PC');
                                          const isXbox = platformId === 'Xbox';
                                          const isSwitch = platformId === 'Switch';
                                          const badgeLabel = isRetro
                                            ? ((game as any).retroSystem?.trim() || platformId)
                                            : platformId;

                                          const isEpicGame = platformId === 'Epic';
                                          const isSteam = steamGame || platformId === 'Steam';
                                          const platformBgColor = isEpicGame ? '#000000' : steamGame ? 'rgba(2, 15, 36, 1)' : isPS3 ? 'rgba(0, 0, 0, 1)' : isXbox ? 'rgba(88, 151, 69, 1)' : isSwitch ? 'rgba(255, 40, 40, 1)' : isRetro ? 'rgba(175, 202, 21, 1)' : 'white';

                                          return (
                                            <View style={[styles.platformRow, { backgroundColor: platformBgColor }]}>
                                              {steamGame ? (
                                                <Image
                                                  source={require('@/assets/images/SteamBadge.png')}
                                                  style={styles.platformBadgeImage}
                                                  contentFit="contain"
                                                />
                                              ) : isEpicGame ? (
                                                <Image
                                                  source={require('@/assets/images/EpicBadge.png')}
                                                  style={styles.platformBadgeImage}
                                                  contentFit="contain"
                                                />
                                              ) : isPS3 ? (
                                                <Text
                                                  style={{
                                                    color: '#ffffffff',
                                                    fontFamily: 'SSTBadge',
                                                    fontSize: 13,
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                  }}
                                                >
                                                  {' '}{badgeLabel}
                                                </Text>
                                              ) : isSwitch ? (
                                                <Image
                                                  source={require('@/assets/images/SwitchBadge.png')}
                                                  style={styles.platformBadgeImage}
                                                  contentFit="contain"
                                                />
                                              ) : isXbox ? (
                                                <Image
                                                  source={require('@/assets/images/XboxBadgeWhite.png')}
                                                  style={styles.platformBadgeImage}
                                                  contentFit="contain"
                                                />
                                              ) : isPS5 ? (
                                                <Text
                                                  style={{
                                                    color: '#000000',
                                                    fontFamily: 'SSTBadge',
                                                    fontSize: 13,
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                  }}
                                                >
                                                  {' '}{badgeLabel}
                                                </Text>
                                              ) : isRetro ? (
                                                <View style={[styles.platformRow2, { backgroundColor: 'transparent' }]}>
                                                  <Image
                                                    source={require('@/assets/images/retroBadge.png')}
                                                    style={styles.platformBadgeImage3}
                                                    contentFit="contain"
                                                  />
                                                  <Text style={[styles.platformBadgeText, { fontFamily: 'SSTMediumIt', fontSize: 14, color: 'white' }]}>
                                                    {badgeLabel}
                                                  </Text>
                                                </View>
                                              ) : (
                                                <Text
                                                  style={{
                                                    color: '#000000',
                                                    fontFamily: 'SSTMediumIt',
                                                    fontSize: 14,
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                  }}
                                                >
                                                  {' '}{badgeLabel}
                                                </Text>
                                              )}
                                            </View>
                                          );
                                        })()}

                                        <SlidingGameTitle
                                          title={game.title || 'Juego'}
                                          focused={isItemFocused}
                                        />
                                      </View>
                                    </View>
                                  )}

                                  {gridActive && !isItemFocused && (
                                    <View style={styles.unfocusedOverlay} />
                                  )}
                                </View>
                              </CardSurface>
                            </TouchableOpacity>
                          )}
                        </Animated.View>
                      );
                    });
                  })()}
                </View>
              </Animated.View>
            )}
          </View>
        </View>
      </View>

      <ErrorBoundary
        fallbackTitle="Error en la vista de detalles del juego"
        onReset={() => { setSelectedGame(null); onDetailVisibilityChange?.(false); }}
      >
        <GameDetailView
          isVisible={selectedGame !== null}
          item={selectedGame}
          onClose={() => { setSelectedGame(null); onDetailVisibilityChange?.(false); }}
          onLaunch={onLaunch}
          onRefresh={onRefresh}
          isLaunching={isLaunching}
          inputMode={inputMode}
          gamepadConnected={inputMode === 'gamepad'}
          installedSteamAppIds={installedSteamAppIds}
        />
      </ErrorBoundary>
    </Animated.View>
  );
});

LibraryGrid.displayName = 'LibraryGrid';

export default LibraryGrid;

const styles = StyleSheet.create({
  container: {
    width: '100%',
    paddingHorizontal: 100,
    paddingBottom: 80,
    marginTop: 120,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  filterRail: {
    width: FILTER_RAIL_WIDTH,
    alignItems: 'flex-start',
    marginRight: 24,
  },
  mainColumn: {
    flex: 1,
  },
  tabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
  },
  filterButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },
  filterButtonFocused: {
    borderColor: 'rgba(255, 255, 255, 0.19)',
    backgroundColor: 'rgba(255, 255, 255, 1)',
  },
  reloadButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255,255,255,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 12,
  },
  reloadButtonFocused: {
    borderColor: 'rgba(255, 255, 255, 0.19)',
    borderWidth: 2,
    backgroundColor: 'rgba(255, 255, 255, 1)',
  },
  tabsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 30,
  },
  filterPanel: {
    position: 'absolute',
    width: 300,
    backgroundColor: 'rgba(11, 12, 19, 1)',
    borderRadius: 4,
    paddingVertical: 16,
    paddingHorizontal: 18,
  } as any,
  filterPanelSortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  filterPanelSortLabel: {
    color: '#FFF',
    fontSize: 18,
    fontFamily: 'SSTLight',
  },
  filterPanelSortValue: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 17,
    fontFamily: 'SSTLight',
  },
  filterPanelDivider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    marginVertical: 24,
  },
  filterPanelHeading: {
    color: 'rgba(255, 255, 255, 0.56)',
    fontSize: 16,
    fontFamily: 'SSTLight',
    marginTop: -10,
    marginBottom: 10,
  },
  filterPanelOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  filterPanelRowFocused: {
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: 6,
    paddingHorizontal: 8,
    marginHorizontal: -8,
  },
  filterPanelOptionText: {
    color: '#FFF',
    fontSize: 18,
    fontFamily: 'SSTLight',
  },
  sectionScrollContainer: {
    maxHeight: 180,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 8,
    paddingVertical: 4,
    paddingHorizontal: 6,
    marginVertical: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  filterPanelCheckList: {
    paddingLeft: 2,
    paddingBottom: 4,
    gap: 4,
  },
  filterPanelCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 6,
    gap: 10,
  },
  filterPanelCheckbox: {
    width: 20,
    height: 20,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    backgroundColor: 'rgba(255, 255, 255, 0.27)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterPanelCheckboxChecked: {
    backgroundColor: '#FFF',
    borderColor: '#FFF',
  },
  filterPanelCheckLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 16,
    fontFamily: 'SSTLight',
  },
  filterPanelResetBtn: {
    marginTop: 14,
    paddingVertical: 12,
    borderRadius: 22,
    backgroundColor: 'rgba(32, 78, 124, 0.16)',
    alignItems: 'center',
  },
  filterPanelResetText: {
    color: '#FFF',
    fontSize: 18,
    fontFamily: 'SSTMedium',
  },
  filterPanelResetTextDisabled: {
    color: 'rgba(255, 255, 255, 0.61)',
  },
  tabText: {
    fontSize: 24,
    color: 'rgba(255,255,255,0.5)',
    fontFamily: 'SSTLight',
  },
  tabTextActive: {
    color: '#FFF',
    fontFamily: 'SSTLight',
  },
  tabPill: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 2,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  tabPillFocused: {
    borderColor: 'rgba(255, 255, 255, 0.29)',
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    paddingBottom: 18,
  },
  headerTitle: {
    color: '#FFF',
    fontSize: 24,
    fontFamily: 'SSTLight',
    letterSpacing: 1.2,
  },
  grid: {
    ...Platform.select({
      web: {
        display: 'grid',
        gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))`,
        gap: '20px',
      } as any,
      default: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 16,
      },
    }),
  },
  gameCardAnimationWrapper: {
    width: '100%',
  },
  gameCardWrapper: {
    borderRadius: 16,
    ...Platform.select({
      web: {
        // sizing is handled by grid
      } as any,
      default: {
        width: '18%',
        marginBottom: 20,
      },
    }),
    transform: [{ scale: 1 }],
    transition: 'transform 0.2s',
    zIndex: 1,
  } as any,
  gameCardWrapperFocused: {
    transform: [{ scale: 1 }],
    zIndex: 10,
    // overflow visible so the spinning halo bleeds outside card bounds
    overflow: 'visible',
  } as any,
  gameCard: {
    borderRadius: 1,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'transparent',
    backgroundColor: 'rgba(20, 20, 30, 0.6)',
    height: '100%',
  },
  gameCardFocused: {
    borderColor: 'rgba(255, 255, 255, 0)',
    backgroundColor: 'rgba(40, 50, 70, 0)',
  },
  // Fondo equivalente al que aplicaba <BlurView intensity={10} tint="dark">
  // mismo tinte, pero sin backdrop-filter (que es lo que costaba caro).
  gameCardFlat: {
    backgroundColor: 'rgba(25, 25, 25, 0.078)',
  },
  imageContainer: {
    width: '100%',
    aspectRatio: 1 / 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    position: 'relative',
  },
  gameImage: {
    width: '100%',
    height: '100%',
  },
  placeholderImage: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  unfocusedOverlay: {
    //...StyleSheet.absoluteFillObject,
    //backgroundColor: 'rgba(0,0,0,0.38)',
  },
  notInstalledDarken: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.32)',
    zIndex: 1,
  },
  installBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    zIndex: 30,
    width: 28,
    height: 28,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 0, 0, 0)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  installBadgeIcon: {
    width: '100%',
    height: '100%',
  },
  emptyContainer: {
    width: '100%',
    height: 200,
    borderRadius: 20,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    marginVertical: 40,
  },
  emptyText: {
    color: 'rgba(255,255,255,0.6)',
    fontSize: 18,
    fontFamily: 'SSTLight',
    marginTop: 15,
  },
  focusedOverlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    zIndex: 20,
  },

  gradientOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '55%',

    ...Platform.select({
      web: {
        backgroundImage:
          'linear-gradient(to top, rgba(0,0,0,0.95) 15%, rgba(0,0,0,0.7) 35%, rgba(0,0,0,0.0) 100%)',
      } as any,
      default: {
        backgroundColor: 'rgba(0,0,0,0.55)',
      },
    }),
  },

  gameTitle: {
    color: '#FFF',
    fontSize: 22,
    fontFamily: 'SSTLight',
    //paddingHorizontal: 16,
    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,

    // importante para que el texto pueda deslizarse
    minWidth: '140%',
  },
  gameTitleWrapper: {
    overflow: 'hidden',
    width: '100%',
    //paddingBottom: 14,
  },
  gameTitleMarquee: {
    color: '#FFF',
    fontSize: 22,
    fontFamily: 'SSTLight',
    paddingHorizontal: 10,

    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  gameTitleCentered: {
    color: '#FFF',
    fontSize: 22,
    fontFamily: 'SSTLight',
    //paddingHorizontal: 16,
    textAlign: 'left',

    textShadowColor: 'rgba(0,0,0,0.85)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 8,
  },
  gameInfoContainer: {
    width: '100%',
    paddingHorizontal: 14,
    paddingBottom: 14,
  },

  platformLogo: {
    width: 52,
    height: 22,
    marginBottom: 8,
  },
  platformRow: {
    backgroundColor: 'white',
    borderRadius: 4,
    paddingHorizontal: 8,
    width: '25%',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    height: 30,
  },
  platformRow2: {
    backgroundColor: 'white',
    borderRadius: 4,
    flexDirection: 'row',
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 0,
    height: 30,
  },
  platformBadgeImage: {
    width: 60,
    height: 24,
    marginTop: 4,
  },
  platformBadgeImage3: {
    width: 30,
    height: 24,
    marginBottom: 6,
  },
  platformBadgeText: {
    color: '#000000ff',
    fontFamily: 'SSTBadge',
    fontSize: 13,
  },
});