'use strict';

const fs = require('fs');
const path = require('path');
const { EPIC_ERROR_CODES, EpicIntegrationError } = require('./epicErrors');

const EPIC_LAUNCHER_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) EpicGamesLauncher';

/**
 * Parsea un archivo INI simple (como DefaultPortalRegions.ini de Epic)
 * para extraer dominios por seccion sin dependencias externas.
 * @param {string} content
 * @returns {Record<string, Record<string, string>>}
 */
function parseSimpleIni(content) {
  const sections = {};
  let currentSection = '';
  const lines = String(content || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    const secMatch = line.match(/^\[([^\]]+)\]$/);
    if (secMatch) {
      currentSection = secMatch[1].trim();
      if (!sections[currentSection]) sections[currentSection] = {};
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx > 0 && currentSection) {
      const key = line.slice(0, eqIdx).trim();
      const val = line.slice(eqIdx + 1).trim();
      sections[currentSection][key] = val;
    }
  }
  return sections;
}

/**
 * Limpia marcas registradas del titulo tal como hace Playnite (RemoveTrademarks).
 * @param {string} title
 * @returns {string}
 */
function cleanGameTitle(title) {
  return String(title || '')
    .replace(/[™®©]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Localiza e inspecciona las instalaciones de Epic Games Launcher (v1 y v2 eglv2)
 * y sus manifiestos locales.
 */
class EpicLocalService {
  /**
   * @param {object} [deps]
   */
  constructor(deps = {}) {
    this.fs = deps.fs || fs;
    this.platform = deps.platform || process.platform;
    this.env = deps.env || process.env;
    this.execSync = deps.execSync || require('child_process').execSync;
  }

  getAllUsersPath() {
    const programData = this.env.ProgramData || this.env.PROGRAMDATA || 'C:\\ProgramData';
    return path.join(programData, 'Epic');
  }

  getManifestsPath() {
    return path.join(this.getAllUsersPath(), 'EpicGamesLauncher', 'Data', 'Manifests');
  }

  getLauncherInstalledPath() {
    return path.join(this.getAllUsersPath(), 'UnrealEngineLauncher', 'LauncherInstalled.dat');
  }

  /**
   * Resuelve la ruta de datos de Epic Games Launcher v2 (com.epicgames.eglv2)
   * mediante el registro de Windows o %LOCALAPPDATA%\com.epicgames.eglv2.
   * @returns {string}
   */
  getEglV2DataPath() {
    if (this.env.EPIC_EGLV2_DATA_PATH && this.fs.existsSync(this.env.EPIC_EGLV2_DATA_PATH)) {
      return this.env.EPIC_EGLV2_DATA_PATH;
    }

    if (this.platform === 'win32' && !this.env.__EPIC_SKIP_REGISTRY__) {
      try {
        const out = this.execSync(
          'reg query "HKCU\\Software\\Epic Games\\EpicGamesLauncher" /v AppDataPath',
          { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 3000 }
        );
        const match = out.match(/AppDataPath\s+REG_SZ\s+(.+)/i);
        if (match && match[1]) {
          const regPath = match[1].trim();
          if (this.fs.existsSync(regPath)) return regPath;
        }
      } catch {
        // Clave opcional ausente
      }
    }

    const localAppData =
      this.env.LOCALAPPDATA ||
      this.env.LocalAppData ||
      (this.env.USERPROFILE ? path.join(this.env.USERPROFILE, 'AppData', 'Local') : '');

    if (localAppData) {
      const candidate = path.join(localAppData, 'com.epicgames.eglv2');
      if (this.fs.existsSync(candidate)) return candidate;
    }

    return '';
  }

  /**
   * Devuelve todas las carpetas donde pueden residir manifiestos `.item`
   * (EGL v1 en ProgramData y EGL v2 en com.epicgames.eglv2\import-scan\v1-items).
   * @returns {Array<string>}
   */
  getManifestDirectories() {
    const dirs = [];
    const seen = new Set();
    const addDir = (dirPath) => {
      if (!dirPath) return;
      const norm = path.normalize(dirPath);
      const key = norm.toLowerCase();
      if (!seen.has(key) && this.fs.existsSync(norm)) {
        seen.add(key);
        dirs.push(norm);
      }
    };

    addDir(this.getManifestsPath());

    const eglV2 = this.getEglV2DataPath();
    if (eglV2) {
      addDir(path.join(eglV2, 'import-scan', 'v1-items'));
      addDir(path.join(eglV2, 'manifests'));
    }

    return dirs;
  }

  /**
   * Resuelve el ejecutable del Epic Games Launcher dentro de una raiz de instalacion.
   * Siguiendo la referencia de Playnite, prefiere Win32 si existe y luego Win64.
   * @param {string} rootPath
   * @returns {string}
   */
  getLauncherExecutablePath(rootPath) {
    if (!rootPath) return '';
    const directExe = path.join(rootPath, 'EpicGamesLauncher.exe');
    if (this.fs.existsSync(directExe)) return directExe;
    const localLauncherExe = path.join(rootPath, 'Launcher', 'EpicGamesLauncher.exe');
    if (this.fs.existsSync(localLauncherExe)) return localLauncherExe;
    const p32 = path.join(rootPath, 'Launcher', 'Portal', 'Binaries', 'Win32', 'EpicGamesLauncher.exe');
    if (this.fs.existsSync(p32)) return p32;
    const p64 = path.join(rootPath, 'Launcher', 'Portal', 'Binaries', 'Win64', 'EpicGamesLauncher.exe');
    if (this.fs.existsSync(p64)) return p64;
    return '';
  }

  /**
   * Detecta la carpeta de instalacion del Epic Games Launcher en Windows sin asumir ruta fija.
   * Soporta EGL v1 y EGL v2 (%LOCALAPPDATA%\Epic Games\Launcher).
   * @returns {string}
   */
  getLauncherInstallationPath() {
    if (this.platform !== 'win32') return '';

    const localAppData =
      this.env.LOCALAPPDATA ||
      this.env.LocalAppData ||
      (this.env.USERPROFILE ? path.join(this.env.USERPROFILE, 'AppData', 'Local') : '');

    if (localAppData) {
      const v2LauncherRoot = path.join(localAppData, 'Epic Games', 'Launcher');
      if (this.getLauncherExecutablePath(v2LauncherRoot)) {
        return v2LauncherRoot;
      }
    }

    if (!this.env.__EPIC_SKIP_REGISTRY__) {
      const registryKeys = [
        'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
        'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
        'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
      ];

      for (const regRoot of registryKeys) {
        try {
          const out = this.execSync(
            `reg query "${regRoot}" /s /f "Epic Games Launcher" /d`,
            { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'], timeout: 4000 }
          );
          const blocks = out.split(/\r?\n\r?\n/);
          for (const block of blocks) {
            if (!/DisplayName\s+REG_SZ\s+Epic Games Launcher/i.test(block)) continue;
            const locMatch = block.match(/InstallLocation\s+REG_SZ\s+(.+)/i);
            if (locMatch && locMatch[1]) {
              const candidate = locMatch[1].trim();
              if (this.getLauncherExecutablePath(candidate)) {
                return candidate;
              }
            }
          }
        } catch {
          // Ignorar clave de registro ausente
        }
      }
    }

    const candidates = [
      path.join(this.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Epic Games'),
      path.join(this.env.ProgramFiles || 'C:\\Program Files', 'Epic Games'),
    ];
    for (const candidate of candidates) {
      if (this.getLauncherExecutablePath(candidate)) {
        return candidate;
      }
    }

    return '';
  }

  isLauncherInstalled() {
    const installPath = this.getLauncherInstallationPath();
    if (installPath && this.fs.existsSync(installPath)) return true;
    return Boolean(this.getEglV2DataPath());
  }

  /**
   * Lee DefaultPortalRegions.ini del Epic Games Launcher si esta disponible.
   * @returns {{ oauthHost?: string, accountHost?: string, libraryHost?: string, catalogHost?: string } | null}
   */
  getPortalEndpointsFromConfig() {
    const installPath = this.getLauncherInstallationPath();
    if (!installPath) return null;
    const configPath = path.join(installPath, 'Launcher', 'Portal', 'Config', 'DefaultPortalRegions.ini');
    if (!this.fs.existsSync(configPath)) return null;

    try {
      const parsed = parseSimpleIni(this.fs.readFileSync(configPath, 'utf8'));
      const identity = parsed['Portal.OnlineSubsystemMcp.OnlineIdentityMcp Prod']?.Domain?.replace(/\/+$/, '');
      const library = parsed['Portal.OnlineSubsystemMcp.OnlineLibraryServiceMcp Prod']?.Domain?.replace(/\/+$/, '');
      const catalog = parsed['Portal.OnlineSubsystemMcp.OnlineCatalogServiceMcp Prod']?.Domain?.replace(/\/+$/, '');
      if (!identity || !library || !catalog) return null;
      return {
        oauthHost: identity,
        accountHost: identity,
        libraryHost: library,
        catalogHost: catalog,
      };
    } catch (err) {
      console.warn('[EpicLocal] No se pudo leer DefaultPortalRegions.ini:', err.message);
      return null;
    }
  }

  /**
   * Equivalente a EpicLauncher.GetInstalledAppList() de Playnite.
   * Lee %ProgramData%\Epic\UnrealEngineLauncher\LauncherInstalled.dat.
   * @returns {Array<{ AppName: string, InstallLocation: string, AppID?: number, AppVersion?: string }>}
   */
  getInstalledAppList() {
    const installListPath = this.getLauncherInstalledPath();
    if (!this.fs.existsSync(installListPath)) {
      return [];
    }

    try {
      const raw = this.fs.readFileSync(installListPath, 'utf8');
      if (!raw || !raw.trim()) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.InstallationList) ? parsed.InstallationList : [];
    } catch (err) {
      console.warn('[EpicLocal] Error leyendo LauncherInstalled.dat:', err.message);
      return [];
    }
  }

  /**
   * Lee los registros de juegos instalados reportados por EGL v2 en
   * download/activity.json y cache/disk-size-cache.json, junto a defaultInstallDir.
   * @returns {{ installedKeys: Array<{ namespace: string, catalogItemId: string, appName: string }>, candidateRoots: Array<string> }}
   */
  getEglV2InstalledSignals() {
    const eglV2 = this.getEglV2DataPath();
    const keyMap = new Map();
    const candidateRoots = [];

    if (!eglV2) {
      return { installedKeys: [], candidateRoots };
    }

    const addComposite = (ns, catId, appName) => {
      if (!appName) return;
      const cleanApp = String(appName).trim();
      if (!cleanApp) return;
      const lower = cleanApp.toLowerCase();
      if (!keyMap.has(lower)) {
        keyMap.set(lower, {
          namespace: String(ns || '').trim(),
          catalogItemId: String(catId || '').trim(),
          appName: cleanApp,
        });
      }
    };

    try {
      const activityPath = path.join(eglV2, 'download', 'activity.json');
      if (this.fs.existsSync(activityPath)) {
        const activity = JSON.parse(this.fs.readFileSync(activityPath, 'utf8'));
        for (const entries of Object.values(activity || {})) {
          if (!Array.isArray(entries)) continue;
          for (const entry of entries) {
            if (entry?.kind === 'installed' && typeof entry.key === 'string') {
              const parts = entry.key.split(':');
              if (parts.length >= 3) {
                addComposite(parts[0], parts[1], parts.slice(2).join(':'));
              }
            }
          }
        }
      }
    } catch (err) {
      console.warn('[EpicLocal] Error leyendo download/activity.json de EGL v2:', err.message);
    }

    try {
      const diskCachePath = path.join(eglV2, 'cache', 'disk-size-cache.json');
      if (this.fs.existsSync(diskCachePath)) {
        const diskCache = JSON.parse(this.fs.readFileSync(diskCachePath, 'utf8'));
        for (const entry of diskCache?.entries || []) {
          if (entry?.app_id?.appName && Number(entry.bytes || 0) > 0) {
            addComposite(entry.app_id.namespaceId, entry.app_id.itemId, entry.app_id.appName);
          }
        }
      }
    } catch (err) {
      console.warn('[EpicLocal] Error leyendo disk-size-cache.json de EGL v2:', err.message);
    }

    try {
      const settingsPath = path.join(eglV2, 'settings', 'app-settings.json');
      if (this.fs.existsSync(settingsPath)) {
        const settings = JSON.parse(this.fs.readFileSync(settingsPath, 'utf8'));
        if (settings?.defaultInstallDir && this.fs.existsSync(settings.defaultInstallDir)) {
          candidateRoots.push(path.normalize(settings.defaultInstallDir));
        }
      }
    } catch {
      // Ignorar app-settings ausente
    }

    return {
      installedKeys: Array.from(keyMap.values()),
      candidateRoots,
    };
  }

  /**
   * Busca subcarpetas de juegos con `.egstore` dentro de carpetas raiz de Epic
   * (por ejemplo, E:\Program Files\Epic Games o defaultInstallDir) para juegos
   * instalados por EGL v2 que no tengan archivo `.item`.
   * @param {Array<string>} extraRoots
   * @returns {Array<{ folderPath: string, folderName: string, manifestIds: Array<string> }>}
   */
  scanEgstoreGameFolders(extraRoots = []) {
    const roots = new Set();
    for (const r of extraRoots) {
      if (r && this.fs.existsSync(r)) roots.add(path.normalize(r));
    }

    if (this.platform === 'win32' && !this.env.__EPIC_SKIP_DRIVE_SCAN__) {
      for (const letter of 'CDEFGHIJKLMNOPQRSTUVWXYZ') {
        const candidates = [
          `${letter}:\\Program Files\\Epic Games`,
          `${letter}:\\Program Files (x86)\\Epic Games`,
          `${letter}:\\Epic Games`,
          `${letter}:\\EpicGames`,
        ];
        for (const cand of candidates) {
          if (this.fs.existsSync(cand)) {
            roots.add(path.normalize(cand));
          }
        }
      }
    }

    const results = [];
    for (const root of roots) {
      try {
        const entries = this.fs.readdirSync(root, { withFileTypes: true });
        for (const entry of entries) {
          if (!entry.isDirectory()) continue;
          if (entry.name.toLowerCase() === 'launcher') continue;
          const folderPath = path.join(root, entry.name);
          const egstoreDir = path.join(folderPath, '.egstore');
          if (!this.fs.existsSync(egstoreDir)) continue;

          const manifestIds = [];
          try {
            for (const f of this.fs.readdirSync(egstoreDir)) {
              if (f.endsWith('.manifest') || f.endsWith('.mancpn')) {
                manifestIds.push(path.basename(f, path.extname(f)));
              }
            }
          } catch { /* noop */ }

          results.push({
            folderPath: path.normalize(folderPath),
            folderName: entry.name,
            manifestIds,
          });
        }
      } catch {
        // Ignorar carpetas inaccesibles
      }
    }
    return results;
  }

  /**
   * Equivalente a EpicLauncher.GetInstalledManifests() de Playnite, extendido para EGL v2.
   * Lee *.item de %ProgramData%\Epic\EpicGamesLauncher\Data\Manifests y de EGL v2.
   * @returns {{ manifests: Array<object>, errors: Array<{ file: string, message: string }> }}
   */
  getInstalledManifests() {
    const manifestDirs = this.getManifestDirectories();
    if (manifestDirs.length === 0) {
      return { manifests: [], errors: [] };
    }

    const manifests = [];
    const errors = [];

    for (const manifestsPath of manifestDirs) {
      let files = [];
      try {
        files = this.fs.readdirSync(manifestsPath).filter((f) => f.endsWith('.item'));
      } catch (err) {
        errors.push({ file: manifestsPath, message: err.message });
        continue;
      }

      for (const file of files) {
        try {
          const filePath = path.join(manifestsPath, file);
          const content = this.fs.readFileSync(filePath, 'utf8');
          if (!content || !content.trim()) continue;
          const manifest = JSON.parse(content);
          if (manifest && typeof manifest === 'object') {
            manifests.push(manifest);
          }
        } catch (err) {
          errors.push({ file, message: err.message });
          console.warn('[EpicLocal] Error parseando manifiesto', file, ':', err.message);
        }
      }
    }

    if (manifests.length === 0 && errors.length > 0 && manifestDirs.length === 1) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.MANIFEST_ERROR,
        `No se pudo leer la carpeta de manifiestos de Epic: ${errors[0].message}`
      );
    }

    return { manifests, errors };
  }

  /**
   * Determina si un manifiesto local corresponde a un DLC/addon no ejecutable o plugin de Unreal Engine,
   * siguiendo exactamente las reglas de EpicLibrary.GetInstalledGames() de Playnite.
   * @param {object} manifest
   * @returns {boolean}
   */
  isNonGameManifest(manifest) {
    if (!manifest || !manifest.AppName) return true;

    const categories = Array.isArray(manifest.AppCategories) ? manifest.AppCategories : [];
    const compatibleApps = Array.isArray(manifest.CompatibleApps) ? manifest.CompatibleApps : [];
    const technicalType = String(manifest.TechnicalType || '');

    // DLC / Addons no ejecutables
    if (categories.includes('addons') && !categories.includes('addons/launchable')) {
      return true;
    }
    if (
      manifest.MainGameAppName &&
      manifest.MainGameAppName !== manifest.AppName &&
      !categories.includes('addons/launchable')
    ) {
      return true;
    }

    // Plugins de Unreal Engine
    if (
      categories.some((a) => a === 'plugins' || a === 'plugins/engine') ||
      compatibleApps.some((a) => typeof a === 'string' && a.startsWith('UE_')) ||
      technicalType.includes('plugins/engine')
    ) {
      return true;
    }

    return false;
  }

  /**
   * Devuelve todos los juegos de Epic instalados localmente, combinando:
   * 1. Manifiestos *.item (EGL v1 y EGL v2 import-scan/v1-items)
   * 2. LauncherInstalled.dat
   * 3. Señales de EGL v2 (download/activity.json + disk-size-cache.json + carpetas .egstore)
   * @returns {Array<object>}
   */
  getInstalledGames() {
    const appList = this.getInstalledAppList();
    const { manifests } = this.getInstalledManifests();
    const gamesByAppName = new Map();

    for (const manifest of manifests) {
      if (manifest.bIsIncompleteInstall === true || this.isNonGameManifest(manifest)) continue;

      const appName = String(manifest.AppName).trim();
      const matchedApp = appList.find(
        (a) => a?.AppName && String(a.AppName).toLowerCase() === appName.toLowerCase()
      );

      let installLocation = manifest.InstallLocation ? String(manifest.InstallLocation).trim() : '';
      if (!installLocation || !this.fs.existsSync(installLocation)) {
        if (matchedApp?.InstallLocation && String(matchedApp.InstallLocation).trim()) {
          installLocation = String(matchedApp.InstallLocation).trim();
        }
      }

      if (!installLocation || !this.fs.existsSync(installLocation)) {
        continue;
      }

      installLocation = path.normalize(installLocation);

      const launchExecutable = manifest.LaunchExecutable ? String(manifest.LaunchExecutable).trim() : '';
      const candidateLaunchPath = launchExecutable ? path.join(installLocation, launchExecutable) : installLocation;
      const launchPath = this.fs.existsSync(candidateLaunchPath) ? candidateLaunchPath : installLocation;

      const rawTitle = manifest.DisplayName || path.basename(installLocation);
      const title = cleanGameTitle(rawTitle);
      if (!title) continue;

      const entry = {
        id: `epic_${appName}`,
        appName,
        namespace: manifest.CatalogNamespace || '',
        catalogItemId: manifest.CatalogItemId || '',
        title,
        installDir: installLocation,
        installLocation,
        executable: launchExecutable,
        launchExecutable,
        launchPath,
        isInstalled: true,
        platformId: 'Epic',
        platform: 'Epic',
        source: 'epic',
      };

      const existingKey = appName.toLowerCase();
      if (gamesByAppName.has(existingKey)) {
        if (
          matchedApp?.InstallLocation &&
          path.normalize(String(matchedApp.InstallLocation)).toLowerCase() === installLocation.toLowerCase()
        ) {
          gamesByAppName.set(existingKey, entry);
        }
      } else {
        gamesByAppName.set(existingKey, entry);
      }
    }

    // ── Fuente principal para EGL v2: installations.jsonl ───────────────────
    // Este archivo es el registro canónico del launcher. Cada línea es un
    // evento; la última entrada por installationId es el estado actual.
    // Una entrada con "deleted: true" significa desinstalado.
    const eglV2Path = this.getEglV2DataPath();
    if (eglV2Path) {
      const installationsPath = path.join(eglV2Path, 'installations.jsonl');
      if (this.fs.existsSync(installationsPath)) {
        try {
          const lines = this.fs.readFileSync(installationsPath, 'utf8').split(/\r?\n/).filter(Boolean);
          // Saltamos la primera línea (header con version/writtenAt/entries)
          const byInstallationId = new Map();
          for (const line of lines) {
            try {
              const entry = JSON.parse(line);
              if (entry.installationId) {
                byInstallationId.set(entry.installationId, entry);
              }
            } catch { /* skip malformed lines */ }
          }

          for (const entry of byInstallationId.values()) {
            // Ignorar eliminados o instalaciones incompletas
            if (entry.deleted) continue;
            if (!entry.complete) continue;

            const appName = String(entry.artifactId || '').trim();
            const installDir = String(entry.dir || '').trim();
            if (!appName || !installDir) continue;

            const appKey = appName.toLowerCase();
            // No sobreescribir un juego ya detectado por .item (más prioritario)
            if (gamesByAppName.has(appKey)) continue;

            // Verificar que la carpeta existe en disco
            if (!this.fs.existsSync(installDir)) continue;

            const launchExecutable = String(entry.launchExecutable || '').trim();
            const candidateLaunchPath = launchExecutable
              ? path.join(installDir, launchExecutable)
              : installDir;
            const launchPath = this.fs.existsSync(candidateLaunchPath)
              ? candidateLaunchPath
              : installDir;

            const title = cleanGameTitle(path.basename(installDir));

            gamesByAppName.set(appKey, {
              id: `epic_${appName}`,
              appName,
              namespace: String(entry.namespace || '').trim(),
              catalogItemId: String(entry.itemId || '').trim(),
              title,
              installDir: path.normalize(installDir),
              installLocation: path.normalize(installDir),
              executable: launchExecutable,
              launchExecutable,
              launchPath,
              isInstalled: true,
              platformId: 'Epic',
              platform: 'Epic',
              source: 'epic',
            });
          }
        } catch (err) {
          console.warn('[EpicLocal] Error leyendo installations.jsonl:', err.message);
        }
      }
    }

    // Fallback para juegos instalados nativamente por EGL v2 sin archivo .item
    const { installedKeys, candidateRoots } = this.getEglV2InstalledSignals();
    if (installedKeys.length > 0) {
      const missingKeys = installedKeys.filter((k) => !gamesByAppName.has(k.appName.toLowerCase()));
      if (missingKeys.length > 0) {
        const egstoreFolders = this.scanEgstoreGameFolders(candidateRoots);
        for (const k of missingKeys) {
          // Si solo hay una carpeta sin mapear o coincide el nombre, asociar
          const unmatchedFolders = egstoreFolders.filter((folder) => {
            const folderNorm = folder.folderPath.toLowerCase();
            return !Array.from(gamesByAppName.values()).some(
              (g) => g.installDir && g.installDir.toLowerCase() === folderNorm
            );
          });

          const matchedFolder =
            unmatchedFolders.find((f) => f.folderName.toLowerCase() === k.appName.toLowerCase()) ||
            (missingKeys.length === 1 && unmatchedFolders.length === 1 ? unmatchedFolders[0] : null);

          // Solo agregar si la carpeta del juego realmente existe en disco.
          // activity.json nunca elimina entradas al desinstalar, así que sin
          // esta comprobación juegos desinstalados quedarían marcados isInstalled: true.
          if (!matchedFolder) continue;

          gamesByAppName.set(k.appName.toLowerCase(), {
            id: `epic_${k.appName}`,
            appName: k.appName,
            namespace: k.namespace,
            catalogItemId: k.catalogItemId,
            title: matchedFolder.folderName,
            installDir: matchedFolder.folderPath,
            installLocation: matchedFolder.folderPath,
            executable: '',
            launchExecutable: '',
            launchPath: matchedFolder.folderPath,
            isInstalled: true,
            platformId: 'Epic',
            platform: 'Epic',
            source: 'epic',
          });
        }
      }
    }

    return Array.from(gamesByAppName.values());
  }

  /**
   * Resuelve la carpeta de instalacion de un juego de Epic por appName (o por namespace:catalogItemId:appName).
   * @param {string} appNameOrComposite
   * @returns {string | null}
   */
  findGameInstallDir(appNameOrComposite) {
    if (!appNameOrComposite) return null;
    const raw = String(appNameOrComposite).trim();
    const targetAppName = raw.includes(':') ? raw.split(':').pop() : raw;
    if (!targetAppName) return null;

    const lowerTarget = targetAppName.toLowerCase();
    const installed = this.getInstalledGames();
    const found = installed.find((g) => g.appName.toLowerCase() === lowerTarget);
    if (found?.installDir) return found.installDir;

    const appList = this.getInstalledAppList();
    const fallbackApp = appList.find(
      (a) => a?.AppName && String(a.AppName).toLowerCase() === lowerTarget && a.InstallLocation && this.fs.existsSync(a.InstallLocation)
    );
    if (fallbackApp) return path.normalize(fallbackApp.InstallLocation);

    // Third attempt: fresh disk read of manifest files, bypassing all caches.
    try {
      const manifestDirs = this.getManifestDirectories();
      for (const manifestsPath of manifestDirs) {
        let files = [];
        try {
          files = this.fs.readdirSync(manifestsPath).filter((f) => f.endsWith('.item'));
        } catch (_) {
          continue;
        }
        for (const file of files) {
          try {
            const filePath = path.join(manifestsPath, file);
            const content = this.fs.readFileSync(filePath, 'utf8');
            if (!content || !content.trim()) continue;
            const manifest = JSON.parse(content);
            if (
              manifest && !manifest.bIsIncompleteInstall &&
              manifest.AppName &&
              String(manifest.AppName).toLowerCase() === lowerTarget &&
              manifest.InstallLocation &&
              this.fs.existsSync(manifest.InstallLocation)
            ) {
              return path.normalize(manifest.InstallLocation);
            }
          } catch (_) {
            // skip unreadable/unparseable manifest
          }
        }
      }
    } catch (_) {
      // fall through to null
    }

    return null;
  }
}

module.exports = {
  EpicLocalService,
  EPIC_LAUNCHER_USER_AGENT,
  parseSimpleIni,
  cleanGameTitle,
};
