import React, { useEffect, useState } from 'react';
import QuickGuide from '../QuickGuide';
import { quickGuide } from '@/i18n/quickGuide';
import { Linking, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '@/contexts/LanguageContext';

interface SettingsGuideScreenProps {
  styles: any;
  s: (px: number) => number;
  onBack: () => void;
}

export function SettingsGuideScreen({ styles, s, onBack }: SettingsGuideScreenProps) {
  const { t, language } = useTranslation();
  const [showGuide, setShowGuide] = useState(false);
  useEffect(() => {
    if (showGuide || typeof window === 'undefined') return;
    function openGuide(e: KeyboardEvent) {
      if (e.key !== 'Enter' || e.repeat) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setShowGuide(true);
    }
    window.addEventListener('keydown', openGuide, true);
    return () => window.removeEventListener('keydown', openGuide, true);
  }, [showGuide]);

  return (
    <View style={styles.contentWrapper}>
      <View style={styles.subScreenHeader}>
        <TouchableOpacity style={styles.backButtonInline} onPress={onBack}>
          <Ionicons name="arrow-back" size={s(24)} color="#FFF" />
        </TouchableOpacity>
        <Text style={styles.subScreenHeaderTitle}>{t('settings.userGuide')}</Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollBody} showsVerticalScrollIndicator={false}>
        <TouchableOpacity onPress={() => setShowGuide(true)}
          style={[styles.supportLinkBtn, { alignSelf: 'center', marginBottom: s(24), borderWidth: 2, borderColor: '#c6e4ff' }]}>
          <Ionicons name="compass-outline" size={s(28)} color="#fff" />
          <Text style={styles.supportLinkBtnText}>{quickGuide[language].title}   ✕</Text>
        </TouchableOpacity>
        {showGuide && <QuickGuide onFinish={() => setShowGuide(false)} />}
        <View style={styles.supportMessageContainer}>
          <Ionicons
            name="heart-circle-sharp"
            size={s(64)}
            color="#FF3B30"
            style={{ marginBottom: 16, alignSelf: 'center' }}
          />
          <Text style={styles.supportTextMain}>{t('settings.thanks')}</Text>
          <Text style={styles.supportTextSub}>{t('settings.supportBody')}</Text>
        </View>

        <View style={styles.supportLinksRow}>
          <TouchableOpacity
            style={styles.supportLinkBtn}
            onPress={() => Linking.openURL('https://patreon.com/WPS5')}
          >
            <Ionicons name="logo-octocat" size={s(22)} color="#FF4500" />
            <Text style={styles.supportLinkBtnText}>Patreon</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.supportLinkBtn}
            onPress={() => Linking.openURL('https://github.com/angelvc25/WPS5')}
          >
            <Ionicons name="logo-github" size={s(22)} color="#FFF" />
            <Text style={styles.supportLinkBtnText}>GitHub</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.supportLinkBtn}
            onPress={() => Linking.openURL('https://www.youtube.com/@Re-Devs')}
          >
            <Ionicons name="logo-youtube" size={s(22)} color="#FF0000" />
            <Text style={styles.supportLinkBtnText}>YouTube</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.patronsSection}>
          <Text style={styles.sectionLabel}>{t('settings.patrons')}</Text>
          <View style={styles.patronsListGrid}>
            {['angelvc25', 'Crizz_Vc', 'WPS5 Community'].map((name, idx) => (
              <View key={idx} style={styles.patronCard}>
                <Ionicons name="star" size={s(14)} color="#FFCC00" />
                <Text style={styles.patronName}>{name}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}
