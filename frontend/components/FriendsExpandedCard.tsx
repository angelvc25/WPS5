import { ControlPanel, PanelFocus, panelRow, panelHeader, panelTitle } from './ControlPanel';
import { useTravel } from './FocusMotion';
import React, { useEffect, useState, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Pressable,
  Platform,
  TextInput,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import PSIcon from './PSIcon';
import { PSIcons } from '@/constants/psIcons';
import { useUser } from '@/contexts/UserContext';
import { useTranslation } from '@/contexts/LanguageContext';
import { fetchSteamFriends, SteamFriend } from '@/services/steamFriendsService';
import { fetchOnlineFriends, type FriendItem } from '@/services/onlineFriendsService';
import { getOnlineSession, type OnlineUser } from '@/services/onlineAccountService';
import { OnlineUserFullProfile } from './OnlineUserFullProfile';
import { openWebLink } from '@/services/linkService';
import { toastService } from '@/services/toastService';
import { buildSteamRunUrl } from '@/services/steamLaunchService';
import { soundService } from '@/services/soundService';

interface FriendsExpandedCardProps {
  isOpen: boolean;
  onClose: () => void;
}

// estado legible igual que en WelcomeWidgets
function getFriendStatusText(friend: SteamFriend, t: (k: any, p?: any) => string) {
  if (friend.gameextrainfo) return t('widgets.playing', { game: friend.gameextrainfo } as any);
  if (friend.personastate > 0) return t('widgets.online');
  return t('widgets.disconnected');
}

function getStatusColor(friend: SteamFriend) {
  if (friend.gameextrainfo) return '#4CD964'; // jugando = verde
  if (friend.personastate > 0) return '#007AFF'; // online = azul
  return 'rgba(255,255,255,0.22)'; // offline = gris
}

function isOnline(friend: SteamFriend) {
  return !!friend.gameextrainfo || friend.personastate > 0;
}

// Amigos WPS5: en línea si vio actividad hace menos de 5 min (el worker no
// rastrea a qué se juega; si el amigo vinculó Steam se usa su presencia).
const WPS5_ONLINE_MS = 5 * 60 * 1000;
function isWps5Online(user: OnlineUser) {
  if (!user.lastSeenAt) return false;
  const ms = Date.parse(user.lastSeenAt);
  return Number.isFinite(ms) && Date.now() - ms < WPS5_ONLINE_MS;
}
function formatWps5LastSeen(t: (k: any, p?: any) => string, iso: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const absSec = Math.abs(Math.round((ms - Date.now()) / 1000));
  if (absSec < 60) return t('common.justNow');
  if (absSec < 3600) return `${Math.floor(absSec / 60)} ${t('common.minutesAgo')}`;
  if (absSec < 86400) return `${Math.floor(absSec / 3600)} ${t('common.hoursAgo')}`;
  return `${Math.floor(absSec / 86400)} ${t('common.daysAgo')}`;
}
function getWps5StatusText(user: OnlineUser, t: (k: any, p?: any) => string) {
  if (isWps5Online(user)) return t('widgets.online');
  return formatWps5LastSeen(t, user.lastSeenAt) || t('widgets.disconnected');
}

export default function FriendsExpandedCard({ isOpen, onClose }: FriendsExpandedCardProps) {
  const { t } = useTranslation();
  const { activeUser } = useUser();
  const steamId = activeUser?.settings?.steamId;

  const SIDEBAR_W = 78;

  const [friends, setFriends] = useState<SteamFriend[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'friends' | 'messages'>('friends');
  const [sourceTab, setSourceTab] = useState<'steam' | 'wps5'>('steam');
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [wps5Friends, setWps5Friends] = useState<FriendItem[]>([]);
  const [loadingWps5, setLoadingWps5] = useState(false);
  const [hasOnlineSession, setHasOnlineSession] = useState(false);
  const [wps5ProfileUsername, setWps5ProfileUsername] = useState<string | null>(null);

  const searchInputRef = useRef<TextInput>(null);

  const direction = useTravel(focusedIndex);
  useEffect(() => {
    if (isOpen) {
      setFocusedIndex(0);
    } else {
      setWps5ProfileUsername(null);
    }
  }, [isOpen]);

  // fetch friends – misma lógica que WelcomeWidgets.tsx:122-147
  useEffect(() => {
    if (!isOpen) return;
    if (!steamId) { setFriends([]); return; }
    const GLOBAL_STEAM_API_KEY = (process.env as any).EXPO_PUBLIC_STEAM_API_KEY || 'B1F361EA3C07B455DC8B0D06ED179B00';
    let cancelled = false;
    const FRIENDS_REFRESH_MS = 30000;
    const load = (showLoading: boolean) => {
      if (showLoading) setLoadingFriends(true);
      fetchSteamFriends(GLOBAL_STEAM_API_KEY, steamId)
        .then((data) => { if (!cancelled) setFriends(data); })
        .finally(() => { if (!cancelled && showLoading) setLoadingFriends(false); });
    };
    load(true);
    const interval = setInterval(() => load(false), FRIENDS_REFRESH_MS);
    return () => { cancelled = true; clearInterval(interval); };
  }, [steamId, isOpen]);

  // fetch amigos WPS5 (worker) – solo con sesión online
  useEffect(() => {
    if (!isOpen) return;
    const session = getOnlineSession();
    setHasOnlineSession(!!session);
    if (!session) { setWps5Friends([]); return; }
    let cancelled = false;
    const load = (showLoading: boolean) => {
      if (showLoading) setLoadingWps5(true);
      fetchOnlineFriends()
        .then((data) => { if (!cancelled) setWps5Friends(data); })
        .catch(() => { if (!cancelled) setWps5Friends([]); })
        .finally(() => { if (!cancelled && showLoading) setLoadingWps5(false); });
    };
    load(true);
    const interval = setInterval(() => load(false), 30000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [isOpen]);

  // filtro búsqueda
  const filteredFriends = useMemo(() => {
    if (!searchQuery.trim()) return friends;
    const q = searchQuery.toLowerCase();
    return friends.filter((f) => f.personaname.toLowerCase().includes(q) || (f.gameextrainfo || '').toLowerCase().includes(q));
  }, [friends, searchQuery]);

  const onlineCount = useMemo(() => friends.filter(isOnline).length, [friends]);

  // Matcheo Steam <-> WPS5 por SteamID64 (el worker guarda el steamId de cada usuario).
  const steamById = useMemo(() => {
    const m = new Map<string, SteamFriend>();
    for (const f of friends) m.set(f.steamid, f);
    return m;
  }, [friends]);
  const wps5BySteamId = useMemo(() => {
    const m = new Map<string, FriendItem>();
    for (const f of wps5Friends) {
      const sid = f.user.steamId;
      if (sid && /^\d{17}$/.test(sid)) m.set(sid, f);
    }
    return m;
  }, [wps5Friends]);

  const filteredWps5 = useMemo(() => {
    const list = [...wps5Friends].sort((a, b) => Number(isWps5Online(b.user)) - Number(isWps5Online(a.user)));
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter((f) => f.user.displayName.toLowerCase().includes(q) || f.user.username.toLowerCase().includes(q));
  }, [wps5Friends, searchQuery]);
  const wps5OnlineCount = useMemo(() => wps5Friends.filter((f) => isWps5Online(f.user)).length, [wps5Friends]);

  interface DisplayRow {
    key: string;
    kind: 'steam' | 'wps5';
    steam?: SteamFriend;
    wps5?: FriendItem;
  }
  const displayedRows: DisplayRow[] = useMemo(() => (
    sourceTab === 'steam'
      ? filteredFriends.map((f) => ({ key: `steam:${f.steamid}`, kind: 'steam' as const, steam: f }))
      : filteredWps5.map((f) => ({ key: `wps5:${f.friendshipId}`, kind: 'wps5' as const, wps5: f }))
  ), [sourceTab, filteredFriends, filteredWps5]);

  useEffect(() => {
    // clamp foco cuando cambia filtro o pestaña
    if (focusedIndex > Math.max(0, displayedRows.length - 1)) setFocusedIndex(0);
  }, [displayedRows.length, focusedIndex, sourceTab]);

  // teclado / mando cuando está abierto
  useEffect(() => {
    if (!isOpen || wps5ProfileUsername || Platform.OS !== 'web') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
        e.preventDefault(); e.stopPropagation();
        soundService.playBack?.();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault(); e.stopPropagation();
        setFocusedIndex((prev) => Math.min(prev + 1, Math.max(0, displayedRows.length - 1)));
        soundService.playNavigation();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        setFocusedIndex((prev) => Math.max(prev - 1, 0));
        soundService.playNavigation();
      } else if (e.key === 'Enter' || e.key === 'x' || e.key === 'X') {
        e.preventDefault(); e.stopPropagation();
        const row = displayedRows[focusedIndex];
        if (row) {
          soundService.playActivation?.();
          handleDisplayRowAction(row);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, wps5ProfileUsername, displayedRows, focusedIndex, searchQuery, onClose]);

  const openWps5Profile = (username: string) => {
    soundService.playActivation?.();
    setWps5ProfileUsername(username);
  };

  const handleDisplayRowAction = async (row: DisplayRow) => {
    if (row.kind === 'wps5' && row.wps5) {
      openWps5Profile(row.wps5.user.username);
      return;
    }
    const friend = row.steam;
    if (!friend) {
      await handleSteamFriendAction(null);
      return;
    }
    // Amigo matcheado: abrir su perfil WPS5 en vez de la página de Steam.
    const match = wps5BySteamId.get(friend.steamid);
    if (match) {
      openWps5Profile(match.user.username);
      return;
    }
    await handleSteamFriendAction(friend);
  };

  const handleSteamFriendAction = async (friend: SteamFriend | null) => {
    if (!friend) {
      const ok = await openWebLink('steam://friends/status');
      if (!ok) toastService.show('No se pudo abrir Steam. ¿Está instalado y con sesión iniciada?', { source: 'steam' });
      return;
    }
    if (friend.gameextrainfo && friend.gameid) {
      const url = buildSteamRunUrl(friend.gameid);
      const ok = await openWebLink(url);
      if (!ok) toastService.show(`No se pudo lanzar "${friend.gameextrainfo}". Verifica que Steam esté abierto.`, { source: 'steam' });
    } else {
      const url = `steam://url/SteamIDPage/${friend.steamid}`;
      const ok = await openWebLink(url);
      if (!ok) toastService.show('No se pudo abrir el perfil de Steam de tu amigo.', { source: 'steam' });
    }
  };

  const handleSearchAction = async () => {
    // buscar jugadores: abre búsqueda global o Steam
    if (searchQuery.trim()) {
      // si hay texto, ya filtra localmente; Enter sobre lista ya maneja
      return;
    }
    if (sourceTab !== 'steam') return;
    const ok = await openWebLink('steam://friends/status');
    if (!ok) toastService.show('No se pudo abrir Steam.', { source: 'steam' });
  };

  return (
    <>
      <ControlPanel open={isOpen} onClose={onClose} index={3}>
        <View style={styles.card}>
          {/* Sidebar izquierda – diseño: 64px oscuro con 2 iconos */}
          <View style={[styles.sidebar, { width: SIDEBAR_W }]}>
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => { setActiveTab('friends'); soundService.playNavigation(); }}
              style={[styles.sideIconBtn, activeTab === 'friends' && styles.sideIconBtnActive]}
            >
              {/* icono amigos – doble silueta como en screenshot */}
              <View style={[styles.sideIconCircle, activeTab === 'friends' && styles.sideIconCircleActive]}>
                <Image
                  source={require('@/assets/images/amigos.png')}
                  style={styles.sideIcon} contentFit="contain"
                />
              </View>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.8}
              onPress={() => { setActiveTab('messages'); soundService.playNavigation(); }}
              style={[styles.sideIconBtn, activeTab === 'messages' && styles.sideIconBtnActive]}
            >
              <View style={[styles.sideIconCircle, activeTab === 'messages' && styles.sideIconCircleActive]}>
                <Image
                  source={require('@/assets/images/mensajes.png')}
                  style={styles.sideIcon} contentFit="contain"
                />
              </View>
            </TouchableOpacity>
          </View>

          {/* Contenido derecho */}
          <View style={styles.main}>
            {/* Header */}
            <View style={styles.header}>
              <Text style={styles.headerTitle}>{activeTab === 'friends' ? t('friends.title') : t('friends.messages')}</Text>
              {/* cerrar x arriba derecha */}
              <TouchableOpacity style={styles.headerClose} onPress={onClose} activeOpacity={0.7}>
                <Ionicons name="close" size={16} color="#fff" />
              </TouchableOpacity>
            </View>

            {/* Barra Buscar jugadores */}
            {activeTab === 'friends' && (
              <View style={styles.sourceRow}>
                {(['steam', 'wps5'] as const).map((s) => (
                  <TouchableOpacity
                    key={s}
                    activeOpacity={0.8}
                    onPress={() => { setSourceTab(s); setFocusedIndex(0); soundService.playNavigation(); }}
                    style={[styles.sourcePill, sourceTab === s && styles.sourcePillActive]}
                  >
                    <Text style={[styles.sourcePillText, sourceTab === s && styles.sourcePillTextActive]}>
                      {s === 'steam' ? t('friends.sourceSteam') : t('friends.sourceWps5')}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}
            {activeTab === 'friends' && (
              <View style={styles.searchRow}>
                <Pressable
                  style={styles.searchPill}
                  onPress={() => searchInputRef.current?.focus()}
                >
                  <TextInput
                    ref={searchInputRef}
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder={t('friends.searchPlayers') as string}
                    placeholderTextColor="rgba(255,255,255,0.65)"
                    style={styles.searchInput}
                    returnKeyType="search"
                    onSubmitEditing={handleSearchAction}
                  />
                </Pressable>
                <TouchableOpacity style={styles.searchAddBtn} activeOpacity={0.8} onPress={handleSearchAction}>
                  <Ionicons name="person-add" size={16} color="#fff" />
                </TouchableOpacity>
              </View>
            )}

            {/* Si está cargando / sin steam */}
            <View style={styles.listContainer}>
              {activeTab === 'messages' ? (
                <View style={styles.emptyWrap}>
                  <Ionicons name="chatbubbles-outline" size={36} color="rgba(255,255,255,0.18)" />
                  <Text style={styles.emptyText}>Menssages soon</Text>
                </View>
              ) : sourceTab === 'wps5' ? (
                !hasOnlineSession ? (
                  <View style={styles.emptyWrap}>
                    <Ionicons name="cloud-outline" size={36} color="rgba(255,255,255,0.18)" />
                    <Text style={styles.emptyText}>{t('friends.needAccount')}</Text>
                    <Text style={[styles.emptyText, { fontSize: 12 }]}>{t('friends.needAccountHint')}</Text>
                  </View>
                ) : loadingWps5 && wps5Friends.length === 0 ? (
                  <View style={styles.emptyWrap}>
                    <Text style={styles.emptyText}>{t('widgets.loadingFriends')}</Text>
                  </View>
                ) : displayedRows.length === 0 ? (
                  <View style={styles.emptyWrap}>
                    <Text style={styles.emptyText}>
                      {searchQuery ? 'No results found for "' + searchQuery + '"' : t('friends.empty')}
                    </Text>
                    {wps5OnlineCount > 0 && !searchQuery && (
                      <Text style={styles.emptySub}>{wps5OnlineCount} Online</Text>
                    )}
                  </View>
                ) : (
                  <ScrollView
                    style={{ flex: 1 }}
                    contentContainerStyle={{ paddingBottom: 8 }}
                    showsVerticalScrollIndicator={false}
                    bounces={false}
                  >
                    {displayedRows.map((row, idx) => {
                      const friend = row.wps5!;
                      const isFocused = idx === focusedIndex;
                      const linked = friend.user.steamId ? steamById.get(friend.user.steamId) : undefined;
                      const playing = linked?.gameextrainfo;
                      const online = isWps5Online(friend.user) || !!playing;
                      const statusText = playing
                        ? t('widgets.playing', { game: playing } as any)
                        : getWps5StatusText(friend.user, t as any);
                      const statusColor = playing ? '#4CD964' : online ? '#007AFF' : 'rgba(255,255,255,0.22)';
                      return (
                        <TouchableOpacity
                          key={row.key}
                          activeOpacity={0.85}
                          onPress={() => {
                            setFocusedIndex(idx);
                            openWps5Profile(friend.user.username);
                          }}
                          style={[styles.friendRow, isFocused && styles.friendRowFocused]}
                        >
                          <View style={styles.avatarWrap}>
                            {friend.user.avatarUrl && /^https?:\/\//i.test(friend.user.avatarUrl) ? (
                              <Image
                                source={{ uri: friend.user.avatarUrl }}
                                style={styles.avatar}
                                contentFit="cover"
                                transition={200}
                              />
                            ) : (
                              <View style={[styles.avatar, { alignItems: 'center', justifyContent: 'center' }]}>
                                <Text style={{ color: '#fff', fontSize: 16 }}>
                                  {(friend.user.displayName || friend.user.username).slice(0, 1).toUpperCase()}
                                </Text>
                              </View>
                            )}
                            <View style={[styles.statusDot, { backgroundColor: statusColor, borderColor: isFocused ? 'rgba(255,255,255,0.9)' : '#2a2a2e' }]} />
                          </View>
                          <View style={styles.friendMeta}>
                            <Text style={[styles.friendName, !online && styles.friendNameOffline]} numberOfLines={1}>
                              {friend.user.displayName}
                            </Text>
                            <Text style={[styles.friendStatus, online ? styles.friendStatusOnline : styles.friendStatusOffline]} numberOfLines={1}>
                              @{friend.user.username} · {statusText}
                            </Text>
                          </View>
                          {linked && (
                            <View style={styles.wps5SteamBadge}>
                              <Ionicons name="logo-steam" size={12} color="rgba(255,255,255,0.7)" />
                            </View>
                          )}
                          <Ionicons name="chevron-forward" size={14} color={isFocused ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.22)'} />
                          {isFocused && (
                            <PanelFocus direction={direction} />
                          )}
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                )
              ) : !steamId ? (
                <View style={styles.emptyWrap}>
                  <Ionicons name="people-outline" size={36} color="rgba(255,255,255,0.18)" />
                  <Text style={styles.emptyText}>{t('widgets.connectSteamFriends')}</Text>
                </View>
              ) : loadingFriends && friends.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <Text style={styles.emptyText}>{t('widgets.loadingFriends')}</Text>
                </View>
              ) : filteredFriends.length === 0 ? (
                <View style={styles.emptyWrap}>
                  <Text style={styles.emptyText}>
                    {searchQuery ? 'No results found for "' + searchQuery + '"' : t('widgets.noFriends')}
                  </Text>
                  {onlineCount > 0 && !searchQuery && (
                    <Text style={styles.emptySub}>{onlineCount} Online</Text>
                  )}
                </View>
              ) : (
                <ScrollView
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 8 }}
                  showsVerticalScrollIndicator={false}
                  bounces={false}
                >
                  {filteredFriends.map((friend, idx) => {
                    const isFocused = idx === focusedIndex;
                    const statusText = getFriendStatusText(friend, t as any);
                    const statusColor = getStatusColor(friend);
                    const online = isOnline(friend);
                    const wps5Match = wps5BySteamId.get(friend.steamid);
                    return (
                      <TouchableOpacity
                        key={friend.steamid}
                        activeOpacity={0.85}
                        onPress={() => {
                          setFocusedIndex(idx);
                          if (wps5Match) openWps5Profile(wps5Match.user.username);
                          else {
                            soundService.playActivation?.();
                            handleSteamFriendAction(friend);
                          }
                        }}
                        style={[styles.friendRow, isFocused && styles.friendRowFocused]}
                      >
                        <View style={styles.avatarWrap}>
                          <Image
                            source={friend.avatar ? { uri: friend.avatar } : require('@/assets/images/ProfilePicture.png')}
                            style={styles.avatar}
                            contentFit="cover"
                            transition={200}
                          />
                          {/* dot de estado */}
                          <View style={[styles.statusDot, { backgroundColor: statusColor, borderColor: isFocused ? 'rgba(255,255,255,0.9)' : '#2a2a2e' }]} />
                        </View>
                        <View style={styles.friendMeta}>
                          <Text style={[styles.friendName, !online && styles.friendNameOffline]} numberOfLines={1}>
                            {friend.personaname}
                          </Text>
                          <Text style={[styles.friendStatus, online ? styles.friendStatusOnline : styles.friendStatusOffline]} numberOfLines={1}>
                            {statusText}
                          </Text>
                        </View>
                        {/* chevron / acción */}
                        {wps5Match && (
                          <View style={styles.wps5Badge}>
                            <Text style={styles.wps5BadgeText}>WPS5</Text>
                          </View>
                        )}
                        <Ionicons name="chevron-forward" size={14} color={isFocused ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.22)'} />
                        {isFocused && (
                          <PanelFocus direction={direction} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </View>

            {/* footer ayuda navegación */}
            <View style={styles.footerHints}>
              <View style={styles.hintItem}>
                <PSIcon
                  char={PSIcons.cross}
                  size={15}
                  color="rgba(255, 255, 255, 0.9)"
                  style={{ verticalAlign: 'middle' }}
                />
                <Text style={styles.hintText}>{t('common.select')}</Text>
              </View>
              <View style={styles.hintItem}>
                <PSIcon
                  char={PSIcons.circle}
                  size={15}
                  color="rgba(255, 255, 255, 0.9)"
                  style={{ verticalAlign: 'middle' }}
                />
                <Text style={styles.hintText}>{t('common.back')}</Text>
              </View>
              {displayedRows.length > 1 && (
                <View style={styles.hintItem}>
                  <PSIcon
                    char={PSIcons.dpadUp}
                    size={13}
                    color="rgba(255, 255, 255, 0.9)"
                    style={{ verticalAlign: 'middle' }}
                  />
                  <PSIcon
                    char={PSIcons.dpadDown}
                    size={13}
                    color="rgba(255, 255, 255, 0.9)"
                    style={{ verticalAlign: 'middle' }}
                  />
                  <Text style={styles.hintText}>{t('common.navigate')}</Text>
                </View>
              )}
            </View>
          </View>
        </View>
      </ControlPanel>
      {/* Perfil online WPS5 del amigo seleccionado */}
      {isOpen && wps5ProfileUsername && (
        <OnlineUserFullProfile
          username={wps5ProfileUsername}
          onClose={() => setWps5ProfileUsername(null)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', height: 714 },
  sidebar: {
    backgroundColor: '#0f0f1296',
    alignItems: 'center',
    paddingTop: 14,
    gap: 10,
    //borderRightWidth: 1,
    //borderRightColor: 'rgba(255,255,255,0.06)',
  },
  sideIconBtn: {
    width: 52,
    height: 52,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  sideIconBtnActive: {
    backgroundColor: 'transparent',
    borderColor: 'rgba(255, 255, 255, 0.09)',
  },
  sideIconCircle: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.02)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sideIconCircleActive: {
    //backgroundColor: '#fff',
  },
  main: {
    flex: 1,
    paddingTop: 0,
    paddingHorizontal: 18,
    paddingBottom: 10,
  },
  header: { ...panelHeader, paddingHorizontal: 0 },
  headerTitle: panelTitle,
  headerClose: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  sourceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  sourcePill: {
    flex: 1,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  sourcePillActive: {
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    borderColor: 'rgba(255,255,255,0.25)',
  },
  sourcePillText: {
    color: 'rgba(255,255,255,0.55)',
    fontSize: 13,
    fontFamily: 'SSTMedium',
  },
  sourcePillTextActive: {
    color: '#fff',
  },
  wps5Badge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: 'rgba(76,217,100,0.16)',
    borderWidth: 1,
    borderColor: 'rgba(76,217,100,0.45)',
  },
  wps5BadgeText: {
    color: '#8ef0a0',
    fontSize: 9,
    fontFamily: 'SSTBold',
  },
  wps5SteamBadge: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchPill: {
    flex: 1,
    height: 48,
    borderRadius: 22,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    flexDirection: 'row',
    overflow: 'hidden',
  },
  searchInput: {
    flex: 1,
    color: '#fff',
    fontSize: 17,
    fontFamily: 'SSTMedium',
    textAlign: 'center',
    paddingVertical: 8,
  } as any,
  searchAddBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContainer: {
    flex: 1,
    minHeight: 200,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 40,
    gap: 12,
  },
  emptyText: {
    color: 'rgba(255,255,255,0.45)',
    fontSize: 13,
    fontFamily: 'SSTRg',
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 16,
  },
  emptySub: {
    color: 'rgba(76,217,100,0.9)',
    fontSize: 11,
    fontFamily: 'SSTBold',
  },
  friendRow: { ...panelRow, paddingHorizontal: 14, gap: 16 },
  friendRowFocused: { backgroundColor: '#ffffff0b' },
  avatarWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1a1a1e',
    overflow: 'visible',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#2a2a2e',
  },
  statusDot: {
    position: 'absolute',
    bottom: -1,
    right: -1,
    width: 12,
    height: 12,
    borderRadius: 6,
    //borderWidth: 2,
  },
  friendMeta: {
    flex: 1,
    gap: 2,
  },
  friendName: {
    color: '#fff',
    fontSize: 22,
    fontFamily: 'SSTLight',
    lineHeight: 28,
  },
  friendNameOffline: {
    color: 'rgba(255, 255, 255, 0.91)',
  },
  friendStatus: {
    fontSize: 17,
    fontFamily: 'SSTRg',
    lineHeight: 22,
  },
  friendStatusOnline: {
    color: '#8ef0a0',
  },
  friendStatusOffline: {
    color: 'rgba(255, 255, 255, 0.62)',
  },
  footerHints: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 16,
    paddingTop: 10,
    marginTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  hintItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hintKey: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hintKeyText: {
    color: 'rgba(255,255,255,0.7)',
    fontSize: 10,
    fontWeight: '700',
    lineHeight: 12,
  },
  hintText: {
    color: 'rgba(255, 255, 255, 1)',
    fontSize: 13,
    fontFamily: 'SSTMedium',
  },
  sideIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    //backgroundColor: '#2a2a2e',
    overflow: 'visible',
    alignItems: 'center',
    justifyContent: 'center',
  }
});
