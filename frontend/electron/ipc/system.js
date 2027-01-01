'use strict';

const fs = require('fs');
const path = require('path');
const { exec, execFile } = require('child_process');
const { startEpicInstallTracker } = require('../services/epic/EpicInstallTracker');

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function uriToFsPath(uri) {
  let p = uri;
  if (/^(local-file|file):\/+/i.test(p)) {
    p = p.replace(/^(local-file|file):\/+/i, '');
    try { p = decodeURIComponent(p); } catch (_) { /* nombre con % literal */ }
    if (process.platform === 'win32') {
      if (p.startsWith('/')) p = p.slice(1);
      if (/^[a-zA-Z]\//.test(p)) p = p[0] + ':' + p.slice(1);
    } else if (!p.startsWith('/')) {
      p = '/' + p;
    }
  }
  return path.normalize(p);
}

function registerSystemIpc(ctx) {
  const {
    app,
    ipcMain,
    dialog,
    shell,
    state,
    PERF_SETTINGS_PATH,
    getDisplayRefreshInfo,
    toLocalFileUri,
    getOrCreateThumbnail,
    fetchMediaSessionsForRenderer,
    sendMediaControlAction,
    isExternalUrl,
    getEpicInstalledGames,
    getXboxInstalledGames,
  } = ctx;

  const showOpenDialogWithParent = (options) => {
    const mainWindow = state.mainWindow;
    if (mainWindow && !mainWindow.isDestroyed()) {
      return dialog.showOpenDialog(mainWindow, options);
    }
    return dialog.showOpenDialog(options);
  };

  const listFolderMedia = (folderPath, errorLabel) => {
    try {
      if (!folderPath || !fs.existsSync(folderPath)) return [];

      const files = fs.readdirSync(folderPath);
      const entries = [];

      for (const file of files) {
        const ext = path.extname(file).toLowerCase();
        if (IMAGE_EXTS.has(ext)) {
          const fullPath = path.join(folderPath, file);
          try {
            const stats = fs.statSync(fullPath);
            entries.push({ fullPath, name: file, mtime: stats.mtimeMs });
          } catch (_) { /* skip unreadable files */ }
        }
      }

      entries.sort((a, b) => b.mtime - a.mtime);

      return entries.map(({ fullPath, name, mtime }) => {
        const uri = toLocalFileUri(fullPath);
        const thumbnail = getOrCreateThumbnail(fullPath, mtime) || uri;
        return { uri, thumbnail, name, mtime };
      });
    } catch (error) {
      console.error(`Error listing ${errorLabel}:`, error);
      return [];
    }
  };

  // ── Batería de mandos PlayStation (DualShock 4 / DualSense) por HID ──
  let psBatteryModule;
  ipcMain.handle('get-ps-batteries', async () => {
    try {
      if (psBatteryModule === undefined) {
        try {
          psBatteryModule = require('../psBattery.js');
        } catch (err) {
          console.warn('[PsBattery] node-hid no disponible:', err.message);
          psBatteryModule = null;
        }
      }
      return psBatteryModule ? psBatteryModule.getPsBatteries() : [];
    } catch (err) {
      console.warn('[PsBattery] Error leyendo baterías:', err.message);
      return [];
    }
  });

  // ── Información de GPU y aceleración por hardware ─────────────────────
  ipcMain.handle('get-gpu-info', async () => {
    try {
      const gpuInfo = await app.getGPUInfo('complete');
      const gpuFeatureStatus = app.getGPUFeatureStatus();

      const devices = gpuInfo.gpuDevice || [];
      const activeDevice = devices.find((d) => d.active) || devices[0] || null;
      const renderer = gpuInfo.auxAttributes?.glRenderer || '';
      const isSoftware = /swiftshader|llvmpipe|basic render|software/i.test(renderer);
      const compositingOn =
        typeof gpuFeatureStatus?.gpu_compositing === 'string' &&
        gpuFeatureStatus.gpu_compositing.startsWith('enabled');

      return {
        success: true,
        gpu: {
          gpuDevice: activeDevice,
          auxAttributes: gpuInfo.auxAttributes || null,
          featureStatus: gpuFeatureStatus,
          summary: {
            deviceName: activeDevice?.deviceString || activeDevice?.description || renderer || 'Unknown',
            renderer: renderer || 'Unknown',
            vendor: gpuInfo.auxAttributes?.glVendor || 'Unknown',
            driverVersion: activeDevice?.driverVersion || 'Unknown',
            isSoftware,
            hardwareAccelerated: compositingOn && !isSoftware,
          },
        },
      };
    } catch (err) {
      console.warn('[GPU] Error obteniendo info de GPU:', err.message);
      return { success: false, error: err.message };
    }
  });

  // ── Información de displays y frecuencia de refresco ──────────────────
  ipcMain.handle('wps-device-settings', async (_, page) => {
    if (process.platform !== 'win32' || !['network-status', 'sound', 'storagesense', 'privacy-microphone'].includes(page)) return false;
    await shell.openExternal('ms-settings:' + page);
    return true;
  });

  // Scope offline mode to requests from the launcher window. Keep local assets
  // and the development server available so the setting can always be reversed.
  const offline = new WeakSet();
  const configured = new WeakSet();
  ipcMain.handle('wps-interface-online', ({ sender }, enabled) => {
    const ses = sender.session;
    if (!configured.has(ses)) {
      ses.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (request, done) => {
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(new URL(request.url).hostname);
        done({ cancel: !local && !!request.webContents && offline.has(request.webContents) });
      });
      configured.add(ses);
    }
    if (enabled) offline.delete(sender);
    else offline.add(sender);
    return !offline.has(sender);
  });

  ipcMain.handle('wps-network-status', async ({ sender }) => {
    const enabled = !offline.has(sender);
    if (process.platform !== 'win32') return { enabled };
    const script = [
      '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
      '$p=Get-NetConnectionProfile | Sort-Object IPv4Connectivity -Descending | Select-Object -First 1',
      'if ($p) { $ip=Get-NetIPConfiguration -InterfaceIndex $p.InterfaceIndex',
      '[pscustomobject]@{name=$p.Name;adapter=$p.InterfaceAlias;address=$ip.IPv4Address.IPAddress | Select-Object -First 1;gateway=$ip.IPv4DefaultGateway.NextHop | Select-Object -First 1;internet=($p.IPv4Connectivity -eq "Internet" -or $p.IPv6Connectivity -eq "Internet")} | ConvertTo-Json -Compress }'
    ].join('; ');
    return new Promise(resolve => {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script],
        { windowsHide: true, timeout: 8000 }, (err, stdout) => {
          try { resolve({ enabled, ...JSON.parse(stdout) }); }
          catch { resolve({ enabled, internet: err ? undefined : false }); }
        });
    });
  });

  ipcMain.handle('open-date-time-settings', async () => {
    if (process.platform !== 'win32') return false;
    await require('electron').shell.openExternal('ms-settings:dateandtime');
    return true;
  });

  // Use the installed executable only. Portable builds run from a temporary path.
  ipcMain.handle('console-startup', (_event, enabled) => {
    if (process.platform !== 'win32' || !app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return null;
    const options = { path: process.execPath, args: [] };
    if (typeof enabled === 'boolean') {
      app.setLoginItemSettings({ ...options, openAtLogin: enabled });
    }
    const state = app.getLoginItemSettings(options);
    return state.openAtLogin && state.executableWillLaunchAtLogin !== false;
  });

  ipcMain.handle('get-display-info', async () => {
    try {
      const info = await getDisplayRefreshInfo();
      return {
        success: true,
        ...info,
        highRefreshMode: state.highRefreshMode,
        highRefreshApplied: state.highRefreshMode === 'on',
      };
    } catch (err) {
      console.warn('[Perf] Error obteniendo info de displays:', err.message);
      return {
        success: false,
        error: err.message,
        displays: [],
        primaryRefreshRate: 0,
        targetRefreshRate: 60,
        highRefreshMode: state.highRefreshMode,
        highRefreshApplied: state.highRefreshMode === 'on',
      };
    }
  });

  ipcMain.handle('set-high-refresh-mode', async (_event, mode) => {
    const next = mode === 'on' || mode === 'off' ? mode : 'auto';
    try {
      fs.writeFileSync(PERF_SETTINGS_PATH, JSON.stringify({ highRefreshMode: next }, null, 2));
      state.highRefreshMode = next;
      console.log('[Perf] Modo de alto refresco actualizado a:', next, '(requiere reinicio)');
      return { success: true, highRefreshMode: next, requiresRestart: true };
    } catch (err) {
      console.warn('[Perf] No se pudo guardar la preferencia:', err.message);
      return { success: false, error: err.message, highRefreshMode: state.highRefreshMode };
    }
  });

  // ── Diálogos de archivos y carpetas ───────────────────────────────────
  ipcMain.handle('list-import-files', async ({ sender }, folder, kind) => {
    if (sender !== state.mainWindow?.webContents) throw new Error('Invalid window');
    const extensions = {
      game: /\.(exe|lnk|url|bat|cmd)$/i,
      media: /\.(exe|lnk|url|bat|cmd|mp4|mkv|avi|mov|webm|mp3|wav|flac|ogg|m4a)$/i,
      cover: /\.(jpg|png|jpeg|webp)$/i,
    };
    if (!Object.hasOwn(extensions, kind)) throw new Error('Invalid file type');
    if (!folder) {
      const shortcuts = ['desktop', 'documents', 'downloads', 'pictures'].map(key => app.getPath(key));
      const drives = await Promise.all(Array.from('ABCDEFGHIJKLMNOPQRSTUVWXYZ', async letter => {
        const root = letter + ':\\';
        return fs.promises.access(root).then(() => root, () => null);
      }));
      return [...new Set([...shortcuts, ...drives])].filter(p => p && /^[a-z]:\\/i.test(p))
        .map(p => ({ name: path.basename(p) || p, path: p, directory: true }));
    }
    if (typeof folder !== 'string' || !/^[a-z]:\\/i.test(folder)) throw new Error('Invalid folder');
    const entries = await fs.promises.readdir(folder, { withFileTypes: true });
    return entries.filter(entry => entry.isDirectory() || (entry.isFile() && extensions[kind].test(entry.name)))
      .map(entry => ({ name: entry.name, directory: entry.isDirectory(), path: path.join(folder, entry.name) }))
      .sort((a, b) => Number(b.directory) - Number(a.directory) || a.name.localeCompare(b.name));
  });

  const fileDialogConfigs = [
    ['select-file', {
      properties: ['openFile', 'noResolveAliases'],
      filters: [
        { name: 'Ejecutables', extensions: ['exe', 'bat', 'lnk', 'url'] },
        { name: 'Todos los archivos', extensions: ['*'] },
      ],
    }],
    ['select-image', {
      properties: ['openFile'],
      filters: [{ name: 'Imágenes', extensions: ['jpg', 'png', 'jpeg', 'webp'] }],
    }],
    ['select-video', {
      properties: ['openFile'],
      filters: [{ name: 'Videos', extensions: ['mp4', 'webm', 'mkv', 'avi'] }],
    }],
    ['select-audio', {
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'] }],
    }],
    ['select-capture-folder', { properties: ['openDirectory'] }],
  ];

  for (const [channel, options] of fileDialogConfigs) {
    ipcMain.handle(channel, async () => {
      const result = await showOpenDialogWithParent(options);
      if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
      }
      return null;
    });
  }

  // ── Carpetas de fondos, avatares y capturas ───────────────────────────
  ipcMain.handle('list-folder-images', async (_event, folderPath) =>
    listFolderMedia(folderPath, 'folder images')
  );

  ipcMain.handle('get-default-wallpaper-folder', async () => {
    const folder = path.join(app.getPath('userData'), 'wallpapers');
    if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });
    return folder;
  });

  ipcMain.handle('get-default-capture-folder', async () =>
    path.join(app.getPath('pictures'), 'Screenshots')
  );

  ipcMain.handle('list-folder-avatars', async (_event, folderPath) =>
    listFolderMedia(folderPath, 'avatar images')
  );

  ipcMain.handle('get-default-avatar-folder', async () => {
    const folder = path.join(app.getPath('userData'), 'avatars');
    if (!fs.existsSync(folder)) fs.mkdirSync(folder, { recursive: true });
    return folder;
  });

  ipcMain.handle('get-latest-capture', async (_event, folderPath) => {
    try {
      const targetPath = folderPath || path.join(app.getPath('pictures'), 'Screenshots');
      if (!fs.existsSync(targetPath)) return null;

      const files = fs.readdirSync(targetPath);
      let latestFile = null;
      let latestTime = 0;

      for (const file of files) {
        const ext = path.extname(file).toLowerCase();
        if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
          const fullPath = path.join(targetPath, file);
          const stats = fs.statSync(fullPath);
          if (stats.mtimeMs > latestTime) {
            latestTime = stats.mtimeMs;
            latestFile = fullPath;
          }
        }
      }

      return latestFile ? `local-file:///${latestFile.replace(/\\/g, '/')}` : null;
    } catch (error) {
      console.error('Error getting latest capture:', error);
      return null;
    }
  });

  // ── Media Sessions & Control ──────────────────────────────────────────
  ipcMain.handle('get-media-sessions', async () => {
    try {
      return await fetchMediaSessionsForRenderer();
    } catch (err) {
      console.warn('[MediaSessions] get-media-sessions:', err.message);
      return state.wps5WebMediaHint ? [state.wps5WebMediaHint] : [];
    }
  });

  ipcMain.handle('media-control', async (_event, action, target) => {
    if (!['play_pause', 'next', 'prev'].includes(action)) return { success: false };
    return sendMediaControlAction(action, target);
  });

  ipcMain.handle('close-app', () => {
    app.quit();
  });

  ipcMain.handle('power-action', async (_event, action) => {
    return executePowerAction(action, { app, platform: process.platform, execFile });
  });

  // ── Dispositivos de salida de audio en Windows ────────────────────────
  const resolveAudioDeviceExe = () => {
    const candidates = app.isPackaged
      ? [
        path.join(process.resourcesPath || '', 'bin', 'audio-device.exe'),
        path.join(process.resourcesPath || '', 'app.asar.unpacked', 'electron', 'bin', 'audio-device.exe'),
      ]
      : [
        path.join(__dirname, '..', 'bin', 'audio-device.exe'),
      ];
    for (const candidate of candidates) {
      const isTrappedInAsar = candidate.includes(`.asar${path.sep}`) && !candidate.includes('.asar.unpacked');
      if (isTrappedInAsar) continue;
      if (fs.existsSync(candidate)) return candidate;
    }
    return null;
  };

  const runAudioDeviceHelper = (args) => {
    return new Promise((resolve) => {
      if (process.platform !== 'win32') {
        resolve({ success: false, error: 'unsupported-platform', devices: [] });
        return;
      }
      const exePath = resolveAudioDeviceExe();
      if (!exePath) {
        resolve({ success: false, error: 'audio-helper-not-found', devices: [] });
        return;
      }
      execFile(exePath, args, { windowsHide: true, encoding: 'utf8', timeout: 5000 }, (error, stdout) => {
        const raw = (stdout || '').trim();
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            resolve(parsed);
            return;
          } catch (_) { /* fall through */ }
        }
        resolve({
          success: false,
          error: error ? error.message : 'audio-helper-failed',
          devices: [],
        });
      });
    });
  };

  ipcMain.handle('get-audio-output-devices', async () => {
    return runAudioDeviceHelper(['--list']);
  });

  ipcMain.handle('set-audio-output-device', async (_event, deviceId) => {
    if (typeof deviceId !== 'string' || !deviceId.trim() || deviceId.length > 512) {
      return { success: false, error: 'invalid-device-id', devices: [] };
    }
    return runAudioDeviceHelper(['--set', deviceId.trim()]);
  });

  // ── Almacenamiento en Windows ─────────────────────────────────────────
  ipcMain.handle('get-storage-info', async () => {
    return new Promise((resolve) => {
      if (process.platform !== 'win32') {
        resolve({ success: false, error: 'Plataforma no soportada' });
        return;
      }
      const cmd = 'powershell -NoProfile -Command "Get-CimInstance Win32_LogicalDisk -Filter \\"DriveType=3\\" | Select-Object DeviceID, Size, FreeSpace | ConvertTo-Json -Compress"';
      exec(cmd, (error, stdout) => {
        if (error) {
          resolve({ success: false, error: error.message });
          return;
        }
        try {
          let raw = JSON.parse(stdout.trim());
          if (!Array.isArray(raw)) raw = [raw];

          const disks = raw.slice(0, 3).map((d) => {
            const size = Number(d.Size) || 0;
            const free = Number(d.FreeSpace) || 0;
            const used = size - free;
            const percent = size > 0 ? Math.round((used / size) * 100) : 0;
            const freeGB = Math.round((free / (1024 * 1024 * 1024)) * 10) / 10;
            const totalGB = Math.round((size / (1024 * 1024 * 1024)) * 10) / 10;
            return { name: d.DeviceID, percent, freeGB, totalGB };
          });

          const first = disks[0] || { percent: 0, freeGB: 0 };
          resolve({ success: true, percent: first.percent, freeGB: first.freeGB, disks });
        } catch (_) {
          resolve({ success: false, error: 'No se pudo parsear la info del disco' });
        }
      });
    });
  });

  // ── Utilidades de sistema / archivos ──────────────────────────────────
  ipcMain.handle('open-external-url', async (_event, url) => {
    if (!isExternalUrl(url)) return { success: false, error: 'URL no válida' };
    try {
      await shell.openExternal(url);

      // Detectar si es una URL de instalación de Epic Games y activar el rastreador
      if (typeof url === 'string' && url.includes('com.epicgames.launcher://') && url.includes('action=install')) {
        try {
          // Extraer el appName de la URL: ...apps/<ns>:<catId>:<appName>?... o ...apps/<appName>?...
          const appsMatch = url.match(/\/apps\/([^?]+)/);
          if (appsMatch) {
            const appsPart = appsMatch[1];
            // Si tiene formato ns:catId:appName, el appName es el último segmento
            const segments = decodeURIComponent(appsPart).split(':');
            const appName = segments[segments.length - 1];
            if (appName) {
              // Extraer el título del parámetro query &title=
              let gameTitle = appName;
              try {
                const parsedUrl = new URL(url.replace('com.epicgames.launcher://', 'https://dummy/'));
                const rawTitle = parsedUrl.searchParams.get('title');
                if (rawTitle) {
                  const decoded = decodeURIComponent(rawTitle);
                  if (decoded.trim()) gameTitle = decoded.trim();
                }
              } catch (_) { /* noop */ }
              console.log('[Epic] Iniciando seguimiento de instalación para:', appName, '/ título:', gameTitle);
              startEpicInstallTracker(appName, gameTitle);
            }
          }
        } catch (trackErr) {
          console.warn('[Epic] Error iniciando tracker:', trackErr.message);
        }
      }

      return { success: true };
    } catch (error) {
      console.error('Error abriendo URL externa:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('open-screenshots', async () => {
    const screenshotsPath = path.join(app.getPath('pictures'), 'Screenshots');
    if (!fs.existsSync(screenshotsPath)) fs.mkdirSync(screenshotsPath, { recursive: true });
    shell.openPath(screenshotsPath);
    return { success: true };
  });

  ipcMain.handle('delete-image-file', async (_event, filePath) => {
    try {
      if (!filePath || typeof filePath !== 'string') {
        return { success: false, error: 'Ruta inválida' };
      }

      const normalizedPath = uriToFsPath(filePath);
      if (!IMAGE_EXTS.has(path.extname(normalizedPath).toLowerCase())) {
        return { success: false, error: 'Tipo de archivo no permitido' };
      }
      if (!fs.existsSync(normalizedPath) || !fs.statSync(normalizedPath).isFile()) {
        return { success: false, error: 'Archivo no encontrado', notFound: true };
      }

      await shell.trashItem(normalizedPath);
      return { success: true };
    } catch (err) {
      console.error('[delete-image-file]', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('open-game-location', async (_event, gamePath) => {
    try {
      if (!gamePath) return { success: false, error: 'Ruta inválida' };
      if (fs.existsSync(gamePath)) {
        shell.showItemInFolder(gamePath);
        return { success: true };
      }
      return { success: false, error: 'La ruta no existe' };
    } catch (error) {
      console.error('Error abriendo ubicación:', error);
      return { success: false, error: error.message };
    }
  });

  // ── Programas instalados en Windows ───────────────────────────────────
  ipcMain.handle('get-installed-programs', async () => {
    if (process.platform !== 'win32') return { success: true, programs: [] };

    const programs = [];
    const seenPaths = new Set();
    const seenNames = new Set();

    const scanDir = (dirPath, maxDepth = 4, depth = 0) => {
      if (depth > maxDepth || !fs.existsSync(dirPath)) return;
      try {
        const entries = fs.readdirSync(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          const fullPath = path.join(dirPath, entry.name);
          if (entry.isDirectory()) {
            const lowerDir = entry.name.toLowerCase();
            if (
              lowerDir.includes('uninstall') ||
              lowerDir.includes('desinstal') ||
              lowerDir.includes('documentation') ||
              lowerDir.includes('help')
            ) {
              continue;
            }
            scanDir(fullPath, maxDepth, depth + 1);
          } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.lnk')) {
            const lowerName = entry.name.toLowerCase();
            if (
              lowerName.includes('uninstall') ||
              lowerName.includes('desinstal') ||
              lowerName.includes('help') ||
              lowerName.includes('ayuda') ||
              lowerName.includes('readme') ||
              lowerName.includes('website') ||
              lowerName.includes('página web') ||
              lowerName.includes('documentation') ||
              lowerName.includes('licencia') ||
              lowerName.includes('license')
            ) {
              continue;
            }

            let targetPath = fullPath;
            const appName = entry.name.replace(/\.lnk$/i, '');

            try {
              const shortcut = shell.readShortcutLink(fullPath);
              if (shortcut && shortcut.target) {
                const targetLower = shortcut.target.toLowerCase();
                if (
                  targetLower.endsWith('.exe') &&
                  !targetLower.includes('unins') &&
                  !targetLower.includes('cmd.exe') &&
                  !targetLower.includes('powershell.exe')
                ) {
                  targetPath = shortcut.target;
                }
              }
            } catch (_) { }

            const normPath = targetPath.toLowerCase();
            const normName = appName.toLowerCase();
            if (seenPaths.has(normPath) || seenNames.has(normName)) continue;

            if (fs.existsSync(targetPath)) {
              seenPaths.add(normPath);
              seenNames.add(normName);
              programs.push({ name: appName, path: targetPath, lnkPath: fullPath });
            }
          }
        }
      } catch (err) {
        console.error('Error scanning dir for programs:', dirPath, err.message);
      }
    };

    const startMenuUser = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const startMenuCommon = path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    const desktopUser = path.join(process.env.USERPROFILE || '', 'Desktop');
    const desktopCommon = path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Desktop');

    scanDir(startMenuUser);
    scanDir(startMenuCommon);
    scanDir(desktopUser);
    scanDir(desktopCommon);

    try {
      for (const eg of getEpicInstalledGames()) {
        const normPath = (eg.launchPath || eg.installLocation).toLowerCase();
        const normName = eg.title.toLowerCase();
        if (!seenPaths.has(normPath) && !seenNames.has(normName)) {
          seenPaths.add(normPath);
          seenNames.add(normName);
          programs.push({ name: eg.title, path: eg.launchPath || eg.installLocation, source: 'epic' });
        }
      }
    } catch (_) { }

    try {
      for (const xg of getXboxInstalledGames()) {
        const normPath = (xg.launchPath || xg.installLocation).toLowerCase();
        const normName = xg.title.toLowerCase();
        if (!seenPaths.has(normPath) && !seenNames.has(normName)) {
          seenPaths.add(normPath);
          seenNames.add(normName);
          programs.push({
            name: xg.title,
            path: xg.launchPath || xg.installLocation,
            icon: xg.icon || null,
            source: 'xbox',
          });
        }
      }
    } catch (_) { }

    programs.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    const programsWithIcons = await Promise.all(
      programs.map(async (p) => {
        if (p.icon) return p;
        let iconBase64 = null;
        try {
          const iconNative = await app.getFileIcon(p.path, { size: 'normal' });
          if (iconNative && !iconNative.isEmpty()) iconBase64 = iconNative.toDataURL();
        } catch (_) { }
        return { ...p, icon: iconBase64 };
      })
    );

    return { success: true, programs: programsWithIcons };
  });
}

const ALLOWED_POWER_ACTIONS = new Set(['close', 'shutdown', 'restart']);

function executePowerAction(action, deps = {}) {
  if (!ALLOWED_POWER_ACTIONS.has(action)) {
    return Promise.resolve({ success: false, error: 'invalid-power-action' });
  }

  const targetApp = deps.app;
  const platform = deps.platform || process.platform;
  const runExecFile = deps.execFile || execFile;

  if (action === 'close') {
    if (targetApp && typeof targetApp.quit === 'function') {
      targetApp.quit();
    }
    return Promise.resolve({ success: true, action: 'close' });
  }

  if (platform !== 'win32') {
    return Promise.resolve({ success: false, error: 'unsupported-platform' });
  }

  const args = action === 'restart' ? ['/r', '/t', '0'] : ['/s', '/t', '0'];
  return new Promise((resolve) => {
    try {
      runExecFile('shutdown.exe', args, { windowsHide: true }, (error) => {
        if (error) {
          console.error(`[Power] Error ejecutando ${action}:`, error.message);
          resolve({ success: false, error: error.message });
          return;
        }
        if (targetApp && typeof targetApp.quit === 'function') {
          targetApp.quit();
        }
        resolve({ success: true, action });
      });
    } catch (err) {
      console.error(`[Power] Excepción ejecutando ${action}:`, err.message);
      resolve({ success: false, error: err.message });
    }
  });
}

module.exports = { registerSystemIpc, executePowerAction, ALLOWED_POWER_ACTIONS };
