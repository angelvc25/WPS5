import React, { useEffect, useState } from 'react';
import { Image } from 'react-native';
import { useTranslation } from '@/contexts/LanguageContext';
import { useUser } from '@/contexts/UserContext';
import type { RecapSettings } from '@/services/sessionRecap';
import { toastService } from '@/services/toastService';
import { SettingsColumns, useSettingsNavigation, type Row } from './SettingsColumns';

type Props = { visible: boolean; s: (px: number) => number; onBack: () => void };
const desktop = () => typeof window !== 'undefined' ? (window as any).electronAPI : undefined;
const defaults = { position: 'topright', durationMs: 6000, scale: 100, soundEnabled: true };
const options = {
  position: ['topright', 'topcenter', 'topleft', 'bottomright', 'bottomcenter', 'bottomleft'] as const,
  durationMs: [4000, 6000, 8000, 10000],
  scale: [80, 100, 120, 140],
};
type Picker = keyof typeof options;

export function NotificationsSettingsScreen({ language, ...props }: Props & { language: string }) {
  const { t } = useTranslation();
  const { activeUser, updateUser } = useUser();
  const recap = activeUser?.settings?.sessionRecap ?? {};
  const patch = (change: RecapSettings) => updateUser({
    settings: { ...activeUser?.settings, sessionRecap: { ...recap, ...change } },
  });
  const nav = useSettingsNavigation<Picker>(props.onBack);
  const [config, setConfig] = useState(defaults);
  const [busy, setBusy] = useState(true);
  const api = desktop();
  useEffect(() => {
    let active = true;
    async function read() {
      try {
        const saved = await api?.getTrophyNotificationConfig?.();
        if (active) setConfig({ ...defaults, ...saved });
      } catch {
        if (active) toastService.show(t('system.failed'));
      } finally {
        if (active) setBusy(false);
      }
    }
    read();
    return () => { active = false; };
  }, [api]);

  async function save(change: Partial<typeof defaults>) {
    if (busy) return;
    setBusy(true);
    try {
      const saved = await api?.setTrophyNotificationConfig?.(change);
      setConfig(current => ({ ...current, ...change, ...saved }));
    } catch {
      toastService.show(t('system.failed'));
    } finally {
      setBusy(false);
    }
  }

  async function preview(rarity: string) {
    try {
      const result = await api?.testTrophyNotification?.(rarity, language);
      if (!result?.success) toastService.show(t('system.failed'));
    } catch {
      toastService.show(t('system.failed'));
    }
  }

  const titles = {
    position: t('settings.trophyPosition'),
    durationMs: t('settings.trophyDuration'),
    scale: t('settings.trophyScale'),
  };
  const format = (key: Picker, value: number | string) => key === 'position'
    ? t(`settings.trophyPos.${value as typeof options.position[number]}`) : key === 'durationMs' ? Number(value) / 1000 + ' s' : value + ' %';
  const picker = (key: Picker): Row => ({
    label: titles[key], value: format(key, config[key]),
    run: i => nav.open(key, options[key].findIndex(v => v === config[key]), i),
  });
  const page = nav.page;
  let rows: Row[];
  if (page) {
    rows = options[page].map(value => ({
      label: format(page, value), value: config[page] === value ? '✓' : '',
      run: () => { if (!busy) { save({ [page]: value }); nav.back(); } },
    }));
  } else if (nav.section === 2) {
    const enabled = recap.enabled !== false;
    const popup = recap.popup !== false;
    const minimum = recap.minimum ?? 5;
    const seconds = recap.seconds ?? 4;
    rows = [{ label: t('recap.title'), hint: t('recap.card'), toggle: enabled, run: () => patch({ enabled: !enabled }) }];
    if (enabled) {
      rows.push(
        { label: t('recap.minimum'), value: minimum + ' min', run: () => patch({ minimum: minimum === 5 ? 15 : minimum === 15 ? 30 : 5 }) },
        { label: t('profile.trophies'), toggle: recap.trophies !== false, run: () => patch({ trophies: recap.trophies === false }) },
        { label: t('recap.popup'), toggle: popup, run: () => patch({ popup: !popup }) },
      );
      if (popup) rows.push(
        { label: t('recap.duration'), value: seconds + ' s', run: () => patch({ seconds: seconds === 4 ? 5 : seconds === 5 ? 8 : 4 }) },
        { label: t('recap.sound'), toggle: !!recap.sound, run: () => patch({ sound: !recap.sound }) },
      );
    }
  } else if (nav.section === 1) {
    rows = (['bronze', 'silver', 'gold', 'platinum'] as const).map(rarity => ({
      label: t(`settings.trophyRarity.${rarity}`), run: () => preview(rarity),
    }));
  } else {
    rows = [
      { label: t('settings.trophySound'), toggle: config.soundEnabled, run: () => save({ soundEnabled: !config.soundEnabled }) },
      picker('position'), picker('durationMs'), picker('scale'),
    ];
  }
  return (
    <SettingsColumns {...props} nav={nav} title={t('device.notifications')} rows={rows}
      sections={[{ label: t('profile.trophies') }, { label: t('settings.trophyTest') }, { label: t('recap.title') }]}
      pageLabel={page ? titles[page] : undefined} />
  );
}

type CaptureProps = Props & { path: string; onSelect: () => void; onReset: () => void };

export function CapturesSettingsScreen({ path, onSelect, onReset, ...props }: CaptureProps) {
  const { t } = useTranslation();
  const nav = useSettingsNavigation(props.onBack);
  const [folder, setFolder] = useState('');
  const [latest, setLatest] = useState<string | null>();
  const [refresh, setRefresh] = useState(0);
  const api = desktop();
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        if (nav.section === 1) {
          setLatest(undefined);
          const uri = await api?.getLatestCapture?.(path);
          if (active) setLatest(uri || null);
        } else if (!path) {
          const defaultPath = await api?.getDefaultCaptureFolder?.();
          if (active) setFolder(defaultPath || '');
        }
      } catch {
        if (active) {
          setLatest(null);
          toastService.show(t('system.failed'));
        }
      }
    }
    load();
    return () => { active = false; };
  }, [api, nav.section, path, refresh]);

  const rows: Row[] = nav.section === 0 ? [
    { label: t('settings.selectFolder'), hint: path || folder || t('settings.defaultCaptures'), run: onSelect },
    ...(path ? [{ label: t('settings.restoreDefault'), run: onReset }] : []),
  ] : [
    { label: t('account.refresh'), run: () => setRefresh(n => n + 1),
      hint: latest === undefined ? '…' : latest === null ? t('device.emptyCaptures') : undefined },
  ];
  return (
    <SettingsColumns {...props} nav={nav} title={t('device.captures')} rows={rows}
      sections={[{ label: t('settings.capturesFolder') }, { label: t('device.latestCapture') }]}>
      {nav.section === 1 && !!latest && (
        <Image source={{ uri: latest }} resizeMode="contain" accessibilityLabel={t('device.latestCapture')}
          style={{ width: '100%', aspectRatio: 16 / 9, marginTop: props.s(24) }} />
      )}
    </SettingsColumns>
  );
}
