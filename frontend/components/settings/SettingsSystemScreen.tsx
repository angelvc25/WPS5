import React, { useEffect } from 'react';
import { Dimensions, Linking, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useTranslation } from '@/contexts/LanguageContext';
import { LANGUAGE_OPTIONS, type Language } from '@/i18n/translations';
import { soundService } from '@/services/soundService';
import { toastService } from '@/services/toastService';
import { AnimatedSpinningBorderSettings as SpinningBorderSettings } from '../AnimatedSpinningBorders';
import { type UserProfile } from '../UserSelectScreen';
import {
  HIGH_REFRESH_OPTIONS,
  LAUNCHER_BEHAVIOR_OPTIONS,
  compareVersions,
  type LauncherPlayBehavior,
} from './settingsConstants';

interface SettingsSystemScreenProps {
  styles: any;
  s: (px: number) => number;
  onBack: () => void;
  activeUser: UserProfile | null;
  language: Language;
  changeLanguage: (lang: Language) => void;
  systemLeftIndex: number;
  setSystemLeftIndex: (idx: number) => void;
  systemFocusArea: 'left' | 'right';
  subFocusIndex: number;
  hdmiDeviceLink: boolean;
  setHdmiDeviceLink: (v: boolean) => void;
  hdmiHdcp: boolean;
  setHdmiHdcp: (v: boolean) => void;
  persistLauncherBehavior: (behavior: LauncherPlayBehavior) => void;
  gpuInfo: any;
  setGpuInfo: (info: any) => void;
  gpuLoading: boolean;
  setGpuLoading: (v: boolean) => void;
  displayInfo: any;
  setDisplayInfo: (info: any) => void;
  displayLoading: boolean;
  setDisplayLoading: (v: boolean) => void;
  displayInfoRequestedRef: React.MutableRefObject<boolean>;
}

