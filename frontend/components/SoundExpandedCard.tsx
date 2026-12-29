import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
  runOnJS,
} from 'react-native-reanimated';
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
  anchorLeft?: number;
  anchorTop?: number;
}

interface SliderRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  subtitle?: string;
  value: number; // 0.0 to 1.0
  isFocused: boolean;
  onSelect: () => void;
  onChange: (val: number) => void;
}

function SoundSliderRow({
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
      <View style={styles.sliderRowTop}>
        <View style={styles.sliderRowHeaderLeft}>
          <View style={styles.rowIconWrap}>
            <Ionicons name={icon} size={20} color="#FFFFFF" />
          </View>
          <View style={styles.rowTextWrap}>
            <Text style={styles.rowTitle}>{title}</Text>
            {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
          </View>
        </View>
        <Text style={[styles.percentageText, isFocused && styles.percentageTextFocused]}>
          {percentage}%
        </Text>
      </View>

      <View
        ref={containerRef}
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

const DEVICE_ROW_ESTIMATED_HEIGHT = 60;

export default function SoundExpandedCard({
  isOpen,
  onClose,
  anchorLeft = 0,
  anchorTop = 0,
}: SoundExpandedCardProps) {
  const { width: winW, height: winH } = useWindowDimensions();
  const { t } = useTranslation();

  const [launcherVol, setLauncherVol] = useState(() => soundService.getLauncherVolume());
  const [gameVol, setGameVol] = useState(() => soundService.getGameVolume());
  const [focusedRow, setFocusedRow] = useState(0); // 0 = Output Device, 1 = Launcher, 2 = Game
  const [shouldRender, setShouldRender] = useState(isOpen);

  // Estado del selector de dispositivos de salida
  const [isDevicePickerOpen, setIsDevicePickerOpen] = useState(false);
  const [devices, setDevices] = useState<AudioOutputDevice[]>([]);
  const [defaultDeviceId, setDefaultDeviceId] = useState<string>('');
  const [devicesLoading, setDevicesLoading] = useState(false);
  const [isSwitchingDevice, setIsSwitchingDevice] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [deviceFocusIndex, setDeviceFocusIndex] = useState(0);

  const deviceScrollRef = useRef<ScrollView | null>(null);

  const CARD_W = Math.round(Math.min(Math.max(winW * 0.25, 380), 460));

  const backdropOpacity = useSharedValue(0);
  const cardOpacity = useSharedValue(0);
  const cardTranslateY = useSharedValue(16);
  const cardScale = useSharedValue(0.96);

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
    if (isOpen) setShouldRender(true);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      backdropOpacity.value = withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) });
      cardOpacity.value = withTiming(1, { duration: 240, easing: Easing.out(Easing.cubic) });
      cardTranslateY.value = withTiming(0, { duration: 300, easing: Easing.out(Easing.cubic) });
      cardScale.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) });
      setFocusedRow(0);
      setIsDevicePickerOpen(false);
      setDeviceError(null);
      refreshDevices(true);
    } else {
      setIsDevicePickerOpen(false);
      backdropOpacity.value = withTiming(0, { duration: 180, easing: Easing.in(Easing.cubic) });
      cardOpacity.value = withTiming(0, { duration: 160, easing: Easing.in(Easing.cubic) });
      cardTranslateY.value = withTiming(16, { duration: 180, easing: Easing.in(Easing.cubic) });
      cardScale.value = withTiming(0.97, { duration: 180, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(setShouldRender)(false);
      });
    }
  }, [isOpen, refreshDevices]);

  // Mantener visible el dispositivo enfocado dentro del ScrollView
  useEffect(() => {
    if (!isDevicePickerOpen || devices.length === 0) return;
    const y = Math.max(0, deviceFocusIndex * DEVICE_ROW_ESTIMATED_HEIGHT - DEVICE_ROW_ESTIMATED_HEIGHT);
    deviceScrollRef.current?.scrollTo({ y, animated: true });
  }, [deviceFocusIndex, isDevicePickerOpen, devices.length]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.value }));
  const cardAnimStyle = useAnimatedStyle(() => ({
    opacity: cardOpacity.value,
    transform: [{ translateY: cardTranslateY.value }, { scale: cardScale.value }],
  }));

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

  if (!shouldRender) return null;

  const activeDevice =
    devices.find((d) => d.id === defaultDeviceId || d.isDefault) || devices[0] || null;
  const activeDeviceLabel =
    activeDevice?.description || activeDevice?.name || t('soundExpanded.defaultOutput');
  const activeDeviceIcon = getAudioDeviceIcon(activeDevice);

  const clampedLeft =
    anchorLeft > 0
      ? Math.min(Math.max(anchorLeft - CARD_W / 2, 20), winW - CARD_W - 20)
      : (winW - CARD_W) / 2;
  const bottomOffset = anchorTop > 0 ? Math.max(20, winH - anchorTop + 16) : 90;
  const listMaxHeight = Math.min(310, Math.max(180, Math.round(winH * 0.42)));

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 50 }]} pointerEvents={isOpen ? 'auto' : 'none'}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.55)' }, backdropStyle]} />
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

      <View style={[styles.anchorWrap, { left: clampedLeft, bottom: bottomOffset }]} pointerEvents="box-none">
        <Animated.View style={[styles.card, { width: CARD_W }, cardAnimStyle]}>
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
                <View style={styles.outputDeviceLeft}>
                  <Ionicons
                    name={activeDeviceIcon}
                    size={18}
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
                icon="musical-notes"
                title={t('soundExpanded.gameVolume')}
                subtitle={t('soundExpanded.gameDesc')}
                value={gameVol}
                isFocused={focusedRow === 2}
                onSelect={() => setFocusedRow(2)}
                onChange={handleUpdateGameVolume}
              />

              {/* Footer con pistas de control PlayStation */}
              <View style={styles.footerHints}>
                {focusedRow === 0 ? (
                  <View style={styles.hintItem}>
                    <PSIcon char={PSIcons.cross} size={15} color="rgba(255,255,255,0.7)" />
                    <Text style={styles.hintText}>{t('soundExpanded.hintSelect')}</Text>
                  </View>
                ) : (
                  <View style={styles.hintItem}>
                    <PSIcon char={PSIcons.dpadLeft} size={13} color="rgba(255,255,255,0.7)" />
                    <PSIcon char={PSIcons.dpadRight} size={13} color="rgba(255,255,255,0.7)" />
                    <Text style={styles.hintText}>{t('soundExpanded.hintAdjust')}</Text>
                  </View>
                )}
                <View style={styles.hintItem}>
                  <PSIcon char={PSIcons.circle} size={15} color="rgba(255,255,255,0.7)" />
                  <Text style={styles.hintText}>{t('soundExpanded.hintClose')}</Text>
                </View>
              </View>
            </>
          )}
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchorWrap: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  card: {
    backgroundColor: 'rgba(18, 21, 26, 0.97)',
    borderRadius: 12,
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 12,
    // @ts-ignore web shadow
    boxShadow: '0 24px 60px rgba(0,0,0,0.85), 0 0 0 1px rgba(255,255,255,0.06)',
  } as any,
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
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
  headerTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontFamily: 'SSTRg',
    letterSpacing: 0.3,
    flexShrink: 1,
  },
  headerCloseBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  outputDeviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    marginBottom: 16,
  },
  outputDeviceRowFocused: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderColor: 'rgba(255, 255, 255, 0.32)',
  },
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
    fontSize: 14,
    fontFamily: 'SSTLight',
    letterSpacing: 0.2,
  },
  outputDeviceValue: {
    color: 'rgba(255, 255, 255, 0.68)',
    fontSize: 13,
    fontFamily: 'SSTLight',
    flexShrink: 1,
    textAlign: 'right',
  },
  deviceListScroll: {
    marginBottom: 6,
  },
  deviceListContent: {
    gap: 6,
    paddingBottom: 4,
  },
  deviceOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.025)',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  deviceOptionRowFocused: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderColor: 'rgba(255, 255, 255, 0.32)',
  },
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
    fontSize: 14,
    fontFamily: 'SSTLight',
    letterSpacing: 0.2,
  },
  deviceOptionSubtitle: {
    color: 'rgba(255, 255, 255, 0.45)',
    fontSize: 11,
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
    fontSize: 11,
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
  sectionHeader: {
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  sectionTitle: {
    color: 'rgba(255, 255, 255, 0.45)',
    fontSize: 12,
    fontFamily: 'SSTLight',
    letterSpacing: 0.5,
  },
  sliderRowCard: {
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.02)',
    borderWidth: 1,
    borderColor: 'transparent',
    marginBottom: 10,
  },
  sliderRowCardFocused: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
    borderColor: 'rgba(255, 255, 255, 0.25)',
  },
  sliderRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sliderRowHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  rowIconWrap: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  rowTextWrap: {
    flex: 1,
  },
  rowTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontFamily: 'SSTLight',
    letterSpacing: 0.2,
  },
  rowSubtitle: {
    color: 'rgba(255, 255, 255, 0.45)',
    fontSize: 11,
    fontFamily: 'SSTLight',
    marginTop: 1,
  },
  percentageText: {
    color: 'rgba(255, 255, 255, 0.65)',
    fontSize: 13,
    fontFamily: 'SSTMedium',
    minWidth: 38,
    textAlign: 'right',
  },
  percentageTextFocused: {
    color: '#FFFFFF',
  },
  sliderTrackContainer: {
    height: 22,
    justifyContent: 'center',
    // @ts-ignore
    cursor: 'pointer',
    touchAction: 'none',
  },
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
