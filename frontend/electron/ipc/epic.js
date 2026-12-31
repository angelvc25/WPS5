'use strict';

const { EPIC_ERROR_CODES, serializeEpicError } = require('../services/epic/epicErrors');
const { getEpicInstallTrackers } = require('../services/epic/EpicInstallTracker');

function validateUserId(rawUserId) {
  if (rawUserId === undefined || rawUserId === null || rawUserId === '') return 'default';
  if (typeof rawUserId !== 'string' && typeof rawUserId !== 'number') return null;
  const clean = String(rawUserId).trim();
  if (!clean || clean.length > 64) return null;
  return clean;
}

function validateSettingsPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return null;
  const allowedKeys = new Set([
    'importInstalledGames',
    'importUninstalledGames',
    'autoSyncOnStartup',
    'updateMetadata',
    'detectLocalInstalls',
    'importEAGames',
    'importUbisoftGames',
  ]);
  const sanitized = {};
  for (const [key, val] of Object.entries(patch)) {
    if (!allowedKeys.has(key)) continue;
    if (typeof val !== 'boolean') return null;
    sanitized[key] = val;
  }
  return sanitized;
}

function registerEpicIpc(ctx) {
  const {
    ipcMain,
    epicAccountService,
    epicLibraryService,
    epicLocalService,
  } = ctx;

  ipcMain.handle('epic:get-account-status', async (_event, payload) => {
    try {
      const userId = validateUserId(payload?.userId ?? payload);
      if (!userId) {
        return {
          success: false,
          connected: false,
          error: { code: EPIC_ERROR_CODES.INVALID_INPUT, message: 'ID de usuario invalido.' },
        };
      }
      const status = await epicAccountService.verifyAccount(userId);
      const settings = epicLibraryService.getSettings(userId);
      const syncStatus = epicLibraryService.getSyncStatus(userId);
      return {
        success: true,
        connected: status.connected,
        offline: Boolean(status.offline),
        accountId: status.accountId,
        displayName: status.displayName,
        lastSyncedAt: settings.lastSyncedAt || syncStatus.lastSyncedAt || null,
        error: status.error || null,
      };
    } catch (err) {
      return {
        success: false,
        connected: false,
        error: serializeEpicError(err),
      };
    }
  });

  ipcMain.handle('epic:login', async (_event, payload) => {
    try {
      const userId = validateUserId(payload?.userId ?? payload);
      if (!userId) {
        return {
          success: false,
          error: { code: EPIC_ERROR_CODES.INVALID_INPUT, message: 'ID de usuario invalido.' },
        };
      }
      const result = await epicAccountService.loginInteractive(userId);
      return {
        success: true,
        connected: true,
        accountId: result.accountId,
        displayName: result.displayName,
      };
    } catch (err) {
      const serialized = serializeEpicError(err);
      console.warn('[EpicIPC] Error en epic:login:', serialized.code, serialized.message);
      return {
        success: false,
        connected: false,
        error: serialized,
      };
    }
  });

  ipcMain.handle('epic:logout', async (_event, payload) => {
    try {
      const userId = validateUserId(payload?.userId ?? payload);
      if (!userId) {
        return {
          success: false,
          error: { code: EPIC_ERROR_CODES.INVALID_INPUT, message: 'ID de usuario invalido.' },
        };
      }
      await epicAccountService.logout(userId);
      epicLibraryService.setSyncStatus(userId, {
        syncing: false,
        phase: 'idle',
        error: null,
      });
      return { success: true, connected: false };
    } catch (err) {
      return {
        success: false,
        error: serializeEpicError(err),
      };
    }
  });

  ipcMain.handle('epic:sync-library', async (_event, payload) => {
    try {
      const userId = validateUserId(payload?.userId ?? payload);
      if (!userId) {
        return {
          success: false,
          error: { code: EPIC_ERROR_CODES.INVALID_INPUT, message: 'ID de usuario invalido.' },
        };
      }
      const options = payload && typeof payload === 'object' && payload.options
        ? validateSettingsPatch(payload.options) || {}
        : {};
      return await epicLibraryService.syncLibrary(userId, options);
    } catch (err) {
      return {
        success: false,
        error: serializeEpicError(err),
      };
    }
  });

  ipcMain.handle('epic:get-sync-status', async (_event, payload) => {
    try {
      const userId = validateUserId(payload?.userId ?? payload);
      if (!userId) {
        return {
          success: false,
          error: { code: EPIC_ERROR_CODES.INVALID_INPUT, message: 'ID de usuario invalido.' },
        };
      }
      return {
        success: true,
        status: epicLibraryService.getSyncStatus(userId),
      };
    } catch (err) {
      return {
        success: false,
        error: serializeEpicError(err),
      };
    }
  });

  ipcMain.handle('epic:get-library-settings', async (_event, payload) => {
    try {
      const userId = validateUserId(payload?.userId ?? payload);
      if (!userId) {
        return {
          success: false,
          error: { code: EPIC_ERROR_CODES.INVALID_INPUT, message: 'ID de usuario invalido.' },
        };
      }
      return {
        success: true,
        launcherInstalled: epicLocalService.isLauncherInstalled(),
        settings: epicLibraryService.getSettings(userId),
      };
    } catch (err) {
      return {
        success: false,
        error: serializeEpicError(err),
      };
    }
  });

  ipcMain.handle('epic:update-library-settings', async (_event, payload) => {
    try {
      const userId = validateUserId(payload?.userId);
      const patch = validateSettingsPatch(payload?.settings ?? payload);
      if (!userId || !patch) {
        return {
          success: false,
          error: { code: EPIC_ERROR_CODES.INVALID_INPUT, message: 'Parametros de configuracion invalidos.' },
        };
      }
      const settings = epicLibraryService.updateSettings(userId, patch);
      return {
        success: true,
        settings,
      };
    } catch (err) {
      return {
        success: false,
        error: serializeEpicError(err),
      };
    }
  });

  ipcMain.handle('epic:get-stored-games', async () => {
    try {
      return {
        success: true,
        games: epicLibraryService.getStoredEpicGames(),
      };
    } catch (err) {
      return {
        success: false,
        games: [],
        error: serializeEpicError(err),
      };
    }
  });

  ipcMain.handle('get-epic-install-progress', () => {
    return getEpicInstallTrackers(epicLocalService, ctx.state?.mainWindow);
  });
}

module.exports = { registerEpicIpc };
