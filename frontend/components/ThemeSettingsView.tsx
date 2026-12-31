import { markThemesSeen, useThemeNotice } from '@/services/systemNotices';
import React, { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '@/contexts/LanguageContext';
import { useTheme } from '@/contexts/ThemeContext';
import { ACCENTS, DEFAULT_VISUAL_THEME_ID, VISUAL_THEMES } from '@/constants/themes';
import { soundService } from '@/services/soundService';
import AudioPackBrowser from './AudioPackBrowser';
import { SettingsColumns, useSettingsNavigation, type Row } from './settings/SettingsColumns';

type Props = {
  profile: string;
  showCatalog?: boolean;
  visible: boolean;
  gamepadConnected: boolean;
  onExit: () => void;
  s: (px: number) => number;
};

function ThemePreviewImage({ source, recyclingKey }: { source: any; recyclingKey: string }) {
  return (
    <Image
      source={source}
      recyclingKey={recyclingKey}
      style={[
        StyleSheet.absoluteFillObject,
        (Platform.OS === 'web' ? { imageRendering: 'auto' } : null) as any,
      ]}
      contentFit="cover"
      allowDownscaling
      cachePolicy="memory-disk"
      transition={150}
    />
  );
}

function VisualThemes({ s, visible, onExit, profile }: Pick<Props, 'profile' | 's' | 'visible' | 'onExit'>) {
  const { t } = useTranslation();
  const { visualThemeId, setVisualTheme } = useTheme();
  const sections = [
    { id: DEFAULT_VISUAL_THEME_ID, label: t('settings.visualThemeNone') },
    ...VISUAL_THEMES,
  ];
  const unseen = useThemeNotice(profile);
  const nav = useSettingsNavigation(onExit, Math.max(0, sections.findIndex(item => item.id === (unseen || visualThemeId))));
  React.useEffect(() => {
    if (visible) markThemesSeen(profile);
  }, [visible, profile]);
  const current = sections[nav.section];
  const preview = VISUAL_THEMES[nav.section - 1];
  const selected = current.id === visualThemeId;
  const rows = [{
    label: current.label,
    value: selected ? '✓  ' + t('settings.visualThemeActive') : t('common.select'),
    run: () => setVisualTheme(current.id),
  }];
  return (
    <SettingsColumns nav={nav} s={s} visible={visible} title={t('settings.visualTheme')} sections={sections} rows={rows}>
      <View style={{ width: '100%', aspectRatio: 16 / 9, marginTop: s(18), overflow: 'hidden',
        backgroundColor: 'rgba(255,255,255,0.04)', alignItems: 'center', justifyContent: 'center' }}>
        {preview ? (
          <>
            <ThemePreviewImage source={preview.background} recyclingKey={preview.id + '-bg'} />
            <ThemePreviewImage source={preview.foreground} recyclingKey={preview.id + '-fg'} />
          </>
        ) : <Ionicons name="image-outline" size={s(72)} color="rgba(255,255,255,0.35)" />}
      </View>
    </SettingsColumns>
  );
}

export default function ThemeSettingsView({ s, visible, gamepadConnected, onExit, profile, showCatalog }: Props) {
  const { t } = useTranslation();
  const {
    accentId, setAccent, visualThemeId, visualThemeOnlyHome, setVisualThemeOnlyHome,
    foregroundOverWidgets, setForegroundOverWidgets, audioPackName, musicPackName,
  } = useTheme();
  const nav = useSettingsNavigation<'audio'>(onExit);
  const [showVisual, setShowVisual] = useState(Boolean(showCatalog));
  if (showVisual) {
    return <VisualThemes profile={profile} s={s} visible={visible} onExit={() => { soundService.playBack(); setShowVisual(false); }} />;
  }

  const sections = [
    { label: t('settings.visualTheme') },
    { label: t('settings.accent') },
    { label: t('settings.audioPacks') },
  ];
  const visual = VISUAL_THEMES.find(item => item.id === visualThemeId);
  const audio = nav.page === 'audio';
  let rows: Row[];
  if (nav.section === 0) {
    rows = [{ label: t('settings.visualTheme'), hint: t('settings.visualThemeDesc'), value: visual?.label ?? t('settings.visualThemeNone'),
      run: () => setShowVisual(true) }];
    if (visual) rows.push(
      { label: t('settings.visualThemeOnlyHome'), hint: t('settings.visualThemeOnlyHomeDesc'),
        toggle: visualThemeOnlyHome, run: () => setVisualThemeOnlyHome(!visualThemeOnlyHome) },
      { label: t('settings.foregroundOverWidgets'), hint: t('settings.foregroundOverWidgetsDesc'),
        toggle: foregroundOverWidgets, run: () => setForegroundOverWidgets(!foregroundOverWidgets) },
    );
  } else if (nav.section === 1) {
    rows = ACCENTS.map(a => ({
      label: a.label, value: a.id === accentId ? '✓' : '', run: () => setAccent(a.id),
      leading: <View style={{ width: s(34), height: s(34), borderRadius: s(17), borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', backgroundColor: a.color }} />,
    }));
  } else {
    rows = audio ? [] : [{ label: t('settings.audioPacks'), hint: t('settings.audioPacksDesc'),
      value: [audioPackName, musicPackName].filter(Boolean).join(' · '), run: i => nav.open('audio', 0, i) }];
  }
  return (
    <SettingsColumns nav={nav} s={s} visible={visible && !audio} title={t('settings.themes')}
      sections={sections} rows={rows} pageLabel={t('settings.audioPacks')}>
      {audio && <AudioPackBrowser active={visible} gamepadConnected={gamepadConnected} onExit={nav.back} />}
    </SettingsColumns>
  );
}
