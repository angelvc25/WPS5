import React, { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useTranslation } from '@/contexts/LanguageContext';
import { LANGUAGE_OPTIONS, type Language } from '@/i18n/translations';
import { soundService } from '@/services/soundService';
import { toastService } from '@/services/toastService';
import { readSystemErrors, recordSystemError } from '@/services/systemHistory';
import { AnimatedSpinningBorderSettings as Border } from '../AnimatedSpinningBorders';
import type { UserProfile, UserSettings } from '../UserSelectScreen';
import { LAUNCHER_BEHAVIOR_OPTIONS, compareVersions, type LauncherPlayBehavior } from './settingsConstants';

const version: string = require('../../package.json').version;
const defaults = { clock24: false, dateFormat: 'DMY', autoPlayVideo: true, showFpsCounter: false } as const;
type Row = { label: string; value?: string; run?: (rowIndex: number) => void; hint?: string };
type Page = 'info' | 'updates' | 'history' | 'backup' | 'save' | 'restore' | 'reset' | 'format' | 'clock' | 'refresh' | 'volume' | 'game';
type Props = {
  s: (px: number) => number;
  visible: boolean;
  onBack: () => void;
  onThemes: () => void;
  activeUser: UserProfile | null;
  updateUser: (updates: Partial<UserProfile>) => void;
  language: Language;
  changeLanguage: (lang: Language) => void;
  persistLauncherBehavior: (behavior: LauncherPlayBehavior) => void;
};

function dateLabel(date: Date, settings: UserSettings, language: Language) {
  const parts = { D: date.getDate(), M: date.getMonth() + 1, Y: date.getFullYear() };
  const day = (settings.dateFormat || 'DMY').split('').map(k =>
    String(parts[k as keyof typeof parts]).padStart(2, '0')).join('/');
  return day + '  ' + date.toLocaleTimeString(language, {
    hour: settings.clock24 ? '2-digit' : 'numeric', minute: '2-digit', hour12: !settings.clock24,
  });
}

function zoneLabel(date: Date) {
  const offset = -date.getTimezoneOffset();
  const abs = Math.abs(offset);
  const city = Intl.DateTimeFormat().resolvedOptions().timeZone?.split('/').pop()?.replace(/_/g, ' ');
  return 'UTC' + (offset < 0 ? '-' : '+') + String(Math.floor(abs / 60)).padStart(2, '0') +
    ':' + String(abs % 60).padStart(2, '0') + ' ' + (city === 'Bogota' ? 'Bogotá' : city || '');
}

