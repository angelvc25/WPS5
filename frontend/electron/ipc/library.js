'use strict';

const fs = require('fs');
const path = require('path');
const { exec, spawn } = require('child_process');

function envForExternalApp() {
  const env = { ...process.env };
  const strip = [
    'ELECTRON_RUN_AS_NODE',
    'ELECTRON_NO_ASAR',
    'ELECTRON_NO_ATTACH_CONSOLE',
    'ELECTRON_ENABLE_LOGGING',
    'ELECTRON_LOG_ASAR_READS',
    'CHROME_CRASHPAD_PIPE_NAME',
    'CHROME_CRASHPAD_HANDLER_INITIAL_CLIENT_DATA',
    'NODE_OPTIONS',
    'NODE_SKIP_PLATFORM_CHECK',
    'NODE_ENV',
    'GOOGLE_API_KEY',
    'GOOGLE_DEFAULT_CLIENT_ID',
    'GOOGLE_DEFAULT_CLIENT_SECRET',
  ];
  for (const key of strip) delete env[key];
  return env;
}

function formatExitCode(code) {
  if (code === 2) return ' — archivo no encontrado (ERROR_FILE_NOT_FOUND): el exe o una dependencia no pudo localizarse en su PATH/CWD';
  if (code === 3221225477) return ' — acceso inválido a memoria (0xC0000005)';
  if (code === 3221225781) return ' — DLL no encontrada (0xC0000135)';
  if (code === 3221226505) return ' — stack buffer overrun (0xC0000409)';
  if (code === -4092) return ' — emulador/juego rechazó el arranque (puede ser detección de entorno o falta de prerequisites)';
  if (code === -1073741515) return ' — DLL no encontrada (0xC0000135)';
  return '';
}

function readNullTerminatedString(buf, start, isUnicode) {
  if (isUnicode) {
    let end = start;
    while (end + 1 < buf.length && !(buf[end] === 0 && buf[end + 1] === 0)) end += 2;
    return buf.toString('utf16le', start, end);
  }
  let end = start;
  while (end < buf.length && buf[end] !== 0) end += 1;
  return buf.toString('latin1', start, end);
}

function parseLnkFileNative(lnkPath) {
  try {
    const buf = fs.readFileSync(lnkPath);
    if (buf.length < 76) return null;

    const guid = buf.toString('hex', 4, 20);
    if (guid !== '0114020000000000c000000000000046') return null;

    const linkFlags = buf.readUInt32LE(20);
    const HAS_LINK_TARGET_ID_LIST = 0x1;
    const HAS_LINK_INFO = 0x2;
    const HAS_NAME = 0x4;
    const HAS_RELATIVE_PATH = 0x8;
    const HAS_WORKING_DIR = 0x10;
    const HAS_ARGUMENTS = 0x20;
    const IS_UNICODE = 0x80;

    let offset = 76;
    if (linkFlags & HAS_LINK_TARGET_ID_LIST) {
      const idListSize = buf.readUInt16LE(offset);
      offset += 2 + idListSize;
    }

    let targetPath = null;
    if (linkFlags & HAS_LINK_INFO) {
      const linkInfoStart = offset;
      const linkInfoSize = buf.readUInt32LE(linkInfoStart);
      const linkInfoHeaderSize = buf.readUInt32LE(linkInfoStart + 4);
      const linkInfoFlags = buf.readUInt32LE(linkInfoStart + 8);
      if (linkInfoFlags & 0x1) {
        if (linkInfoHeaderSize >= 0x24) {
          const localBasePathOffsetUnicode = buf.readUInt32LE(linkInfoStart + 28);
          if (localBasePathOffsetUnicode) {
            targetPath = readNullTerminatedString(buf, linkInfoStart + localBasePathOffsetUnicode, true);
          }
        }
        if (!targetPath) {
          const localBasePathOffset = buf.readUInt32LE(linkInfoStart + 16);
          if (localBasePathOffset) {
            targetPath = readNullTerminatedString(buf, linkInfoStart + localBasePathOffset, false);
          }
        }
      }
      offset = linkInfoStart + linkInfoSize;
    }

    const isUnicodeStrings = (linkFlags & IS_UNICODE) !== 0;
    const readStringData = () => {
      const charCount = buf.readUInt16LE(offset);
      offset += 2;
      const byteLen = charCount * (isUnicodeStrings ? 2 : 1);
      const str = isUnicodeStrings
        ? buf.toString('utf16le', offset, offset + byteLen)
        : buf.toString('latin1', offset, offset + byteLen);
      offset += byteLen;
      return str;
    };

    let workingDir = null;
    let args = '';
    if (linkFlags & HAS_NAME) readStringData();
    if (linkFlags & HAS_RELATIVE_PATH) readStringData();
    if (linkFlags & HAS_WORKING_DIR) workingDir = readStringData();
    if (linkFlags & HAS_ARGUMENTS) args = readStringData();

    if (!targetPath) return null;
    return { targetPath, workingDir: workingDir || null, args: args || '' };
  } catch (err) {
    console.error('[LNK] Error parseando .lnk de forma nativa:', err.message);
    return null;
  }
}

