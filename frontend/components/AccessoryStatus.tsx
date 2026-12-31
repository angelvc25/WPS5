import React, { useEffect, useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { ControlPanel, panelRow } from './ControlPanel';
import { Sweep, useTravel } from './FocusMotion';
import { soundService } from '@/services/soundService';
import PSIcon from './PSIcon';
import { PSIcons } from '@/constants/psIcons';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '@/contexts/LanguageContext';

type Controller = { model: string; battery?: number | null; charging?: boolean };

export function AccessoryStatus({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const [devices, setDevices] = useState<Controller[] | null>(null);
  const [layout, setLayout] = useState(false);
  const [index, setIndex] = useState(0);
  const direction = useTravel(index);
  const count = devices?.length || 0;
  const selected = Math.min(index, count);
  const start = Math.max(0, Math.min(selected, count - 1) - 4);
  const toggle = () => {
    setLayout(value => !value);
    soundService.playActivation?.();
  };
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (!['Escape', 'b', 'B', 'Enter', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' || e.key.toLowerCase() === 'b') {
        if (e.repeat) return;
        if (layout) setLayout(false);
        else onClose();
        soundService.playBack?.();
      } else if (e.key === 'Enter' || e.key === ' ') {
        if (!e.repeat) toggle();
      } else if (!layout && count > 0) {
        const delta = ['ArrowLeft', 'ArrowUp'].includes(e.key) ? -1 : 1;
        setIndex((selected + delta + count + 1) % (count + 1));
        soundService.playNavigation();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [open, layout, selected, count, onClose]);
  useEffect(() => {
    if (!open) return;
    setIndex(0);
    setLayout(false);
    setDevices(null);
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
  }, [open]);
  const label = { color: '#f4f5f6', fontFamily: 'SSTLight', fontSize: 25 };
  return <ControlPanel open={open} index={8} onClose={onClose}>
    <Text style={{ ...label, padding: 20, fontSize: 24, color: '#d7d9df' }}>{t('nav.accessories')}</Text>
    {!layout && <>
      {!count && <View style={{ ...panelRow, gap: 18 }}>
        <Ionicons name="game-controller" size={30} color="#aeb5c1" />
        <Text style={{ ...label, color: '#aeb5c1' }}>{devices ? t('widgets.disconnected') : '…'}</Text>
      </View>}
      {devices?.slice(start, start + 5).map((d, i) => {
        const row = start + i;
        return <Pressable key={row} onHoverIn={() => setIndex(row)} onPress={toggle}
          style={{ ...panelRow, gap: 18 }}>
          {selected === row && <Sweep direction={direction} outline />}
          <Ionicons name="game-controller" color="#fff" size={30} />
          <Text numberOfLines={1} style={{ ...label, flex: 1 }}>{d.model}</Text>
          {d.charging && <Ionicons name="flash" size={22} color="#93fec2" />}
          <Text style={{ ...label, fontSize: 20 }}>{d.battery == null ? t('device.connected') : Math.round(d.battery * 100) + '%'}</Text>
        </Pressable>;
      })}
    </>}
    <Pressable style={{ ...panelRow, gap: 18 }} onHoverIn={() => !layout && setIndex(count)} onPress={toggle}>
      {(selected === count || layout) && <Sweep direction={direction} outline />}
      <Ionicons name={layout ? 'chevron-back' : 'options-outline'} size={30} color="#fff" />
      <Text style={label}>{t('nav.controllerLayout')}</Text>
    </Pressable>
    {layout && [[PSIcons.dpadLeft, t('common.navigate')], [PSIcons.cross, t('common.select')], [PSIcons.circle, t('common.back')]].map(([char, text]) =>
      <View key={text} style={{ ...panelRow, gap: 18 }}>
        <PSIcon char={char} size={28} color="#fff" /><Text style={label}>{text}</Text>
      </View>)}
  </ControlPanel>;
}
