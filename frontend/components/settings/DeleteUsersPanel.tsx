import { useTranslation } from '@/contexts/LanguageContext';
import { deleteLocalProfile, localProfiles } from '@/services/localProfiles';
import { hasPin } from '@/services/profileLogin';
import { soundService } from '@/services/soundService';
import { toastService } from '@/services/toastService';
import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { AnimatedSpinningBorderSettings as Border } from '../AnimatedSpinningBorders';
import ProfilePinScreen from '../ProfilePinScreen';
import type { UserProfile } from '../UserSelectScreen';
import type { ScaleFn } from './SettingsView.styles';

interface Props {
  activeId?: string;
  focused: boolean;
  onFocus: () => void;
  onBack: () => void;
  onActiveDeleted: () => void;
  s: ScaleFn;
}

export function DeleteUsersPanel({ activeId, focused, onFocus, onBack, onActiveDeleted, s }: Props) {
  const { t } = useTranslation();
  const [users, setUsers] = useState(localProfiles);
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState<UserProfile | null>(null);
  const [yes, setYes] = useState(false);
  const [step, setStep] = useState<'confirm' | 'pin' | 'saving'>('confirm');
  const rows = useRef<(View | null)[]>([]);
  const saving = useRef(false);

  useEffect(() => {
    if (focused && !target) {
      const row = rows.current[index] as unknown as HTMLElement | null;
      row?.scrollIntoView?.({ block: 'nearest' });
    }
  }, [focused, index, target]);

  function ask(i: number) {
    if (!users[i] || target) return;
    onFocus();
    setIndex(i);
    setYes(false);
    setStep('confirm');
    setTarget(users[i]);
    soundService.playActivation();
  }

  function cancel() {
    if (saving.current) return;
    setTarget(null);
    soundService.playBack();
  }

  async function remove(user: UserProfile) {
    if (saving.current) return;
    saving.current = true;
    setStep('saving');
    try {
      const remaining = await deleteLocalProfile(user.id);
      setUsers(remaining);
      setIndex(i => Math.max(0, Math.min(i, remaining.length - 1)));
      if (user.id === activeId) onActiveDeleted();
      else toastService.show(t('userSelect.profileDeleted', { name: user.name }));
    } catch {
      toastService.show(t('users.deleteError'));
    } finally {
      saving.current = false;
      setTarget(null);
      setStep('confirm');
    }
  }

  function confirm() {
    if (!target || step !== 'confirm') return;
    if (hasPin(target.id)) setStep('pin');
    else void remove(target);
  }

  useEffect(() => {
    if (!focused || (target && step === 'pin')) return;
    function keyDown(e: KeyboardEvent) {
      const key = e.key;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (saving.current || (e.repeat && !key.startsWith('Arrow'))) return;
      const back = key === 'Escape' || key === 'b' || key === 'B';
      if (target) {
        if (back) cancel();
        else if (key === 'ArrowLeft' || key === 'ArrowRight') {
          setYes(key === 'ArrowRight');
          soundService.playNavigation();
        } else if (key === 'Enter') {
          if (yes) confirm();
          else cancel();
        }
      } else if (back || key === 'ArrowLeft') onBack();
      else if (key === 'Enter') ask(index);
      else if (key === 'ArrowUp' || key === 'ArrowDown') {
        setIndex(i => Math.max(0, Math.min(users.length - 1, i + (key === 'ArrowUp' ? -1 : 1))));
        soundService.playNavigation();
      }
    }
    window.addEventListener('keydown', keyDown, true);
    return () => window.removeEventListener('keydown', keyDown, true);
  });

  const body = { fontFamily: 'SSTLight', color: '#e2e2e4', fontSize: s(28), lineHeight: s(41) };
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <Text style={[body, { marginBottom: s(44) }]}>{t('users.select')}</Text>
      <ScrollView style={{ marginHorizontal: -s(8) }} contentContainerStyle={{ padding: s(8) }}>
        {users.map((user, i) => {
          const avatar = user.settings?.useSteamAvatar && user.steamAvatarUrl
            ? user.steamAvatarUrl : user.avatarBase64 || user.avatar;
          const selected = focused && index === i && !target;
          return (
            <Pressable key={user.id} ref={node => { rows.current[i] = node; }}
              onHoverIn={() => { if (!target) { onFocus(); setIndex(i); } }}
              onPress={() => ask(i)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: s(20), paddingHorizontal: s(16),
                backgroundColor: selected ? '#ffffff10' : 'transparent' }}>
              {selected && <Border size={s(240)} spread={1.5} borderRadius={s(5)} />}
              <Image source={{ uri: avatar }} contentFit="cover"
                style={{ width: s(48), height: s(48), borderRadius: s(24), backgroundColor: '#ffffff18' }} />
              <View style={{ flex: 1, height: s(98), justifyContent: 'center',
                borderBottomWidth: 1, borderBottomColor: '#ffffff19' }}>
                <Text numberOfLines={1} style={body}>{user.name}</Text>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
      {target && (
        <Modal transparent visible onRequestClose={cancel}>
          {step === 'pin' ? (
            <View style={{ flex: 1, paddingHorizontal: '4%', paddingVertical: '3%', backgroundColor: '#101218fa' }}>
              <ProfilePinScreen id={target.id} user={target} action="delete"
                onCancel={cancel} onDone={() => void remove(target)} />
            </View>
          ) : (
            <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: 'rgba(4,6,10,0.72)' }}>
              <View style={{ width: '49%', maxHeight: '90%', paddingHorizontal: s(72), paddingVertical: s(56),
                backgroundColor: '#1b1d22', gap: s(40) }}>
                <Text style={[body, { fontSize: s(42), lineHeight: s(54) }]}>{t('users.deleteTitle')}</Text>
                <ScrollView contentContainerStyle={{ paddingHorizontal: s(18), gap: s(22) }}>
                  <Text style={body}>{t('users.removeName', { name: target.name })}</Text>
                  <Text style={body}>{t('users.warning')}</Text>
                  <Text style={body}>{t('users.continue')}</Text>
                </ScrollView>
                {step === 'saving' ? <ActivityIndicator size="large" color="white" /> : (
                  <View style={{ flexDirection: 'row', gap: s(18) }}>
                    {[false, true].map(choice => {
                      const selected = choice === yes;
                      return (
                        <Pressable key={String(choice)} accessibilityRole="button"
                          onHoverIn={() => setYes(choice)} onPress={choice ? confirm : cancel}
                          style={{ flex: 1, height: s(72), borderRadius: s(36), alignItems: 'center',
                            justifyContent: 'center', backgroundColor: selected ? '#e4e4e4' : '#ffffff10' }}>
                          {selected && <Border size={s(220)} spread={s(5)} borderRadius={s(42)} />}
                          <Text style={[body, { fontFamily: 'SSTMedium', color: selected ? '#111' : '#eee' }]}>
                            {t(choice ? 'users.yes' : 'users.no')}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                )}
              </View>
            </View>
          )}
        </Modal>
      )}
    </View>
  );
}
