import { restoreWidgetOrder } from '@/services/widgetLayout';
import React, { useEffect, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Platform,
} from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import PSIcon from './PSIcon';
import { PSIcons } from '@/constants/psIcons';
import SpinningBorderSearch from './SpinningBorderSearch';
import { useTranslation } from '@/contexts/LanguageContext';
import type { TranslationKey } from '@/i18n/translations';

// ─── Definitions ─────────────────────────────────────────────────────────────
export interface WidgetDef {
  id: string;
  /** Clave de traducción del título */
  labelKey: TranslationKey;
  /** Clave de traducción de la descripción */
  descriptionKey?: TranslationKey;
  iconName: string;
  iconLib: 'ion' | 'mci';
}

export type WidgetVisibility = Record<string, boolean>;

const STORAGE_KEY = 'welcome_widget_visibility';
const ORDER_STORAGE_KEY = 'welcome_widget_order';

/** Tamaño de un widget: 0 = normal, 1 = ampliado (1ª vez), 2 = ampliado (2ª vez, máximo). */
export type WidgetSize = 0 | 1 | 2;
export type WidgetSizes = Record<string, WidgetSize>;

const SIZE_STORAGE_KEY = 'welcome_widget_sizes';

/**
 * Tamaño máximo permitido por widget. Los que no aparecen aquí NO se pueden ampliar (0).
 * Sube el número (máx. 2) a medida que diseñes el layout ampliado de cada widget.
 */
export const WIDGET_MAX_SIZE: Record<string, WidgetSize> = {
  trophies: 2,
  store: 2,
  news: 2,
  recently_played: 2,
  controller: 2,
  storage: 2,
  friends: 2,
};
export const getWidgetMaxSize = (id: string): WidgetSize => WIDGET_MAX_SIZE[id] ?? 0;
export const clampWidgetSize = (id: string, value: number): WidgetSize =>
  Math.max(0, Math.min(getWidgetMaxSize(id), Math.round(value))) as WidgetSize;

export const DEFAULT_WIDGET_IDS = [
  'controller', 'trophies', 'store', 'news', 'add_game',
  'recently_played', 'friends', 'storage', 'random_pick', 'change_bg',
];

// ─── Persistence ──────────────────────────────────────────────────────────────
export function loadWidgetVisibility(): WidgetVisibility {
  const defaults: WidgetVisibility = {};
  DEFAULT_WIDGET_IDS.forEach((id) => (defaults[id] = true));
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) || {};
    return { ...defaults, ...parsed };
  } catch { return defaults; }
}

export function saveWidgetVisibility(v: WidgetVisibility) {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(v)); } catch { /* noop */ }
}

export function loadWidgetSizes(): WidgetSizes {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(SIZE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) || {};
    const out: WidgetSizes = {};
    DEFAULT_WIDGET_IDS.forEach((id) => {
      if (typeof parsed[id] === 'number') out[id] = clampWidgetSize(id, parsed[id]);
    });
    return out;
  } catch { return {}; }
}

export function saveWidgetSizes(v: WidgetSizes) {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(SIZE_STORAGE_KEY, JSON.stringify(v)); } catch { /* noop */ }
}

export function loadWidgetOrder(sizes: WidgetSizes): string[] {
  let saved: unknown;
  try {
    if (typeof window !== 'undefined') saved = JSON.parse(localStorage.getItem(ORDER_STORAGE_KEY) ?? 'null');
  } catch { /* Fall back to the default positions. */ }
  return restoreWidgetOrder(saved, DEFAULT_WIDGET_IDS, sizes);
}

export function saveWidgetOrder(order: string[]) {
  if (typeof window === 'undefined') return;
  try { localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(order)); } catch { /* noop */ }
}

