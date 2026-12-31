import { Sweep, useTravel, rowMotion } from '../FocusMotion';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useTranslation } from '@/contexts/LanguageContext';
import { soundService } from '@/services/soundService';
import { AnimatedSpinningBorderSettings as Border } from '../AnimatedSpinningBorders';

export type Row = { label: string; value?: string; run?: (rowIndex: number) => void; hint?: string; toggle?: boolean; leading?: React.ReactNode };

export function useSettingsNavigation<Page extends string>(onBack: () => void, initialSection = 0) {
  const [section, setSection] = useState(initialSection);
  const [right, setRight] = useState(false);
  const [index, setIndex] = useState(0);
  const [stack, setStack] = useState<{ page: Page; previous: number }[]>([]);
  const page = stack[stack.length - 1]?.page;
  const open = (next: Page, selected: number, previous: number) => {
    setStack([...stack, { page: next, previous }]);
    setIndex(Math.max(0, selected));
    setRight(true);
  };
  const replacePage = (next: Page) => {
    setStack(stack.map((item, i) => i === stack.length - 1 ? { ...item, page: next } : item));
    setIndex(0);
  };
  const back = () => {
    if (!right) return onBack();
    soundService.playBack();
    if (stack.length) {
      setIndex(stack[stack.length - 1].previous);
      setStack(stack.slice(0, -1));
    } else setRight(false);
  };
  const selectSection = (i: number, enter: boolean) => {
    if (section !== i || page) {
      setIndex(0);
      setStack([]);
      setSection(i);
    }
    setRight(enter);
  };
  return { section, right, index, page, open, replacePage, back, selectSection, setRight, setIndex };
}