export function SettingsSystemScreen({
  styles,
  s,
  onBack,
  activeUser,
  language,
  changeLanguage,
  systemLeftIndex,
  setSystemLeftIndex,
  systemFocusArea,
  subFocusIndex,
  hdmiDeviceLink,
  setHdmiDeviceLink,
  hdmiHdcp,
  setHdmiHdcp,
  persistLauncherBehavior,
  gpuInfo,
  setGpuInfo,
  gpuLoading,
  setGpuLoading,
  displayInfo,
  setDisplayInfo,
  displayLoading,
  setDisplayLoading,
  displayInfoRequestedRef,
}: SettingsSystemScreenProps) {
  const { t } = useTranslation();

  const systemSections = [
    { id: 'software', title: t('settings.systemSoftware') },
    { id: 'hdmi', title: t('settings.hdmi') },
    { id: 'language', title: t('settings.language') },
    { id: 'date_time', title: t('settings.dateAndTime') },
    { id: 'launcher_behavior', title: t('settings.launcherBehavior') },
    { id: 'gpu', title: 'GPU & Performance' },
  ];

  useEffect(() => {
    if (systemLeftIndex === 5 && !gpuInfo && !gpuLoading) {
      setGpuLoading(true);
      Promise.all([
        (window as any).electronAPI?.getGpuInfo?.() ?? Promise.resolve(null),
      ])
        .then(([info]) => {
          setGpuInfo(info);
          setGpuLoading(false);
        })
        .catch(() => setGpuLoading(false));
    }

    if (systemLeftIndex === 5 && !displayInfo && !displayLoading && !displayInfoRequestedRef.current) {
      const displayApi = (window as any).electronAPI;
      if (displayApi?.getDisplayInfo) {
        displayInfoRequestedRef.current = true;
        setDisplayLoading(true);
        displayApi
          .getDisplayInfo()
          .then((info: any) => {
            setDisplayInfo(info);
            setDisplayLoading(false);
          })
          .catch(() => setDisplayLoading(false));
      }
    }
  }, [systemLeftIndex, gpuInfo, gpuLoading, displayInfo, displayLoading, displayInfoRequestedRef, setGpuInfo, setGpuLoading, setDisplayInfo, setDisplayLoading]);

  const currentLauncherBehavior: LauncherPlayBehavior =
    (activeUser?.settings as any)?.launcherPlayBehavior || 'hide';

  return (
    <View style={styles.contentWrapper}>
      <View style={styles.subScreenHeader}>
        <TouchableOpacity style={styles.backButtonInline} onPress={onBack}>
          <Ionicons name="arrow-back" size={s(24)} color="#FFF" />
        </TouchableOpacity>
        <Text style={styles.subScreenHeaderTitle}>{t('settings.system')}</Text>
      </View>

      <View style={styles.twoColumnContainer}>
        <View style={styles.systemLeftColumn}>
          {systemSections.map((sec, idx) => {
            const isSelected = systemLeftIndex === idx;
            const isFocused = systemFocusArea === 'left' && systemLeftIndex === idx;
            return (
              <TouchableOpacity
                key={sec.id}
                style={[
                  styles.systemLeftItem,
                  isSelected && styles.systemLeftItemActive,
                  isFocused && styles.systemLeftItemFocused,
                ]}
                onPress={() => {
                  setSystemLeftIndex(idx);
                  soundService.playNavigation();
                }}
              >
                {isFocused && <SpinningBorderSettings size={s(180)} spread={2} borderRadius={1} />}
                <Text
                  style={[
                    styles.systemLeftItemText,
                    isSelected && styles.systemLeftItemTextActive,
                  ]}
                >
                  {sec.title}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.systemRightColumn}>
          {systemLeftIndex === 0 && (
            <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
              <View style={styles.systemBannerContainer}>
                <Image
                  source={require('@/assets/banner/BannerWps5.png')}
                  style={styles.systemBannerImage}
                  contentFit="cover"
                />
                <Text style={styles.systemBannerTitle}>WPS5</Text>
              </View>

              <Text style={styles.rightSectionTitle}>{t('settings.systemSoftware')}</Text>
              <View style={styles.infoRow}>
                <Text style={styles.infoRowLabel}>WPS5 Console OS</Text>
                <Text style={styles.infoRowValue}>Version 1.1.7 (Build 2026.11)</Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoRowLabel}>Environment</Text>
                <Text style={styles.infoRowValue}>{Platform.OS === 'web' ? 'Electron / Web' : Platform.OS}</Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoRowLabel}>Screen Resolution</Text>
                <Text style={styles.infoRowValue}>
                  {Math.round(Dimensions.get('window').width)} x {Math.round(Dimensions.get('window').height)}
                </Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoRowLabel}>Check for updates</Text>
                <TouchableOpacity
                  style={styles.psButtonLarge}
                  onPress={async () => {
                    try {
                      const res = await fetch('https://angelvc25.github.io/WPS5-API/WPS5-API-V.json');
                      if (!res.ok) throw new Error('Network response was not ok');
                      const data = (await res.json()) as {
                        name: string;
                        tipe: string;
                        version: string;
                        link: string;
                      }[];
                      const latest = data[0];
                      const currentVersion = '1.1.7';
                      const comparison = compareVersions(latest.version, currentVersion);
                      if (comparison > 0) {
                        toastService.show(`${t('settings.updateAvailable')}\n${latest.version}`, {
                          icon: require('@/assets/images/applogo_clean.png'),
                          source: 'steam',
                        });
                        setTimeout(() => {
                          Linking.openURL(latest.link);
                        }, 1500);
                      } else {
                        toastService.show(t('settings.youHaveTheLatestVersion'), {
                          icon: require('@/assets/images/applogo_clean.png'),
                          source: 'steam',
                        });
                      }
                    } catch (error) {
                      console.error('Error checking for updates:', error);
                      toastService.show(t('settings.updateCheckFailed'), {
                        icon: require('@/assets/images/applogo_clean.png'),
                        source: 'steam',
                      });
                    }
                  }}
                >
                  <Text style={styles.psButtonLargeText}>Check</Text>
                </TouchableOpacity>
              </View>
            </ScrollView>
          )}

          {systemLeftIndex === 1 && (
            <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
              <Text style={styles.rightSectionTitle}>{t('settings.hdmi')}</Text>

              <View
                style={[
                  styles.toggleRowSection,
                  systemFocusArea === 'right' && subFocusIndex === 0 && styles.rightItemFocused,
                ]}
              >
                {systemFocusArea === 'right' && subFocusIndex === 0 && <SpinningBorderSettings size={s(160)} spread={0} borderRadius={1} />}
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleRowTitle}>Enable HDMI Device Link</Text>
                  <Text style={styles.toggleRowDesc}>Control power state via connected HDMI displays.</Text>
                </View>
                <TouchableOpacity
                  style={[styles.psSwitch, hdmiDeviceLink && styles.psSwitchActive]}
                  onPress={() => setHdmiDeviceLink(!hdmiDeviceLink)}
                >
                  <View style={[styles.psSwitchThumb, hdmiDeviceLink && styles.psSwitchThumbActive]} />
                </TouchableOpacity>
              </View>

              <View
                style={[
                  styles.toggleRowSection,
                  systemFocusArea === 'right' && subFocusIndex === 1 && styles.rightItemFocused,
                ]}
              >
                {systemFocusArea === 'right' && subFocusIndex === 1 && <SpinningBorderSettings size={s(160)} spread={0} borderRadius={1} />}
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleRowTitle}>Enable HDCP</Text>
                  <Text style={styles.toggleRowDesc}>High-bandwidth Digital Content Protection.</Text>
                </View>
                <TouchableOpacity
                  style={[styles.psSwitch, hdmiHdcp && styles.psSwitchActive]}
                  onPress={() => setHdmiHdcp(!hdmiHdcp)}
                >
                  <View style={[styles.psSwitchThumb, hdmiHdcp && styles.psSwitchThumbActive]} />
                </TouchableOpacity>
              </View>
            </ScrollView>
          )}

          {systemLeftIndex === 2 && (
            <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
              <Text style={styles.rightSectionTitle}>{t('settings.language')}</Text>
              <Text style={[styles.pathDesc, { marginBottom: 20 }]}>{t('settings.languageDesc')}</Text>

              <View style={{ gap: 12 }}>
                {LANGUAGE_OPTIONS.map((opt, optIdx) => {
                  const isSelected = language === opt.id;
                  const isRowFocused = systemFocusArea === 'right' && subFocusIndex === optIdx;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[
                        styles.languageSelectRow,
                        isSelected && styles.languageSelectRowActive,
                        isRowFocused && styles.rightItemFocused,
                      ]}
                      onPress={() => changeLanguage(opt.id)}
                    >
                      {isRowFocused && <SpinningBorderSettings size={s(160)} spread={1} borderRadius={8} />}
                      <Text
                        style={[
                          styles.languageSelectText,
                          isSelected && styles.languageSelectTextActive,
                        ]}
                      >
                        {opt.nativeName}
                      </Text>
                      {isSelected && <Ionicons name="checkmark-circle" size={s(22)} color="#00D4FF" />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          )}

          {systemLeftIndex === 4 && (
            <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
              <Text style={styles.rightSectionTitle}>{t('settings.launcherBehavior')}</Text>
              <Text style={[styles.pathDesc, { marginBottom: 20 }]}>
                {t('settings.launcherBehaviorDesc')}
              </Text>

              <View style={{ gap: 12 }}>
                {LAUNCHER_BEHAVIOR_OPTIONS.map((opt, optIdx) => {
                  const isSelected = currentLauncherBehavior === opt.id;
                  const isRowFocused = systemFocusArea === 'right' && subFocusIndex === optIdx;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[
                        styles.toggleRowSection,
                        isSelected && styles.languageSelectRowActive,
                        isRowFocused && styles.rightItemFocused,
                      ]}
                      onPress={() => persistLauncherBehavior(opt.id)}
                    >
                      {isRowFocused && <SpinningBorderSettings size={s(160)} spread={0} borderRadius={1} />}
                      <View style={{ flex: 1 }}>
                        <Text style={styles.toggleRowTitle}>
                          {t(opt.labelKey as Parameters<typeof t>[0])}
                        </Text>
                        <Text style={styles.toggleRowDesc}>
                          {t(opt.descKey as Parameters<typeof t>[0])}
                        </Text>
                      </View>
                      {isSelected && <Ionicons name="checkmark-circle" size={s(22)} color="#00D4FF" />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            </ScrollView>
          )}

          {systemLeftIndex === 3 && (
            <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
              <Text style={styles.rightSectionTitle}>{t('settings.dateAndTime')}</Text>
              <View style={styles.infoRow}>
                <Text style={styles.infoRowLabel}>Current Time</Text>
                <Text style={styles.infoRowValue}>{new Date().toLocaleTimeString()}</Text>
              </View>
              <View style={styles.infoRow}>
                <Text style={styles.infoRowLabel}>Timezone</Text>
                <Text style={styles.infoRowValue}>{Intl.DateTimeFormat().resolvedOptions().timeZone}</Text>
              </View>
            </ScrollView>
          )}

          {systemLeftIndex === 5 && (() => {
            const gpuData = gpuInfo?.gpu;
            const summary = gpuData?.summary;
            const isAccelerated = summary?.hardwareAccelerated;
            const gpuFailed = !!gpuInfo && !gpuData;
            const refreshRate = displayInfo?.primaryRefreshRate || 0;
            const highRefreshMode: 'auto' | 'on' =
              displayInfo?.highRefreshMode === 'on' ? 'on' : 'auto';
            const highRefreshApplied = highRefreshMode === 'on';
            const showFpsCounter = !!activeUser?.settings?.showFpsCounter;
            return (
              <ScrollView showsVerticalScrollIndicator={false} style={styles.borderBleedScroll} contentContainerStyle={styles.borderBleedContent}>
                <Text style={styles.rightSectionTitle}>GPU & Performance</Text>

                <Text style={[styles.rightSectionTitle, { marginTop: 18, fontSize: 13 }]}>
                  Display &amp; Frame Rate
                </Text>

                <View style={styles.infoRow}>
                  <Text style={styles.infoRowLabel}>Display Refresh Rate</Text>
                  <Text style={styles.infoRowValue}>
                    {displayLoading ? 'Checking…' : refreshRate ? `${refreshRate} Hz` : 'Unknown'}
                  </Text>
                </View>

                <View style={styles.infoRow}>
                  <Text style={styles.infoRowLabel}>Frame Rate</Text>
                  <Text
                    style={[
                      styles.infoRowValue,
                      { color: highRefreshApplied ? '#FFB84D' : '#00D478' },
                    ]}
                  >
                    {highRefreshApplied
                      ? 'Uncapped'
                      : refreshRate
                        ? `Follows the monitor (${refreshRate} Hz)`
                        : 'Follows the monitor'}
                  </Text>
                </View>

                <Text style={{ color: '#888', fontSize: 11, marginTop: 2, marginBottom: 8 }}>
                  {highRefreshApplied
                    ? 'The frame rate limit is disabled: the launcher renders as fast as it can. This uses considerably more CPU.'
                    : "The launcher renders at the monitor's refresh rate. Enable the FPS counter below to check the real frame rate."}
                </Text>

                {HIGH_REFRESH_OPTIONS.map((opt, optIdx) => {
                  const isRowFocused = systemFocusArea === 'right' && subFocusIndex === optIdx;
                  const isActive = highRefreshMode === opt.id;
                  return (
                    <View
                      key={opt.id}
                      style={[
                        styles.toggleRowSection,
                        isRowFocused && styles.rightItemFocused,
                      ]}
                    >
                      {isRowFocused && <SpinningBorderSettings size={s(160)} spread={1} borderRadius={8} />}
                      <View style={{ flex: 1, paddingRight: 20 }}>
                        <Text style={styles.toggleRowTitle}>{opt.label}</Text>
                        <Text style={styles.toggleRowDesc}>{opt.desc}</Text>
                      </View>
                      {isActive && <Ionicons name="checkmark-circle" size={22} color="#00D478" />}
                    </View>
                  );
                })}

                <View
                  style={[
                    styles.toggleRowSection,
                    systemFocusArea === 'right' &&
                      subFocusIndex === HIGH_REFRESH_OPTIONS.length &&
                      styles.rightItemFocused,
                  ]}
                >
                  {systemFocusArea === 'right' &&
                    subFocusIndex === HIGH_REFRESH_OPTIONS.length && (
                      <SpinningBorderSettings size={s(160)} spread={1} borderRadius={8} />
                    )}
                  <View style={{ flex: 1, paddingRight: 20 }}>
                    <Text style={styles.toggleRowTitle}>Show FPS Counter</Text>
                    <Text style={styles.toggleRowDesc}>
                      Live frame rate overlay in the top-left corner
                    </Text>
                  </View>
                  <View style={[styles.psSwitch, showFpsCounter && styles.psSwitchActive]}>
                    <View
                      style={[styles.psSwitchThumb, showFpsCounter && styles.psSwitchThumbActive]}
                    />
                  </View>
                </View>

                {highRefreshMode === 'on' && (
                  <Text style={{ color: '#FFD166', fontSize: 11, marginTop: 4 }}>
                    Restart the launcher to apply this change.
                  </Text>
                )}

                <View
                  style={[
                    styles.infoRow,
                    {
                      backgroundColor: isAccelerated ? 'rgba(0,212,120,0.12)' : 'rgba(255,80,80,0.10)',
                      borderRadius: 10,
                      borderWidth: 1,
                      borderColor: isAccelerated ? 'rgba(0,212,120,0.35)' : 'rgba(255,80,80,0.30)',
                      paddingVertical: 14,
                      paddingHorizontal: 16,
                      marginBottom: 4,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.infoRowLabel, { fontSize: 13 }]}>Hardware Acceleration</Text>
                    <Text style={{ color: '#aaa', fontSize: 11, marginTop: 2 }}>
                      GPU-accelerated rendering for animations &amp; video
                    </Text>
                  </View>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      backgroundColor: isAccelerated ? 'rgba(0,212,120,0.25)' : 'rgba(255,80,80,0.20)',
                      borderRadius: 20,
                      paddingHorizontal: 12,
                      paddingVertical: 4,
                    }}
                  >
                    <View
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 4,
                        backgroundColor: isAccelerated ? '#00D478' : '#FF5050',
                      }}
                    />
                    <Text
                      style={{
                        color: isAccelerated ? '#00D478' : '#FF5050',
                        fontSize: 13,
                        fontWeight: '700',
                      }}
                    >
                      {gpuLoading
                        ? 'Checking…'
                        : isAccelerated
                          ? 'Active'
                          : gpuData
                            ? 'Inactive'
                            : 'Unavailable'}
                    </Text>
                  </View>
                </View>

                {summary?.isSoftware && (
                  <Text style={{ color: '#FF7070', fontSize: 11, marginTop: 6, marginBottom: 2 }}>
                    The launcher is rendering in software (no real GPU in use). Update your graphics driver or check that the GPU process is not crashing.
                  </Text>
                )}

                {gpuData?.gpuDevice && (
                  <>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoRowLabel}>GPU Device</Text>
                      <Text style={[styles.infoRowValue, { flexShrink: 1, textAlign: 'right', maxWidth: '60%' }]}>
                        {summary?.deviceName || 'Unknown'}
                      </Text>
                    </View>
                    <View style={styles.infoRow}>
                      <Text style={styles.infoRowLabel}>Driver Version</Text>
                      <Text style={styles.infoRowValue}>
                        {gpuData.gpuDevice?.driverVersion || summary?.driverVersion || 'N/A'}
                      </Text>
                    </View>
                  </>
                )}
                {summary?.renderer && summary.renderer !== 'Unknown' && (
                  <View style={styles.infoRow}>
                    <Text style={styles.infoRowLabel}>GL Renderer</Text>
                    <Text style={[styles.infoRowValue, { flexShrink: 1, textAlign: 'right', maxWidth: '60%' }]}>
                      {summary.renderer}
                    </Text>
                  </View>
                )}
                {summary?.vendor && summary.vendor !== 'Unknown' && (
                  <View style={styles.infoRow}>
                    <Text style={styles.infoRowLabel}>GL Vendor</Text>
                    <Text style={styles.infoRowValue}>{summary.vendor}</Text>
                  </View>
                )}

                {gpuData?.featureStatus && (
                  <>
                    <Text style={[styles.rightSectionTitle, { marginTop: 20, fontSize: 13 }]}>Feature Status</Text>
                    {[
                      { key: 'gpu_compositing', label: 'GPU Compositing' },
                      { key: 'rasterization', label: 'GPU Rasterization' },
                      { key: 'video_decode', label: 'Hardware Video Decode' },
                      { key: 'video_encode', label: 'Hardware Video Encode' },
                      { key: 'webgl', label: 'WebGL' },
                      { key: 'webgl2', label: 'WebGL 2' },
                      { key: 'webgpu', label: 'WebGPU' },
                    ].map((feat) => {
                      let raw: string | undefined = gpuData.featureStatus?.[feat.key];
                      if (!raw && feat.key === 'webgl2') {
                        try {
                          raw = document.createElement('canvas').getContext('webgl2') ? 'enabled' : 'unavailable';
                        } catch {
                          raw = 'unavailable';
                        }
                      }
                      const missing = !raw;
                      const isEnabled = !!raw && raw.startsWith('enabled');
                      return (
                        <View key={feat.key} style={styles.infoRow}>
                          <Text style={styles.infoRowLabel}>{feat.label}</Text>
                          <Text
                            style={[
                              styles.infoRowValue,
                              {
                                color: missing ? '#888' : isEnabled ? '#00D478' : '#FF7070',
                                fontWeight: '600',
                                fontSize: 11,
                              },
                            ]}
                          >
                            {missing ? 'N/A' : raw}
                          </Text>
                        </View>
                      );
                    })}
                  </>
                )}

                {!gpuLoading && (!gpuInfo || gpuFailed) && (
                  <Text style={[styles.pathDesc, { marginTop: 20, textAlign: 'center' }]}>
                    {gpuFailed
                      ? 'Could not read GPU info.'
                      : 'GPU info is only available in the Electron desktop app.'}
                  </Text>
                )}
              </ScrollView>
            );
          })()}
        </View>
      </View>
    </View>
  );
}
