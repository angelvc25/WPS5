import { ResizeMode } from '@/components/AppVideo';
import { useTranslation } from '@/contexts/LanguageContext';
import { toastService } from '@/services/toastService';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import {
    Animated,
    Dimensions,
    Easing,
    Platform,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from 'react-native';
import { soundService } from '../services/soundService';
import ProfilePinScreen from './ProfilePinScreen';
import { automaticProfile, hasPin, removePin, setAutomaticProfile } from '@/services/profileLogin';
import BackgroundVideo from './BackgroundVideo';
import PowerExpandedCard, { type PowerAction } from './PowerExpandedCard';
import ProfileContextMenu, { ProfileMenuMode } from './ProfileContextMenu';
import RadarFocusWrapper from './RadarFocusWrapper';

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
  /** Coordenadas de pantalla donde se ancla el menú (a la derecha del avatar). */
  left: number;
  top: number;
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
  const { t } = useTranslation();
  const autoAttempted = useRef(false);
  const [challenge, setChallenge] = useState<{ user: UserProfile; action: 'unlock' | 'delete' } | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [homeBg, setHomeBg] = useState<string | null>(null);
  const [time, setTime] = useState('');
  const [inputMode, setInputMode] = useState<'keyboard' | 'gamepad'>('keyboard');
  // Menú contextual del perfil (Options / S / X / M o pulsación larga).
  const [menu, setMenu] = useState<ProfileMenuState | null>(null);
  const [isPowerMenuOpen, setIsPowerMenuOpen] = useState(false);
  // Ref de la tarjeta enfocada: sirve para anclar el menú junto al avatar.
  const focusedCardRef = useRef<any>(null);

  const animatedIndex = useRef(new Animated.Value(0)).current;

  // ── Transición de selección (estado de carga) ───────────────────────────
  // Al elegir perfil: los demás elementos se desvanecen, el seleccionado se
  // centra y su radar pulsa hasta que _layout desmonta esta pantalla (Home listo).
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [titleH, setTitleH] = useState(0);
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
  inputEnabledRef.current = inputEnabled && !challenge;

  // ── Inject CSS animations once ──────────────────────────────────────────
  // `shimmerMove` NO se define aquí: lo inyecta RadarFocusWrapper de forma
  // global (y con translate3d en vez de left/top). Si se redefiniera aquí,
  // esta versión antigua ganaría por orden de inserción y volvería a
  // animar propiedades de layout en cada frame.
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

  // ── Load users ──────────────────────────────────────────────────────────
  useEffect(() => {
    const loadUsers = async () => {
      if (Platform.OS === 'web' && (window as any).electronAPI) {
        try {
          const dbUsers = await (window as any).electronAPI.getUsers();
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
          console.error('Error loading users from DB:', err);
        }
      }

      const saved = localStorage.getItem('console_users');
      if (saved) {
        const parsed = JSON.parse(saved);
        setUsers(parsed);
        if (parsed.length > 0) setHoveredId(parsed[0].id);
      } else {
        localStorage.setItem('console_users', JSON.stringify(DEFAULT_USERS));
        setUsers(DEFAULT_USERS);
        setHoveredId(DEFAULT_USERS[0].id);
        if (Platform.OS === 'web' && (window as any).electronAPI) {
          (window as any).electronAPI.saveUsers(DEFAULT_USERS);
        }
      }
    };

    loadUsers();
    soundService.init();
  }, []);

  // ── Menú contextual de perfil ───────────────────────────────────────────
  const openProfileMenu = (userId: string) => {
    const place = (left: number, top: number) => {
      setMenu({ userId, mode: 'menu', index: 0, left, top });
    };
    const node = focusedCardRef.current;
    if (node && typeof node.getBoundingClientRect === 'function') {
      const r = node.getBoundingClientRect();
      place(r.right + 10, r.top + 30);
    } else if (node && typeof node.measureInWindow === 'function') {
      node.measureInWindow((x: number, y: number, w: number) => place(x + w + 10, y + 30));
    } else {
      place(window.innerWidth / 2 + 120, window.innerHeight / 2 - 80);
    }
  };

  const deleteUser = (userId: string) => {
    const idx = users.findIndex(u => u.id === userId);
    if (idx === -1) return;
    const removed = users[idx];
    if (automaticProfile() === userId) setAutomaticProfile(null);
    removePin(userId);
    const newList = users.filter(u => u.id !== userId);

    setUsers(newList);
    localStorage.setItem('console_users', JSON.stringify(newList));
    if (Platform.OS === 'web' && (window as any).electronAPI) {
      (window as any).electronAPI.saveUsers(newList).catch?.(console.error);
    }
    // Si era el último perfil usado, olvidarlo para que el splash de arranque
    // no intente leer un perfil que ya no existe.
    if (localStorage.getItem('console_last_user_id') === userId) {
      localStorage.removeItem('console_last_user_id');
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
    if (current.mode === 'menu') {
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

  // ── Background pulse (fallback) ─────────────────────────────────────────
  const bgPulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(bgPulse, { toValue: 1, duration: 4000, useNativeDriver: false }),
        Animated.timing(bgPulse, { toValue: 0, duration: 4000, useNativeDriver: false }),
      ])
    ).start();

    if (Platform.OS === 'web') {
      const savedBg = localStorage.getItem('home_background');
      if (savedBg) setHomeBg(savedBg);
    }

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
      if (!inputEnabledRef.current) return;
      if (selectedRef.current) return; // ya hay un perfil elegido: entrada bloqueada
      if (!(e as any).fromGamepad) setInputMode('keyboard');
      // Con el menú abierto, todo el input se redirige al menú.
      if (menu) {
        const optionCount = menu.mode === 'menu' ? 1 : 2;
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
        ['s', 'S', 'x', 'X', 'm', 'M'].includes(e.key) &&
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
        if (hoveredId !== 'power') { soundService.playNavigation(); setHoveredId('power'); }
      } else if (e.key === 'ArrowUp') {
        if (hoveredId === 'power') {
          soundService.playNavigation();
          setHoveredId(users.length > 0 ? users[0].id : 'add');
        }
      } else if (e.key === 'Enter') {
        soundService.playActivation();
        if (hoveredId === 'power') {
          setIsPowerMenuOpen(true);
        } else if (hoveredId === 'add') {
          const newUser: UserProfile = {
            id: Date.now().toString(),
            name: `Player ${users.length + 1}`,
            avatar: 'assets/images/userDefault.jpeg',
            color: '#FFCC00',
            settings: { autoPlayVideo: true, syncPreferences: DEFAULT_SYNC_PREFERENCES, language: 'en' },
          };
          const newList = [...users, newUser];
          setUsers(newList);
          localStorage.setItem('console_users', JSON.stringify(newList));
          if (Platform.OS === 'web' && (window as any).electronAPI) {
            (window as any).electronAPI.saveUsers(newList);
          }
          setHoveredId(newUser.id);
        } else {
          const user = users.find(u => u.id === hoveredId);
          if (user) handleSelect(user);
        }
      }
    };

    let wheelTimeout: ReturnType<typeof setTimeout> | null = null;
    const handleWheel = (e: WheelEvent) => {
      if (!inputEnabledRef.current) return;
      if (selectedRef.current) return;
      if (wheelTimeout || menu) return;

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
      const gp = navigator.getGamepads()[0];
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
  }, [hoveredId, users, menu]);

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
    if (!allowAutoLogin || !inputEnabled || !users.length || autoAttempted.current) return;
    autoAttempted.current = true;
    const target = automaticProfile();
    const user = users.find(u => u.id === target);
    if (user) handleSelect(user);
    else if (target) setAutomaticProfile(null);
  }, [allowAutoLogin, inputEnabled, users]);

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

  const bgInterpolate = bgPulse.interpolate({
    inputRange: [0, 1],
    outputRange: ['rgba(0,212,255,0.03)', 'rgba(0,212,255,0.08)'],
  });

  const totalItems = users.length + 1;
  const allIds = ['add', ...users.map(u => u.id)];
  const currentIndex = allIds.indexOf(hoveredId || 'add');
  const safeIndex = currentIndex === -1 ? 0 : currentIndex;
  const middleIndex = (totalItems - 1) / 2;

  useEffect(() => {
    Animated.spring(animatedIndex, {
      toValue: safeIndex,
      useNativeDriver: Platform.OS !== 'web',
      friction: 8,
      tension: 40,
    }).start();
  }, [safeIndex]);

  const translateX = animatedIndex.interpolate({
    inputRange: [-10, 100],
    outputRange: [(middleIndex - -10) * 204, (middleIndex - 100) * 204]
  });

  // Al elegir perfil, la fila sube lo justo para que el usuario quede en el
  // centro vertical real de la pantalla (compensa el bloque de título oculto).
  const translateY = centerShift.interpolate({
    inputRange: [0, 1],
    outputRange: [0, -(titleH / 2 + 20)],
  });

  if (challenge) {
    const { user, action } = challenge;
    return (
      <View style={styles.container}>
        <BackgroundVideo source={require('@/assets/video/waves_ajustes.mp4')} style={StyleSheet.absoluteFillObject}
          resizeMode={ResizeMode.COVER} shouldPlay isLooping muted />
        <View style={{ ...StyleSheet.absoluteFillObject, paddingHorizontal: '4%', paddingVertical: '3%', backgroundColor: 'rgba(10,10,16,0.34)' }}>
          <ProfilePinScreen id={user.id} user={user} action={action} onCancel={() => setChallenge(null)}
            onDone={() => {
              setChallenge(null);
              if (action === 'delete') deleteUser(user.id);
              else finishSelection(user);
            }} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container} pointerEvents={inputEnabled ? 'auto' : 'none'}>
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

      {/* CLOCK */}
      <Animated.View style={[styles.topRight, { opacity: othersOpacity }]}>
        <Text style={styles.timeText}>{time}</Text>
      </Animated.View>

      {/* TITLE */}
      <Animated.View
        style={[styles.titleArea, { opacity: othersOpacity }]}
        onLayout={(e) => setTitleH(e.nativeEvent.layout.height)}
      >
        <Text style={styles.title}>{t('userSelect.title')}</Text>
        <Text style={styles.subtitle}>{t('userSelect.subtitle')}</Text>
      </Animated.View>

      {/* USER CARDS */}
      <Animated.View style={[styles.cardsRow, { transform: [{ translateX }, { translateY }] }]}>

        {/* ADD USER */}
        <Animated.View style={{
          opacity: Animated.multiply(
            animatedIndex.interpolate({
              inputRange: [-2, -1, 0, 1, 2],
              outputRange: [0.1, 0.4, 1, 0.4, 0.1],
              extrapolate: 'clamp'
            }),
            othersOpacity
          )
        }}>
          <TouchableOpacity
            activeOpacity={0.8}
            style={styles.cardWrapper}
            onPress={() => { }}
          >
            <View style={[styles.card, hoveredId === 'add' && styles.cardFocused]}>
              <View style={styles.addIconCircle}>
                <Ionicons name="add" size={40} color="#FFF" />
              </View>
            </View>
            <Text style={styles.userName}>{t('userSelect.addUser')}</Text>
          </TouchableOpacity>
        </Animated.View>

        {/* USERS */}
        {users.map((user, idx) => {
          const isFocused = hoveredId === user.id;
          const itemIndex = idx + 1;
          const isSelected = selectedId === user.id;
          const baseOpacity = animatedIndex.interpolate({
            inputRange: [itemIndex - 2, itemIndex - 1, itemIndex, itemIndex + 1, itemIndex + 2],
            outputRange: [0.1, 0.4, 1, 0.4, 0.1],
            extrapolate: 'clamp'
          });
          return (
            <Animated.View key={user.id} style={{
              opacity: isSelected ? baseOpacity : Animated.multiply(baseOpacity, othersOpacity)
            }}>
              <TouchableOpacity
                ref={isFocused ? focusedCardRef : undefined}
                activeOpacity={0.8}
                style={styles.cardWrapper}
                onPress={() => handleSelect(user)}
                onLongPress={() => { if (isFocused && !selectedRef.current) openProfileMenu(user.id); }}
              >
                {/* ¡Toda la magia ocurre aquí dentro de manera limpia! */}
                <View style={{ width: 205, height: 205, alignItems: 'center', justifyContent: 'center' }}>
                  {/* Anillos que se expanden: solo CSS, así siguen fluidos aunque Home esté bloqueando el hilo de JS. */}
                  {isSelected && Platform.OS === 'web' && (
                    <>
                      <div style={{
                        position: 'absolute', inset: 0, margin: 'auto', width: 180, height: 180,
                        borderRadius: '50%', border: '2px solid rgba(255,255,255,0.55)',
                        pointerEvents: 'none', animation: 'wps5UserRing 2.4s ease-out infinite',
                      }} />
                      <div style={{
                        position: 'absolute', inset: 0, margin: 'auto', width: 180, height: 180,
                        borderRadius: '50%', border: '2px solid rgba(255,255,255,0.55)',
                        pointerEvents: 'none', animation: 'wps5UserRing 2.4s ease-out 1.2s infinite',
                      }} />
                    </>
                  )}
                  <div style={isSelected && Platform.OS === 'web'
                    ? { display: 'flex', animation: 'wps5UserPulse 1.8s ease-in-out infinite' }
                    : { display: 'flex' }}>
                    <RadarFocusWrapper id={user.id} isFocused={isFocused} size={205} innerSize={isFocused ? 180 : 160}>
                      <View style={[styles.card, isFocused && styles.cardFocused]}>
                        <Image
                          source={{ uri: (user.settings?.useSteamAvatar && user.steamAvatarUrl) ? user.steamAvatarUrl : ((user as any).avatarBase64 || user.avatar) }}
                          style={styles.avatarImg}
                        />
                      </View>
                    </RadarFocusWrapper>
                  </div>
                </View>
                <Text style={[styles.userName, isFocused && styles.userNameFocused]}>
                  {user.name}
                </Text>
              </TouchableOpacity>
            </Animated.View>
          );
        })}
      </Animated.View>

      {/* POWER BUTTON */}
      <Animated.View
        style={[styles.powerWrapper, { opacity: othersOpacity }]}
        pointerEvents={selectedId ? 'none' : 'auto'}
      >
        <TouchableOpacity
          style={[styles.powerButton, hoveredId === 'power' && styles.powerButtonFocused]}
          activeOpacity={0.7}
          onPress={() => setIsPowerMenuOpen(true)}
        >
          <Ionicons name="power" size={35} color={hoveredId === 'power' ? '#000000ff' : '#FFF'} />
        </TouchableOpacity>
      </Animated.View>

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
      {menu && (
        <>
          <TouchableOpacity
            activeOpacity={1}
            style={styles.menuBackdrop}
            onPress={() => setMenu(null)}
          />
          <View style={{ position: 'absolute', left: menu.left, top: menu.top, zIndex: 9999 }}>
            <ProfileContextMenu
              mode={menu.mode}
              focusedIndex={menu.index}
              userName={users.find(u => u.id === menu.userId)?.name ?? ''}
              onPressItem={(i) => runMenuAction(menu, i)}
            />
          </View>
        </>
      )}
    </View>
  );
}

