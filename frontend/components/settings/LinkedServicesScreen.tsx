import { useTranslation } from '@/contexts/LanguageContext';
import { RetroAccountPanel } from './RetroAccountPanel';
import { PrivacyPanel } from './PrivacyPanel';
import { DeleteUsersPanel } from './DeleteUsersPanel';
import ProfilePinScreen, { type PinAction } from '../ProfilePinScreen';
import { automaticProfile, hasPin, setAutomaticProfile } from '@/services/profileLogin';
import { getOnlineSession, logoutOnlineAccount, subscribeOnlineSession } from '@/services/onlineAccountService';
import { soundService } from '@/services/soundService';
import { toastService } from '@/services/toastService';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { AnimatedSpinningBorderSettings as Border } from '../AnimatedSpinningBorders';
import { EpicAccountControls, useEpicAccount, type EpicPlatformSettingsPanelHandle } from './EpicPlatformSettingsPanel';
import type { createSettingsStyles, ScaleFn } from './SettingsView.styles';

const services = ['Steam', 'Epic Games', 'RetroAchievements'] as const;
type Service = typeof services[number];

interface Props {
  userId?: string;
  steamId?: string;
  raUsername?: string;
  raApiKey?: string;
  onRetroChange: (username: string, key: string) => void;
  initialSection: 'services' | 'account' | 'privacy';
  onlineUserId?: string;
  avatar?: string | null;
  onEditProfile: () => void;
  onSignIn: (origin: 'account' | 'privacy') => void;
  onSignedOut: () => void;
  onActiveDeleted: () => void;
  onSteamLogin: () => Promise<void>;
  onSteamLogout: () => void;
  onSyncCompleted?: () => void;
  onBack: () => void;
  styles: ReturnType<typeof createSettingsStyles>;
  s: ScaleFn;
}

function Logo({ service, size }: { service: Service; size: number }) {
  if (service === 'RetroAchievements') {
    return <Image source={require('@/assets/icons/retroachievements.png')} contentFit="contain"
      style={{ width: size, height: size }} />;
  }
  const steam = service === 'Steam';
  return (
    <View style={{
      width: size, height: size, alignItems: 'center', justifyContent: 'center',
      backgroundColor: steam ? '#12385d' : '#101013'
    }}>
      {steam ? <Ionicons name="logo-steam" color="white" size={size * 0.8} /> : (
        <Image source={require('@/assets/images/Epicico.png')} contentFit="contain"
          style={{ width: '70%', height: '70%' }} />
      )}
    </View>
  );
}

