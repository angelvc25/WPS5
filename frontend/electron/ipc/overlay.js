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
    resumeBackgroundTasksAfterGame,
    notifyGameBackgrounded,
    suspendLauncherForGame,
    focusGameWindow,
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
      installDir: info.installDir,
      source: info.source,
    };
  });

  ipcMain.handle('close-current-game', async (_event, installDirArg) => {
    const info = state.activeGameInfo;
    if (!info) return { success: false, error: 'No hay juego activo' };
    gameSessionManager.markClosing();
    let ok = false;
    if (info.nativePid) {
      ok = await killProcessTree(info.nativePid);
    } else {
      const dir = installDirArg || info.installDir;
      ok = await killProcessesUnderDir(dir);
    }
    return { success: ok };
  });

  ipcMain.handle('return-to-home', async () => {
    if (!gameSessionManager.hasActiveSession() || !state.activeGameInfo) {
      return { success: false, error: 'no-active-session' };
    }
    hideOverlayWindow();
    state.gameBackgrounded = true;
    hideTrayIcon();

    try { state.mainWindow.webContents.setBackgroundThrottling(false); } catch (_) { }
    try { state.mainWindow.webContents.send('launcher-suspended', false); } catch (_) { }
    resumeBackgroundTasksAfterGame();
    notifyGameBackgrounded(true);

    const forceFocusLauncher = () => {
      const mainWindow = state.mainWindow;
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.show();
      if (process.platform === 'win32') {
        mainWindow.setAlwaysOnTop(true);
        mainWindow.setAlwaysOnTop(false);
      }
      mainWindow.focus();
      console.log('[Return-to-Home] Enfoque de launcher forzado');
    };

    forceFocusLauncher();
    setTimeout(forceFocusLauncher, 150);
    setTimeout(forceFocusLauncher, 400);
    setTimeout(forceFocusLauncher, 800);
    setTimeout(forceFocusLauncher, 1500);
    setTimeout(forceFocusLauncher, 2500);

    return { success: true };
  });

  ipcMain.handle('resume-game', async () => {
    if (!gameSessionManager.hasActiveSession() || !state.activeGameInfo) {
      state.gameBackgrounded = false;
      return { success: false, error: 'no-active-session' };
    }
    state.gameBackgrounded = false;
    notifyGameBackgrounded(false);
    suspendLauncherForGame('reanudar juego');
    setTimeout(focusGameWindow, 150);
    return { success: true };
  });

  ipcMain.handle('hide-overlay', async () => {
    hideOverlayWindow();
    state.gameBackgrounded = false;
    if (state.activeGameInfo) {
      focusGameWindow();
    }
    return { success: true };
  });

  ipcMain.handle('toggle-overlay', async () => {
    toggleOverlay();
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
      if (typeof settings.enabled === 'boolean') {
        state.overlayEnabled = settings.enabled;
        if (!state.overlayEnabled) {
          hideOverlayWindow();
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
      }
      if (settings.combo) {
        state.overlayCombo = settings.combo;
        if (state.overlayEnabled) {
          startGamepadOverlayListener();
        }
      }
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
