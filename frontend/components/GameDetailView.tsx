import { viewEntry, transition } from '@/components/launcherMotion';
import { isRetroPlatform, PLATFORM_IDS, PLATFORMS, RETRO_SYSTEMS } from '@/constants/platforms';
import { PSIcons } from '@/constants/psIcons';
import { useTranslation } from '@/contexts/LanguageContext';
import { splitPlaytime, parsePlaytime, playtimePatch, type PlaytimeFields } from '@/services/playtimeService';
import { toastService } from '@/services/toastService';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { Image } from 'expo-image';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { ConsoleItem } from '../app/(tabs)/index';
import { useUser } from '../contexts/UserContext';
import { fetchGameVideosByName } from '../services/gameVideoService';
import {
    fetchIgdbFieldData,
    fetchPsnFieldData,
    fetchRawgFieldData,
    fetchSteamFieldData,
    type SourceFieldData,
} from '../services/metadataFields';
import { resolveFieldSyncPreferences } from '../services/metadataPreferences';
import { isPsnEligiblePlatform, psnLocaleForLanguage, searchPsnGames } from '../services/psnMetadataService';
import { fetchRawgGameData, fetchRawgMediaByName } from '../services/rawgService';
import { soundService } from '../services/soundService';
import { fetchSteamDescription, isPlaytimePlaceholder } from '../services/steamDescriptionService';
import { fetchSteamGridAssets as fetchSteamGridAssetsService, fetchSteamGridData as fetchSteamGridDataService } from '../services/steamGridService';
import { handleStoreInstall } from '../services/storeInstaller';
import { getSteamAppId, getSteamLaunchPath, isSteamGame, resolveSteamLaunchPath } from '../services/steamLaunchService';
import { resolveGameScreenshots, SteamMediaItem } from '../services/steamMediaService';
import { fetchSteamNewsByName, SteamNewsItem } from '../services/steamNewsService';
import { AnimatedSpinningBorderSettings as EditSpinningBorder } from './AnimatedSpinningBorders';
import BackgroundVideo from './BackgroundVideo';
import DeleteConfirmView from './DeleteConfirmView';
import GameInfoPanel from './GameInfoPanel';
import KHInsiderMusicModal from './KHInsiderMusicModal';
import PSIcon from './PSIcon';
import VirtualKeyboard from './VirtualKeyboard';
import { DetailLightboxModal } from './detail/DetailLightboxModal';
import { extractPathFromSource, resolveEditSource } from './detail/detailHelpers';
import { createGameDetailStyles as createStyles, type ScaleFn } from './detail/GameDetailView.styles';


type EditField = 'title' | 'description' | 'path' | 'launchArgs' | keyof PlaytimeFields;

interface GameDetailViewProps {
  isVisible: boolean;
  item: ConsoleItem | null;
  onClose: () => void;
  onLaunch?: (id: string, path: string, launchArgs?: string) => void;
  onRefresh?: (updatedGame?: Partial<ConsoleItem>) => void;
  isLaunching?: boolean;
  inputMode: 'keyboard' | 'gamepad';
  installedSteamAppIds?: Set<string> | null;
  onOpenMediaGallery?: () => void;
  /** Abre la vista de trofeos con la lista de logros del juego. */
  onOpenTrophies?: () => void;
  /** Hay un mando conectado. El teclado virtual solo se muestra si es true. */
  gamepadConnected?: boolean;
  initialEditMode?: boolean;
}

