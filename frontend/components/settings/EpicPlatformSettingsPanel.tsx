import { useTranslation } from '@/contexts/LanguageContext';
import {
  getEpicAccountStatus,
  getEpicLibrarySettings,
  getEpicSyncStatus,
  loginEpicAccount,
  logoutEpicAccount,
  syncEpicLibrary,
  updateEpicLibrarySettings,
  type EpicAccountStatus,
  type EpicLibrarySettings,
  type EpicSyncStatus,
} from '@/services/epicLibraryService';
import { toastService } from '@/services/toastService';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useState } from 'react';
import { ActivityIndicator, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { AnimatedSpinningBorderSettings as SpinningBorderSettings } from '../AnimatedSpinningBorders';

export interface EpicPlatformSettingsPanelHandle {
  getMaxFocusRow: () => number;
  activateRow: (rowIndex: number, colIndex: number) => void;
  hasSecondCol: (rowIndex: number) => boolean;
}

interface EpicPlatformSettingsPanelProps {
  userId?: string;
  isRightFocused: boolean;
  subFocusIndex: number;
  subColumnIndex: number;
  s: (px: number) => number;
  styles: any;
  onSyncCompleted?: () => void;
}

const DEFAULT_EPIC_SETTINGS: EpicLibrarySettings = {
  importInstalledGames: true,
  importUninstalledGames: true,
  autoSyncOnStartup: true,
  updateMetadata: false,
  detectLocalInstalls: true,
  lastSyncedAt: null,
};

export function useEpicAccount(userId?: string, onSyncCompleted?: () => void) {
  const [loading, setLoading] = useState(true);
  const { t } = useTranslation();
  const effectiveUserId = userId || 'default';

  const [accountStatus, setAccountStatus] = useState<EpicAccountStatus>({
    success: false,
    connected: false,
  });
  const [epicSettings, setEpicSettings] = useState<EpicLibrarySettings>(DEFAULT_EPIC_SETTINGS);
  const [syncStatus, setSyncStatus] = useState<EpicSyncStatus | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadState = useCallback(async () => {
    if (Platform.OS !== 'web') return;
    try {
      const [status, cfg, sync] = await Promise.all([
        getEpicAccountStatus(effectiveUserId),
        getEpicLibrarySettings(effectiveUserId),
        getEpicSyncStatus(effectiveUserId),
      ]);
      setAccountStatus(status);
      setEpicSettings(cfg.settings);
      if (sync) setSyncStatus(sync);
      if (status.error?.message && status.connected) {
        setErrorMsg(status.error.message);
      } else {
        setErrorMsg(null);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || null);
    }
  }, [effectiveUserId]);

  useEffect(() => {
    void loadState().finally(() => setLoading(false));
  }, [loadState]);

  const handleLogin = useCallback(async () => {
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.epicLogin) {
      toastService.show(t('settings.desktopOnly'));
      return;
    }
    if (authBusy || syncBusy) return;
    setAuthBusy(true);
    setErrorMsg(null);
    try {
      const res = await loginEpicAccount(effectiveUserId);
      if (res.success && res.connected) {
        await loadState();
        setSyncBusy(true);
        const syncRes = await syncEpicLibrary(effectiveUserId);
        setSyncBusy(false);
        await loadState();
        onSyncCompleted?.();
        if (syncRes.success) {
          toastService.show(t('epic.syncSuccess', { count: syncRes.foundCount ?? syncRes.games?.length ?? 0 }));
        } else if (syncRes.error?.message) {
          setErrorMsg(syncRes.error.message);
        }
      } else if (res.error?.code !== 'EPIC_AUTH_CANCELLED') {
        const msg = res.error?.message || 'Error';
        setErrorMsg(msg);
        toastService.show(t('epic.loginError', { error: msg }));
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error');
      toastService.show(err?.message || 'Error');
    } finally {
      setAuthBusy(false);
      setSyncBusy(false);
    }
  }, [authBusy, effectiveUserId, loadState, onSyncCompleted, syncBusy, t]);

  const handleLogout = useCallback(async () => {
    if (authBusy) return;
    setAuthBusy(true);
    setErrorMsg(null);
    try {
      const result = await logoutEpicAccount(effectiveUserId);
      if (!result.success) {
        setErrorMsg(result.error?.message || 'Error');
        return;
      }
      setAccountStatus({ success: true, connected: false, accountId: null, displayName: null });
      toastService.show(t('epic.unlinkSuccess'));
      await loadState();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Error');
      toastService.show(err?.message || 'Error');
    } finally {
      setAuthBusy(false);
    }
  }, [authBusy, effectiveUserId, loadState, t]);

  const handleSync = useCallback(async () => {
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.epicSyncLibrary) {
      toastService.show(t('settings.desktopOnly'));
      return;
    }
    if (syncBusy) return;
    setSyncBusy(true);
    setErrorMsg(null);
    try {
      const res = await syncEpicLibrary(effectiveUserId);
      await loadState();
      onSyncCompleted?.();
      if (res.success) {
        toastService.show(t('epic.syncSuccess', { count: res.foundCount ?? res.games?.length ?? 0 }));
      }
      if (res.error?.message) {
        setErrorMsg(res.error.message);
        toastService.show(t('epic.syncError', { error: res.error.message }));
      }
    } catch (err: any) {
      const msg = err?.message || 'Error';
      setErrorMsg(msg);
      toastService.show(t('epic.syncError', { error: msg }));
    } finally {
      setSyncBusy(false);
    }
  }, [effectiveUserId, loadState, onSyncCompleted, syncBusy, t]);

  const toggleSetting = useCallback(
    async (key: keyof EpicLibrarySettings) => {
      const nextValue = !epicSettings[key];
      setEpicSettings((prev) => ({ ...prev, [key]: nextValue }));
      const res = await updateEpicLibrarySettings(effectiveUserId, { [key]: nextValue });
      if (res.success && res.settings) {
        setEpicSettings(res.settings);
      }
    },
    [effectiveUserId, epicSettings]
  );

  return { loading, accountStatus, epicSettings, syncStatus, authBusy, syncBusy, errorMsg,
    handleLogin, handleLogout, handleSync, toggleSetting };
}

