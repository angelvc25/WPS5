import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useTranslation } from '@/contexts/LanguageContext';
import { testRaCredentials } from '@/services/retroAchievementsService';
import { soundService } from '@/services/soundService';
import { AnimatedSpinningBorderSettings as Border } from '../AnimatedSpinningBorders';
import type { ScaleFn } from './SettingsView.styles';

type Props = {
  s: ScaleFn;
  username?: string;
  apiKey?: string;
  onChange: (username: string, key: string) => void;
  onBack: () => void;
  children: React.ReactNode;
};

export function RetroAccountPanel({ s, username = '', apiKey = '', onChange, onBack, children }: Props) {
  const { t } = useTranslation();
  const [name, setName] = useState(username);
  const [key, setKey] = useState(apiKey);
  const [row, setRow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputs = useRef<(TextInput | null)[]>([]);
  const request = useRef(0);
  const linked = !!(username && apiKey);
  const last = linked ? 3 : 2;

  useEffect(() => () => { request.current++; }, []);

  async function save() {
    if (busy) return;
    const creds = { username: name.trim(), apiKey: key.trim() };
    if (!creds.username || !creds.apiKey) {
      setError(t('settings.achievementNotConfigured'));
      inputs.current[creds.username ? 1 : 0]?.focus();
      return;
    }
    setBusy(true);
    setError('');
    const ticket = ++request.current;
    const result = await testRaCredentials(creds).catch(() => ({ ok: false }));
    if (ticket !== request.current) return;
    setBusy(false);
    if (!result.ok) {
      setError(t('settings.achievementLoginError', { error: t('system.failed') }));
      return;
    }
    onChange(creds.username, creds.apiKey);
    onBack();
  }

  function activate(i: number) {
    if (busy) return;
    if (i < 2) inputs.current[i]?.focus();
    else if (i === 2) void save();
    else if (linked) {
      onChange('', '');
      onBack();
    }
  }

  useEffect(() => {
    function keyDown(event: KeyboardEvent) {
      const editing = inputs.current.some(input => input?.isFocused());
      if (editing && !['Escape', 'Enter', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      if (!['Escape', 'Enter', 'ArrowUp', 'ArrowDown', 'b', 'B'].includes(event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat) return;
      if (['Escape', 'b', 'B'].includes(event.key)) return onBack();
      if (busy) return;
      if (event.key === 'Enter' && !editing) return activate(row);
      const next = Math.max(0, Math.min(last, row + (event.key === 'ArrowUp' ? -1 : 1)));
      inputs.current[row]?.blur();
      setRow(next);
      if (editing && next < 2) inputs.current[next]?.focus();
      soundService.playNavigation();
    }
    window.addEventListener('keydown', keyDown, true);
    return () => window.removeEventListener('keydown', keyDown, true);
  });

  const body = { fontFamily: 'SSTLight', color: '#dedde0', fontSize: s(27), lineHeight: s(37) };
  const border = <Border size={s(240)} spread={s(2)} borderRadius={s(5)} />;
  return (
    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', marginHorizontal: '13%', gap: '7%' }}>
      {children}
      <ScrollView style={{ flex: 1, maxHeight: '100%' }} contentContainerStyle={{ gap: s(20), padding: s(12) }}>
        <Text style={body}>{t('settings.achievementDesc')}</Text>
        {[t('settings.achievementUsername'), t('settings.achievementApiKey')].map((label, i) => (
          <View key={i} style={{ gap: s(9) }}>
            <Text style={body}>{label}</Text>
            <View style={{ backgroundColor: 'rgba(0,0,0,0.4)' }}>
              {row === i && border}
              <TextInput ref={node => { inputs.current[i] = node; }} accessibilityLabel={label}
                style={[body, { paddingHorizontal: s(20), height: s(70) }]}
                placeholder={t(i ? 'settings.achievementApiKeyPlaceholder' : 'settings.achievementUsernamePlaceholder')}
                placeholderTextColor="#9898a1" secureTextEntry={i === 1} autoCorrect={false} autoCapitalize="none"
                editable={!busy} value={i ? key : name} onFocus={() => setRow(i)}
                onChangeText={value => { setError(''); if (i) setKey(value); else setName(value); }} />
            </View>
          </View>
        ))}
        <Text style={[body, { fontSize: s(21), color: '#b7b6bf' }]}>{t('settings.achievementGetApiKey')}</Text>
        {!!error && <Text accessibilityRole="alert" style={[body, { color: '#ffc2bc' }]}>{error}</Text>}
        <View style={{ flexDirection: 'row', gap: s(20) }}>
          {[t(linked ? 'common.save' : 'settings.link'), ...(linked ? [t('settings.unlink')] : [])].map((label, i) => (
            <Pressable key={label} disabled={busy} accessibilityRole="button" onPress={() => activate(i + 2)}
              onFocus={() => setRow(i + 2)}
              style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: s(70), borderRadius: s(36),
                backgroundColor: row === i + 2 ? '#efefef' : 'rgba(255,255,255,0.09)' }}>
              {row === i + 2 && <Border size={s(240)} spread={s(2)} borderRadius={s(36)} />}
              {busy && !i ? <ActivityIndicator color="#898990" /> :
                <Text style={[body, { color: row === i + 2 ? '#111' : '#eee' }]}>{label}</Text>}
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}
