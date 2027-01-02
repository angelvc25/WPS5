import { useTranslation } from '@/contexts/LanguageContext';
import { PLATFORMS, RETRO_SYSTEMS } from '@/constants/platforms';
import { soundService } from '@/services/soundService';
import { fetchSteamGridData } from '@/services/steamGridService';
import { toastService } from '@/services/toastService';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import PSIcon from './PSIcon';
import { PSIcons } from '@/constants/psIcons';
import VirtualKeyboard from './VirtualKeyboard';
import { Sweep, SpinningBorder, useTravel } from './FocusMotion';
import { Image } from 'expo-image';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useUser } from '@/contexts/UserContext';
import { fetchSteamInfo } from '@/services/steamDescriptionService';
import { fetchPsnMetadata, psnLocaleForLanguage, isPsnEligiblePlatform } from '@/services/psnMetadataService';
import { resolveFieldSyncPreferences } from '@/services/metadataPreferences';
import { fetchRawgFieldData } from '@/services/metadataFields';
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

export interface InstalledProgram {
  name: string;
  path: string;
  cover?: string;
  icon?: string | null;
  location?: string;
  checked?: boolean;
  isCustom?: boolean;
  folderName?: string;
  exeName?: string;
  source?: string;
}

interface AddAppModalProps {
  visible: boolean;
  onClose: () => void;
  onAppsAdded: () => void;
}

const GENERIC_SUBFOLDERS = new Set([
  'bin',
  'binaries',
  'bin32',
  'bin64',
  'x64',
  'x86',
  'x86_64',
  'win32',
  'win64',
  'windows',
  'windows_x64',
  'windows_x86',
  'retail',
  'release',
  'shipping',
  'game',
  'games',
  'engine',
  'build',
  'dist',
  'app',
  'launcher',
  'client',
  'system',
  'root',
  'win',
  'pc',
  'cooked',
  'cookedpc',
  'cookedpcconsole',
]);

function cleanGameTitle(str: string): string {
  let clean = str;
  // Quitar corchetes y paréntesis típicos de grupos de release (e.g. [FitGirl Repack], (DODI), etc.)
  clean = clean.replace(/\[[^\]]*\]/g, ' ').replace(/\([^\)]*\)/g, ' ');
  // Quitar tags de grupos scene (-CODEX, -RUNE, etc.)
  clean = clean.replace(
    /[-_](CODEX|RUNE|CPY|SKIDROW|GOG|TENOKE|FLT|EMPRESS|ElAmigos|FitGirl|DODI|Razor1911|RELOADED|HOODLUM|PLAZA)\b/gi,
    ' ',
  );
  // Reemplazar puntos y guiones bajos por espacios
  clean = clean.replace(/[._]/g, ' ');
  // Quitar tags de versión aislados como v1 0, v1 04
  clean = clean.replace(/\bv\d+(\s\d+)*\b/gi, ' ');
  // Quitar palabras de packaging comunes
  clean = clean.replace(/\b(Repack|Clean Rip)\b/gi, ' ');
  return clean.replace(/\s+/g, ' ').trim();
}

function extractSmartGameName(filePath: string): { suggestedName: string; folderName: string; exeName: string } {
  const normalized = filePath.replace(/\\/g, '/');
  const parts = normalized.split('/').filter(Boolean);
  if (parts.length === 0) return { suggestedName: '', folderName: '', exeName: '' };

  const rawFilename = parts[parts.length - 1];
  const rawExeName = rawFilename.replace(/\.[^/.]+$/, '');
  const exeName = cleanGameTitle(rawExeName);

  let folderName = '';
  // Buscar hacia atrás la carpeta que no sea genérica (bin, x64, etc.)
  for (let i = parts.length - 2; i >= 0; i--) {
    const part = parts[i];
    // Evitar raíces de unidad como "C:" o "D:"
    if (!part || /^[a-zA-Z]:$/.test(part)) break;
    const lower = part.toLowerCase();
    if (GENERIC_SUBFOLDERS.has(lower)) continue;
    folderName = part;
    break;
  }

  const cleanedFolder = folderName ? cleanGameTitle(folderName) : '';

  const isGenericExe =
    /^(game|launcher|shipping|client|start|app|main|play|run|loader|bootstrap|patcher)$/i.test(exeName) ||
    /win(32|64)[-_]shipping/i.test(rawExeName);

  // Se prefiere el nombre de la carpeta si existe, especialmente si el exe es genérico o la carpeta es más descriptiva
  let suggestedName = cleanedFolder || exeName || rawExeName;
  if (!isGenericExe && exeName.length > 4 && (!cleanedFolder || cleanedFolder.length < 3)) {
    suggestedName = exeName;
  }

  return {
    suggestedName: suggestedName || rawExeName,
    folderName: cleanedFolder || folderName,
    exeName: exeName || rawExeName,
  };
}

type Entry = { name: string; path: string; directory?: boolean };
type Picker = 'platform' | 'type' | 'retro' | 'game' | 'media' | 'cover';
type Field = 'search' | 'rename' | 'manual' | 'art';
const pageSize = 7;
const fill = StyleSheet.absoluteFillObject;

export function AddAppModal(props: AddAppModalProps) {
  return props.visible ? <ImportPanel {...props} /> : null;
}

type ProfileImageProps = {
  target: 'picture' | 'cover';
  onSelect: (data: string) => void;
  onClose: () => void;
};