export function LinkedServicesScreen({
  userId, steamId, raUsername, raApiKey, onRetroChange, initialSection, onlineUserId, avatar, onEditProfile, onSignIn, onSignedOut,
  onActiveDeleted, onSteamLogin, onSteamLogout, onSyncCompleted, onBack, styles, s,
}: Props) {
  const { t } = useTranslation();
  const epic = useEpicAccount(userId, onSyncCompleted);
  const panel = useRef<EpicPlatformSettingsPanelHandle>(null);
  const info = useRef<ScrollView>(null);
  const offset = useRef(0);
  const [steamBusy, setSteamBusy] = useState(false);
  const [page, setPage] = useState<'section' | 'list' | 'detail'>('section');
  const sections = [t('settings.account'), t('privacy.title'), t('settings.linkedServices'), t('login.section'), t('users.deleteSection')];
  const [section, setSection] = useState(initialSection === 'account' ? 0 : initialSection === 'privacy' ? 1 : 2);
  const account = section === 0;
  const privacy = section === 1;
  const login = section === 3;
  const deleting = section === 4;
  const [session, setSession] = useState(getOnlineSession);
  useEffect(() => subscribeOnlineSession(setSession), []);
  const online = session && session.user.id === onlineUserId ? session.user : null;
  const [accountRow, setAccountRow] = useState(0);
  const accountOptions: {
    label: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    action: () => void;
  }[] = [
      { label: t('profile.editProfile'), icon: 'person-outline', action: onEditProfile },
      online
        ? {
          label: t('account.logout'), icon: 'log-out-outline', action: () => {
            void logoutOnlineAccount();
            onSignedOut();
            setAccountRow(0);
            soundService.playBack();
          }
        }
        : { label: t('account.login'), icon: 'log-in-outline', action: () => onSignIn('account') },
    ];
  const [loginRow, setLoginRow] = useState(0);
  const [auto, setAuto] = useState(() => !!userId && automaticProfile() === userId);
  const [pinAction, setPinAction] = useState<PinAction | null>(null);
  const protectedProfile = !!userId && hasPin(userId);
  const loginOptions = protectedProfile ? [t('login.auto'), t('login.change'), t('login.remove')]
    : [t('login.auto'), t('login.require')];

  function selectLogin(index: number) {
    if (!userId) return;
    setPage('list');
    setLoginRow(index);
    if (index === 0) {
      setAutomaticProfile(auto ? null : userId);
      setAuto(!auto);
    } else {
      setPinAction(index === 2 ? 'remove' : protectedProfile ? 'change' : 'create');
    }
  }

  const [service, setService] = useState<Service>('Steam');
  const [row, setRow] = useState(0);
  const [column, setColumn] = useState(0);
  const steam = service === 'Steam';
  const retro = service === 'RetroAchievements';
  const isLinked = (item: Service) => item === 'Steam' ? !!steamId :
    item === 'RetroAchievements' ? !!(raUsername && raApiKey) : epic.accountStatus.connected;
  const linked = isLinked(service);
  const loading = service === 'Epic Games' && epic.loading;
  const busy = steam ? steamBusy : epic.authBusy || epic.syncBusy;
  const detail = page === 'detail';

  useEffect(() => {
    setRow(0);
    setColumn(0);
    offset.current = 0;
  }, [detail, linked]);

  function back() {
    if (!detail) return onBack();
    soundService.playBack();
    setPage('list');
  }

  function open(item: Service) {
    setService(item);
    setPage('detail');
    soundService.playActivation();
  }

  async function activate() {
    if (retro || busy || loading) return;
    soundService.playActivation();
    if (!steam) {
      if (linked) panel.current?.activateRow(row, column);
      else await epic.handleLogin();
    } else if (linked) {
      onSteamLogout();
    } else {
      setSteamBusy(true);
      try {
        await onSteamLogin();
      } catch (error) {
        toastService.show(t('settings.steamLoginError', { error: String(error) }));
      } finally {
        setSteamBusy(false);
      }
    }
  }

  useEffect(() => {
    if ((retro && detail) || pinAction || ((deleting || privacy) && page === 'list') || typeof window === 'undefined') return;
    function keyDown(event: KeyboardEvent) {
      const key = event.key;
      if (!['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Enter', 'Escape', 'b', 'B'].includes(key)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat && !key.startsWith('Arrow')) return;
      if (['Escape', 'b', 'B'].includes(key)) return back();
      if (key === 'Enter') {
        if (detail) void activate();
        else if (page === 'section') setPage('list');
        else if (account) accountOptions[accountRow].action();
        else if (login) selectLogin(loginRow);
        else open(service);
        return;
      }
      const dy = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
      if (!detail) {
        if (key === 'ArrowLeft') setPage('section');
        else if (key === 'ArrowRight') setPage('list');
        else if (page === 'section') setSection(i => Math.max(0, Math.min(sections.length - 1, i + dy)));
        else if (account) setAccountRow(dy > 0 ? 1 : 0);
        else if (login) setLoginRow(i => Math.max(0, Math.min(loginOptions.length - 1, i + dy)));
        else setService(services[Math.max(0, Math.min(services.length - 1, services.indexOf(service) + dy))]);
      } else if (!linked) {
        if (!dy) return;
        info.current?.scrollTo({ y: Math.max(0, offset.current + dy * s(115)), animated: false });
      } else if (!steam) {
        if (dy) {
          setRow(Math.max(0, Math.min(row + dy, panel.current?.getMaxFocusRow() ?? 0)));
          setColumn(0);
        } else if (panel.current?.hasSecondCol(row)) {
          setColumn(key === 'ArrowRight' ? 1 : 0);
        }
      } else return;
      soundService.playNavigation();
    }
    window.addEventListener('keydown', keyDown, true);
    return () => window.removeEventListener('keydown', keyDown, true);
  });

  if (pinAction && userId) {
    return <ProfilePinScreen id={userId} action={pinAction} onCancel={() => setPinAction(null)}
      onDone={() => { setLoginRow(1); setPinAction(null); }} />;
  }

  const body = { fontFamily: 'SSTLight', fontSize: s(28), lineHeight: s(41), color: '#e2e2e4' };
  const title = !detail ? t('settings.usersAndAccounts') : loading ? service :
    linked ? t('settings.accountSettings', { service }) : t('settings.linkTo', { service });

  return (
    <View style={styles.contentWrapper}>
      <View style={[styles.subScreenHeader, { marginBottom: s(64), marginTop: s(20) }]}>
        <TouchableOpacity style={styles.backButtonInline} onPress={back} accessibilityLabel={t('common.back')}>
          <Ionicons name="arrow-back" size={s(24)} color="#FFF" />
        </TouchableOpacity>
        {detail && <Logo service={service} size={s(50)} />}
        <Text style={[styles.subScreenHeaderTitle, { fontSize: s(42) }]}>{title}</Text>
      </View>
      {!detail ? (
        <View style={{ flex: 1, minHeight: 0, flexDirection: 'row', marginHorizontal: '5%', gap: '5%' }}>
          <View style={{ width: '25%', gap: s(14) }}>
            {sections.map((label, i) => {
              const selected = section === i;
              return (
                <Pressable key={label} onPress={() => { setSection(i); setPage('list'); }}
                  onHoverIn={() => { setSection(i); setPage('section'); }}
                  style={{
                    padding: s(26), borderRadius: s(6),
                    backgroundColor: selected ? 'rgba(255,255,255,0.045)' : 'transparent'
                  }}>
                  {selected && page === 'section' && <Border size={s(220)} spread={1.5} borderRadius={s(6)} />}
                  <Text style={[body, { opacity: selected ? 1 : 0.78 }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
          {account ? (
            <View style={{ flex: 1 }}>
              {online ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(24), marginBottom: s(44), paddingHorizontal: s(16) }}>
                  <Image source={{ uri: avatar || online.avatarUrl || undefined }}
                    style={{ width: s(84), height: s(84), borderRadius: s(42), backgroundColor: '#ffffff18' }} />
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={body}>{online.displayName || online.username}</Text>
                    <Text numberOfLines={1} style={[body, { fontSize: s(22), opacity: 0.72 }]}>@{online.username}</Text>
                  </View>
                  <View style={{ width: s(12), height: s(12), borderRadius: s(6), backgroundColor: '#68dd99' }} />
                  <Text style={[body, { fontSize: s(23) }]}>{t('account.online')}</Text>
                </View>
              ) : (
                <Text style={[body, { marginBottom: s(44) }]}>{t('settings.onlineAccountDesc')}</Text>
              )}
              {accountOptions.map(({ label, icon, action }, i) => {
                const selected = page === 'list' && accountRow === i;
                return (
                  <Pressable key={icon} onPress={action} accessibilityRole="button"
                    onHoverIn={() => { setPage('list'); setAccountRow(i); }}
                    style={{
                      flexDirection: 'row', alignItems: 'center', paddingHorizontal: s(16), gap: s(24),
                      backgroundColor: selected ? '#ffffff10' : 'transparent'
                    }}>
                    {selected && <Border size={s(240)} spread={1.5} borderRadius={s(5)} />}
                    <Ionicons name={icon} size={s(34)} color="#eee" />
                    <View style={{
                      flex: 1, height: s(98), justifyContent: 'center',
                      borderBottomWidth: 1, borderBottomColor: '#ffffff19'
                    }}>
                      <Text style={body}>{label}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : privacy ? (
            <PrivacyPanel s={s} user={online} focused={page === 'list'}
              onFocus={() => setPage('list')} onBack={() => setPage('section')}
              onSignIn={() => onSignIn('privacy')} />
          ) : deleting ? (
            <DeleteUsersPanel s={s} activeId={userId} focused={page === 'list'}
              onFocus={() => setPage('list')} onBack={() => setPage('section')}
              onActiveDeleted={onActiveDeleted} />
          ) : login ? (
            <View style={{ flex: 1 }}>
              {loginOptions.map((label, i) => (
                <Pressable key={label} onPress={() => selectLogin(i)}
                  onHoverIn={() => { setPage('list'); setLoginRow(i); }}
                  style={{
                    flexDirection: 'row', alignItems: 'center', minHeight: s(98), paddingHorizontal: s(16),
                    borderBottomWidth: 1, borderBottomColor: '#ffffff19'
                  }}>
                  {page === 'list' && loginRow === i && <Border size={s(240)} spread={1.5} borderRadius={s(5)} />}
                  <Text style={[body, { flex: 1 }]}>{label}</Text>
                  {i === 0 && <View style={[styles.psSwitch, auto && styles.psSwitchActive]}>
                    <View style={[styles.psSwitchThumb, auto && styles.psSwitchThumbActive]} />
                  </View>}
                </Pressable>
              ))}
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              <Text style={[body, { marginBottom: s(45) }]}>{t('settings.servicesDescription')}</Text>
              {services.map(item => {
                const connected = isLinked(item);
                const focused = page === 'list' && service === item;
                return (
                  <Pressable key={item} onHoverIn={() => { setPage('list'); setService(item); }} onPress={() => open(item)}
                    onFocus={() => { setPage('list'); setService(item); }}
                    style={{
                      flexDirection: 'row', alignItems: 'center', paddingHorizontal: s(16), gap: s(20),
                      backgroundColor: focused ? 'rgba(255,255,255,0.07)' : 'transparent'
                    }}>
                    {focused && <Border size={s(240)} spread={1.5} borderRadius={s(5)} />}
                    <Logo service={item} size={s(56)} />
                    <View style={{
                      flex: 1, flexDirection: 'row', alignItems: 'center', height: s(98),
                      borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.11)'
                    }}>
                      <Text style={[body, { flex: 1 }]}>{item}</Text>
                      {item === 'Epic Games' && epic.loading ? <ActivityIndicator color="white" /> :
                        connected && <Text style={[body, { opacity: 0.75, fontSize: s(23) }]}>{t('settings.linked')}</Text>}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      ) : retro ? (
        <RetroAccountPanel s={s} username={raUsername} apiKey={raApiKey} onBack={back} onChange={onRetroChange}>
          <Logo service={service} size={s(212)} />
        </RetroAccountPanel>
      ) : loading ? <ActivityIndicator color="white" /> : (
        <>
          <View style={{ flex: 1, flexDirection: 'row', marginHorizontal: '13%', gap: '7%', minHeight: 0 }}>
            <View style={{ alignSelf: 'center' }}>
              <Logo service={service} size={s(212)} />
            </View>
            <View style={{ flex: 1, justifyContent: 'center' }}>
              {linked && !steam ? (
                <View style={{ flexShrink: 1, backgroundColor: 'rgba(0,0,0,0.48)', padding: s(28) }}>
                  <EpicAccountControls ref={panel} account={epic} compactHeader isRightFocused
                    subFocusIndex={row} subColumnIndex={column} s={s}
                    styles={{
                      ...styles,
                      toggleRowTitle: [styles.toggleRowTitle, { fontSize: s(21) }],
                      toggleRowDesc: [styles.toggleRowDesc, { fontSize: s(17), lineHeight: s(23) }],
                      actionBtnSecondary: [styles.actionBtnSecondary, { borderRadius: s(28) }],
                      cardSection: [styles.cardSection, { marginBottom: s(6) }],
                    }}
                  />
                </View>
              ) : linked ? (
                <View style={{ padding: s(32), backgroundColor: 'rgba(0,0,0,0.5)', gap: s(18) }}>
                  <Text style={body}>{t('settings.linked')} · Steam</Text>
                  <Text selectable style={[body, { opacity: 0.8 }]}>{t('settings.steamConnected', { id: steamId || '' })}</Text>
                </View>
              ) : (
                <ScrollView ref={info} scrollEventThrottle={16}
                  onScroll={e => { offset.current = e.nativeEvent.contentOffset.y; }}>
                  <Text style={[body, { marginBottom: s(32) }]}>{t(steam ? 'settings.Steam' : 'epic.description')}</Text>
                  <View style={{ padding: s(26), backgroundColor: 'rgba(0,0,0,0.58)', gap: s(22) }}>
                    <Text style={body}>{t('settings.benefits')}</Text>
                    <Text style={body}>•  {t(steam ? 'settings.steamBenefit' : 'settings.epicBenefit')}</Text>
                    <Text style={[body, { marginTop: s(14) }]}>{t('settings.permissions')}</Text>
                    <Text style={body}>•  {t(steam ? 'settings.steamAccess' : 'settings.epicAccess')}</Text>
                  </View>
                </ScrollView>
              )}
            </View>
          </View>
          {(!linked || steam) && (
            <TouchableOpacity disabled={busy} onPress={activate}
              style={{
                alignSelf: 'center', marginVertical: s(34), width: '29%', height: s(72),
                backgroundColor: '#efefef', borderRadius: s(40), alignItems: 'center', justifyContent: 'center'
              }}>
              <Border size={s(260)} spread={2} borderRadius={s(40)} />
              {busy ? <ActivityIndicator color="#111" /> : (
                <Text style={[body, { fontFamily: 'SSTMedium', color: '#111' }]}>
                  {t(linked ? 'settings.unlink' : 'settings.link')}
                </Text>
              )}
            </TouchableOpacity>
          )}
        </>
      )}
    </View>
  );
}
