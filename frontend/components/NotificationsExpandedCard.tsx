import { ControlPanel, PanelFocus, panelRow, panelHeader, panelTitle } from './ControlPanel';
import { useTravel } from './FocusMotion';
import React, { useEffect, useMemo, useState } from 'react';
import {
    View,
    Text,
    StyleSheet,
    TouchableOpacity,
    ScrollView,
    Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import PSIcon from './PSIcon';
import { PSIcons } from '@/constants/psIcons';
import { soundService } from '@/services/soundService';
import { toastService, ToastHistoryItem } from '@/services/toastService';
import {
    acceptFriendRequestTracked,
    checkFriendUpdatesNow,
    isFriendRequestHandled,
    rejectFriendRequestTracked,
    subscribeFriendUpdates,
} from '@/services/onlineFriendWatcher';
import { useTranslation } from '@/contexts/LanguageContext';

export interface AppNotification {
    id: string;
    appName: string;
    appIcon?: any;
    appCoverImage?: any;
    title: string;
    message: string;
    time: string;
    unread?: boolean;
    isWarning?: boolean;
    /** Acción de solicitud de amistad (aceptar/rechazar desde la card). */
    friendRequestAction?: {
        requestId: string;
        username: string;
        displayName: string;
    };
}

interface NotificationsExpandedCardProps {
    isOpen: boolean;
    onClose: () => void;
    notifications?: AppNotification[];
    onOpenNotification?: (notification: AppNotification) => void;
}

const DEFAULT_NOTIFICATIONS: AppNotification[] = [
    // {
    //     id: 'n1',
    //     appName: 'Until Dawn™',
    //     title: 'Until Dawn™',
    //     message: 'No se pudieron sincronizar tus datos guardados debido a un error de conexión.',
    //     time: '1 min',
    //     unread: true,
    //     isWarning: true,
    // },
    // {
    //     id: 'n2',
    //     appName: 'Trofeos',
    //     title: 'Castigador',
    //     message: '¡Ganaste un trofeo!',
    //     time: '2 h',
    //     unread: true,
    // },
];

const SOURCE_LABELS: Record<string, string> = {
    steam: 'Steam',
    epic: 'Epic Games',
    system: 'WPS5',
    friends: 'Amigos',
    trophies: 'Trofeos',
};

function formatRelativeTime(timestamp: number): string {
    const diffMin = Math.floor((Date.now() - timestamp) / 60000);
    if (diffMin < 1) return 'Ahora';
    if (diffMin < 60) return `${diffMin} min`;
    const diffH = Math.floor(diffMin / 60);
    if (diffH < 24) return `${diffH} h`;
    const diffD = Math.floor(diffH / 24);
    return `${diffD} día${diffD > 1 ? 's' : ''}`;
}

export default function NotificationsExpandedCard({
    isOpen,
    onClose,
    notifications: notificationsProp,
    onOpenNotification,
}: NotificationsExpandedCardProps) {
    const { t } = useTranslation();

    const [notifications, setNotifications] = useState<AppNotification[]>(
        notificationsProp ?? DEFAULT_NOTIFICATIONS,
    );
    const [toastHistory, setToastHistory] = useState<ToastHistoryItem[]>(() => toastService.getHistory());
    const [dismissedIds, setDismissedIds] = useState<Set<string>>(new Set());
    const [doNotDisturb, setDoNotDisturb] = useState(false);
    const [focusedRow, setFocusedRow] = useState(0); // 0 = "No molestar"
    // Solicitud de amistad en curso (aceptar/rechazar) + refresco cuando se
    // resuelven desde otro lugar (panel de amigos, perfil online).
    const [actionBusyId, setActionBusyId] = useState<string | null>(null);
    const [handledTick, setHandledTick] = useState(0);

    // Se suscribe al historial de toasts en vivo (amigo jugando, instalación completa, etc.)
    // useEffect(() => {
    //     toastService.subscribeHistory(setToastHistory);
    // }, []);
    useEffect(() => toastService.subscribeHistory(setToastHistory), []);

    // Si una solicitud se resuelve fuera de esta card, oculta sus botones.
    useEffect(() => subscribeFriendUpdates(() => setHandledTick((v) => v + 1)), []);

    useEffect(() => {
        if (notificationsProp) setNotifications(notificationsProp);
    }, [notificationsProp]);

    // Al abrir la card, fuerza un chequeo para que las solicitudes recién
    // llegadas aparezcan sin esperar al siguiente intervalo de polling.
    useEffect(() => {
        if (isOpen) checkFriendUpdatesNow();
    }, [isOpen]);

    const direction = useTravel(focusedRow);
    useEffect(() => {
        if (isOpen) setFocusedRow(0);
    }, [isOpen]);

    // Combina notificaciones "de app" con el historial de toasts del sistema (amigos, instalaciones, ofertas...)
    const combinedNotifications = useMemo((): AppNotification[] => {
        const fromToasts: AppNotification[] = toastHistory
            .filter((t) => t.source !== 'music')
            .map((t) => ({
                id: t.id,
                appName: t.source ? SOURCE_LABELS[t.source] ?? t.source : 'Sistema',
                title: t.source ? SOURCE_LABELS[t.source] ?? t.source : 'WPS5',
                message: t.message,
                time: formatRelativeTime(t.timestamp),
                unread: true,
                appIcon: t.icon,
                appCoverImage: t.coverImage,
                friendRequestAction:
                    t.action?.type === 'friend-request' && !isFriendRequestHandled(t.action.requestId)
                        ? {
                            requestId: t.action.requestId,
                            username: t.action.username,
                            displayName: t.action.displayName,
                        }
                        : undefined,
            }));
        return [...fromToasts, ...notifications];
    }, [toastHistory, notifications, handledTick]);

    const visibleNotifications = useMemo(
        () => combinedNotifications.filter((n) => !dismissedIds.has(n.id)),
        [combinedNotifications, dismissedIds],
    );

    const totalRows = visibleNotifications.length + 1;

    useEffect(() => {
        if (focusedRow > totalRows - 1) setFocusedRow(Math.max(0, totalRows - 1));
    }, [totalRows, focusedRow]);

    /** ¿La fila tiene una solicitud con botones accionables ahora mismo? */
    const isActionableRequest = (notif: AppNotification | undefined): boolean =>
        !!notif?.friendRequestAction &&
        actionBusyId !== notif.id &&
        !isFriendRequestHandled(notif.friendRequestAction.requestId);

    const deleteFocusedNotification = () => {
        if (focusedRow === 0) return;
        const notif = visibleNotifications[focusedRow - 1];
        if (!notif) return;
        // En una solicitud de amistad, □ significa rechazarla en el servidor,
        // no solo ocultarla: si no, quedaría pendiente para siempre.
        if (isActionableRequest(notif)) {
            void handleFriendRequest(notif, false);
            return;
        }
        const existsInLocal = notifications.some((n) => n.id === notif.id);
        if (existsInLocal) {
            setNotifications((prev) => prev.filter((n) => n.id !== notif.id));
        } else {
            setDismissedIds((prev) => new Set(prev).add(notif.id));
        }
        soundService.playNavigation();
    };

    const dismissRow = (id: string) => {
        setDismissedIds((prev) => new Set(prev).add(id));
    };

    const handleFriendRequest = async (notif: AppNotification, accept: boolean) => {
        const action = notif.friendRequestAction;
        if (!action || actionBusyId) return;
        setActionBusyId(notif.id);
        try {
            if (accept) {
                await acceptFriendRequestTracked(action.requestId);
                toastService.show(t('friends.requestAcceptedByYou', { name: action.displayName }), {
                    source: 'friends',
                });
            } else {
                await rejectFriendRequestTracked(action.requestId);
                toastService.show(t('friends.requestRejectedByYou', { name: action.displayName }), {
                    source: 'friends',
                });
            }
            soundService.playActivation?.();
            dismissRow(notif.id);
        } catch {
            // La solicitud ya no existe (resuelta en otro lugar): se descarta.
            toastService.show(t('friends.requestExpired'), { source: 'friends' });
            soundService.playBack?.();
            dismissRow(notif.id);
        } finally {
            setActionBusyId(null);
        }
    };

    const activateFocusedRow = (rowIndex: number = focusedRow) => {
        if (rowIndex === 0) {
            setDoNotDisturb((prev) => !prev);
            soundService.playActivation?.();
            return;
        }
        const notif = visibleNotifications[rowIndex - 1];
        if (!notif) return;
        // En una solicitud de amistad, Enter/confirmar ejecuta la acción
        // primaria: aceptar. Antes no hacía nada (solo marcaba como leída).
        if (isActionableRequest(notif)) {
            void handleFriendRequest(notif, true);
            return;
        }
        setNotifications((prev) =>
            prev.map((n) => (n.id === notif.id ? { ...n, unread: false } : n)),
        );
        onOpenNotification?.(notif);
        soundService.playActivation?.();
    };

    useEffect(() => {
        if (!isOpen || Platform.OS !== 'web') return;
        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
                e.preventDefault(); e.stopPropagation();
                soundService.playBack?.();
                onClose();
            } else if (e.key === 'ArrowDown') {
                e.preventDefault(); e.stopPropagation();
                setFocusedRow((prev) => Math.min(prev + 1, totalRows - 1));
                soundService.playNavigation();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault(); e.stopPropagation();
                setFocusedRow((prev) => Math.max(prev - 1, 0));
                soundService.playNavigation();
            } else if (e.key === 'Enter') {
                e.preventDefault(); e.stopPropagation();
                activateFocusedRow();
            } else if (e.key === 'x' || e.key === 'X') {
                e.preventDefault(); e.stopPropagation();
                deleteFocusedNotification();
            }
        };
        window.addEventListener('keydown', handleKeyDown, true);
        return () => window.removeEventListener('keydown', handleKeyDown, true);
    }, [isOpen, totalRows, focusedRow, visibleNotifications, notifications]);

    const unreadCount = useMemo(
        () => visibleNotifications.filter((n) => n.unread).length,
        [visibleNotifications],
    );

    return (
        <ControlPanel open={isOpen} index={2} onClose={onClose}>
            <View style={styles.header}>
                <Text style={styles.headerTitle}>
                    {t('nav.notifications')}{unreadCount > 0 ? ` (${unreadCount})` : ''}
                </Text>
            </View>

            <TouchableOpacity
                activeOpacity={0.8}
                onPress={() => { setFocusedRow(0); setDoNotDisturb((p) => !p); }}
                style={[styles.dndRow, focusedRow === 0 && styles.rowFocused]}
            >
                {focusedRow === 0 && <PanelFocus direction={direction} />}
                <Text style={styles.dndLabel}>{t('notifications.doNotDisturb')}</Text>
                <View style={[styles.toggleTrack, doNotDisturb && styles.toggleTrackActive]}>
                    <View style={[styles.toggleThumb, doNotDisturb && styles.toggleThumbActive]} />
                </View>
            </TouchableOpacity>

            {visibleNotifications.length === 0 ? (
                <View style={styles.emptyWrap}>
                    <Ionicons name="notifications-off-outline" size={30} color="rgba(255,255,255,0.2)" />
                    <Text style={styles.emptyText}>{t('notifications.noNotifications')}</Text>
                </View>
            ) : (
                <ScrollView
                    style={{ flexGrow: 0, flexShrink: 1, maxHeight: 550 }}
                    contentContainerStyle={{ paddingBottom: 6 }}
                    showsVerticalScrollIndicator={false}
                    bounces={false}
                >
                    {visibleNotifications.map((notif, idx) => {
                        const rowIndex = idx + 1;
                        const isFocused = focusedRow === rowIndex;
                        return (
                            <TouchableOpacity
                                key={notif.id}
                                activeOpacity={0.85}
                                onPress={() => { setFocusedRow(rowIndex); activateFocusedRow(rowIndex); }}
                                style={[styles.notifCard, isFocused && styles.notifCardFocused]}
                            >
                                {isFocused && <PanelFocus direction={direction} />}
                                <View style={styles.notifIconWrap}>
                                    {(notif.appCoverImage || notif.appIcon) ? (
                                        <Image
                                            source={notif.appCoverImage || notif.appIcon}
                                            style={styles.notifIcon}
                                            contentFit={notif.appCoverImage ? 'cover' : 'contain'}
                                        />
                                    ) : (
                                        <View style={[styles.notifIcon, styles.notifIconFallback]}>
                                            <Ionicons name="game-controller" size={18} color="rgba(255,255,255,0.6)" />
                                        </View>
                                    )}
                                </View>

                                <View style={{ flex: 1 }}>
                                    <View style={styles.notifTopRow}>
                                        <Text style={styles.notifTitle} numberOfLines={1}>{notif.title}</Text>
                                        <View style={styles.notifTimeRow}>
                                            <Text style={styles.notifTime}>{notif.time}</Text>
                                            {notif.unread && <View style={styles.unreadDot} />}
                                        </View>
                                    </View>
                                    <View style={styles.notifMessageRow}>
                                        {notif.isWarning && (
                                            <Ionicons name="alert-circle" size={14} color="#FF3B30" style={{ marginRight: 4, marginTop: 2 }} />
                                        )}
                                        <Text style={styles.notifMessage} numberOfLines={2}>{notif.message}</Text>
                                    </View>
                                    {notif.friendRequestAction && (
                                        <View style={styles.friendActionRow}>
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                style={[styles.friendActionBtn, styles.friendAcceptBtn]}
                                                disabled={actionBusyId === notif.id}
                                                onPress={() => handleFriendRequest(notif, true)}
                                            >
                                                <Ionicons name="checkmark" size={14} color="#FFF" />
                                                <Text style={styles.friendActionText}>{t('onlineProfile.accept')}</Text>
                                            </TouchableOpacity>
                                            <TouchableOpacity
                                                activeOpacity={0.8}
                                                style={[styles.friendActionBtn, styles.friendRejectBtn]}
                                                disabled={actionBusyId === notif.id}
                                                onPress={() => handleFriendRequest(notif, false)}
                                            >
                                                <Ionicons name="close" size={14} color="#FFF" />
                                                <Text style={styles.friendActionText}>{t('onlineProfile.reject')}</Text>
                                            </TouchableOpacity>
                                        </View>
                                    )}
                                </View>
                            </TouchableOpacity>
                        );
                    })}
                </ScrollView>
            )}

            <View style={styles.footerHints}>
                <TouchableOpacity style={styles.hintItem} activeOpacity={0.7} onPress={deleteFocusedNotification}>
                    <PSIcon char={PSIcons.square} size={16} color="rgba(255,255,255,0.9)" />
                    <Text style={styles.hintText}>{t('context.delete')}</Text>
                </TouchableOpacity>
                <View style={styles.hintItem}>
                    <Ionicons name="menu" size={15} color="rgba(255,255,255,0.9)" />
                    <Text style={styles.hintText}>{t('cc.options')}</Text>
                </View>
            </View>
        </ControlPanel>
    );
}