export function ProfileImagePicker(props: ProfileImageProps) {
  return <ImportPanel profile={props} onClose={props.onClose} />;
}

function localImageUri(path: string) {
  const [drive, ...parts] = path.split(String.fromCharCode(92));
  return 'local-file:///' + drive + '/' + parts.map(encodeURIComponent).join('/');
}

async function readProfileImage(path: string): Promise<string> {
  const response = await fetch(localImageUri(path));
  if (!response.ok) throw new Error('Image unavailable');
  const file = await response.blob();
  const extension = path.split('.').pop()?.toLowerCase();
  const mime = extension === 'png' || extension === 'webp' ? 'image/' + extension : 'image/jpeg';
  const blob = file.slice(0, file.size, mime);
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new window.FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
  const image = new window.Image();
  image.src = data;
  await image.decode();
  return data;
}

type PanelProps = AddAppModalProps & { profile?: never } |
  { profile: ProfileImageProps; onClose: () => void; onAppsAdded?: never };

function ImportPanel({ onClose, onAppsAdded, profile }: PanelProps) {
  const { t, language } = useTranslation();
  const { activeUser } = useUser();
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 1920, height / 1080);
  const s = (v: number) => v * scale;
  const api = Platform.OS === 'web' ? (window as any).electronAPI : null;
  const [programs, setPrograms] = useState<InstalledProgram[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState<'game' | 'media' | 'web'>('game');
  const [selectedPlatform, setSelectedPlatform] = useState('PC');
  const [retroSystem, setRetroSystem] = useState('PSP');
  const [isSaving, setIsSaving] = useState(false);
  const [savingStatusText, setSavingStatusText] = useState('');
  const [error, setError] = useState(false);
  const [index, setIndex] = useState(0);
  const [action, setAction] = useState<number | null>(null);
  const [review, setReview] = useState(false);
  const [field, setField] = useState<Field | null>(null);
  const [draft, setDraft] = useState('');
  const [picker, setPicker] = useState<Picker | null>(profile ? 'cover' : null);
  const [folder, setFolder] = useState('');
  const history = useRef<{ folder: string; position: number }[]>([]);
  const [files, setFiles] = useState<Entry[]>([]);
  const [position, setPosition] = useState(0);
  const [reading, setReading] = useState(!!profile);
  const busy = useRef(false);
  const selected = useMemo(() => programs.filter((p) => p.checked), [programs]);
  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return q ? programs.filter((p) => (p.name + ' ' + p.path).toLowerCase().includes(q)) : programs;
  }, [searchQuery, programs]);
  const list = review ? selected : filtered;
  const cursor = Math.min(index, Math.max(0, list.length - 1));
  const current = list[cursor];
  const checked = filtered.length > 0 && filtered.every((p) => p.checked);
  const filePicker = picker === 'game' || picker === 'media' || picker === 'cover';
  const types = [
    { id: 'game', label: t('cc.typeGames') },
    { id: 'media', label: t('cc.typeMedia') },
    { id: 'web', label: t('cc.typeWeb') },
  ] as const;
  const choices: Entry[] =
    picker === 'platform'
      ? PLATFORMS.map((p) => ({ name: p.id, path: p.id }))
      : picker === 'retro'
        ? RETRO_SYSTEMS.map((p) => ({ name: p.label, path: p.id }))
        : picker === 'type'
          ? types.map((p) => ({ name: p.label, path: p.id }))
          : files;
  const rows: Entry[] = picker ? choices : list;
  const focus = picker ? position : cursor;
  const first = Math.max(0, Math.min(rows.length - pageSize, focus - 3));

  useEffect(() => {
    let alive = true;
    if (profile) return;
    async function scan() {
      try {
        const result = await api?.getInstalledPrograms?.();
        if (!alive) return;
        if (!result?.success || !Array.isArray(result.programs)) throw Error();
        setPrograms((previous) => {
          const found = new Map(previous.map((p) => [p.path, p]));
          for (const p of result.programs)
            if (p.name && p.path && !found.has(p.path)) found.set(p.path, { ...p, checked: false });
          return [...found.values()];
        });
        if (!result.programs.length) setAction(0);
      } catch {
        if (alive) {
          setError(true);
          setAction(0);
        }
      } finally {
        if (alive) setLoading(false);
      }
    }
    scan();
    return () => {
      alive = false;
    };
  }, [api, profile]);

  useEffect(() => {
    if (!filePicker) return;
    let alive = true;
    setReading(true);
    setFiles([]);
    setError(false);
    api
      .listImportFiles(folder, picker)
      .then((entries: Entry[]) => {
        if (!alive) return;
        setFiles(entries);
        setPosition((i) => Math.min(i, Math.max(0, entries.length - 1)));
      })
      .catch(() => {
        if (alive) setError(true);
      })
      .finally(() => {
        if (alive) setReading(false);
      });
    return () => {
      alive = false;
    };
  }, [api, folder, picker, filePicker]);

  function update(path: string, changes: Partial<InstalledProgram>) {
    setPrograms((old) => old.map((p) => (p.path === path ? { ...p, ...changes } : p)));
  }
  function addPath(raw: string) {
    const path = raw.trim().replace(/^"|"$/g, '');
    if (!path) return;
    const web = /^https?:\/\//i.test(path);
    let name = '';
    if (web) {
      try {
        name = new URL(path).hostname;
      } catch {
        setError(true);
        return;
      }
      if (selectedType !== 'media' && !selected.length) setSelectedType('web');
    }
    const { suggestedName, exeName, folderName } = extractSmartGameName(path);
    const old = programs.find((p) => p.path.toLowerCase() === path.toLowerCase());
    const item = {
      ...(old ?? { name: name || suggestedName || path, path, exeName, folderName, isCustom: true }),
      checked: true,
    };
    setPrograms((prev) => [item, ...prev.filter((p) => p !== old)]);
    setSearchQuery('');
    setIndex(0);
    setAction(null);
    setReview(false);
  }
  function edit(mode: Field, value = '') {
    setError(false);
    setDraft(value);
    setField(mode);
  }
  function commit(value: string) {
    const text = value.trim();
    if (field === 'search') {
      setSearchQuery(text);
      setIndex(0);
      setAction(null);
      setReview(false);
    }
    if (field === 'rename' && current && text) {
      update(current.path, { name: text });
      if (searchQuery && !review) {
        setSearchQuery('');
        setIndex(programs.indexOf(current));
      }
    }
    if (field === 'art' && current) update(current.path, { cover: text });
    if (field === 'manual') addPath(text);
    setField(null);
  }
  async function browse(kind: Picker, initial = 0) {
    setError(false);
    if (['game', 'media', 'cover'].includes(kind)) {
      if (!api?.listImportFiles) {
        try {
          const path = await (kind === 'cover' ? api?.selectImage?.() : api?.selectFile?.());
          if (path && kind === 'cover' && current) update(current.path, { cover: path });
          else if (path) addPath(path);
          else if (!api) edit(kind === 'cover' ? 'art' : 'manual');
        } catch {
          setError(true);
        }
        return;
      }
      setFiles([]);
      setReading(true);
      history.current = [];
      setFolder('');
    }
    setPosition(Math.max(0, initial));
    setPicker(kind);
  }
  async function applyProfileImage(path: string) {
    if (!profile || busy.current) return;
    busy.current = true;
    setSavingStatusText(t(profile.target === 'picture' ? 'profile.profilePicture' : 'profile.coverImage'));
    setIsSaving(true);
    try {
      profile.onSelect(await readProfileImage(path));
      onClose();
    } catch {
      setError(true);
    } finally {
      busy.current = false;
      setIsSaving(false);
    }
  }

  function choose(i: number) {
    const item = rows[i];
    if (!item) return;
    setError(false);
    if (!picker) {
      setIndex(i);
      setAction(null);
      const p = list[i];
      if (review) edit('rename', p.name);
      else update(p.path, { checked: !p.checked });
      return;
    }
    if (item.directory) {
      history.current.push({ folder, position: i });
      setFolder(item.path);
      setFiles([]);
      setPosition(0);
      return;
    }
    if (profile) {
      void applyProfileImage(item.path);
      return;
    }
    if (picker === 'type') setSelectedType(types[i].id);
    else if (picker === 'platform') setSelectedPlatform(item.path);
    else if (picker === 'retro') setRetroSystem(item.path);
    else if (picker === 'cover' && current) update(current.path, { cover: item.path });
    else addPath(item.path);
    setPicker(null);
  }
  // Función para obtener todos los metadatos y arte del juego (SteamGridDB + IGDB)
  const fetchFullGameMetadata = async (title: string, allowSteam: boolean = true) => {
    const fieldPrefs = resolveFieldSyncPreferences(activeUser?.settings?.syncPreferences);
    // El Store moderno solo indexa PS4/PS5: en plataformas retro/emuladas
    // PSN traería el juego homónimo equivocado, así que esos campos usan IGDB.
    const psnEligible = isPsnEligiblePlatform(selectedPlatform);
    const eff = (src: string): string => (src === 'psn' && !psnEligible ? 'igdb' : src);
    const descSource = eff(fieldPrefs.description);
    const ratingSource = eff(fieldPrefs.rating);
    const infoSource = (key: 'publisher' | 'genres' | 'releaseDate') => eff(fieldPrefs[key]);

    let metadata: {
      image?: string;
      backgroundImage?: string;
      logo?: string;
      description?: string;
      rating?: number;
      publisher?: string;
      genres?: string[];
      releaseDate?: string;
    } = {};

    // 1. Obtener arte desde SteamGridDB (grid/portada, hero/fondo, logo)
    try {
      const res = (window as any).electronAPI?.fetchSteamGridData
        ? await (window as any).electronAPI.fetchSteamGridData(title)
        : await fetchSteamGridData(title);

      if (res?.success && res.data) {
        if (res.data.grid) metadata.image = res.data.grid;
        if (res.data.hero) metadata.backgroundImage = res.data.hero;
        if (res.data.logo) metadata.logo = res.data.logo;
      }
    } catch (e) {
      console.error('[AddAppModal] Error en SteamGridDB para:', title, e);
    }

    // 2. Obtener metadatos desde IGDB (descripción, rating, arte alternativo)
    try {
      if ((window as any).electronAPI?.fetchGameData) {
        const igdbRes = await (window as any).electronAPI.fetchGameData(title);
        if (igdbRes?.success && igdbRes.data) {
          const d = igdbRes.data;
          if (descSource === 'igdb' && d.summary) metadata.description = d.summary;
          if (ratingSource === 'igdb' && (d.rating || d.aggregated_rating)) {
            metadata.rating = Math.round(((d.rating || d.aggregated_rating) / 20) * 10) / 10;
          }
          if (infoSource('publisher') === 'igdb' && Array.isArray(d.involved_companies)) {
            const pub = d.involved_companies.find((c: any) => c?.publisher)?.company?.name;
            if (pub) metadata.publisher = pub;
          }
          if (infoSource('genres') === 'igdb' && Array.isArray(d.genres)) {
            const names = d.genres.map((g: any) => g?.name).filter(Boolean);
            if (names.length > 0) metadata.genres = names;
          }
          if (infoSource('releaseDate') === 'igdb' && d.first_release_date) {
            const dt = new Date(d.first_release_date * 1000);
            metadata.releaseDate = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
          }

          if (!metadata.image && d.cover?.url) {
            let coverUrl = d.cover.url;
            if (coverUrl.startsWith('//')) coverUrl = 'https:' + coverUrl;
            metadata.image = coverUrl.replace('t_thumb', 't_cover_big');
          }

          if (!metadata.backgroundImage) {
            let rawBg = d.artworks?.[0]?.url || d.screenshots?.[0]?.url;
            if (rawBg) {
              if (rawBg.startsWith('//')) rawBg = 'https:' + rawBg;
              metadata.backgroundImage = rawBg.replace('t_thumb', 't_1080p');
            }
          }
        }
      }
    } catch (e) {
      console.error('[AddAppModal] Error en IGDB para:', title, e);
    }

    // 2b. RAWG (descripción, rating e info cuando es la fuente elegida)
    if (
      [
        descSource,
        ratingSource,
        infoSource('publisher'),
        infoSource('genres'),
        infoSource('releaseDate'),
      ].includes('rawg')
    ) {
      try {
        const rawgData = await fetchRawgFieldData(title);
        if (rawgData) {
          if (descSource === 'rawg' && rawgData.description) metadata.description = rawgData.description;
          if (ratingSource === 'rawg' && rawgData.rating != null) metadata.rating = rawgData.rating;
          if (infoSource('publisher') === 'rawg' && rawgData.publisher) metadata.publisher = rawgData.publisher;
          if (infoSource('genres') === 'rawg' && rawgData.genres.length > 0) metadata.genres = rawgData.genres;
          if (infoSource('releaseDate') === 'rawg' && rawgData.releaseDate)
            metadata.releaseDate = rawgData.releaseDate;
        }
      } catch (e) {
        console.error('[AddAppModal] Error en RAWG para:', title, e);
      }
    }

    // 3. PSN: descripción + rating + arte (API propia /api/psn).
    // Se omite en plataformas no elegibles para no mezclar el juego homónimo.
    if (
      psnEligible &&
      [
        descSource,
        ratingSource,
        infoSource('publisher'),
        infoSource('genres'),
        infoSource('releaseDate'),
      ].includes('psn')
    ) {
      try {
        const psnRes = await fetchPsnMetadata(title, { locale: psnLocaleForLanguage(language) });
        if (descSource === 'psn' && psnRes?.details?.description)
          metadata.description = psnRes.details.description;
        if (ratingSource === 'psn' && psnRes?.details?.communityScore != null) {
          metadata.rating = Math.round((psnRes.details.communityScore / 20) * 10) / 10;
        }
        if (infoSource('publisher') === 'psn' && psnRes?.details?.publisher)
          metadata.publisher = psnRes.details.publisher;
        if (infoSource('genres') === 'psn' && psnRes?.details?.genres?.length)
          metadata.genres = psnRes.details.genres;
        if (infoSource('releaseDate') === 'psn' && psnRes?.details?.releaseDate)
          metadata.releaseDate = psnRes.details.releaseDate;
      } catch (e) {
        console.error('[AddAppModal] Error en PSN para:', title, e);
      }
    }

    // PSN como arte alternativo (igual que antes, solo en elegibles).
    if (psnEligible && (!metadata.image || !metadata.backgroundImage)) {
      try {
        const psnRes = await fetchPsnMetadata(title, { locale: psnLocaleForLanguage(language) });
        const psnCover = psnRes?.details?.coverUrl || psnRes?.match?.coverUrl;
        const psnBackground = psnRes?.details?.backgroundUrl || psnRes?.match?.backgroundUrl;
        if (!metadata.image && psnCover) metadata.image = psnCover;
        if (!metadata.backgroundImage && psnBackground) metadata.backgroundImage = psnBackground;
      } catch (e) {
        console.error('[AddAppModal] Error en PSN para:', title, e);
      }
    }

    // 4. Steam: descripción localizada + rating
    if ((descSource === 'steam' || ratingSource === 'steam') && allowSteam) {
      try {
        const info = await fetchSteamInfo(title, language);
        if (descSource === 'steam' && info.description) metadata.description = info.description;
        if (ratingSource === 'steam' && info.rating != null) metadata.rating = info.rating;
      } catch (e) {
        console.error('[AddAppModal] Error en Steam para:', title, e);
      }
    }

    return metadata;
  };

  // Guardar programas seleccionados
  const handleSaveSelected = async () => {
    const selectedPrograms = programs.filter((p) => p.checked);
    if (!selectedPrograms.length || busy.current) return;
    busy.current = true;
    setError(false);
    const completed = new Set<string>();

    setIsSaving(true);
    soundService.playActivation?.();

    try {
      let addedCount = 0;
      if (!api?.saveApp) throw Error();
      const total = selectedPrograms.length;

      for (let i = 0; i < total; i++) {
        const prog = selectedPrograms[i];

        if (selectedType === 'game') {
          setSavingStatusText(t('addModal.downloadingMetadata', { current: i + 1, total, name: prog.name }));
        } else {
          setSavingStatusText(t('addModal.addingApp', { current: i + 1, total, name: prog.name }));
        }

        let appToSave: any = {
          title: prog.name,
          path: prog.path,
          type: selectedType,
          platform:
            selectedType === 'game'
              ? selectedPlatform === 'Xbox' || prog.source === 'xbox'
                ? 'Xbox'
                : selectedPlatform === 'Retro'
                  ? 'Retro'
                  : selectedPlatform
              : '',
          ...(selectedType === 'game' && selectedPlatform === 'Retro' && prog.source !== 'xbox'
            ? { retroSystem: retroSystem.trim() || 'PSP' }
            : {}),
          image: prog.icon || '',
          playtimeMinutes: 0,
          playtime_forever: 0,
        };

        if (selectedType === 'game') {
          const meta = await fetchFullGameMetadata(prog.name, selectedPlatform !== 'Retro');
          if (meta.image) appToSave.image = meta.image;
          if (meta.backgroundImage) appToSave.backgroundImage = meta.backgroundImage;
          if (meta.logo) appToSave.logo = meta.logo;
          if (meta.description) appToSave.description = meta.description;
          if (meta.rating !== undefined) appToSave.rating = meta.rating;
          if (meta.publisher) appToSave.publisher = meta.publisher;
          if (meta.genres) appToSave.genres = meta.genres;
          if (meta.releaseDate) appToSave.releaseDate = meta.releaseDate;
        }

        if (prog.cover) appToSave.image = prog.cover;
        await api.saveApp(appToSave);
        completed.add(prog.path);
        addedCount++;
      }

      toastService.show(
        addedCount === 1
          ? t('addModal.addedSingle', { count: addedCount })
          : t('addModal.addedMultiple', { count: addedCount }),
        { icon: require('@/assets/images/install.png') },
      );

      onAppsAdded?.();
      onClose();
    } catch (err) {
      setError(true);
      if (completed.size) {
        setPrograms((old) => old.filter((p) => !completed.has(p.path)));
        onAppsAdded?.();
      }
      console.error('Error al guardar programas seleccionados:', err);
    } finally {
      busy.current = false;
      setIsSaving(false);
      setSavingStatusText('');
    }
  };

  const labels = {
    game: t('importGames.browse'),
    media: t('importGames.browse'),
    cover: t('importGames.cover'),
    platform: t('cc.platform'),
    type: t('cc.appType'),
    retro: t('importGames.system'),
  };
  const actions: { label: string; icon: keyof typeof Ionicons.glyphMap; run: () => void; primary?: boolean }[] =
    [];
  if (selected.length)
    actions.push({
      icon: review ? 'checkmark-circle-outline' : 'arrow-forward-circle-outline',
      primary: true,
      label: review
        ? t('addModal.addSelectedCount', { count: selected.length })
        : t('importGames.review') + '  ·  ' + selected.length,
      run: () => {
        if (review) void handleSaveSelected();
        else {
          setReview(true);
          setIndex(0);
          setAction(0);
        }
      },
    });
  if (!review) {
    actions.push(
      {
        icon: 'folder-open-outline',
        label: labels.game,
        run: () => browse(selectedType === 'media' ? 'media' : 'game'),
      },
      { icon: 'link-outline', label: t('importGames.manual'), run: () => edit('manual') },
    );
  }
  actions.push({
    icon: 'layers-outline',
    label: t('addModal.typeLabel') + ' ' + types.find((x) => x.id === selectedType)?.label,
    run: () =>
      browse(
        'type',
        types.findIndex((x) => x.id === selectedType),
      ),
  });
  if (selectedType === 'game') {
    actions.push({
      icon: 'game-controller-outline',
      label: labels.platform + '   ·   ' + selectedPlatform,
      run: () =>
        browse(
          'platform',
          PLATFORMS.findIndex((p) => p.id === selectedPlatform),
        ),
    });
    if (selectedPlatform === 'Retro')
      actions.push({
        icon: 'hardware-chip-outline',
        label: labels.retro + '   ·   ' + retroSystem,
        run: () =>
          browse(
            'retro',
            RETRO_SYSTEMS.findIndex((p) => p.id === retroSystem),
          ),
      });
  }
  if (current) {
    actions.push(
      { icon: 'pencil-outline', label: t('addModal.editName'), run: () => edit('rename', current.name) },
      { icon: 'image-outline', label: labels.cover, run: () => browse('cover') },
    );
    if (!review)
      actions.push({
        icon: 'checkbox-outline',
        label: checked ? t('importGames.clear') : t('importGames.selectAll'),
        run: () => {
          const paths = new Set(filtered.map((p) => p.path));
          setPrograms((old) => old.map((p) => (paths.has(p.path) ? { ...p, checked: !checked } : p)));
          setAction(null);
        },
      });
  }
  const option = action === null || picker ? null : Math.min(action, actions.length - 1);
  const direction = useTravel(option === null ? focus : 10000 + option, 1);
  const back = () => {
    if (busy.current) return;
    soundService.playBack();
    setError(false);
    if (field) {
      setField(null);
      return;
    }
    if (picker) {
      const prev = filePicker ? history.current.pop() : undefined;
      if (prev) {
        setFolder(prev.folder);
        setFiles([]);
        setPosition(prev.position);
      } else if (profile) {
        onClose();
      } else {
        setPicker(null);
        setReading(false);
        if (filePicker) setAction(current ? null : 0);
      }
      return;
    }
    if (review) {
      setReview(false);
      setIndex(
        Math.max(
          0,
          filtered.findIndex((p) => p.path === current?.path),
        ),
      );
      setAction(null);
    } else if (action !== null && current) setAction(null);
    else if (searchQuery) {
      setSearchQuery('');
      setIndex(0);
      setAction(null);
    } else onClose();
  };
  // Actualizar la captura antes de pintar cada nivel, incluso mientras se lee una carpeta.
  useLayoutEffect(() => {
    if (Platform.OS !== 'web' || field) return;
    function keyup(event: KeyboardEvent) {
      if (event.key === 'Escape') event.stopImmediatePropagation();
    }
    function mouseBack(event: MouseEvent) {
      if (event.button !== 3) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === 'mouseup') back();
    }
    function keydown(event: KeyboardEvent) {
      const goBack = event.key === 'BrowserBack' || (event.altKey && event.key === 'ArrowLeft');
      if (!goBack && (event.altKey || event.ctrlKey || event.metaKey)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const k = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      if (busy.current || (event.repeat && (goBack || !k.startsWith('Arrow')))) return;
      if (goBack || ['Escape', 'Backspace', 'b'].includes(k)) {
        back();
        return;
      }
      if (k === 't' && !picker && !review) {
        edit('search', searchQuery);
        return;
      }
      if (k === 'x' && !picker && current) {
        edit('rename', current.name);
        return;
      }
      if (!profile && k === 'x' && picker === 'cover') {
        setPicker(null);
        edit('art', current?.cover);
        return;
      }
      if (k === 's' && !picker && selected.length && !review) {
        actions[0].run();
        return;
      }
      if (k === 'Enter' || k === ' ') {
        soundService.playActivation();
        if (option !== null) actions[option].run();
        else if (rows.length) choose(focus);
        else if (!picker) setAction(0);
        return;
      }
      if (!picker && k === 'ArrowRight') {
        setAction(0);
      } else if (!picker && k === 'ArrowLeft') {
        setAction(null);
      } else if (option !== null && (k === 'ArrowDown' || k === 'ArrowUp')) {
        setAction((option + (k === 'ArrowDown' ? 1 : -1) + actions.length) % actions.length);
      } else if (['ArrowDown', 'ArrowUp', 'q', 'e', 'PageDown', 'PageUp'].includes(k)) {
        const d =
          k === 'ArrowUp' ? -1 : k === 'ArrowDown' ? 1 : k === 'q' || k === 'PageUp' ? -pageSize : pageSize;
        const next = Math.max(0, Math.min(rows.length - 1, focus + d));
        if (picker) setPosition(next);
        else {
          setIndex(next);
          setAction(rows.length ? null : 0);
        }
      } else return;
      soundService.playNavigation();
    }
    window.addEventListener('keydown', keydown, true);
    window.addEventListener('keyup', keyup, true);
    window.addEventListener('mousedown', mouseBack, true);
    window.addEventListener('mouseup', mouseBack, true);
    return () => {
      window.removeEventListener('keydown', keydown, true);
      window.removeEventListener('keyup', keyup, true);
      window.removeEventListener('mousedown', mouseBack, true);
      window.removeEventListener('mouseup', mouseBack, true);
    };
  });
  const preview = picker === 'cover' && rows[focus] && !rows[focus].directory
    ? localImageUri(rows[focus].path) : null;
  const title = profile ? t(profile.target === 'picture' ? 'profile.profilePicture' : 'profile.coverImage')
    : picker ? labels[picker] : review ? t('importGames.selected') : t('importGames.library');
  const hint = picker ? folder : current?.path;
  const text = (size: number, strong = false, color = '#f3f6ff') => ({
    fontFamily: strong ? 'SSTBold' : 'SSTLight',
    fontSize: s(size),
    color,
  });
  const row = { flexDirection: 'row', alignItems: 'center' } as const;
  const muted = '#c1cbd9';
  const icon = current?.cover || current?.icon;
  const imageUri =
    icon && /^[A-Za-z]:/.test(icon) ? 'file:///' + icon.split(String.fromCharCode(92)).join('/') : icon;
  const outline = (active: boolean) =>
    active ? (
      <>
        <SpinningBorder wide />
        <Sweep direction={direction} radius={s(10)} />
      </>
    ) : null;
  const buttonHint = (buttons: string[], label: string) => (
    <View style={[row, { gap: s(8) }]}>
      {buttons.map((char) => (
        <PSIcon key={char} char={char} size={s(28)} />
      ))}
      <Text style={text(21)}>{label}</Text>
    </View>
  );
  const offset = (delta: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, focus + delta));
    if (picker) setPosition(next);
    else {
      setIndex(next);
      setAction(null);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={Platform.OS === 'web' ? undefined : back}>
      <View nativeID="wps-add-app-modal" style={{ flex: 1, backgroundColor: '#070a10', justifyContent: 'center', alignItems: 'center' }}>
        <Image
          source={require('@/assets/images/gamesGrid.png')}
          contentFit="cover"
          style={[fill, { opacity: 0.24 }]}
        />
        <LinearGradient
          colors={['#040811eb', '#0a1729cb', '#111b2bb5']}
          style={fill}
          start={{ x: 0, y: 1 }}
          end={{ x: 1, y: 0 }}
        />
        <View pointerEvents={isSaving || field ? 'none' : 'auto'} style={{ width: s(1630), height: s(952) }}>
          <View style={[row, { height: s(108), gap: s(24) }]}>
            <Pressable
              accessibilityLabel={t('common.back')}
              onPress={back}
              style={{ padding: s(12), backgroundColor: '#ffffff16', borderRadius: s(42) }}
            >
              <Ionicons name="chevron-back" size={s(34)} color="white" />
            </Pressable>
            <Text style={text(48)}>{title}</Text>
            <View style={{ flex: 1 }} />
            {!picker && !review && (
              <Pressable
                onPress={() => edit('search', searchQuery)}
                style={[
                  row,
                  {
                    gap: s(15),
                    paddingHorizontal: s(24),
                    height: s(62),
                    borderRadius: s(34),
                    backgroundColor: '#ffffff18',
                  },
                ]}
              >
                <Ionicons name="search" size={s(27)} color="white" />
                <Text numberOfLines={1} style={[text(23), { maxWidth: s(440) }]}>
                  {searchQuery || t('addModal.searchPlaceholder')}
                </Text>
                <PSIcon char={PSIcons.triangle} size={s(28)} color="#a2ffda" />
              </Pressable>
            )}
          </View>
          <View style={{ flexDirection: 'row', gap: s(58), height: s(754) }}>
            <View style={{ width: s(988) }}>
              <View style={[row, { height: s(76), justifyContent: 'space-between' }]}>
                <Text numberOfLines={1} ellipsizeMode="middle" style={[text(25, false, muted), { flex: 1 }]}>
                  {picker ? folder || title : review ? t('importGames.review') : t('importGames.installed')}
                </Text>
                <Pressable
                  accessibilityLabel={t('common.back')}
                  onPress={() => offset(-pageSize)}
                  style={{ padding: s(14) }}
                >
                  <Ionicons name="chevron-up" color={muted} size={s(24)} />
                </Pressable>
                <Text style={text(22, true)}>
                  {rows.length ? focus + 1 : 0} / {rows.length}
                </Text>
                <Pressable
                  accessibilityLabel={t('importGames.page')}
                  onPress={() => offset(pageSize)}
                  style={{ padding: s(14) }}
                >
                  <Ionicons name="chevron-down" color={muted} size={s(24)} />
                </Pressable>
              </View>
              <View
                {...(Platform.OS === 'web'
                  ? {
                      onWheel: (event: any) => {
                        if (event.deltaY) offset(Math.sign(event.deltaY));
                      },
                    }
                  : {})}
              >
                {!rows.length && (
                  <View style={{ height: s(560), justifyContent: 'center', alignItems: 'center', gap: s(22) }}>
                    {(picker ? reading : loading) ? (
                      <ActivityIndicator size="large" color="white" />
                    ) : (
                      <Ionicons name="folder-open-outline" size={s(74)} color={muted} />
                    )}
                    <Text style={[text(26), { textAlign: 'center' }]}>
                      {picker
                        ? reading
                          ? t('addModal.scanning')
                          : t('importGames.filesEmpty')
                        : loading
                          ? t('addModal.scanning')
                          : searchQuery
                            ? t('addModal.emptySearch')
                            : t('importGames.browse')}
                    </Text>
                  </View>
                )}
                {rows.slice(first, first + pageSize).map((entry, n) => {
                  const i = first + n,
                    active = i === focus && option === null && !field && !isSaving;
                  const p = picker ? null : list[i];
                  const fg = active ? '#101723' : '#fff';
                  return (
                    <Pressable
                      key={entry.path}
                      accessibilityRole="button"
                      accessibilityLabel={entry.name}
                      accessibilityState={{ selected: active, checked: p?.checked }}
                      onPress={() => choose(i)}
                      style={[
                        row,
                        {
                          height: s(82),
                          marginBottom: s(14),
                          borderRadius: s(10),
                          gap: s(20),
                          paddingHorizontal: s(22),
                          backgroundColor: active ? '#f4f6fc' : i === focus ? '#ffffff29' : '#ffffff0e',
                        },
                      ]}
                    >
                      {outline(active)}
                      {p?.icon ? (
                        <Image
                          source={{ uri: p.icon }}
                          style={{ width: s(48), height: s(48) }}
                          contentFit="contain"
                        />
                      ) : (
                        <Ionicons
                          name={
                            entry.directory ? 'folder' : picker ? 'document-outline' : 'game-controller-outline'
                          }
                          size={s(40)}
                          color={fg}
                        />
                      )}
                      <Text numberOfLines={1} style={[text(26, active, fg), { flex: 1 }]}>
                        {entry.name}
                      </Text>
                      {p?.source && <Text style={text(17, true, fg)}>{p.source.toUpperCase()}</Text>}
                      <Ionicons
                        name={picker ? 'chevron-forward' : p?.checked ? 'checkmark-circle' : 'ellipse-outline'}
                        color={p?.checked ? (active ? '#076cbe' : '#86d2ff') : fg}
                        size={s(31)}
                      />
                    </Pressable>
                  );
                })}
              </View>
            </View>
            <View style={{ flex: 1, paddingTop: s(28) }}>
              <View style={[row, { height: s(124), gap: s(22), marginBottom: s(20) }]}>
                {!picker && imageUri ? (
                  <Image
                    source={{ uri: imageUri }}
                    style={{ width: s(98), height: s(98), borderRadius: s(12) }}
                    contentFit="contain"
                  />
                ) : (
                  <Ionicons
                    name={picker ? 'folder-open-outline' : 'albums-outline'}
                    color="#bfddff"
                    size={s(62)}
                  />
                )}
                <View style={{ flex: 1, gap: s(8) }}>
                  <Text numberOfLines={1} style={text(29, true)}>
                    {rows[focus]?.name || t(picker ? 'importGames.browse' : 'importGames.choose')}
                  </Text>
                  <Text numberOfLines={2} ellipsizeMode="middle" style={text(19, false, muted)}>
                    {picker ? rows[focus]?.path : hint}
                  </Text>
                </View>
              </View>
              {picker ? (
                <View style={{ gap: s(22) }}>
                  {!!preview && (
                    <Pressable onPress={() => choose(focus)} accessibilityLabel={t('common.select')}
                      style={{ alignSelf: 'center', width: s(profile?.target === 'picture' ? 390 : 560),
                        height: s(profile?.target === 'picture' ? 390 : 315), backgroundColor: '#0005',
                        overflow: 'hidden', borderRadius: s(profile?.target === 'picture' ? 195 : 12) }}>
                      <Image key={preview} source={{ uri: preview }} contentFit={profile ? 'cover' : 'contain'}
                        style={fill} />
                    </Pressable>
                  )}
                  {buttonHint([PSIcons.cross], t('common.select'))}
                  {!profile && picker === 'cover' && (
                    <Pressable
                      onPress={() => {
                        setPicker(null);
                        edit('art', current?.cover);
                      }}
                    >
                      {buttonHint([PSIcons.square], t('importGames.manual'))}
                    </Pressable>
                  )}
                </View>
              ) : (
                actions.map((item, i) => {
                  const active = option === i && !field && !isSaving;
                  const fg = active ? '#101826' : 'white';
                  return (
                    <Pressable
                      key={item.icon}
                      accessibilityRole="button"
                      accessibilityLabel={item.label}
                      accessibilityState={{ selected: active }}
                      onPress={item.run}
                      style={[
                        row,
                        {
                          height: s(55),
                          borderRadius: s(10),
                          paddingHorizontal: s(18),
                          marginBottom: s(10),
                          gap: s(16),
                          backgroundColor: active ? 'white' : item.primary ? '#075fb6' : '#ffffff10',
                        },
                      ]}
                    >
                      {outline(active)}
                      <Ionicons name={item.icon} size={s(25)} color={fg} />
                      <Text numberOfLines={1} style={[text(22, active || item.primary, fg), { flex: 1 }]}>
                        {item.label}
                      </Text>
                      <Ionicons name="chevron-forward" size={s(19)} color={fg} />
                    </Pressable>
                  );
                })
              )}
            </View>
          </View>
          <View
            style={[
              row,
              { height: s(90), borderTopWidth: 1, borderTopColor: '#ffffff30', justifyContent: 'space-between' },
            ]}
          >
            <Text style={text(22, true, error ? '#ffb1a0' : '#b4dcff')}>
              {error ? t('importGames.error') : profile ? t('importGames.browse') : t('importGames.selected') + '   ' + selected.length}
            </Text>
            <View style={[row, { gap: s(30) }]}>
              {rows.length > pageSize && buttonHint([PSIcons.l1, PSIcons.r1], t('importGames.page'))}
              {!picker && buttonHint([PSIcons.dpadLeft, PSIcons.dpadRight], t('importGames.options'))}
              {!picker && current && buttonHint([PSIcons.square], t('addModal.editName'))}
              {buttonHint(
                [PSIcons.cross],
                review && option === null ? t('addModal.editName') : t('common.select'),
              )}
              {buttonHint([PSIcons.circle], t('common.back'))}
            </View>
          </View>
        </View>
        {isSaving && (
          <View
            style={[
              fill,
              { justifyContent: 'center', alignItems: 'center', backgroundColor: '#050911ed', gap: s(32) },
            ]}
          >
            <ActivityIndicator size="large" color="#fff" />
            <Text style={text(28)}>{savingStatusText}</Text>
          </View>
        )}
        {field && (
          <View style={[fill, { backgroundColor: '#020611dc', alignItems: 'center', paddingTop: s(88) }]}>
            <Text style={text(38)}>
              {field === 'search'
                ? t('importGames.search')
                : field === 'rename'
                  ? t('addModal.editName')
                  : field === 'art'
                    ? labels.cover
                    : t('importGames.manual')}
            </Text>
            {field === 'rename' && current?.exeName && (
              <Pressable onPress={() => setDraft(current.exeName!)}>
                <Text style={text(23)}>
                  {t('importGames.useName')} · {current.exeName}
                </Text>
              </Pressable>
            )}
            <VirtualKeyboard
              physicalText
              visible
              value={draft}
              onChange={setDraft}
              onClose={() => setField(null)}
              onConfirm={commit}
            />
          </View>
        )}
      </View>
    </Modal>
  );
}
export default AddAppModal;
