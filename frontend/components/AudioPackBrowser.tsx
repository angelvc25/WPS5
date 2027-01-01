import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SettingsColumns, useSettingsNavigation, type Row } from './settings/SettingsColumns';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '@/contexts/LanguageContext';
import { useTheme } from '@/contexts/ThemeContext';
import { soundService } from '@/services/soundService';
import { toastService } from '@/services/toastService';
import VirtualKeyboard from './VirtualKeyboard';
import {
  BUNDLED_AUDIO_PACKS,
  listInstalledAudioPacks,
  mapDeckFilesToRoles,
  pickDeckMusicFile,
  removeInstalledAudioPack,
  saveInstalledAudioPack,
  searchDeckAudioPacks,
  type DeckAudioKind,
  type DeckAudioPack,
  type DeckAudioSort,
} from '@/services/deckAudioService';
import type { SoundName } from '@/constants/themes';

type Pack = Pick<DeckAudioPack, 'name' | 'author' | 'version'> & {
  id: string;
  kind: DeckAudioKind;
  online?: DeckAudioPack;
};
const sorts = [
  ['downloads', 'settings.audioSortDownloads'],
  ['likes', 'settings.audioSortLikes'],
  ['newest', 'settings.audioSortNewest'],
  ['name', 'settings.audioSortName'],
] as const;

type Props = {
  active: boolean;
  gamepadConnected: boolean;
  onExit: () => void;
  s: (px: number) => number;
};