const styles = StyleSheet.create({
    header: panelHeader,
    headerTitle: panelTitle,
    dndRow: { ...panelRow, justifyContent: 'space-between' },
    rowFocused: { backgroundColor: '#ffffff0b' },
    dndLabel: { color: '#fff', fontSize: 24, fontFamily: 'SSTLight' },
    toggleTrack: { width: 46, height: 26, borderRadius: 13, backgroundColor: 'rgba(48, 49, 54, 1)', padding: 3, justifyContent: 'center', left: -7 },
    toggleTrackActive: { backgroundColor: 'rgba(71, 73, 80, 1)' },
    toggleThumb: { width: 20, height: 20, borderWidth: 2, borderColor: 'rgba(94, 100, 105, 1)', borderRadius: 10, backgroundColor: 'rgba(48, 49, 54, 1)' },
    toggleThumbActive: { transform: [{ translateX: 20 }], backgroundColor: '#ffffffff', borderColor: 'rgba(255, 255, 255, 1)' },
    notifCard: { ...panelRow, gap: 16, minHeight: 98 },
    notifCardFocused: { backgroundColor: '#ffffff0b' },
    notifIconWrap: { width: 44, height: 44, borderRadius: 2, overflow: 'hidden' },
    notifIcon: { width: '100%', height: '100%' },
    notifIconFallback: { backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
    notifTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
    notifTitle: { color: '#ffffffce', fontSize: 22, fontFamily: 'SSTLight', flex: 1, marginRight: 8 },
    notifTimeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    notifTime: { color: 'rgba(255, 255, 255, 0.67)', fontSize: 13, fontFamily: 'SSTLight' },
    unreadDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: '#4FA8FF' },
    notifMessageRow: { flexDirection: 'row', alignItems: 'flex-start' },
    notifMessage: { color: 'rgba(255, 255, 255, 0.86)', fontSize: 19, fontFamily: 'SSTRg', lineHeight: 25, flex: 1 },
    friendActionRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
    friendActionBtn: {
        flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
        borderRadius: 16, paddingVertical: 7, paddingHorizontal: 14,
    },
    friendAcceptBtn: { backgroundColor: 'rgba(46, 125, 50, 0.85)' },
    friendRejectBtn: { backgroundColor: 'rgba(255, 255, 255, 0.12)' },
    friendActionText: { color: '#FFF', fontSize: 13, fontFamily: 'SSTMedium' },
    emptyWrap: { alignItems: 'center', justifyContent: 'center', paddingVertical: 40, gap: 10 },
    emptyText: { color: 'rgba(255, 255, 255, 0.86)', fontSize: 22, fontFamily: 'SSTRg' },
    footerHints: {
        paddingHorizontal: 20,
        flexDirection: 'row', alignItems: 'center', gap: 20, paddingTop: 12, marginTop: 4,
        borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)',
    },
    hintItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    hintText: { color: 'rgba(255,255,255,0.85)', fontSize: 15, fontFamily: 'SSTMedium' },
});