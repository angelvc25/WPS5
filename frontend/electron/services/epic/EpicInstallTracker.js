'use strict';

const fs = require('fs');
const path = require('path');

// Map de seguimiento de instalaciones activas: appName → tracker info
const epicInstallTrackers = new Map();

const MAX_POLL_DURATION_MS = 7200000; // 2 horas

/**
 * Calcula de forma recursiva el tamaño en bytes de una carpeta.
 * No lanza excepciones: errores individuales de archivo se silencian.
 */
function getFolderSizeBytes(folderPath) {
  let total = 0;
  try {
    const entries = fs.readdirSync(folderPath, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(folderPath, entry.name);
      if (entry.isDirectory()) {
        total += getFolderSizeBytes(full);
      } else {
        try { total += fs.statSync(full).size; } catch { /* noop */ }
      }
    }
  } catch { /* noop */ }
  return total;
}

/**
 * Lee el archivo .item del Manifests de Epic para el appName dado.
 * Devuelve null si no se encuentra o no se puede parsear.
 */
function readManifestItem(manifestsPath, appName) {
  try {
    if (!fs.existsSync(manifestsPath)) return null;
    const files = fs.readdirSync(manifestsPath);
    for (const file of files) {
      if (!file.endsWith('.item')) continue;
      try {
        const content = fs.readFileSync(path.join(manifestsPath, file), 'utf8');
        const data = JSON.parse(content);
        if (data.AppName === appName || data.appName === appName) {
          return data;
        }
      } catch { /* noop */ }
    }
  } catch { /* noop */ }
  return null;
}

/**
 * Inicia el seguimiento de una instalación de Epic Games.
 *
 * @param {string} appName       - El appName del juego que se está instalando
 * @param {string} title         - El título del juego (para las notificaciones)
 * @param {object} epicLocalService  - Instancia de EpicLocalService
 * @param {object} epicLibraryService - Instancia de EpicLibraryService
 * @param {object} mainWindow    - La ventana principal de Electron
 */
function startEpicInstallTracker(appName, title, epicLocalService, epicLibraryService, mainWindow) {
  // Cancelar cualquier tracker previo para el mismo appName
  if (epicInstallTrackers.has(appName)) {
    const existing = epicInstallTrackers.get(appName);
    clearInterval(existing.intervalId);
    clearTimeout(existing.timeoutId);
    epicInstallTrackers.delete(appName);
  }

  const startedAt = Date.now();

  const tracker = {
    appName,
    title,
    percent: 0,
    isComplete: false,
    installSize: 0,
    bytesDownloaded: 0,
    knownInstallSize: 0,
    intervalId: null,
    timeoutId: null,
    startedAt,
  };
  epicInstallTrackers.set(appName, tracker);

  function broadcast(data) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('epic-install-progress', data);
    }
  }

  function finish() {
    const t = epicInstallTrackers.get(appName);
    if (!t) return;
    clearInterval(t.intervalId);
    clearTimeout(t.timeoutId);
    epicInstallTrackers.delete(appName);

    // Emitir estado final
    broadcast({ appName, title, percent: 100, isComplete: true, installSize: t.installSize, bytesDownloaded: t.installSize });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('epic:install-completed', { appName });
    }

    // Re-sync de librería en fire-and-forget
    setTimeout(() => {
      epicLibraryService.syncLibrary('default', {}).catch((err) => {
        console.warn('[Epic] Auto-resync failed:', err.message);
      });
    }, 2000);
  }

  function poll() {
    try {
      // Paso 1: comprobar si ya aparece como instalado (sin bIsIncompleteInstall)
      const installed = epicLocalService.getInstalledGames();
      const foundInstalled = installed.find(
        (g) => g.appName === appName || g.AppName === appName
      );
      if (foundInstalled && foundInstalled.installLocation) {
        finish();
        return;
      }

      // Paso 2: leer manifest .item para progreso en curso
      const manifestsPath = epicLocalService.getManifestsPath();
      const manifestData = readManifestItem(manifestsPath, appName);

      if (!manifestData) {
        // Todavía no hay manifest — instalación no ha comenzado o ya terminó sin manifest visible
        // Verificar de nuevo en el próximo ciclo
        broadcast({ appName, title, percent: 0, isComplete: false, installSize: 0, bytesDownloaded: 0 });
        return;
      }

      const isIncomplete = manifestData.bIsIncompleteInstall === true;

      if (!isIncomplete) {
        // El manifest ya existe y no está marcado como incompleto → instalación terminada
        finish();
        return;
      }

      const installSize = Number(manifestData.InstallSize || 0);
      const installLocation = manifestData.InstallLocation || manifestData.installLocation || '';

      let bytesDownloaded = 0;
      if (installLocation) {
        bytesDownloaded = getFolderSizeBytes(installLocation);
      }

      // Keep the last known non-zero installSize so progress doesn't regress to 0
      if (installSize > 0) tracker.knownInstallSize = installSize;
      const effectiveInstallSize = tracker.knownInstallSize || 0;

      const percent = effectiveInstallSize > 0
        ? Math.min(99, Math.round((bytesDownloaded / effectiveInstallSize) * 100))
        : -1; // -1 = indeterminate (size not yet known)

      const t = epicInstallTrackers.get(appName);
      if (t) {
        t.installSize = installSize;
        t.bytesDownloaded = bytesDownloaded;
        t.percent = percent;
      }

      broadcast({ appName, title, percent, isComplete: false, installSize: effectiveInstallSize, bytesDownloaded });
    } catch (err) {
      console.warn('[EpicInstallTracker] Error en poll para', appName, err.message);
    }
  }

  tracker.intervalId = setInterval(poll, 5000);

  // Límite máximo de 2 horas
  tracker.timeoutId = setTimeout(() => {
    const t = epicInstallTrackers.get(appName);
    if (!t) return;
    clearInterval(t.intervalId);
    epicInstallTrackers.delete(appName);
    console.warn('[EpicInstallTracker] Tiempo máximo de seguimiento alcanzado para', appName);
  }, MAX_POLL_DURATION_MS);

  // Poll inmediato inicial
  poll();
}

/**
 * Devuelve un objeto serializable con todos los trackers activos, keyed by appName.
 */
function getEpicInstallTrackers() {
  const result = {};
  epicInstallTrackers.forEach((tracker, appName) => {
    result[appName] = {
      appName: tracker.appName,
      title: tracker.title,
      percent: tracker.percent,
      isComplete: tracker.isComplete,
      installSize: tracker.installSize,
      bytesDownloaded: tracker.bytesDownloaded,
    };
  });
  return result;
}

module.exports = { startEpicInstallTracker, getEpicInstallTrackers };