const { width } = Dimensions.get('window');

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  customBg: {
    ...StyleSheet.absoluteFillObject,
    opacity: 1,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  topRight: {
    position: 'absolute',
    top: 40,
    right: 60,
  },
  timeText: {
    color: '#FFF',
    fontSize: 22,
    fontFamily: 'SSTLight',
    fontWeight: '300',
    letterSpacing: 1,
  },
  titleArea: {
    alignItems: 'center',
    marginBottom: 80,
    marginTop: -40,
  },
  title: {
    color: '#FFF',
    fontSize: 48,
    fontFamily: 'SSTLight',
    fontWeight: '300',
    letterSpacing: 2,
    marginBottom: 10,
  },
  subtitle: {
    color: '#c0c0c0ff',
    fontSize: 23,
    fontFamily: 'SSTLight',
    fontWeight: '300',
    letterSpacing: 0.5,
  },
  cardsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 50,
  },
  cardWrapper: {
    alignItems: 'center',
    width: 194,
    height: 280,
    justifyContent: 'center',
  },
  // Outer container that holds the canvas + circle (no overflow clip here)
  avatarStack: {
    width: 164,
    height: 164,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  card: {
    width: 160,
    height: 160,
    borderRadius: 80,        // 50% via number
    backgroundColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    borderWidth: 0,          // border removed — radar canvas handles it
    zIndex: 1,
  },
  cardFocused: {
    width: 180,
    height: 180,
    borderRadius: 90,
    boxShadow: '0px 0px 20px rgba(0, 0, 0, 0.4)',
    elevation: 10,
  },
  avatarImg: {
    width: '100%',
    height: '100%',
  },
  addIconCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
  },
  userName: {
    color: '#AAA',
    fontSize: 18,
    fontFamily: 'SSTRg',
    fontWeight: '400',
    textAlign: 'center',
    marginTop: 15,
  },
  userNameFocused: {
    color: '#FFF',
    fontWeight: '400',
    //fontStyle: 'italic',
  },
  optionsHint: {
    position: 'absolute',
    bottom: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  powerWrapper: {
    position: 'absolute',
    bottom: 50,
    alignSelf: 'center',
  },
  powerButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.1)',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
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
  bottomRightHint: {
    position: 'absolute',
    bottom: 40,
    right: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
});