// ─── Widget definitions ───────────────────────────────────────────────────────
export const PANEL_WIDGETS: WidgetDef[] = [
  { id: 'controller', labelKey: 'widgetEdit.battery.label', descriptionKey: 'widgetEdit.battery.desc', iconName: 'battery-full', iconLib: 'ion' },
  { id: 'recently_played', labelKey: 'widgetEdit.recentlyPlayed.label', descriptionKey: 'widgetEdit.recentlyPlayed.desc', iconName: 'game-controller', iconLib: 'ion' },
  { id: 'trophies', labelKey: 'widgetEdit.trophies.label', descriptionKey: 'widgetEdit.trophies.desc', iconName: 'trophy', iconLib: 'mci' },
  { id: 'friends', labelKey: 'widgetEdit.friends.label', descriptionKey: 'widgetEdit.friends.desc', iconName: 'people', iconLib: 'ion' },
  { id: 'store', labelKey: 'widgetEdit.store.label', descriptionKey: 'widgetEdit.store.desc', iconName: 'bag-handle', iconLib: 'ion' },
  { id: 'storage', labelKey: 'widgetEdit.storage.label', descriptionKey: 'widgetEdit.storage.desc', iconName: 'harddisk', iconLib: 'mci' },
  { id: 'news', labelKey: 'widgetEdit.news.label', descriptionKey: 'widgetEdit.news.desc', iconName: 'megaphone', iconLib: 'ion' },
  { id: 'add_game', labelKey: 'widgetEdit.addGame.label', descriptionKey: 'widgetEdit.addGame.desc', iconName: 'add-circle', iconLib: 'ion' },
  { id: 'random_pick', labelKey: 'widgetEdit.randomPick.label', descriptionKey: 'widgetEdit.randomPick.desc', iconName: 'shuffle', iconLib: 'ion' },
  { id: 'change_bg', labelKey: 'widgetEdit.changeBg.label', descriptionKey: 'widgetEdit.changeBg.desc', iconName: 'image', iconLib: 'ion' },
];

export interface WidgetEditPanelProps {
  visible: boolean;
  /** Index inside PANEL_WIDGETS with keyboard/gamepad focus. -1 = none */
  focusedWidgetIndex: number;
  visibility: WidgetVisibility;
  /** Tamaño actual de cada widget (faltante = 0). */
  sizes?: WidgetSizes;
  onToggle: (id: string) => void;
  /** delta: +1 = ampliar (R1), -1 = reducir (L1) */
  onResize?: (widgetId: string, delta: 1 | -1) => void;
  onClose: () => void;
  onStartMove?: (widgetId: string) => void;
  windowHeight: number;
  windowWidth: number;
  preview: React.ReactNode;
  onFocusIndex: (index: number) => void;
}