const GameDetailView: React.FC<GameDetailViewProps> = ({ isVisible, item, onClose, onLaunch, onRefresh, isLaunching, inputMode, installedSteamAppIds = null, onOpenMediaGallery, onOpenTrophies, gamepadConnected = false, initialEditMode = false }) => {
  const detailContentAnimatedStyle = viewEntry;
  const [isEditModalVisible, setEditModalVisible] = useState(false);
  const [isDeleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [editData, setEditData] = useState<Partial<ConsoleItem>>({});
  const [isSyncing, setIsSyncing] = useState(false);
  const [focusIndex, setFocusIndex] = useState(0); // 0:Jugar, 1:···, 2:Trofeos, 3:Amigos, 100+:Media, 200+:Logros, 4+:Noticias
  const prevFocusIndexRef = React.useRef(0);
  const [achievementCount, setAchievementCount] = useState(0);
  const bottomScrollRef = useRef<ScrollView>(null);
  const [editModalFocusIndex, setEditModalFocusIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<'basic' | 'path' | 'art'>('basic');
  const [editVKField, setEditVKFieldState] = useState<EditField | null>(null);
  const { activeUser } = useUser();
  const [selectedMediaIndex, setSelectedMediaIndex] = useState<number | null>(null);
  const [isKhinsiderModalVisible, setKhinsiderModalVisible] = useState(false);

  // ─── Audio de foco local (se reproduce dentro del GameDetailView) ───────────
  const detailAudioRef = useRef<AudioPlayer | null>(null);
  const detailAudioPathRef = useRef<string | null>(null);

  // States for SteamGridDB Asset Selector Screen
  const [isAssetSelectorVisible, setAssetSelectorVisible] = useState(false);
  const [assetSelectorTab, setAssetSelectorTab] = useState<'capsule' | 'capsule_wide' | 'hero' | 'logo' | 'icon' | 'manage'>('capsule');
  const [assetsData, setAssetsData] = useState<{
    grids: any[];
    heroes: any[];
    logos: any[];
    icons: any[];
  }>({ grids: [], heroes: [], logos: [], icons: [] });
  const [selectedDimensionFilter, setSelectedDimensionFilter] = useState<'all' | '2:3' | '22:31' | '1:1' | '92:43'>('all');
  const [isLoadingAssets, setIsLoadingAssets] = useState(false);
  // Fuente de imágenes: SteamGridDB (portadas/logos/iconos con dimensiones precisas),
  // RAWG (fondo principal + fondo adicional + capturas), IGDB (cover + artworks +
  // screenshots) o PSN (portadas y fondos de los candidatos del Store).
  // RAWG e IGDB solo aplican a cápsula, cápsula ancha e imagen
  // principal — no tienen logos ni iconos. PSN además aporta portadas
  // cuadradas que sirven como logo.
  const [assetSource, setAssetSource] = useState<'steamgrid' | 'rawg' | 'igdb' | 'psn'>('steamgrid');
  const [rawgAssetsData, setRawgAssetsData] = useState<{ background: any[]; screenshots: any[] }>({ background: [], screenshots: [] });
  const [isLoadingRawgAssets, setIsLoadingRawgAssets] = useState(false);
  const rawgAssetsLoadedForTitleRef = useRef<string | null>(null);
  const [igdbAssetsData, setIgdbAssetsData] = useState<{ covers: any[]; artworks: any[]; screenshots: any[] }>({ covers: [], artworks: [], screenshots: [] });
  const [isLoadingIgdbAssets, setIsLoadingIgdbAssets] = useState(false);
  const igdbAssetsLoadedForTitleRef = useRef<string | null>(null);
  const [psnAssetsData, setPsnAssetsData] = useState<{ covers: any[]; backgrounds: any[] }>({ covers: [], backgrounds: [] });
  const [isLoadingPsnAssets, setIsLoadingPsnAssets] = useState(false);
  const psnAssetsLoadedForTitleRef = useRef<string | null>(null);
  const [sliderValue, setSliderValue] = useState(5);
  const [assetSelectorFocusArea, setAssetSelectorFocusArea] = useState<'tabs' | 'filters' | 'grid'>('tabs');
  const [gridFocusIndex, setGridFocusIndex] = useState(0);
  const [filterFocusIndex, setFilterFocusIndex] = useState(0);
  const [currentPage, setCurrentPage] = useState(0);
  const [sliderWidth, setSliderWidth] = useState(160);
  const ITEMS_PER_PAGE = 15;
  // Ref to the slider's DOM node (used to measure it on every drag move, not just on layout)
  // and a ref (not state) to track "is the mouse currently down on the slider" so the
  // window-level mousemove/mouseup listeners always read the latest value without having
  // to be re-subscribed on every render.
  const sliderContainerRef = useRef<any>(null);
  const isDraggingSliderRef = useRef(false);

  useEffect(() => {
    setSelectedDimensionFilter('all');
  }, [assetSelectorTab]);

  const getAvailableDimensionFilters = (): ('all' | '2:3' | '22:31' | '1:1' | '92:43')[] => {
    if (assetSelectorTab === 'capsule') {
      return ['all', '2:3', '22:31', '1:1'];
    }
    if (assetSelectorTab === 'capsule_wide') {
      return ['all', '92:43', '1:1'];
    }
    return ['all'];
  };

  const getDimensionFilterLabel = (filter: string) => {
    if (assetSelectorTab !== 'capsule' && assetSelectorTab !== 'capsule_wide') {
      return t('edit.filters');
    }
    switch (filter) {
      case 'all': return t('edit.filterAll');
      case '2:3': return t('edit.filterVertical');
      case '22:31': return t('edit.filterGalaxy');
      case '92:43': return t('edit.filterHorizontal');
      case '1:1': return t('edit.filterSquare');
      default: return t('edit.filterBy');
    }
  };

  const cycleDimensionFilter = () => {
    const available = getAvailableDimensionFilters();
    const currentIdx = available.indexOf(selectedDimensionFilter);
    let nextIdx = currentIdx + 1;
    if (nextIdx >= available.length) nextIdx = 0;
    setSelectedDimensionFilter(available[nextIdx]);
    setGridFocusIndex(0);
    setCurrentPage(0);
  };

  const { t, language } = useTranslation();

  // Pestañas donde RAWG/IGDB pueden aportar imágenes (no tienen logos ni iconos).
  // PSN aporta portadas (cápsula y logo) y fondos (cápsula ancha e imagen principal).
  const isRawgEligibleTab = (tab: string) => tab === 'capsule' || tab === 'capsule_wide' || tab === 'hero';
  const isIgdbEligibleTab = (tab: string) => tab === 'capsule' || tab === 'capsule_wide' || tab === 'hero';
  const isPsnEligibleTab = (tab: string) => tab === 'capsule' || tab === 'capsule_wide' || tab === 'hero' || tab === 'logo';

  const getActiveTabList = () => {
    if (assetSource === 'rawg' && isRawgEligibleTab(assetSelectorTab)) {
      const combined = assetSelectorTab === 'capsule'
        ? [...rawgAssetsData.background]
        : [...rawgAssetsData.background, ...rawgAssetsData.screenshots];
      const seenUrls = new Set<string>();
      return combined.filter((a: any) => {
        if (!a?.url || seenUrls.has(a.url)) return false;
        seenUrls.add(a.url);
        return true;
      });
    }

    if (assetSource === 'igdb' && isIgdbEligibleTab(assetSelectorTab)) {
      const combined = assetSelectorTab === 'capsule'
        ? [...igdbAssetsData.covers]
        : [...igdbAssetsData.artworks, ...igdbAssetsData.screenshots];
      const seenUrls = new Set<string>();
      return combined.filter((a: any) => {
        if (!a?.url || seenUrls.has(a.url)) return false;
        seenUrls.add(a.url);
        return true;
      });
    }

    if (assetSource === 'psn' && isPsnEligibleTab(assetSelectorTab)) {
      const combined = (assetSelectorTab === 'capsule' || assetSelectorTab === 'logo')
        ? [...psnAssetsData.covers]
        : [...psnAssetsData.backgrounds];
      const seenUrls = new Set<string>();
      return combined.filter((a: any) => {
        if (!a?.url || seenUrls.has(a.url)) return false;
        seenUrls.add(a.url);
        return true;
      });
    }

    if (!assetsData) return [];

    let list: any[] = [];
    switch (assetSelectorTab) {
      case 'capsule':
      case 'capsule_wide':
        list = assetsData.grids || [];
        break;
      case 'hero':
        return assetsData.heroes || [];
      case 'logo':
        return assetsData.logos || [];
      case 'icon':
        return assetsData.icons || [];
      default:
        return [];
    }

    const isCapsule = assetSelectorTab === 'capsule';

    let finalFiltered: any[] = [];

    if (selectedDimensionFilter === '1:1') {
      finalFiltered = list.filter((g: any) => {
        const w = Number(g.width) || 0;
        const h = Number(g.height) || 0;
        return w === h && w > 0;
      });
    } else if (isCapsule) {
      const verticalList = list.filter((g: any) => {
        const w = Number(g.width) || 0;
        const h = Number(g.height) || 0;
        return w <= h;
      });

      if (selectedDimensionFilter === '2:3') {
        finalFiltered = verticalList.filter((g: any) => {
          const w = Number(g.width) || 0;
          const h = Number(g.height) || 0;
          return h > 0 && Math.abs(w / h - 2 / 3) < 0.05;
        });
      } else if (selectedDimensionFilter === '22:31') {
        finalFiltered = verticalList.filter((g: any) => {
          const w = Number(g.width) || 0;
          const h = Number(g.height) || 0;
          return h > 0 && Math.abs(w / h - 22 / 31) < 0.05;
        });
      } else {
        const squares = verticalList.filter((g: any) => g.width === g.height);
        const nonSquares = verticalList.filter((g: any) => g.width < g.height);
        finalFiltered = [...squares, ...nonSquares];
      }
    } else {
      const horizontalList = list.filter((g: any) => {
        const w = Number(g.width) || 0;
        const h = Number(g.height) || 0;
        return w >= h;
      });

      if (selectedDimensionFilter === '92:43') {
        finalFiltered = horizontalList.filter((g: any) => {
          const w = Number(g.width) || 0;
          const h = Number(g.height) || 0;
          return h > 0 && Math.abs(w / h - 92 / 43) < 0.05;
        });
      } else {
        finalFiltered = horizontalList;
      }
    }

    // Deduplicate to avoid React key collisions if the API returns duplicates
    const seen = new Set();
    const uniqueFiltered = finalFiltered.filter(g => {
      if (!g.id) return true;
      if (seen.has(g.id)) return false;
      seen.add(g.id);
      return true;
    });

    return uniqueFiltered;
  };


  const cycleTab = (direction: number) => {
    const tabIndices: ('capsule' | 'capsule_wide' | 'hero' | 'logo' | 'icon' | 'manage')[] = [
      'capsule', 'capsule_wide', 'hero', 'logo', 'icon', 'manage'
    ];
    const currentIdx = tabIndices.indexOf(assetSelectorTab);
    let nextIdx = currentIdx + direction;
    if (nextIdx < 0) nextIdx = tabIndices.length - 1;
    if (nextIdx >= tabIndices.length) nextIdx = 0;

    setAssetSelectorTab(tabIndices[nextIdx]);
    if (assetSelectorFocusArea === 'filters') setAssetSelectorFocusArea('tabs');
    setSelectedDimensionFilter('all');
    setGridFocusIndex(0);
    setCurrentPage(0);
  };

  const openAssetSelector = async (initialTab: 'capsule' | 'capsule_wide' | 'hero' | 'logo' | 'icon' | 'manage') => {
    setAssetSelectorTab(initialTab);
    setSelectedDimensionFilter('all');
    setAssetSelectorVisible(true);
    setAssetSelectorFocusArea('tabs');
    setGridFocusIndex(0);
    setFilterFocusIndex(0);
    setCurrentPage(0);
    setAssetSource('steamgrid');
    rawgAssetsLoadedForTitleRef.current = null;
    setRawgAssetsData({ background: [], screenshots: [] });
    igdbAssetsLoadedForTitleRef.current = null;
    setIgdbAssetsData({ covers: [], artworks: [], screenshots: [] });
    psnAssetsLoadedForTitleRef.current = null;
    setPsnAssetsData({ covers: [], backgrounds: [] });

    setIsLoadingAssets(true);
    try {
      const result = await fetchSteamGridAssetsService(editData.title || '');
      setAssetsData(result);
    } catch (err) {
      console.error('Failed to load SteamGridDB assets', err);
      setAssetsData({ grids: [], heroes: [], logos: [], icons: [] });
    } finally {
      setIsLoadingAssets(false);
    }
  };

  // Carga bajo demanda las imágenes de RAWG (fondo principal, fondo adicional
  // y capturas) al elegir esa fuente en el selector de assets. Se cachea por
  // título dentro de la sesión del selector para no repetir la petición al
  // cambiar de pestaña o alternar la fuente varias veces.
  const loadRawgAssets = async () => {
    const title = editData.title || '';
    if (!title) {
      setRawgAssetsData({ background: [], screenshots: [] });
      return;
    }
    if (rawgAssetsLoadedForTitleRef.current === title) return;

    setIsLoadingRawgAssets(true);
    try {
      const [gameRes, shotsRes] = await Promise.all([
        fetchRawgGameData(title),
        fetchRawgMediaByName(title),
      ]);

      const background: any[] = [];
      if (gameRes.success && gameRes.data) {
        const gameId = gameRes.data.id;
        if (gameRes.data.background_image) {
          background.push({
            id: `rawg_bg_${gameId}`,
            url: gameRes.data.background_image,
            thumb: gameRes.data.background_image,
            width: 0,
            height: 0,
            author: null,
          });
        }
        if (gameRes.data.background_image_additional) {
          background.push({
            id: `rawg_bg2_${gameId}`,
            url: gameRes.data.background_image_additional,
            thumb: gameRes.data.background_image_additional,
            width: 0,
            height: 0,
            author: null,
          });
        }
      }

      const screenshots = (shotsRes.success && shotsRes.data)
        ? shotsRes.data.map((shot) => ({
          id: `rawg_shot_${shot.id}`,
          url: shot.image,
          thumb: shot.image,
          width: shot.width || 0,
          height: shot.height || 0,
          author: null,
        }))
        : [];

      setRawgAssetsData({ background, screenshots });
      rawgAssetsLoadedForTitleRef.current = title;
    } catch (err) {
      console.error('Failed to load RAWG assets', err);
      setRawgAssetsData({ background: [], screenshots: [] });
    } finally {
      setIsLoadingRawgAssets(false);
    }
  };

  // Carga bajo demanda las imágenes de IGDB (cover, artworks y capturas) al
  // elegir esa fuente en el selector de assets. Se cachea por título dentro
  // de la sesión del selector, igual que RAWG.
  const loadIgdbAssets = async () => {
    const title = editData.title || '';
    if (!title) {
      setIgdbAssetsData({ covers: [], artworks: [], screenshots: [] });
      return;
    }
    if (igdbAssetsLoadedForTitleRef.current === title) return;

    setIsLoadingIgdbAssets(true);
    try {
      const result = await (window as any).electronAPI.fetchIgdbAssets(title);
      if (result?.success && result.data) {
        setIgdbAssetsData({
          covers: result.data.covers || [],
          artworks: result.data.artworks || [],
          screenshots: result.data.screenshots || [],
        });
      } else {
        setIgdbAssetsData({ covers: [], artworks: [], screenshots: [] });
      }
      igdbAssetsLoadedForTitleRef.current = title;
    } catch (err) {
      console.error('Failed to load IGDB assets', err);
      setIgdbAssetsData({ covers: [], artworks: [], screenshots: [] });
    } finally {
      setIsLoadingIgdbAssets(false);
    }
  };

  // Carga bajo demanda las imágenes de PSN (portadas y fondos de los
  // candidatos del Store) al elegir esa fuente en el selector de assets.
  // Se cachea por título dentro de la sesión del selector, igual que RAWG.
  const loadPsnAssets = async () => {
    const title = editData.title || '';
    if (!title) {
      setPsnAssetsData({ covers: [], backgrounds: [] });
      return;
    }
    if (psnAssetsLoadedForTitleRef.current === title) return;

    setIsLoadingPsnAssets(true);
    try {
      const results = await searchPsnGames(title, { limit: 24, locale: psnLocaleForLanguage(language) });
      const covers = results
        .filter((r) => r.coverUrl)
        .map((r) => ({
          id: `psn_cover_${r.id}`,
          url: r.coverUrl,
          thumb: r.coverUrl,
          width: 0,
          height: 0,
          author: null,
        }));
      const backgrounds = results
        .filter((r) => r.backgroundUrl)
        .map((r) => ({
          id: `psn_bg_${r.id}`,
          url: r.backgroundUrl as string,
          thumb: r.backgroundUrl as string,
          width: 0,
          height: 0,
          author: null,
        }));
      setPsnAssetsData({ covers, backgrounds });
      psnAssetsLoadedForTitleRef.current = title;
    } catch (err) {
      console.error('Failed to load PSN assets', err);
      setPsnAssetsData({ covers: [], backgrounds: [] });
    } finally {
      setIsLoadingPsnAssets(false);
    }
  };

  // Al elegir RAWG como fuente (mientras el selector está abierto), dispara la carga.
  useEffect(() => {
    if (!isAssetSelectorVisible) return;
    if (assetSource !== 'rawg') return;
    if (!isRawgEligibleTab(assetSelectorTab)) return;
    loadRawgAssets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetSource, isAssetSelectorVisible, assetSelectorTab]);

  // Al elegir IGDB como fuente (mientras el selector está abierto), dispara la carga.
  useEffect(() => {
    if (!isAssetSelectorVisible) return;
    if (assetSource !== 'igdb') return;
    if (!isIgdbEligibleTab(assetSelectorTab)) return;
    loadIgdbAssets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetSource, isAssetSelectorVisible, assetSelectorTab]);

  // Al elegir PSN como fuente (mientras el selector está abierto), dispara la carga.
  useEffect(() => {
    if (!isAssetSelectorVisible) return;
    if (assetSource !== 'psn') return;
    if (!isPsnEligibleTab(assetSelectorTab)) return;
    loadPsnAssets();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetSource, isAssetSelectorVisible, assetSelectorTab]);

  // Logo/icono no tienen equivalente en RAWG ni IGDB (PSN solo aporta logo):
  // si el usuario cambia a esas pestañas mientras una de esas fuentes está
  // activa, volvemos automáticamente a SteamGridDB.
  useEffect(() => {
    if (assetSource === 'rawg' && !isRawgEligibleTab(assetSelectorTab)) {
      setAssetSource('steamgrid');
    }
    if (assetSource === 'igdb' && !isIgdbEligibleTab(assetSelectorTab)) {
      setAssetSource('steamgrid');
    }
    if (assetSource === 'psn' && !isPsnEligibleTab(assetSelectorTab)) {
      setAssetSource('steamgrid');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetSelectorTab]);

  const saveQueueRef = useRef<Promise<any>>(Promise.resolve());

  const persistPartial = (partial: Record<string, any>) => {
    const gameId = editData.id || item?.id;
    if (!gameId || !(window as any).electronAPI) return;
    const payload = { id: gameId, title: editData.title || item?.title, ...partial };
    saveQueueRef.current = saveQueueRef.current
      .then(() => (window as any).electronAPI.updateApp(payload))
      .then((r: any) => {
        if (r?.success) onRefresh?.(payload);
      })
      .catch((e: any) => console.error('[Detail] error guardando', e));
  };

  const applySelectedAsset = (url: string) => {
    const tab = assetSelectorTab;
    const field =
      tab === 'hero' ? 'backgroundImage' :
        tab === 'logo' ? 'logo' :
          tab === 'icon' ? 'icon' : 'image';

    setEditData((prev) => ({ ...prev, [field]: url }));
    soundService.playActivation?.();
    // No cerramos el selector: el usuario puede cambiar de pestaña (cápsula,
    // imagen principal, logo, ícono) y seleccionar una imagen para cada una
    // antes de volver atrás, en vez de tener que reabrir el selector por cada tipo.

    // Auto-save parcial serializado para evitar saturación de memoria e IPC
    persistPartial({ [field]: url });
  };

  // Determina si un asset del grid es el que está actualmente asignado al
  // campo correspondiente a la pestaña activa (cápsula → image, imagen
  // principal → backgroundImage, logo → logo, ícono → icon), para mostrarle
  // un check de "seleccionado" sin necesidad de cerrar el selector.
  const isAssetCurrentlySelected = (asset: { url: string }) => {
    if (!asset?.url) return false;
    if (assetSelectorTab === 'capsule' || assetSelectorTab === 'capsule_wide') {
      return editData.image === asset.url;
    }
    if (assetSelectorTab === 'hero') {
      return editData.backgroundImage === asset.url;
    }
    if (assetSelectorTab === 'logo') {
      return editData.logo === asset.url;
    }
    if (assetSelectorTab === 'icon') {
      return (editData as any).icon === asset.url;
    }
    return false;
  };

  const handleLocalUpload = async () => {
    if (!(window as any).electronAPI) return;
    const img = await (window as any).electronAPI.selectImage();
    if (img) {
      applySelectedAsset(img);
    }
  };

  const handleManageAction = async (idx: number) => {
    if (!(window as any).electronAPI) return;

    if (idx === 0) {
      const img = await (window as any).electronAPI.selectImage();
      if (img) {
        setEditData((prev) => ({ ...prev, image: img }));
        persistPartial({ image: img });
      }
    } else if (idx === 1) {
      const img = await (window as any).electronAPI.selectImage();
      if (img) {
        setEditData((prev) => ({ ...prev, logo: img }));
        persistPartial({ logo: img });
      }
    } else if (idx === 2) {
      const img = await (window as any).electronAPI.selectImage();
      if (img) {
        setEditData((prev) => ({ ...prev, backgroundImage: img }));
        persistPartial({ backgroundImage: img });
      }
    } else if (idx === 3) {
      setEditData((prev) => ({ ...prev, image: undefined, logo: undefined, backgroundImage: undefined }));
      persistPartial({ image: '', logo: '', backgroundImage: '' });
      toastService.show(t('edit.assetsReset'));
    }
  };

  const updateSliderFromClientX = useCallback((clientX: number) => {
    const node = sliderContainerRef.current;
    const rect = node?.getBoundingClientRect ? node.getBoundingClientRect() : null;
    if (!rect || rect.width === 0) return;
    const x = clientX - rect.left;
    const pct = Math.max(0, Math.min(1, x / rect.width));
    const val = Math.round(3 + pct * 5);
    setSliderValue(val);
  }, []);

  const handleSliderMouseDown = (e: any) => {
    isDraggingSliderRef.current = true;
    setAssetSelectorFocusArea('filters');
    setFilterFocusIndex(3);
    updateSliderFromClientX(e.clientX ?? e.nativeEvent?.clientX);
  };

  // Kept for non-web / fallback taps (single tap without drag)
  const handleSliderPress = (e: any) => {
    const x = e.nativeEvent.locationX;
    const pct = Math.max(0, Math.min(1, x / sliderWidth));
    const val = Math.round(3 + pct * 5);
    setSliderValue(val);
    setAssetSelectorFocusArea('filters');
    setFilterFocusIndex(3);
  };

  // Global listeners so dragging keeps working even if the cursor moves off the
  // slider track mid-drag, and so the slider never gets "stuck" after a click.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDraggingSliderRef.current) return;
      updateSliderFromClientX(e.clientX);
    };
    const handleMouseUp = () => {
      isDraggingSliderRef.current = false;
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [updateSliderFromClientX]);

  const sources = [
    { id: 'steamgrid', label: 'SteamGridDB', available: true },
    { id: 'rawg', label: 'RAWG', available: isRawgEligibleTab(assetSelectorTab) },
    { id: 'igdb', label: 'IGDB', available: isIgdbEligibleTab(assetSelectorTab) },
    { id: 'psn', label: 'PSN', available: isPsnEligibleTab(assetSelectorTab) },
  ] as const;
  const availableSources = sources.filter(source => source.available);
  const showDimensions = assetSource === 'steamgrid' && getAvailableDimensionFilters().length > 1;
  const showAdjust = assetSelectorTab === 'logo' || assetSelectorTab === 'hero';
  // Negative indices precede the existing dimension, upload, adjustment and size controls.
  const filterOrder = [
    ...(availableSources.length > 1 ? availableSources.map((_, i) => i - availableSources.length) : []),
    ...(showDimensions ? [0] : []), 1, ...(showAdjust ? [2] : []), 3,
  ];
  const selectSource = (index: number) => {
    const source = availableSources[index];
    if (!source) return;
    setAssetSource(source.id);
    setAssetSelectorFocusArea('filters');
    setFilterFocusIndex(index - availableSources.length);
    setGridFocusIndex(0);
    setCurrentPage(0);
  };
  const enterFilters = () => {
    if (assetSelectorTab === 'manage') {
      setAssetSelectorFocusArea('grid');
      setGridFocusIndex(0);
    } else {
      setAssetSelectorFocusArea('filters');
      setFilterFocusIndex(showDimensions ? 0 : 1);
    }
  };
  const changePage = (delta: number) => {
    const next = currentPage + delta;
    if (next < 0 || next >= totalPages) return;
    setCurrentPage(next);
    setGridFocusIndex(0);
    soundService.playNavigation();
  };
  const handleAssetSelectorKeyDown = (e: KeyboardEvent) => {
    const numCols = Math.round(sliderValue);
    if (e.key === 's' || e.key === 'S') {
      soundService.playActivation?.();
      setAssetSelectorVisible(false);
      return;
    }

    // Q/e or L1/R1 tab switching
    if (e.key === 'q' || e.key === 'Q') {
      cycleTab(-1);
      return;
    }
    if (e.key === 'e' || e.key === 'E') {
      cycleTab(1);
      return;
    }

    // Square button to cycle dimension filters
    if (e.key === 'x' || e.key === 'X') {
      cycleDimensionFilter();
      return;
    }

    if (e.key === 'z' || e.key === 'Z') return changePage(-1);
    if (e.key === 'c' || e.key === 'C') return changePage(1);

    if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
      setAssetSelectorVisible(false);
      return;
    }

    if (assetSelectorFocusArea === 'tabs') {
      if (e.key === 'ArrowRight') {
        cycleTab(1);
      } else if (e.key === 'ArrowLeft') {
        cycleTab(-1);
      } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
        enterFilters();
      }
    } else if (assetSelectorFocusArea === 'filters') {
      const pos = filterOrder.indexOf(filterFocusIndex);
      if (e.key === 'ArrowRight') {
        if (filterFocusIndex === 3) setSliderValue(prev => Math.min(prev + 1, 8));
        else setFilterFocusIndex(filterOrder[pos + 1]);
      } else if (e.key === 'ArrowLeft') {
        if (filterFocusIndex === 3 && sliderValue > 3) setSliderValue(prev => prev - 1);
        else if (pos > 0) setFilterFocusIndex(filterOrder[pos - 1]);
      } else if (e.key === 'ArrowUp') {
        setAssetSelectorFocusArea('tabs');
      } else if (e.key === 'ArrowDown' && paginatedList.length) {
        setAssetSelectorFocusArea('grid');
        setGridFocusIndex(0);
      } else if (e.key === 'Enter') {
        if (filterFocusIndex < 0) selectSource(filterFocusIndex + availableSources.length);
        else if (filterFocusIndex === 0) cycleDimensionFilter();
        else if (filterFocusIndex === 1) handleLocalUpload();
        else if (filterFocusIndex === 2 && showAdjust) toastService.show(t('edit.logoAdjustMode'));
      }
    }

    else if (assetSelectorFocusArea === 'grid') {
      if (assetSelectorTab === 'manage') {
        if (e.key === 'ArrowRight') {
          setGridFocusIndex(prev => Math.min(prev + 1, 3));
        } else if (e.key === 'ArrowLeft') {
          setGridFocusIndex(prev => Math.max(prev - 1, 0));
        } else if (e.key === 'ArrowUp') {
          setAssetSelectorFocusArea('tabs');
        } else if (e.key === 'Enter') {
          handleManageAction(gridFocusIndex);
        }
      } else {
        const listLength = paginatedList.length;
        if (listLength === 0) return;

        if (e.key === 'ArrowRight') {
          setGridFocusIndex(prev => Math.min(prev + 1, listLength - 1));
        } else if (e.key === 'ArrowLeft') {
          setGridFocusIndex(prev => Math.max(prev - 1, 0));
        } else if (e.key === 'ArrowDown') {
          if (gridFocusIndex + numCols < listLength) {
            setGridFocusIndex(prev => prev + numCols);
          }
        } else if (e.key === 'ArrowUp') {
          if (gridFocusIndex - numCols >= 0) {
            setGridFocusIndex(prev => prev - numCols);
          } else {
            enterFilters();
          }
        } else if (e.key === 'Enter') {
          const selectedAsset = paginatedList[gridFocusIndex];
          if (selectedAsset && selectedAsset.url) {
            applySelectedAsset(selectedAsset.url);
          }
        }
      }
    }
  };

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  // Dimensiones en píxeles reales del lightbox de medios (16:9), calculadas a
  // partir del ancho de ventana. YoutubePlayer (WebView por debajo) necesita
  // height/width numéricos — no acepta '100%' como styles.lightboxVideo.


  // Escala de UI en función de la resolución real de la ventana.
  // Usa el eje MAS grande (no el mas chico) respecto a 1920x1080, para que
  // ventanas ultra-wide (mucho ancho, alto normal) no encojan todo el panel.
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
  const editorSize = useMemo<ScaleFn>(() => {
    const scale = Math.min(windowWidth / 1920, windowHeight / 1080);
    return px => Math.round(px * scale);
  }, [windowWidth, windowHeight]);
  const styles = useMemo(() => createStyles(s, editorSize), [s, editorSize]);

  const lightboxPlayerWidth = Math.min(windowWidth * 0.82, s(1060));
  const lightboxPlayerHeight = lightboxPlayerWidth * (9 / 16);
  const isSmallScreen = windowWidth < 1100;

  // focusIndex >= 2 → ocultar logo+botones (topPanel)
  // focusIndex >= 4 → ocultar cards trofeos/amigos
  // Auto-scroll del panel inferior en GameDetailView para mantener la fila enfocada en pantalla.
  // Los valores anteriores eran coordenadas fijas que NO tenían en cuenta que GameInfoPanel
  // colapsa las secciones superiores (maxHeight → 0, 300 ms) cuando se navega hacia abajo.
  // Una vez que esas animaciones terminan, el elemento enfocado siempre queda en y≈0 del
  // ScrollView (sólo el paddingTop=60 queda como margen visual). Por eso scrolleamos a y=0
  // con un retraso mínimo mayor que la duración de la animación (350 ms).
  useEffect(() => {
    if (!isVisible || !bottomScrollRef.current) return;
    // Al volver al área de título/botones el panel baja a su posición original
    if (focusIndex <= 1) {
      bottomScrollRef.current.scrollTo({ y: 0, animated: true });
      return;
    }
    // Para cualquier sección inferior (cards, capturas, logros, noticias, metadata)
    // las secciones precedentes se colapsan via GameInfoPanel (maxHeight→0, 300 ms).
    // Esperamos 320 ms para que el layout se estabilice y luego scrolleamos a 0.
    const timer = setTimeout(() => {
      bottomScrollRef.current?.scrollTo({ y: 0, animated: true });
    }, 320);
    return () => clearTimeout(timer);
  }, [focusIndex, isVisible]);

  // Each result set starts at the top, including pages with unchanged card positions.
  useEffect(() => {
    assetGridScrollRef.current?.scrollTo({ y: 0, animated: false });
    assetGridScrollOffsetRef.current = 0;
  }, [currentPage, assetSelectorTab, selectedDimensionFilter, assetSource, isAssetSelectorVisible]);

  // Auto-scroll the asset grid so the focused card stays visible
  const assetGridScrollOffsetRef = React.useRef(0);
  const [gridHeight, setGridHeight] = useState(0);

  useEffect(() => {
    if (!gridHeight || assetSelectorFocusArea !== 'grid' || assetSelectorTab === 'manage') return;
    const layout = cardLayoutsRef.current[gridFocusIndex];
    if (!layout || !assetGridScrollRef.current) return;

    const cardTop = layout.y;
    const cardBottom = layout.y + layout.height;
    const scrollTop = assetGridScrollOffsetRef.current;
    const scrollBottom = scrollTop + gridHeight;

    // Only scroll if card is outside visible window
    if (cardBottom > scrollBottom - 20) {
      // Card is below: scroll so card bottom is visible with padding
      (assetGridScrollRef.current as any).scrollTo({
        y: cardBottom - gridHeight + 20,
        animated: true,
      });
    } else if (cardTop < scrollTop + 20) {
      // Card is above: scroll so card top is visible with padding
      (assetGridScrollRef.current as any).scrollTo({
        y: Math.max(0, cardTop - 20),
        animated: true,
      });
    }
  }, [gridFocusIndex, assetSelectorFocusArea, gridHeight, assetSelectorTab]);


  const elevated = focusIndex >= 2;
  const hideCards = focusIndex >= 4;
  const topPanelStyle = transition({
    opacity: elevated ? 0 : 1, maxHeight: elevated ? 0 : 500,
    overflow: elevated ? 'hidden' : 'visible', transform: [{ translateY: elevated ? -20 : 0 }],
  }, 'opacity max-height transform', 300);
  const infoCardsStyle = transition({
    opacity: hideCards ? 0 : 1, maxHeight: hideCards ? 0 : 200,
    overflow: 'hidden', transform: [{ translateY: hideCards ? 20 : 0 }],
  }, 'opacity max-height transform', 300);
  const isGallery = item?.id === 'media_gallery';
  const scrollPaddingStyle = transition({
    paddingTop: elevated ? 60 : isGallery ? 520 : 380, paddingBottom: 80,
  }, 'padding-top', 350);
  const darkOverlayStyle = transition({ opacity: elevated ? 0.5 : 0 }, 'opacity', 350);

  const canEditTime = !['media', 'web'].includes(editData.type || item?.type || '');
  const [timeDraft, setTimeDraft] = useState<PlaytimeFields | null>(null);
  const originalTime = Number(item?.playtimeMinutes ?? item?.playtime_forever ?? 0);
  const timeFields = timeDraft ?? splitPlaytime(originalTime);
  const timeInvalid = canEditTime && timeDraft !== null && parsePlaytime(timeFields) === null;
  const changeTime = (key: keyof PlaytimeFields, value: string) => {
    setTimeDraft(prev => ({ ...(prev ?? splitPlaytime(originalTime)), [key]: value }));
  };
  const hoursRef = useRef<TextInput>(null);
  const minutesRef = useRef<TextInput>(null);
  const timeRowRef = useRef<View>(null);
  const editTitleRef = React.useRef<TextInput>(null);
  const editDescRef = React.useRef<TextInput>(null);
  const editPathInputRef = React.useRef<TextInput>(null);
  const editLaunchArgsRef = React.useRef<TextInput>(null);

  const editRefs = { title: editTitleRef, description: editDescRef, path: editPathInputRef,
    launchArgs: editLaunchArgsRef, hours: hoursRef, minutes: minutesRef };

  // Abrir un campo con teclado virtual solo si hay mando conectado.
  // Sin mando, se enfoca el input nativo para escribir con teclado físico/sistema.
  const setEditVKField = (field: EditField | null) => {
    if (field !== null && !gamepadConnected) {
      const ref = editRefs[field];
      ref.current?.focus();
      return;
    }
    setEditVKFieldState(field);
  };

  // Si el mando se desconecta con el teclado virtual abierto, ciérralo
  // y devuelve el foco al input nativo del campo que se estaba editando.
  useEffect(() => {
    if (!gamepadConnected && editVKField !== null) {
      const field = editVKField;
      setEditVKFieldState(null);
      const ref = editRefs[field];
      setTimeout(() => ref.current?.focus(), 60);
    }
  }, [gamepadConnected, editVKField]);
  const editPlatformScrollRef = React.useRef<ScrollView>(null);
  const editPlatformOffsets = React.useRef<number[]>([]);

  // Throttle para navegación horizontal en rows (capturas / noticias)
  const rowNavThrottleRef = React.useRef<number | null>(null);
  const ROW_NAV_INTERVAL = 150; // ms entre cada paso al mantener pulsado

  // Auto-scroll para el grid de assets
  const assetGridScrollRef = React.useRef<ScrollView>(null);
  const cardLayoutsRef = React.useRef<{ y: number; height: number }[]>([]);

  // Steam data
  const [steamNews, setSteamNews] = useState<SteamNewsItem[]>([]);
  const [steamMedia, setSteamMedia] = useState<SteamMediaItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);

  // Fetch steam data when item changes
  useEffect(() => {
    if (!item || !isVisible) return;
    const title = item.title;
    if (!title) return;
    let cancelled = false;

    setSteamMedia([]);
    setMediaLoading(true);
    (async () => {
      try {
        // Videos de fondo: siempre IGDB (embed de YouTube, siempre reproduce).
        // Capturas con filtro de plataforma (Steam solo en PC; resto, RAWG e IGDB).
        const [images, igdbVideos] = await Promise.all([
          resolveGameScreenshots(title, { platform: (item as any)?.platform, language }),
          fetchGameVideosByName(title),
        ]);

        if (cancelled) return;

        const videos: SteamMediaItem[] = (igdbVideos as unknown as SteamMediaItem[]) || [];

        if (!cancelled) {
          setSteamMedia([...videos, ...images]);
        }
      } catch (error) {
        console.error('[Media] Error obteniendo capturas:', error);
        if (!cancelled) setSteamMedia([]);
      } finally {
        if (!cancelled) setMediaLoading(false);
      }
    })();

    setSteamNews([]);
    if (activeUser?.settings?.showNews === false) {
      setNewsLoading(false);
    } else {
      setNewsLoading(true);
      fetchSteamNewsByName(title, language).then(news => {
        if (!cancelled) { setSteamNews(news); setNewsLoading(false); }
      });
    }

    return () => { cancelled = true; };
  }, [item?.id, isVisible, language, activeUser?.settings?.showNews]);


  useEffect(() => {
    if (item && isVisible) {
      prevFocusIndexRef.current = 0;
      setFocusIndex(0); // Reset focus when opening
      setAchievementCount(0);
      setEditData((prev) => {
        const isSameGame = prev?.id === item.id;
        const initialData: any = {
          id: item.id,
          title: (isSameGame && prev.title !== undefined) ? prev.title : item.title,
          description: (isSameGame && prev.description !== undefined) ? prev.description : (isSteamGame(item) && isPlaytimePlaceholder(item.description) ? '' : item.description),
          rating: (isSameGame && prev.rating !== undefined) ? prev.rating : item.rating,
          image: (isSameGame && prev.image !== undefined) ? prev.image : extractPathFromSource(item.image),
          logo: (isSameGame && prev.logo !== undefined) ? prev.logo : extractPathFromSource(item.logo),
          backgroundImage: (isSameGame && prev.backgroundImage !== undefined) ? prev.backgroundImage : extractPathFromSource(item.backgroundImage),
          video: (isSameGame && prev.video !== undefined) ? prev.video : extractPathFromSource(item.video),
          focusAudio: (isSameGame && prev.focusAudio !== undefined) ? prev.focusAudio : item.focusAudio,
          youtubeId: (isSameGame && prev.youtubeId !== undefined) ? prev.youtubeId : item.youtubeId,
          platform: (isSameGame && prev.platform !== undefined) ? prev.platform : item.platform,
          retroSystem: (isSameGame && (prev as any).retroSystem !== undefined) ? (prev as any).retroSystem : (item as any).retroSystem,
          path: (isSameGame && prev.path !== undefined) ? prev.path : (getSteamLaunchPath(item) || item.path || undefined),
          type: (isSameGame && prev.type !== undefined) ? prev.type : item.type,
          launchArgs: (isSameGame && prev.launchArgs !== undefined) ? prev.launchArgs : item.launchArgs,
        };
        return initialData;
      });
    }
  }, [item?.id, isVisible]);

  useEffect(() => {
    if (isVisible && initialEditMode) {
      setEditModalVisible(true);
    } else if (!isVisible) {
      setEditModalVisible(false);
    }
  }, [isVisible, initialEditMode]);

  // ─── Reproducir focusAudio dentro del GameDetailView ────────────────────────
  // Cuando el panel se abre y el juego tiene audio asignado, lo reproduce en loop.
  // Se detiene al cerrar el panel o al abrir un video (trailer/gameplay).
  useEffect(() => {
    if (!isVisible || Platform.OS !== 'web') return;

    const audioPath: string | undefined = (editData.focusAudio as string | undefined) ?? (item?.focusAudio as string | undefined);

    if (!audioPath) {
      // No hay audio: limpiar si había algo reproduciéndose
      if (detailAudioRef.current) {
        try { detailAudioRef.current.remove(); } catch (_) { }
        detailAudioRef.current = null;
        detailAudioPathRef.current = null;
        soundService.setCurrentGameAudio(null);
      }
      return;
    }

    // Si es el mismo audio ya en reproducción, no hacer nada
    if (detailAudioPathRef.current === audioPath && detailAudioRef.current) return;

    // Detener el audio anterior si cambió
    if (detailAudioRef.current) {
      try { detailAudioRef.current.remove(); } catch (_) { }
      detailAudioRef.current = null;
    }

    detailAudioPathRef.current = audioPath;

    const uri = audioPath.startsWith('http') || audioPath.startsWith('local-file://') || audioPath.startsWith('data:')
      ? audioPath
      : `local-file:///${audioPath.replace(/\\/g, '/')}`;

    let mounted = true;
    const startAudio = async () => {
      try {
        await soundService.pauseBackground();
        if (!mounted) return;
        const player = createAudioPlayer(uri);
        player.loop = true;
        player.volume = soundService.getGameVolume();
        const p = player.play() as any;
        if (p && typeof p.catch === 'function') {
          p.catch(() => { });
        }
        if (!mounted) { try { player.remove(); } catch (_) { } return; }
        detailAudioRef.current = player;
        soundService.setCurrentGameAudio(player);
      } catch (err) {
        console.warn('[GameDetailView] No se pudo reproducir focusAudio:', err);
        if (mounted && !isLaunching) soundService.playBackground();
      }
    };

    void startAudio();

    return () => {
      mounted = false;
      if (detailAudioRef.current) {
        try { detailAudioRef.current.remove(); } catch (_) { }
        detailAudioRef.current = null;
        detailAudioPathRef.current = null;
        soundService.setCurrentGameAudio(null);
      }
      if (!isLaunching) soundService.playBackground();
    };
  }, [isVisible, editData.focusAudio, item?.focusAudio, isLaunching]);

  // ─── Pausar/reanudar audio de foco al abrir/cerrar trailers ─────────────────
  useEffect(() => {
    if (!detailAudioRef.current) return;
    const media = selectedMediaIndex !== null ? steamMedia[selectedMediaIndex] : null;
    const isVideo = media?.type === 'movie';
    if (isVideo) {
      try { detailAudioRef.current.pause(); } catch (_) { }
    } else {
      try {
        const p = detailAudioRef.current.play() as any;
        if (p && typeof p.catch === 'function') {
          p.catch(() => { });
        }
      } catch (_) { }
    }
  }, [selectedMediaIndex, steamMedia]);

  // Steam: si la descripción es el placeholder de tiempo jugado (o está vacía),
  // traer la descripción real en el idioma del usuario
  useEffect(() => {
    if (!item || !isVisible || !isSteamGame(item)) return;
    if (!isPlaytimePlaceholder(item.description)) return;

    let cancelled = false;
    fetchSteamDescription(getSteamAppId(item as any) ?? item.title, language).then((desc) => {
      if (!cancelled && desc) setEditData((prev) => ({ ...prev, description: desc }));
    });
    return () => { cancelled = true; };
  }, [item?.id, isVisible, language]);

  useEffect(() => {
    if (isEditModalVisible) {
      setTimeDraft(null);
      setEditModalFocusIndex(23);
      setActiveTab('basic');
    }
  }, [isEditModalVisible, item?.id]);

  useEffect(() => {
    if (!isEditModalVisible || activeTab !== 'basic') return;
    const node = editModalFocusIndex === 42 || editModalFocusIndex === 43 ? timeRowRef.current
      : editModalFocusIndex === 14 ? editDescRef.current : editModalFocusIndex === 2 ? editTitleRef.current : null;
    (node as any)?.scrollIntoView?.({ block: 'nearest' });
  }, [editModalFocusIndex, activeTab, isEditModalVisible]);

  useEffect(() => {
    if (isEditModalVisible) {
      if (editModalFocusIndex === 23) setActiveTab('basic');
      else if (editModalFocusIndex === 24) setActiveTab('path');
      else if (editModalFocusIndex === 25) setActiveTab('art');
    }
  }, [editModalFocusIndex, isEditModalVisible]);

  // Auto-scroll platform row in Edit modal so the focused platform stays visible
  useEffect(() => {
    if (!isEditModalVisible) return;
    const isGame = (editData.type || item?.type) !== 'media' && (editData.type || item?.type) !== 'web';
    if (!isGame) return;
    const platformIdx = editModalFocusIndex - 30;
    if (platformIdx < 0 || platformIdx >= PLATFORMS.length) return;
    const offset = editPlatformOffsets.current[platformIdx];
    if (offset !== undefined && editPlatformScrollRef.current) {
      editPlatformScrollRef.current.scrollTo({ x: Math.max(0, offset - 12), animated: true });
    }
  }, [editModalFocusIndex, isEditModalVisible]);

  // Keyboard navigation within Detail View
  const launchOrInstall = useCallback((playInstallSound = false) => {
    if (!item) return;
    const candidate = { ...item, ...editData } as ConsoleItem;
    const path = resolveSteamLaunchPath(candidate, installedSteamAppIds);
    if (handleStoreInstall(candidate, path, t)) {
      if (playInstallSound) soundService.playActivation?.();
      return;
    }
    if (!path) {
      setActiveTab('path');
      setEditModalVisible(true);
      return;
    }
    const args = editData.launchArgs ?? item.launchArgs;
    if (onLaunch) onLaunch(item.id, path, args);
    else if (Platform.OS === 'web') (window as any).electronAPI?.launchApp(item.id, path, args);
  }, [item, editData, installedSteamAppIds, onLaunch, t]);

  useEffect(() => {
    if (isVisible && !isLaunching) {
      const handleKeyDown = (e: KeyboardEvent) => {
        if (isEditModalVisible && !gamepadConnected &&
            e.target instanceof HTMLInputElement && e.target.inputMode === 'numeric') {
          if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault();
            e.target.blur();
          }
          return;
        }
        if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Enter', ' '].includes(e.key)) {
          e.preventDefault();
        }

        if (isDeleteConfirmVisible || isKhinsiderModalVisible) {
          return;
        }

        if (isAssetSelectorVisible) {
          handleAssetSelectorKeyDown(e);
          return;
        }

        if (selectedMediaIndex !== null) {
          if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
            setSelectedMediaIndex(null);
          } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
            setSelectedMediaIndex(prev => prev !== null && prev < steamMedia.length - 1 ? prev + 1 : prev);
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
            setSelectedMediaIndex(prev => prev !== null && prev > 0 ? prev - 1 : prev);
          }
          return;
        }

        if (isEditModalVisible) {
          if (editVKField !== null) return;
          // Sin mando: si se escribe en un input nativo, dejar pasar las letras (x, b…)
          if (!gamepadConnected && e.key.length === 1 &&
            (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) return;
          const isGame = (editData.type || item?.type) !== 'media' && (editData.type || item?.type) !== 'web';
          const isRetro = editData.platform === 'Retro' || isRetroPlatform(editData.platform);
          const retroCount = RETRO_SYSTEMS.length;

          if (e.key === 'x' || e.key === 'X') {
            if (gamepadConnected && (editModalFocusIndex === 42 || editModalFocusIndex === 43)) {
              e.preventDefault();
              setEditVKField(editModalFocusIndex === 42 ? 'hours' : 'minutes');
              return;
            }
            if (gamepadConnected && editModalFocusIndex === 2) { e.preventDefault(); setEditVKField('title'); soundService.playActivation?.(); return; }
            if (gamepadConnected && editModalFocusIndex === 14) { e.preventDefault(); setEditVKField('description'); soundService.playActivation?.(); return; }
            if (gamepadConnected && editModalFocusIndex === 22 && ((editData.type || item?.type) === 'web' || isSteamGame(editData.id ? { id: editData.id, platform: editData.platform } : item))) { e.preventDefault(); setEditVKField('path'); soundService.playActivation?.(); return; }
            if (gamepadConnected && editModalFocusIndex === 27) { e.preventDefault(); setEditVKField('launchArgs'); soundService.playActivation?.(); return; }
            if (editModalFocusIndex >= 30 && editModalFocusIndex <= 41) {
              e.preventDefault();
              setEditData({ ...editData, platform: PLATFORM_IDS[editModalFocusIndex - 30] });
              soundService.playActivation?.();
              return;
            }
            if (editModalFocusIndex >= 50 && editModalFocusIndex < 50 + retroCount) {
              e.preventDefault();
              setEditData({ ...editData, retroSystem: RETRO_SYSTEMS[editModalFocusIndex - 50].id } as any);
              soundService.playActivation?.();
              return;
            }
          }

          if (e.key === 'ArrowDown') {
            soundService.playNavigation();
            if (editModalFocusIndex === 23) setEditModalFocusIndex(24);
            else if (editModalFocusIndex === 24) setEditModalFocusIndex(25);
            else if (editModalFocusIndex === 25) { } // Tab end

            // Tab 1: basic
            else if (editModalFocusIndex === 2) {
              const currentPlatIdx = Math.max(0, PLATFORM_IDS.indexOf(editData.platform || ''));
              setEditModalFocusIndex(isGame ? 30 + currentPlatIdx : 14);
            }
            else if (editModalFocusIndex >= 30 && editModalFocusIndex <= 41) {
              if (isRetro) setEditModalFocusIndex(50);
              else setEditModalFocusIndex(14);
            }
            else if (editModalFocusIndex >= 50 && editModalFocusIndex < 50 + retroCount) {
              const nextRowIdx = editModalFocusIndex + 6;
              if (nextRowIdx < 50 + retroCount) setEditModalFocusIndex(nextRowIdx);
              else setEditModalFocusIndex(14);
            }
            else if (editModalFocusIndex === 14) setEditModalFocusIndex(isGame ? 42 : 20);
            else if (editModalFocusIndex === 42 || editModalFocusIndex === 43) setEditModalFocusIndex(21);

            // Tab 2: path
            else if (editModalFocusIndex === 22) setEditModalFocusIndex(isExternalExeGame ? 27 : 20); // to launch args or Cancel
            else if (editModalFocusIndex === 27) setEditModalFocusIndex(20); // to Cancel

            // Tab 3: art
            else if (editModalFocusIndex === 0) setEditModalFocusIndex(15);
            else if (editModalFocusIndex === 15) setEditModalFocusIndex(17);
            else if (editModalFocusIndex === 16) setEditModalFocusIndex(18);
            else if (editModalFocusIndex === 17) setEditModalFocusIndex(26);
            else if (editModalFocusIndex === 18) setEditModalFocusIndex(28);
            else if (editModalFocusIndex === 26) setEditModalFocusIndex(20); // to Cancel
            else if (editModalFocusIndex === 28) setEditModalFocusIndex(21); // to Save

            // Actions
            else if (editModalFocusIndex >= 19 && editModalFocusIndex <= 21) { }
          }

          else if (e.key === 'ArrowUp') {
            soundService.playNavigation();
            if (editModalFocusIndex === 25) setEditModalFocusIndex(24);
            else if (editModalFocusIndex === 24) setEditModalFocusIndex(23);
            else if (editModalFocusIndex === 23) { } // Tab start

            // Tab 1: basic
            else if (editModalFocusIndex === 2) setEditModalFocusIndex(23); // Back to sidebar basic tab
            else if (editModalFocusIndex >= 30 && editModalFocusIndex <= 41) setEditModalFocusIndex(2);
            else if (editModalFocusIndex >= 50 && editModalFocusIndex < 50 + retroCount) {
              const prevRowIdx = editModalFocusIndex - 6;
              if (prevRowIdx >= 50) setEditModalFocusIndex(prevRowIdx);
              else setEditModalFocusIndex(41); // up to Retro platform button
            }
            else if (editModalFocusIndex === 42 || editModalFocusIndex === 43) setEditModalFocusIndex(14);
            else if (editModalFocusIndex === 14) {
              if (isRetro) setEditModalFocusIndex(50 + retroCount - 1);
              else {
                const currentPlatIdx = Math.max(0, PLATFORM_IDS.indexOf(editData.platform || ''));
                setEditModalFocusIndex(isGame ? 30 + currentPlatIdx : 2);
              }
            }

            // Tab 2: path
            else if (editModalFocusIndex === 22) setEditModalFocusIndex(24); // Back to sidebar path tab
            else if (editModalFocusIndex === 27) setEditModalFocusIndex(22); // Back to path selection

            // Tab 3: art
            else if (editModalFocusIndex === 0) setEditModalFocusIndex(25); // Back to sidebar art tab
            else if (editModalFocusIndex === 15) setEditModalFocusIndex(0);
            else if (editModalFocusIndex === 16) setEditModalFocusIndex(0);
            else if (editModalFocusIndex === 17) setEditModalFocusIndex(15);
            else if (editModalFocusIndex === 18) setEditModalFocusIndex(16);
            else if (editModalFocusIndex === 26) setEditModalFocusIndex(17);
            else if (editModalFocusIndex === 28) setEditModalFocusIndex(18);

            // Actions
            else if (editModalFocusIndex >= 19 && editModalFocusIndex <= 21) {
              if (activeTab === 'basic') setEditModalFocusIndex(isGame ? 42 : 14);
              else if (activeTab === 'path') setEditModalFocusIndex(isExternalExeGame ? 27 : 22);
              else if (activeTab === 'art') setEditModalFocusIndex(editModalFocusIndex === 21 ? 18 : 17);
            }
          }

          else if (e.key === 'ArrowRight') {
            soundService.playNavigation();
            // From tabs to content area
            if (editModalFocusIndex === 23) setEditModalFocusIndex(2); // Basic -> Title
            else if (editModalFocusIndex === 24) setEditModalFocusIndex(22); // Path -> Path selection
            else if (editModalFocusIndex === 25) setEditModalFocusIndex(0); // Art -> Sync

            else if (editModalFocusIndex === 42) setEditModalFocusIndex(43);

            // Within content elements
            else if (editModalFocusIndex >= 30 && editModalFocusIndex < 41) setEditModalFocusIndex(prev => prev + 1);
            else if (editModalFocusIndex >= 50 && editModalFocusIndex < 50 + retroCount - 1) setEditModalFocusIndex(prev => prev + 1);
            else if (editModalFocusIndex === 15) setEditModalFocusIndex(16);
            else if (editModalFocusIndex === 17) setEditModalFocusIndex(18);
            else if (editModalFocusIndex === 26) setEditModalFocusIndex(28);

            // Actions
            else if (editModalFocusIndex >= 19 && editModalFocusIndex < 21) setEditModalFocusIndex(prev => prev + 1);
          }

          else if (e.key === 'ArrowLeft') {
            soundService.playNavigation();
            // From content area to tabs sidebar
            if (editModalFocusIndex === 2) setEditModalFocusIndex(23);
            else if (editModalFocusIndex === 30) setEditModalFocusIndex(23);
            else if (editModalFocusIndex > 30 && editModalFocusIndex <= 41) setEditModalFocusIndex(prev => prev - 1);
            else if (editModalFocusIndex >= 50 && editModalFocusIndex < 50 + retroCount) {
              const rel = editModalFocusIndex - 50;
              if (rel % 6 === 0) setEditModalFocusIndex(23);
              else setEditModalFocusIndex(prev => prev - 1);
            }
            else if (editModalFocusIndex === 14 || editModalFocusIndex === 42) setEditModalFocusIndex(23);
            else if (editModalFocusIndex === 43) setEditModalFocusIndex(42);

            else if (editModalFocusIndex === 22) setEditModalFocusIndex(24);
            else if (editModalFocusIndex === 27) setEditModalFocusIndex(24);

            else if (editModalFocusIndex === 0) setEditModalFocusIndex(25);
            else if (editModalFocusIndex === 15 || editModalFocusIndex === 17) setEditModalFocusIndex(25);
            else if (editModalFocusIndex === 16) setEditModalFocusIndex(15);
            else if (editModalFocusIndex === 18) setEditModalFocusIndex(17);
            else if (editModalFocusIndex === 26) setEditModalFocusIndex(25);
            else if (editModalFocusIndex === 28) setEditModalFocusIndex(26);

            // Actions
            else if (editModalFocusIndex > 19 && editModalFocusIndex <= 21) setEditModalFocusIndex(prev => prev - 1);
          }

          else if (e.key === 'Enter') {
            soundService.playActivation?.();
            if (editModalFocusIndex === 23) { setActiveTab('basic'); setEditModalFocusIndex(2); }
            else if (editModalFocusIndex === 24) { setActiveTab('path'); setEditModalFocusIndex(22); }
            else if (editModalFocusIndex === 25) { setActiveTab('art'); setEditModalFocusIndex(0); }
            else if (editModalFocusIndex === 0) handleUnifiedSync();
            else if (editModalFocusIndex === 2) setEditVKField('title');
            else if (editModalFocusIndex === 22) {
              if ((editData.type || item?.type) === 'web' || isSteamGame(editData.id ? { id: editData.id, platform: editData.platform } : item)) setEditVKField('path');
              else handleSelectPath();
            }
            else if (editModalFocusIndex === 27) setEditVKField('launchArgs');
            else if (editModalFocusIndex >= 30 && editModalFocusIndex <= 41) {
              setEditData({ ...editData, platform: PLATFORM_IDS[editModalFocusIndex - 30] });
            }
            else if (editModalFocusIndex >= 50 && editModalFocusIndex < 50 + retroCount) {
              setEditData({ ...editData, retroSystem: RETRO_SYSTEMS[editModalFocusIndex - 50].id } as any);
            }
            else if (editModalFocusIndex === 14) setEditVKField('description');
            else if (editModalFocusIndex === 42) setEditVKField('hours');
            else if (editModalFocusIndex === 43) setEditVKField('minutes');
            else if (editModalFocusIndex === 15) openAssetSelector('capsule');
            else if (editModalFocusIndex === 16) openAssetSelector('logo');
            else if (editModalFocusIndex === 17) openAssetSelector('hero');
            else if (editModalFocusIndex === 18) handleSelectVideo();
            else if (editModalFocusIndex === 26) handleSelectFocusAudio();
            else if (editModalFocusIndex === 28) setKhinsiderModalVisible(true);
            else if (editModalFocusIndex === 19) handleDeleteApp();
            else if (editModalFocusIndex === 20) setEditModalVisible(false);
            else if (editModalFocusIndex === 21) handleSaveEdit();
          }

          else if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
            setEditModalVisible(false);
          }
          return;
        }

        const moveFocus = (next: number) => {
          prevFocusIndexRef.current = focusIndex;
          setFocusIndex(next);
        };

        // moveFocus con throttle para navegación dentro de un row horizontal.
        // Permite el primer keydown inmediato y luego uno cada ROW_NAV_INTERVAL ms.
        // El sonido solo se reproduce cuando el movimiento realmente ocurre.
        const moveFocusThrottled = (next: number) => {
          const now = Date.now();
          if (rowNavThrottleRef.current !== null && now - rowNavThrottleRef.current < ROW_NAV_INTERVAL) {
            return;
          }
          rowNavThrottleRef.current = now;
          soundService.playNavigation();
          moveFocus(next);
        };

        if (e.key === 'ArrowRight') {
          if (focusIndex === 0) { soundService.playNavigation(); moveFocus(1); }
          else if (focusIndex === 2) { soundService.playNavigation(); moveFocus(3); }
          else if (focusIndex === 300) { } // Ficha de metadatos: tarjeta única
          // En row de logros: avanzar item (throttled)
          else if (focusIndex >= 200 && focusIndex < 200 + achievementCount - 1) moveFocusThrottled(focusIndex + 1);
          // En row de capturas: avanzar item (throttled)
          else if (focusIndex >= 100 && focusIndex < 200 && focusIndex < 100 + steamMedia.length - 1) moveFocusThrottled(focusIndex + 1);
          // En row de noticias: avanzar item (throttled)
          else if (focusIndex >= 4 && focusIndex < 100 && focusIndex < 4 + steamNews.length - 1) moveFocusThrottled(focusIndex + 1);
        } else if (e.key === 'ArrowLeft') {
          if (focusIndex === 1) { soundService.playNavigation(); moveFocus(0); }
          else if (focusIndex === 3) { soundService.playNavigation(); moveFocus(2); }
          else if (focusIndex === 300) { } // Ficha de metadatos: tarjeta única
          // En row de logros: retroceder item (mínimo 200, throttled)
          else if (focusIndex > 200) moveFocusThrottled(focusIndex - 1);
          else if (focusIndex === 200) { } // ya en el primero
          // En row de capturas: retroceder item (mínimo 100, throttled)
          else if (focusIndex > 100 && focusIndex < 200) moveFocusThrottled(focusIndex - 1);
          else if (focusIndex === 100) { } // ya en el primero
          // En row de noticias: retroceder item (mínimo 4, throttled)
          else if (focusIndex > 4 && focusIndex < 100) moveFocusThrottled(focusIndex - 1);
          else if (focusIndex === 4) { } // ya en el primero
        } else if (e.key === 'ArrowDown') {
          soundService.playNavigation();
          if (focusIndex <= 1) {
            moveFocus(2); // botones → trofeos
          } else if (focusIndex <= 3) {
            if (steamMedia.length > 0) moveFocus(100);
            else if (achievementCount > 0) moveFocus(200);
            else if (steamNews.length > 0) moveFocus(4);
            else if (activeUser?.settings?.showGameMetadata !== false) moveFocus(300);
          } else if (focusIndex >= 100 && focusIndex < 200) {
            if (achievementCount > 0) moveFocus(200);
            else if (steamNews.length > 0) moveFocus(4);
            else if (activeUser?.settings?.showGameMetadata !== false) moveFocus(300);
          } else if (focusIndex === 300) {
            // Ficha de metadatos: última sección, no hay más abajo.
          } else if (focusIndex >= 200) {
            if (steamNews.length > 0) moveFocus(4);
            else if (activeUser?.settings?.showGameMetadata !== false) moveFocus(300);
          } else if (focusIndex >= 4 && focusIndex < 100) {
            // De noticias se baja a la ficha de metadatos (si está activada).
            if (activeUser?.settings?.showGameMetadata !== false) moveFocus(300);
          }
        } else if (e.key === 'ArrowUp') {
          soundService.playNavigation();
          if (focusIndex === 300) {
            // De la ficha se vuelve a la fila de noticias.
            if (steamNews.length > 0) moveFocus(4);
            else if (achievementCount > 0) moveFocus(200);
            else if (steamMedia.length > 0) moveFocus(100);
            else moveFocus(2);
          } else if (focusIndex >= 4 && focusIndex < 100) {
            if (achievementCount > 0) moveFocus(200);
            else if (steamMedia.length > 0) moveFocus(100);
            else moveFocus(2);
          } else if (focusIndex >= 200) {
            moveFocus(steamMedia.length > 0 ? 100 : 2);
          } else if (focusIndex >= 100 && focusIndex < 200) {
            moveFocus(2); // capturas → trofeos
          } else if (focusIndex >= 2) {
            moveFocus(0); // trofeos → botones
          }
          // 0/1: no hace nada, no sale
        } else if (e.key === 'Enter') {
          soundService.playActivation?.();
          if (focusIndex === 0) {
            if (item?.id === 'media_gallery') {
              onOpenMediaGallery?.();
            } else {
              launchOrInstall();
            }
          } else if (focusIndex === 1) {
            setEditModalVisible(true);
          } else if (focusIndex === 2) {
            // El widget de trofeos abre la vista con la lista de logros.
            onOpenTrophies?.();
          } else if (focusIndex >= 100 && focusIndex < 200) {
            const media = steamMedia[focusIndex - 100];
            if (media) setSelectedMediaIndex(focusIndex - 100);
          } else if (focusIndex >= 4 && focusIndex < 100) {
            const news = steamNews[focusIndex - 4];
            if (news?.url) Linking.openURL(news.url);
          }
        } else if (e.key === 's' || e.key === 'S' || e.key === 'm' || e.key === 'M') {
          soundService.playActivation?.();
          setEditModalVisible(true);
        } else if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
          onClose();
        }
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [
    isVisible,
    gamepadConnected,
    isEditModalVisible,
    isDeleteConfirmVisible,
    isAssetSelectorVisible,
    isKhinsiderModalVisible,
    selectedMediaIndex,
    focusIndex,
    achievementCount,
    editModalFocusIndex,
    editVKField,
    timeDraft,
    activeTab,
    item,
    launchOrInstall,
    onClose,
    editData,
    steamMedia,
    steamNews,
    assetSelectorFocusArea,
    gridFocusIndex,
    filterFocusIndex,
    sliderValue,
    assetSelectorTab,
    selectedDimensionFilter,
    currentPage,
    assetsData,
    assetSource,
    rawgAssetsData,
    igdbAssetsData,
    psnAssetsData,
    isLoadingAssets,
    onOpenMediaGallery,
    activeUser?.settings?.showGameMetadata,
  ]);

  // ─── Mando: botón Options/Start guarda y cierra el selector de imágenes ───
  // Se sondea directamente la Gamepad API (independiente del despacho de
  // teclado sintético usado para D-Pad/Cross en otras pantallas) para no
  // depender de que el botón Options/Start esté mapeado en el nivel superior.
  const optionsBtnPrevRef = useRef(false);
  useEffect(() => {
    if (!isAssetSelectorVisible || Platform.OS !== 'web') return;
    let rafId: number;
    const poll = () => {
      const gp = navigator.getGamepads?.()[0];
      // Botón Options/Start: índice 9 en el mapeo estándar de la Gamepad API
      // (algunos mandos/navegadores lo exponen también en el índice 8).
      const pressed = !!(gp?.buttons?.[9]?.pressed || gp?.buttons?.[8]?.pressed);
      if (pressed && !optionsBtnPrevRef.current) {
        soundService.playActivation?.();
        setAssetSelectorVisible(false);
      }
      optionsBtnPrevRef.current = pressed;
      rafId = requestAnimationFrame(poll);
    };
    rafId = requestAnimationFrame(poll);
    return () => cancelAnimationFrame(rafId);
  }, [isAssetSelectorVisible]);

  const currentList = getActiveTabList();

  if (!item) return null;

  const handleSelectPath = async () => {
    if ((window as any).electronAPI) {
      const p = await (window as any).electronAPI.selectFile();
      if (p) setEditData({ ...editData, path: p });
    }
  };

  // El campo de argumentos de lanzamiento (-dx11, -windowed, etc.) solo
  // aplica a .exe externos lanzados directamente. Nunca a juegos de Steam
  // (se lanzan vía protocolo steam://, que no soporta esto de forma fiable)
  // ni a accesos directos .lnk (ya resuelven sus propios argumentos desde
  // el acceso directo original).
  const isExternalExeGame = (() => {
    const type = editData.type || item?.type;
    if (type === 'web') return false;
    if (isSteamGame(editData.id ? { id: editData.id, platform: editData.platform } : item)) return false;
    const p = (editData.path || item?.path || '').toLowerCase();
    if (p.endsWith('.lnk')) return false;
    return true;
  })();

  const handleSelectImage = async (field: 'image' | 'backgroundImage' | 'logo') => {
    if ((window as any).electronAPI) {
      const img = await (window as any).electronAPI.selectImage();
      if (img) setEditData({ ...editData, [field]: img });
    }
  };

  const handleSelectVideo = async () => {
    if ((window as any).electronAPI) {
      const vid = await (window as any).electronAPI.selectVideo();
      if (vid) setEditData({ ...editData, video: vid });
    }
  };

  const handleSelectFocusAudio = async () => {
    if ((window as any).electronAPI) {
      const audio = await (window as any).electronAPI.selectAudio();
      if (audio) setEditData({ ...editData, focusAudio: audio });
    }
  };

  const handleSaveEdit = async () => {
    const gameId = editData.id || item?.id;
    if ((window as any).electronAPI && gameId) {
      // Limpiamos los campos vacíos o undefined para no sobrescribir con valores nulos en la DB
      const cleanData = Object.fromEntries(
        Object.entries({ ...editData, id: gameId, title: editData.title || item?.title })
          .filter(([_, v]) => v !== '' && v !== null && v !== undefined)
      );

      const total = canEditTime && timeDraft ? parsePlaytime(timeDraft) : originalTime;
      if (total === null) {
        setActiveTab('basic');
        setEditModalFocusIndex(!/^\d*$/.test(timeFields.hours) || !timeFields.minutes ? 42 : 43);
        toastService.show(t('edit.invalidTime'));
        return;
      }
      const patch = { ...cleanData, ...(canEditTime && timeDraft ? playtimePatch(total, originalTime) : {}) };
      const result = await (window as any).electronAPI.updateApp(patch);
      if (result.success) {
        setEditData(prev => ({ ...prev, ...cleanData }));
        setEditModalVisible(false);
        if (onRefresh) onRefresh(patch);
      } else {
        toastService.show(t('edit.updateError', { error: result.error }));
      }
    }
  };

  const handleUnifiedSync = async () => {
    if (!(window as any).electronAPI || !editData.title) {
      console.warn('[Sync] Abortado: electronAPI o editData.title faltante', {
        hasElectronAPI: !!(window as any).electronAPI,
        title: editData.title,
      });
      return;
    }

    setIsSyncing(true);
    const prefs = resolveFieldSyncPreferences(activeUser?.settings?.syncPreferences);
    console.log('[Sync] Iniciando con preferencias:', prefs, 'título:', editData.title);

    let newEditData = { ...editData };
    const title = editData.title || '';

    // El Store moderno solo indexa PS4/PS5: en plataformas retro/emuladas
    // PSN traería el juego homónimo equivocado. Los campos de texto e info
    // caen a IGDB y el arte PSN se omite.
    const psnEligible = isPsnEligiblePlatform((item as any)?.platform);
    const eff = (src: string, isArt: boolean): string =>
      src === 'psn' && !psnEligible ? (isArt ? 'none' : 'igdb') : src;
    if (!psnEligible && Object.values(prefs).includes('psn')) {
      console.log('[Sync][PSN] Omitido por plataforma no elegible:', (item as any)?.platform);
    }

    const effPrefs = {
      description: eff(prefs.description, false),
      rating: eff(prefs.rating, false),
      publisher: eff(prefs.publisher, false),
      genres: eff(prefs.genres, false),
      releaseDate: eff(prefs.releaseDate, false),
      cover: eff(prefs.cover, true),
      background: eff(prefs.background, true),
      logo: eff(prefs.logo, true),
    };
    const uses = (source: string) => Object.values(effPrefs).includes(source);

    const steamAppId = item ? getSteamAppId(item as any) : null;
    const [steamData, igdbData, rawgData, psnData, steamGridRes] = await Promise.all([
      uses('steam') ? fetchSteamFieldData(steamAppId ?? title, language) : Promise.resolve(null),
      uses('igdb') ? fetchIgdbFieldData(title) : Promise.resolve(null),
      uses('rawg') ? fetchRawgFieldData(title) : Promise.resolve(null),
      uses('psn') ? fetchPsnFieldData(title, language) : Promise.resolve(null),
      uses('steamgrid')
        ? ((window as any).electronAPI?.fetchSteamGridData
          ? (window as any).electronAPI.fetchSteamGridData(title)
          : fetchSteamGridDataService(title))
        : Promise.resolve(null),
    ]);
    const bySource: Record<string, SourceFieldData | null> = {
      steam: steamData,
      igdb: igdbData,
      rawg: rawgData,
      psn: psnData,
    };
    console.log('[Sync] Fuentes resueltas:', {
      steam: !!steamData,
      igdb: !!igdbData,
      rawg: !!rawgData,
      psn: !!(psnData),
    });

    const fieldData = (key: 'description' | 'rating' | 'publisher' | 'genres' | 'releaseDate' | 'cover' | 'background') =>
      bySource[effPrefs[key]] || null;

    const descData = fieldData('description');
    if (descData?.description) newEditData.description = descData.description;
    if (effPrefs.description === 'igdb' && igdbData?.youtubeId) {
      newEditData.youtubeId = igdbData.youtubeId;
    }

    const ratingData = fieldData('rating');
    if (ratingData?.rating != null) newEditData.rating = ratingData.rating;

    const publisherData = fieldData('publisher');
    if (publisherData?.publisher) (newEditData as any).publisher = publisherData.publisher;

    const genresData = fieldData('genres');
    if (genresData?.genres && genresData.genres.length > 0) (newEditData as any).genres = genresData.genres;

    const dateData = fieldData('releaseDate');
    if (dateData?.releaseDate) (newEditData as any).releaseDate = dateData.releaseDate;

    if (effPrefs.cover === 'steamgrid') {
      if (steamGridRes?.success && steamGridRes.data?.grid) newEditData.image = steamGridRes.data.grid;
      else if (!steamGridRes?.success) console.log('SteamGrid Sync failed:', steamGridRes?.error);
    } else {
      const coverData = fieldData('cover');
      if (coverData?.coverUrl) newEditData.image = coverData.coverUrl;
    }

    if (effPrefs.background === 'steamgrid') {
      if (steamGridRes?.success && steamGridRes.data?.hero) newEditData.backgroundImage = steamGridRes.data.hero;
      else if (!steamGridRes?.success) console.log('SteamGrid Sync failed:', steamGridRes?.error);
    } else {
      const bgData = fieldData('background');
      if (bgData?.backgroundUrl) newEditData.backgroundImage = bgData.backgroundUrl;
    }

    if (effPrefs.logo === 'steamgrid') {
      if (steamGridRes?.success && steamGridRes.data?.logo) newEditData.logo = steamGridRes.data.logo;
      else if (!steamGridRes?.success) console.log('SteamGrid Sync failed:', steamGridRes?.error);
    } else if (effPrefs.logo === 'psn' && psnData?.coverUrl) {
      // Las portadas de PSN son cuadradas, sirven como logo/icono
      newEditData.logo = psnData.coverUrl;
    }

    setEditData(newEditData);
    setIsSyncing(false);

    // Auto-guardado: igual que applySelectedAsset, la sincronización persiste
    // de inmediato para que nada se pierda al salir sin pulsar Guardar.
    if ((window as any).electronAPI && newEditData.id) {
      const cleanData = Object.fromEntries(
        Object.entries(newEditData).filter(([_, v]) => v !== '' && v !== null && v !== undefined)
      );
      try {
        const result = await (window as any).electronAPI.updateApp(cleanData);
        if (result?.success) {
          if (onRefresh) onRefresh(cleanData);
        } else {
          console.log('[Sync] Auto-guardado fallido:', result?.error);
        }
      } catch (e) {
        console.log('[Sync] Auto-guardado fallido:', e);
      }
    }
  };

  const handleToggleFavorite = async () => {
    console.log('Toggling favorite for:', item.id);
    if ((window as any).electronAPI && item.id) {
      const newStatus = !item.isFavorite;
      const result = await (window as any).electronAPI.updateApp({ id: item.id, isFavorite: newStatus });
      console.log('Update result:', result);
      if (result.success) {
        if (onRefresh) onRefresh({ id: item.id, isFavorite: newStatus });
      } else {
        toastService.show(t('edit.favoriteError', { error: result.error }));
      }
    } else {
      console.log('Missing electronAPI or item.id');
    }
  };

  const handleDeleteApp = async () => {
    setDeleteConfirmVisible(true);
  };

  const handleConfirmDeleteApp = async () => {
    setDeleteConfirmVisible(false);
    if ((window as any).electronAPI && item?.id) {
      const result = await (window as any).electronAPI.deleteApp(item.id);
      if (result.success) {
        setEditModalVisible(false);
        onClose();
        if (onRefresh) onRefresh({ id: item.id, _deleted: true } as any);
      } else {
        toastService.show(t('edit.deleteError', { error: result.error }));
      }
    }
  };


  const totalPages = Math.ceil(currentList.length / ITEMS_PER_PAGE);
  const paginatedList = currentList.slice(currentPage * ITEMS_PER_PAGE, (currentPage + 1) * ITEMS_PER_PAGE);
  const columns = Math.round(sliderValue);
  // The grid leaves 1% between columns. Round down to avoid extra wraps at fractional widths.
  const cardWidth = (Math.floor((101 / columns - 1) * 100) / 100) + '%';
  const previewLimit = gridHeight > 0 ? Math.max(editorSize(100), gridHeight - editorSize(96)) : undefined;
  const squareOnly = paginatedList.every(asset => asset.width > 0 && asset.width === asset.height);
  const cardAspectRatio = {
    capsule: squareOnly || assetSource === 'psn' ? 1 : assetSource === 'rawg' ? 16 / 9 : selectedDimensionFilter === '22:31' ? 22 / 31 : 2 / 3,
    capsule_wide: squareOnly ? 1 : 92 / 43,
    hero: 16 / 9,
    logo: 16 / 10,
    icon: 1,
    manage: 1,
  }[assetSelectorTab];

  return (
    <>
      <Modal visible={isVisible} transparent={false} animationType="fade" onRequestClose={onClose}>
        <View style={styles.detailContainer}>

          {/* FULLSCREEN BACKGROUND */}
          {/* recyclingKey le indica a expo-image que, al cambiar de juego, esto
              es una imagen "nueva" (no debe reciclar la vista nativa de la
              anterior); transition hace un crossfade real entre la imagen
              previa y la nueva en vez de un corte/parpadeo negro. cachePolicy
              evita que un juego ya visto vuelva a mostrar el tirón al volver
              a entrar. */}
          {(() => {
            const isGallery = item?.id === 'media_gallery';
            const bgSource = isGallery
              ? require('@/assets/images/fondoGaleria2.png')
              : (resolveEditSource(editData.backgroundImage) ?? item?.backgroundImage);
            const imgSource = isGallery
              ? null
              : (resolveEditSource(editData.image) ?? item?.image);
            return bgSource ? (
              <Image
                recyclingKey={item.id}
                source={bgSource}
                style={styles.detailBg}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={{ effect: 'cross-dissolve', duration: 350 }}
              />
            ) : imgSource ? (
              <Image
                recyclingKey={item.id}
                source={imgSource}
                style={styles.detailBg}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={{ effect: 'cross-dissolve', duration: 350 }}
              />
            ) : null;
          })()}

          {/* BOTTOM GRADIENT */}
          {Platform.OS === 'web' && (
            <div style={{
              position: 'absolute', inset: 0, zIndex: 1,
              background: 'linear-gradient(to top, rgba(0,0,0,0.92) 0%, rgba(0,0,0,0.55) 10%, rgba(0,0,0,0.0) 25%)',
              pointerEvents: 'none',
            } as any} />
          )}

          {/* MAIN ELEMENTS: with subtle scale pop-up */}
          <View style={[StyleSheet.absoluteFill, detailContentAnimatedStyle]} pointerEvents="box-none">
            {/* TOP LEFT: game cover + title (replaces back/escape button) */}
            <View style={styles.topHeader}>
              {(editData.image || item.image) && (
                <Image
                  recyclingKey={item.id}
                  source={resolveEditSource(editData.image) ?? item.image}
                  style={styles.topHeaderImage}
                  contentFit="cover"
                  cachePolicy="memory-disk"
                  transition={{ effect: 'cross-dissolve', duration: 250 }}
                />
              )}
              <Text style={styles.topHeaderTitle} numberOfLines={1}>{editData.title || item.title}</Text>
            </View>

            {/* DARK OVERLAY — se oscurece al enfocar cards */}
            {Platform.OS === 'web' && (
              <View style={[{
                position: 'absolute', inset: 0, zIndex: 2,
                backgroundColor: '#000',
                pointerEvents: 'none',
              } as any, darkOverlayStyle]} />
            )}

            {/* BOTTOM INFO PANEL — scrollable */}
            <ScrollView
              ref={bottomScrollRef}
              style={styles.ps5BottomPanel}
              contentContainerStyle={{ paddingBottom: 80 }}
              showsVerticalScrollIndicator={false}
            >
              <View style={scrollPaddingStyle}>
                <GameInfoPanel
                  activeItem={{
                    ...item,
                    ...editData,
                    image: resolveEditSource(editData.image) ?? item.image,
                    logo: resolveEditSource(editData.logo) ?? item.logo,
                    backgroundImage: resolveEditSource(editData.backgroundImage) ?? item.backgroundImage,
                  } as ConsoleItem}
                  activeIndex={0}
                  lastPlayedGame={null}
                  focusArea="game_panel"
                  gamePanelFocusIndex={focusIndex}
                  setGamePanelFocusIndex={setFocusIndex}
                  setFocusArea={() => { }}
                  handleLaunchApp={() => launchOrInstall(true)}
                  setSelectedItem={() => { }}
                  setDetailVisible={setEditModalVisible}
                  onOpenConfig={() => setEditModalVisible(true)}
                  steamMedia={steamMedia}
                  mediaLoading={mediaLoading}
                  setSelectedMediaIndex={setSelectedMediaIndex}
                  steamNews={steamNews}
                  newsLoading={newsLoading}
                  activeUser={activeUser}
                  windowWidth={windowWidth}
                  windowHeight={windowHeight}
                  gameInfoPanelStyle={{}}
                  spacerStyle={{}}
                  infoCardsStyle={infoCardsStyle}
                  topPanelStyle={topPanelStyle}
                  installedSteamAppIds={installedSteamAppIds}
                  onAchievementCountChange={setAchievementCount}
                  onOpenMediaGallery={onOpenMediaGallery}
                  onOpenTrophies={onOpenTrophies}
                />
              </View>
            </ScrollView>
          </View>

          {isLaunching && item && (
            <Animated.View
              entering={FadeIn.duration(800)}
              style={[StyleSheet.absoluteFill, { zIndex: 1000, backgroundColor: '#000' }]}
            >
              {/* Fondo del juego a plena imagen, sin oscurecer */}
              {item.backgroundImage ? (
                <Image
                  source={item.backgroundImage}
                  style={StyleSheet.absoluteFillObject}
                  contentFit="cover"
                />
              ) : item.image ? (
                <Image
                  source={item.image}
                  style={StyleSheet.absoluteFillObject}
                  contentFit="cover"
                />
              ) : null}

              <View style={styles.launchingOverlay}>
                <Animated.View
                  entering={FadeIn.delay(600).duration(2000)}
                  style={{ alignItems: 'center', marginBottom: 40 }}
                >
                  {item.logo ? (
                    <Image
                      source={item.logo}
                      style={{ width: 450, height: 180, marginBottom: 20 }}
                      contentFit="contain"
                    />
                  ) : (
                    <Text style={[styles.launchingText, { fontSize: 42, fontWeight: '200', letterSpacing: 2 }]}>
                      {item.title}
                    </Text>
                  )}
                </Animated.View>
              </View>
            </Animated.View>
          )}
        </View>

        <DetailLightboxModal
          steamMedia={steamMedia}
          selectedMediaIndex={selectedMediaIndex}
          setSelectedMediaIndex={setSelectedMediaIndex}
          lightboxPlayerWidth={lightboxPlayerWidth}
          lightboxPlayerHeight={lightboxPlayerHeight}
          styles={styles}
          s={s}
        />

        {/* EDIT MODAL */}
        <Modal visible={isEditModalVisible} transparent animationType="fade">
          <View style={styles.editViewContainer}>
            {/* background video */}
            <BackgroundVideo
              source={require('../assets/video/waves_ajustes.mp4')}
              style={StyleSheet.absoluteFillObject}
              resizeMode="cover"
              shouldPlay
              isLooping
              muted
            />
            {/* subtle dark overlay */}
            <View style={styles.editOverlayDark} />

            <View style={styles.editContentContainer}>
              {/* Title Header */}
              <Text style={styles.editMainTitleLarge}>{t('edit.title')}</Text>

              {/* Two Column Layout */}
              <View style={styles.editTwoColumns}>
                {/* SIDEBAR TABS */}
                <View style={styles.editSidebar}>
                  {[
                    { id: 'basic', label: t('edit.basic'), icon: 'information-circle-outline', index: 23 },
                    { id: 'path', label: t('edit.path'), icon: 'folder-open-outline', index: 24 },
                    { id: 'art', label: t('edit.art'), icon: 'image-outline', index: 25 },
                  ].map((tab) => {
                    const isTabActive = activeTab === tab.id;
                    const isTabFocused = editModalFocusIndex === tab.index;

                    return (
                      <TouchableOpacity
                        key={tab.id}
                        style={[
                          styles.editTab,
                          isTabActive && styles.editTabActive,
                          isTabFocused && styles.editTabFocused,
                          isTabFocused && styles.spinFocusTab
                        ]}
                        onPress={() => {
                          setEditModalFocusIndex(tab.index);
                          setActiveTab(tab.id as any);
                        }}
                      >
                        {isTabFocused && <EditSpinningBorder size={editorSize(320)} spread={0} borderRadius={editorSize(6)} />}
                        <Ionicons
                          name={tab.icon as any}
                          size={editorSize(22)}
                          color={isTabActive ? '#FFF' : 'rgba(255, 255, 255, 0.6)'}
                        />
                        <Text style={[
                          styles.editTabText,
                          isTabActive && styles.editTabTextActive
                        ]}>
                          {tab.label}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                {/* RIGHT CONTENT AREA */}
                <View style={styles.editMainContent}>
                  <View style={{ flex: 1 }}>
                    {activeTab === 'basic' && (
                      <>
                        <Text style={styles.editSectionTitle}>{t('edit.basic')}</Text>
                        <ScrollView showsVerticalScrollIndicator={false} style={styles.editBleedScroll} contentContainerStyle={[styles.editBleedContent, { paddingBottom: editorSize(28) }]}>
                          <Text style={styles.editLabel}>{t('edit.gameTitle')}</Text>
                          <TouchableOpacity
                            activeOpacity={0.9}
                            style={{ marginBottom: editorSize(20) }}
                            onPress={() => { setEditModalFocusIndex(2); setEditVKField('title'); }}
                          >
                            {editModalFocusIndex === 2 && <EditSpinningBorder size={editorSize(600)} spread={0} borderRadius={editorSize(10)} />}
                            <TextInput
                              ref={editTitleRef}
                              style={[styles.editInput, { marginBottom: 0 }, editModalFocusIndex === 2 && styles.editInputFocused, editModalFocusIndex === 2 && styles.spinFocusSubtle]}
                              value={editData.title}
                              onChangeText={(text) => setEditData({ ...editData, title: text })}
                              showSoftInputOnFocus={!gamepadConnected}
                              onFocus={() => {
                                setEditModalFocusIndex(2);
                                setEditVKField('title');
                                if (gamepadConnected) setTimeout(() => editTitleRef.current?.blur(), 60);
                              }}
                            />
                          </TouchableOpacity>

                          {((editData.type || item?.type) !== 'media' && (editData.type || item?.type) !== 'web') && (
                            <>
                              <Text style={styles.editLabel}>{t('library.sortPlatform')}</Text>
                              <View style={{ marginBottom: editorSize(18) }}>
                                <ScrollView ref={editPlatformScrollRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.platformScrollContent}>
                                  {PLATFORMS.map((plat, idx) => {
                                    const focusIdx = 30 + idx;
                                    const isActive = editData.platform === plat.id;
                                    const isFocused = editModalFocusIndex === focusIdx;
                                    return (
                                      <TouchableOpacity
                                        key={plat.id}
                                        style={[
                                          styles.platformBtnNew,
                                          isActive && styles.platformBtnActiveNew,
                                          isFocused && styles.platformBtnFocusedNew,
                                          isFocused && styles.spinFocusSubtle
                                        ]}
                                        onPress={() => { setEditModalFocusIndex(focusIdx); setEditData({ ...editData, platform: plat.id }); }}
                                        onLayout={(e) => { editPlatformOffsets.current[idx] = e.nativeEvent.layout.x; }}
                                      >
                                        {isFocused && <EditSpinningBorder size={editorSize(100)} spread={0} borderRadius={editorSize(10)} />}
                                        <MaterialCommunityIcons
                                          name={plat.icon as any}
                                          size={editorSize(20)}
                                          color={isActive ? '#000' : '#FFF'}
                                        />
                                        <Text style={[
                                          styles.platformBtnTextNew,
                                          isActive && styles.platformBtnTextActiveNew
                                        ]}>
                                          {plat.id}
                                        </Text>
                                      </TouchableOpacity>
                                    );
                                  })}
                                </ScrollView>
                              </View>
                              {(editData.platform === 'Retro' || isRetroPlatform(editData.platform || '')) && (
                                <View style={{ marginBottom: editorSize(18) }}>
                                  <Text style={[styles.editLabel, { marginBottom: 8 }]}>{t('edit.retroSystem')}</Text>
                                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: editorSize(8) }}>
                                    {RETRO_SYSTEMS.map((sys, idx) => {
                                      const focusIdx = 50 + idx;
                                      const isActive = ((editData as any).retroSystem || '') === sys.id;
                                      const isFocused = editModalFocusIndex === focusIdx;
                                      return (
                                        <TouchableOpacity
                                          key={sys.id}
                                          style={[
                                            styles.platformBtnNew,
                                            isActive && styles.platformBtnActiveNew,
                                            isFocused && styles.platformBtnFocusedNew,
                                            isFocused && styles.spinFocusSubtle,
                                          ]}
                                          onPress={() => {
                                            setEditModalFocusIndex(focusIdx);
                                            setEditData({ ...editData, retroSystem: sys.id } as any);
                                          }}
                                        >
                                          {isFocused && <EditSpinningBorder size={editorSize(100)} spread={0} borderRadius={editorSize(10)} />}
                                          <Text style={[styles.platformBtnTextNew, isActive && styles.platformBtnTextActiveNew]}>
                                            {sys.label}
                                          </Text>
                                        </TouchableOpacity>
                                      );
                                    })}
                                  </View>
                                </View>
                              )}
                            </>
                          )}

                          <Text style={styles.editLabel}>{t('edit.description')}</Text>
                          <TouchableOpacity
                            activeOpacity={0.9}
                            style={{ marginBottom: editorSize(20) }}
                            onPress={() => { setEditModalFocusIndex(14); setEditVKField('description'); }}
                          >
                            {editModalFocusIndex === 14 && <EditSpinningBorder size={editorSize(600)} spread={0} borderRadius={editorSize(10)} />}
                            <TextInput
                              ref={editDescRef}
                              style={[styles.editInput, { marginBottom: 0 }, { height: editorSize(148), textAlignVertical: 'top' }, editModalFocusIndex === 14 && styles.editInputFocused, editModalFocusIndex === 14 && styles.spinFocusSubtle]}
                              multiline
                              value={editData.description}
                              onChangeText={(text) => setEditData({ ...editData, description: text })}
                              showSoftInputOnFocus={!gamepadConnected}
                              onFocus={() => {
                                setEditModalFocusIndex(14);
                                setEditVKField('description');
                                if (gamepadConnected) setTimeout(() => editDescRef.current?.blur(), 60);
                              }}
                            />
                          </TouchableOpacity>

                          <View ref={timeRowRef} style={styles.editStats}>
                            {canEditTime && (
                              <View style={{ flex: 1 }}>
                                <Text style={styles.editLabel}>{t('widgetEdit.playtime')}</Text>
                                <View style={styles.editTimeFields}>
                                  {(['hours', 'minutes'] as const).map((field, i) => {
                                    const index = 42 + i;
                                    const focused = editModalFocusIndex === index;
                                    const label = field === 'hours' ? t('edit.hours') : t('edit.minutes');
                                    return (
                                      <View key={field} style={styles.editTimeUnit}>
                                        {focused && <EditSpinningBorder size={editorSize(180)} spread={0} borderRadius={editorSize(10)} />}
                                        <TextInput
                                          ref={editRefs[field]}
                                          accessibilityLabel={label}
                                          inputMode="numeric"
                                          selectTextOnFocus
                                          showSoftInputOnFocus={!gamepadConnected}
                                          style={styles.editTimeInput}
                                          value={timeFields[field]}
                                          onChangeText={text => changeTime(field, text)}
                                          onFocus={() => {
                                            setEditModalFocusIndex(index);
                                            if (gamepadConnected) {
                                              setEditVKField(field);
                                              editRefs[field].current?.blur();
                                            }
                                          }}
                                        />
                                        <Text onPress={() => { setEditModalFocusIndex(index); setEditVKField(field); }}
                                          style={styles.editTimeSuffix}>{label}</Text>
                                      </View>
                                    );
                                  })}
                                </View>
                                <Text accessibilityLiveRegion="polite" style={[styles.editTimeHint, timeInvalid && { color: '#ffadad' }]}>
                                  {timeInvalid ? t('edit.invalidTime') : t('edit.playtimeHint')}
                                </Text>
                              </View>
                            )}
                            {(() => {
                              const raw = Number(editData.rating ?? 0);
                              const rating = raw > 5 ? raw / 20 : raw; // compatibilidad con valores viejos en escala 0-100
                              return (
                                <View>
                                  <Text style={styles.editLabel}>{t('edit.rating')}</Text>
                                  {rating > 0 ? (
                                    <View style={styles.editRatingRow}>
                                      {[1, 2, 3, 4, 5].map((n) => (
                                        <Ionicons
                                          key={n}
                                          name={rating >= n - 0.25 ? 'star' : rating >= n - 0.75 ? 'star-half' : 'star-outline'}
                                          size={editorSize(22)}
                                          color="#FFD54A"
                                        />
                                      ))}
                                      <Text style={styles.editRatingValue}>{rating.toFixed(1)}</Text>
                                    </View>
                                  ) : (
                                    <Text style={styles.editRatingEmpty}>{t('edit.noRating')}</Text>
                                  )}
                                </View>
                              );
                            })()}
                          </View>
                        </ScrollView>
                      </>
                    )}

                    {activeTab === 'path' && (
                      <>
                        <Text style={styles.editSectionTitle}>{t('edit.path')}</Text>
                        <ScrollView showsVerticalScrollIndicator={false} style={styles.editBleedScroll} contentContainerStyle={styles.editBleedContent}>
                          <Text style={styles.editLabel}>{t('edit.executableLocation')}</Text>
                          {((editData.type || item?.type) === 'web') ? (
                            <TouchableOpacity
                              activeOpacity={0.9}
                              style={{ marginBottom: editorSize(20) }}
                              onPress={() => { setEditModalFocusIndex(22); setEditVKField('path'); }}
                            >
                              {editModalFocusIndex === 22 && <EditSpinningBorder size={editorSize(600)} spread={0} borderRadius={editorSize(10)} />}
                              <TextInput
                                ref={editPathInputRef}
                                style={[styles.editInput, { marginBottom: 0 }, editModalFocusIndex === 22 && styles.editInputFocused, editModalFocusIndex === 22 && styles.spinFocusSubtle]}
                                placeholder="URL (https://...)"
                                placeholderTextColor="#888"
                                value={editData.path}
                                onChangeText={(text) => setEditData({ ...editData, path: text })}
                                showSoftInputOnFocus={!gamepadConnected}
                                onFocus={() => {
                                  setEditModalFocusIndex(22);
                                  setEditVKField('path');
                                  if (gamepadConnected) setTimeout(() => editPathInputRef.current?.blur(), 60);
                                }}
                              />
                            </TouchableOpacity>
                          ) : isSteamGame(editData.id ? { id: editData.id, platform: editData.platform } : item) ? (
                            <>
                              <TouchableOpacity
                                activeOpacity={0.9}
                                style={{ marginBottom: editorSize(20) }}
                                onPress={() => { setEditModalFocusIndex(22); setEditVKField('path'); }}
                              >
                                {editModalFocusIndex === 22 && <EditSpinningBorder size={editorSize(600)} spread={0} borderRadius={editorSize(10)} />}
                                <TextInput
                                  ref={editPathInputRef}
                                  style={[styles.editInput, { marginBottom: 0 }, editModalFocusIndex === 22 && styles.editInputFocused, editModalFocusIndex === 22 && styles.spinFocusSubtle]}
                                  placeholder="steam://rungameid/..."
                                  placeholderTextColor="#888"
                                  value={editData.path}
                                  onChangeText={(text) => setEditData({ ...editData, path: text })}
                                  showSoftInputOnFocus={!gamepadConnected}
                                  onFocus={() => {
                                    setEditModalFocusIndex(22);
                                    setEditVKField('path');
                                    if (gamepadConnected) setTimeout(() => editPathInputRef.current?.blur(), 60);
                                  }}
                                />
                              </TouchableOpacity>
                              <View style={styles.pathDisplayBox}>
                                <Text style={styles.pathDisplayTextHeader}>{t('add.launchViaSteam')}</Text>
                                <Text style={styles.pathDisplayText}>
                                  {t('add.launchViaSteamDesc')}
                                </Text>
                              </View>
                            </>
                          ) : (
                            <>
                              <TouchableOpacity
                                style={[styles.editSecondaryBtn, editModalFocusIndex === 22 && styles.editSecondaryBtnFocused, editModalFocusIndex === 22 && styles.spinFocusSubtle]}
                                onPress={() => { setEditModalFocusIndex(22); handleSelectPath(); }}
                              >
                                {editModalFocusIndex === 22 && <EditSpinningBorder size={editorSize(300)} spread={0} borderRadius={editorSize(10)} />}
                                <Ionicons name="folder-open-outline" size={editorSize(20)} color="#FFF" />
                                <Text style={styles.editSecondaryBtnText}>{t('add.selectExe')}</Text>
                              </TouchableOpacity>
                              <View style={styles.pathDisplayBox}>
                                <Text style={styles.pathDisplayTextHeader}>{t('edit.currentPath')} </Text>
                                <Text style={styles.pathDisplayText}>{editData.path || t('edit.noPath')}</Text>
                              </View>

                              {isExternalExeGame && (
                                <>
                                  <Text style={[styles.editLabel, { marginTop: editorSize(20) }]}>{t('edit.launchArgs')}</Text>
                                  <TouchableOpacity
                                    activeOpacity={0.9}
                                    style={{ marginBottom: editorSize(20) }}
                                    onPress={() => { setEditModalFocusIndex(27); setEditVKField('launchArgs'); }}
                                  >
                                    {editModalFocusIndex === 27 && <EditSpinningBorder size={editorSize(600)} spread={0} borderRadius={editorSize(10)} />}
                                    <TextInput
                                      ref={editLaunchArgsRef}
                                      style={[styles.editInput, { marginBottom: 0 }, editModalFocusIndex === 27 && styles.editInputFocused, editModalFocusIndex === 27 && styles.spinFocusSubtle]}
                                      placeholder="-dx11 -windowed"
                                      placeholderTextColor="#888"
                                      autoCapitalize="none"
                                      autoCorrect={false}
                                      value={editData.launchArgs}
                                      onChangeText={(text) => setEditData({ ...editData, launchArgs: text })}
                                      showSoftInputOnFocus={!gamepadConnected}
                                      onFocus={() => {
                                        setEditModalFocusIndex(27);
                                        setEditVKField('launchArgs');
                                        if (gamepadConnected) setTimeout(() => editLaunchArgsRef.current?.blur(), 60);
                                      }}
                                    />
                                  </TouchableOpacity>
                                  <Text style={styles.pathDisplayText}>{t('edit.launchArgsHint')}</Text>
                                </>
                              )}
                            </>
                          )}
                        </ScrollView>
                      </>
                    )}

                    {activeTab === 'art' && (
                      <>
                        <Text style={styles.editSectionTitle}>{t('edit.art')}</Text>
                        <ScrollView showsVerticalScrollIndicator={false} style={styles.editBleedScroll} contentContainerStyle={styles.editBleedContent}>
                          <Text style={styles.editLabel}>{t('edit.smartSync')}</Text>
                          <View style={styles.syncRow}>
                            <TouchableOpacity
                              style={[styles.editSyncBtnUnified, isSyncing && { opacity: 0.7 }, editModalFocusIndex === 0 && styles.editSyncBtnUnifiedFocused]}
                              onPress={() => { setEditModalFocusIndex(0); handleUnifiedSync(); }}
                              disabled={isSyncing}
                            >
                              {editModalFocusIndex === 0 && <EditSpinningBorder size={editorSize(500)} spread={0} borderRadius={editorSize(10)} />}
                              <Ionicons name="sync-outline" size={editorSize(18)} color="#000" />
                              <Text style={styles.editSyncBtnUnifiedText}>{isSyncing ? t('edit.syncing') : t('edit.syncData')}</Text>
                            </TouchableOpacity>
                          </View>

                          <Text style={styles.editLabel}>{t('edit.localFiles')}</Text>
                          <View style={styles.artGrid}>
                            <TouchableOpacity
                              style={[styles.editArtFileBtn, editModalFocusIndex === 15 && styles.editArtFileBtnFocused, editModalFocusIndex === 15 && styles.spinFocusSubtle]}
                              onPress={() => { setEditModalFocusIndex(15); openAssetSelector('capsule'); }}
                            >
                              {editModalFocusIndex === 15 && <EditSpinningBorder size={editorSize(400)} spread={0} borderRadius={editorSize(10)} />}
                              <Ionicons name="image-outline" size={editorSize(30)} color="#FFF" style={{ marginBottom: editorSize(6) }} />
                              <Text style={styles.artFileBtnTitle}>{t('edit.cover')}</Text>
                              <Text style={styles.artFileBtnSub}>{t('edit.coverSub')}</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.editArtFileBtn, editModalFocusIndex === 16 && styles.editArtFileBtnFocused, editModalFocusIndex === 16 && styles.spinFocusSubtle]}
                              onPress={() => { setEditModalFocusIndex(16); openAssetSelector('logo'); }}
                            >
                              {editModalFocusIndex === 16 && <EditSpinningBorder size={editorSize(400)} spread={0} borderRadius={editorSize(10)} />}
                              <Ionicons name="color-palette-outline" size={editorSize(30)} color="#FFF" style={{ marginBottom: editorSize(6) }} />
                              <Text style={styles.artFileBtnTitle}>{t('edit.logoPng')}</Text>
                              <Text style={styles.artFileBtnSub}>{t('edit.transparent')}</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.editArtFileBtn, editModalFocusIndex === 17 && styles.editArtFileBtnFocused, editModalFocusIndex === 17 && styles.spinFocusSubtle]}
                              onPress={() => { setEditModalFocusIndex(17); openAssetSelector('hero'); }}
                            >
                              {editModalFocusIndex === 17 && <EditSpinningBorder size={editorSize(400)} spread={0} borderRadius={editorSize(10)} />}
                              <Ionicons name="images-outline" size={editorSize(30)} color="#FFF" style={{ marginBottom: editorSize(6) }} />
                              <Text style={styles.artFileBtnTitle}>{t('edit.background')}</Text>
                              <Text style={styles.artFileBtnSub}>{t('edit.horizontal')}</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.editArtFileBtn, editModalFocusIndex === 18 && styles.editArtFileBtnFocused, editModalFocusIndex === 18 && styles.spinFocusSubtle]}
                              onPress={() => { setEditModalFocusIndex(18); handleSelectVideo(); }}
                            >
                              {editModalFocusIndex === 18 && <EditSpinningBorder size={editorSize(400)} spread={0} borderRadius={editorSize(10)} />}
                              <Ionicons name="videocam-outline" size={editorSize(30)} color="#FFF" style={{ marginBottom: editorSize(6) }} />
                              <Text style={styles.artFileBtnTitle}>{t('edit.video')}</Text>
                              <Text style={styles.artFileBtnSub}>Trailer/Gameplay</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.editArtFileBtn, editModalFocusIndex === 26 && styles.editArtFileBtnFocused, editModalFocusIndex === 26 && styles.spinFocusSubtle]}
                              onPress={() => { setEditModalFocusIndex(26); handleSelectFocusAudio(); }}
                            >
                              {editModalFocusIndex === 26 && <EditSpinningBorder size={editorSize(400)} spread={0} borderRadius={editorSize(10)} />}
                              <Ionicons name="musical-notes-outline" size={editorSize(30)} color="#FFF" style={{ marginBottom: editorSize(6) }} />
                              <Text style={styles.artFileBtnTitle}>{t('edit.focusAudio')}</Text>
                              <Text style={styles.artFileBtnSub} numberOfLines={1}>
                                {editData.focusAudio ? t('edit.fileSelected') : t('edit.musicDesc')}
                              </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                              style={[styles.editArtFileBtn, editModalFocusIndex === 28 && styles.editArtFileBtnFocused, editModalFocusIndex === 28 && styles.spinFocusSubtle]}
                              onPress={() => { setEditModalFocusIndex(28); setKhinsiderModalVisible(true); }}
                            >
                              {editModalFocusIndex === 28 && <EditSpinningBorder size={editorSize(400)} spread={0} borderRadius={editorSize(10)} />}
                              <Ionicons name="disc-outline" size={editorSize(30)} color="#38EF7D" style={{ marginBottom: editorSize(6) }} />
                              <Text style={styles.artFileBtnTitle}>{t('edit.khinsiderMusic')}</Text>
                              <Text style={styles.artFileBtnSub} numberOfLines={1}>
                                {editData.focusAudio ? t('edit.fileSelected') : t('edit.khinsiderMusicSub')}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </ScrollView>
                      </>
                    )}
                  </View>

                  {/* MODAL ACTIONS FOOTER */}
                  <View style={styles.modalDivider} />
                  <View style={styles.modalActions}>
                    <TouchableOpacity
                      style={[styles.editDeleteBtn, editModalFocusIndex === 19 && styles.editDeleteBtnFocused, editModalFocusIndex === 19 && styles.spinFocusDelete]}
                      onPress={() => { setEditModalFocusIndex(19); handleDeleteApp(); }}
                    >
                      {editModalFocusIndex === 19 && <EditSpinningBorder size={editorSize(60)} spread={0} borderRadius={editorSize(10)} />}
                      <Ionicons name="trash-outline" size={editorSize(20)} color={editModalFocusIndex === 19 ? '#FFF' : '#FF3B30'} />
                    </TouchableOpacity>

                    <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'flex-end', gap: editorSize(15) }}>
                      <TouchableOpacity
                        style={[styles.editSecondaryBtn, { paddingVertical: 14, paddingHorizontal: 24 }, editModalFocusIndex === 20 && styles.editSecondaryBtnFocused, editModalFocusIndex === 20 && styles.spinFocusSubtle]}
                        onPress={() => { setEditModalFocusIndex(20); setEditModalVisible(false); }}
                      >
                        {editModalFocusIndex === 20 && <EditSpinningBorder size={editorSize(110)} spread={0} borderRadius={editorSize(10)} />}
                        <Text style={styles.editSecondaryBtnText}>{t('common.cancel')}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.editPrimaryBtn, editModalFocusIndex === 21 && styles.editPrimaryBtnFocused]}
                        onPress={() => { setEditModalFocusIndex(21); handleSaveEdit(); }}
                      >
                        {editModalFocusIndex === 21 && <EditSpinningBorder size={editorSize(90)} spread={0} borderRadius={editorSize(10)} />}
                        <Text style={styles.editPrimaryBtnText}>{t('common.save')}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </View>
            </View>

            {/* STEAMGRIDDB ASSET SELECTOR SCREEN OVERLAY */}
            {isAssetSelectorVisible && (
              <View style={styles.assetSelectorOverlay}>
                {/* background video */}
                <BackgroundVideo
                  source={require('../assets/video/waves_ajustes.mp4')}
                  style={StyleSheet.absoluteFillObject}
                  resizeMode="cover"
                  shouldPlay
                  isLooping
                  muted
                />
                <View style={styles.editOverlayDark} />

                <View style={styles.editContentContainer}>
                  {/* Header */}
                  <View style={styles.assetHeader}>
                    <View style={{ flex: 1, minWidth: editorSize(420) }}>
                      <Text style={[styles.editMainTitleLarge, { marginBottom: 0 }]}>{t('edit.selectImage')}</Text>
                      <Text numberOfLines={1} style={styles.assetSubtitle}>{editData.title || item.title}</Text>
                    </View>

                    {/* Tabs */}
                    <View style={styles.assetHeaderTabs}>
                      {[
                        { id: 'capsule', label: t('edit.capsule') },
                        { id: 'capsule_wide', label: t('edit.capsuleWide') },
                        { id: 'hero', label: t('edit.hero') },
                        { id: 'logo', label: 'Logo' },
                        { id: 'icon', label: t('edit.icon') },
                        { id: 'manage', label: t('edit.manage') },
                      ].map((tab, idx) => {
                        const isTabActive = assetSelectorTab === tab.id;
                        const isTabFocused = assetSelectorFocusArea === 'tabs' && tab.id === assetSelectorTab;
                        return (
                          <TouchableOpacity
                            key={tab.id}
                            style={[
                              styles.assetTab,
                              isTabActive && styles.assetTabActive,
                            ]}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: isTabActive }}
                            onPress={() => {
                              setAssetSelectorTab(tab.id as typeof assetSelectorTab);
                              setAssetSelectorFocusArea('tabs');
                              setCurrentPage(0);
                              setGridFocusIndex(0);
                            }}
                          >
                            {isTabFocused && <EditSpinningBorder size={editorSize(260)} spread={0} borderRadius={editorSize(7)} />}
                            <Text style={[styles.assetTabText, isTabActive && styles.assetTabTextActive]}>
                              {tab.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>

                  {assetSelectorTab !== 'manage' && (
                    <View style={styles.filterBar}>
                      <View style={styles.filterActions}>
                        {availableSources.length > 1 && (
                          <View style={styles.sourceToggleRow}>
                            {availableSources.map((source, i) => (
                              <TouchableOpacity key={source.id} onPress={() => selectSource(i)}
                                accessibilityRole="button" accessibilityState={{ selected: source.id === assetSource }}
                                style={[styles.sourceToggleBtn, source.id === assetSource && styles.sourceToggleBtnActive]}>
                                {assetSelectorFocusArea === 'filters' && filterFocusIndex === i - availableSources.length && (
                                  <EditSpinningBorder size={editorSize(170)} spread={editorSize(2)} borderRadius={editorSize(6)} />
                                )}
                                <Text style={[styles.sourceToggleText, source.id === assetSource && styles.sourceToggleTextActive]}>
                                  {source.label}
                                </Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}
                        {showDimensions && (
                          <TouchableOpacity
                            style={[
                              styles.filterBtn,
                              assetSelectorFocusArea === 'filters' && filterFocusIndex === 0 && styles.filterBtnFocused
                            ]}
                            onPress={() => { setAssetSelectorFocusArea('filters'); setFilterFocusIndex(0); cycleDimensionFilter(); }}
                          >
                            <Ionicons name="funnel-outline" size={editorSize(16)} color="#FFF" />
                            <Text style={styles.filterBtnText}>{getDimensionFilterLabel(selectedDimensionFilter)}</Text>
                          </TouchableOpacity>
                        )}

                        <TouchableOpacity
                          style={[
                            styles.filterBtn,
                            assetSelectorFocusArea === 'filters' && filterFocusIndex === 1 && styles.filterBtnFocused
                          ]}
                          onPress={() => { setAssetSelectorFocusArea('filters'); setFilterFocusIndex(1); handleLocalUpload(); }}
                        >
                          <Ionicons name="cloud-upload-outline" size={editorSize(16)} color="#FFF" />
                          <Text style={styles.filterBtnText}>{t('edit.uploadImage')}</Text>
                        </TouchableOpacity>

                        {showAdjust && (
                          <TouchableOpacity
                            style={[
                              styles.filterBtn,
                              assetSelectorFocusArea === 'filters' && filterFocusIndex === 2 && styles.filterBtnFocused
                            ]}
                            onPress={() => { setAssetSelectorFocusArea('filters'); setFilterFocusIndex(2); toastService.show(t('edit.logoAdjustMode')); }}
                          >
                            <Ionicons name="resize-outline" size={editorSize(16)} color="#FFF" />
                            <Text style={styles.filterBtnText}>{t('edit.adjustLogoPosition')}</Text>
                          </TouchableOpacity>
                        )}
                      </View>

                      <View style={styles.sliderWrapper}>
                        <Text style={styles.sliderLabel}>{t('edit.size')}</Text>
                        <View
                          ref={sliderContainerRef}
                          accessibilityRole="adjustable"
                          accessibilityLabel={t('edit.size')}
                          accessibilityValue={{ min: 3, max: 8, now: columns }}
                          onLayout={(e) => setSliderWidth(e.nativeEvent.layout.width)}
                          {...(Platform.OS === 'web'
                            ? { onMouseDown: handleSliderMouseDown }
                            : { onTouchStart: handleSliderPress })}
                          style={[
                            styles.sliderContainer,
                            Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : null,
                            assetSelectorFocusArea === 'filters' && filterFocusIndex === 3 && styles.sliderFocused
                          ]}
                        >
                          <View style={styles.sliderTrackBackground} pointerEvents="none">
                            <View style={[styles.sliderTrackFill, { width: `${((sliderValue - 3) / 5) * 100}%` }]} />
                            <View style={[styles.sliderThumb, { left: `${((sliderValue - 3) / 5) * 100}%` }]} />
                          </View>
                        </View>
                      </View>
                    </View>
                  )}
                  {/* GRID OF ASSETS */}
                  <ScrollView
                    ref={assetGridScrollRef}
                    showsVerticalScrollIndicator={false}
                    style={{ flex: 1 }}
                    contentContainerStyle={{ flexGrow: 1, padding: editorSize(5) }}
                    scrollEventThrottle={16}
                    onScroll={(e) => {
                      assetGridScrollOffsetRef.current = e.nativeEvent.contentOffset.y;
                    }}
                    onLayout={(e) => {
                      setGridHeight(e.nativeEvent.layout.height);
                    }}
                  >
                    {((assetSource === 'steamgrid' && assetSelectorTab !== 'manage' && isLoadingAssets) || (assetSource === 'rawg' && isLoadingRawgAssets) || (assetSource === 'igdb' && isLoadingIgdbAssets) || (assetSource === 'psn' && isLoadingPsnAssets)) ? (
                      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: editorSize(300) }}>
                        <MaterialCommunityIcons name="loading" size={editorSize(40)} color="#FFF" style={{ marginBottom: editorSize(12) }} />
                        <Text style={styles.assetMessage}>
                          {t('edit.searchingAssetsShort')}  ·  {sources.find(source => source.id === assetSource)?.label}
                        </Text>
                      </View>
                    ) : assetSelectorTab === 'manage' ? (
                      <View style={{ flex: 1 }}>
                        <Text style={styles.editSectionTitle}>{t('edit.manageImages')}</Text>
                        <View style={[styles.gridContainer, { gap: editorSize(20) }]}>
                          {[
                            { title: t('edit.uploadCover'), desc: t('edit.coverSub'), icon: 'image-outline', index: 0 },
                            { title: t('edit.uploadLogo'), desc: t('edit.uploadLogoDesc'), icon: 'color-palette-outline', index: 1 },
                            { title: t('edit.uploadBg'), desc: t('edit.horizontal'), icon: 'images-outline', index: 2 },
                            { title: t('edit.resetAll'), desc: t('edit.resetAllDesc'), icon: 'trash-outline', index: 3, isDelete: true }
                          ].map((act) => {
                            const isFocused = assetSelectorFocusArea === 'grid' && gridFocusIndex === act.index;
                            return (
                              <TouchableOpacity
                                key={act.index}
                                style={[
                                  styles.manageCard,
                                  act.isDelete && { backgroundColor: 'rgba(255, 45, 85, 0.05)', borderColor: 'rgba(255, 45, 85, 0.2)' },
                                  isFocused && (act.isDelete ? styles.manageCardDeleteFocused : styles.manageCardFocused)
                                ]}
                                onPress={() => { setAssetSelectorFocusArea('grid'); setGridFocusIndex(act.index); handleManageAction(act.index); }}
                              >
                                {isFocused && <EditSpinningBorder size={editorSize(500)} spread={0} borderRadius={editorSize(10)} />}
                                <Ionicons
                                  name={act.icon as any}
                                  size={editorSize(40)}
                                  color={act.isDelete ? '#FF3B30' : '#FFF'}
                                  style={{ marginBottom: editorSize(12) }}
                                />
                                <Text style={styles.manageCardTitle}>{act.title}</Text>
                                <Text style={styles.manageCardDesc}>{act.desc}</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                      </View>
                    ) : currentList.length === 0 ? (
                      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: editorSize(300) }}>
                        <Ionicons name="images-outline" size={editorSize(48)} color="rgba(255,255,255,0.2)" style={{ marginBottom: editorSize(12) }} />
                        <Text style={styles.assetMessage}>{t('edit.noImages')}</Text>
                      </View>
                    ) : (
                      <View style={styles.gridContainer}>
                        {paginatedList.map((asset, idx) => {
                          const isFocused = assetSelectorFocusArea === 'grid' && gridFocusIndex === idx;
                          const needsBackdrop = assetSelectorTab !== 'logo' && asset.width > 0 && asset.height > 0 &&
                            Math.abs(asset.width / asset.height - cardAspectRatio) > 0.03;
                          const isSelected = isAssetCurrentlySelected(asset);

                          return (
                            <TouchableOpacity
                              key={`${asset.url}_${idx}`}
                              accessibilityRole="button"
                              accessibilityLabel={[asset.author?.name, asset.width && asset.height ? asset.width + ' × ' + asset.height : assetSource].filter(Boolean).join(' · ')}
                              accessibilityState={{ selected: isSelected }}
                              style={[
                                styles.assetCard,
                                { width: cardWidth as `${number}%` },
                                isFocused && styles.assetCardFocused,
                                isSelected && styles.assetCardSelected,
                              ]}
                              onLayout={(e) => {
                                cardLayoutsRef.current[idx] = {
                                  y: e.nativeEvent.layout.y,
                                  height: e.nativeEvent.layout.height,
                                };
                              }}
                              onPress={() => { setAssetSelectorFocusArea('grid'); setGridFocusIndex(idx); applySelectedAsset(asset.url); }}
                            >
                              {isFocused && <EditSpinningBorder size={editorSize(600)} spread={editorSize(3)} borderRadius={editorSize(11)} />}
                              <View style={[
                                styles.assetCardImageWrapper,
                                { aspectRatio: cardAspectRatio, maxHeight: previewLimit },
                                assetSelectorTab === 'logo' && styles.logoBgWrapper
                              ]}>
                                {needsBackdrop && (
                                  <Image source={{ uri: asset.thumb || asset.url }} style={styles.assetBackdrop}
                                    contentFit="cover" blurRadius={editorSize(18)} accessible={false} />
                                )}
                                <Image
                                  source={{ uri: asset.thumb || asset.url }}
                                  style={styles.assetCardImage}
                                  contentFit="contain"
                                />
                                {(asset.width > 0 && asset.height > 0) ? (
                                  <View style={styles.resolutionBadge}>
                                    <Text style={styles.resolutionText}>{asset.width} × {asset.height}</Text>
                                  </View>
                                ) : null}
                                {isSelected ? (
                                  <View style={styles.selectedCheckBadge}>
                                    <Ionicons name="checkmark" size={editorSize(19)} color="#11131a" />
                                  </View>
                                ) : null}
                              </View>
                              <View style={styles.assetCardInfo}>
                                {asset.author ? (
                                  <>
                                    <Image
                                      source={asset.author.avatar ? { uri: asset.author.avatar } : require('../assets/images/Home.png')}
                                      style={styles.authorAvatar}
                                      contentFit="cover"
                                    />
                                    <Text style={styles.authorName} numberOfLines={1}>
                                      {asset.author.name || 'Anonymous'}
                                    </Text>
                                  </>
                                ) : (
                                  <Text style={styles.authorName} numberOfLines={1}>
                                    {assetSource === 'rawg' ? 'RAWG' : assetSource === 'igdb' ? 'IGDB' : assetSource === 'psn' ? 'PSN' : 'SteamGridDB'}
                                  </Text>
                                )}
                              </View>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    )}
                  </ScrollView>

                  {/* Bottom navigation helper */}
                  <View style={styles.bottomBarPrompts}>
                    <View style={styles.promptLeft}>
                      {totalPages > 1 ? (
                        <>
                          <TouchableOpacity accessibilityLabel={t('edit.page') + ' ' + currentPage} disabled={currentPage === 0}
                            onPress={() => changePage(-1)} style={styles.pageArrow}>
                            <Ionicons name="chevron-back" size={editorSize(22)} color={currentPage ? '#fff' : '#73747c'} />
                          </TouchableOpacity>
                          <Text style={styles.promptLeftText}>{currentPage + 1} / {totalPages}</Text>
                          <TouchableOpacity accessibilityLabel={t('edit.page') + ' ' + (currentPage + 2)} disabled={currentPage + 1 >= totalPages}
                            onPress={() => changePage(1)} style={styles.pageArrow}>
                            <Ionicons name="chevron-forward" size={editorSize(22)} color={currentPage + 1 < totalPages ? '#fff' : '#73747c'} />
                          </TouchableOpacity>
                        </>
                      ) : (
                        <Text style={styles.promptLeftText}>{t('edit.menu')}</Text>
                      )}
                    </View>
                    <View style={styles.promptRight}>
                      <View style={styles.promptItem}>
                        <View style={styles.promptBtnBadge}>
                          <PSIcon
                            char={PSIcons.r1}
                            size={editorSize(22)}
                            color='#fff'

                          />
                          <Text style={styles.promptBtnText}>/</Text>
                          <PSIcon
                            char={PSIcons.l1}
                            size={editorSize(22)}
                            color='#fff'
                          />
                        </View>
                        <Text style={styles.promptItemText}>{t('edit.tab')}</Text>
                      </View>
                      <View style={styles.promptItem}>
                        <View style={styles.promptBtnBadge}>
                          <PSIcon
                            char={PSIcons.l2}
                            size={editorSize(22)}
                            color='#fff'
                          />
                          <Text style={styles.promptBtnText}>/</Text>
                          <PSIcon
                            char={PSIcons.r2}
                            size={editorSize(22)}
                            color='#fff'
                          />
                        </View>
                        <Text style={styles.promptItemText}>{t('edit.page')}</Text>
                      </View>
                      <View style={styles.promptItem}>
                        <View style={styles.promptBtnBadge}>
                          <PSIcon
                            char={PSIcons.square}
                            size={editorSize(22)}
                            color='#fff'

                          />
                        </View>
                        <Text style={styles.promptItemText}>{t('edit.filters')}</Text>
                      </View>
                      <View style={styles.promptItem}>
                        <View style={styles.promptBtnBadge}>
                          <PSIcon
                            char={PSIcons.cross}
                            size={editorSize(22)}
                            color='#fff'

                          />
                        </View>
                        <Text style={styles.promptItemText}>{t('common.select')}</Text>
                      </View>
                      <View style={styles.promptItem}>
                        <View style={styles.promptBtnBadge}>
                          <PSIcon
                            char={PSIcons.circle}
                            size={editorSize(22)}
                            color='#fff'

                          />
                        </View>
                        <Text style={styles.promptItemText}>{t('common.back')}</Text>
                      </View>

                      <TouchableOpacity
                        style={styles.promptSaveItem}
                        onPress={() => {
                          soundService.playActivation?.();
                          setAssetSelectorVisible(false);
                        }}
                        activeOpacity={0.8}
                      >
                        <View style={styles.promptBtnBadge}>
                          <PSIcon
                            char={PSIcons.options}
                            size={editorSize(22)}
                            color='#000'
                          />
                        </View>
                        <Text style={styles.promptSaveItemText}>{t('common.save') || 'Guardar'}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              </View>
            )}

            {/* VIRTUAL KEYBOARD OVERLAY */}
            <VirtualKeyboard
              visible={editVKField !== null && gamepadConnected}
              value={
                editVKField === 'hours' || editVKField === 'minutes' ? timeFields[editVKField] :
                editVKField === 'title' ? (editData.title || '') :
                  editVKField === 'description' ? (editData.description || '') :
                    editVKField === 'path' ? (editData.path || '') :
                      editVKField === 'launchArgs' ? (editData.launchArgs || '') : ''
              }
              onChange={(val) => {
                if (editVKField === 'hours' || editVKField === 'minutes') {
                  changeTime(editVKField, val);
                } else if (editVKField) {
                  setEditData((prev) => ({ ...prev, [editVKField]: val }));
                }
              }}
              onClose={() => setEditVKField(null)}
            />

            {/* KHINSIDER MUSIC SELECTOR OVERLAY */}
            <KHInsiderMusicModal
              isVisible={isKhinsiderModalVisible}
              onClose={() => setKhinsiderModalVisible(false)}
              currentGameTitle={editData.title || item?.title || ''}
              currentFocusAudio={editData.focusAudio}
              onSelectTrack={async (localAudioUri) => {
                setEditData((prev) => ({ ...prev, focusAudio: localAudioUri }));
                persistPartial({ focusAudio: localAudioUri });
              }}
              onRemoveAudio={async () => {
                setEditData((prev) => ({ ...prev, focusAudio: undefined }));
                persistPartial({ focusAudio: '' });
              }}
              gamepadConnected={gamepadConnected}
            />
          </View>
        </Modal>
      </Modal>

      <DeleteConfirmView
        visible={isDeleteConfirmVisible}
        item={{ title: editData.title || item.title, image: resolveEditSource(editData.image) ?? item.image }}
        onCancel={() => setDeleteConfirmVisible(false)}
        onConfirm={handleConfirmDeleteApp}
      />
    </>
  );
};

export default GameDetailView;
