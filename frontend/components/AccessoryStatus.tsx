import React, { useEffect, useState } from 'react';
import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '@/contexts/LanguageContext';

type Controller = { model: string; battery?: number | null; charging?: boolean };

export function AccessoryStatus() {
  const { t } = useTranslation();
  const [devices, setDevices] = useState<Controller[] | null>(null);
  useEffect(() => {
    let live = true;
    async function refresh() {
      const pads = Array.from(navigator.getGamepads?.() || []).filter((p): p is Gamepad => !!p?.connected);
      let sony: Controller[] = [];
      try { sony = await (window as any).electronAPI?.getPsBatteries?.() || []; } catch {}
      const others = pads.filter(p => !sony.length || !/054c|dualshock|dualsense|playstation/i.test(p.id));
      if (live) setDevices([...sony, ...others.map(p => ({ model: p.id.split(' (')[0] }))]);
    }
    void refresh();
    const timer = setInterval(refresh, 10000);
    window.addEventListener('gamepadconnected', refresh);
    window.addEventListener('gamepaddisconnected', refresh);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener('gamepadconnected', refresh);
      window.removeEventListener('gamepaddisconnected', refresh);
    };
  }, []);
  return <View pointerEvents="none" style={{ position: 'absolute', top: '6%', right: '5%', zIndex: 42, maxWidth: '55%', padding: 20, gap: 12, borderRadius: 16, backgroundColor: '#111a29f5' }}>
    <Text style={{ fontSize: 19, color: '#fff' }}>{t('nav.accessories')}</Text>
    {!devices?.length && <Text style={{ color: '#bac7d9' }}>{devices ? t('widgets.disconnected') : '…'}</Text>}
    {devices?.map((d,i) => <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <Ionicons name="game-controller" color="#9adfff" size={22} />
      <Text numberOfLines={1} style={{ color: '#fff', flexShrink: 1 }}>{d.model}</Text>
      {d.charging && <Ionicons name="flash" size={16} color="#93fec2" />}
      <Text style={{ color: '#bcd5ef' }}>{d.battery == null ? t('device.connected') : Math.round(d.battery * 100) + '%'}</Text>
    </View>)}
  </View>;
}