const WidgetEditPanel: React.FC<WidgetEditPanelProps> = ({
  visible,
  focusedWidgetIndex,
  visibility,
  sizes,
  onToggle,
  onResize,
  onClose,
  onStartMove,
  windowHeight,
  windowWidth,
  preview,
  onFocusIndex,
}) => {
  const { t } = useTranslation();
  const scrollRef = useRef<ScrollView>(null);
  const scale = Math.min(windowWidth / 1920, windowHeight / 1080);
  const px = (value: number) => Math.round(value * scale);
  const rowHeight = px(104);
  const selected = PANEL_WIDGETS[focusedWidgetIndex];
  const enabled = selected && visibility[selected.id] !== false;
  const size = selected ? sizes?.[selected.id] ?? 0 : 0;

  useEffect(() => {
    if (!visible) return;
    scrollRef.current?.scrollTo({
      y: Math.max(0, (focusedWidgetIndex - 3) * rowHeight),
      animated: true,
    });
  }, [visible, focusedWidgetIndex, rowHeight]);

  if (!visible || !selected) return null;

  const hints = [
    { icon: PSIcons.cross, label: t(enabled ? 'widgetEdit.remove' : 'widgetEdit.add'), press: () => onToggle(selected.id) },
    { icon: PSIcons.circle, label: t('widgetEdit.hintExit'), press: onClose },
    { icon: PSIcons.square, label: t('widgetEdit.hintMove'), press: () => onStartMove?.(selected.id), disabled: !enabled },
    { icon: PSIcons.l1, label: t('widgetEdit.hintShrink'), press: () => onResize?.(selected.id, -1), disabled: !enabled || size === 0 },
    { icon: PSIcons.r1, label: t('widgetEdit.hintExpand'), press: () => onResize?.(selected.id, 1), disabled: !enabled || size >= getWidgetMaxSize(selected.id) },
  ];

  return (
    <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 9999, backgroundColor: 'rgba(0,0,0,.28)' }}>
      {Platform.OS === 'web' && (
        <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg,rgba(0,0,0,.86),rgba(0,0,0,.62) 32%,rgba(0,0,0,.15) 78%)' }} />
      )}
      <View style={{ pointerEvents: 'none', position: 'absolute', left: '36.8%', right: 0, bottom: '16.3%' }}>
        {preview}
      </View>
      <ScrollView
        ref={scrollRef}
        style={{ position: 'absolute', left: '8.8%', width: '27.6%', top: '11.5%', bottom: '4%' }}
        contentContainerStyle={{ padding: px(6) }}
        showsVerticalScrollIndicator={false}
      >
        {PANEL_WIDGETS.map((widget, index) => {
          const focused = index === focusedWidgetIndex;
          const checked = visibility[widget.id] !== false;
          const Icon = widget.iconLib === 'mci' ? MaterialCommunityIcons : Ionicons;
          return (
            <TouchableOpacity
              key={widget.id}
              accessibilityRole="switch"
              aria-checked={checked}
              accessibilityLabel={t(widget.labelKey)}
              activeOpacity={0.75}
              onPress={() => { onFocusIndex(index); onToggle(widget.id); }}
              style={{
                height: focused ? px(180) : rowHeight, justifyContent: 'center',
                paddingLeft: px(26), paddingRight: px(20),
                backgroundColor: focused ? 'rgba(0,0,0,.2)' : 'transparent',
              }}
            >
              {focused && <SpinningBorderSearch size={px(104)} spread={px(3)} borderRadius={px(6)} />}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: px(18) }}>
                <View style={{ width: px(46), alignItems: 'center' }}>
                  <Icon name={widget.iconName as any} size={px(40)} color="#eee" />
                </View>
                <Text numberOfLines={1} style={{ flex: 1, color: '#eee', fontFamily: 'SSTLight', fontSize: px(29) }}>
                  {t(widget.labelKey)}
                </Text>
                <View style={{
                  width: px(64), height: px(32), borderRadius: px(16), padding: px(3),
                  backgroundColor: checked ? '#ffffff40' : '#ffffff18',
                  alignItems: checked ? 'flex-end' : 'flex-start', justifyContent: 'center',
                }}>
                  <View style={{ width: px(26), height: px(26), borderRadius: px(13), backgroundColor: checked ? '#eee' : '#888' }} />
                </View>
              </View>
              {focused && widget.descriptionKey && (
                <Text numberOfLines={3} style={{
                  marginLeft: px(64), marginTop: px(12), color: '#ddd',
                  fontFamily: 'SSTLight', fontSize: px(23), lineHeight: px(33),
                }}>
                  {t(widget.descriptionKey)}
                </Text>
              )}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      <View style={{ position: 'absolute', bottom: '8.8%', right: '3%', flexDirection: 'row', gap: px(32) }}>
        {hints.filter((_, i) => enabled || i < 2).map(hint => (
          <TouchableOpacity key={hint.icon} onPress={hint.press} disabled={hint.disabled}
            style={{ flexDirection: 'row', alignItems: 'center', gap: px(7), opacity: hint.disabled ? 0.5 : 1 }}>
            <PSIcon char={hint.icon} size={px(30)} color="#eee" />
            <Text style={{ color: '#eee', fontSize: px(23), fontFamily: 'SSTMedium' }}>{hint.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
};

export default WidgetEditPanel;