export const EpicPlatformSettingsPanel = forwardRef<
  EpicPlatformSettingsPanelHandle,
  EpicPlatformSettingsPanelProps
>((props, ref) => {
  const account = useEpicAccount(props.userId, props.onSyncCompleted);
  return <EpicAccountControls {...props} account={account} ref={ref} />;
});

export const EpicAccountControls = forwardRef<
  EpicPlatformSettingsPanelHandle,
  Omit<EpicPlatformSettingsPanelProps, 'userId' | 'onSyncCompleted'> & {
    account: ReturnType<typeof useEpicAccount>;
    compactHeader?: boolean;
  }
>(({ account, compactHeader, isRightFocused, subFocusIndex, subColumnIndex, s, styles }, ref) => {
  const { t } = useTranslation();
  const { accountStatus, epicSettings, syncStatus, authBusy, syncBusy, errorMsg,
    handleLogin, handleLogout, handleSync, toggleSetting } = account;
  const isConnected = Boolean(accountStatus.connected);

  // Filas navegables:
  // Cuando NO conectado: row 0 = Vincular cuenta, rows 1..5 = 5 toggles
  // Cuando conectado: row 0 = col 0 Sincronizar / col 1 Desvincular, rows 1..5 = 5 toggles
  useImperativeHandle(
    ref,
    () => ({
      getMaxFocusRow: () => 5,
      hasSecondCol: (rowIndex: number) => isConnected && rowIndex === 0,
      activateRow: (rowIndex: number, colIndex: number) => {
        if (authBusy || syncBusy) return;
        if (rowIndex === 0) {
          if (!isConnected) {
            void handleLogin();
          } else if (colIndex === 1) {
            void handleLogout();
          } else {
            void handleSync();
          }
          return;
        }
        if (rowIndex === 1) void toggleSetting('importInstalledGames');
        else if (rowIndex === 2) void toggleSetting('importUninstalledGames');
        else if (rowIndex === 3) void toggleSetting('autoSyncOnStartup');
        else if (rowIndex === 4) void toggleSetting('updateMetadata');
        else if (rowIndex === 5) void toggleSetting('detectLocalInstalls');
      },
    }),
    [authBusy, syncBusy, handleLogin, handleLogout, handleSync, isConnected, toggleSetting]
  );

  const formattedLastSync = (() => {
    const ts = syncStatus?.lastSyncedAt || accountStatus.lastSyncedAt || epicSettings.lastSyncedAt;
    if (!ts) return t('epic.neverSynced');
    try {
      return t('epic.lastSync', { date: new Date(ts).toLocaleString() });
    } catch {
      return t('epic.neverSynced');
    }
  })();

  const toggleOptions: {
    row: number;
    key: keyof EpicLibrarySettings;
    title: string;
    desc: string;
  }[] = [
    {
      row: 1,
      key: 'importInstalledGames',
      title: t('epic.importInstalled'),
      desc: t('epic.importInstalledDesc'),
    },
    {
      row: 2,
      key: 'importUninstalledGames',
      title: t('epic.importUninstalled'),
      desc: t('epic.importUninstalledDesc'),
    },
    {
      row: 3,
      key: 'autoSyncOnStartup',
      title: t('epic.autoSync'),
      desc: t('epic.autoSyncDesc'),
    },
    {
      row: 4,
      key: 'updateMetadata',
      title: t('epic.updateMetadata'),
      desc: t('epic.updateMetadataDesc'),
    },
    {
      row: 5,
      key: 'detectLocalInstalls',
      title: t('epic.detectLocal'),
      desc: t('epic.detectLocalDesc'),
    },
  ];

  const scrollRef = React.useRef<ScrollView>(null);
  const rows = React.useRef<Record<number, View | null>>({});
  useEffect(() => {
    if (!isRightFocused) return;
    if (subFocusIndex === 0) scrollRef.current?.scrollTo({ y: 0 });
    else if (Platform.OS === 'web') {
      const element = rows.current[subFocusIndex] as unknown as HTMLElement | null;
      element?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [isRightFocused, subFocusIndex]);

  const isRowBtnFocused = (row: number, col: number) =>
    isRightFocused && subFocusIndex === row && subColumnIndex === col;

  return (
    <ScrollView
      ref={scrollRef}
      showsVerticalScrollIndicator={false}
      style={styles.borderBleedScroll}
      contentContainerStyle={styles.borderBleedContent}
    >
      {!compactHeader && (
        <>
          <Text style={styles.rightSectionTitle}>{t('epic.title')}</Text>
          <Text style={[styles.pathDesc, { marginBottom: 16 }]}>{t('epic.description')}</Text>
        </>
      )}

      {/* Tarjeta principal de cuenta Epic Games */}
      <View style={styles.cardSection}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: s(12),
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(14), flex: 1 }}>
            {!compactHeader && <Image
              source={require('@/assets/images/Epicico.png')}
              style={{ width: s(38), height: s(38), borderRadius: s(6) }}
              contentFit="contain"
            />}
            <View style={{ flex: 1 }}>
              <Text style={[styles.toggleRowTitle, { paddingHorizontal: 0 }]}>
                {isConnected ? accountStatus.displayName || accountStatus.accountId : t('epic.disconnected')}
              </Text>
              <Text style={[styles.toggleRowDesc, { paddingHorizontal: 0 }]}>
                {isConnected
                  ? `${accountStatus.offline ? t('epic.offline') : t('epic.connected')} · ${formattedLastSync}`
                  : formattedLastSync}
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(10) }}>
            {!isConnected ? (
              <TouchableOpacity
                style={[
                  styles.actionBtnSecondary,
                  isRowBtnFocused(0, 0) && styles.rightItemFocused,
                ]}
                disabled={authBusy}
                onPress={() => void handleLogin()}
              >
                {isRowBtnFocused(0, 0) && (
                  <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={compactHeader ? s(28) : 8} />
                )}
                {authBusy ? (
                  <ActivityIndicator size="small" color="#FFF" />
                ) : (
                  <Ionicons name="log-in-outline" size={s(18)} color="#FFF" />
                )}
                <Text style={styles.actionBtnSecondaryText}>{t('epic.linkAccount')}</Text>
              </TouchableOpacity>
            ) : (
              <>
                <TouchableOpacity
                  style={[
                    styles.actionBtnSecondary,
                    isRowBtnFocused(0, 0) && styles.rightItemFocused,
                  ]}
                  disabled={syncBusy || authBusy}
                  onPress={() => void handleSync()}
                >
                  {isRowBtnFocused(0, 0) && (
                    <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={compactHeader ? s(28) : 8} />
                  )}
                  {syncBusy ? (
                    <ActivityIndicator size="small" color="#FFF" />
                  ) : (
                    <Ionicons name="sync-outline" size={s(18)} color="#FFF" />
                  )}
                  <Text style={styles.actionBtnSecondaryText}>
                    {syncBusy ? t('epic.syncing') : t('epic.syncLibrary')}
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.actionBtnSecondary,
                    { backgroundColor: '#3D1E24', borderColor: '#772233' },
                    isRowBtnFocused(0, 1) && styles.rightItemFocused,
                  ]}
                  disabled={authBusy || syncBusy}
                  onPress={() => void handleLogout()}
                >
                  {isRowBtnFocused(0, 1) && (
                    <SpinningBorderSettings size={s(180)} spread={1.5} borderRadius={compactHeader ? s(28) : 8} />
                  )}
                  <Ionicons name="unlink-outline" size={s(18)} color="#FFF" />
                  <Text style={styles.actionBtnSecondaryText}>{t('epic.unlinkAccount')}</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>

        {/* Estado y resumen de sincronización */}
        {(syncBusy || syncStatus?.syncing || (syncStatus && syncStatus.foundCount > 0) || errorMsg || syncStatus?.error) && (
          <View
            style={{
              marginTop: s(14),
              padding: s(12),
              backgroundColor: 'rgba(255,255,255,0.04)',
              borderWidth: 1,
              borderColor:
                errorMsg || syncStatus?.error
                  ? 'rgba(255, 85, 102, 0.45)'
                  : 'rgba(255,255,255,0.08)',
              gap: s(6),
            }}
          >
            {(syncBusy || syncStatus?.syncing) && (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: s(8) }}>
                <ActivityIndicator size="small" color="#FFF" />
                <Text style={[styles.pathDesc, { color: '#FFF' }]}>{t('epic.syncing')}</Text>
              </View>
            )}

            {syncStatus && (syncStatus.foundCount > 0 || syncStatus.importedCount > 0) && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: s(16) }}>
                <Text style={styles.pathDesc}>
                  {t('epic.foundCount', { count: syncStatus.foundCount })}
                </Text>
                <Text style={styles.pathDesc}>
                  {t('epic.importedCount', { count: syncStatus.importedCount })}
                </Text>
                {typeof syncStatus.installedCount === 'number' && (
                  <Text style={styles.pathDesc}>
                    {t('epic.installedCount', { count: syncStatus.installedCount })}
                  </Text>
                )}
                {typeof syncStatus.uninstalledCount === 'number' && (
                  <Text style={styles.pathDesc}>
                    {t('epic.uninstalledCount', { count: syncStatus.uninstalledCount })}
                  </Text>
                )}
              </View>
            )}

            {(errorMsg || syncStatus?.error?.message) && (
              <Text style={[styles.pathDesc, { color: '#FF6B7D' }]}>
                {errorMsg || syncStatus?.error?.message}
              </Text>
            )}
          </View>
        )}
      </View>

      {/* Opciones de sincronización de biblioteca */}
      {toggleOptions.map((opt) => {
        const focused = isRightFocused && subFocusIndex === opt.row;
        const active = Boolean(epicSettings[opt.key]);
        return (
          <View
            key={opt.key}
            ref={element => { rows.current[opt.row] = element; }}
            style={[styles.toggleRowSection, focused && styles.rightItemFocused]}
          >
            {focused && <SpinningBorderSettings size={s(180)} spread={0.5} borderRadius={0} />}
            <View style={{ flex: 1, paddingRight: 20 }}>
              <Text style={styles.toggleRowTitle}>{opt.title}</Text>
              <Text style={styles.toggleRowDesc}>{opt.desc}</Text>
            </View>
            <TouchableOpacity
              style={[styles.psSwitch, active && styles.psSwitchActive]}
              onPress={() => void toggleSetting(opt.key)}
            >
              <View style={[styles.psSwitchThumb, active && styles.psSwitchThumbActive]} />
            </TouchableOpacity>
          </View>
        );
      })}
    </ScrollView>
  );
});

EpicPlatformSettingsPanel.displayName = 'EpicPlatformSettingsPanel';