export function SettingsSystemScreen({ s, visible, onBack, onThemes, activeUser, updateUser,
  language, changeLanguage, persistLauncherBehavior }: Props) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const u = (px: number) => px * Math.min(width / 1920, height / 1080);
  const api = typeof window !== 'undefined' ? (window as any).electronAPI : undefined;
  const settings = activeUser?.settings ?? {};
  const patch = (next: Partial<UserSettings>) => updateUser({ settings: { ...settings, ...next } });
  const [titleHovered, setTitleHovered] = useState(false);
  const [section, setSection] = useState(0);
  const [right, setRight] = useState(false);
  const [index, setIndex] = useState(0);
  const [stack, setStack] = useState<{ page: Page; previous: number }[]>([]);
  const page = stack[stack.length - 1]?.page;
  const [now, setNow] = useState(new Date());
  const [gpu, setGpu] = useState<any>();
  const [display, setDisplay] = useState<any>();
  const [checking, setChecking] = useState(false);
  const [release, setRelease] = useState<{ version: string; link: string }>();
  const leftRefs = useRef<any[]>([]);
  const rightRefs = useRef<any[]>([]);
  const panel = useRef<ScrollView>(null);

  useEffect(() => {
    let live = true;
    api?.getGpuInfo?.().then((res: any) => { if (live) setGpu(res?.gpu); }).catch(() => recordSystemError('display'));
    api?.getDisplayInfo?.().then((res: any) => { if (live) setDisplay(res); }).catch(() => recordSystemError('display'));
    return () => { live = false; };
  }, [api]);

  useEffect(() => {
    if (section !== 4 || typeof window === 'undefined') return;
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, 5000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); };
  }, [section]);

  const open = (next: Page, selected: number, previous: number) => {
    setStack([...stack, { page: next, previous }]);
    setIndex(Math.max(0, selected));
    setRight(true);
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

  async function checkUpdates() {
    if (checking) return;
    setChecking(true);
    try {
      const response = await fetch('https://angelvc25.github.io/WPS5-API/WPS5-API-V.json');
      if (!response.ok) throw Error();
      const [latest] = await response.json();
      if (typeof latest.version !== 'string') throw Error();
      const newer = compareVersions(latest.version, version) > 0;
      if (newer && new URL(latest.link).protocol !== 'https:') throw Error();
      setRelease(newer ? latest : undefined);
      toastService.show(newer ? t('settings.updateAvailable') : t('settings.youHaveTheLatestVersion'));
    } catch {
      recordSystemError('updates');
      toastService.show(t('settings.updateCheckFailed'));
    } finally { setChecking(false); }
  }

  async function setRefresh(mode: 'auto' | 'on') {
    back();
    try {
      const result = await api.setHighRefreshMode(mode);
      if (!result.success) throw Error();
      setDisplay({ ...display, highRefreshMode: mode });
      toastService.show(t('system.restart'));
    } catch {
      recordSystemError('display');
      toastService.show(t('system.failed'));
    }
  }

  const openTime = api?.openDateTimeSettings && /Windows/i.test(navigator.userAgent) ? async () => {
    try {
      if (!await api.openDateTimeSettings()) throw Error();
    } catch {
      recordSystemError('date');
      toastService.show(t('system.failed'));
    }
  } : undefined;
  const yesNo = (v: boolean) => t(v ? 'system.yes' : 'system.no');
  const formats = { DMY: 'DD/MM/YYYY', MDY: 'MM/DD/YYYY', YMD: 'YYYY/MM/DD' };
  const formatName = (key: keyof typeof formats) => formats[key].replace('YYYY', language === 'en' ? 'YYYY' : 'AAAA');
  const clock = (v: boolean) => t(v ? 'system.h24' : 'system.h12');
  const refresh = (on: boolean) => t(on ? 'system.unlimited' : 'system.auto');
  const high = display?.highRefreshMode === 'on';
  const summary = gpu?.summary;
  const resolution = typeof screen === 'undefined' ? [width, height] : [screen.width, screen.height];
  const volume = (game: boolean) => Math.round(100 * (game ? soundService.getGameVolume() : soundService.getLauncherVolume()));
  const link = (target: Page, value?: string, selected = 0): Row => ({
    label: t(`system.${target}`), value, run: i => open(target, selected, i),
  });

  const sections: { label: string; rows: Row[] }[] = [
    { label: t('settings.systemSoftware'), rows: [
      link('info'), link('updates'), link('history'), link('backup'), link('reset'),
    ] },
    { label: t('system.display'), rows: [
      { label: t('system.resolution'), value: resolution.join(' × ') },
      ...(display?.primaryRefreshRate ? [{ label: t('system.hz'), value: display.primaryRefreshRate + ' Hz' }] : []),
      ...(display?.displays ?? []).map((d: any, i: number) => ({
        label: d.label || 'Monitor ' + (i + 1),
        value: [d.bounds.width, d.bounds.height].map(n => Math.round(n * d.scaleFactor)).join(' × ') +
          (d.refreshRate ? ' · ' + d.refreshRate + ' Hz' : ''),
      })),
    ] },
    { label: t('system.sound'), rows: [
      link('volume', volume(false) + '%', Math.round(volume(false) / 10)),
      link('game', volume(true) + '%', Math.round(volume(true) / 10)),
    ] },
    { label: t('settings.language'), rows: LANGUAGE_OPTIONS.map(opt => ({
      label: opt.nativeName, value: language === opt.id ? '✓' : '', run: () => changeLanguage(opt.id),
    })) },
    { label: t('settings.dateAndTime'), rows: [
      { label: t(openTime ? 'system.date' : 'system.now'), value: dateLabel(now, settings, language), run: openTime },
      { label: t('system.zone'), value: zoneLabel(now), run: openTime },
      link('format', formatName(settings.dateFormat ?? 'DMY'), Object.keys(formats).indexOf(settings.dateFormat ?? 'DMY')),
      link('clock', clock(!!settings.clock24), Number(!!settings.clock24)),
    ] },
    { label: t('system.launch'), rows: LAUNCHER_BEHAVIOR_OPTIONS.map(opt => ({
      label: t(opt.labelKey as Parameters<typeof t>[0]), hint: t(opt.descKey as Parameters<typeof t>[0]),
      value: (settings.launcherPlayBehavior ?? 'hide') === opt.id ? '✓' : '', run: () => persistLauncherBehavior(opt.id),
    })) },
    { label: t('system.power'), rows: [
      { label: t('settings.autoPlayVideo'), value: yesNo(settings.autoPlayVideo !== false),
        run: () => patch({ autoPlayVideo: settings.autoPlayVideo === false }) },
      ...(api?.setHighRefreshMode && display ? [link('refresh', refresh(high), Number(high))] : []),
    ] },
    { label: t('system.look'), rows: [
      { label: t('settings.themes'), run: onThemes },
      { label: t('system.fps'), value: yesNo(!!settings.showFpsCounter), run: () => patch({ showFpsCounter: !settings.showFpsCounter }) },
    ] },
    { label: t('system.gpu'), rows: [
      { label: 'GPU', value: summary?.deviceName ?? '—' },
      { label: t('system.accel'), value: summary ? yesNo(summary.hardwareAccelerated) : '—' },
      { label: t('system.driver'), value: gpu?.gpuDevice?.driverVersion || summary?.driverVersion || '—' },
      { label: 'GPU Vendor', value: summary?.vendor || '—' },
      { label: 'Renderer', value: summary?.renderer || '—' },
      ...Object.entries(gpu?.featureStatus ?? {}).map(([label, value]) => ({
        label: label.replace(/_/g, ' '), value: String(value).replace(/_/g, ' '),
      })),
    ] },
  ];

  function pageRows(): Row[] {
    switch (page) {
      case 'info': return [
        { label: 'WPS5', value: version },
        { label: t('system.env'), value: api ? 'Electron' : 'Web' },
        { label: t('system.resolution'), value: resolution.join(' × ') },
        { label: 'GPU', value: summary?.deviceName || '—' },
      ];
      case 'updates': return [
        { label: t('system.version'), value: version },
        { label: t('system.check'), value: checking ? '…' : '', run: checkUpdates },
        ...(release ? [{ label: t('settings.updateAvailable'), value: release.version,
          run: () => Linking.openURL(release.link).catch(() => toastService.show(t('system.failed'))) }] : []),
      ];
      case 'history': {
        const errors = readSystemErrors();
        return errors.length ? errors.map(({ kind, time }) => ({
          label: t(`system.${kind}`), value: dateLabel(new Date(time), settings, language),
        })) : [{ label: t('system.empty') }];
      }
      case 'backup': return [link('save'), ...(settings.systemBackup ? [link('restore')] : [])];
      case 'save':
      case 'restore':
      case 'reset': {
        const action = page;
        return [
          { label: t('common.cancel'), run: back },
          { label: action === 'save' && settings.systemBackup ? t('system.overwrite') : t(`system.${action}`),
            run: () => {
              const { dateFormat = 'DMY', clock24 = false, autoPlayVideo = true, showFpsCounter = false } = settings;
              if (action === 'save') patch({ systemBackup: { dateFormat, clock24, autoPlayVideo, showFpsCounter } });
              if (action === 'reset') patch(defaults);
              if (action === 'restore' && settings.systemBackup) {
                const saved = settings.systemBackup;
                patch({ dateFormat: saved.dateFormat, clock24: saved.clock24,
                  autoPlayVideo: saved.autoPlayVideo, showFpsCounter: saved.showFpsCounter });
              }
              back();
            } },
        ];
      }
      case 'format': return (Object.keys(formats) as (keyof typeof formats)[]).map(dateFormat => ({
        label: formatName(dateFormat), value: (settings.dateFormat ?? 'DMY') === dateFormat ? '✓' : '',
        run: () => { patch({ dateFormat }); back(); },
      }));
      case 'clock': return [false, true].map(clock24 => ({
        label: clock(clock24), value: !!settings.clock24 === clock24 ? '✓' : '',
        run: () => { patch({ clock24 }); back(); },
      }));
      case 'refresh': return [false, true].map(on => ({
        label: refresh(on), value: high === on ? '✓' : '', run: () => setRefresh(on ? 'on' : 'auto'),
      }));
      case 'volume':
      case 'game': return Array.from({ length: 11 }, (_, i) => ({
        label: i * 10 + '%', value: volume(page === 'game') === i * 10 ? '✓' : '',
        run: () => {
          if (page === 'game') soundService.setGameVolume(i / 10);
          else soundService.setLauncherVolume(i / 10);
          back();
        },
      }));
      default: return sections[section].rows;
    }
  }

  const rows = pageRows();
  const activate = (i: number) => {
    if (rows[i]?.run) {
      soundService.playActivation();
      rows[i].run?.(i);
    }
  };
  useEffect(() => {
    if (!visible || typeof window === 'undefined') return;
    function keydown(e: KeyboardEvent) {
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
  const focus = <Border size={u(240)} spread={u(2)} borderRadius={u(5)} />;
  const scope = page === 'save' || page === 'restore' || page === 'reset';
  return (
    <View style={{ flex: 1, marginTop: -s(56), marginHorizontal: -s(72), marginBottom: -s(60) }}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('system.back')} onPress={back}
        onHoverIn={() => setTitleHovered(true)} onHoverOut={() => setTitleHovered(false)}
        style={{ position: 'absolute', top: '6.8%', left: '5%' }}>
        {titleHovered && <Text style={{ ...body, position: 'absolute', left: -u(38), top: u(9) }}>←</Text>}
        <Text style={{ ...body, fontSize: u(44), lineHeight: u(60) }}>{t('settings.system')}</Text>
      </Pressable>
      <View style={{ position: 'absolute', top: '16.35%', bottom: 0, left: '8.45%', right: '8.7%', flexDirection: 'row' }}>
        <ScrollView style={{ flexGrow: 0, width: '25.8%' }} contentContainerStyle={{ padding: u(5) }}>
          {sections.map(({ label }, i) => (
            <Pressable key={i} ref={node => { leftRefs.current[i] = node; }}
              accessibilityRole="button" accessibilityState={{ selected: section === i }}
              onHoverIn={() => { if (!page) selectSection(i, false); }}
              onPress={() => selectSection(i, true)}
              style={{ minHeight: u(104), justifyContent: 'center', paddingHorizontal: u(29),
                backgroundColor: section === i ? 'rgba(255,255,255,0.035)' : 'transparent' }}>
              {section === i && !right && focus}
              <Text style={body}>{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <ScrollView ref={panel} style={{ flex: 1, marginLeft: '5%', marginBottom: u(44) }}
          contentContainerStyle={{ paddingHorizontal: u(20), paddingVertical: u(8) }}>
          {page && (
            <Pressable onPress={back} accessibilityRole="button" style={{ marginBottom: u(12) }}>
              <Text style={valueStyle}>‹  {t(`system.${page}`)}</Text>
              {scope && <Text style={[body, { marginTop: u(20) }]}>{t('system.scope')}</Text>}
            </Pressable>
          )}
          {rows.map(({ label, value, hint, run }, i) => (
            <Pressable key={(page || section) + '-' + i} ref={node => { rightRefs.current[i] = node; }}
              accessibilityRole={run ? 'button' : 'text'}
              onHoverIn={() => { setRight(true); setIndex(i); }}
              onPress={() => { setRight(true); setIndex(i); activate(i); }}
              style={{ marginHorizontal: -u(14), paddingHorizontal: u(14), justifyContent: 'center' }}>
              {right && index === i && focus}
              <View style={{ minHeight: u(98), flexDirection: 'row', alignItems: 'center', gap: u(24),
                borderBottomWidth: i < rows.length - 1 ? Math.max(1, u(1.6)) : 0, borderColor: 'rgba(255,255,255,0.07)' }}>
                <View style={{ flex: 1, paddingVertical: u(10) }}>
                  <Text style={body}>{label}</Text>
                  {hint && <Text style={valueStyle}>{hint}</Text>}
                </View>
                {!!value && <Text style={[valueStyle, { maxWidth: '62%', textAlign: 'right' }]}>{value}</Text>}
              </View>
            </Pressable>
          ))}
        </ScrollView>
      </View>
    </View>
  );
}
