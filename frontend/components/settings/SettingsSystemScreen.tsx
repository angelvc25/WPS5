import { useDeviceSettings, type DeviceMode } from './useDeviceSettings';
import React, { useEffect, useState } from 'react';
import { Linking, useWindowDimensions } from 'react-native';
import { useTranslation } from '@/contexts/LanguageContext';
import { LANGUAGE_OPTIONS, type Language } from '@/i18n/translations';
import { soundService } from '@/services/soundService';
import { toastService } from '@/services/toastService';
import { readSystemErrors, recordSystemError } from '@/services/systemHistory';
import { type Row, SettingsColumns, useSettingsNavigation } from './SettingsColumns';
import type { UserProfile, UserSettings } from '../UserSelectScreen';
import { LAUNCHER_BEHAVIOR_OPTIONS, compareVersions, type LauncherPlayBehavior } from './settingsConstants';

const version: string = require('../../package.json').version;
const defaults = { clock24: false, dateFormat: 'DMY', autoPlayVideo: true, showFpsCounter: false } as const;
type Page = 'outputs' | 'details' | 'info' | 'updates' | 'history' | 'backup' | 'save' | 'restore' | 'reset' | 'format' | 'clock' | 'refresh' | 'volume' | 'game';
type Props = {
  mode?: DeviceMode;
  initialSection?: number;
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

export function SettingsSystemScreen({ s, mode = 'system', initialSection = 0, visible, onBack, onThemes, activeUser, updateUser,
  language, changeLanguage, persistLauncherBehavior }: Props) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const api = typeof window !== 'undefined' ? (window as any).electronAPI : undefined;
  const settings = activeUser?.settings ?? {};
  const patch = (next: Partial<UserSettings>) => updateUser({ settings: { ...settings, ...next } });
  const device = useDeviceSettings(mode, api, settings.onlineUserId);
  const nav = useSettingsNavigation<Page>(onBack, mode === 'sound' && device.windows ? 1 : initialSection);
  const { section, page, open, back } = nav;
  const [now, setNow] = useState(new Date());
  const [gpu, setGpu] = useState<any>();
  const [display, setDisplay] = useState<any>();
  const [startup, setStartup] = useState<boolean | null>(null);
  useEffect(() => {
    if (mode !== 'system' || !visible || !api?.consoleStartup) return;
    let live = true;
    api.consoleStartup().then((value: boolean | null) => {
      if (live) setStartup(value);
    }).catch(() => recordSystemError('interface'));
    return () => { live = false; };
  }, [api, mode, visible]);

  async function toggleStartup() {
    try {
      const value = await api.consoleStartup(!startup);
      setStartup(value);
      if (value !== !startup) throw Error();
    } catch {
      toastService.show(t('system.failed'));
    }
  }

  const [checking, setChecking] = useState(false);
  const [release, setRelease] = useState<{ version: string; link: string }>();

  useEffect(() => {
    if (mode !== 'system') return;
    let live = true;
    api?.getGpuInfo?.().then((res: any) => { if (live) setGpu(res?.gpu); }).catch(() => recordSystemError('display'));
    api?.getDisplayInfo?.().then((res: any) => { if (live) setDisplay(res); }).catch(() => recordSystemError('display'));
    return () => { live = false; };
  }, [api, mode]);

  useEffect(() => {
    if (section !== 4 || typeof window === 'undefined') return;
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, 5000);
    window.addEventListener('focus', tick);
    return () => { clearInterval(timer); window.removeEventListener('focus', tick); };
  }, [section]);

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

  type Section = { label: string; rows: Row[] };
  const systemSections: Section[] = [
    { label: t('settings.systemSoftware'), rows: [
      ...(startup === null ? [] : [{ label: t('system.consoleStartup'), toggle: startup,
        run: toggleStartup, hint: t('system.consoleHint') }]),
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

  const title = mode === 'network' ? t('device.network') : mode === 'sound' ? t('system.sound') :
    mode === 'storage' ? t('device.storage') : t('settings.system');
  const networkSections: Section[] = [
    { label: t('device.status'), rows: [
      { label: t('device.test'), value: device.testing === 'internet' ? '…' : device.result.internet, run: () => device.test(false) },
      { ...link('details'), label: t('device.details') },
      { label: t('device.service'), value: device.testing === 'service' ? '…' : device.result.service, run: () => device.test(true) },
    ] },
    { label: t('device.settings'), rows: [
      ...(api?.setInterfaceOnline ? [{ label: t('device.connect'), toggle: device.network.enabled,
        run: device.toggleNetwork, hint: t('device.session') }] : []),
      device.windows ? { label: t('device.configure'), run: device.openWindows('network-status') } :
        { label: t('device.web') },
    ] },
  ];
  const soundSections: Section[] = [
    ...(device.windows ? [{ label: t('device.mic'), rows: [
      { label: t('device.windows'), run: device.openWindows('sound') },
      { label: t('device.micPrivacy'), run: device.openWindows('privacy-microphone') },
    ] }] : []),
    { label: t('device.output'), rows: [
      { ...link('outputs', device.outputName, device.selected), hint: device.windows ? t('device.scope') : undefined },
      ...(device.windows ? [
        { label: t('device.auto'), toggle: device.automatic, run: device.toggleAutomatic },
        { label: t('device.windows'), run: device.openWindows('sound') },
      ] : []),
    ] },
    { label: t('soundExpanded.volumeSection'), rows: systemSections[2].rows },
  ];
  const storageSections: Section[] = [{ label: title, rows: [
    ...(device.disks?.length ? device.disks.map(d => ({ label: d.name,
      value: d.freeGB + ' GB ' + t('device.free') + ' / ' + d.totalGB + ' GB' })) :
      [{ label: device.disks ? t('system.failed') : '…' }]),
    ...(device.windows ? [{ label: t('device.manage'), run: device.openWindows('storagesense') }] : []),
  ] }];
  const sections = { system: systemSections, network: networkSections, sound: soundSections, storage: storageSections }[mode];

  function pageRows(): Row[] {
    switch (page) {
      case 'outputs': return device.devices.length ? device.devices.map((d, i) => ({
        label: d.name, hint: d.adapter, value: device.selected === i ? '✓' : '',
        run: () => device.changeOutput(d.id),
      })) : [{ label: device.outputName }];
      case 'details': return [
        ...device.status,
        { label: t('device.adapter'), value: device.network.adapter || '—' },
        { label: 'IPv4', value: device.network.address || '—' },
        { label: t('device.gateway'), value: device.network.gateway || '—' },
      ];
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

  return (
    <SettingsColumns nav={nav} s={s} visible={visible} title={title} sections={sections} rows={pageRows()}
      status={mode === 'network' ? device.status : undefined}
      pageLabel={page ? t(`system.${page}`) : undefined}
      pageHint={page === 'save' || page === 'restore' || page === 'reset' ? t('system.scope') : undefined} />
  );
}