function parseCommandLineArgs(str) {
  if (!str) return [];
  const args = [];
  const regex = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = regex.exec(str)) !== null) {
    args.push(m[1] !== undefined ? m[1] : m[2]);
  }
  return args;
}

function quoteWinArg(arg) {
  if (arg === '') return '""';
  if (!/[\s"]/.test(arg)) return arg;
  return '"' + arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1') + '"';
}

function isRpcs3Exe(exePath) {
  return /^rpcs3(-.*)?\.exe$/i.test(path.basename(exePath || ''));
}

function parseRpcs3Args(str) {
  if (!str) return [];
  if (str.includes('"')) return parseCommandLineArgs(str);
  const m = str.match(/^((?:--?[^\s]+\s+)*)(.*)$/);
  const flags = m && m[1] ? m[1].trim().split(/\s+/).filter(Boolean) : [];
  const rest = m ? m[2].trim() : str.trim();
  return rest ? [...flags, rest] : flags;
}

function resolveLnkTarget(lnkPath, shell) {
  return new Promise((resolve) => {
    if (process.platform === 'win32' && typeof shell.readShortcutLink === 'function') {
      try {
        const info = shell.readShortcutLink(lnkPath);
        if (info && info.target) {
          resolve({ targetPath: info.target, args: info.args || '', workingDir: info.cwd || null });
          return;
        }
        console.warn('[LNK] shell.readShortcutLink no devolvió target para:', lnkPath);
      } catch (err) {
        console.warn('[LNK] shell.readShortcutLink falló:', err.message);
      }
    }

    const escapedPath = lnkPath.replace(/'/g, "''");
    const psScript =
      `$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${escapedPath}'); ` +
      `[PSCustomObject]@{ TargetPath = $s.TargetPath; Arguments = $s.Arguments; WorkingDirectory = $s.WorkingDirectory } | ConvertTo-Json -Compress`;

    exec(`powershell -NoProfile -Command "${psScript.replace(/"/g, '\\"')}"`, (error, stdout, stderr) => {
      if (!error && stdout && stdout.trim()) {
        try {
          const parsed = JSON.parse(stdout.trim());
          if (parsed.TargetPath) {
            resolve({
              targetPath: parsed.TargetPath,
              args: parsed.Arguments || '',
              workingDir: parsed.WorkingDirectory || null,
            });
            return;
          }
          console.warn('[LNK] PowerShell no devolvió TargetPath para:', lnkPath);
        } catch (parseErr) {
          console.warn('[LNK] No se pudo parsear la salida de PowerShell:', parseErr.message, stdout);
        }
      } else if (error) {
        console.warn('[LNK] PowerShell falló al resolver el .lnk:', error.message, stderr || '');
      }

      const native = parseLnkFileNative(lnkPath);
      if (native) {
        console.log('[LNK] Resuelto mediante parser nativo:', native.targetPath);
        resolve(native);
      } else {
        resolve(null);
      }
    });
  });
}

function registerLibraryIpc(ctx) {
  const {
    ipcMain,
    shell,
    state,
    dbPath,
    gameSessionManager,
    achievementNotifierService,
    activeGameWatchers,
    injectMediaToBase64,
    cacheAppArtwork,
    findSteamGameInstallDir,
    findEpicGameInstallDir,
    findXboxGameInstallDir,
    parseXboxGameConfig,
    resolvePackageFamilyName,
    resolveAppRecordThumbnail,
    startSteamGameWatch,
    stopSteamGameWatch,
    shouldLaunchWebFullscreen,
    setWps5WebMediaHint,
    openWebMediaFullscreen,
    hideTrayIcon,
    hideOverlayWindow,
    stopTrophyPoller,
    disableOverlayHotkey,
    stopGamepadOverlayListener,
    enableOverlayHotkey,
    startGamepadOverlayListener,
    refocusLauncherAfterGame,
    suspendLauncherForGame,
    isProcessRunningUnderDir,
  } = ctx;

  // ── Base de datos: Apps & Usuarios ────────────────────────────────────
  ipcMain.handle('get-apps', () => {
    const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));

    if (data.games && Array.isArray(data.games)) {
      const initialCount = data.games.length;
      data.games = data.games.filter((item) => {
        if (!item || !item.id) return false;
        const isSteamOrEpic = item.id.toString().startsWith('steam_') || item.id.toString().startsWith('epic_');
        if (isSteamOrEpic) {
          return !!item.title && item.title.trim() !== '' && item.title !== 'Juego';
        }
        return true;
      });
      if (data.games.length !== initialCount) {
        fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));
      }
    }

    return data;
  });

  ipcMain.handle('get-users', () => {
    const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    return (data.users || []).map(injectMediaToBase64);
  });

  ipcMain.handle('save-app', (_event, appData) => {
    const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    appData.id = Date.now().toString();

    if (appData.type === 'game') {
      data.games = data.games || [];
      data.games.push(appData);
    } else {
      data.media = data.media || [];
      data.media.push(appData);
    }

    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));

    cacheAppArtwork(appData).then(({ app: cachedApp, modified }) => {
      if (!modified) return;
      try {
        const freshData = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
        const list = cachedApp.type === 'game' ? (freshData.games || []) : (freshData.media || []);
        const idx = list.findIndex((it) => it.id === cachedApp.id);
        if (idx !== -1) {
          list[idx] = cachedApp;
          fs.writeFileSync(dbPath, JSON.stringify(freshData, null, 2));
          if (state.mainWindow && !state.mainWindow.isDestroyed()) {
            state.mainWindow.webContents.send('app-updated', cachedApp);
          }
        }
      } catch (e) {
        console.warn('[MediaCache] Error actualizando arte cacheado tras save-app:', e.message);
      }
    }).catch(() => { });

    return data;
  });

  ipcMain.handle('save-users', (_event, users) => {
    const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    data.users = users;
    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));
    return { success: true };
  });

  ipcMain.handle('update-app', (_event, updatedApp) => {
    if (!updatedApp || updatedApp.id === '1' || updatedApp.id === '5' || updatedApp.id === 'last_played' || updatedApp.id === 'more_library') {
      return { success: false };
    }
    const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    const filterNonEmpty = (obj) =>
      Object.fromEntries(Object.entries(obj).filter(([_, v]) => v !== '' && v !== null && v !== undefined));

    const filteredPatch = filterNonEmpty(updatedApp);
    if (typeof filteredPatch.image === 'string' && filteredPatch.image.trim()) filteredPatch.customImage = true;
    if (typeof filteredPatch.backgroundImage === 'string' && filteredPatch.backgroundImage.trim()) filteredPatch.customBackground = true;
    if (typeof filteredPatch.logo === 'string' && filteredPatch.logo.trim()) filteredPatch.customLogo = true;
    if (typeof filteredPatch.title === 'string' && filteredPatch.title.trim()) filteredPatch.customTitle = true;

    const updateInList = (list) => {
      const index = list.findIndex((item) => item.id === updatedApp.id);
      if (index !== -1) {
        list[index] = { ...list[index], ...filteredPatch };
        return true;
      }
      return false;
    };

    if (!updateInList(data.games || []) && !updateInList(data.media || [])) {
      if (updatedApp.id === 'spotify_default') {
        data.media = data.media || [];
        data.media.push({
          id: 'spotify_default',
          title: 'Spotify',
          type: 'media',
          platform: 'Spotify',
          ...filteredPatch,
        });
      } else if (
        updatedApp.id.toString().startsWith('steam_') ||
        updatedApp.id.toString().startsWith('epic_') ||
        updatedApp.id.toString().startsWith('xbox_')
      ) {
        if (updatedApp.title && updatedApp.title.trim() && updatedApp.title !== 'Juego') {
          data.games = data.games || [];
          data.games.push({ ...filteredPatch });
        }
      } else {
        return { success: false, error: 'App not found' };
      }
    }

    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));

    cacheAppArtwork(updatedApp).then(({ app: cachedApp, modified }) => {
      if (!modified) return;
      try {
        const freshData = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
        const list = (freshData.games || []).some((it) => it.id === cachedApp.id)
          ? freshData.games
          : (freshData.media || []);
        const idx = list.findIndex((it) => it.id === cachedApp.id);
        if (idx !== -1) {
          // Artwork may finish after a newer playtime edit or a completed session.
          const { playtimeMinutes, playtime_forever, manualPlaytime, ...cachedFields } = cachedApp;
          list[idx] = { ...list[idx], ...cachedFields };
          fs.writeFileSync(dbPath, JSON.stringify(freshData, null, 2));
          if (state.mainWindow && !state.mainWindow.isDestroyed()) {
            state.mainWindow.webContents.send('app-updated', list[idx]);
          }
        }
      } catch (e) {
        console.warn('[MediaCache] Error actualizando arte cacheado tras update-app:', e.message);
      }
    }).catch(() => { });

    return { success: true, data };
  });

  ipcMain.handle('delete-app', (_event, id) => {
    const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    let found = false;

    if (data.games) {
      const initialLength = data.games.length;
      data.games = data.games.filter((item) => item.id !== id);
      if (data.games.length < initialLength) found = true;
    }
    if (!found && data.media) {
      const initialLength = data.media.length;
      data.media = data.media.filter((item) => item.id !== id);
      if (data.media.length < initialLength) found = true;
    }

    if (!found) return { success: false, error: 'App not found' };
    fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));
    return { success: true };
  });

  // ── Lanzamiento de juegos y aplicaciones ──────────────────────────────
  ipcMain.handle('launch-app', async (_event, id, executablePath, extraLaunchArgs, artwork) => {
    if (!executablePath) return { success: false, error: 'missing-executable-path' };
    // Las instalaciones se abren mediante open-external-url y nunca registran lastPlayed.
    if (/^steam:\/\/install\//i.test(executablePath) ||
        (/^com\.epicgames\.launcher:\/\//i.test(executablePath) && /[?&]action=install(?:&|$)/i.test(executablePath))) {
      return { success: false, error: 'installer-not-launchable' };
    }
    if (gameSessionManager.hasActiveSession()) {
      return { success: false, error: 'game-already-running' };
    }

    let appRecord = null;
    if (id && id !== 'last_played' && id !== '1' && id !== '5' && id !== 'more_library') {
      console.log('Actualizando lastPlayed para:', id);
      const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
      const updateInList = (list) => {
        const item = list.find((i) => i.id === id);
        if (item) {
          appRecord = item;
          item.lastPlayed = Date.now();
          console.log('Timestamp actualizado para:', item.title);
          return true;
        }
        return false;
      };
      if (updateInList(data.games || []) || updateInList(data.media || [])) {
        fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));
        console.log('DB guardada con éxito');
      } else {
        console.log('ID no encontrado en la base de datos:', id);
      }
    }

    const gameTitle = appRecord?.title || (typeof artwork?.title === 'string' ? artwork.title : undefined);
    const cover = resolveAppRecordThumbnail({ image: artwork?.cover }) || resolveAppRecordThumbnail(appRecord);
    const backdrop = resolveAppRecordThumbnail({ image: artwork?.backdrop }) ||
      resolveAppRecordThumbnail({ image: appRecord?.backgroundImage, imageBase64: appRecord?.backgroundImageBase64 });
    const lowerPath = executablePath.toLowerCase();

    // Steam
    const steamRunMatch = executablePath.match(/^steam:\/\/rungameid\/(\d+)$/i);
    if (steamRunMatch) {
      const appId = steamRunMatch[1];
      shell.openExternal(executablePath).catch(console.error);
      const installDir = findSteamGameInstallDir(appId);
      if (!installDir) {
        console.warn('[Steam] No se pudo resolver la carpeta de instalación del appid', appId, '- el launcher no se suspenderá');
        return { success: true, suspended: false };
      }
      startSteamGameWatch(id, appId, installDir, 'Steam', {
        title: gameTitle,
        image: cover,
        backdrop,
      });
      return { success: true, suspended: true };
    }

    // Epic Games
    const epicRunMatch = executablePath.match(/^com\.epicgames\.launcher:\/\/apps\/([^?]+)\?action=launch/i);
    if (epicRunMatch) {
      if (appRecord && appRecord.isInstalled === false) {
        console.warn('[Epic] Intento de lanzar juego no instalado bloqueado:', appRecord.title || id);
        return { success: false, error: 'epic-game-not-installed' };
      }
      const rawAppParam = decodeURIComponent(epicRunMatch[1]);
      const epicAppName = rawAppParam.includes(':') ? rawAppParam.split(':').pop() : rawAppParam;
      const installDir = findEpicGameInstallDir(epicAppName);
      if (!installDir) {
        console.warn('[Epic] No se pudo resolver la carpeta de instalación de', epicAppName, '- suspendiendo el launcher como fallback');
        shell.openExternal(executablePath).catch(console.error);
        suspendLauncherForGame('Epic');
        const epicFallbackTimer = setTimeout(() => {
          if (state.mainWindow && !state.mainWindow.isDestroyed()) {
            state.mainWindow.webContents.send('game-closed', id);
            refocusLauncherAfterGame('Epic');
          }
        }, 90000);
        // Allow cancellation if a future watcher fires game-closed first
        if (!state.epicFallbackTimers) state.epicFallbackTimers = new Map();
        state.epicFallbackTimers.set(id, epicFallbackTimer);
        return { success: true, suspended: true };
      }
      shell.openExternal(executablePath).catch(console.error);
      // Cancel any fallback timer from a previous failed launch of this same game
      if (state.epicFallbackTimers && state.epicFallbackTimers.has(id)) {
        clearTimeout(state.epicFallbackTimers.get(id));
        state.epicFallbackTimers.delete(id);
      }
      startSteamGameWatch(id, epicAppName, installDir, 'Epic', {
        title: gameTitle,
        image: cover,
        backdrop,
      });
      return { success: true, suspended: true };
    }

    // Xbox / UWP shell:AppsFolder
    const shellAppsMatch = executablePath.match(/^shell:AppsFolder[\\/](.+)$/i);
    if (shellAppsMatch) {
      const aumid = shellAppsMatch[1].trim();
      const packageFamilyName = aumid.includes('!') ? aumid.split('!')[0] : null;
      const installDir = findXboxGameInstallDir(aumid) || findXboxGameInstallDir(id);

      console.log('[Xbox] Lanzando juego Store/Game Pass vía shell:AppsFolder:', aumid, 'installDir:', installDir, 'pfn:', packageFamilyName);
      const psLaunch = `Start-Process "shell:AppsFolder\\${aumid}"`;
      const b64 = Buffer.from(psLaunch, 'utf16le').toString('base64');
      exec(`powershell -NoProfile -NonInteractive -EncodedCommand ${b64}`, (err) => {
        if (err) {
          console.error('[Xbox] Error con Start-Process, intentando con explorer.exe:', err);
          spawn('explorer.exe', [`shell:AppsFolder\\${aumid}`], { detached: true, stdio: 'ignore' });
        }
      });

      const watchDir = installDir || '';
      const shellCfg = parseXboxGameConfig(installDir);
      const shellCacheEntry = state.xboxGamesCache.find((g) =>
        (g.aumid && g.aumid.toLowerCase() === aumid.toLowerCase()) || g.id === id
      );
      startSteamGameWatch(id, aumid, watchDir, 'Xbox', {
        title: gameTitle,
        image: cover,
        backdrop,
      }, {
        packageFamilyName,
        packageName: shellCacheEntry?.storePackageName || shellCacheEntry?.packageName || shellCfg.identityName || null,
        executableNames: shellCfg.executableNames,
      });
      return { success: true, suspended: true };
    }

    // XboxGames / gamelaunchhelper.exe
    const isXboxFolderLaunch = lowerPath.includes('xboxgames') || lowerPath.endsWith('gamelaunchhelper.exe');
    if (isXboxFolderLaunch) {
      const installDir = findXboxGameInstallDir(executablePath) || path.dirname(executablePath);
      console.log('[Xbox] Lanzando ejecutable Xbox Game Pass:', executablePath, 'dir:', installDir);

      const normalizeXboxPath = (value) => {
        if (!value) return '';
        return path.win32.normalize(String(value).replace(/\//g, '\\')).replace(/[\\]+$/, '').toLowerCase();
      };
      const normalizedExecutable = normalizeXboxPath(executablePath);
      const normalizedInstallDir = normalizeXboxPath(installDir);
      const normalizedTitle = String(appRecord?.title || '').trim().toLowerCase();
      const xboxEntry = state.xboxGamesCache.find((g) => {
        const locations = [g.installLocation, g.contentDir, g.launchPath].filter(Boolean).map(normalizeXboxPath);
        const pathMatches = locations.some((location) =>
          location === normalizedInstallDir ||
          location.startsWith(normalizedInstallDir + '\\') ||
          normalizedInstallDir.startsWith(location + '\\') ||
          normalizedExecutable.startsWith(location + '\\') ||
          location.startsWith(normalizedExecutable)
        );
        const titleMatches = normalizedTitle && String(g.title || '').trim().toLowerCase() === normalizedTitle;
        return pathMatches || titleMatches;
      });
      let packageFamilyName = xboxEntry?.packageFamilyName || (
        xboxEntry?.aumid?.includes('!') ? xboxEntry.aumid.split('!')[0] : null
      );
      console.log('[Xbox] Registro detectado:', xboxEntry?.title || 'no encontrado', 'PFN:', packageFamilyName || 'no disponible');

      const xboxConfig = parseXboxGameConfig(installDir);
      const xboxPackageName = xboxEntry?.storePackageName || xboxEntry?.packageName || xboxConfig.identityName || null;
      if (!packageFamilyName && xboxPackageName) {
        packageFamilyName = await resolvePackageFamilyName(xboxPackageName);
      }
      const xboxExecutableNames = Array.from(new Set([
        ...(xboxEntry?.executableNames || []),
        ...xboxConfig.executableNames,
      ]));

      const gameCwd = path.dirname(executablePath);
      spawn(executablePath, [], {
        cwd: gameCwd,
        env: envForExternalApp(),
        detached: true,
        stdio: 'ignore',
      });

      if (installDir) {
        startSteamGameWatch(id, path.basename(installDir), installDir, 'Xbox', {
          title: gameTitle,
          image: cover,
          backdrop,
        }, {
          packageFamilyName,
          packageName: xboxPackageName,
          executableNames: xboxExecutableNames,
        });
        return { success: true, suspended: true };
      }
    }

    // URLs / protocolos
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(executablePath)) {
      if (shouldLaunchWebFullscreen(executablePath, appRecord)) {
        setWps5WebMediaHint(appRecord, executablePath);
        openWebMediaFullscreen(executablePath);
        return { success: true, suspended: false, fullscreen: true };
      }
      shell.openExternal(executablePath).catch(console.error);
      return { success: true, suspended: false };
    }

    if (lowerPath.endsWith('.url')) {
      shell.openPath(executablePath).catch(console.error);
      return { success: true, suspended: false };
    }

    let targetExe = executablePath;
    let launchArgs = [];
    let launchWorkingDir = null;
    if (lowerPath.endsWith('.lnk')) {
      const resolved = await resolveLnkTarget(executablePath, shell);
      if (resolved && resolved.targetPath) {
        targetExe = resolved.targetPath;
        launchArgs = parseCommandLineArgs(resolved.args);
        if (resolved.workingDir && fs.existsSync(resolved.workingDir)) {
          launchWorkingDir = resolved.workingDir;
        }
        console.log('.lnk resuelto a:', targetExe, launchArgs.length ? `(args: ${resolved.args})` : '');
      } else {
        console.log('No se pudo resolver el .lnk (PowerShell ni parser nativo), abriendo sin suspensión');
        shell.openPath(executablePath).catch(console.error);
        return { success: true, suspended: false };
      }
    } else if (typeof extraLaunchArgs === 'string' && extraLaunchArgs.trim()) {
      const parsedExtra = isRpcs3Exe(targetExe)
        ? parseRpcs3Args(extraLaunchArgs.trim())
        : parseCommandLineArgs(extraLaunchArgs.trim());
      launchArgs = launchArgs.concat(parsedExtra);
      console.log('Argumentos extra de usuario aplicados:', extraLaunchArgs.trim());
    }

    let gameExited = false;
    let hideTimer = null;

    const resumeLauncher = () => {
      if (gameExited) return;
      gameExited = true;
      gameSessionManager.finish('native-session-ended');
      stopSteamGameWatch(id);
      if (hideTimer) clearTimeout(hideTimer);
      hideTrayIcon();
      hideOverlayWindow();
      if (state.overlayWindow && !state.overlayWindow.isDestroyed()) {
        try { state.overlayWindow.destroy(); } catch (_) { }
        state.overlayWindow = null;
      }
      stopTrophyPoller(id);
      state.gameBackgrounded = false;
      state.activeGameInfo = null;
      if (!state.overlayEnabled) {
        disableOverlayHotkey();
        stopGamepadOverlayListener();
      }
      if (state.mainWindow) {
        state.mainWindow.webContents.send('game-closed', id);
        refocusLauncherAfterGame('nativo');
      }
    };

    try {
      const gameCwd = launchWorkingDir || path.dirname(targetExe);
      const finalArgs = [...launchArgs];
      if (isRpcs3Exe(targetExe) && finalArgs.length > 0 && !finalArgs.includes('--no-gui')) {
        finalArgs.unshift('--no-gui');
      }

      const spawnArgs = process.platform === 'win32' ? finalArgs.map(quoteWinArg) : finalArgs;
      const useVerbatim = process.platform === 'win32' && spawnArgs.length > 0 && !targetExe.includes(' ');

      const nativeSession = gameSessionManager.startSession({
        id,
        title: gameTitle || path.basename(targetExe),
        image: resolveAppRecordThumbnail(appRecord),
        installDir: gameCwd,
        source: 'native',
      });
      if (!nativeSession.success) {
        if (hideTimer) clearTimeout(hideTimer);
        return { success: false, error: nativeSession.error };
      }

      let isConsoleApp = false;
      try {
        const exeBuffer = Buffer.alloc(0x40);
        const fd = fs.openSync(targetExe, 'r');
        fs.readSync(fd, exeBuffer, 0, 0x40, 0);
        fs.closeSync(fd);
        const peOffset = exeBuffer.readUInt32LE(0x3C);
        const subSystemBuf = Buffer.alloc(2);
        const fd2 = fs.openSync(targetExe, 'r');
        fs.readSync(fd2, subSystemBuf, 0, 2, peOffset + 0x5C);
        fs.closeSync(fd2);
        const subsystem = subSystemBuf.readUInt16LE(0);
        isConsoleApp = subsystem === 3;
        console.log(`[GameSession] Subsistema del exe: ${subsystem} (${isConsoleApp ? 'consola CUI' : 'GUI'})`);
      } catch (peErr) {
        console.warn('[GameSession] No se pudo leer el subsistema del PE header:', peErr.message);
      }

      const child = spawn(targetExe, spawnArgs, {
        cwd: gameCwd,
        env: envForExternalApp(),
        detached: true,
        stdio: isConsoleApp ? 'ignore' : ['ignore', 'pipe', 'pipe'],
        windowsHide: false,
        windowsVerbatimArguments: useVerbatim,
      });

      const earlyOutput = [];
      const earlyOutputLimit = 4096;
      let earlyOutputSize = 0;
      const captureEarlyOutput = (chunk) => {
        if (earlyOutputSize < earlyOutputLimit) {
          earlyOutput.push(chunk.toString('utf8'));
          earlyOutputSize += chunk.length;
        }
      };
      child.stdout?.on('data', captureEarlyOutput);
      child.stderr?.on('data', captureEarlyOutput);

      state.activeGameInfo = {
        id,
        title: gameTitle || path.basename(targetExe),
        image: cover,
        backdrop,
        installDir: gameCwd,
        appId: null,
        source: 'native',
        nativePid: child.pid,
        trophyGame: {
          path: appRecord?.path || targetExe,
          platform: appRecord?.platform || 'PC',
          launchArgs: appRecord?.launchArgs,
          retroSystem: appRecord?.retroSystem,
          raGameId: appRecord?.raGameId,
        },
      };
      enableOverlayHotkey();
      startGamepadOverlayListener();

      child.once('spawn', async () => {
        gameSessionManager.markRunning({ nativePid: child.pid });
        console.log(`[GameSession] ${appRecord?.title || targetExe}: RUNNING (PID ${child.pid})`);

        try {
          const gameMeta = {
            id,
            title: gameTitle || path.basename(targetExe),
            image: resolveAppRecordThumbnail(appRecord),
          };
          const platform = String(appRecord?.platform || '').toLowerCase();
          const isRetro = /ps1|ps2|snes|nes|n64|gba|gbc|gb|nds|genesis|megadrive|saturn|dreamcast/i.test(platform) ||
                          /retroarch|pcsx2|duckstation|dolphin|ppsspp/i.test(targetExe);

          if (isRetro && appRecord?.title) {
            achievementNotifierService.startRetroAchievementsWatcher(
              id,
              appRecord.title,
              appRecord.platform,
              state.activeSteamCreds || {},
              gameMeta
            );
          } else {
            const achievementReader = require('../achievementReader.js');
            let detectedAppId = appRecord?.appId || null;
            if (!detectedAppId && targetExe) {
              try {
                detectedAppId = await achievementReader.detectSteamAppIdFromExe(targetExe);
              } catch (_) { }
            }

            if (detectedAppId && state.activeGameInfo) {
              state.activeGameInfo.appId = detectedAppId;
              console.log(`[AchievementNotifier] Watcher en vivo iniciado para ${gameMeta.title} (AppID: ${detectedAppId})`);
              achievementNotifierService.startExternalGameWatcher(
                id,
                detectedAppId,
                gameCwd,
                { exePath: targetExe, apiKey: state.activeSteamCreds?.apiKey },
                gameMeta
              );
            }
          }
        } catch (e) {
          console.warn('[AchievementNotifier] Error iniciando watcher para juego nativo:', e.message);
        }

        hideTimer = setTimeout(() => {
          if (!gameExited && state.mainWindow) suspendLauncherForGame('nativo');
        }, 1500);
      });

      child.on('error', (err) => {
        console.error('Error al iniciar el juego:', err);
        gameSessionManager.fail('spawn-error', { error: err.message });
        resumeLauncher();
      });

      child.on('close', async (code) => {
        console.log(`Proceso inicial finalizado (código: ${code})${formatExitCode(code)}`);
        if (earlyOutput.length > 0) {
          console.log('[GameSession] Output del proceso al cerrar:\n' + earlyOutput.join(''));
        }

        await new Promise((r) => setTimeout(r, 1500));

        let descendantStillRunning = false;
        try {
          descendantStillRunning = await isProcessRunningUnderDir(gameCwd);
        } catch (_) { }

        const findChildPid = async (parentPid) => {
          const psCmd = `(Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -eq ${parentPid} } | Select-Object -First 1 -ExpandProperty ProcessId)`;
          return new Promise((resolve) => {
            exec(`powershell -NoProfile -Command "${psCmd}"`, { timeout: 5000 }, (err, stdout) => {
              resolve(!err && stdout && stdout.trim().length > 0 ? parseInt(stdout.trim(), 10) : null);
            });
          });
        };

        let trackedChildPid = null;
        if (!descendantStillRunning && child.pid) {
          try {
            const childPidResult = await findChildPid(child.pid);
            if (childPidResult) {
              trackedChildPid = childPidResult;
              console.log(`[GameSession] Proceso hijo detectado fuera del directorio (PID ${trackedChildPid}), supervisando por PID.`);
              descendantStillRunning = true;
            }
          } catch (_) { }
        }

        if (descendantStillRunning && !trackedChildPid && child.pid) {
          try {
            const childPidResult = await findChildPid(child.pid);
            if (childPidResult) {
              trackedChildPid = childPidResult;
              console.log(`[GameSession] Hijo del wrapper detectado (PID ${trackedChildPid}), vigilando ese PID como proceso real del juego.`);
            }
          } catch (_) { }
        }

        if (descendantStillRunning) {
          console.log('[GameSession] El proceso inicial terminó, pero el juego sigue activo. Supervisando descendientes.');
          let consecutiveMisses = 0;
          const nativeWatcher = setInterval(async () => {
            try {
              let running = false;

              if (trackedChildPid) {
                const psCheck = `(Get-Process -Id ${trackedChildPid} -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Id)`;
                running = await new Promise((r) => {
                  exec(`powershell -NoProfile -Command "${psCheck}"`, { timeout: 5000 }, (err, stdout) => {
                    r(!err && stdout && stdout.trim().length > 0);
                  });
                });
              }

              if (!running) {
                running = await isProcessRunningUnderDir(gameCwd);
                if (running && child.pid) {
                  const escapedCwd = gameCwd.replace(/'/g, "''").replace(/\\/g, '\\\\');
                  const psOnlyWrapper = `$p=Get-CimInstance Win32_Process|Where-Object{$_.ExecutablePath -like '${escapedCwd}*'};if(($p|Where-Object{$_.ProcessId -ne ${child.pid}})){'yes'}else{'no'}`;
                  const onlyWrapperResult = await new Promise((r) => {
                    exec(`powershell -NoProfile -Command "${psOnlyWrapper}"`, { timeout: 5000 }, (err, stdout) => {
                      r(!err && stdout ? stdout.trim() : 'yes');
                    });
                  });
                  if (onlyWrapperResult === 'no') {
                    running = false;
                    console.log('[GameSession] Solo queda el wrapper zombie; considerando juego cerrado.');
                  }
                }
              }

              if (running) {
                consecutiveMisses = 0;
                return;
              }
              consecutiveMisses += 1;
              if (consecutiveMisses >= 2) {
                clearInterval(nativeWatcher);
                if (activeGameWatchers.get(id) === nativeWatcher) activeGameWatchers.delete(id);
                console.log('[GameSession] No quedan procesos del juego; restaurando WPS5.');
                if (child.pid) {
                  try { process.kill(child.pid); } catch (_) { }
                }
                gameSessionManager.finish('native-descendants-exited', { exitCode: code });
                resumeLauncher();
              }
            } catch (err) {
              console.warn('[GameSession] Error supervisando procesos descendientes:', err.message);
            }
          }, 3000);
          activeGameWatchers.set(id, nativeWatcher);
          return;
        }

        gameSessionManager.finish('native-process-closed', { exitCode: code });
        resumeLauncher();
      });
    } catch (err) {
      console.error('Excepción al lanzar el juego:', err);
      resumeLauncher();
    }

    return { success: true, suspended: true };
  });
}

module.exports = { registerLibraryIpc };
