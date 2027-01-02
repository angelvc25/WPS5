import { ResizeMode } from '@/components/AppVideo';
import QuickGuide from './QuickGuide';
import { GUIDE_SEEN, needsWelcome } from '@/services/firstRun';
import { isLanguage, LANGUAGE_STORAGE_KEY } from '@/i18n/translations';
import { useTranslation } from '@/contexts/LanguageContext';
import { toastService } from '@/services/toastService';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import {
    Animated,
    TextInput,
    Easing,
    Platform,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { soundService } from '../services/soundService';
import ProfilePinScreen from './ProfilePinScreen';
import PSIcon from './PSIcon';
import { PSIcons } from '@/constants/psIcons';
import VirtualKeyboard from './VirtualKeyboard';
import { Sweep, useTravel, panelMotion, MenuPresence } from './FocusMotion';
import { renameLocalProfile, deleteLocalProfile } from '@/services/localProfiles';
import { automaticProfile, hasPin, setAutomaticProfile } from '@/services/profileLogin';
import BackgroundVideo from './BackgroundVideo';
import PowerExpandedCard, { type PowerAction } from './PowerExpandedCard';
import ProfileContextMenu, { ProfileMenuMode } from './ProfileContextMenu';


import type { EmulatorConfig } from '../services/emulationService';
import type { FieldSyncPreferences } from '../services/metadataPreferences';

export interface LegacySyncPreferences {
  ratingAndSummary?: 'steam' | 'igdb' | 'rawg' | 'psn' | 'none';
  cover?: 'steamgrid' | 'igdb' | 'rawg' | 'psn' | 'none';
  background?: 'steamgrid' | 'igdb' | 'rawg' | 'psn' | 'none';
  logo?: 'steamgrid' | 'psn' | 'none';
}

export type SyncPreferences = FieldSyncPreferences | LegacySyncPreferences;

export interface UserThemeSettings {
  accentId?: string;
  backgroundId?: string;
  soundPackId?: string;
  visualThemeId?: string;
  visualThemeOnlyHome?: boolean;
  foregroundOverWidgets?: boolean;
  audioPackId?: string | null;
  musicPackId?: string | null;
}

export interface UserSettings {
  sessionRecap?: import('../services/sessionRecap').RecapSettings;
  theme?: UserThemeSettings;
  autoPlayVideo?: boolean;
  syncPreferences?: SyncPreferences;
  steamApiKey?: string;
  steamId?: string;
  useSteamAvatar?: boolean;
  capturePath?: string;
  wallpaperPath?: string;
  avatarPath?: string;
  invertTransitionDirection?: boolean;
  language?: 'es' | 'en' | 'pt';
  storeSource?: 'ps5' | 'steam';
  raUsername?: string;
  raApiKey?: string;
  overlayEnabled?: boolean;
  overlayCombo?: string;
  /** Cuenta online WPS5 vinculada a este perfil local. */
  onlineUserId?: string;
  onlineUsername?: string;
  /** Muestra la fila de noticias en el panel del juego. Por defecto true. */
  showNews?: boolean;
  /** Muestra la ficha de metadatos estilo PS5 en el panel del juego. Por defecto true. */
  showGameMetadata?: boolean;
  /** Muestra el contador de frames por segundo en la esquina superior izquierda. */
  showFpsCounter?: boolean;
  clock24?: boolean;
  dateFormat?: 'DMY' | 'MDY' | 'YMD';
  launcherPlayBehavior?: 'hide' | 'minimize' | 'background';
  systemBackup?: Pick<UserSettings, 'clock24' | 'dateFormat' | 'showFpsCounter' | 'autoPlayVideo'>;
  /** Configuración de emuladores por consola (id de consola → config). */
  emulators?: Record<string, EmulatorConfig>;
  bootVideoPath?: string;
  suspendVideoPath?: string;
}

export interface UserProfile {
  id: string;
  name: string;
  avatar: string;
  avatarBase64?: string;
  steamAvatarUrl?: string;
  color: string;
  onlineId?: string;
  coverImage?: string;
  about?: string;
  settings?: UserSettings;
}

interface UserSelectScreenProps {
  onUserSelected: (user: UserProfile) => void;
  /** Mientras el splash de arranque está visible, no se elige perfil. */
  inputEnabled?: boolean;
  allowAutoLogin?: boolean;
}

interface ProfileMenuState {
  userId: string;
  mode: ProfileMenuMode;
  index: number;
}

const DEFAULT_SYNC_PREFERENCES: SyncPreferences = {
  description: 'igdb',
  rating: 'igdb',
  publisher: 'psn',
  genres: 'psn',
  releaseDate: 'psn',
  cover: 'steamgrid',
  background: 'steamgrid',
  logo: 'steamgrid',
};

const DEFAULT_USERS: UserProfile[] = [
  {
    id: '1',
    name: 'Player 1',
    avatar: 'assets/images/userDefault.jpeg',
    color: '#FF3B30',
    settings: { autoPlayVideo: true, syncPreferences: DEFAULT_SYNC_PREFERENCES, language: 'en' },
  },
  {
    id: '2',
    name: 'Player 2',
    avatar: 'assets/images/userDefault.jpeg',
    color: '#00D4FF',
    settings: { autoPlayVideo: true, syncPreferences: DEFAULT_SYNC_PREFERENCES, language: 'en' },
  },
];

// ─── Component ───────────────────────────────────────────────────────────────
export default function UserSelectScreen({ onUserSelected, allowAutoLogin, inputEnabled = true }: UserSelectScreenProps) {
  const { t, language, setLanguage } = useTranslation();
  const [welcome, setWelcome] = useState(false);
  const [ready, setReady] = useState(false);
  const autoAttempted = useRef(false);
  const [challenge, setChallenge] = useState<{ user: UserProfile; action: 'unlock' | 'delete' | 'rename' } | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  // Expo genera el HTML sin ventana. Usar la misma escala inicial al hidratar
  // y medir el contenedor al montar evita dejar un scale(0) hasta el primer resize.
  const [{ width, height }, setBounds] = useState({ width: 1920, height: 1080 });
  const scale = Math.min(width / 1920, height / 1080);
  const [renaming, setRenaming] = useState<UserProfile | null>(null);
  const [draft, setDraft] = useState('');
  const [renameError, setRenameError] = useState(false);
  const saving = useRef(false);
  const [lastIndex, setLastIndex] = useState(1);
  const [time, setTime] = useState('');
  const [inputMode, setInputMode] = useState<'keyboard' | 'gamepad'>('keyboard');
  // Menú contextual del perfil (Options / S / X / M o pulsación larga).
  const [menu, setMenu] = useState<ProfileMenuState | null>(null);
  const [isPowerMenuOpen, setIsPowerMenuOpen] = useState(false);

  const animatedIndex = useRef(new Animated.Value(0)).current;

  // ── Transición de selección (estado de carga) ───────────────────────────
  // Al elegir perfil: los demás elementos se desvanecen, el seleccionado se
  // centra y su radar pulsa hasta que _layout desmonta esta pantalla (Home listo).
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const othersOpacity = useRef(new Animated.Value(1)).current;
  const centerShift = useRef(new Animated.Value(0)).current;

  // ── Gamepad polling throttle state ───────────────────────────────────────
  // These MUST be refs (not locals inside the effect below) because that
  // effect depends on [hoveredId, users] and gets re-created on every
  // navigation step. If lastMoveTime/prevButtons lived inside the effect,
  // each re-creation would reset lastMoveTime to 0, bypassing the throttle
  // and causing the stick to fire several moves almost instantly while held.
  const lastGamepadMoveTimeRef = useRef(0);
  const prevGamepadButtonsRef = useRef<boolean[]>(new Array(16).fill(false));
  const isFirstPollRef = useRef(true);
  const selectedRef = useRef(false);
  const inputEnabledRef = useRef(inputEnabled);
  inputEnabledRef.current = inputEnabled && ready && !challenge;

  // ── Inject CSS animations once ──────────────────────────────────────────
  useEffect(() => {
    const style = document.createElement('style');
    style.textContent = `
      @keyframes wps5UserPulse {
        0%, 100% { transform: scale(1); }
        50%      { transform: scale(1.06); }
      }
      @keyframes wps5UserRing {
        0%   { transform: scale(1);   opacity: 0.55; }
        100% { transform: scale(1.9); opacity: 0; }
      }
    `;
    document.head.appendChild(style);
    return () => { document.head.removeChild(style); };
  }, []);

  function createDefaults() {
    const profiles = DEFAULT_USERS.map(user => ({ ...user, settings: { ...user.settings, language } }));
    localStorage.setItem('console_users', JSON.stringify(profiles));
    setUsers(profiles);
    setHoveredId(profiles[0].id);
    if (Platform.OS === 'web') (window as any).electronAPI?.saveUsers(profiles);
  }

  function finishWelcome() {
    createDefaults();
    localStorage.setItem(GUIDE_SEEN, '1');
    isFirstPollRef.current = true;
    setWelcome(false);
  }

  // ── Load users ──────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    const loadUsers = async () => {
      let readFailed = false;
      if (Platform.OS === 'web' && (window as any).electronAPI) {
        try {
          const dbUsers = await (window as any).electronAPI.getUsers();
          if (cancelled) return;
          if (dbUsers && dbUsers.length > 0) {
            // Al cargar desde la DB de Electron, fusionar con localStorage para
            // no perder campos que solo viven ahí (bootVideoPath, suspendVideoPath,
            // etc.) si la escritura en la DB falló en una sesión previa. Esto evita
            // que el video de boot/suspend desaparezca al reiniciar la app
            // compilada, especialmente cuando el idioma es el por defecto ('en')
            // y nunca se disparó un changeLanguage previo que guardara la DB.
            const saved = localStorage.getItem('console_users');
            let finalUsers = dbUsers;
            if (saved) {
              try {
                const localUsers: UserProfile[] = JSON.parse(saved);
                finalUsers = dbUsers.map((dbUser: UserProfile) => {
                  const localUser = localUsers.find(u => u.id === dbUser.id);
                  if (localUser?.settings) {
                    return {
                      ...dbUser,
                      settings: { ...dbUser.settings, ...localUser.settings },
                    };
                  }
                  return dbUser;
                });
              } catch (e) {
                console.error('Error merging local users with DB:', e);
              }
            }
            setUsers(finalUsers);
            localStorage.setItem('console_users', JSON.stringify(finalUsers));
            setHoveredId(finalUsers[0].id);
            return;
          }
        } catch (err) {
          readFailed = true;
          console.error('Error loading users from DB:', err);
        }
      }

      const saved = localStorage.getItem('console_users');
      const api = Platform.OS === 'web' ? (window as any).electronAPI : undefined;
      if (!readFailed && await needsWelcome(localStorage, api)) {
        if (cancelled) return;
        const preferred = typeof navigator !== 'undefined' ? navigator.language?.split('-')[0] : null;
        if (!localStorage.getItem(LANGUAGE_STORAGE_KEY) && isLanguage(preferred)) setLanguage(preferred);
        setWelcome(true);
        return;
      }
      if (cancelled) return;
      if (saved) {
        const parsed = JSON.parse(saved);
        setUsers(parsed);
        setHoveredId(parsed[0]?.id ?? 'add');
      } else if (!readFailed) {
        createDefaults();
      } else {
        setHoveredId('add');
      }
    };

    loadUsers().finally(() => { if (!cancelled) setReady(true); });
    soundService.init();
    return () => { cancelled = true; };
  }, []);

  // ── Menú contextual de perfil ───────────────────────────────────────────
  const openProfileMenu = (userId: string) => {
    setMenu({ userId, mode: 'menu', index: 0 });
  };

  const addUser = () => {
    const newUser: UserProfile = {
      id: Date.now().toString(),
      name: `Player ${users.length + 1}`,
      avatar: 'assets/images/userDefault.jpeg',
      color: '#FFCC00',
      settings: { autoPlayVideo: true, syncPreferences: DEFAULT_SYNC_PREFERENCES, language },
    };
    const newList = [...users, newUser];
    setUsers(newList);
    localStorage.setItem('console_users', JSON.stringify(newList));
    if (Platform.OS === 'web' && (window as any).electronAPI) {
      (window as any).electronAPI.saveUsers(newList);
    }
    setHoveredId(newUser.id);
  };

  const startRename = (user: UserProfile) => {
    setDraft(user.name);
    setRenameError(false);
    setRenaming(user);
  };

  const saveName = async (value: string) => {
    if (!renaming || saving.current) return;
    if (!value.trim() || value.length > 32) { setRenameError(true); return; }
    saving.current = true;
    try {
      setUsers(await renameLocalProfile(renaming.id, value));
      setRenaming(null);
    } catch {
      setRenameError(true);
    } finally {
      saving.current = false;
    }
  };

  const deleteUser = async (userId: string) => {
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1 || selectedRef.current) return;
    const removed = users[idx];
    selectedRef.current = true;
    let newList: UserProfile[];
    try {
      newList = await deleteLocalProfile(userId);
      setUsers(newList);
    } catch {
      toastService.show(t('users.deleteError'));
      return;
    } finally {
      selectedRef.current = false;
    }

    // Enfocar al vecino (el siguiente; si no hay, el anterior; si no, "añadir").
    const neighbor = newList[idx] ?? newList[idx - 1];
    setHoveredId(neighbor ? neighbor.id : 'add');

    toastService.show(t('userSelect.profileDeleted', { name: removed.name }), {
      source: 'system',
      icon: require('@/assets/icons/Logonegro.png'),
    });
  };

  const runMenuAction = (current: ProfileMenuState, optionIndex: number) => {
    if (current.mode === 'menu' && optionIndex === 0) {
      setMenu(null);
      const user = users.find(u => u.id === current.userId);
      if (user && hasPin(user.id)) setChallenge({ user, action: 'rename' });
      else if (user) startRename(user);
    } else if (current.mode === 'menu') {
      // Paso 1 -> pedir confirmación (el foco arranca en "Cancelar", por seguridad).
      setMenu({ ...current, mode: 'confirm', index: 1 });
    } else if (optionIndex === 0) {
      setMenu(null);
      const user = users.find(u => u.id === current.userId);
      if (user && hasPin(user.id)) setChallenge({ user, action: 'delete' });
      else deleteUser(current.userId);
    } else {
      setMenu(null);
    }
  };

  useEffect(() => {
    // Clock
    const updateTime = () => {
      const now = new Date();
      let hours = now.getHours();
      const minutes = now.getMinutes().toString().padStart(2, '0');
      const ampm = hours >= 12 ? 'PM' : 'AM';
      hours = hours % 12 || 12;
      setTime(`${hours}:${minutes} ${ampm}`);
    };
    updateTime();
    const interval = setInterval(updateTime, 60000);

    // ── Keyboard navigation ──────────────────────────────────────────────
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!inputEnabledRef.current || welcome || isPowerMenuOpen || (e.repeat && e.key === 'Enter')) return;
      if (renaming) {
        if (e.key === 'Escape' && !saving.current) setRenaming(null);
        return;
      }
      if (selectedRef.current) return; // ya hay un perfil elegido: entrada bloqueada
      if (!(e as any).fromGamepad) setInputMode('keyboard');
      // Con el menú abierto, todo el input se redirige al menú.
      if (menu) {
        const optionCount = 2;
        if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
          soundService.playBack?.();
          setMenu(null);
        } else if (e.key === 'ArrowDown') {
          soundService.playNavigation();
          setMenu({ ...menu, index: Math.min(menu.index + 1, optionCount - 1) });
        } else if (e.key === 'ArrowUp') {
          soundService.playNavigation();
          setMenu({ ...menu, index: Math.max(menu.index - 1, 0) });
        } else if (e.key === 'Enter') {
          soundService.playActivation();
          runMenuAction(menu, menu.index);
        }
        return;
      }

      // Options (mando) / S / X / M -> menú contextual del perfil enfocado.
      if (
        ['o', 'O', 's', 'S', 'x', 'X', 'm', 'M'].includes(e.key) &&
        hoveredId && hoveredId !== 'add' && hoveredId !== 'power'
      ) {
        soundService.playContextMenu?.();
        openProfileMenu(hoveredId);
        return;
      }

      const totalItems = users.length + 1;
      const allIds = ['add', ...users.map(u => u.id)];
      const currentIndex = allIds.indexOf(hoveredId || 'add');

      if (e.key === 'ArrowRight') {
        if (hoveredId === 'power' || currentIndex >= totalItems - 1) return;
        soundService.playNavigation();
        setHoveredId(allIds[currentIndex + 1]);
      } else if (e.key === 'ArrowLeft') {
        if (hoveredId === 'power' || currentIndex <= 0) return;
        soundService.playNavigation();
        setHoveredId(allIds[currentIndex - 1]);
      } else if (e.key === 'ArrowDown') {
        if (hoveredId !== 'power') { soundService.playNavigation(); setLastIndex(currentIndex); setHoveredId('power'); }
      } else if (e.key === 'ArrowUp') {
        if (hoveredId === 'power') {
          soundService.playNavigation();
          setHoveredId(allIds[lastIndex] ?? 'add');
        }
      } else if (e.key === 'Enter') {
        soundService.playActivation();
        if (hoveredId === 'power') {
          setIsPowerMenuOpen(true);
        } else if (hoveredId === 'add') {
          addUser();
        } else {
          const user = users.find(u => u.id === hoveredId);
          if (user) handleSelect(user);
        }
      }
    };

    let wheelTimeout: ReturnType<typeof setTimeout> | null = null;
    const handleWheel = (e: WheelEvent) => {
      if (!inputEnabledRef.current || welcome) return;
      if (selectedRef.current) return;
      if (wheelTimeout || menu || renaming) return;

      const totalItems = users.length + 1;
      const allIds = ['add', ...users.map(u => u.id)];
      const currentIndex = allIds.indexOf(hoveredId || 'add');

      if (e.deltaY > 5 || e.deltaX > 5) {
        if (hoveredId === 'power' || currentIndex >= totalItems - 1) return;
        soundService.playNavigation();
        setHoveredId(allIds[currentIndex + 1]);
        wheelTimeout = setTimeout(() => { wheelTimeout = null; }, 300);
      } else if (e.deltaY < -5 || e.deltaX < -5) {
        if (hoveredId === 'power' || currentIndex <= 0) return;
        soundService.playNavigation();
        setHoveredId(allIds[currentIndex - 1]);
        wheelTimeout = setTimeout(() => { wheelTimeout = null; }, 300);
      }
    };

    if (Platform.OS === 'web') {
      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('wheel', handleWheel, { passive: false });
    }

    // ── Gamepad polling ──────────────────────────────────────────────────
    let rafId: number;
    const THROTTLE = 300;

    const poll = () => {
      if (!inputEnabledRef.current) {
        // El skip del splash puede dejar un botón pulsado: al habilitar
        // entrada, el primer poll debe tomar esa foto y no confirmar perfil.
        isFirstPollRef.current = true;
        rafId = requestAnimationFrame(poll);
        return;
      }
      const gp = navigator.getGamepads?.().find(pad => pad?.connected);
      if (gp) {
        if (isFirstPollRef.current) {
          isFirstPollRef.current = false;
          gp.buttons.forEach((b, idx) => {
            prevGamepadButtonsRef.current[idx] = !!b?.pressed;
          });
          rafId = requestAnimationFrame(poll);
          return;
        }

        const now = Date.now();
        const dispatch = (key: string) => {
          setInputMode('gamepad');
          const ev = new KeyboardEvent('keydown', { key } as any);
          (ev as any).fromGamepad = true;
          window.dispatchEvent(ev);
          lastGamepadMoveTimeRef.current = now;
        };
        if (now - lastGamepadMoveTimeRef.current > THROTTLE) {
          if (gp.buttons[14]?.pressed || gp.axes[0] < -0.5) dispatch('ArrowLeft');
          else if (gp.buttons[15]?.pressed || gp.axes[0] > 0.5) dispatch('ArrowRight');
          else if (gp.buttons[12]?.pressed || gp.axes[1] < -0.5) dispatch('ArrowUp');
          else if (gp.buttons[13]?.pressed || gp.axes[1] > 0.5) dispatch('ArrowDown');
        }
        const check = (idx: number, key: string) => {
          if (gp.buttons[idx]?.pressed && !prevGamepadButtonsRef.current[idx]) dispatch(key);
          prevGamepadButtonsRef.current[idx] = !!gp.buttons[idx]?.pressed;
        };
        check(0, 'Enter');
        check(1, 'Escape'); // Círculo / B -> cerrar menú
        check(9, 's');      // Options -> menú contextual
      }
      rafId = requestAnimationFrame(poll);
    };

    if (Platform.OS === 'web') rafId = requestAnimationFrame(poll);

    return () => {
      clearInterval(interval);
      cancelAnimationFrame(rafId);
      if (Platform.OS === 'web') {
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('wheel', handleWheel);
      }
    };
  }, [hoveredId, users, menu, renaming, lastIndex, isPowerMenuOpen, welcome]);

  const handleSelect = (user: UserProfile) => {
    if (!inputEnabledRef.current) return;
    if (selectedRef.current) return;
    if (hasPin(user.id)) {
      setHoveredId(user.id);
      setChallenge({ user, action: 'unlock' });
      return;
    }
    finishSelection(user);
  };

  useEffect(() => {
    if (!ready || welcome || !allowAutoLogin || !inputEnabled || !users.length || autoAttempted.current) return;
    autoAttempted.current = true;
    const target = automaticProfile();
    const user = users.find(u => u.id === target);
    if (user) handleSelect(user);
    else if (target) setAutomaticProfile(null);
  }, [ready, welcome, allowAutoLogin, inputEnabled, users]);

  const finishSelection = (user: UserProfile) => {
    selectedRef.current = true;
    soundService.playActivation?.();
    setSelectedId(user.id);
    setHoveredId(user.id);

    // Primero termina la animación (el hilo de JS aún está libre) y solo
    // después se notifica al layout, que monta Home y bloquea el hilo.
    const useNative = Platform.OS !== 'web';
    Animated.parallel([
      Animated.timing(othersOpacity, { toValue: 0, duration: 400, easing: Easing.out(Easing.quad), useNativeDriver: useNative }),
      Animated.timing(centerShift, { toValue: 1, duration: 550, easing: Easing.out(Easing.cubic), useNativeDriver: useNative }),
    ]).start(() => onUserSelected(user));
  };

  const totalItems = users.length + 1;
  const allIds = ['add', ...users.map(u => u.id)];
  const currentIndex = allIds.indexOf(hoveredId || 'add');
  const safeIndex = currentIndex < 0 ? Math.min(lastIndex, users.length) : currentIndex;
  const travel = useTravel(safeIndex, Infinity);
  const middleIndex = (totalItems - 1) / 2;

  useEffect(() => {
    Animated.timing(animatedIndex, {
      toValue: safeIndex,
      useNativeDriver: Platform.OS !== 'web',
      duration: 320,
      easing: Easing.bezier(.16, 1, .3, 1),
    }).start();
  }, [safeIndex]);

  const translateX = animatedIndex.interpolate({
    inputRange: [-10, 100],
    outputRange: [(middleIndex - -10) * 352, (middleIndex - 100) * 352]
  });

  const translateY = centerShift.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -5],
  });

  if (welcome) return inputEnabled ? <QuickGuide firstRun onFinish={finishWelcome} /> : null;

  if (challenge) {
    const { user, action } = challenge;
    return (
      <View style={styles.container}>
        <BackgroundVideo source={require('@/assets/video/waves_ajustes.mp4')} style={StyleSheet.absoluteFillObject}
          resizeMode={ResizeMode.COVER} shouldPlay isLooping muted />
        <View style={{ ...StyleSheet.absoluteFillObject, paddingHorizontal: '4%', paddingVertical: '3%', backgroundColor: 'rgba(10,10,16,0.34)' }}>
          <ProfilePinScreen id={user.id} user={user} action={action === 'rename' ? 'unlock' : action} onCancel={() => setChallenge(null)}
            onDone={() => {
              setChallenge(null);
              if (action === 'delete') deleteUser(user.id);
              else if (action === 'rename') startRename(user);
              else finishSelection(user);
            }} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container} pointerEvents={inputEnabled && ready ? 'auto' : 'none'}
      onLayout={({ nativeEvent: { layout } }) => {
        if (layout.width > 0 && layout.height > 0) {
          setBounds({ width: layout.width, height: layout.height });
        }
      }}>
      {/* BACKGROUND — COVER en vez de STRETCH: STRETCH deforma la imagen al
          rellenar un contenedor 21:9/32:9 que no comparte el aspect ratio
          original del video; COVER recorta manteniendo proporciones, igual
          que BackgroundVideo.tsx hace en el resto de la app. */}
      <BackgroundVideo
        source={require('@/assets/video/particles.webm')}
        style={StyleSheet.absoluteFillObject}
        resizeMode={ResizeMode.COVER}
        shouldPlay
        isLooping
        muted
      />
      <View style={styles.overlay} />

      <View style={{ position: 'absolute', width: 1920, height: 1080, alignItems: 'center', zIndex: 1,
        ...(Platform.OS === 'web' && inputEnabled ? { willChange: 'transform' } : {}),
        transform: [{ scale }], justifyContent: 'center' }}>
        <Animated.View style={{ position: 'absolute', top: 49, right: 80, opacity: othersOpacity }}>
          <Text style={{ fontFamily: 'SSTLight', fontSize: 32, color: '#fff' }}>{time}</Text>
        </Animated.View>
        <Animated.View style={{ position: 'absolute', top: 143, alignItems: 'center', opacity: othersOpacity }}>
          <Text style={{ color: '#fff', fontFamily: 'SSTLight', fontSize: 56 }}>{t('userSelect.title')}</Text>
          <Text style={{ color: '#ffffffa6', fontFamily: 'SSTRg', fontSize: 28, marginTop: 16 }}>{t('userSelect.subtitle')}</Text>
        </Animated.View>

        <Animated.View style={{ flexDirection: 'row', flexShrink: 0, top: 5, transform: [{ translateX }, { translateY }] }}>
          {allIds.map((id, index) => {
            const user = users[index - 1];
            const avatar = user?.settings?.useSteamAvatar && user.steamAvatarUrl
              ? user.steamAvatarUrl : (user as any)?.avatarBase64 || user?.avatar;
            const focused = hoveredId === id;
            const chosen = selectedId === id;
            const opacity = animatedIndex.interpolate({
              inputRange: [index - 2, index - 1, index, index + 1, index + 2],
              outputRange: [.35, .63, 1, .63, .35], extrapolate: 'clamp',
            });
            return (
              <Animated.View key={id} style={{ width: 352, height: 310, alignItems: 'center',
                opacity: chosen ? 1 : Animated.multiply(opacity, othersOpacity) }}>
                {focused && !chosen && (
                  <View style={{ position: 'absolute', bottom: 314, alignItems: 'center' }}>
                    <Text style={{ fontFamily: 'SSTBold', fontSize: 16, color: '#fff' }}>1</Text>
                    <Image source={require('@/assets/images/controller2.png')} contentFit="contain"
                      style={{ width: 40, height: 40, tintColor: '#fff' }} />
                  </View>
                )}
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={user?.name ?? t('userSelect.addUser')}
                  activeOpacity={.8} style={{ width: 310, height: 310, alignItems: 'center', justifyContent: 'center' }}
                  onPress={() => {
                    if (!focused) setHoveredId(id);
                    else if (user) handleSelect(user);
                    else addUser();
                  }}
                  onLongPress={() => {
                    if (user && !selectedRef.current) { setHoveredId(id); openProfileMenu(id); }
                  }}>
                  <div className="wps-motion" style={{ width: 290, height: 290, borderRadius: '50%',
                    position: 'relative', transform: focused ? 'scale(1)' : 'scale(.724)',
                    transition: 'transform 300ms cubic-bezier(.16,1,.3,1)',
                    animation: chosen ? 'wps5UserPulse 1.8s ease-in-out infinite' : undefined }}>
                    {focused && !menu && <div style={{ position: 'absolute', inset: -10, borderRadius: '50%',
                      border: '3px solid #c6d1e594', background: '#ffffff14',
                      animation: chosen ? 'wps5UserRing 1.5s ease-out infinite' : undefined }} />}
                    <View style={{ width: '100%', height: '100%', borderRadius: 145, backgroundColor: '#ffffff24',
                      overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                      {user ? <Image style={{ width: '100%', height: '100%' }} contentFit="cover"
                        source={avatar && avatar !== 'assets/images/userDefault.jpeg' ? { uri: avatar } : require('@/assets/images/userDefault.jpeg')} />
                        : <Ionicons name="add" size={104} color="#fff" />}
                      {focused && !chosen && !menu && <Sweep direction={travel} radius="50%" />}
                    </View>
                  </div>
                </TouchableOpacity>
                {!chosen && <Text numberOfLines={1} style={{ position: 'absolute', top: 325, maxWidth: 330,
                  fontSize: 30, color: '#fff', fontFamily: 'SSTRg' }}>{user?.name ?? t('userSelect.addUser')}</Text>}
                {user && focused && !chosen && (
                  <TouchableOpacity accessibilityRole="button" onPress={() => openProfileMenu(id)}
                    style={{ position: 'absolute', top: 384, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    {inputMode === 'gamepad' ? <Ionicons name="menu" size={28} color="#ddd" />
                      : <Text style={{ borderWidth: 1, borderColor: '#aaa', color: '#ddd', borderRadius: 4,
                        fontSize: 16, paddingHorizontal: 7, paddingVertical: 2 }}>O</Text>}
                    <Text style={styles.hint}>{t('cc.options')}</Text>
                  </TouchableOpacity>
                )}
              </Animated.View>
            );
          })}
        </Animated.View>

        <Animated.View style={{ position: 'absolute', bottom: 30, opacity: othersOpacity }}>
          <TouchableOpacity style={[styles.powerButton, hoveredId === 'power' && styles.powerButtonFocused]}
            activeOpacity={.7} onPress={() => setIsPowerMenuOpen(true)}>
            <Ionicons name="power" size={35} color={hoveredId === 'power' ? '#000' : '#fff'} />
          </TouchableOpacity>
        </Animated.View>
        <Animated.View style={{ position: 'absolute', bottom: 36, right: 48, flexDirection: 'row',
          gap: 10, alignItems: 'center', opacity: othersOpacity }}>
          <PSIcon char={PSIcons.cross} size={30} color="#ddd" />
          <Text style={styles.hint}>{t('common.select')}</Text>
        </Animated.View>
      </View>

      <PowerExpandedCard
        isOpen={isPowerMenuOpen}
        onClose={() => setIsPowerMenuOpen(false)}
        onSelectAction={async (action: PowerAction) => {
          if (Platform.OS !== 'web' || !(window as any).electronAPI) return;
          const api = (window as any).electronAPI;
          if (action === 'close' || typeof api.powerAction !== 'function') {
            api.closeApp?.();
            return;
          }
          try {
            const res = await api.powerAction(action);
            if (!res?.success) {
              toastService.show(t('power.actionError', { error: res?.error || 'Error' }));
            }
          } catch (err: any) {
            toastService.show(t('power.actionError', { error: err?.message || 'Error' }));
          }
        }}
      />

      {/* PROFILE CONTEXT MENU */}
      <MenuPresence>
      {menu && (
        <>
          <TouchableOpacity
            activeOpacity={1}
            style={[styles.menuBackdrop, { pointerEvents: 'auto' }]}
            onPress={() => setMenu(null)}
          />
          <View style={{ position: 'absolute', left: width / 2 + 161 * scale, top: height / 2 - 150 * scale, zIndex: 9999 }}>
            <ProfileContextMenu
              scale={scale}
              mode={menu.mode}
              focusedIndex={menu.index}
              userName={users.find(u => u.id === menu.userId)?.name ?? ''}
              onPressItem={(i) => runMenuAction(menu, i)}
            />
          </View>
        </>
      )}
      </MenuPresence>
      {renaming && (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000a', alignItems: 'center', justifyContent: 'center', zIndex: 9999 }]}>
          {inputMode === 'gamepad' ? (
            <VirtualKeyboard visible value={draft} onChange={setDraft} onConfirm={saveName}
              onClose={() => { if (!saving.current) setRenaming(null); }} />
          ) : (
            <View style={[panelMotion as any, { width: 560 * scale, padding: 32 * scale, gap: 24 * scale, backgroundColor: '#202226' }]}>
              <Text style={{ color: 'white', fontFamily: 'SSTLight', fontSize: 32 * scale }}>{t('userSelect.rename')}</Text>
              <TextInput autoFocus selectTextOnFocus maxLength={32} value={draft} onChangeText={setDraft}
                onSubmitEditing={() => saveName(draft)}
                style={{ color: 'white', fontSize: 28 * scale, padding: 14 * scale, backgroundColor: '#111318' }} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <TouchableOpacity onPress={() => { if (!saving.current) setRenaming(null); }}>
                  <Text style={styles.hint}>{t('common.cancel')}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => saveName(draft)}>
                  <Text style={styles.hint}>{t('common.save')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
          {renameError && <Text style={{ position: 'absolute', top: '16%', color: '#ffb5aa', fontSize: 24 * scale }}>{t('userSelect.renameError')}</Text>}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0e101b', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundImage: 'radial-gradient(ellipse at 15% 0%, #cfab9d55, transparent 55%), linear-gradient(110deg, #37343c44, #090d2044)',
  },
  hint: { fontFamily: 'SSTMedium', color: '#fff', fontSize: 24 },
  powerButton: {
    width: 74, height: 74, borderRadius: 37, backgroundColor: '#ffffff18',
    justifyContent: 'center', alignItems: 'center',
  },
  powerButtonFocused: {
    backgroundColor: '#ffffffff',
    borderColor: '#FFF',
    transform: [{ scale: 1.2 }],
    boxShadow: '0px 0px 15px rgba(255, 255, 255, 0.3)',
  },
  menuBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.55)',
    zIndex: 9990,
  },
});
