import { useTranslation } from '@/contexts/LanguageContext';
import { Image } from 'expo-image';
import React, { useEffect, useState } from 'react';
import { Linking, TextInput } from 'react-native';
import { SettingsColumns, useSettingsNavigation, type Row } from './settings/SettingsColumns';
import { soundService } from '../services/soundService';
import { toastService } from '../services/toastService';
import {
  EMULATORS,
  checkBiosFolder,
  detectEmulatorExe,
  emptyEmulatorConfig,
  formatBytes,
  importRomsToLauncher,
  isEmulatorReady,
  pickEmulatorExe,
  pickFolder,
  romDisplayName,
  scanRomFolders,
  type EmulatorConfig,
  type EmulatorDef,
  type RomFolderStat,
  type ScannedRom,
} from '../services/emulationService';
import type { UserProfile } from './UserSelectScreen';

interface EmulationViewProps {
  s: (px: number) => number;
  visible: boolean;
  activeUser: UserProfile | null;
  updateUser: (updates: Partial<UserProfile>) => void;
  libraryGames: any[];
  onBack: () => void;
  onGamesImported?: () => void;
}

function formatLastScan(t: (key: any, params?: any) => string, timestamp: number | null): string {
  if (!timestamp) return t('emu.neverScanned');
  const diffMin = Math.max(0, Math.round((Date.now() - timestamp) / 60000));
  let time: string;
  if (diffMin < 1) time = t('emu.justNow');
  else if (diffMin < 60) time = t('emu.minutesAgo', { n: diffMin });
  else if (diffMin < 60 * 24) time = t('emu.hoursAgo', { n: Math.round(diffMin / 60) });
  else time = t('emu.daysAgo', { n: Math.round(diffMin / (60 * 24)) });
  return t('emu.lastScan', { time });
}

