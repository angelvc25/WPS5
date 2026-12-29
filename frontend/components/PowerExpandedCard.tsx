import React, { useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { PSIcons } from '@/constants/psIcons';
import { useTranslation } from '@/contexts/LanguageContext';
import { TranslationKey } from '@/i18n/translations';
import { soundService } from '@/services/soundService';
import PSIcon from './PSIcon';
import { SpinningborderDiscover } from './SpinningborderDiscover';

export type PowerAction = 'shutdown' | 'restart' | 'close';

interface PowerOptionItem {
  action: PowerAction;
  icon: keyof typeof Ionicons.glyphMap;
  titleKey: TranslationKey;
  descKey: TranslationKey;
  accentColor: string;
}

const POWER_OPTIONS: PowerOptionItem[] = [
  {
    action: 'shutdown',
    icon: 'power-outline',
    titleKey: 'power.shutdownPc',
    descKey: 'power.shutdownPcDesc',
    accentColor: '#FF6B6B',
  },
  {
    action: 'restart',
    icon: 'refresh-outline',
    titleKey: 'power.restartPc',
    descKey: 'power.restartPcDesc',
    accentColor: '#66C0F4',
  },
  {
    action: 'close',
    icon: 'exit-outline',
    titleKey: 'power.closeAppOnly',
    descKey: 'power.closeAppOnlyDesc',
    accentColor: '#FFFFFF',
  },
];

interface PowerExpandedCardProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectAction: (action: PowerAction) => void;
  anchorLeft?: number;
  anchorTop?: number;
}

export default function PowerExpandedCard({
  isOpen,
  onClose,
  onSelectAction,
  anchorLeft,
  anchorTop,
}: PowerExpandedCardProps) {
  const { width: winW, height: winH } = useWindowDimensions();
  const { t } = useTranslation();

  const [focusedRow, setFocusedRow] = useState(0);
  const [shouldRender, setShouldRender] = useState(isOpen);

  const CARD_W = Math.round(Math.min(Math.max(winW * 0.24, 370), 450));

  const backdropOpacity = useSharedValue(0);
  const cardOpacity = useSharedValue(0);
  const cardTranslateY = useSharedValue(16);
  const cardScale = useSharedValue(0.96);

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
    } else {
      backdropOpacity.value = withTiming(0, { duration: 180, easing: Easing.in(Easing.cubic) });
      cardOpacity.value = withTiming(0, { duration: 160, easing: Easing.in(Easing.cubic) });
      cardTranslateY.value = withTiming(16, { duration: 180, easing: Easing.in(Easing.cubic) });
      cardScale.value = withTiming(0.97, { duration: 180, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(setShouldRender)(false);
      });
    }
  }, [isOpen]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: backdropOpacity.value }));
  const cardAnimStyle = useAnimatedStyle(() => ({
    opacity: cardOpacity.value,
    transform: [{ translateY: cardTranslateY.value }, { scale: cardScale.value }],
  }));

  const triggerAction = (action: PowerAction) => {
    soundService.playActivation?.();
    onClose();
    onSelectAction(action);
  };

  useEffect(() => {
    if (!isOpen || Platform.OS !== 'web') return;

    const handleKeyDown = (e: KeyboardEvent) => {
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
        setFocusedRow((prev) => Math.min(POWER_OPTIONS.length - 1, prev + 1));
        soundService.playNavigation();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        const selected = POWER_OPTIONS[focusedRow];
        if (selected) triggerAction(selected.action);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, focusedRow, onClose, onSelectAction]);

  if (!shouldRender) return null;

  const isAnchored = typeof anchorLeft === 'number' && typeof anchorTop === 'number' && anchorTop > 0;
  const clampedLeft = isAnchored
    ? Math.min(Math.max(anchorLeft! - CARD_W / 2, 20), winW - CARD_W - 20)
    : undefined;
  const bottomOffset = isAnchored ? Math.max(20, winH - anchorTop! + 16) : undefined;

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 1100 }]} pointerEvents={isOpen ? 'auto' : 'none'}>
      <Animated.View
        style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.58)' }, backdropStyle]}
      />
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />

      <View
        style={
          isAnchored
            ? [styles.anchorWrap, { left: clampedLeft, bottom: bottomOffset }]
            : styles.centerWrap
        }
        pointerEvents="box-none"
      >
        <Animated.View
          style={[
            styles.card,
            {
              width: CARD_W,
              // @ts-ignore web shadow
              boxShadow: '0 24px 60px rgba(0,0,0,0.85), 0 0 0 1px rgba(255,255,255,0.06)',
            },
            cardAnimStyle,
          ]}
        >
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{t('power.title')}</Text>
          </View>

          <View style={styles.optionsList}>
            {POWER_OPTIONS.map((opt, idx) => {
              const isFocused = focusedRow === idx;
              return (
                <TouchableOpacity
                  key={opt.action}
                  activeOpacity={0.85}
                  onPress={() => {
                    setFocusedRow(idx);
                    triggerAction(opt.action);
                  }}
                  {...(Platform.OS === 'web'
                    ? { onMouseEnter: () => setFocusedRow(idx) }
                    : {}) as any}
                  style={[styles.optionRow, isFocused && styles.optionRowFocused]}
                >
                  {isFocused && (
                    <SpinningborderDiscover
                      {...({
                        width: '100%',
                        height: '100%',
                        borderRadius: 12,
                      } as any)}
                    />
                  )}
                  <View style={styles.iconCircle}>
                    <Ionicons name={opt.icon} size={22} color={opt.accentColor} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.optionTitle}>{t(opt.titleKey)}</Text>
                    <Text style={styles.optionDesc}>{t(opt.descKey)}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={styles.footerHints}>
            <View style={styles.hintItem}>
              <PSIcon char={PSIcons.cross} size={16} color="rgba(255,255,255,0.9)" />
              <Text style={styles.hintText}>{t('common.confirm')}</Text>
            </View>
            <View style={styles.hintItem}>
              <PSIcon char={PSIcons.circle} size={16} color="rgba(255,255,255,0.9)" />
              <Text style={styles.hintText}>{t('common.back')}</Text>
            </View>
          </View>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  anchorWrap: { position: 'absolute' },
  centerWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: 'rgba(18, 21, 26, 1)',
    borderRadius: 10,
    overflow: 'hidden',
    paddingTop: 18,
    paddingHorizontal: 15,
    paddingBottom: 14,
  } as any,
  header: {
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  headerTitle: {
    color: '#ffffffb9',
    fontSize: 18,
    fontFamily: 'SSTLight',
    letterSpacing: 0.2,
  },
  optionsList: {
    gap: 8,
    marginBottom: 8,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderBottomWidth: 1,
    borderColor: 'rgba(255,255,255,0.06)',
    position: 'relative',
  },
  optionRowFocused: {
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.07)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: 'SSTRg',
    marginBottom: 2,
  },
  optionDesc: {
    color: 'rgba(255, 255, 255, 0.62)',
    fontSize: 13,
    fontFamily: 'SSTLight',
  },
  footerHints: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 20,
    paddingTop: 12,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.06)',
  },
  hintItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  hintText: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 15,
    fontFamily: 'SSTMedium',
  },
});
