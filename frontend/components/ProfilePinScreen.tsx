import { PSIcons, PS_ICON_FONT } from '@/constants/psIcons';
import { useTranslation } from '@/contexts/LanguageContext';
import { removePin, retrySeconds, savePin, verifyPin } from '@/services/profileLogin';
import { Image } from 'expo-image';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, Text, useWindowDimensions, View } from 'react-native';
import { AnimatedSpinningBorderSettings as Border } from './AnimatedSpinningBorders';
import type { UserProfile } from './UserSelectScreen';

export type PinAction = 'create' | 'change' | 'remove' | 'unlock' | 'delete';
interface Props {
  id: string;
  user?: UserProfile;
  action: PinAction;
  onDone: () => void;
  onCancel: () => void;
}

// Standard Gamepad button indices, arranged in keypad order.
const buttons = [14, 12, 15, 13, 5, 7, 4, 6, 3, 2];
const icons = [PSIcons.dpadLeft, PSIcons.dpadUp, PSIcons.dpadRight, PSIcons.dpadDown,
  // The PIN font renders the L1 and R1 glyphs under opposite keys.
  PSIcons.l1, PSIcons.r2, PSIcons.r1, PSIcons.l2, PSIcons.triangle, PSIcons.square];
const digits = '1234567890';

export default function ProfilePinScreen({ id, user, action, onDone, onCancel }: Props) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const s = (n: number) => Math.round(n * Math.min(width / 1920, height / 1080));
  const [step, setStep] = useState<'current' | 'create' | 'confirm'>(action === 'create' ? 'create' : 'current');
  const [value, setValue] = useState('');
  const first = useRef('');
  const busy = useRef(false);
  const [error, setError] = useState('');
  const [wait, setWait] = useState(0);
  const [controller, setController] = useState(false);
  const [pad, setPad] = useState(false);
  const [focus, setFocus] = useState(0);

  useEffect(() => {
    if (step !== 'current') return;
    function refresh() {
      try { setWait(retrySeconds(id)); }
      catch { setError(t('login.error')); }
    }
    refresh();
    const timer = setInterval(refresh, 1000);
    return () => clearInterval(timer);
  }, [id, step, t]);

  async function enter(digit: string) {
    if (busy.current || wait) return;
    setError('');
    const pin = value + digit;
    setValue(pin);
    if (pin.length < 4) return;
    busy.current = true;
    try {
      if (step === 'current') {
        if (!await verifyPin(id, pin)) {
          setWait(retrySeconds(id));
          setError(t('login.wrong'));
        } else if (action === 'change') setStep('create');
        else {
          if (action === 'remove') removePin(id);
          onDone();
        }
      } else if (step === 'create') {
        first.current = pin;
        setStep('confirm');
      } else if (first.current !== pin) {
        first.current = '';
        setError(t('login.mismatch'));
        setStep('create');
      } else {
        await savePin(id, pin);
        onDone();
      }
    } catch {
      setError(t('login.error'));
    } finally {
      busy.current = false;
      setValue('');
    }
  }

  function command(key: string) {
    if (busy.current) return;
    if (key === 'Escape') return onCancel();
    if (key === 'Backspace') return setValue(v => v.slice(0, -1));
    if (key === 's') return setPad(v => !v);
    if (/^\d$/.test(key)) return void enter(key);
    if (!pad) {
      const index = ['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'e', 'c', 'q', 'z', 't', 'x'].indexOf(key);
      if (index >= 0) void enter(digits[index]);
      return;
    }
    if (key === 'Enter') void enter(digits[focus]);
    if (key === 'ArrowUp' && focus >= 3) setFocus(focus === 9 ? 7 : focus - 3);
    if (key === 'ArrowDown' && focus < 9) setFocus(Math.min(9, focus + 3));
    if (key === 'ArrowLeft' && focus % 3) setFocus(focus - 1);
    if (key === 'ArrowRight' && focus < 9 && focus % 3 !== 2) setFocus(focus + 1);
  }

  const latest = useRef(command);
  latest.current = command;
  useEffect(() => {
    // Read edges directly so a held D-pad button never repeats a PIN digit.
    function keydown(e: KeyboardEvent & { fromGamepad?: boolean }) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat && !e.fromGamepad) latest.current(e.key);
    }
    let frame: number;
    let previous: boolean[] | undefined;
    function poll() {
      const gp = Array.from(navigator.getGamepads?.() || []).find(Boolean);
      const pressed = gp?.buttons.map(b => b.pressed);
      if (Boolean(pressed) !== Boolean(previous)) setController(Boolean(pressed));
      if (previous && pressed && document.hasFocus()) {
        const i = pressed.findIndex((down, index) => down && !previous?.[index]);
        if (i === 1) latest.current('Escape');
        else if (i === 9) latest.current('s');
        else if (i === 0) latest.current(pad ? 'Enter' : 'Backspace');
        else if (pad && i === 2) latest.current('Backspace');
        else if (buttons.includes(i)) {
          const index = buttons.indexOf(i);
          if (!pad) latest.current(digits[index]);
          else if (index < 4) latest.current(['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown'][index]);
        }
      }
      previous = pressed;
      frame = requestAnimationFrame(poll);
    }
    window.addEventListener('keydown', keydown, true);
    frame = requestAnimationFrame(poll);
    return () => {
      window.removeEventListener('keydown', keydown, true);
      cancelAnimationFrame(frame);
    };
  }, [pad]);

  const text = { fontFamily: 'SSTLight', color: '#eee', fontSize: s(29) };
  const prompt = step === 'current' && user ? (action === 'delete' ? 'login.delete' : 'login.unlock') :
    step === 'current' ? 'login.current' : step === 'create' ? 'login.create' : 'login.confirm';
  const avatar = user?.settings?.useSteamAvatar && user.steamAvatarUrl
    ? user.steamAvatarUrl : user?.avatarBase64 || user?.avatar;
  function button(icon: string, keyboard: string) {
    return controller ? <Text style={{ fontFamily: PS_ICON_FONT }}>{icon}</Text> : keyboard;
  }
  const hint = { ...text, fontSize: s(22), fontFamily: 'SSTMedium', padding: s(12) };
  return (
    <View style={{ flex: 1 }}>
      <Text style={[text, { fontSize: s(43), marginLeft: s(22), marginTop: s(18) }]}>{t('login.title')}</Text>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={text}>{t(prompt)}</Text>
        <Text accessibilityLiveRegion="polite" style={[text, { color: '#ffbbc0', height: s(82), paddingTop: s(14) }]}>
          {wait ? t('login.wait', { seconds: wait }) : error}
        </Text>
        <View style={{ flexDirection: 'row', gap: s(130), alignItems: 'flex-start' }}>
          {user && <View style={{ alignItems: 'center', width: s(270), gap: s(18) }}>
            <Image source={{ uri: avatar }} style={{ width: s(252), height: s(252), borderRadius: s(126) }} />
            <Text style={text} numberOfLines={1}>{user.name}</Text>
          </View>}
          <View style={{ width: s(432), gap: s(20) }}>
            <View style={{ flexDirection: 'row', gap: s(16) }}>
              {[0, 1, 2, 3].map(i => (
                <View key={i} style={{ flex: 1, height: s(76), alignItems: 'center', justifyContent: 'center',
                  borderBottomWidth: s(3), borderBottomColor: '#ffffff38' }}>
                  {i === value.length && <Border size={s(135)} spread={s(5)} borderRadius={s(5)} />}
                  <Text style={[text, { fontSize: s(54), fontFamily: 'SSTMedium' }]}>{i < value.length ? '*' : ''}</Text>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center',
              backgroundColor: 'rgba(0,0,0,0.27)', padding: s(18) }}>
              {Array.from(digits, (digit, i) => (
                <Pressable key={digit} onPress={() => void enter(digit)} accessibilityLabel={digit}
                  style={{ width: '33%', height: s(86), flexDirection: 'row', alignItems: 'center',
                    justifyContent: 'center', gap: s(18), backgroundColor: pad && focus === i ? '#ffffff35' : 'transparent' }}>
                  <Text style={[text, { fontFamily: 'SSTMedium', fontSize: s(35) }]}>{digit}</Text>
                  {!pad && <Text style={{ fontFamily: PS_ICON_FONT, color: '#ddd', fontSize: s(35) }}>{icons[i]}</Text>}
                </Pressable>
              ))}
            </View>
          </View>
        </View>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: s(30) }}>
        <Pressable onPress={() => command('Escape')}><Text style={hint}>{button(PSIcons.circle, 'Esc')}  ·  {t('common.back')}</Text></Pressable>
        <Pressable onPress={() => command('Backspace')}><Text style={hint}>{button(pad ? PSIcons.square : PSIcons.cross, '⌫')}  ·  {t('login.erase')}</Text></Pressable>
        <Pressable onPress={() => command('s')}><Text style={hint}>{button(PSIcons.menuDots, 'S')}  ·  {t(pad ? 'login.shortcuts' : 'login.pad')}</Text></Pressable>
      </View>
    </View>
  );
}
