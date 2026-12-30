import { useTranslation } from '@/contexts/LanguageContext';
import { fetchOnlineMe, updateOnlineProfile, type OnlineUser, type Visibility } from '@/services/onlineAccountService';
import { soundService } from '@/services/soundService';
import { toastService } from '@/services/toastService';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, Text, View } from 'react-native';
import { AnimatedSpinningBorderSettings as Border } from '../AnimatedSpinningBorders';
import type { ScaleFn } from './SettingsView.styles';

const fields = ['profileVisibility', 'libraryVisibility', 'trophiesVisibility', 'statusVisibility'] as const;
const choices: Visibility[] = ['public', 'friends', 'private'];

interface Props {
  user: OnlineUser | null;
  focused: boolean;
  onFocus: () => void;
  onBack: () => void;
  onSignIn: () => void;
  s: ScaleFn;
}

export function PrivacyPanel({ user, focused, onFocus, onBack, onSignIn, s }: Props) {
  const { t } = useTranslation();
  const labels = [t('privacy.profile'), t('privacy.games'), t('privacy.trophies'), t('privacy.status')];
  const audiences = { public: t('privacy.public'), friends: t('privacy.friends'), private: t('privacy.private') };
  const [row, setRow] = useState(0);
  const [option, setOption] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const field = fields[row];

  useEffect(() => {
    setOption(null);
    setRow(0);
    if (!user) return;
    let active = true;
    setRefreshing(true);
    fetchOnlineMe().finally(() => { if (active) setRefreshing(false); });
    return () => { active = false; };
  }, [user?.id]);

  function open(i: number) {
    if (!user) return onSignIn();
    if (saving || refreshing) return;
    const current = user[fields[i]];
    if (!current) return toastService.show(t('privacy.unsupported'));
    onFocus();
    setRow(i);
    setOption(choices.indexOf(current));
    soundService.playActivation();
  }

  async function save(value: Visibility) {
    if (!user || saving) return;
    if (value === user[field]) return setOption(null);
    setSaving(true);
    try {
      const saved = await updateOnlineProfile({ [field]: value });
      if (saved[field] !== value) throw new Error('Visibility not confirmed');
      setOption(null);
      toastService.show(t('onlineLibrary.visibilitySaved'));
    } catch {
      toastService.show(t('onlineLibrary.visibilityError'));
      setOption(null);
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    if (!focused) return;
    function keyDown(e: KeyboardEvent) {
      const key = e.key;
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape', 'b', 'B'].includes(key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (saving || (e.repeat && !key.startsWith('Arrow'))) return;
      if (['Escape', 'ArrowLeft', 'b', 'B'].includes(key)) {
        if (option === null) onBack();
        else setOption(null);
      } else if (key === 'Enter' || (key === 'ArrowRight' && option === null)) {
        if (option === null) open(row);
        else void save(choices[option]);
      } else if (user && (key === 'ArrowDown' || key === 'ArrowUp')) {
        const delta = key === 'ArrowDown' ? 1 : -1;
        if (option === null) setRow(Math.max(0, Math.min(fields.length - 1, row + delta)));
        else setOption(Math.max(0, Math.min(choices.length - 1, option + delta)));
        soundService.playNavigation();
      }
    }
    window.addEventListener('keydown', keyDown, true);
    return () => window.removeEventListener('keydown', keyDown, true);
  });

  const body = { fontFamily: 'SSTLight', color: '#e2e2e4', fontSize: s(28), lineHeight: s(41) };
  const border = <Border size={s(240)} spread={1.5} borderRadius={s(5)} />;
  return (
    <View style={{ flex: 1 }}>
      <Text style={[body, { marginBottom: s(44) }]}>{t(user ? 'privacy.intro' : 'privacy.signIn')}</Text>
      {(user ? labels : [t('account.login')]).map((label, i) => {
        const value = user?.[fields[i]];
        const selected = focused && row === i && option === null;
        return (
          <Pressable key={fields[i]} accessibilityRole="button" onPress={() => open(i)}
            onHoverIn={() => { onFocus(); setRow(i); }}
            style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: s(16), gap: s(18),
              minHeight: s(98), borderBottomWidth: 1, borderBottomColor: '#ffffff19',
              backgroundColor: selected ? '#ffffff10' : 'transparent' }}>
            {selected && border}
            <Text style={[body, { flex: 1 }]}>{label}</Text>
            {user && <Text style={[body, { fontSize: s(24), opacity: 0.78 }]}>{value ? audiences[value] : '—'}</Text>}
            {refreshing && user ? <ActivityIndicator color="white" /> :
              <Ionicons name={user ? 'chevron-down' : 'log-in-outline'} size={s(24)} color="#ccc" />}
          </Pressable>
        );
      })}
      {user && <Text style={[body, { fontSize: s(22), lineHeight: s(32), opacity: 0.7, marginTop: s(32) }]}>
        {fields.some(key => !user[key]) && !refreshing ? t('privacy.unsupported') : t('privacy.note')}
      </Text>}
      {user && option !== null && (
        <Modal transparent visible onRequestClose={() => { if (!saving) setOption(null); }}>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(4,6,10,0.72)' }}>
            <Pressable style={{ position: 'absolute', width: '100%', height: '100%' }}
              onPress={() => { if (!saving) setOption(null); }} accessibilityLabel={t('common.cancel')} />
            <View style={{ width: '44%', padding: s(50), backgroundColor: '#1b1d22' }}>
              <Text style={[body, { fontSize: s(34), marginBottom: s(32) }]}>{labels[row]}</Text>
              {choices.map((value, i) => (
                <Pressable key={value} disabled={saving} onPress={() => void save(value)}
                  onHoverIn={() => { if (!saving) setOption(i); }}
                  accessibilityRole="radio" accessibilityState={{ checked: user[field] === value }}
                  style={{ flexDirection: 'row', alignItems: 'center', height: s(86), paddingHorizontal: s(20),
                    backgroundColor: option === i ? '#ffffff10' : 'transparent' }}>
                  {option === i && border}
                  <Text style={[body, { flex: 1 }]}>{audiences[value]}</Text>
                  {saving && option === i ? <ActivityIndicator color="white" /> : user[field] === value &&
                    <Ionicons name="checkmark" size={s(30)} color="#fff" />}
                </Pressable>
              ))}
            </View>
          </View>
        </Modal>
      )}
    </View>
  );
}
