import React, { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { FadeInRight } from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useTranslation } from '@/contexts/LanguageContext';
import { LANGUAGE_OPTIONS } from '@/i18n/translations';
import { quickGuide } from '@/i18n/quickGuide';
import { soundService } from '@/services/soundService';

const accents = {
  welcome: '#77d6ff', profile: '#bfaaff', avatar: '#ffbfa1', add: '#83eee2',
  import: '#83eee2', accounts: '#99caff', emulator: '#d3b2ff', metadata: '#ffbfa1',
  sources: '#83eee2', overlay: '#99caff', tips: '#d3b2ff', finish: '#99efc6',
};

const examples = {
  add: [['grid-outline', 'widgets.addGame'], ['game-controller-outline', 'Share'], ['keypad-outline', 'Home']],
  import: [['game-controller-outline', 'importGames.installed'], ['folder-open-outline', 'importGames.browse'], ['checkmark-circle-outline', 'importGames.review']],
  metadata: [['ellipsis-horizontal', '⋯'], ['create-outline', 'edit.title'], ['checkmark-circle-outline', 'common.save']],
  sources: [['document-text-outline', 'settings.fieldDescription', 'Steam'], ['image-outline', 'settings.cover', 'SteamGridDB']],
  overlay: [['toggle-outline', 'settings.enableOverlay'], ['game-controller-outline', 'settings.overlayCombo']],
} as const;