export default function AudioPackBrowser({ active, gamepadConnected, onExit, s }: Props) {
  const { t, language } = useTranslation();
  const { audioPackId, musicPackId, setAudioPack, setMusicPack } = useTheme();
  const nav = useSettingsNavigation<'pack' | 'select' | 'sort' | 'remove'>(onExit);
  const { width, height } = useWindowDimensions();
  const u = (n: number) => n * Math.min(width / 1920, height / 1080);
  const [installed, setInstalled] = useState(() => listInstalledAudioPacks());
  const reloadInstalled = () => setInstalled(listInstalledAudioPacks());
  const local: Pack[] = [...BUNDLED_AUDIO_PACKS, ...installed];
  const [selected, setSelected] = useState<Pack>();
  const [slot, setSlot] = useState<DeckAudioKind>('audio');
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<DeckAudioSort>('downloads');
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [results, setResults] = useState<{ items: DeckAudioPack[]; totalPages: number } | null>(null);
  const [error, setError] = useState(false);
  const kind = nav.section === 1 ? 'audio' : nav.section === 2 ? 'music' : null;
  const sections = [
    { label: t('settings.audioUsing') },
    { label: t('settings.audioTabFx') },
    { label: t('settings.audioTabMusic') },
    { label: t('settings.audioTabDownloaded') },
  ];
  const kindName = (k: DeckAudioKind) => sections[k === 'audio' ? 1 : 2].label;
  const current = (k: DeckAudioKind) => k === 'audio' ? audioPackId : musicPackId;
  const isCurrent = (pack: Pack) => current(pack.kind) === pack.id;
  const apply = (k: DeckAudioKind, id: string | null) => {
    if (k === 'music') setMusicPack(id);
    else {
      setAudioPack(id);
      setTimeout(() => soundService.playActivation().catch(() => {}), 900);
    }
  };

  useEffect(() => {
    if (!active || !kind) return;
    let cancelled = false;
    setResults(null);
    setError(false);
    const timer = setTimeout(async () => {
      try {
        const response = await searchDeckAudioPacks({ query, kind, sort, page, limit: 12 });
        if (!cancelled) setResults(response);
      } catch {
        if (!cancelled) setError(true);
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active, kind, query, sort, page, retry]);

  const changePage = (next: number) => {
    if (!results || next < 1 || next > results.totalPages || next === page) return;
    setPage(next);
    nav.setIndex(0);
  };
  useEffect(() => {
    if (!active || !kind || nav.page || editing || !results || typeof window === 'undefined') return;
    const shortcut = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      const key = event.key.toLowerCase();
      if (key !== 'q' && key !== 'e') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) changePage(page + (key === 'q' ? -1 : 1));
    };
    window.addEventListener('keydown', shortcut, true);
    return () => window.removeEventListener('keydown', shortcut, true);
  });

  const handleDownloadAndUse = async (pack: DeckAudioPack) => {
    if (Platform.OS !== 'web' || !(window as any).electronAPI?.downloadDeckAudioPack) {
      toastService.show(t('settings.desktopOnly'));
      return;
    }
    const kind: DeckAudioKind = pack.target === 'Music' ? 'music' : 'audio';
    const safeId = `deck-${pack.id}`;
    setBusy(true);
    try {
      const res = await (window as any).electronAPI.downloadDeckAudioPack(pack.downloadUrl, safeId, kind);
      if (!res?.success) {
        toastService.show(res?.error || 'DeckThemes');
        return;
      }
      const files: { name: string; rel: string; size: number }[] = (res.files || []).map((f: any) => ({
        name: String(f.name || ''),
        rel: String(f.rel || f.name || ''),
        size: Number(f.size || 0),
      }));
      const ignore: string[] = Array.isArray(res.packJson?.ignore) ? res.packJson.ignore : [];
      let roles: Partial<Record<SoundName, string>> = {};
      if (kind === 'audio') {
        roles = mapDeckFilesToRoles(files, ignore);
        if (Object.keys(roles).length === 0) {
          await (window as any).electronAPI.removeDeckAudioPack(res.dir).catch(() => { });
          toastService.show(t('settings.audioNoCompatible'));
          return;
        }
      } else {
        const musicFile = pickDeckMusicFile(files, ignore);
        if (!musicFile) {
          await (window as any).electronAPI.removeDeckAudioPack(res.dir).catch(() => { });
          toastService.show(t('settings.audioNoCompatible'));
          return;
        }
        roles = { background: musicFile };
      }
      saveInstalledAudioPack({
        id: safeId,
        kind,
        name: pack.name,
        author: pack.author,
        version: pack.version,
        deckId: pack.id,
        dir: res.dir,
        files: files.map((f) => f.rel),
        roles,
        downloadedAt: Date.now(),
      });
      reloadInstalled();
      apply(kind, safeId);
      nav.back();
    } catch (err: any) {
      toastService.show(err?.message || 'DeckThemes');
    } finally {
      setBusy(false);
    }
  };


  const remove = async (pack: Pack) => {
    const entry = installed.find(p => p.id === pack.id);
    if (!entry || busy) return;
    setBusy(true);
    try {
      const result = await (window as any).electronAPI.removeDeckAudioPack(entry.dir);
      if (!result?.success) throw new Error(result?.error || t('settings.audioRemove'));
      if (isCurrent(pack)) apply(pack.kind, null);
      removeInstalledAudioPack(pack.id);
      reloadInstalled();
      nav.selectSection(nav.section, true);
    } catch (err) {
      toastService.show(err instanceof Error ? err.message : t('settings.audioRemove'));
    } finally {
      setBusy(false);
    }
  };

  const icon = (name: React.ComponentProps<typeof Ionicons>['name']) =>
    <Ionicons name={name} size={u(34)} color="#dedde0" />;
  const art = (pack: Pack, size: number) => (
    <View style={{ width: u(size), height: u(size), borderRadius: u(8), overflow: 'hidden',
      backgroundColor: '#ffffff12', alignItems: 'center', justifyContent: 'center' }}>
      {pack.online?.imageUrl ? (
        <Image source={{ uri: pack.online.imageUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
      ) : <Ionicons name={pack.kind === 'audio' ? 'volume-high' : 'musical-notes'} size={u(size * .46)} color="#dedde0" />}
    </View>
  );
  const packRow = (pack: Pack): Row => ({
    label: pack.name,
    leading: art(pack, 76),
    hint: [kind ? '' : kindName(pack.kind), t('settings.audioBy', { author: pack.author })].filter(Boolean).join(' · '),
    value: isCurrent(pack) ? '✓  ' + t('settings.audioUsing')
      : pack.online && !installed.some(p => p.id === pack.id)
        ? '↓ ' + pack.online.downloads.toLocaleString(language) + '   ★ ' + pack.online.stars
        : pack.online ? t('settings.audioTabDownloaded') : '',
    run: i => { setSelected(pack); nav.open('pack', 0, i); },
  });
  const search = (text: string) => {
    setQuery(text.trim());
    setPage(1);
    setEditing(false);
  };
  const rows: Row[] = [];
  let header: React.ReactNode;
  let pageLabel = sections[nav.section].label;
  if (nav.page === 'select') {
    pageLabel = kindName(slot);
    const choose = (id: string | null) => { apply(slot, id); nav.back(); };
    rows.push({ label: t('settings.audioOriginal'), leading: icon('refresh'),
      value: !current(slot) ? '✓' : '', run: () => choose(null) });
    for (const pack of local.filter(p => p.kind === slot)) {
      rows.push({ ...packRow(pack), value: isCurrent(pack) ? '✓' : '', run: () => choose(pack.id) });
    }
    rows.push({ label: t('settings.audioBrowse'), leading: icon('cloud-download-outline'),
      run: () => { setQuery(''); setPage(1); nav.selectSection(slot === 'audio' ? 1 : 2, true); } });
  } else if (nav.page === 'sort') {
    pageLabel = t('shop.sort');
    for (const [id, label] of sorts) {
      rows.push({ label: t(label), value: sort === id ? '✓' : '',
        run: () => { setSort(id); setPage(1); nav.back(); } });
    }
  } else if (selected && (nav.page === 'pack' || nav.page === 'remove')) {
    const pack = selected;
    const online = pack.online;
    const removable = installed.some(p => p.id === pack.id);
    header = (
      <View style={{ flexDirection: 'row', gap: u(36), alignItems: 'center', marginVertical: u(32) }}>
        {art(pack, 210)}
        <View style={{ flex: 1, gap: u(10) }}>
          <Text style={{ color: '#bbbcc5', fontSize: u(23), fontFamily: 'SSTRg' }}>{[kindName(pack.kind), pack.version].filter(Boolean).join(' · ')}</Text>
          <Text numberOfLines={2} style={{ color: 'white', fontSize: u(40), fontFamily: 'SSTLight' }}>{pack.name}</Text>
          <Text numberOfLines={1} style={{ color: '#dedde0', fontSize: u(25), fontFamily: 'SSTLight' }}>
            {t('settings.audioBy', { author: pack.author })}
          </Text>
          {online && <Text style={{ color: '#bbbcc5', fontSize: u(22), fontFamily: 'SSTRg' }}>
            {online.downloads.toLocaleString(language)} {t('settings.audioDownloads')} · ★ {online.stars}
          </Text>}
        </View>
      </View>
    );
    if (nav.page === 'remove') {
      rows.push({ label: t('common.cancel'), run: nav.back },
        { label: t('settings.removeDownloaded'), leading: icon('trash-outline'), run: () => remove(pack) });
    } else {
      if (online && !removable) {
        rows.push({ label: t('settings.audioDownloadUse'), leading: icon('cloud-download-outline'),
          run: () => handleDownloadAndUse(online) });
      } else {
        rows.push({ label: isCurrent(pack) ? t('settings.audioRestore') : t('settings.audioUse'),
          leading: icon(isCurrent(pack) ? 'refresh' : 'checkmark-circle-outline'),
          value: isCurrent(pack) ? t('settings.audioUsing') : '',
          run: () => { apply(pack.kind, isCurrent(pack) ? null : pack.id); nav.back(); } });
        if (removable) rows.push({ label: t('settings.audioRemove'), leading: icon('trash-outline'),
          run: i => nav.open('remove', 0, i) });
      }
      rows.push({ label: t('common.back'), run: nav.back });
    }
  } else if (nav.section === 0) {
    for (const k of ['audio', 'music'] as const) {
      const choices = local.filter(p => p.kind === k);
      const index = choices.findIndex(p => isCurrent(p));
      rows.push({ label: kindName(k), leading: icon(k === 'audio' ? 'volume-high' : 'musical-notes'),
        value: choices[index]?.name ?? t('settings.audioOriginal'),
        run: i => { setSlot(k); nav.open('select', index + 1, i); } });
    }
  } else if (!kind) {
    rows.push(...local.map(packRow));
    if (!local.length) rows.push({ label: t('settings.audioDownloadedEmpty'), leading: icon('cloud-download-outline'),
      run: () => nav.selectSection(1, false) });
  } else {
    rows.push({ label: t('settings.audioSearch'), value: query, leading: icon('search'),
      run: () => { setDraft(query); setEditing(true); } });
    const sortIndex = sorts.findIndex(([id]) => id === sort);
    rows.push({ label: t('shop.sort'), leading: icon('filter'), value: t(sorts[sortIndex][1]),
      run: i => nav.open('sort', sortIndex, i) });
    if (error) {
      rows.push({ label: t('shop.retry', { name: 'DeckThemes' }), leading: icon('refresh'), run: () => setRetry(n => n + 1) });
    } else if (!results) {
      rows.push({ label: t('settings.loading'), leading: <ActivityIndicator color="white" /> });
    } else {
      if (!results.items.length) rows.push({ label: t('search.noResults'), run: () => search('') });
      for (const online of results.items) rows.push(packRow({ ...online, kind, id: 'deck-' + online.id, online }));
      if (results.totalPages > 1) {
        const value = page + ' / ' + results.totalPages;
        if (page > 1) rows.push({ label: t('settings.audioPrev'), value, leading: icon('chevron-back'), run: () => changePage(page - 1) });
        if (page < results.totalPages) rows.push({ label: t('settings.audioNext'), value, leading: icon('chevron-forward'), run: () => changePage(page + 1) });
      }
    }
  }

  const navigation = {
    ...nav,
    selectSection: (index: number, enter: boolean) => {
      if (index !== nav.section) {
        setPage(1);
        setQuery('');
      }
      nav.selectSection(index, enter);
    },
  };
  return (
    <>
      <View style={{ flex: 1, pointerEvents: busy || editing ? 'none' : 'auto' }}>
        <SettingsColumns nav={navigation} s={s} visible={active && !busy && !editing}
          title={t('settings.audioPacks')} sections={sections} rows={rows}
          pageLabel={pageLabel} pageHint={nav.page === 'remove' ? t('settings.audioRemoveConfirm') : undefined}
          beforeRows={header} />
      </View>
      {(busy || (editing && !gamepadConnected)) && (
        <View style={{ position: 'absolute', inset: 0, backgroundColor: '#080910cc', justifyContent: 'center', alignItems: 'center' }}>
          {busy ? (
            <View style={{ flexDirection: 'row', gap: u(20), alignItems: 'center' }}>
              <ActivityIndicator color="white" />
              <Text style={{ fontSize: u(30), color: 'white', fontFamily: 'SSTLight' }}>
                {t(nav.page === 'remove' ? 'settings.loading' : 'settings.downloading')}
              </Text>
            </View>
          ) : (
            <TextInput autoFocus value={draft} onChangeText={setDraft} onSubmitEditing={() => search(draft)}
              onKeyPress={({ nativeEvent }) => { if (nativeEvent.key === 'Escape') setEditing(false); }}
              onBlur={() => setEditing(false)} placeholder={t('settings.audioSearch')} placeholderTextColor="#aaa"
              style={{ width: '52%', padding: u(24), backgroundColor: '#24262f', borderRadius: u(8),
                borderColor: 'white', borderWidth: 2, fontSize: u(30), color: 'white', fontFamily: 'SSTLight' }} />
          )}
        </View>
      )}
      <VirtualKeyboard visible={active && editing && gamepadConnected} value={draft} onChange={setDraft}
        onConfirm={search} onClose={() => setEditing(false)} />
    </>
  );
}
