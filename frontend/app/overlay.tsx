import { ActionPanel, OpenPanelIcon, useControlBar } from '@/components/ControlPanel';
import React, { useEffect, useCallback, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import RadarFocusWrapper from '@/components/RadarFocusWrapper';
import PSIcon from '@/components/PSIcon';
import { PSIcons } from '@/constants/psIcons';
import { soundService } from '@/services/soundService';
import { useTranslation } from '@/contexts/LanguageContext';
import { useGamepadInput } from '@/hooks/useGamepadInput';
import MusicExpandedCard from '@/components/MusicExpandedCard';
import FriendsExpandedCard from '@/components/FriendsExpandedCard';
import NotificationsExpandedCard from '@/components/NotificationsExpandedCard';
import { AccessoryStatus } from '@/components/AccessoryStatus';
import SoundExpandedCard from '@/components/SoundExpandedCard';
import DownloadsExpandedCard from '@/components/DownloadsExpandedCard';
import ConsoleNotificationsHost from '@/components/ConsoleNotificationsHost';
import { useConsoleNotifications } from '@/hooks/useConsoleNotifications';

import OverlayCards from '@/components/OverlayCards';
import type { TrophyGameRef } from '@/services/gameTrophiesService';

interface ActiveGameInfo extends TrophyGameRef {
    title: string;
    image?: string | null;
    backdrop?: string | null;
    steamCover?: string | null;
    installDir?: string | null;
    pauseOnOverlay?: boolean;
    source?: 'steam' | 'epic' | 'native';
}

type GameMenuAction = 'resume' | 'home' | 'pause' | 'close';
const POPUP_ACTIONS: GameMenuAction[] = ['resume', 'home', 'pause', 'close'];

// ── Nav items that mirror FloatingSystemNav exactly ──────────────────────────
// Index 0 = Home, Index 1 = Game icon (switcher slot), Index 2..N = rest
const NAV_ICON_ITEMS: Array<{ icon: keyof typeof Ionicons.glyphMap; labelKey: string }> = [
    { icon: 'home', labelKey: 'nav.home' },
    // index 1 → replaced by active-game icon (GAME_ICON_INDEX)
    { icon: 'notifications', labelKey: 'nav.notifications' },
    { icon: 'people', labelKey: 'nav.gameBase' },
    { icon: 'musical-notes', labelKey: 'nav.music' },
    { icon: 'download', labelKey: 'nav.downloads' },
    { icon: 'volume-high', labelKey: 'nav.sound' },
    { icon: 'mic', labelKey: 'nav.mic' },
    { icon: 'game-controller', labelKey: 'nav.accessories' },
    { icon: 'person-circle', labelKey: 'nav.profile' },
    { icon: 'power', labelKey: 'nav.power' },
];

// Total number of items in the nav (home + game-icon + 9 others)
const NAV_TOTAL = NAV_ICON_ITEMS.length + 1;
const GAME_ICON_INDEX = 1; // position of the game thumbnail in the nav

export default function OverlayScreen() {
    const { t } = useTranslation();
    const [activeGame, setActiveGame] = useState<ActiveGameInfo | null>(null);
    const [pauseFailed, setPauseFailed] = useState(false);
    const [isBusy, setIsBusy] = useState(false);
    const [gameMenuOpen, setGameMenuOpen] = useState(false);
    const [confirmingClose, setConfirmingClose] = useState(false);
    const [focusedNavIndex, setFocusedNavIndex] = useState(GAME_ICON_INDEX);
    const [windowVisible, setWindowVisible] = useState(false);
    const [minimized, setMinimized] = useState(false);
    const root = React.useRef<HTMLDivElement>(null);
    const [cardsFocused, setCardsFocused] = useState(false);
    const [focusedPopupIndex, setFocusedPopupIndex] = useState(0);
    const [isMusicOpen, setIsMusicOpen] = useState(false);
    const [isFriendsOpen, setIsFriendsOpen] = useState(false);
    const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
    const bar = useControlBar();
    const [accessoriesOpen, setAccessoriesOpen] = useState(false);
    const [isSoundOpen, setIsSoundOpen] = useState(false);
    const [isDownloadsOpen, setIsDownloadsOpen] = useState(false);

    // Notificaciones estilo consola mientras se juega: amigo jugando,
    // descarga completada, juego actualizado, logro desbloqueado.
    useConsoleNotifications({
        activeAppId: activeGame?.id ?? null,
        watchAchievementsEnabled: true,
    });

    useGamepadInput({
        onInputModeChange: () => { },
        onGamepadChange: () => { },
        onConnected: () => { },
    });

    const refreshActiveGame = useCallback(async () => {
        if (Platform.OS !== 'web' || !(window as any).electronAPI?.getActiveGameInfo) return;
        try {
            const info = await (window as any).electronAPI.getActiveGameInfo();
            if (!info) setCardsFocused(false);
            setActiveGame(info ? { ...info, image: info.image || info.steamCover || info.backdrop } : null);
        } catch {
            setCardsFocused(false);
            setActiveGame(null);
        }
    }, []);

    useEffect(() => {
        const api = (window as any).electronAPI;
        const layer = root.current!;
        let animation: Animation | undefined;
        let disposed = false;
        let prepared = false;
        const show = () => {
            setWindowVisible(true);
            setMinimized(false);
            setCardsFocused(false);
            setPauseFailed(false);
            setGameMenuOpen(false);
            setConfirmingClose(false);
            setFocusedNavIndex(GAME_ICON_INDEX);
            setIsMusicOpen(false);
            setIsFriendsOpen(false);
            setIsNotificationsOpen(false);
            setIsDownloadsOpen(false);
            setIsSoundOpen(false);
            setAccessoriesOpen(false);
            if (!prepared) refreshActiveGame();
            prepared = false;
            animation?.cancel();
            layer.style.opacity = '1';
            if (!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
                animation = layer.animate?.([
                    { opacity: 0, transform: 'translateY(26px)' },
                    { opacity: 1, transform: 'translateY(0)' },
                ], { duration: 260, easing: 'cubic-bezier(.2,.75,.25,1)' });
            }
        };
        const onVisibilityChange = () => {
            if (!document.hidden) return;
            animation?.cancel();
            layer.style.opacity = '0';
            setWindowVisible(false);
            setCardsFocused(false);
        };
        document.addEventListener('visibilitychange', onVisibilityChange);
        const offFailure = api?.onOverlayPauseFailed?.(() => {
            setPauseFailed(true);
            refreshActiveGame();
        });
        const offMinimized = api?.onGameMinimized?.(() => setMinimized(true));
        const unsubscribe = api?.onOverlayShown?.(show);
        if (api?.overlayReady) {
            refreshActiveGame().then(() => {
                if (disposed) return;
                prepared = true;
                api.overlayReady();
            });
        } else show();
        return () => {
            disposed = true;
            animation?.cancel();
            document.removeEventListener('visibilitychange', onVisibilityChange);
            offMinimized?.();
            unsubscribe?.();
            offFailure?.();
        };
    }, [refreshActiveGame]);

    // ── Actions ────────────────────────────────────────────────────────────
    const hideOverlay = useCallback(() => {
        soundService.playBack?.();
        if (Platform.OS === 'web' && (window as any).electronAPI?.hideOverlay) {
            (window as any).electronAPI.hideOverlay();
        }
    }, []);

    const handleCloseMusic = useCallback(() => {
        soundService.playBack?.();
        setIsMusicOpen(false);
    }, []);

    const handleCloseFriends = useCallback(() => {
        soundService.playBack?.();
        setIsFriendsOpen(false);
    }, []);

    const handleCloseNotifications = useCallback(() => {
        soundService.playBack?.();
        setIsNotificationsOpen(false);
    }, []);

    const handleCloseDownloads = useCallback(() => {
        soundService.playBack?.();
        setIsDownloadsOpen(false);
    }, []);

    // Activa (o alterna) la card expandida correspondiente al índice de nav
    // dado, cerrando cualquier otra card abierta — mismo comportamiento que
    // FloatingSystemNav.handlePressItem para notificaciones/amigos/música/descargas.
    const handleNavIconActivate = useCallback((navIdx: number) => {
        setIsSoundOpen(navIdx === 6);
        setAccessoriesOpen(navIdx === 8);
        if (navIdx === 6 || navIdx === 8) {
            setIsNotificationsOpen(false);
            setIsMusicOpen(false);
            setIsFriendsOpen(false);
            setIsDownloadsOpen(false);
            soundService.playActivation?.();
            return;
        }
        if (navIdx === 2) { // Notificaciones
            if (isFriendsOpen) setIsFriendsOpen(false);
            if (isMusicOpen) setIsMusicOpen(false);
            if (isDownloadsOpen) setIsDownloadsOpen(false);
            if (!isNotificationsOpen) {
                setIsNotificationsOpen(true);
                soundService.playActivation?.();
            } else {
                soundService.playNavigation();
            }
            return;
        }
        if (navIdx === 3) { // Game Base / Amigos
            if (isNotificationsOpen) setIsNotificationsOpen(false);
            if (isMusicOpen) setIsMusicOpen(false);
            if (isDownloadsOpen) setIsDownloadsOpen(false);
            if (!isFriendsOpen) {
                setIsFriendsOpen(true);
                soundService.playActivation?.();
            } else {
                soundService.playNavigation();
            }
            return;
        }
        if (navIdx === 4) { // Música
            if (isNotificationsOpen) setIsNotificationsOpen(false);
            if (isFriendsOpen) setIsFriendsOpen(false);
            if (isDownloadsOpen) setIsDownloadsOpen(false);
            if (!isMusicOpen) {
                soundService.playActivation?.();
                setIsMusicOpen(true);
            } else {
                soundService.playNavigation();
            }
            return;
        }
        if (navIdx === 5) { // Descargas
            if (isNotificationsOpen) setIsNotificationsOpen(false);
            if (isFriendsOpen) setIsFriendsOpen(false);
            if (isMusicOpen) setIsMusicOpen(false);
            if (!isDownloadsOpen) {
                setIsDownloadsOpen(true);
                soundService.playActivation?.();
            } else {
                soundService.playNavigation();
            }
            return;
        }
    }, [isFriendsOpen, isNotificationsOpen, isMusicOpen, isDownloadsOpen]);

    const handleReturnHome = useCallback(async () => {
        if (isBusy) return;
        setIsBusy(true);
        soundService.playActivation?.();
        try {
            await (window as any).electronAPI?.returnToHome?.();
        } finally {
            setIsBusy(false);
            setGameMenuOpen(false);
            setConfirmingClose(false);
        }
    }, [isBusy]);

    const handleCloseGame = useCallback(async () => {
        if (!activeGame) return;
        setIsBusy(true);
        soundService.playActivation?.();
        try {
            const result = await (window as any).electronAPI?.closeCurrentGame?.(
                activeGame.installDir ?? activeGame.id
            );
            if (result?.success) {
                hideOverlay();
            }
        } finally {
            setIsBusy(false);
            setConfirmingClose(false);
            setGameMenuOpen(false);
        }
    }, [activeGame, hideOverlay]);

    const handleGameIconPress = useCallback(() => {
        soundService.playActivation?.();
        setConfirmingClose(false);
        setFocusedPopupIndex(0);
        setFocusedNavIndex(GAME_ICON_INDEX);
        setGameMenuOpen(prev => !prev);
    }, []);

    const handleMenuAction = useCallback((action: GameMenuAction) => {
        if (isBusy) return;
        if (action === 'resume') {
            setGameMenuOpen(false);
            if (activeGame) void (window as any).electronAPI?.resumeGame?.();
            else hideOverlay();
        } else if (action === 'pause') {
            if (!activeGame) return;
            setConfirmingClose(false);
            setPauseFailed(false);
            void (window as any).electronAPI?.setOverlayPause?.(!activeGame?.pauseOnOverlay).then(refreshActiveGame);
        } else if (action === 'home') {
            void handleReturnHome();
        } else if (confirmingClose) {
            void handleCloseGame();
        } else {
            soundService.playNavigation();
            setFocusedPopupIndex(POPUP_ACTIONS.indexOf('close'));
            setConfirmingClose(true);
        }
    }, [isBusy, confirmingClose, activeGame, refreshActiveGame, hideOverlay, handleReturnHome, handleCloseGame]);

    // ── Keyboard / gamepad navigation ──────────────────────────────────────
    useEffect(() => {
        if (Platform.OS !== 'web') return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (!document.hasFocus() || (e.repeat && ['Enter', ' ', 'Escape'].includes(e.key))) return;
            if (['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'Enter', ' ', 'Escape'].includes(e.key)) {
                e.preventDefault();
            }

            // Sound sliders consume Left/Right themselves.
            if (isSoundOpen || accessoriesOpen) return;
            const isExpandedCardOpen = isMusicOpen || isFriendsOpen || isNotificationsOpen || isDownloadsOpen;
            if (isExpandedCardOpen) {
                if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                    // Izquierda/derecha cierra la card abierta y devuelve el
                    // foco a la barra de navegación (igual que hacía música).
                    soundService.playBack?.();
                    if (isMusicOpen) setIsMusicOpen(false);
                    if (isFriendsOpen) setIsFriendsOpen(false);
                    if (isNotificationsOpen) setIsNotificationsOpen(false);
                    if (isDownloadsOpen) setIsDownloadsOpen(false);
                } else if (['Escape', 'b', 'B'].includes(e.key)) {
                    // Deja que la card expandida maneje esto y llame a su onClose
                    return;
                } else {
                    // Deja que la card expandida maneje Up/Down/Enter/etc.
                    return;
                }
            }

            if (cardsFocused) return;
            if (!gameMenuOpen && activeGame && e.key === 'ArrowUp') {
                soundService.playNavigation();
                setCardsFocused(true);
                return;
            }

            // Escape / Circle — close popup or hide overlay
            if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
                if (gameMenuOpen) {
                    soundService.playBack?.();
                    setGameMenuOpen(false);
                    setConfirmingClose(false);
                } else {
                    hideOverlay();
                }
                return;
            }

            // When popup is open: ArrowUp/Down navigate menu items; Enter confirms
            if (gameMenuOpen) {
                // Any left/right closes the popup and navigates the nav bar instead
                if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                    soundService.playBack?.();
                    setGameMenuOpen(false);
                    setConfirmingClose(false);
                    setFocusedNavIndex((prev: number) =>
                        e.key === 'ArrowLeft'
                            ? Math.max(0, prev - 1)
                            : Math.min(NAV_TOTAL - 1, prev + 1)
                    );
                } else if (e.key === 'ArrowUp') {
                    soundService.playNavigation();
                    setFocusedPopupIndex(prev => Math.max(0, prev - 1));
                    setConfirmingClose(false);
                } else if (e.key === 'ArrowDown') {
                    soundService.playNavigation();
                    setFocusedPopupIndex(prev => Math.min(POPUP_ACTIONS.length - 1, prev + 1));
                    setConfirmingClose(false);
                } else if (e.key === 'Enter' || e.key === ' ') {
                    handleMenuAction(POPUP_ACTIONS[focusedPopupIndex]);
                }
                return;
            }

            // Navigate the nav bar left / right
            if (e.key === 'ArrowLeft') {
                soundService.playNavigation();
                setFocusedNavIndex((prev: number) => Math.max(0, prev - 1));
            } else if (e.key === 'ArrowRight') {
                soundService.playNavigation();
                setFocusedNavIndex((prev: number) => Math.min(NAV_TOTAL - 1, prev + 1));
            } else if (e.key === 'Enter' || e.key === ' ') {
                // Activate the focused nav item
                if (focusedNavIndex === 0) {
                    void handleReturnHome();
                } else if (focusedNavIndex === GAME_ICON_INDEX) {
                    handleGameIconPress();
                } else if ([2, 3, 4, 5, 6, 8].includes(focusedNavIndex)) {
                    handleNavIconActivate(focusedNavIndex);
                }
                // Other items are visual-only in the overlay context
            }
        };

        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [
        gameMenuOpen,
        cardsFocused,
        activeGame,
        hideOverlay,
        focusedNavIndex,
        focusedPopupIndex,
        isMusicOpen,
        isFriendsOpen,
        isNotificationsOpen,
        isDownloadsOpen,
        accessoriesOpen, isSoundOpen,
        handleGameIconPress,
        handleMenuAction,
        handleNavIconActivate,
        handleReturnHome,
    ]);

    // ── Transparent background ─────────────────────────────────────────────
    useEffect(() => {
        if (Platform.OS === 'web') {
            document.documentElement.style.backgroundColor = 'transparent';
            document.documentElement.style.background = 'transparent';
            document.body.style.backgroundColor = 'transparent';
            document.body.style.background = 'transparent';
            const root = document.getElementById('root');
            if (root) {
                root.style.backgroundColor = 'transparent';
                root.style.background = 'transparent';
            }
        }
    }, []);

    // ── Render ─────────────────────────────────────────────────────────────
    return (
        <div ref={root} style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', opacity: 0 }}>
            <style>{`
                .overlay-cover { width: 52px; height: 52px; border-radius: 8px; overflow: hidden;
                    position: relative; display: grid; place-items: center; background: #202737;
                    color: white; font: 20px SSTBold,sans-serif; transition: transform 160ms ease; }
                .overlay-cover.selected { outline: 2px solid #ffffffce; outline-offset: 3px; transform: scale(1.06) }
                .overlay-cover img { width: 100%; height: 100%; object-fit: cover }
                .overlay-backdrop { position:absolute; inset:0; overflow:hidden; background:#151b28;
                    animation: overlayBackdrop 180ms ease-out }
                .overlay-backdrop img { width:100%; height:100%; object-fit:cover; filter:blur(12px) brightness(.65); transform:scale(1.06) }
                @keyframes overlayBackdrop { from { opacity:0 } to { opacity:1 } }
                @media (prefers-reduced-motion: reduce) {
                    .overlay-cover { transition:none }
                    .overlay-backdrop { animation:none }
                }
            `}</style>
            {minimized && <div className="overlay-backdrop">
                {(activeGame?.backdrop || activeGame?.image) && (
                    <img src={activeGame.backdrop || activeGame.image || undefined} alt=""
                        onError={event => {
                            if (activeGame.image && event.currentTarget.getAttribute('src') !== activeGame.image) {
                                event.currentTarget.src = activeGame.image;
                            } else event.currentTarget.hidden = true;
                        }} />
                )}
            </div>}
            {/* Bottom gradient identical to FloatingSystemNav */}
            {Platform.OS === 'web' && (
                <div
                    style={{
                        position: 'absolute',
                        inset: 0,
                        background:
                            'linear-gradient(to top, rgba(0,0,0,1) 10%, rgba(0,0,0,0.55) 50%, rgba(0,0,0,0.15) 100%)',
                        pointerEvents: 'none',
                    }}
                />
            )}

            {Platform.OS === 'web' && windowVisible && activeGame && !gameMenuOpen && !isMusicOpen && !isFriendsOpen
                && !isNotificationsOpen && !accessoriesOpen && !isSoundOpen && !isDownloadsOpen && (
                <OverlayCards game={activeGame} focused={cardsFocused} onFocusChange={setCardsFocused} />
            )}

            <ActionPanel open={gameMenuOpen} index={GAME_ICON_INDEX}
                title={activeGame?.title ?? t('overlay.unknownGame')}
                onClose={() => {
                    soundService.playBack?.();
                    setGameMenuOpen(false);
                    setConfirmingClose(false);
                }}
                actions={POPUP_ACTIONS} focus={focusedPopupIndex} onSelect={handleMenuAction}
                onFocus={index => {
                    if (index !== focusedPopupIndex) setConfirmingClose(false);
                    setFocusedPopupIndex(index);
                }}
                items={{
                    resume: { icon: 'play', label: t('overlay.resume'), disabled: isBusy },
                    home: { icon: 'home', label: t('overlay.backToHome'), disabled: isBusy },
                    pause: {
                        icon: activeGame?.pauseOnOverlay ? 'checkbox' : 'square-outline',
                        label: t('overlay.pauseGame'), disabled: isBusy || !activeGame,
                        description: t(pauseFailed ? 'overlay.pauseFailed' : 'overlay.offlineOnly'),
                    },
                    close: {
                        icon: 'close-circle-outline', danger: true, disabled: isBusy || !activeGame,
                        label: t(confirmingClose ? 'overlay.confirmClose' : 'overlay.close'),
                    },
                }}
            />

            <MusicExpandedCard isOpen={isMusicOpen} onClose={handleCloseMusic} />
            <FriendsExpandedCard isOpen={isFriendsOpen} onClose={handleCloseFriends} />
            <NotificationsExpandedCard
                isOpen={isNotificationsOpen}
                onClose={handleCloseNotifications}
            />
            <AccessoryStatus open={accessoriesOpen} onClose={() => setAccessoriesOpen(false)} />
            <SoundExpandedCard isOpen={isSoundOpen} onClose={() => setIsSoundOpen(false)} />
            <DownloadsExpandedCard isOpen={isDownloadsOpen} onClose={handleCloseDownloads} />

            {/* Notificaciones estilo consola (esquina superior del overlay) */}
            <ConsoleNotificationsHost />

            {/* The nav bar — matches FloatingSystemNav exactly */}
            <View style={[styles.menuContainer, { bottom: bar.bottom }]}>
                <BlurView intensity={0} tint="dark" style={[styles.pillContainer, bar.bar]}>
                    {/* Home button — index 0 */}
                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.iconButton, bar.button]}
                        onPress={() => void handleReturnHome()}
                    >
                        {!cardsFocused && focusedNavIndex === 0 ? (
                            <RadarFocusWrapper id="overlay-home" isFocused size={58} innerSize={0}>
                                <Ionicons
                                    name="home"
                                    size={24}
                                    color="#000"
                                    style={styles.iconFocusedBg as any}
                                />
                            </RadarFocusWrapper>
                        ) : (
                            <View style={styles.iconWrapper}>
                                <Ionicons name="home" size={24} color="rgba(255,255,255,1)" />
                            </View>
                        )}
                        {!cardsFocused && focusedNavIndex === 0 && (
                            <View style={styles.tooltip}>
                                <Text style={styles.tooltipText}>{t('overlay.backToHome')}</Text>
                            </View>
                        )}
                    </TouchableOpacity>

                    {/* ── SWITCHER SLOT: active game icon — index 1 ── */}
                    <TouchableOpacity
                        activeOpacity={0.7}
                        style={[styles.iconButton, bar.button]}
                        onPress={() => { setCardsFocused(false); handleGameIconPress(); }}
                    >
                        <div className={gameMenuOpen || (!cardsFocused && focusedNavIndex === GAME_ICON_INDEX)
                            ? 'overlay-cover selected' : 'overlay-cover'}>
                            {activeGame?.image ? (
                                <img key={activeGame.image} src={activeGame.image} alt={activeGame.title}
                                    onError={() => setActiveGame(game => {
                                        if (!game || game.image !== activeGame.image) return game;
                                        const next = game.image === game.backdrop ? null :
                                            game.image === game.steamCover ? game.backdrop : game.steamCover || game.backdrop;
                                        return { ...game, image: next === game.image ? null : next };
                                    })} />
                            ) : activeGame?.title?.slice(0, 2).toUpperCase() || <Ionicons name="game-controller" size={24} color="#fff" />}
                        </div>
                        {gameMenuOpen && <View style={{ position: "absolute", bottom: -3, width: 5, height: 5, borderRadius: 3, backgroundColor: "#fff" }} />}
                        {!gameMenuOpen && !cardsFocused && focusedNavIndex === GAME_ICON_INDEX && <View style={styles.tooltip}>
                            <Text style={styles.tooltipText} numberOfLines={1}>
                                {activeGame?.title ?? t('overlay.unknownGame')}
                            </Text>
                        </View>}
                    </TouchableOpacity>

                    {/* Remaining nav items — notificaciones(2), amigos(3), música(4) y
                        descargas(5) abren su card expandida; el resto siguen siendo
                        solo visuales en el overlay, respondiendo al anillo de foco */}
                    {NAV_ICON_ITEMS.slice(1).map((item, i) => {
                        const navIdx = i + 2; // home=0, game=1, rest start at 2
                        const isFocused = !cardsFocused && focusedNavIndex === navIdx;
                        // Muestra el anillo de foco también si la card correspondiente está abierta
                        const isPanelOpen = (navIdx === 2 && isNotificationsOpen)
                            || (navIdx === 3 && isFriendsOpen)
                            || (navIdx === 4 && isMusicOpen)
                            || (navIdx === 5 && isDownloadsOpen)
                            || (navIdx === 6 && isSoundOpen)
                            || (navIdx === 8 && accessoriesOpen);
                        return (
                            <TouchableOpacity
                                key={i}
                                activeOpacity={0.7}
                                style={[styles.iconButton, bar.button]}
                                onPress={() => {
                                    setCardsFocused(false);
                                    setFocusedNavIndex(navIdx);
                                    if ([2, 3, 4, 5, 6, 8].includes(navIdx)) {
                                        handleNavIconActivate(navIdx);
                                    }
                                }}
                            >
                                {isPanelOpen ? (
                                    <OpenPanelIcon icon={item.icon} />
                                ) : isFocused ? (
                                    <RadarFocusWrapper id={`overlay-nav-${navIdx}`} isFocused size={58} innerSize={0}>
                                        <Ionicons
                                            name={item.icon}
                                            size={24}
                                            color="#000"
                                            style={styles.iconFocusedBg as any}
                                        />
                                    </RadarFocusWrapper>
                                ) : (
                                    <View style={styles.iconWrapper}>
                                        <Ionicons name={item.icon} size={24} color="rgba(255,255,255,1)" />
                                    </View>
                                )}
                            </TouchableOpacity>
                        );
                    })}
                </BlurView>

                {/* PS hints */}
                <View style={styles.hintsRow}>
                    <View style={styles.hintItem}>
                        {activeGame && <PSIcon char={cardsFocused ? PSIcons.dpadDown : PSIcons.dpadUp} size={14} color="rgba(255,255,255,0.7)" />}
                        <PSIcon char={PSIcons.dpadLeft} size={14} color="rgba(255,255,255,0.7)" />
                        <PSIcon char={PSIcons.dpadRight} size={14} color="rgba(255,255,255,0.7)" />
                        <Text style={styles.hintText}>{t('common.navigate')}</Text>
                    </View>
                    <View style={styles.hintItem}>
                        <PSIcon char={PSIcons.cross} size={14} color="rgba(255,255,255,0.7)" />
                        <Text style={styles.hintText}>{t('common.select')}</Text>
                    </View>
                    <View style={styles.hintItem}>
                        <PSIcon char={PSIcons.circle} size={14} color="rgba(255,255,255,0.7)" />
                        <Text style={styles.hintText}>{t(cardsFocused ? 'common.back' : 'overlay.resume')}</Text>
                    </View>
                </View>
            </View>
        </div>
    );
}

