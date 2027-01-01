'use strict';

const { spawn } = require('child_process');

function registerOverlayIpc(ctx) {
  const {
    app,
    ipcMain,
    state,
    gameSessionManager,
    trophyPollerMap,
    killProcessTree,
    killProcessesUnderDir,
    hideOverlayWindow,
    hideTrayIcon,
    returnHome,
    dismissOverlay,
    syncOverlayPause,
    toggleOverlay,
    enqueueTrophyNotification,
    startTrophyPoller,
    disableOverlayHotkey,
    stopGamepadOverlayListener,
    restoreMainWindow,
    enableOverlayHotkey,
    startGamepadOverlayListener,
    resolveXinputWatcherPath,
  } = ctx;

  ipcMain.handle('get-active-game-session', async () => gameSessionManager.getActiveSession());

  ipcMain.handle('get-active-game-info', async () => {
    const info = state.activeGameInfo;
    if (!info) return null;
    return {
      id: info.id,
      title: info.title,
      image: info.image,
      backdrop: info.backdrop,
      steamCover: info.source === 'steam' && /^\d+$/.test(info.appId)
        ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${info.appId}/library_600x900.jpg`
        : null,
      installDir: info.installDir,
      source: info.source,
      ...info.trophyGame,
      ...(info.source === 'steam' && info.appId ? { path: `steam://rungameid/${info.appId}` } : {}),
      pauseOnOverlay: !!info.pauseOnOverlay,
    };
  });

  ipcMain.handle('close-current-game', async (_event, installDirArg) => {
    const info = state.activeGameInfo;
    if (!info) return { success: false, error: 'No hay juego activo' };
    gameSessionManager.markClosing();
    syncOverlayPause();
    let ok = false;
    if (info.nativePid) {
      ok = await killProcessTree(info.nativePid);
    } else {
      const dir = installDirArg || info.installDir;
      ok = await killProcessesUnderDir(dir);
    }
    if (!ok && state.activeGameInfo === info) {
      gameSessionManager.markRunning();
      syncOverlayPause();
    }
    return { success: ok };
  });

  ipcMain.handle('return-to-home', async () => {
    returnHome();
    return { success: true };
  });

  ipcMain.handle('resume-game', async () => {
    if (!state.activeGameInfo || gameSessionManager.getActiveSession()?.status !== 'running') {
      return { success: false, error: 'no-active-session' };
    }
    dismissOverlay(true);
    return { success: true };
  });

  ipcMain.handle('set-overlay-pause', (event, enabled) => {
    if (!state.activeGameInfo || event.sender !== state.overlayWindow?.webContents) return false;
    state.activeGameInfo.pauseOnOverlay = enabled === true;
    syncOverlayPause();
    return state.activeGameInfo.pauseOnOverlay;
  });

  ipcMain.handle('hide-overlay', async () => {
    dismissOverlay();
    return { success: true };
  });

  ipcMain.handle('toggle-overlay', async () => {
    toggleOverlay('renderer');
    return { success: true };
  });

  ipcMain.handle('show-trophy-notification', async (_event, achievement, gameInfo) => {
    try {
      enqueueTrophyNotification(achievement, gameInfo || {});
      return { success: true };
    } catch (err) {
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('set-active-steam-credentials', async (_event, creds) => {
    if (creds && creds.steamId && creds.apiKey) {
      state.activeSteamCreds = creds;
      const info = state.activeGameInfo;
      if (info) {
        const numericAppId = typeof info.appId === 'string'
          ? parseInt(info.appId, 10)
          : info.appId;
        if (Number.isFinite(numericAppId) && numericAppId > 0 && !trophyPollerMap.has(info.id)) {
          startTrophyPoller(info.id, numericAppId, creds.apiKey, creds.steamId, {
            id: info.id,
            title: info.title,
            image: info.image,
          });
        }
      }
    }
    return { success: true };
  });

  ipcMain.handle('show-main-window-to-switch-game', async () => {
    hideOverlayWindow();
    state.gameBackgrounded = false;
    const info = state.activeGameInfo;
    if (info) {
      gameSessionManager.markClosing();
      if (info.nativePid) {
        await killProcessTree(info.nativePid);
      } else if (info.installDir) {
        await killProcessesUnderDir(info.installDir);
      }
    }
    hideTrayIcon();
    disableOverlayHotkey();
    stopGamepadOverlayListener();
    restoreMainWindow();
    return { success: true };
  });

  ipcMain.handle('quit-to-desktop', async () => {
    app.quit();
  });

  ipcMain.handle('set-overlay-settings', async (_event, settings) => {
    if (settings) {
      if (settings.combo) state.overlayCombo = settings.combo;
      if (typeof settings.enabled === 'boolean') {
        state.overlayEnabled = settings.enabled;
        if (!state.overlayEnabled) {
          dismissOverlay();
          if (state.overlayWindow && !state.overlayWindow.isDestroyed()) {
            try { state.overlayWindow.destroy(); } catch (_) { }
            state.overlayWindow = null;
          }
          disableOverlayHotkey();
          stopGamepadOverlayListener();
        } else {
          enableOverlayHotkey();
          startGamepadOverlayListener();
        }
      } else if (settings.combo && state.overlayEnabled) startGamepadOverlayListener();
    }
    return { success: true, enabled: state.overlayEnabled, combo: state.overlayCombo };
  });

  ipcMain.handle('get-overlay-settings', async () => ({
    enabled: state.overlayEnabled,
    combo: state.overlayCombo,
  }));

  ipcMain.handle('capture-overlay-combo', async () => {
    if (process.platform !== 'win32') return { success: false, error: 'only-windows' };
    const xinputExe = resolveXinputWatcherPath();
    if (!xinputExe) return { success: false, error: 'exe-not-found' };

    return new Promise((resolve) => {
      let captureChild = null;
      let settled = false;
      const finish = (result) => {
        if (settled) return;
        settled = true;
        try { if (captureChild) captureChild.kill(); } catch (_) { }
        resolve(result);
      };

      const safetyTimer = setTimeout(() => {
        finish({ success: false, error: 'timeout' });
      }, 18000);

      try {
        captureChild = spawn(xinputExe, ['--capture'], {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });

        let buffer = '';
        captureChild.stdout.on('data', (data) => {
          buffer += data.toString();
          const lines = buffer.split('\n');
          buffer = lines.pop();
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            if (line.startsWith('COMBO:')) {
              const indices = line.substring(6);
              clearTimeout(safetyTimer);
              finish({ success: true, combo: 'RAW:' + indices });
            } else if (line === 'TIMEOUT') {
              clearTimeout(safetyTimer);
              finish({ success: false, error: 'timeout' });
            } else if (line === 'DONE') {
              clearTimeout(safetyTimer);
            }
          }
        });

        captureChild.on('error', (err) => {
          clearTimeout(safetyTimer);
          finish({ success: false, error: err.message });
        });

        captureChild.on('exit', () => {
          clearTimeout(safetyTimer);
          if (!settled) finish({ success: false, error: 'process-exited' });
        });
      } catch (err) {
        clearTimeout(safetyTimer);
        finish({ success: false, error: err.message });
      }
    });
  });

  ipcMain.handle('set-launcher-play-behavior', async (_event, behavior) => {
    if (behavior === 'hide' || behavior === 'minimize' || behavior === 'background') {
      state.launcherPlayBehavior = behavior;
    }
    return { success: true, behavior: state.launcherPlayBehavior };
  });

  ipcMain.handle('get-launcher-play-behavior', async () => ({
    behavior: state.launcherPlayBehavior,
  }));
}

module.exports = { registerOverlayIpc };
