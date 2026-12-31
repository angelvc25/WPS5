import { ControlPanel, panelRow } from './ControlPanel';
import { Sweep, useTravel, type Direction } from './FocusMotion';
import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import PSIcon from './PSIcon';
import { PSIcons } from '@/constants/psIcons';
import { useTranslation } from '@/contexts/LanguageContext';
import { soundService } from '@/services/soundService';
import {
  AudioOutputDevice,
  getAudioDeviceIcon,
  getAudioOutputDevices,
  setAudioOutputDevice,
} from '@/services/audioDeviceService';

interface SoundExpandedCardProps {
  isOpen: boolean;
  onClose: () => void;
}

interface SliderRowProps {
  direction: Direction;
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  value: number; // 0.0 to 1.0
  isFocused: boolean;
  onSelect: () => void;
  onChange: (val: number) => void;
}

function SoundSliderRow({
  direction,
  icon,
  title,
  subtitle,
  value,
  isFocused,
  onSelect,
  onChange,
}: SliderRowProps) {
  const containerRef = useRef<any>(null);
  const isDraggingRef = useRef(false);

  const calculateValueFromClientX = useCallback(
    (clientX: number) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect?.();
      if (!rect || rect.width <= 0) return;
      const rawPct = (clientX - rect.left) / rect.width;
      const clamped = Math.max(0, Math.min(1, rawPct));
      // Redondear a múltiplos de 0.01
      const rounded = Math.round(clamped * 100) / 100;
      onChange(rounded);
    },
    [onChange]
  );

  const handlePointerDown = (e: any) => {
    e.preventDefault();
    e.stopPropagation();
    onSelect();
    isDraggingRef.current = true;
    calculateValueFromClientX(e.clientX ?? e.nativeEvent?.clientX);

    const onPointerMove = (moveEvt: MouseEvent) => {
      if (!isDraggingRef.current) return;
      calculateValueFromClientX(moveEvt.clientX);
    };

    const onPointerUp = () => {
      isDraggingRef.current = false;
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
  };

  const percentage = Math.round(value * 100);

  return (
    <View
      style={[styles.sliderRowCard, isFocused && styles.sliderRowCardFocused]}
      // @ts-ignore
      onClick={onSelect}
      // @ts-ignore
      onMouseEnter={onSelect}
    >
      {isFocused && <Sweep direction={direction} outline />}
      <View style={styles.sliderRowTop}>
        <View style={styles.sliderRowHeaderLeft}>
          <View style={styles.rowIconWrap}>
            <Ionicons name={icon} size={28} color="#FFFFFF" />
          </View>
          <View style={styles.rowTextWrap}>
            <Text style={styles.rowTitle}>{title}</Text>
            {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
          </View>
        </View>
      </View>

      <View
        ref={containerRef}
        accessibilityLabel={title + " " + percentage + "%"}
        style={styles.sliderTrackContainer}
        // @ts-ignore
        onPointerDown={handlePointerDown}
      >
        <View style={styles.sliderTrackBg} pointerEvents="none">
          <View style={[styles.sliderTrackFill, { width: `${percentage}%` }]} />
          <View style={[styles.sliderThumb, { left: `${percentage}%` }]} />
        </View>
      </View>
    </View>
  );
}

const DEVICE_ROW_ESTIMATED_HEIGHT = 82;

export default function SoundExpandedCard({
  isOpen,
  onClose,
}: SoundExpandedCardProps) {

  const { t } = useTranslation();

  const [launcherVol, setLauncherVol] = useState(() => soundService.getLauncherVolume());
  const [gameVol, setGameVol] = useState(() => soundService.getGameVolume());
  const [focusedRow, setFocusedRow] = useState(0); // 0 = Output Device, 1 = Launcher, 2 = Game
  const direction = useTravel(focusedRow);

  // Estado del selector de dispositivos de salida
  const [isDevicePickerOpen, setIsDevicePickerOpen] = useState(false);
  const [devices, setDevices] = useState<AudioOutputDevice[]>([]);
  const [defaultDeviceId, setDefaultDeviceId] = useState<string>('');
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [isSwitchingDevice, setIsSwitchingDevice] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceFocusIndex, setDeviceFocusIndex] = useState(0);

  const pickerDirection = useTravel(deviceFocusIndex);
  const deviceScrollRef = useRef<ScrollView | null>(null);

  // Sincronizar volúmenes en tiempo real con soundService
  useEffect(() => {
    return soundService.subscribeVolumes(({ launcherVolume, gameVolume }) => {
      setLauncherVol(launcherVolume);
      setGameVol(gameVolume);
    });
  }, []);

  const refreshDevices = useCallback(async (syncFocusToActive = false) => {
    setDevicesLoading(true);
    setDeviceError(null);
    const res = await getAudioOutputDevices();
    setDevicesLoading(false);
    if (res.devices.length > 0) {
      setDevices(res.devices);
      const activeId = res.defaultDeviceId || res.devices.find((d) => d.isDefault)?.id || '';
      setDefaultDeviceId(activeId);
      if (syncFocusToActive) {
        const idx = res.devices.findIndex((d) => d.id === activeId || d.isDefault);
        setDeviceFocusIndex(idx >= 0 ? idx : 0);
      }
    } else if (!res.success && res.error) {
      setDevices([]);
      setDeviceError(res.error);
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      setFocusedRow(0);
      setIsDevicePickerOpen(false);
      setDeviceError(null);
      refreshDevices(true);
    }
  }, [isOpen, refreshDevices]);

  // Mantener visible el dispositivo enfocado dentro del ScrollView
  useEffect(() => {
    if (!isDevicePickerOpen || devices.length === 0) return;
    const y = Math.max(0, deviceFocusIndex * DEVICE_ROW_ESTIMATED_HEIGHT - DEVICE_ROW_ESTIMATED_HEIGHT);
    deviceScrollRef.current?.scrollTo({ y, animated: true });
  }, [deviceFocusIndex, isDevicePickerOpen, devices.length]);

  const handleUpdateLauncherVolume = useCallback((val: number) => {
    soundService.setLauncherVolume(val);
  }, []);

  const handleUpdateGameVolume = useCallback((val: number) => {
    soundService.setGameVolume(val);
  }, []);

  const openDevicePicker = useCallback(() => {
    setFocusedRow(0);
    setDeviceError(null);
    const activeIdx = devices.findIndex((d) => d.id === defaultDeviceId || d.isDefault);
    setDeviceFocusIndex(activeIdx >= 0 ? activeIdx : 0);
    setIsDevicePickerOpen(true);
    soundService.playActivation?.();
    refreshDevices(devices.length === 0);
  }, [devices, defaultDeviceId, refreshDevices]);

  const closeDevicePicker = useCallback(() => {
    setIsDevicePickerOpen(false);
    setDeviceError(null);
    soundService.playBack?.();
  }, []);

  const handleSelectDevice = useCallback(
    async (device: AudioOutputDevice) => {
      if (!device || isSwitchingDevice) return;
      if (device.id === defaultDeviceId) {
        setIsDevicePickerOpen(false);
        soundService.playActivation?.();
        return;
      }

      setIsSwitchingDevice(true);
      setDeviceError(null);
      const res = await setAudioOutputDevice(device.id);
      setIsSwitchingDevice(false);

      if (res.success) {
        if (res.devices.length > 0) {
          setDevices(res.devices);
        } else {
          setDevices((prev) =>
            prev.map((d) => ({ ...d, isDefault: d.id === device.id }))
          );
        }
        setDefaultDeviceId(res.defaultDeviceId || device.id);
        setIsDevicePickerOpen(false);
        // Breve pausa para que el stream de audio de Chromium adopte el nuevo endpoint
        setTimeout(() => {
          soundService.playActivation?.();
        }, 120);
      } else {
        setDeviceError(t('soundExpanded.switchError'));
        soundService.playBack?.();
      }
    },
    [defaultDeviceId, isSwitchingDevice, t]
  );

  // Navegación con teclado y mando (Up/Down, Left/Right, Escape, Enter/Cross, X)
  useEffect(() => {
    if (!isOpen || Platform.OS !== 'web') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isDevicePickerOpen) {
        if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
          e.preventDefault();
          e.stopPropagation();
          closeDevicePicker();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          e.stopPropagation();
          if (devices.length > 0) {
            setDeviceFocusIndex((prev) => Math.max(0, prev - 1));
            soundService.playNavigation();
          }
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          e.stopPropagation();
          if (devices.length > 0) {
            setDeviceFocusIndex((prev) => Math.min(devices.length - 1, prev + 1));
            soundService.playNavigation();
          }
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'x' || e.key === 'X') {
          e.preventDefault();
          e.stopPropagation();
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          const target = devices[deviceFocusIndex];
          if (target) handleSelectDevice(target);
        }
        return;
      }

      if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        e.stopPropagation();
        soundService.playBack?.();
        onClose();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setFocusedRow((prev) => Math.max(0, prev - 1));
        soundService.playNavigation();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setFocusedRow((prev) => Math.min(2, prev + 1));
        soundService.playNavigation();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        if (focusedRow === 1) {
          const next = Math.max(0, Math.round((launcherVol - 0.05) * 100) / 100);
          soundService.setLauncherVolume(next);
          soundService.playNavigation();
        } else if (focusedRow === 2) {
          const next = Math.max(0, Math.round((gameVol - 0.05) * 100) / 100);
          soundService.setGameVolume(next);
          soundService.playNavigation();
        }
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        if (focusedRow === 1) {
          const next = Math.min(1, Math.round((launcherVol + 0.05) * 100) / 100);
          soundService.setLauncherVolume(next);
          soundService.playNavigation();
        } else if (focusedRow === 2) {
          const next = Math.min(1, Math.round((gameVol + 0.05) * 100) / 100);
          soundService.setGameVolume(next);
          soundService.playNavigation();
        }
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        if (focusedRow === 0) {
          openDevicePicker();
        } else if (focusedRow === 1) {
          soundService.setLauncherVolume(launcherVol > 0 ? 0 : 0.8);
          soundService.playActivation?.();
        } else {
          soundService.setGameVolume(gameVol > 0 ? 0 : 0.8);
          soundService.playActivation?.();
        }
      } else if (e.key === 'x' || e.key === 'X') {
        e.preventDefault();
        e.stopPropagation();
        if (focusedRow === 1) {
          soundService.setLauncherVolume(launcherVol > 0 ? 0 : 0.8);
          soundService.playActivation?.();
        } else if (focusedRow === 2) {
          soundService.setGameVolume(gameVol > 0 ? 0 : 0.8);
          soundService.playActivation?.();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [
    isOpen,
    isDevicePickerOpen,
    devices,
    deviceFocusIndex,
    focusedRow,
    launcherVol,
    gameVol,
    onClose,
    openDevicePicker,
    closeDevicePicker,
    handleSelectDevice,
  ]);

  const activeDevice =
    devices.find((d) => d.id === defaultDeviceId || d.isDefault) || devices[0] || null;
  const activeDeviceLabel =
    activeDevice?.description || activeDevice?.name || t('soundExpanded.defaultOutput');
  const activeDeviceIcon = getAudioDeviceIcon(activeDevice);

  const listMaxHeight = 360;

  return (
    <ControlPanel open={isOpen} index={6} onClose={onClose}>
          {isDevicePickerOpen ? (
            <>
              {/* Header de selección de dispositivo */}
              <View style={styles.header}>
                <View style={styles.pickerHeaderLeft}>
                  <TouchableOpacity
                    style={styles.headerBackBtn}
                    onPress={closeDevicePicker}
                    activeOpacity={0.7}
                  >
                    <Ionicons name="chevron-back" size={16} color="rgba(255,255,255,0.85)" />
                  </TouchableOpacity>
                  <Text style={styles.headerTitle} numberOfLines={1}>
                    {t('soundExpanded.selectDevice')}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.headerCloseBtn}
                  onPress={() => {
                    soundService.playBack?.();
                    onClose();
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="close" size={16} color="rgba(255,255,255,0.7)" />
                </TouchableOpacity>
              </View>

              {deviceError ? (
                <View style={styles.errorBanner}>
                  <Ionicons name="alert-circle-outline" size={16} color="#FF7B7B" />
                  <Text style={styles.errorText}>{deviceError}</Text>
                </View>
              ) : null}

              {devicesLoading && devices.length === 0 ? (
                <View style={styles.emptyState}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text style={styles.emptyStateText}>{t('soundExpanded.loadingDevices')}</Text>
                </View>
              ) : devices.length === 0 ? (
                <View style={styles.emptyState}>
                  <Ionicons name="volume-mute-outline" size={24} color="rgba(255,255,255,0.45)" />
                  <Text style={styles.emptyStateText}>{t('soundExpanded.noDevices')}</Text>
                </View>
              ) : (
                <ScrollView
                  ref={deviceScrollRef}
                  style={[styles.deviceListScroll, { maxHeight: listMaxHeight }]}
                  contentContainerStyle={styles.deviceListContent}
                  showsVerticalScrollIndicator={false}
                >
                  {devices.map((dev, idx) => {
                    const isSelected = dev.id === defaultDeviceId || dev.isDefault;
                    const isItemFocused = deviceFocusIndex === idx;
                    const primaryTitle = dev.description || dev.name;
                    const secondaryAdapter =
                      dev.adapter && dev.adapter !== primaryTitle ? dev.adapter : '';

                    return (
                      <TouchableOpacity
                        key={dev.id}
                        activeOpacity={0.8}
                        disabled={isSwitchingDevice}
                        onPress={() => {
                          setDeviceFocusIndex(idx);
                          handleSelectDevice(dev);
                        }}
                        {...(Platform.OS === 'web'
                          ? { onMouseEnter: () => setDeviceFocusIndex(idx) }
                          : {}) as any}
                        style={[
                          styles.deviceOptionRow,
                          isItemFocused && styles.deviceOptionRowFocused,
                        ]}
                      >
                        {isItemFocused && <Sweep direction={pickerDirection} outline />}
                        <View style={styles.deviceOptionLeft}>
                          <View
                            style={[
                              styles.deviceOptionIconWrap,
                              isSelected && styles.deviceOptionIconWrapActive,
                            ]}
                          >
                            <Ionicons
                              name={getAudioDeviceIcon(dev)}
                              size={18}
                              color={isSelected || isItemFocused ? '#FFFFFF' : 'rgba(255,255,255,0.75)'}
                            />
                          </View>
                          <View style={styles.deviceOptionTextWrap}>
                            <Text style={styles.deviceOptionTitle} numberOfLines={1}>
                              {primaryTitle}
                            </Text>
                            {secondaryAdapter ? (
                              <Text style={styles.deviceOptionSubtitle} numberOfLines={1}>
                                {secondaryAdapter}
                              </Text>
                            ) : null}
                          </View>
                        </View>

                        <View style={styles.deviceOptionRight}>
                          {isSelected ? (
                            <View style={styles.activeCheckWrap}>
                              <Text style={styles.activeBadgeText}>
                                {t('soundExpanded.activeDevice')}
                              </Text>
                              <Ionicons name="checkmark-circle" size={20} color="#66C0F4" />
                            </View>
                          ) : (
                            <Ionicons
                              name="ellipse-outline"
                              size={20}
                              color={isItemFocused ? 'rgba(255,255,255,0.6)' : 'rgba(255,255,255,0.22)'}
                            />
                          )}
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}

              <View style={styles.footerHints}>
                <View style={styles.hintItem}>
                  <PSIcon char={PSIcons.cross} size={15} color="rgba(255,255,255,0.75)" />
                  <Text style={styles.hintText}>{t('soundExpanded.hintSelect')}</Text>
                </View>
                <View style={styles.hintItem}>
                  <PSIcon char={PSIcons.circle} size={15} color="rgba(255,255,255,0.75)" />
                  <Text style={styles.hintText}>{t('soundExpanded.hintClose')}</Text>
                </View>
              </View>
            </>
          ) : (
            <>
              {/* Header Superior con título idéntico a PS5 */}
              <View style={styles.header}>
                <Text style={styles.headerTitle}>{t('soundExpanded.title')}</Text>
                <TouchableOpacity
                  style={styles.headerCloseBtn}
                  onPress={() => {
                    soundService.playBack?.();
                    onClose();
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="close" size={16} color="rgba(255,255,255,0.7)" />
                </TouchableOpacity>
              </View>

              {/* Fila Dispositivo de Salida (Interactiva: foco + clic para abrir lista) */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={openDevicePicker}
                {...(Platform.OS === 'web'
                  ? { onMouseEnter: () => setFocusedRow(0) }
                  : {}) as any}
                style={[
                  styles.outputDeviceRow,
                  focusedRow === 0 && styles.outputDeviceRowFocused,
                ]}
              >
                {focusedRow === 0 && <Sweep direction={direction} outline />}
                <View style={styles.outputDeviceLeft}>
                  <Ionicons
                    name={activeDeviceIcon}
                    size={26}
                    color="#FFFFFF"
                    style={{ marginRight: 10 }}
                  />
                  <Text style={styles.outputDeviceTitle}>{t('soundExpanded.outputDevice')}</Text>
                </View>
                <View style={styles.outputDeviceRight}>
                  <Text style={styles.outputDeviceValue} numberOfLines={1} ellipsizeMode="tail">
                    {activeDeviceLabel}
                  </Text>
                  <Ionicons
                    name="chevron-forward"
                    size={15}
                    color={focusedRow === 0 ? '#FFFFFF' : 'rgba(255,255,255,0.45)'}
                    style={{ marginLeft: 6 }}
                  />
                </View>
              </TouchableOpacity>

              {/* Subtítulo de sección */}
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>{t('soundExpanded.volumeSection')}</Text>
              </View>

              {/* Control 1: Volumen del launcher (ambiente e interfaz) */}
              <SoundSliderRow
                direction={direction}
                icon="volume-high"
                title={t('soundExpanded.launcherVolume')}
                subtitle={t('soundExpanded.launcherDesc')}
                value={launcherVol}
                isFocused={focusedRow === 1}
                onSelect={() => setFocusedRow(1)}
                onChange={handleUpdateLauncherVolume}
              />

              {/* Control 2: Volumen de juego (música al enfocar juegos) */}
              <SoundSliderRow
                direction={direction}
                icon="musical-notes"
                title={t('soundExpanded.gameVolume')}
                subtitle={t('soundExpanded.gameDesc')}
                value={gameVol}
                isFocused={focusedRow === 2}
                onSelect={() => setFocusedRow(2)}
                onChange={handleUpdateGameVolume}
              />

            </>
          )}
    </ControlPanel>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, height: 68 },
  pickerHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  headerBackBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  headerTitle: { fontSize: 24, fontFamily: 'SSTLight', color: '#d7d9df', flexShrink: 1 },
  headerCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  outputDeviceRow: { ...panelRow, justifyContent: 'space-between' },
  outputDeviceRowFocused: { backgroundColor: '#ffffff0b' },
  outputDeviceLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 10,
  },
  outputDeviceRight: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    justifyContent: 'flex-end',
  },
  outputDeviceTitle: {
    color: '#FFFFFF',
    fontSize: 24,
    fontFamily: 'SSTLight',
    letterSpacing: 0.2,
  },
  outputDeviceValue: {
    color: 'rgba(255, 255, 255, 0.68)',
    fontSize: 20,
    fontFamily: 'SSTLight',
    flexShrink: 1,
    textAlign: 'right',
  },
  deviceListScroll: {
    marginBottom: 6,
  },
  deviceListContent: {
    paddingBottom: 4,
  },
  deviceOptionRow: panelRow,
  deviceOptionRowFocused: { backgroundColor: '#ffffff0b' },
  deviceOptionLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  deviceOptionIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  deviceOptionIconWrapActive: {
    backgroundColor: 'rgba(102, 192, 244, 0.18)',
  },
  deviceOptionTextWrap: {
    flex: 1,
  },
  deviceOptionTitle: {
    color: '#FFFFFF',
    fontSize: 22,
    fontFamily: 'SSTLight',
    letterSpacing: 0.2,
  },
  deviceOptionSubtitle: {
    color: 'rgba(255, 255, 255, 0.45)',
    fontSize: 17,
    fontFamily: 'SSTLight',
    marginTop: 2,
  },
  deviceOptionRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  activeCheckWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  activeBadgeText: {
    color: '#66C0F4',
    fontSize: 16,
    fontFamily: 'SSTMedium',
  },
  emptyState: {
    paddingVertical: 28,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  emptyStateText: {
    color: 'rgba(255, 255, 255, 0.55)',
    fontSize: 13,
    fontFamily: 'SSTLight',
    textAlign: 'center',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 90, 90, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(255, 90, 90, 0.3)',
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  errorText: {
    color: '#FFB4B4',
    fontSize: 12,
    fontFamily: 'SSTLight',
    flex: 1,
  },
  sectionHeader: { paddingHorizontal: 20, marginTop: 18, marginBottom: 6 },
  sectionTitle: { fontSize: 20, color: '#b9bcc3', fontFamily: 'SSTLight' },
  sliderRowCard: { ...panelRow, gap: 20, minHeight: 102 },
  sliderRowCardFocused: { backgroundColor: '#ffffff0b' },
  sliderRowTop: { flex: 1 },
  sliderRowHeaderLeft: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  rowIconWrap: { width: 30, alignItems: 'center' },
  rowTextWrap: { flex: 1 },
  rowTitle: { color: '#fff', fontFamily: 'SSTLight', fontSize: 25 },
  rowSubtitle: { color: '#bec1c7', fontFamily: 'SSTLight', marginTop: 5, fontSize: 18 },
  sliderTrackContainer: { width: 205, height: 48, justifyContent: 'center', cursor: 'pointer', touchAction: 'none' } as any,
  sliderTrackBg: {
    width: '100%',
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    position: 'relative',
    justifyContent: 'center',
  },
  sliderTrackFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
    position: 'absolute',
    left: 0,
  } as any,
  sliderThumb: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#FFFFFF',
    top: -5,
    marginLeft: -7,
    // @ts-ignore
    boxShadow: '0 0 8px rgba(255, 255, 255, 0.5)',
  } as any,
  footerHints: {
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 16,
    marginTop: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  hintItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hintText: {
    color: 'rgba(255, 255, 255, 0.6)',
    fontSize: 12,
    fontFamily: 'SSTLight',
  },
});