const styles = StyleSheet.create({
    // ── Nav bar ──
    menuContainer: {
        position: 'absolute',
        alignSelf: 'center',
        alignItems: 'center',
        justifyContent: 'center',
        width: '100%',
    },
    pillContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 8,
        paddingVertical: 8,
        overflow: 'visible',
    } as any,
    iconButton: {
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
    },
    iconWrapper: {
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: 'transparent',
    },
    tooltip: {
        position: 'absolute',
        top: -34,
        backgroundColor: 'rgba(0,0,0,0)',
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
        zIndex: 100,
        minWidth: 80,
        alignItems: 'center',
        pointerEvents: 'none',
    } as any,
    tooltipText: {
        color: '#FFF',
        fontSize: 13,
        fontFamily: 'SSTMedium',
        letterSpacing: 0.5,
        whiteSpace: 'nowrap',
    } as any,
    iconFocusedBg: {
        backgroundColor: '#FFF',
        width: 40,
        height: 40,
        borderRadius: 29,
        padding: 7,
        paddingLeft: 8,
    },
    // ── Hints row ──
    hintsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 20,
        marginTop: 8,
    },
    hintItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    hintText: {
        color: 'rgba(255,255,255,0.6)',
        fontSize: 12,
        fontFamily: 'SSTMedium',
    },
});
