'use strict';

const fs = require('fs');
const path = require('path');

function registerEmulationIpc(ctx) {
  const { ipcMain } = ctx;

  // ── Emulación: detectar ejecutable del emulador ───────────────────────
  ipcMain.handle('detect-emulator-exe', async (_event, exeNames) => {
    try {
      const names = new Set((Array.isArray(exeNames) ? exeNames : []).map((n) => String(n).toLowerCase()));
      if (names.size === 0 || process.platform !== 'win32') return null;

      const roots = [];
      const pushRoot = (p) => { try { if (p && fs.existsSync(p)) roots.push(p); } catch (_) { } };
      pushRoot(process.env['ProgramFiles']);
      pushRoot(process.env['ProgramFiles(x86)']);
      if (process.env.LOCALAPPDATA) pushRoot(path.join(process.env.LOCALAPPDATA, 'Programs'));
      if (process.env.APPDATA) pushRoot(process.env.APPDATA);
      if (process.env.USERPROFILE) {
        pushRoot(path.join(process.env.USERPROFILE, 'Emulators'));
        pushRoot(path.join(process.env.USERPROFILE, 'Documents', 'Emulators'));
        pushRoot(path.join(process.env.USERPROFILE, 'Games'));
      }
      pushRoot('C:\\Emulators');
      pushRoot('D:\\Emulators');

      const SKIP_DIRS = new Set(['$recycle.bin', 'system volume information', 'windows', 'programdata']);
      const searchDir = (dir, depth) => {
        if (depth < 0) return null;
        let entries;
        try {
          entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch (_) {
          return null;
        }
        for (const entry of entries) {
          try {
            if (entry.isFile() && names.has(entry.name.toLowerCase())) {
              return path.join(dir, entry.name);
            }
          } catch (_) { }
        }
        for (const entry of entries) {
          try {
            if (entry.isDirectory() && !entry.name.startsWith('.') && !SKIP_DIRS.has(entry.name.toLowerCase())) {
              const hit = searchDir(path.join(dir, entry.name), depth - 1);
              if (hit) return hit;
            }
          } catch (_) { }
        }
        return null;
      };

      for (const root of roots) {
        const hit = searchDir(root, 4);
        if (hit) return hit;
      }
      return null;
    } catch (_) {
      return null;
    }
  });

  // ── Emulación: escanear carpeta de ROMs (recursivo) ───────────────────
  ipcMain.handle('scan-roms', async (_event, dir, extensions, specialFiles) => {
    const roms = [];
    try {
      if (!dir || !fs.existsSync(dir)) return { roms };
      const exts = new Set((Array.isArray(extensions) ? extensions : []).map((e) => String(e).toLowerCase()));
      const specials = new Set((Array.isArray(specialFiles) ? specialFiles : []).map((s) => String(s).toLowerCase()));
      const SKIP_DIRS = new Set(['$recycle.bin', 'system volume information']);

      const walk = (current, depth) => {
        if (depth < 0) return;
        let entries;
        try {
          entries = fs.readdirSync(current, { withFileTypes: true });
        } catch (_) {
          return;
        }
        for (const entry of entries) {
          try {
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) {
              if (!entry.name.startsWith('.') && !SKIP_DIRS.has(entry.name.toLowerCase())) {
                walk(full, depth - 1);
              }
            } else if (entry.isFile()) {
              const lowerName = entry.name.toLowerCase();
              const ext = path.extname(lowerName);
              let size = 0;
              try { size = fs.statSync(full).size || 0; } catch (_) { }
              if (exts.has(ext)) {
                roms.push({ name: entry.name, path: full, extension: ext, size });
              } else if (specials.has(lowerName)) {
                let title = entry.name;
                if (lowerName === 'eboot.bin') {
                  const usrdir = path.dirname(full);
                  const ps3game = path.dirname(usrdir);
                  const gameDir = path.dirname(ps3game);
                  if (path.basename(ps3game).toLowerCase() === 'ps3_game') {
                    title = path.basename(gameDir) || title;
                  }
                }
                roms.push({ name: title, path: full, extension: ext, size });
              }
            }
          } catch (_) { }
        }
      };

      walk(dir, 6);
    } catch (_) { }
    return { roms };
  });

  // ── Emulación: comprobar archivos de BIOS ─────────────────────────────
  ipcMain.handle('check-bios', async (_event, dir, patterns) => {
    const files = [];
    try {
      if (!dir || !fs.existsSync(dir)) return { found: false, files };
      const pats = (Array.isArray(patterns) ? patterns : []).map((p) => String(p).toLowerCase());
      if (pats.length === 0) return { found: true, files };

      const walk = (current, depth) => {
        if (depth < 0) return;
        let entries;
        try {
          entries = fs.readdirSync(current, { withFileTypes: true });
        } catch (_) {
          return;
        }
        for (const entry of entries) {
          try {
            const full = path.join(current, entry.name);
            if (entry.isDirectory()) {
              if (!entry.name.startsWith('.')) walk(full, depth - 1);
            } else if (entry.isFile() && pats.some((p) => entry.name.toLowerCase().includes(p))) {
              files.push(entry.name);
            }
          } catch (_) { }
        }
      };

      walk(dir, 2);
    } catch (_) { }
    return { found: files.length > 0, files };
  });

  // ── Logros y Trofeos (Steam externo, PC, RPCS3, RetroAchievements) ───
  const achievementReader = require('../achievementReader.js');
  const retroAchievements = require('../retroAchievements.js');

  ipcMain.handle('get-external-achievements', async (_event, appId, steamApiKey, lang) => {
    try {
      const result = await achievementReader.scanExternalAchievements(appId, steamApiKey, lang || 'english');
      return { success: true, data: result };
    } catch (err) {
      console.error('[IPC:get-external-achievements]', err);
      return { success: false, data: null, error: err.message };
    }
  });

  ipcMain.handle('get-pc-game-achievements', async (_event, exePath, steamApiKey, lang) => {
    try {
      const result = await achievementReader.scanPcGameAchievements(exePath, steamApiKey, lang || 'english');
      return { success: true, data: result };
    } catch (err) {
      console.error('[IPC:get-pc-game-achievements]', err);
      return { success: false, data: null, error: err.message };
    }
  });

  ipcMain.handle('resolve-rpcs3-lnk-trophies', async (_event, lnkPath, rpcs3Dir) => {
    try {
      const result = await achievementReader.resolveRpcs3GameFromLnk(lnkPath, rpcs3Dir);
      return { success: true, data: result };
    } catch (err) {
      console.error('[IPC:resolve-rpcs3-lnk-trophies]', err);
      return { success: false, data: null, error: err.message };
    }
  });

  ipcMain.handle('resolve-rpcs3-rom-trophies', async (_event, romPath, rpcs3Dir, titleHint) => {
    try {
      const result = await achievementReader.resolveRpcs3GameFromRom(romPath, rpcs3Dir, titleHint);
      return { success: true, data: result };
    } catch (err) {
      console.error('[IPC:resolve-rpcs3-rom-trophies]', err);
      return { success: false, data: null, error: err.message };
    }
  });

  ipcMain.handle('get-retro-achievements', async (_event, opts, ...restArgs) => {
    try {
      let gameTitle, platform, username, apiKey, consoleId;
      if (opts && typeof opts === 'object' && !Array.isArray(opts)) {
        ({ gameTitle, username, apiKey, consoleId } = opts);
        platform = null;
      } else {
        [gameTitle, platform, username, apiKey] = [opts, ...restArgs];
      }
      const result = await retroAchievements.fetchRetroAchievements(
        gameTitle,
        platform,
        username,
        apiKey,
        consoleId
      );
      return { success: true, data: result };
    } catch (err) {
      console.error('[IPC:get-retro-achievements]', err);
      return { success: false, data: null, error: err.message };
    }
  });

  ipcMain.handle('get-rpcs3-trophies', async (_event, rpcs3Dir, npCommId) => {
    try {
      const result = await achievementReader.scanRpcs3Trophies(rpcs3Dir, npCommId);
      return { success: true, data: result };
    } catch (err) {
      console.error('[IPC:get-rpcs3-trophies]', err);
      return { success: false, data: null, error: err.message };
    }
  });
}

module.exports = { registerEmulationIpc };