export function SettingsColumns<P extends string>({ nav, s, visible, title, sections, rows, pageLabel, pageHint, status, beforeRows, children }: {
  nav: ReturnType<typeof useSettingsNavigation<P>>;
  s: (px: number) => number;
  visible: boolean;
  title: string;
  sections: { label: string }[];
  rows: Row[];
  pageLabel?: string;
  pageHint?: string;
  status?: readonly { icon: React.ComponentProps<typeof Ionicons>['name']; label: string; value: string }[];
  beforeRows?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const { section, right, index, page, back, selectSection, setRight, setIndex } = nav;
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const u = (px: number) => px * Math.min(width / 1920, height / 1080);
  const [titleHovered, setTitleHovered] = useState(false);
  const leftRefs = useRef<any[]>([]);
  const rightRefs = useRef<any[]>([]);
  const panel = useRef<ScrollView>(null);
  useEffect(() => {
    if (index >= rows.length) setIndex(Math.max(0, rows.length - 1));
  }, [index, rows.length]);
  const activate = (i: number) => {
    if (rows[i]?.run) {
      soundService.playActivation();
      rows[i].run?.(i);
    }
  };
  useEffect(() => {
    if (!visible || typeof window === 'undefined') return;
    function keydown(e: KeyboardEvent) {
      if (e.target instanceof HTMLElement && e.target.matches('input, textarea')) {
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          e.stopImmediatePropagation();
          e.target.blur();
        }
        return;
      }
      if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Enter','Escape','b','B','Backspace'].includes(e.key)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const next = Math.max(0, Math.min((right ? rows.length : sections.length) - 1,
          (right ? index : section) + (e.key === 'ArrowDown' ? 1 : -1)));
        if (next === (right ? index : section)) return;
        soundService.playNavigation();
        if (right) setIndex(next);
        else selectSection(next, false);
      } else if (!e.repeat) {
        if (e.key === 'Enter' || e.key === 'ArrowRight') {
          if (!right) { setRight(true); soundService.playActivation(); }
          else if (e.key === 'Enter') activate(index);
        } else if (e.key !== 'ArrowLeft' || right) back();
      }
    }
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  });

  useEffect(() => {
    panel.current?.scrollTo({ y: 0, animated: false });
  }, [page, section]);
  useEffect(() => {
    const node = right ? rightRefs.current[index] : leftRefs.current[section];
    node?.scrollIntoView?.({ block: 'nearest' });
  }, [section, index, right, page, height]);

  const body = { fontFamily: 'SSTLight', fontSize: u(30), color: '#dedde0', lineHeight: u(40) };
  const valueStyle = { ...body, fontSize: u(24), lineHeight: u(32), color: '#b7b6bf' };
  const sectionTravel = useTravel(section);
  const rowTravel = useTravel(index);
  const focus = <Border size={u(240)} spread={u(2)} borderRadius={u(5)} />;
  return (
    <View style={{ flex: 1, marginTop: -s(56), marginHorizontal: -s(72), marginBottom: -s(60) }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('system.back')} onPress={back}
        onHoverIn={() => setTitleHovered(true)} onHoverOut={() => setTitleHovered(false)}
        style={{ position: 'absolute', top: '6.8%', left: '5%' }}>
        {titleHovered && <Text style={{ ...body, position: 'absolute', left: -u(38), top: u(9) }}>←</Text>}
        <Text style={{ ...body, fontSize: u(44), lineHeight: u(60) }}>{title}</Text>
      </Pressable>
      <View style={{ position: 'absolute', top: '16.35%', bottom: 0, left: '8.45%', right: '8.7%', flexDirection: 'row' }}>
        <ScrollView style={{ flexGrow: 0, width: '25.8%' }} contentContainerStyle={{ padding: u(5) }}>
          {sections.map(({ label }, i) => (
            <Pressable key={i} ref={node => { leftRefs.current[i] = node; }}
              accessibilityRole="button" accessibilityState={{ selected: section === i }}
              onHoverIn={() => { if (!page) selectSection(i, false); }}
              onPress={() => selectSection(i, true)}
              style={{ ...rowMotion(i), minHeight: u(104), justifyContent: 'center', paddingHorizontal: u(29),
                backgroundColor: section === i ? 'rgba(255,255,255,0.035)' : 'transparent' }}>
              {section === i && !right && <>{focus}<Sweep idle={false} direction={sectionTravel} /></>}
              <Text style={[body, { opacity: right && section !== i ? 0.42 : 1 }]}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <ScrollView ref={panel} style={{ flex: 1, marginLeft: '5%', marginBottom: u(44) }}
          contentContainerStyle={{ paddingHorizontal: u(20), paddingVertical: u(8) }}>
          {status && section === 0 && !page && (
            <View style={{ backgroundColor: 'rgba(255,255,255,0.065)', paddingVertical: u(16),
              paddingHorizontal: u(50), marginHorizontal: -u(16), marginBottom: u(64) }}>
              {status.map(({ icon, label, value }, i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', minHeight: u(98), gap: u(24) }}>
                  <Ionicons name={icon} size={u(40)} color="#dedde0" />
                  <Text numberOfLines={1} style={[body, { flex: 1 }]}>{label}</Text>
                  {value === t('device.connected') && <Ionicons name="checkmark-circle" size={u(24)} color="#dedde0" style={{ marginRight: -u(20) }} />}
                  <Text style={valueStyle}>{value}</Text>
                </View>
              ))}
            </View>
          )}
          {page && (
            <Pressable onPress={back} accessibilityRole="button" style={{ marginBottom: u(12) }}>
              <Text style={valueStyle}>‹  {pageLabel}</Text>
              {pageHint && <Text style={[body, { marginTop: u(20) }]}>{pageHint}</Text>}
            </Pressable>
          )}
          {beforeRows}
          {rows.map(({ label, value, hint, run, toggle, leading }, i) => (
            <Pressable key={(page || section) + '-' + i} ref={node => { rightRefs.current[i] = node; }}
              accessibilityRole={toggle !== undefined ? 'switch' : run ? 'button' : 'text'}
              accessibilityState={toggle !== undefined ? { checked: toggle } : undefined}
              onHoverIn={() => { setRight(true); setIndex(i); }}
              onPress={() => { setRight(true); setIndex(i); activate(i); }}
              style={{ ...rowMotion(i), marginHorizontal: -u(14), paddingHorizontal: u(14), justifyContent: 'center' }}>
              {right && index === i && <>{focus}<Sweep idle={false} direction={rowTravel} /></>}
              <View style={{ minHeight: u(98), flexDirection: 'row', alignItems: 'center', gap: u(24),
                borderBottomWidth: i < rows.length - 1 ? Math.max(1, u(1.6)) : 0, borderColor: 'rgba(255,255,255,0.07)' }}>
                {leading}
                <View style={{ flex: 1, paddingVertical: u(10) }}>
                  <Text style={body}>{label}</Text>
                  {hint && <Text style={valueStyle}>{hint}</Text>}
                </View>
                {toggle !== undefined && (
                  <View style={{ width: u(64), height: u(32), borderRadius: u(16), padding: u(3),
                    backgroundColor: toggle ? '#4a4b54' : '#313239', alignItems: toggle ? 'flex-end' : 'flex-start' }}>
                    <View style={{ width: u(26), height: u(26), borderRadius: u(13), borderWidth: u(2),
                      borderColor: toggle ? '#dedde0' : '#767780', backgroundColor: toggle ? '#dedde0' : 'transparent' }} />
                  </View>
                )}
                {!!value && <Text style={[valueStyle, { maxWidth: '62%', textAlign: 'right' }]}>{value}</Text>}
              </View>
            </Pressable>
          ))}
          {children}
        </ScrollView>
      </View>
    </View>
  );
}