export default function QuickGuide({ firstRun = false, onFinish }: { firstRun?: boolean; onFinish: () => void }) {
  const { language, setLanguage, t } = useTranslation();
  const [page, setPage] = useState(0);
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 1920, height / 1080);
  const copy = quickGuide[language];
  const [heading, route, steps, topic] = copy.pages[page];
  const last = page === copy.pages.length - 1;
  const accent = accents[topic];
  const rows = topic in examples ? examples[topic as keyof typeof examples] : undefined;
  const chooseLanguage = firstRun && page === 0;
  function switchLanguage(delta: number) {
    const current = LANGUAGE_OPTIONS.findIndex(option => option.id === language);
    setLanguage(LANGUAGE_OPTIONS[(current + delta + LANGUAGE_OPTIONS.length) % LANGUAGE_OPTIONS.length].id);
    soundService.playNavigation();
  }
  function move(delta: number) {
    if (delta < 0) soundService.playBack();
    else soundService.playActivation();
    if (delta > 0 && last) onFinish();
    else setPage(Math.max(0, Math.min(copy.pages.length - 1, page + delta)));
  }
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    function handle(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      switch (event.key.toLowerCase()) {
        case 'enter': case ' ': move(1); break;
        case 'arrowright': if (!last) move(1); break;
        case 'arrowleft': if (page) move(-1); break;
        case 'arrowup': case 'arrowdown':
          if (chooseLanguage) switchLanguage(event.key === 'ArrowUp' ? -1 : 1);
          break;
        case 'escape': case 'b': case 'backspace':
          if (page) move(-1);
          else onFinish();
          break;
        case 's': onFinish(); break;
      }
    }
    window.addEventListener('keydown', handle, true);
    return () => window.removeEventListener('keydown', handle, true);
  });

  return (
    <Modal visible transparent animationType="fade" onRequestClose={Platform.OS === 'web' ? undefined : () => page ? move(-1) : onFinish()}>
      <LinearGradient colors={['#030810', '#0b172b', '#122641']} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 1920, height: 1080, position: 'absolute', transform: [{ scale }], paddingHorizontal: 154, paddingVertical: 90 }}>
          <View style={styles.row}>
            <Text style={{ fontSize: 34, fontFamily: 'SSTBold', color: 'white' }}>WPS5</Text>
            <Text style={[styles.label, { flex: 1, marginLeft: 28 }]}>{copy.title}</Text>
            <Pressable accessibilityRole="button" onPress={onFinish} style={{ padding: 16 }}>
              <Text style={styles.label}>Options / S    {copy.skip}   ›</Text>
            </Pressable>
          </View>
          <Animated.View key={page} entering={FadeInRight.duration(260)} style={[styles.row, { flex: 1, gap: 80 }]}>
            <View style={{ width: 872, gap: 32 }}>
              <Text style={{ color: accent, fontFamily: 'SSTRg', fontSize: 27 }}>{route}</Text>
              <Text accessibilityRole="header" style={{ fontFamily: 'SSTLight', color: '#fff', fontSize: 76, lineHeight: 89 }}>{heading}</Text>
              {steps.map((step, index) => (
                <View key={index} style={{ flexDirection: 'row', gap: 18 }}>
                  <Text style={{ fontFamily: 'SSTBold', fontSize: 26, lineHeight: 42, color: accent }}>
                    {topic === 'add' || topic === 'welcome' ? '•' : index + 1}
                  </Text>
                  <Text style={{ flex: 1, fontFamily: 'SSTLight', color: '#d9e3f3', fontSize: 30, lineHeight: 42 }}>{step}</Text>
                </View>
              ))}
              {chooseLanguage && (
                <Pressable onPress={() => switchLanguage(1)} style={[styles.row, { gap: 14, alignSelf: 'flex-start', paddingVertical: 14 }]}>
                  <Ionicons name="globe-outline" size={28} color={accent} />
                  <Text style={styles.label}>{LANGUAGE_OPTIONS.find(x => x.id === language)?.nativeName}   ↑ ↓</Text>
                </Pressable>
              )}
            </View>
            <View style={{ flex: 1, height: 620, alignItems: 'center', justifyContent: 'center' }}>
              {[590, 488, 382].map(size => (
                <View key={size} style={{ position: 'absolute', width: size, height: size, borderRadius: size / 2,
                  backgroundColor: accent + '09', borderColor: accent + '26', borderWidth: 1 }} />
              ))}
              {topic === 'profile' ? (
                <View style={[styles.row, { gap: 40 }]}>
                  <View style={{ width: 168, height: 168, borderRadius: 84, borderWidth: 3, borderColor: accent,
                    backgroundColor: '#303451', alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="add" color="white" size={85} />
                  </View>
                  <Image source={require('@/assets/images/userDefault.jpeg')} style={styles.avatar} />
                  <Image source={require('@/assets/images/userDefault.jpeg')} style={[styles.avatar, { opacity: 0.6 }]} />
                </View>
              ) : topic === 'avatar' ? (
                <View>
                  <Image source={require('@/assets/images/userDefault.jpeg')}
                    style={{ width: 298, height: 298, borderRadius: 149, borderColor: accent, borderWidth: 5 }} />
                  <View style={{ position: 'absolute', bottom: 0, right: 0, backgroundColor: '#f8faff',
                    padding: 24, borderRadius: 54 }}>
                    <Ionicons name="camera" size={55} color="#172639" />
                  </View>
                </View>
              ) : rows ? (
                <View style={{ gap: 14, backgroundColor: '#0e182cf5', padding: 26, width: 590, borderRadius: 24 }}>
                  {rows.map(([icon, label, value], i) => (
                    <View key={icon} style={[styles.row, { gap: 18, padding: 20, borderRadius: 12,
                      backgroundColor: i === 1 && !value ? '#fff' : '#ffffff0e' }]}>
                      <Ionicons name={icon} size={38} color={i === 1 && !value ? '#172639' : accent} />
                      <Text style={{ flex: 1, fontFamily: 'SSTRg', fontSize: 24, color: i === 1 && !value ? '#172639' : '#fff' }}>
                        {label === 'Share' || label === 'Home' || label === '⋯' ? label : t(label)}
                      </Text>
                      {value && <Text style={[styles.label, { color: accent }]}>{value}</Text>}
                    </View>
                  ))}
                </View>
              ) : topic === 'accounts' ? (
                <View style={[styles.row, { gap: 36 }]}>
                  <Image source={require('@/assets/images/Steamico.png')} contentFit="contain" style={styles.badge} />
                  <Ionicons name="link" color="white" size={58} />
                  <Image source={require('@/assets/images/Epicico.png')} contentFit="contain" style={styles.badge} />
                </View>
              ) : topic === 'emulator' ? (
                <Image source={require('@/assets/images/EmulatedGames.png')} contentFit="contain" style={{ width: 660, height: 440 }} />
              ) : (
                <Ionicons name={topic === 'welcome' ? 'game-controller-outline' : topic === 'tips' ? 'bulb-outline' : 'library-outline'} size={218} color={accent} />
              )}
            </View>
          </Animated.View>
          <View style={styles.row}>
            <Text style={[styles.label, { width: 105 }]}>{page + 1} / {copy.pages.length}</Text>
            {copy.pages.map(([title], i) => (
              <Pressable key={i} accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ selected: page === i }}
                onPress={() => setPage(i)} style={{ paddingVertical: 26, paddingRight: 12 }}>
                <View style={{ width: Math.floor(720 / copy.pages.length) - 12, height: 6, borderRadius: 3, backgroundColor: i <= page ? accent : '#ffffff32' }} />
              </Pressable>
            ))}
            <View style={{ flex: 1 }} />
            <Pressable onPress={() => page ? move(-1) : onFinish()} style={{ padding: 24, marginRight: 28 }}>
              <Text style={styles.label}>○   {page ? t('common.back') : copy.skip}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={() => move(1)} style={styles.next}>
              <Text style={{ fontFamily: 'SSTBold', color: '#0c1627', fontSize: 28 }}>✕   {last ? copy.finish : copy.next}</Text>
            </Pressable>
          </View>
        </View>
      </LinearGradient>
    </Modal>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  label: { fontSize: 26, fontFamily: 'SSTLight', color: '#dce6f6' },
  avatar: { width: 136, height: 136, borderRadius: 68 },
  badge: { width: 152, height: 152 },
  next: { backgroundColor: '#f6f9ff', borderRadius: 50, paddingVertical: 22, paddingHorizontal: 54 },
});
