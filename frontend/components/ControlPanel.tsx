import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Sweep, type Direction, useTravel } from './FocusMotion';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

// Both bars have eleven slots, with Downloads in the middle.
export function controlMetrics(width: number, height: number) {
  const scale = Math.min(width / 1920, height / 1080);
  const pitch = 88 * scale;
  return {
    scale, pitch,
    bar: {
      height: 68,
      transform: [{ scale: pitch / 68 }],
    },
    bottom: 68 * scale - 34,
    button: { width: 60, height: 52, marginHorizontal: 4 },
    panel(index: number, size: number) {
      const center = width / 2 + (index - 5) * pitch;
      return { width: size, left: center - size / 2, bottom: 178 * scale };
    },
  };
}

export function OpenPanelIcon({ icon }: { icon: keyof typeof Ionicons.glyphMap }) {
  return <div style={{ display: 'grid', placeItems: 'center', position: 'relative' }}>
    <Ionicons name={icon} size={24} color="#fff" />
    <div style={{ position: 'absolute', bottom: -12, width: 5, height: 5, borderRadius: '50%', background: '#fff' }} />
  </div>;
}

export function useControlBar() {
  const { width, height } = useWindowDimensions();
  return controlMetrics(width, height);
}

export const panelRow = {
  flexDirection: 'row', alignItems: 'center', minHeight: 82,
  paddingHorizontal: 24, paddingVertical: 14, borderRadius: 4,
  transition: 'background-color 180ms ease',
} as const;

export const panelHeader = {
  flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  paddingHorizontal: 20, height: 68,
} as const;
export const panelTitle = { fontSize: 24, fontFamily: 'SSTLight', color: '#d7d9df', flexShrink: 1 };

// Rows can wrap or grow when an invitation or a progress bar is present.
export function PanelFocus({ direction }: { direction: Direction }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    ref.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, []);
  return <div ref={ref} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 10 }}>
    <Sweep direction={direction} outline />
  </div>;
}

export type PanelAction = {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  description?: string;
  danger?: boolean;
  disabled?: boolean;
};

export function ActionPanel<T extends string>({ open, onClose, index, title, actions, items, focus, onFocus, onSelect }: {
  open: boolean; onClose: () => void; index: 1 | 5 | 10; title: string;
  actions: readonly T[]; items: Record<T, PanelAction>; focus: number;
  onFocus: (index: number) => void; onSelect: (action: T) => void;
}) {
  const direction = useTravel(focus);
  return <ControlPanel open={open} index={index} onClose={onClose}>
    <View style={panelHeader}><Text numberOfLines={1} style={panelTitle}>{title}</Text></View>
    {actions.map((id, i) => {
      const item = items[id];
      const active = focus === i;
      const color = item.danger ? '#ff938b' : '#f4f5f6';
      return <Pressable key={id} accessibilityRole="button" accessibilityState={{ disabled: !!item.disabled }}
        disabled={item.disabled} onHoverIn={() => onFocus(i)} onPress={() => onSelect(id)}
        style={{ ...panelRow, minHeight: item.description ? 102 : 82, gap: 18,
          opacity: item.disabled ? .5 : 1, backgroundColor: active ? '#ffffff0b' : 'transparent' }}>
        {active && <PanelFocus direction={direction} />}
        <Ionicons name={item.icon} size={28} color={color} />
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={{ color, fontFamily: 'SSTLight', fontSize: 25 }}>{item.label}</Text>
          {item.description && <Text style={{ color: '#bec1c7', fontFamily: 'SSTLight', fontSize: 18 }}>{item.description}</Text>}
        </View>
      </Pressable>;
    })}
  </ControlPanel>;
}

export function ControlPanel({ open, onClose, index, children }: {
  open: boolean; onClose: () => void; index: 1 | 2 | 3 | 5 | 6 | 8 | 10; children: React.ReactNode;
}) {
  const metrics = useControlBar();
  const [visible, setVisible] = useState(open);
  useEffect(() => {
    if (open) { setVisible(true); return; }
    if (!visible) return;
    const id = setTimeout(() => setVisible(false), 180);
    return () => clearTimeout(id);
  }, [open, visible]);
  if (!visible && !open) return null;
  return <div className="wps-motion" style={{ position: 'absolute', inset: 0, zIndex: 50,
    pointerEvents: open ? 'auto' : 'none' }}>
    <style>{`
      @keyframes controlRise { from { transform: translateY(44px) } to { transform: none } }
      @keyframes controlFade { from { opacity: 0 } to { opacity: 1 } }
      @keyframes controlDrop { to { transform: translateY(32px); opacity: 0 } }
      @keyframes controlDimOut { to { opacity: 0 } }
    `}</style>
    <div onClick={onClose} style={{ position: 'absolute', inset: 0, background: 'linear-gradient(#0008 75%, #0007 85%, transparent 94%)',
      animation: open ? 'controlFade 250ms both' : 'controlDimOut 180ms both' }} />
    <div role="dialog" aria-modal="true" style={{ position: 'absolute',
      ...metrics.panel(index, index === 8 ? 576 : 700),
      transformOrigin: 'center bottom', transform: 'scale(' + metrics.scale + ')' }}>
      <div style={{ padding: '6px 3px 16px', borderRadius: 12, overflow: 'hidden',
        display: 'flex', flexDirection: 'column', maxHeight: 790,
        background: 'radial-gradient(ellipse at bottom left,#222528,#14171e)',
        boxShadow: '0 16px 44px #0006',
        animation: open
          ? 'controlRise 300ms cubic-bezier(.16,1,.3,1) both, controlFade 250ms both'
          : 'controlDrop 180ms ease-in both' }}>
        {children}
      </div>
    </div>
  </div>;
}