export const EmulationView = ({ s, visible, activeUser, updateUser, libraryGames, onBack, onGamesImported }: EmulationViewProps) => {
  const { t, language } = useTranslation();
  const configs: Record<string, EmulatorConfig> = (activeUser?.settings as any)?.emulators || {};
  const nav = useSettingsNavigation<'wizard' | 'emulator' | 'roms' | 'library' | 'folder' | 'remove'>(onBack);
  const def = EMULATORS[nav.section];
  const cfg = configs[def.id] || emptyEmulatorConfig();
  const wizardConsole = nav.page === 'wizard' ? def : null;
  const managingConsole = nav.page && !wizardConsole ? def : null;
  const [selectedFolder, setSelectedFolder] = useState('');
  const [manageScanning, setManageScanning] = useState(false);
  const [libraryFilter, setLibraryFilter] = useState('');
  const [wizardStep, setWizardStep] = useState(0); // 0 exe · 1 bios · 2 roms · 3 fin
  const [exePath, setExePath] = useState<string | null>(null);
  const [detectingExe, setDetectingExe] = useState(false);
  const [biosPath, setBiosPath] = useState<string | null>(null);
  const [biosDetected, setBiosDetected] = useState(false);
  const [checkingBios, setCheckingBios] = useState(false);
  const [romPaths, setRomPaths] = useState<string[]>([]);
  const [scannedRoms, setScannedRoms] = useState<ScannedRom[]>([]);
  const [scanning, setScanning] = useState(false);
  const [importedCount, setImportedCount] = useState(0);
  const [finishing, setFinishing] = useState(false);

  const stepsFor = (def: EmulatorDef) => (def.biosPatterns?.length ? [0, 1, 2, 3] : [0, 2, 3]);
  const stepIndex = wizardConsole ? stepsFor(wizardConsole).indexOf(wizardStep) : 0;
  const stepCount = wizardConsole ? stepsFor(wizardConsole).length : 0;

  const openWizard = (index: number) => {
    const cfg = configs[def.id] || emptyEmulatorConfig();
    nav.open('wizard', 0, index);
    setDetectingExe(false);
    setExePath(cfg.exePath);
    setBiosPath(cfg.biosPath);
    setBiosDetected(cfg.biosDetected);
    // Sana configs viejas: si se perdieron las carpetas, se recuperan de los stats.
    const folders = (cfg.romPaths || []).length > 0 ? cfg.romPaths : Object.keys(cfg.romFolderStats || {});
    setRomPaths(folders);
    setScannedRoms([]);
    setImportedCount(0);
    setWizardStep(0);
  };
  const persistConfig = (def: EmulatorDef, partial: Partial<EmulatorConfig>) => {
    const current = configs[def.id] || emptyEmulatorConfig();
    updateUser({
      settings: {
        ...activeUser?.settings,
        emulators: { ...configs, [def.id]: { ...current, ...partial } },
      } as any,
    });
  };

  // Detección automática del ejecutable al entrar al paso 0.
  useEffect(() => {
    if (!wizardConsole || wizardStep !== 0 || exePath) return;
    let cancelled = false;
    setDetectingExe(true);
    detectEmulatorExe(wizardConsole).then((found) => {
      if (cancelled) return;
      setDetectingExe(false);
      if (found) setExePath(found);
    });
    return () => {
      cancelled = true;
    };
  }, [wizardConsole, wizardStep, exePath]);

  const handlePickExe = async () => {
    const picked = await pickEmulatorExe();
    if (picked) {
      setDetectingExe(false);
      setExePath(picked);
      soundService.playActivation?.();
    }
  };

  const handlePickBios = async () => {
    const picked = await pickFolder();
    if (picked && wizardConsole?.biosPatterns) {
      setBiosPath(picked);
      setCheckingBios(true);
      const check = await checkBiosFolder(picked, wizardConsole.biosPatterns);
      setCheckingBios(false);
      setBiosDetected(check.found);
      soundService.playActivation?.();
    }
  };

  const handleRecheckBios = async () => {
    if (!biosPath || !wizardConsole?.biosPatterns) return;
    setCheckingBios(true);
    const check = await checkBiosFolder(biosPath, wizardConsole.biosPatterns);
    setCheckingBios(false);
    setBiosDetected(check.found);
    soundService.playNavigation();
  };

  const handleAddRomFolder = async () => {
    const picked = await pickFolder();
    if (picked && !romPaths.some((p) => p.toLowerCase() === picked.toLowerCase())) {
      setScannedRoms([]);
      setRomPaths((prev) => [...prev, picked]);
      soundService.playActivation?.();
    }
  };

  const handleScanRoms = async () => {
    if (!wizardConsole || romPaths.length === 0) return;
    setScanning(true);
    try {
      const result = await scanRomFolders(wizardConsole, romPaths);
      setScannedRoms(result.roms);
    } catch {
      toastService.show(t('system.failed'));
    } finally {
      setScanning(false);
    }
  };

  const handleFinish = async () => {
    if (!wizardConsole || !exePath || finishing) return;
    setFinishing(true);
    try {
      const { added } = await rescanAndImport(wizardConsole, exePath, romPaths, {
        exePath, biosPath, biosDetected, romPaths,
      });
      setImportedCount(added);
      if (added > 0) {
        toastService.show(t('emu.importToast', { count: added, name: wizardConsole.name }), {
          icon: require('@/assets/images/install.png'),
        });
      }
      step(3);
    } catch {
      toastService.show(t('system.failed'));
    } finally {
      setFinishing(false);
    }
  };

  /**
   * Reescanea carpetas, actualiza stats/ROMs en la config e importa al
   * launcher solo las ROMs nuevas. Hace UNA sola escritura de settings
   * (con `extra` para datos del wizard) para no pisar cambios con closures
   * obsoletos. Usado por el wizard y por Gestionar.
   */
  const rescanAndImport = async (
    def: EmulatorDef,
    exePath: string,
    folders: string[],
    extra?: Partial<EmulatorConfig>,
  ) => {
    const stats: Record<string, RomFolderStat> = {};
    const seen = new Set<string>();
    const allRoms: ScannedRom[] = [];
    for (const folder of folders) {
      const result = await scanRomFolders(def, [folder]);
      const fresh = result.roms.filter((r) => {
        const key = r.path.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
      stats[folder] = {
        count: fresh.length,
        scannedAt: Date.now(),
        sizeBytes: fresh.reduce((acc, r) => acc + (r.size || 0), 0),
      };
      allRoms.push(...fresh);
    }
    const cfg = { ...(configs[def.id] || emptyEmulatorConfig()), ...(extra || {}) };
    // Rutas ya presentes: path del juego, launchArgs completo y cada ruta
    // entrecomillada dentro de launchArgs (los juegos de emulador guardan
    // el exe en `path` y la ROM citada en `launchArgs`).
    const existingPaths = new Set<string>();
    const addVariant = (p: unknown) => {
      const raw = String(p || '');
      if (!raw) return;
      existingPaths.add(raw.toLowerCase());
      const quoted = raw.match(/"([^"]+)"/g);
      if (quoted) quoted.forEach((q) => existingPaths.add(q.replace(/"/g, '').toLowerCase()));
    };
    for (const game of libraryGames || []) {
      addVariant((game as any)?.path);
      addVariant((game as any)?.launchArgs);
    }
    // El historial solo cuenta si el juego sigue en la librería: si el
    // usuario lo borró, el reescaneo debe volver a añadirlo.
    const liveAddedPaths = (cfg.addedPaths || []).filter((p) => existingPaths.has(p.toLowerCase()));
    for (const p of liveAddedPaths) existingPaths.add(p.toLowerCase());

    const { added, addedPaths } = await importRomsToLauncher(
      def, exePath, allRoms, existingPaths, { language, rawPrefs: activeUser?.settings?.syncPreferences },
    );
    const nextEmulators = {
      ...configs,
      [def.id]: {
        ...cfg,
        exePath,
        romFolderStats: stats,
        roms: allRoms.map((r) => ({ name: r.name, path: r.path, size: r.size || 0 })),
        gameCount: allRoms.length,
        lastScanAt: Date.now(),
        addedPaths: [...liveAddedPaths, ...addedPaths],
      },
    };
    const nextSettings: any = { ...activeUser?.settings, emulators: nextEmulators };
    // Para PS3, la carpeta del emulador alimenta también los trofeos RPCS3.
    if (def.id === 'ps3') {
      nextSettings.rpcs3Path = exePath.replace(/[/\\][^/\\]+$/, '');
    }
    updateUser({ settings: nextSettings });
    if (added > 0) onGamesImported?.();
    return { roms: allRoms, added };
  };

  // ── Acciones de Gestionar ─────────────────────────────────────────────────
  const handleManageRedetectExe = async (def: EmulatorDef) => {
    const found = await detectEmulatorExe(def);
    if (found) {
      persistConfig(def, { exePath: found });
      soundService.playActivation?.();
    } else {
      soundService.playBack?.();
    }
  };

  const handleManageBrowseExe = async (def: EmulatorDef) => {
    const picked = await pickEmulatorExe();
    if (picked) {
      persistConfig(def, { exePath: picked });
      soundService.playActivation?.();
    }
  };

  const handleManageBrowseBios = async (def: EmulatorDef) => {
    if (!def.biosPatterns) return;
    const picked = await pickFolder();
    if (picked) {
      const check = await checkBiosFolder(picked, def.biosPatterns);
      persistConfig(def, { biosPath: picked, biosDetected: check.found });
      soundService.playActivation?.();
    }
  };

  const handleManageRecheckBios = async (def: EmulatorDef) => {
    const cfg = configs[def.id];
    if (!cfg?.biosPath || !def.biosPatterns) return;
    const check = await checkBiosFolder(cfg.biosPath, def.biosPatterns);
    persistConfig(def, { biosDetected: check.found });
    soundService.playNavigation();
  };

  const handleManageAddRomFolder = async (def: EmulatorDef) => {
    const picked = await pickFolder();
    if (!picked) return;
    const cfg = configs[def.id] || emptyEmulatorConfig();
    if ((cfg.romPaths || []).some((p) => p.toLowerCase() === picked.toLowerCase())) return;
    persistConfig(def, { romPaths: [...(cfg.romPaths || []), picked] });
    soundService.playActivation?.();
  };

  const handleManageRemoveRomFolder = (def: EmulatorDef, folder: string) => {
    const cfg = configs[def.id] || emptyEmulatorConfig();
    persistConfig(def, { romPaths: (cfg.romPaths || []).filter((p) => p !== folder) });
    soundService.playBack?.();
  };

  const handleManageRescan = async (def: EmulatorDef) => {
    const cfg = configs[def.id];
    if (!cfg?.exePath || manageScanning) return;
    setManageScanning(true);
    const { added } = await rescanAndImport(def, cfg.exePath, cfg.romPaths || []);
    setManageScanning(false);
    if (added > 0) {
      toastService.show(t('emu.importToast', { count: added, name: def.name }), {
        icon: require('@/assets/images/install.png'),
      });
    }
    soundService.playActivation?.();
  };

  // Configs creadas antes del catálogo (gameCount>0 pero sin roms guardadas):
  // al abrir Gestionar se reescanea una vez para poblar la pestaña Biblioteca.
  const autoRescannedRef = React.useRef<Record<string, boolean>>({});
  useEffect(() => {
    if (!managingConsole || wizardConsole || manageScanning) return;
    const cfg = configs[managingConsole.id];
    if (!cfg?.exePath || (cfg.romPaths || []).length === 0) return;
    if ((cfg.roms || []).length > 0) return;
    if (autoRescannedRef.current[managingConsole.id]) return;
    autoRescannedRef.current[managingConsole.id] = true;
    handleManageRescan(managingConsole);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [managingConsole, wizardConsole, configs]);

  const ready = isEmulatorReady(cfg);
  const folders = cfg.romPaths || [];
  const roms = cfg.roms || [];
  const steps = stepsFor(def);
  const step = (next: number) => {
    nav.setIndex(0);
    setWizardStep(next);
  };
  const back = () => {
    if (finishing || scanning) return;
    if (wizardConsole && wizardStep > 0 && wizardStep < 3) {
      soundService.playBack();
      step(steps[stepIndex - 1]);
    } else nav.back();
  };
  const rescan: Row = {
    label: manageScanning ? t('emu.scanning') : t('emu.rescanLibrary'),
    hint: formatLastScan(t, cfg.lastScanAt ?? null),
    run: manageScanning ? undefined : () => handleManageRescan(def),
  };
  const emulator = def.emulatorName;
  const name = def.name;
  let pageLabel = '';
  let pageHint: string | undefined;
  let rows: Row[];
  switch (nav.page) {
    case 'wizard': {
      pageLabel = t('emu.wizardTitle', { name }) + '   ' + (stepIndex + 1) + ' / ' + stepCount;
      if (wizardStep === 0) {
        pageHint = t('emu.stepExe', { emulator });
        rows = [
          { label: exePath ? t('emu.continue') : t('emu.browseManually'),
            hint: exePath || (detectingExe ? t('emu.detecting') : t('emu.exeNotFound', { emulator })),
            run: exePath ? () => step(steps[1]) : handlePickExe },
          { label: t('emu.noEmulator', { emulator }), run: () => Linking.openURL(def.downloadUrl) },
        ];
        if (exePath) rows.splice(1, 0, { label: t('emu.browseManually'), run: handlePickExe });
      } else if (wizardStep === 1) {
        pageHint = t('emu.stepBiosDesc');
        rows = [
          { label: t('emu.biosSelect'), hint: biosPath || t('emu.biosNone'), run: handlePickBios },
          { label: t('emu.biosRecheck'), value: checkingBios ? t('emu.checking') : biosDetected ? t('emu.biosFound') : t('emu.biosNotFound'),
            run: biosPath && !checkingBios ? handleRecheckBios : undefined },
          { label: biosDetected ? t('emu.continue') : t('emu.skip'), run: () => step(2) },
          { label: t('emu.biosStep1'), hint: t('emu.biosStep2', { emulator }) },
        ];
      } else if (wizardStep === 2) {
        pageHint = t('emu.stepRomsDesc', { name });
        rows = [
          { label: t('emu.addFolder'), run: handleAddRomFolder },
          ...romPaths.map(folder => ({ label: folder, value: t('emu.removeFolder'),
            run: () => { setRomPaths(prev => prev.filter(p => p !== folder)); setScannedRoms([]); } })),
          { label: scanning ? t('emu.scanning') : t('emu.scanNow', { count: scannedRoms.length }),
            run: romPaths.length && !scanning ? handleScanRoms : undefined },
          { label: finishing ? t('emu.importing') : t('emu.finish'), run: scanning ? undefined : handleFinish },
        ];
        if (finishing || scanning) rows = rows.map(row => ({ ...row, run: undefined }));
      } else {
        pageHint = t('emu.finishDesc', { count: importedCount });
        rows = [
          { label: t('emu.exploreGames'), run: () => nav.selectSection(nav.section, false) },
          { label: t('emu.manageEmulator'), run: () => nav.replacePage('emulator') },
        ];
      }
      break;
    }
    case 'emulator':
      pageLabel = emulator;
      rows = [
        { label: t('emu.exeRoute'), hint: cfg.exePath || '—', value: t('emu.browse'), run: () => handleManageBrowseExe(def) },
        { label: t('emu.redetect'), run: () => handleManageRedetectExe(def) },
      ];
      if (def.biosPatterns?.length) rows.push(
        { label: t('emu.biosSelect'), hint: cfg.biosPath || t('emu.biosNone'), run: () => handleManageBrowseBios(def) },
        { label: t('emu.biosRecheck'), value: cfg.biosDetected ? t('emu.biosFound') : t('emu.biosNotFound'),
          hint: t('emu.biosManagedNote', { emulator }), run: () => handleManageRecheckBios(def) },
      );
      rows.push({ label: t('emu.removeEmulator'), run: i => nav.open('remove', 0, i) });
      break;
    case 'remove':
      pageLabel = t('emu.removeEmulator');
      pageHint = name + ' · ' + emulator;
      rows = [
        { label: t('common.cancel'), run: nav.back },
        { label: t('emu.removeEmulator'), run: () => {
          persistConfig(def, emptyEmulatorConfig());
          nav.selectSection(nav.section, true);
        } },
      ];
      break;
    case 'roms':
      pageLabel = t('emu.romFoldersTitle');
      pageHint = t('emu.romFoldersDesc');
      rows = [
        { label: t('emu.addFolder'), hint: folders.length ? undefined : t('emu.romsNone'), run: () => handleManageAddRomFolder(def) },
        ...folders.map((folder): Row => {
          const stat = cfg.romFolderStats?.[folder];
          return { label: folder, value: t('emu.removeFolder'),
            hint: t('emu.gamesInFolder', { count: stat?.count ?? 0 }) + ' · ' + formatLastScan(t, stat?.scannedAt ?? null),
            run: i => { setSelectedFolder(folder); nav.open('folder', 0, i); } };
        }),
        rescan,
      ];
      break;
    case 'folder':
      pageLabel = t('emu.removeFolder');
      pageHint = selectedFolder;
      rows = [
        { label: t('common.cancel'), run: nav.back },
        { label: t('emu.removeFolder'), run: () => { handleManageRemoveRomFolder(def, selectedFolder); nav.back(); } },
      ];
      break;
    case 'library': {
      pageLabel = t('emu.libraryTitle');
      const query = libraryFilter.trim().toLowerCase();
      const matching = roms.filter(rom => romDisplayName(rom.name).toLowerCase().includes(query));
      rows = [
        rescan,
        { label: t('emu.gamesFoundCount', { count: roms.length }), value: formatBytes(roms.reduce((n, rom) => n + (rom.size || 0), 0)),
          hint: t('emu.statStorageDesc', { files: roms.length, folders: folders.length }) },
        ...matching.map(rom => ({ label: romDisplayName(rom.name), value: formatBytes(rom.size || 0) })),
      ];
      if (!matching.length) rows.push({ label: t('emu.noRomsYet') });
      break;
    }
    default:
      rows = [
        { label: ready ? t('emu.manageEmulator') : t('emu.configure'), value: emulator,
          hint: ready ? t('emu.readyToPlay') : t('emu.configRequiredDesc', { name }),
          leading: <Image source={def.image} style={{ width: s(130), height: s(84) }} contentFit="contain" />,
          run: ready ? i => nav.open('emulator', 0, i) : openWizard },
      ];
      if (ready) rows.push(
        { label: t('emu.tabRoms'), value: String(folders.length), run: i => nav.open('roms', 0, i) },
        { label: t('emu.tabLibrary'), value: t('emu.gamesFoundCount', { count: cfg.gameCount ?? 0 }),
          run: i => { setLibraryFilter(''); nav.open('library', 0, i); } },
        rescan,
      );
  }
  return (
    <SettingsColumns s={s} visible={visible} title={t('emu.title')} nav={{ ...nav, back, selectSection: finishing || scanning ? () => {} : nav.selectSection }}
      sections={EMULATORS.map(item => ({ label: item.name }))} rows={rows}
      pageLabel={pageLabel} pageHint={pageHint}
      beforeRows={nav.page === 'library' && (
        <TextInput value={libraryFilter} onChangeText={setLibraryFilter} placeholder={t('emu.searchGames')}
          placeholderTextColor="#aaaab3" style={{ fontFamily: 'SSTLight', fontSize: s(24), color: '#dedde0',
            padding: s(18), backgroundColor: 'rgba(255,255,255,0.06)' }} />
      )} />
  );
};
