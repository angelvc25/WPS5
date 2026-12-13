const { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, nativeImage, screen, Tray, Menu, globalShortcut, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

// Nombre visible: WPS5. La carpeta de datos se mantiene en AppData\FifhtStation
// (y se reutiliza cualquier carpeta anterior de FifthStation) para no perder
// perfiles, juegos ni configuración al cambiar el productName.
app.setName('WPS5');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.fifthstationui.app');
}
(function pinUserDataDir() {
  const appData = app.getPath('appData');
  const preferred = path.join(appData, 'FifhtStation');
  const legacyCandidates = [
    preferred,
    path.join(appData, 'FifthStation UI'),
    path.join(appData, 'FifthStationUI'),
    path.join(appData, 'FifthStation'),
  ];
  const existing = legacyCandidates.find((dir) => {
    try {
      return fs.existsSync(dir);
    } catch {
      return false;
    }
  });
  app.setPath('userData', existing || preferred);
})();

const crypto = require('crypto');
const { exec, execSync, spawn, fork } = require('child_process');
const { pathToFileURL } = require('url');
const http = require('http');
const GameSessionManager = require('./services/GameSessionManager');
const gameSessionManager = new GameSessionManager();
const achievementNotifierService = require('./services/achievementNotifierService.js');
const { EpicLocalService } = require('./services/epic/EpicLocalService');
const { EpicAccountService } = require('./services/epic/EpicAccountService');
const { EpicCatalogService } = require('./services/epic/EpicCatalogService');
const { EpicLibraryService } = require('./services/epic/EpicLibraryService');
const { registerAllIpcHandlers } = require('./ipc');

// Desactivar advertencias de seguridad de Electron en consola de desarrollo
// (webSecurity se desactiva deliberadamente para permitir la carga de assets locales y de emuladores)
process.env['ELECTRON_DISABLE_SECURITY_WARNINGS'] = 'true';

const distPath = app.isPackaged
  ? path.join(process.resourcesPath, 'dist')
  : path.join(__dirname, '../dist');

// ── Servidor HTTP local para la build de producción ──────────────────────
// Antes usábamos electron-serve, que sirve los archivos bajo un esquema
// custom (app://-) en vez de http(s). Eso funcionaba bien para la app en
// general, pero desde el cambio de política de YouTube de fines de 2025,
// el embed de YouTube (usado para los trailers de IGDB) exige que el
// frame que lo aloja tenga un origen http(s) real; con app://- YouTube no
// puede validarlo y devuelve "Error 153: Video player configuration
// error", sin importar los parámetros que le pasemos en la URL del embed.
// La solución es servir el build empaquetado desde http://127.0.0.1 igual
// que en desarrollo (que carga http://localhost:8081 y ahí SÍ funciona),
// usando un servidor estático mínimo con el módulo 'http' nativo.
const LOCAL_SERVER_MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

let localServerPort = null;

function createLocalStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const parsedUrl = new URL(req.url, 'http://localhost');
        const decodedPath = decodeURIComponent(parsedUrl.pathname);
        let filePath = path.normalize(path.join(rootDir, decodedPath));

        // Evitar path traversal fuera de la carpeta servida
        if (!filePath.startsWith(path.normalize(rootDir))) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        const serveFile = (targetPath, fileStats) => {
          const ext = path.extname(targetPath).toLowerCase();
          const contentType = LOCAL_SERVER_MIME_TYPES[ext] || 'application/octet-stream';
          const range = req.headers.range;

          // Headers de caché: assets con hash y fuentes son inmutables
          const isImmutableAsset = decodedPath.startsWith('/assets/') || decodedPath.startsWith('/_expo/');
          const cacheControl = isImmutableAsset
            ? 'public, max-age=31536000, immutable'
            : 'no-cache';

          // Soporte de Range Requests para videos / audio y streaming de memoria
          if (range) {
            const parts = range.replace(/bytes=/, '').split('-');
            const start = parseInt(parts[0], 10);
            const end = parts[1] ? parseInt(parts[1], 10) : fileStats.size - 1;

            if (isNaN(start) || start >= fileStats.size || (parts[1] && end >= fileStats.size) || start > end) {
              res.writeHead(416, { 'Content-Range': `bytes */${fileStats.size}` });
              res.end();
              return;
            }

            const chunkSize = (end - start) + 1;
            const fileStream = fs.createReadStream(targetPath, { start, end });
            res.writeHead(206, {
              'Content-Range': `bytes ${start}-${end}/${fileStats.size}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': chunkSize,
              'Content-Type': contentType,
              'Cache-Control': cacheControl,
            });
            fileStream.pipe(res);
            fileStream.on('error', () => {
              if (!res.headersSent) res.writeHead(500);
              res.end();
            });
          } else {
            res.writeHead(200, {
              'Content-Length': fileStats.size,
              'Content-Type': contentType,
              'Accept-Ranges': 'bytes',
              'Cache-Control': cacheControl,
            });
            const fileStream = fs.createReadStream(targetPath);
            fileStream.pipe(res);
            fileStream.on('error', () => {
              if (!res.headersSent) res.writeHead(500);
              res.end();
            });
          }
        };

        fs.stat(filePath, (err, stats) => {
          if (err || !stats.isFile()) {
            // SPA fallback: cualquier ruta no encontrada -> index.html
            const fallbackPath = path.join(rootDir, 'index.html');
            fs.stat(fallbackPath, (fallbackErr, fallbackStats) => {
              if (fallbackErr || !fallbackStats.isFile()) {
                res.writeHead(404);
                res.end('Not found');
                return;
              }
              serveFile(fallbackPath, fallbackStats);
            });
            return;
          }

          serveFile(filePath, stats);
        });
      } catch (err) {
        console.error('[LocalServer] Error sirviendo', req.url, err);
        res.writeHead(500);
        res.end('Internal error');
      }
    });

    server.on('error', reject);

    // Puerto fijo (más predecible para logs/depuración); si algún día
    // choca con otro proceso, se puede cambiar a 0 para que el SO asigne
    // uno libre automáticamente.
    const PREFERRED_PORT = 47821;
    server.listen(PREFERRED_PORT, '127.0.0.1', () => {
      resolve(server.address().port);
    });
  });
}

// Reemplaza al loadURL que antes devolvía electron-serve: navega a la copia
// servida por http local del dist de producción.
function loadURL(win) {
  if (!localServerPort) {
    // Fallback de emergencia: si el servidor local no pudo iniciar, al
    // menos que la app cargue (los embeds de YouTube fallarán con
    // Error 153 en este modo, pero el resto de la app sigue funcionando).
    console.error('[LocalServer] Servidor local no disponible, usando file:// como respaldo');
    win.loadURL(pathToFileURL(path.join(distPath, 'index.html')).toString());
    return;
  }
  win.loadURL(`http://127.0.0.1:${localServerPort}/`);
}

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: 'local-file', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }
]);

// Por defecto Chromium bloquea el autoplay de <video> con sonido si no hubo
// gesto del usuario. El splash de arranque (video de boot con audio) se
// reproduce apenas abre el launcher, sin ninguna interacción previa, así
// que sin este switch el navegador simplemente lo silenciaría.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

// ── Aceleración por hardware (GPU) ─────────────────────────────────────────
// Electron ya usa la GPU por defecto (compositing, rasterización OOP, canvas 2D
// y decodificación de video por D3D11 en Windows). Aquí solo se dejan los
// switches que realmente cambian algo para un launcher fullscreen:

// 1) Ignorar la blocklist de GPU: Chromium desactiva la aceleración en drivers
//    que considera problemáticos. En una PC gaming preferimos forzar la GPU.
app.commandLine.appendSwitch('ignore-gpu-blocklist');

// 2) Rasterización en GPU para las animaciones CSS (transform, opacity, blur).
app.commandLine.appendSwitch('enable-gpu-rasterization');

// 3) Zero-copy: los tiles rasterizados llegan al compositor sin copias CPU→GPU.
app.commandLine.appendSwitch('enable-zero-copy');

// 4) Backend gráfico en Windows: ANGLE sobre Direct3D 11, explícito.
if (process.platform === 'win32') {
  app.commandLine.appendSwitch('use-angle', 'd3d11');
}

// 5) Optimizaciones de memoria y V8 Heap:
// Aumentar max-old-space-size a 1024MB para soportar interfaces con muchas imágenes y evitar caídas por OOM
app.commandLine.appendSwitch('js-flags', '--max-old-space-size=1024 --expose-gc');

// 6) Limitar tamaño de caché en disco y multimedia de Chromium para evitar fugas de memoria
app.commandLine.appendSwitch('disk-cache-size', '67108864'); // 64 MB
app.commandLine.appendSwitch('media-cache-size', '33554432'); // 32 MB

// 7) Activar purga de scripts y suspensión de memoria en segundo plano
app.commandLine.appendSwitch('enable-features', 'CleanScriptCaches,PurgeAndSuspendMemory');

// ── Frecuencia de refresco del display (alto refresco: 120/144/165/240 Hz) ──
// Chromium limita el frame rate del renderer a la frecuencia de refresco del
// monitor. Con un panel de 165 Hz eso significa 165 fps (medido en esta
// maquina: 165 fps con y sin el switch, con la ventana en el monitor de
// 165 Hz y en el de 60 Hz).
//
// El switch 'disable-frame-rate-limit' elimina ese limite, pero NO sube lo
// que se ve (el panel no puede mostrar mas de 165 Hz) y si multiplica el
// consumo de CPU: en las mismas mediciones paso de ~3% a ~17%. Por eso NO
// se activa por defecto.
//
// Se deja disponible como opcion "Sin tope" para los setups en los que
// Chromium se queda enganchado a 60 Hz por un driver o una configuracion de
// multi-monitor: el contador de fps de Ajustes permite comprobarlo.
//
// La preferencia (Ajustes -> GPU & Performance) se persiste en
// userData/perf-settings.json y se lee ANTES de crear la ventana, porque los
// command-line switches solo surten efecto al arrancar el proceso.
const PERF_SETTINGS_PATH = path.join(app.getPath('userData'), 'perf-settings.json');

// 'auto' (por defecto) | 'on' | 'off'
let highRefreshMode = 'auto';

try {
  if (fs.existsSync(PERF_SETTINGS_PATH)) {
    const parsed = JSON.parse(fs.readFileSync(PERF_SETTINGS_PATH, 'utf8'));
    if (parsed && (parsed.highRefreshMode === 'on' || parsed.highRefreshMode === 'off')) {
      highRefreshMode = parsed.highRefreshMode;
    }
  }
} catch (err) {
  console.warn('[Perf] No se pudo leer perf-settings.json:', err.message);
}

if (highRefreshMode === 'on') {
  app.commandLine.appendSwitch('disable-frame-rate-limit');
  console.log('[Perf] Limite de frames de Chromium desactivado (modo: on)');
} else {
  console.log(`[Perf] El frame rate sigue la frecuencia del monitor (modo: ${highRefreshMode})`);
}

// Si el proceso GPU se cae, Chromium puede pasar a render por software sin
// avisar; este log permite detectarlo.
app.on('child-process-gone', (_event, details) => {
  if (details.type === 'GPU') {
    console.error('[GPU] El proceso GPU terminó:', details.reason, 'código', details.exitCode);
  }
});

console.log('[GPU] Switches de aceleración por hardware aplicados');

// ── Single-instance lock ──
// Evita instancias duplicadas del launcher. Esto es especialmente importante
// con front-ends tipo "Xbox Game Bar replacement" (ej. Omniconsola): al
// minimizar la ventana para lanzar un juego, algunas de estas herramientas
// pueden creer que el launcher se cerró (porque deja de detectar una ventana
// "visible" del proceso) e intentar relanzarlo. Sin este lock, Electron
// permitiría que naciera un segundo proceso completo con su propia ventana,
// resultando en el launcher duplicado que se ve al volver del juego.
// Con el lock, ese segundo intento de arranque simplemente muere y en su
// lugar se restaura/enfoca la ventana original ya existente.
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
}

const dbPath = path.join(app.getPath('userData'), 'database.json');

// Base URL del Worker en Cloudflare donde residen de forma segura las API Keys (IGDB, SteamGridDB)
const WORKER_API_BASE = 'https://wps5-api.wps5-api.workers.dev';
let mainWindow = null;
let webMediaWindow = null;
let toastOverlayWindow = null;
let toastOverlayTimer = null;

let activeSteamCreds = null; // { steamId, apiKey }

// ── Pollers de logros en juego: id -> { intervalId, lastUnlocked, ... } ───────
const trophyPollerMap = new Map();
let backendProcess = null;
let mediaSessionsUnsubscribe = null;
let mediaSessionsPollTimer = null;
let downloadParseInterval = null;
let wps5WebMediaHint = null;
let windowsMediaSessionsModule = null;
let trayIcon = null;
let overlayWindow = null; // ventana transparente del overlay
let overlayHotkeyRegistered = false;
let overlayEnabled = true;
let overlayCombo = 'SELECT_START';
// Comportamiento del launcher al lanzar un juego:
// 'hide'       -> ocultar ventana y mostrar icono en la bandeja (comportamiento actual/por defecto)
// 'minimize'   -> minimizar la ventana a la barra de tareas
// 'background' -> dejar la ventana abierta tal cual, sin ocultar ni minimizar
let launcherPlayBehavior = 'hide';
let activeGameInfo = null; // { id, title, image, installDir, appId, source, nativePid }
// true cuando el juego sigue corriendo pero el usuario está en el Home de WPS5
let gameBackgrounded = false;
// En Windows, 'F12' está reservado por el sistema/depurador para RegisterHotKey.
// Usamos F10 como atajo principal y combinaciones adicionales como alternativa:
const OVERLAY_HOTKEYS = ['F10', 'Alt+F12'];
let activeHidDevice = null;
let hidCheckInterval = null;
let xinputWatcherChild = null;
let lastGamepadToggleTime = 0;
const activeGameWatchers = new Map(); // id -> intervalId (vigilancia de juegos lanzados por protocolo, ej. steam://)

const WINDOWS_MEDIA_SESSIONS_PATH = path.join(__dirname, '..', 'node_modules', 'windows-media-sessions');

// Si la aplicación está empaquetada, redirigimos el backend ejecutable al directorio unpacked de ASAR
if (app.isPackaged && process.platform === 'win32') {
  const backendPath = path.join(
    __dirname.replace('app.asar', 'app.asar.unpacked'),
    '..',
    'node_modules',
    'windows-media-sessions',
    'bin',
    'win-x64',
    'windows-media-sessions-backend.exe'
  );
  process.env.WINDOWS_MEDIA_SESSIONS_BACKEND = backendPath;
}

function getWindowsMediaSessionsModule() {
  if (windowsMediaSessionsModule) return windowsMediaSessionsModule;

  const candidates = [
    WINDOWS_MEDIA_SESSIONS_PATH,
    'windows-media-sessions',
  ];

  for (const candidate of candidates) {
    try {
      windowsMediaSessionsModule = require(candidate);
      return windowsMediaSessionsModule;
    } catch (_) {
      // try next candidate
    }
  }

  return null;
}

let winMediaControlModulePromise = null;

function resolveWinMediaControlImportUrl() {
  if (!app.isPackaged) return 'win-media-control';

  const candidates = [
    path.join(process.resourcesPath, 'app.asar.unpacked', 'node_modules', 'win-media-control', 'index.js'),
    path.join(__dirname.replace('app.asar', 'app.asar.unpacked'), '..', 'node_modules', 'win-media-control', 'index.js'),
  ];

  for (const modulePath of candidates) {
    if (fs.existsSync(modulePath)) {
      console.log('[MediaControl] Cargando win-media-control desde:', modulePath);
      return pathToFileURL(modulePath).href;
    }
  }

  console.warn('[MediaControl] win-media-control/index.js no encontrado en rutas unpacked:', candidates);
  return 'win-media-control';
}

function getWinMediaControlModule() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  if (!winMediaControlModulePromise) {
    const importUrl = resolveWinMediaControlImportUrl();
    winMediaControlModulePromise = import(importUrl).catch((err) => {
      console.warn('[MediaControl] win-media-control no disponible:', err.message);
      winMediaControlModulePromise = null;
      return null;
    });
  }
  return winMediaControlModulePromise;
}

function resolveMediaControlApp(target) {
  if (!target || typeof target !== 'object') return undefined;

  const appName = String(target.appName || '').trim();
  if (appName) {
    const lower = appName.toLowerCase();
    if (lower.includes('chrome') || lower.includes('youtube')) return 'Chrome';
    if (lower.includes('spotify')) return 'Spotify';
    if (lower.includes('firefox')) return 'Firefox';
    if (lower.includes('edge')) return 'Edge';
    if (lower.includes('groove')) return 'Groove';
    return appName;
  }

  const aumid = String(target.sourceAppUserModelId || '').trim();
  return aumid || undefined;
}

async function sendMediaControlAction(action, target) {
  if (process.platform !== 'win32') return { success: false };

  const media = await getWinMediaControlModule();
  if (!media) return { success: false, error: 'win-media-control unavailable' };

  const fnByAction = {
    play_pause: media.togglePlayPause,
    next: media.next,
    prev: media.previous,
  };
  const fn = fnByAction[action];
  if (!fn) return { success: false, error: 'unknown action' };

  const app = resolveMediaControlApp(target);

  try {
    let result = app !== undefined ? await fn(app) : await fn();
    let ok = Array.isArray(result?.success) && result.success.length > 0;

    // Si el control por app falla, reintentar con la sesión activa del sistema
    if (!ok && app !== undefined) {
      console.warn('[MediaControl]', action, 'falló para app', app, '- reintentando sesión actual');
      result = await fn();
      ok = Array.isArray(result?.success) && result.success.length > 0;
    }

    if (!ok) {
      console.warn('[MediaControl]', action, 'failed', result?.failed || 'no success');
    } else {
      console.log('[MediaControl]', action, 'ok', result.success.join(', '));
    }
    setTimeout(broadcastMediaSessions, 350);
    return { success: ok, ...result };
  } catch (err) {
    console.warn('[MediaControl]', action, err.message);
    return { success: false, error: err.message };
  }
}

function isMediaBrowserName(name) {
  const lower = (name || '').toLowerCase();
  return (
    lower.includes('chrome')
    || lower.includes('edge')
    || lower.includes('firefox')
    || lower.includes('spotify')
    || lower.includes('groove')
    || lower.includes('youtube')
  );
}

function resolveAppRecordThumbnail(appRecord) {
  if (!appRecord?.image || typeof appRecord.image !== 'string') return undefined;
  if (/^https?:\/\//i.test(appRecord.image)) return appRecord.image;
  if (fs.existsSync(appRecord.image)) return toLocalFileUri(appRecord.image);
  return undefined;
}

function setWps5WebMediaHint(appRecord, url) {
  const title = appRecord?.title?.trim()
    || (isYouTubeUrl(url) ? 'YouTube' : 'Multimedia');
  const appLabel = isYouTubeUrl(url) ? 'YouTube' : (appRecord?.platform || title);

  wps5WebMediaHint = {
    id: 'wps5-web-media-hint',
    sourceAppUserModelId: 'wps5.web.launcher',
    sourceAppDisplayName: isYouTubeUrl(url) ? 'Google Chrome' : appLabel,
    title,
    artist: appLabel,
    thumbnail: resolveAppRecordThumbnail(appRecord),
    playbackStatus: 'playing',
    timeline: { positionMs: 0, durationMs: 0 },
    controls: {
      canPlay: true,
      canPause: true,
      canSkipNext: true,
      canSkipPrevious: true,
    },
    launchedAt: Date.now(),
  };

  broadcastMediaSessions();
}

function clearWps5WebMediaHintIfMatched(sessions) {
  if (!wps5WebMediaHint) return;

  const hasBrowserSession = sessions.some((session) => {
    const status = session.playbackStatus;
    const isActive = status === 'playing' || status === 'paused' || status === 'opened';
    return isActive && isMediaBrowserName(session.sourceAppDisplayName || session.sourceAppUserModelId);
  });

  if (hasBrowserSession) {
    wps5WebMediaHint = null;
  }
}

async function fetchMediaSessionsForRenderer() {
  let sessions = [];
  const mediaModule = getWindowsMediaSessionsModule();

  if (process.platform === 'win32' && mediaModule?.getAllSessions) {
    try {
      sessions = await mediaModule.getAllSessions();
      clearWps5WebMediaHintIfMatched(sessions);
    } catch (err) {
      console.warn('[MediaSessions] fetch:', err.message);
    }
  }

  if (wps5WebMediaHint) {
    const alreadyPresent = sessions.some((session) => session.id === wps5WebMediaHint.id);
    if (!alreadyPresent) {
      sessions = [wps5WebMediaHint, ...sessions];
    }
  }

  return sessions;
}

function broadcastMediaSessions() {
  fetchMediaSessionsForRenderer()
    .then((sessions) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('media-sessions-changed', sessions);
      }
    })
    .catch((err) => {
      console.warn('[MediaSessions] broadcast:', err.message);
    });
}

function startMediaSessionsBridge() {
  if (process.platform !== 'win32') return;

  const mediaModule = getWindowsMediaSessionsModule();
  if (!mediaModule) {
    console.warn(
      '[MediaSessions] Paquete no instalado. Ejecuta: npm install windows-media-sessions',
    );
    mediaSessionsPollTimer = setInterval(broadcastMediaSessions, 8000);
    return;
  }

  try {
    broadcastMediaSessions();
    if (mediaModule.onSessionsChanged) {
      mediaSessionsUnsubscribe = mediaModule.onSessionsChanged(() => {
        broadcastMediaSessions();
      });
      // Con evento nativo activo, solo dejamos un timer de respaldo espaciado (15s)
      mediaSessionsPollTimer = setInterval(broadcastMediaSessions, 15000);
    } else {
      mediaSessionsPollTimer = setInterval(broadcastMediaSessions, 6000);
    }
  } catch (err) {
    console.warn('[MediaSessions] No disponible:', err.message);
    mediaSessionsPollTimer = setInterval(broadcastMediaSessions, 8000);
  }
}

function stopMediaSessionsBridge() {
  if (mediaSessionsPollTimer) {
    clearInterval(mediaSessionsPollTimer);
    mediaSessionsPollTimer = null;
  }
  if (mediaSessionsUnsubscribe) {
    mediaSessionsUnsubscribe();
    mediaSessionsUnsubscribe = null;
  }

  const mediaModule = getWindowsMediaSessionsModule();
  if (mediaModule?.shutdown) {
    mediaModule.shutdown().catch(() => { });
  }
}

// ── Control de tareas y polling de fondo al suspender el launcher ─────────
function pauseBackgroundTasksForGame() {
  try {
    stopMediaSessionsBridge();
  } catch (err) {
    console.warn('[Suspend] Error deteniendo media sessions:', err?.message);
  }
  if (downloadParseInterval) {
    clearInterval(downloadParseInterval);
    downloadParseInterval = null;
  }
}

function resumeBackgroundTasksAfterGame() {
  try {
    startMediaSessionsBridge();
  } catch (err) {
    console.warn('[Resume] Error reanudando media sessions:', err?.message);
  }
  if (!downloadParseInterval) {
    downloadParseInterval = setInterval(() => {
      broadcastDownloadProgress();
    }, 4000);
  }
}

const THUMB_CACHE_DIR = path.join(app.getPath('userData'), 'thumbnail-cache');
// Ajusta calidad vs. rendimiento: más ancho = más nitidez en tiles grandes; quality 1-100
const THUMB_MAX_WIDTH = 640;
const THUMB_JPEG_QUALITY = 78;

function ensureThumbCacheDir() {
  if (!fs.existsSync(THUMB_CACHE_DIR)) {
    fs.mkdirSync(THUMB_CACHE_DIR, { recursive: true });
  }
}

function toLocalFileUri(filePath) {
  return `local-file:///${filePath.replace(/\\/g, '/')}`;
}

function getThumbCachePath(sourcePath, mtimeMs) {
  const hash = crypto.createHash('md5').update(`${sourcePath}|${mtimeMs}|${THUMB_MAX_WIDTH}`).digest('hex');
  return path.join(THUMB_CACHE_DIR, `${hash}.jpg`);
}

function getOrCreateThumbnail(sourcePath, mtimeMs) {
  ensureThumbCacheDir();
  const cachePath = getThumbCachePath(sourcePath, mtimeMs);
  if (fs.existsSync(cachePath)) {
    return toLocalFileUri(cachePath);
  }

  try {
    const img = nativeImage.createFromPath(sourcePath);
    if (img.isEmpty()) return null;

    const { width, height } = img.getSize();
    let thumb = img;
    if (width > THUMB_MAX_WIDTH) {
      const targetH = Math.max(1, Math.round(height * (THUMB_MAX_WIDTH / width)));
      thumb = img.resize({ width: THUMB_MAX_WIDTH, height: targetH, quality: 'best' });
    }

    fs.writeFileSync(cachePath, thumb.toJPEG(THUMB_JPEG_QUALITY));
    return toLocalFileUri(cachePath);
  } catch (error) {
    console.error('Error creating thumbnail:', sourcePath, error);
    return null;
  }
}

// ── Caché de Metadatos Persistente en Disco (IGDB, SteamGridDB, RAWG) ──────
const METADATA_CACHE_PATH = path.join(app.getPath('userData'), 'metadata-cache.json');
let metadataCache = {};

function loadMetadataCache() {
  try {
    if (fs.existsSync(METADATA_CACHE_PATH)) {
      metadataCache = JSON.parse(fs.readFileSync(METADATA_CACHE_PATH, 'utf8'));
    } else {
      metadataCache = {};
    }
  } catch (err) {
    console.warn('[MetadataCache] Error cargando caché:', err.message);
    metadataCache = {};
  }
}

let saveMetadataCacheTimer = null;
function persistMetadataCache() {
  if (saveMetadataCacheTimer) clearTimeout(saveMetadataCacheTimer);
  saveMetadataCacheTimer = setTimeout(() => {
    try {
      fs.writeFileSync(METADATA_CACHE_PATH, JSON.stringify(metadataCache, null, 2));
    } catch (err) {
      console.warn('[MetadataCache] Error guardando caché:', err.message);
    }
  }, 1000);
}

const METADATA_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 horas

function getFromMetadataCache(key) {
  if (!key) return null;
  const normalizedKey = key.trim().toLowerCase();
  const entry = metadataCache[normalizedKey];
  if (!entry) return null;
  if (Date.now() - (entry.timestamp || 0) > METADATA_CACHE_TTL_MS) {
    delete metadataCache[normalizedKey];
    return null;
  }
  return entry.data ?? null;
}

function saveToMetadataCache(key, data) {
  if (!key || !data) return;
  const normalizedKey = key.trim().toLowerCase();
  metadataCache[normalizedKey] = {
    timestamp: Date.now(),
    data,
  };
  persistMetadataCache();
}

// ── Gestor y Descargador Local de Arte de Juegos (Modo Offline) ───────────
const GAME_MEDIA_DIR = path.join(app.getPath('userData'), 'game-media');

function ensureGameMediaDir() {
  if (!fs.existsSync(GAME_MEDIA_DIR)) {
    fs.mkdirSync(GAME_MEDIA_DIR, { recursive: true });
  }
}

function getMediaExtension(url) {
  try {
    const parsed = new URL(url);
    const ext = path.extname(parsed.pathname).toLowerCase();
    if (ext && ['.jpg', '.jpeg', '.png', '.webp', '.svg', '.gif', '.ico', '.mp3', '.ogg', '.flac', '.wav', '.m4a'].includes(ext)) {
      return ext;
    }
  } catch (_) { }
  return '.jpg';
}

function getMediaFileName(url) {
  const hash = crypto.createHash('md5').update(url).digest('hex');
  const ext = getMediaExtension(url);
  return `${hash}${ext}`;
}

async function downloadAndCacheMedia(url) {
  if (!url || typeof url !== 'string') return url;
  const trimmed = url.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) {
    return trimmed; // Ya es local-file://, ruta de archivo o data: URI
  }

  ensureGameMediaDir();
  const filename = getMediaFileName(trimmed);
  const targetPath = path.join(GAME_MEDIA_DIR, filename);

  // Si ya fue descargada previamente, devolver ruta local de inmediato (0 ms)
  if (fs.existsSync(targetPath)) {
    return toLocalFileUri(targetPath);
  }

  const tempPath = path.join(GAME_MEDIA_DIR, `${filename}.tmp.${Date.now()}`);

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    const response = await fetch(trimmed, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      },
    });
    clearTimeout(timeout);

    if (!response.ok) {
      return trimmed;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer || buffer.length === 0) {
      return trimmed;
    }

    fs.writeFileSync(tempPath, buffer);
    fs.renameSync(tempPath, targetPath);

    return toLocalFileUri(targetPath);
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath); } catch (_) { }
    }
    // Si no hay conexión o falla, devolver URL original como fallback
    return trimmed;
  }
}

async function cacheAppArtwork(app) {
  if (!app) return { app, modified: false };
  const clone = { ...app };
  const fields = ['image', 'backgroundImage', 'logo', 'icon'];
  let modified = false;

  for (const field of fields) {
    const val = clone[field];
    if (val && typeof val === 'string' && (val.startsWith('http://') || val.startsWith('https://'))) {
      const localUri = await downloadAndCacheMedia(val);
      if (localUri && localUri !== val) {
        clone[field] = localUri;
        modified = true;
      }
    }
  }

  return { app: clone, modified };
}

// Migración progresiva en segundo plano para convertir imágenes remotas existentes a local
let isMediaMigrationRunning = false;
async function migrateExistingGamesMedia() {
  if (isMediaMigrationRunning) return;
  isMediaMigrationRunning = true;

  try {
    if (!fs.existsSync(dbPath)) return;
    const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    const games = Array.isArray(data.games) ? data.games : [];
    let anyModified = false;

    for (let i = 0; i < games.length; i++) {
      const game = games[i];
      if (!game) continue;

      const hasRemoteMedia = ['image', 'backgroundImage', 'logo', 'icon'].some(
        f => game[f] && typeof game[f] === 'string' && (game[f].startsWith('http://') || game[f].startsWith('https://'))
      );

      if (hasRemoteMedia) {
        const { app: updatedGame, modified } = await cacheAppArtwork(game);
        if (modified) {
          games[i] = updatedGame;
          anyModified = true;

          // Guardar progreso en disco
          fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));

          // Notificar a la ventana si está abierta
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('app-updated', updatedGame);
          }
        }

        // Delay suave para no saturar ancho de banda
        await new Promise(r => setTimeout(r, 60));
      }
    }

    if (anyModified) {
      console.log('[MediaCache] Todos los juegos remotos se han descargado a disco para uso offline.');
    }
  } catch (err) {
    console.warn('[MediaCache] Error durante migración de arte:', err.message);
  } finally {
    isMediaMigrationRunning = false;
  }
}

const normalizeIgdbTitle = (value) => String(value || '')
  .toLowerCase()
  .replace(/[®™©]/g, '')
  .replace(/&/g, 'and')
  .replace(/[^a-z0-9]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const pickBestIgdbMatch = (games, title) => {
  if (!Array.isArray(games) || games.length === 0) return null;
  const wanted = normalizeIgdbTitle(title);
  const exact = games.find((g) => normalizeIgdbTitle(g?.name) === wanted);
  if (exact) return exact;
  const prefix = games.find((g) => {
    const name = normalizeIgdbTitle(g?.name);
    return name && wanted && (name.startsWith(wanted) || wanted.startsWith(name));
  });
  return prefix || games[0];
};

const inFlightWorkerRequests = new Map();

async function fetchIgdbFullData(title) {
  if (!title) return null;
  const cacheKey = `igdb_raw:${title}`.trim().toLowerCase();
  const cached = getFromMetadataCache(cacheKey);
  if (cached) {
    if (cached.notFound) return null;
    return cached;
  }

  if (inFlightWorkerRequests.has(cacheKey)) {
    return inFlightWorkerRequests.get(cacheKey);
  }

  const promise = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const response = await fetch(`${WORKER_API_BASE}/api/game?title=${encodeURIComponent(title.trim())}`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!response.ok) {
        saveToMetadataCache(cacheKey, { notFound: true, status: response.status });
        return null;
      }
      const json = await response.json();
      if (json.success && Array.isArray(json.games) && json.games.length > 0) {
        saveToMetadataCache(cacheKey, json);
        return json;
      } else {
        saveToMetadataCache(cacheKey, { notFound: true });
        return null;
      }
    } catch (err) {
      console.warn('[IGDB] Error consultando Worker:', err.message);
      return null;
    } finally {
      inFlightWorkerRequests.delete(cacheKey);
    }
  })();

  inFlightWorkerRequests.set(cacheKey, promise);
  return promise;
}

async function fetchSteamGridFullData(title) {
  if (!title) return null;
  const cacheKey = `steamgrid_raw:${title}`.trim().toLowerCase();
  const cached = getFromMetadataCache(cacheKey);
  if (cached) {
    if (cached.notFound) return null;
    return cached;
  }

  if (inFlightWorkerRequests.has(cacheKey)) {
    return inFlightWorkerRequests.get(cacheKey);
  }

  const promise = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const response = await fetch(`${WORKER_API_BASE}/api/steamgrid?title=${encodeURIComponent(title.trim())}`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!response.ok) {
        saveToMetadataCache(cacheKey, { notFound: true, status: response.status });
        return null;
      }
      const json = await response.json();
      if (json.success) {
        saveToMetadataCache(cacheKey, json);
        return json;
      } else {
        saveToMetadataCache(cacheKey, { notFound: true });
        return null;
      }
    } catch (err) {
      console.warn('[SteamGridDB] Error consultando Worker:', err.message);
      return null;
    } finally {
      inFlightWorkerRequests.delete(cacheKey);
    }
  })();

  inFlightWorkerRequests.set(cacheKey, promise);
  return promise;
}

async function fetchRawgFullData(title) {
  if (!title) return null;
  const cacheKey = `rawg_raw:${title}`.trim().toLowerCase();
  const cached = getFromMetadataCache(cacheKey);
  if (cached) {
    if (cached.notFound) return null;
    return cached;
  }

  if (inFlightWorkerRequests.has(cacheKey)) {
    return inFlightWorkerRequests.get(cacheKey);
  }

  const promise = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(`${WORKER_API_BASE}/api/rawg?title=${encodeURIComponent(title.trim())}`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) {
        saveToMetadataCache(cacheKey, { notFound: true, status: res.status });
        return null;
      }
      const json = await res.json();
      if (json.success) {
        saveToMetadataCache(cacheKey, json);
        return json;
      } else {
        saveToMetadataCache(cacheKey, { notFound: true });
        return null;
      }
    } catch (err) {
      console.warn('[RAWG] Error consultando Worker:', err.message);
      return null;
    } finally {
      inFlightWorkerRequests.delete(cacheKey);
    }
  })();

  inFlightWorkerRequests.set(cacheKey, promise);
  return promise;
}

function storeBackendLog(...args) {
  const line = `[${new Date().toISOString()}] ${args.map(a => (a instanceof Error ? a.stack : String(a))).join(' ')}\n`;
  try {
    const logPath = path.join(app.getPath('userData'), 'store-backend.log');
    fs.appendFileSync(logPath, line);
  } catch (_) { /* noop */ }
  console.log(line.trim());
}

function startStoreBackend() {
  if (!app.isPackaged) {
    return;
  }

  const backendEntry = path.join(process.resourcesPath, 'backend/app.js');
  const backendCwd = path.join(process.resourcesPath, 'backend');

  storeBackendLog('[StoreBackend] entry=', backendEntry, 'cwd=', backendCwd);

  if (!fs.existsSync(backendEntry)) {
    storeBackendLog('[StoreBackend] No se encontró el backend empaquetado en', backendEntry, '- ¿corriste "npm run backend:build" antes de electron-builder?');
    return;
  }

  // Log de salida real del proceso hijo, en vez de heredar la consola (invisible en el .exe empaquetado)
  const logPath = path.join(app.getPath('userData'), 'store-backend.log');
  const outFd = fs.openSync(logPath, 'a');

  backendProcess = fork(backendEntry, [], {
    cwd: backendCwd,
    execArgv: ['--max-old-space-size=48', '--optimize-for-size'],
    env: {
      ...process.env,
      PORT: process.env.STORE_API_PORT || '3000',
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: ['ignore', outFd, outFd, 'ipc'],
  });

  backendProcess.on('error', (error) => {
    storeBackendLog('[StoreBackend] Error al iniciar:', error);
  });

  backendProcess.on('exit', (code, signal) => {
    storeBackendLog('[StoreBackend] Proceso finalizado. code=', code, 'signal=', signal);
    backendProcess = null;
  });
}

function stopStoreBackend() {
  if (backendProcess) {
    backendProcess.kill();
    backendProcess = null;
  }
}

// ── Frecuencia de refresco de los displays ─────────────────────────────────
// Electron expone `display.displayFrequency`, pero en Windows no siempre
// viene informado (0). Cuando falta, se consulta el modo de video actual
// del adaptador mediante WMI. El resultado se cachea porque no cambia
// durante la sesion salvo que el usuario modifique la resolucion del monitor.
let displayRefreshCache = null;

function normalizeRefreshRate(value) {
  const rate = Math.round(Number(value) || 0);
  // Chromium y los drivers reportan valores tipo 59.94 -> 60 o 143.86 -> 144.
  return rate > 0 ? rate : 0;
}

function queryWindowsPrimaryRefreshRate() {
  return new Promise((resolve) => {
    const script =
      "(Get-CimInstance -ClassName Win32_VideoController | " +
      "Where-Object { $_.CurrentRefreshRate } | " +
      "Select-Object -First 1 -ExpandProperty CurrentRefreshRate)";

    exec(
      `powershell -NoProfile -WindowStyle Hidden -Command "${script.replace(/"/g, '\\"')}"`,
      { timeout: 8000 },
      (err, stdout) => {
        if (err) {
          console.warn('[Perf] No se pudo leer la frecuencia del monitor:', err.message);
          resolve(0);
          return;
        }
        const value = normalizeRefreshRate(parseInt(String(stdout || '').trim(), 10));
        resolve(value);
      }
    );
  });
}

async function getDisplayRefreshInfo() {
  if (displayRefreshCache) return displayRefreshCache;

  const displays = screen.getAllDisplays().map((display) => ({
    id: display.id,
    label: display.label,
    bounds: display.bounds,
    scaleFactor: display.scaleFactor,
    refreshRate: normalizeRefreshRate(display.displayFrequency),
  }));

  const primary = screen.getPrimaryDisplay();
  let primaryRefreshRate = normalizeRefreshRate(primary?.displayFrequency);

  if (!primaryRefreshRate && process.platform === 'win32') {
    primaryRefreshRate = await queryWindowsPrimaryRefreshRate();
  }

  displayRefreshCache = {
    displays,
    primaryRefreshRate,
    // Objetivo real de refresco: la frecuencia del panel si es de alto
    // refresco; si no, 60 fps (el estandar que el resto de monitores usa).
    targetRefreshRate: primaryRefreshRate > 60 ? primaryRefreshRate : 60,
  };

  console.log(
    `[Perf] Display principal: ${primaryRefreshRate || 'desconocida'} Hz` +
    ` | objetivo: ${displayRefreshCache.targetRefreshRate} fps` +
    ` | modo: ${highRefreshMode}`
  );

  return displayRefreshCache;
}



// Inicializar la base de datos local
function initDB() {
  if (!fs.existsSync(dbPath)) {
    fs.writeFileSync(dbPath, JSON.stringify({ games: [], media: [], users: [] }, null, 2));
  } else {
    // Asegurar que las claves básicas existan
    const data = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    let modified = false;
    if (!data.games) { data.games = []; modified = true; }
    if (!data.media) { data.media = []; modified = true; }
    if (!data.users) { data.users = []; modified = true; }

    // Limpiar registros fantasma incompletos de Steam o Epic (sin título o título 'Juego')
    if (Array.isArray(data.games)) {
      const beforeLen = data.games.length;
      data.games = data.games.filter(item => {
        if (!item || !item.id) return false;
        const isSteamOrEpic = item.id.toString().startsWith('steam_') || item.id.toString().startsWith('epic_');
        if (isSteamOrEpic) {
          return !!item.title && item.title.trim() !== '' && item.title !== 'Juego';
        }
        return true;
      });
      if (data.games.length !== beforeLen) modified = true;
    }

    if (modified) fs.writeFileSync(dbPath, JSON.stringify(data, null, 2));
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    fullscreen: true,
    show: false,
    title: 'WPS5',
    // ── Acelerar el primer paint: el renderer comienza a componer frames
    // incluso mientras la ventana está oculta (show: false), así cuando
    // se dispara 'ready-to-show' la UI ya está renderizada y no hay flash
    // blanco ni demora visible al presentarla.
    paintWhenInitiallyHidden: true,
    icon: path.join(__dirname, '../assets/icons/logo.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: false, // Permitir carga de assets locales y externos sin restricciones de CORS/CSP en este entorno de consola
      // ── Desactivar throttling de background en el renderer ──
      // Cuando la ventana pierde el foco (ej. al lanzar un juego y luego
      // volver, o al abrir un diálogo nativo), Chromium reduce los timers
      // y requestAnimationFrame a ~1fps. Esto congelaba las animaciones
      // CSS (spinners, blurs, transiciones) y al volver se veía un "salto"
      // brusco mientras el compositor re-renderizaba todas las capas.
      backgroundThrottling: false,
    },
  });

  attachExternalLinkHandlers(mainWindow);

  // Registro diagnóstico y autorecuperación si el proceso renderer se cae o deja de responder
  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    console.error('[Renderer] proceso caído:', details.reason, details.exitCode);
    try {
      fs.appendFileSync(
        path.join(app.getPath('userData'), 'renderer-crash.log'),
        `[${new Date().toISOString()}] ${details.reason} (${details.exitCode})\n`
      );
    } catch (_) { }
    if (details.reason !== 'clean-exit' && mainWindow && !mainWindow.isDestroyed()) {
      setTimeout(() => mainWindow.webContents.reload(), 500);
    }
  });

  mainWindow.on('unresponsive', () => {
    console.warn('[Renderer] sin respuesta');
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
    }, 5000);
  });

  // 👈 AÑADIR: mostrar la ventana solo cuando el renderer ya pintó su primer frame
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Función auxiliar para purgar memoria del renderer y del proceso principal
  const purgeLauncherMemory = () => {
    try {
      if (typeof global.gc === 'function') global.gc();
    } catch (_) { }
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.webContents.session.clearCache().catch(() => { });
        mainWindow.webContents.executeJavaScript(`
          if (typeof window.gc === 'function') {
            try { window.gc(); } catch (_) {}
          }
        `).catch(() => { });
      } catch (_) { }
    }
  };

  // Liberar memoria V8 y caché cuando la ventana se oculta (ej. al lanzar un juego) o minimiza
  mainWindow.on('hide', () => {
    purgeLauncherMemory();
  });

  mainWindow.on('minimize', () => {
    purgeLauncherMemory();
  });

  mainWindow.webContents.on('did-finish-load', () => {
    broadcastMediaSessions();
  });

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (
      (input.key === 'F12' && input.type === 'keyDown') ||
      (input.control && input.shift && input.key.toLowerCase() === 'i' && input.type === 'keyDown')
    ) {
      mainWindow.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  // Determinar si estamos en modo desarrollo o producción
  const isDev = !app.isPackaged;

  if (isDev) {
    // En desarrollo, carga Expo Web (por defecto corre en el puerto 8081)
    mainWindow.loadURL('http://localhost:8081');
    mainWindow.webContents.openDevTools();
  } else {
    // En producción, sirve la carpeta dist de Expo vía el servidor http local
    loadURL(mainWindow);
  }

  // Inicializar servicio de notificaciones y logros en tiempo real (Steam + RetroAchievements + Externos)
  try {
    achievementNotifierService.init(mainWindow, { steamPath: getSteamInstallPath() });
  } catch (err) {
    console.warn('[AchievementNotifier] Error inicializando servicio:', err.message);
  }
}

// Restaura y enfoca la ventana principal, sin importar si estaba minimizada
// u oculta. Se usa tanto al recibir un intento de segunda instancia como al
// hacer clic en el icono de bandeja.
function restoreMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.show();
  if (!mainWindow.isFullScreen()) {
    mainWindow.setFullScreen(true);
  }
  mainWindow.focus();

  // ── Forzar el robo de foco real en Windows ──
  // Windows tiene un "foreground lock" que impide que un proceso en
  // segundo plano (nuestra ventana minimizada) le robe el foco a otro
  // proceso (el juego que se acaba de cerrar, o el shell) con solo llamar
  // a focus()/restore(). Sin foco real del SO, la ventana se ve pero el
  // Gamepad API de Chromium deja de entregar lecturas actualizadas de
  // botones/ejes (solo actualiza el documento que tiene foco real), por lo
  // que el mando queda "congelado" tras volver de un juego. Alternar
  // alwaysOnTop es el workaround estándar en Electron/Win32 para forzar al
  // compositor a cederle el foco a esta ventana incluso con el lock activo.
  if (process.platform === 'win32') {
    mainWindow.setAlwaysOnTop(true);
    mainWindow.setAlwaysOnTop(false);
    mainWindow.focus();
  }

  // Reintento adicional con un pequeño delay: justo después de que el
  // juego termina de cerrar su proceso, el foco del SO puede tardar unos
  // milisegundos en liberarse por completo.
  setTimeout(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (!mainWindow.isFocused()) {
      if (process.platform === 'win32') {
        mainWindow.setAlwaysOnTop(true);
        mainWindow.setAlwaysOnTop(false);
      }
      mainWindow.focus();
    }
  }, 250);
}

// ── Icono de bandeja del sistema mientras el launcher está suspendido ──
// Al ocultar la ventana mientras un juego está en curso, mostramos un
// icono en la bandeja (aparecerá en "aplicaciones ocultas" de Windows,
// como cualquier icono de bandeja no anclado por el usuario) para que
// quede claro que WPS5 sigue en ejecución en segundo plano.
function restoreFromTray() {
  restoreMainWindow();
  hideTrayIcon();
}

function showTrayIcon(tooltip) {
  try {
    if (trayIcon && !trayIcon.isDestroyed()) {
      trayIcon.setToolTip(tooltip || 'WPS5');
      return;
    }
    const iconPath = path.join(__dirname, '../assets/icons/logo.png');
    let icon = nativeImage.createFromPath(iconPath);
    if (!icon.isEmpty()) {
      icon = icon.resize({ width: 16, height: 16 });
    }
    trayIcon = new Tray(icon);
    trayIcon.setToolTip(tooltip || 'WPS5 - Jugando');
    const menu = Menu.buildFromTemplate([
      { label: 'Mostrar WPS5', click: () => restoreFromTray() },
      { type: 'separator' },
      { label: 'Salir', click: () => { app.quit(); } },
    ]);
    trayIcon.setContextMenu(menu);
    trayIcon.on('click', () => restoreFromTray());
    trayIcon.on('double-click', () => restoreFromTray());
  } catch (err) {
    console.error('[Tray] Error creando icono de bandeja:', err);
  }
}

function hideTrayIcon() {
  try {
    if (trayIcon && !trayIcon.isDestroyed()) {
      trayIcon.destroy();
    }
  } catch (_) { /* ignore */ }
  trayIcon = null;
}

// ── Overlay transparente sobre el juego (estilo Xbox Game Bar) ──────────────
function loadOverlayContent(win) {
  const isDev = !app.isPackaged;
  if (isDev) {
    // En dev no importa qué ruta pidamos: el flag WPS5_OVERLAY decide la UI.
    win.loadURL('http://localhost:8081');
  } else {
    // Mismo servidor http local que usa mainWindow: garantiza que los assets
    // con rutas absolutas (/_expo/...) resuelvan igual que en la ventana
    // principal. Cargar file:// directo rompía el bundle en producción.
    loadURL(win);
  }
}

function createOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) return overlayWindow;

  const display = screen.getPrimaryDisplay();
  overlayWindow = new BrowserWindow({
    x: display.bounds.x,
    y: display.bounds.y,
    width: display.bounds.width,
    height: display.bounds.height,
    fullscreen: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    skipTaskbar: true,
    show: false,
    focusable: true,
    webPreferences: {
      // Un solo preload.js compartido con mainWindow: bajo sandbox, un
      // preload separado que hace require('./preload.js') no funciona
      // (require restringido no resuelve archivos locales). En su lugar,
      // preload.js detecta esta ventana vía additionalArguments abajo.
      preload: path.join(__dirname, 'preload.js'),
      webSecurity: false,
      additionalArguments: ['--wps5-overlay'],
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });

  // Diagnóstico: ver en la terminal de Electron qué pasa dentro de la ventana overlay
  overlayWindow.webContents.on('did-finish-load', () => console.log('[Overlay] ventana cargada:', overlayWindow && overlayWindow.webContents.getURL()));
  overlayWindow.webContents.on('did-fail-load', (_e, code, desc, url) => console.error('[Overlay] FALLÓ la carga:', code, desc, url));
  overlayWindow.webContents.on('render-process-gone', (_e, details) => console.error('[Overlay] render process gone:', details));
  overlayWindow.webContents.on('preload-error', (_e, p, err) => console.error('[Overlay] preload-error:', p, err));
  overlayWindow.webContents.on('console-message', (_e, level, message, line, source) => {
    if (level >= 2) console.error('[Overlay:renderer]', message, `(${source}:${line})`);
  });

  loadOverlayContent(overlayWindow); // ← CAMBIO: antes overlayWindow.loadURL(resolveOverlayEntry())

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });

  return overlayWindow;
}

// ── Ocultar/mostrar la barra de tareas de Windows durante el overlay ────────
// El overlay cubre toda la pantalla (display.bounds), pero Windows sigue
// dibujando la taskbar por encima incluso de ventanas con
// setAlwaysOnTop(true, 'screen-saver'), porque esa banda de z-order es
// especial en el shell de Windows. La única forma confiable de que el
// overlay se vea "detrás" de esa franja es ocultar la taskbar por completo
// mientras el overlay está visible, y restaurarla al ocultarlo.
// SW_HIDE = 0, SW_SHOW = 5. Se oculta tanto la taskbar primaria
// (Shell_TrayWnd) como las de monitores secundarios (Shell_SecondaryTrayWnd).
function setWindowsTaskbarVisible(visible) {
  if (process.platform !== 'win32') return;
  const showCmd = visible ? 5 : 0;
  const psScript = `
    Add-Type -Name Win32ShowWindow -Namespace Win32Functions -MemberDefinition '
      [DllImport("user32.dll")] public static extern IntPtr FindWindow(string strClassName, string strWindowName);
      [DllImport("user32.dll")] public static extern int ShowWindow(IntPtr hwnd, int command);
    ';
    $primary = [Win32Functions.Win32ShowWindow]::FindWindow("Shell_TrayWnd", $null);
    if ($primary -ne [IntPtr]::Zero) { [Win32Functions.Win32ShowWindow]::ShowWindow($primary, ${showCmd}) | Out-Null }
    $secondary = [Win32Functions.Win32ShowWindow]::FindWindow("Shell_SecondaryTrayWnd", $null);
    if ($secondary -ne [IntPtr]::Zero) { [Win32Functions.Win32ShowWindow]::ShowWindow($secondary, ${showCmd}) | Out-Null }
  `.trim();

  // Escribimos el script a un archivo temporal y lo ejecutamos con -File para
  // evitar problemas de escaping de comillas al usar -Command.
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const tmpFile = path.join(os.tmpdir(), `wps5-taskbar-${showCmd}.ps1`);
  try {
    fs.writeFileSync(tmpFile, psScript, 'utf8');
    exec(`powershell -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${tmpFile}"`, (err) => {
      if (err) console.warn('[Overlay] No se pudo cambiar visibilidad de la taskbar:', err.message);
      try { fs.unlinkSync(tmpFile); } catch (_) { }
    });
  } catch (err) {
    console.warn('[Overlay] Error ejecutando PowerShell para la taskbar:', err.message);
  }
}

function hideWindowsTaskbar() {
  setWindowsTaskbarVisible(false);
}

function showWindowsTaskbar() {
  setWindowsTaskbarVisible(true);
}

function showOverlay() {
  console.log('[Overlay] showOverlay() llamado, overlayWindow existente:', !!overlayWindow && !overlayWindow.isDestroyed());
  const win = createOverlayWindow();
  if (!win) {
    console.error('[Overlay] showOverlay: createOverlayWindow devolvió null');
    return;
  }
  win.setIgnoreMouseEvents(false);
  win.show();
  win.moveTop();
  win.focus();

  if (process.platform === 'win32') {
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setAlwaysOnTop(false);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.focus();
  }

  win.webContents.send('overlay-shown');
  hideWindowsTaskbar();

  // Reintento por si el foco tarda unos ms en liberarse
  setTimeout(() => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    if (!overlayWindow.isFocused()) {
      overlayWindow.setAlwaysOnTop(true, 'screen-saver');
      overlayWindow.setAlwaysOnTop(false);
      overlayWindow.setAlwaysOnTop(true, 'screen-saver');
      overlayWindow.focus();
    }
  }, 250);
}

function hideOverlayWindow() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  // Quitar alwaysOnTop antes de ocultar para que no retenga el foco
  // del SO y permita que el juego recupere el foco real.
  try { overlayWindow.setAlwaysOnTop(false); } catch (_) { }
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.hide();
  showWindowsTaskbar();
}

function isOverlayVisible() {
  return !!(overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible());
}

function toggleOverlay() {
  console.log('[Overlay] toggle llamado', {
    overlayEnabled,
    gameBackgrounded,
    hasSession: gameSessionManager.hasActiveSession(),
    visible: isOverlayVisible(),
    overlayWindow: overlayWindow ? (!!overlayWindow && !overlayWindow.isDestroyed() && overlayWindow.isVisible()) : null,
  });
  if (!overlayEnabled) {
    console.log('[Overlay] toggle bloqueado: overlayEnabled=false');
    return;
  }
  // El overlay se puede abrir tanto desde el Home (juego en segundo plano)
  // como desde dentro del juego (tipo Game Bar). No bloqueamos por
  // gameBackgrounded ni por sesión activa.
  if (isOverlayVisible()) {
    console.log('[Overlay] toggle -> ocultando overlay');
    hideOverlayWindow();
    // Al cerrar el overlay desde dentro del juego, devolvemos el foco al
    // juego para que sus controles funcionen. Nota: con un mando PS4 nativo
    // (sin DS4Windows/Steam Input), el launcher pierde el foco y no puede
    // detectar el combo del mando hasta que hagas clic en el launcher o uses
    // Alt+Tab. Usa F10/Alt+F12 para abrir el overlay sin depender del foco.
    gameBackgrounded = false;
    if (activeGameInfo) {
      focusGameWindow();
    }
  } else {
    console.log('[Overlay] toggle -> mostrando overlay');
    showOverlay();
  }
}

function enableOverlayHotkey() {
  if (!overlayEnabled) {
    console.log('[Overlay] enableOverlayHotkey: saltado (overlayEnabled=false)');
    return;
  }
  if (overlayHotkeyRegistered) {
    console.log('[Overlay] enableOverlayHotkey: ya registrado, saltando');
    return;
  }
  let registeredCount = 0;
  for (const hotkey of OVERLAY_HOTKEYS) {
    try {
      const ok = globalShortcut.register(hotkey, () => {
        console.log('[Overlay] globalShortcut pulsado:', hotkey);
        toggleOverlay();
      });
      if (ok) {
        registeredCount++;
        console.log('[Overlay] globalShortcut registrado OK:', hotkey);
      } else {
        console.warn('[Overlay] globalShortcut NO se pudo registrar (devuelto false):', hotkey);
      }
    } catch (err) {
      console.warn('[Overlay] Error registrando hotkey:', hotkey, err.message);
    }
  }
  overlayHotkeyRegistered = registeredCount > 0;
  if (overlayHotkeyRegistered) {
    console.log(`[Overlay] Hotkeys registrados (${registeredCount}):`, OVERLAY_HOTKEYS.join(', '));
  } else {
    console.warn('[Overlay] No se pudo registrar ningún hotkey de teclado:', OVERLAY_HOTKEYS.join(', '));
  }
}

function disableOverlayHotkey() {
  if (!overlayHotkeyRegistered) return;
  for (const hotkey of OVERLAY_HOTKEYS) {
    try {
      globalShortcut.unregister(hotkey);
    } catch (_) { /* ignore */ }
  }
  overlayHotkeyRegistered = false;
  hideOverlayWindow();
}

// Resuelve la ruta real de xinput-watcher.exe. IMPORTANTE: fs.existsSync()
// devuelve `true` para archivos que están DENTRO de app.asar (Electron los
// expone virtualmente para lectura), pero un .exe empaquetado ahí NO se
// puede ejecutar con spawn() — falla en silencio. Por eso descartamos
// explícitamente cualquier candidato "atrapado" en el asar sin unpack.
function resolveXinputWatcherPath() {
  const candidates = app.isPackaged
    ? [
      // 1) extraResources: build config copia electron/bin -> resources/bin
      path.join(process.resourcesPath || '', 'bin', 'xinput-watcher.exe'),
      // 2) asarUnpack: la carpeta 'electron' quedó sin empaquetar dentro de app.asar.unpacked
      path.join(process.resourcesPath || '', 'app.asar.unpacked', 'electron', 'bin', 'xinput-watcher.exe'),
    ]
    : [
      path.join(__dirname, 'bin', 'xinput-watcher.exe'),
    ];

  for (const candidate of candidates) {
    const isTrappedInAsar = candidate.includes(`.asar${path.sep}`) && !candidate.includes('.asar.unpacked');
    if (isTrappedInAsar) continue;
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function startGamepadOverlayListener() {
  stopGamepadOverlayListener();
  if (!overlayEnabled) return;

  // Monitoreo universal de mandos: XInput (Xbox/DS4Windows/Steam Input) y
  // Legacy Joystick API (mandos PlayStation/genéricos HID sin driver extra).
  // xinput-watcher.exe acepta tanto combos predefinidos (SELECT_START, L3_R3,
  // L1_R1, L2_R2_START) como combos personalizados en formato RAW:<b0>,<b1>,...
  // donde los índices corresponden al orden estándar de la Gamepad API.
  if (process.platform === 'win32') {
    const xinputExe = resolveXinputWatcherPath();

    if (xinputExe) {
      try {
        console.log('[GamepadListener] Iniciando xinput-watcher desde:', xinputExe, '- combo:', overlayCombo);
        xinputWatcherChild = spawn(xinputExe, [overlayCombo], {
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        });

        xinputWatcherChild.stdout.on('data', (data) => {
          if (data && data.toString().includes('OVERLAY_TRIGGER')) {
            const now = Date.now();
            if (now - lastGamepadToggleTime > 600) {
              lastGamepadToggleTime = now;
              console.log('[GamepadListener] Combo pulsado en mando:', overlayCombo);
              toggleOverlay();
            }
          }
        });

        xinputWatcherChild.stderr?.on('data', (data) => {
          console.warn('[GamepadListener] xinput-watcher stderr:', data.toString());
        });

        xinputWatcherChild.on('error', (err) => {
          console.error('[GamepadListener] xinput-watcher no pudo iniciarse desde', xinputExe, '-', err.message);
          xinputWatcherChild = null;
        });

        xinputWatcherChild.on('exit', (code, signal) => {
          if (code !== 0 && code !== null) {
            console.warn('[GamepadListener] xinput-watcher terminó con código', code, 'señal', signal);
          }
          xinputWatcherChild = null;
        });
      } catch (err) {
        console.warn('[GamepadListener] No se pudo iniciar xinput-watcher:', err.message);
      }
    } else {
      console.warn(
        '[GamepadListener] No se encontró xinput-watcher.exe en ninguna ruta candidata. ' +
        'Revisa que electron-builder incluya la carpeta bin/ vía extraResources o asarUnpack.'
      );
    }
  }
}

function stopGamepadOverlayListener() {
  if (hidCheckInterval) {
    clearInterval(hidCheckInterval);
    hidCheckInterval = null;
  }
  if (activeHidDevice) {
    try {
      activeHidDevice.close();
    } catch (_) { }
    activeHidDevice = null;
  }
  if (xinputWatcherChild) {
    try {
      xinputWatcherChild.kill();
    } catch (_) { }
    xinputWatcherChild = null;
  }
}

// Mata el proceso (o árbol de procesos) del juego activo.
// - Juegos nativos (.exe lanzados por spawn): usamos el PID directo.
// - Steam / Epic: no tenemos PID propio, matamos por ruta de instalación
// igual que hace isProcessRunningUnderDir() para detectarlos.
function killProcessTree(pid) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false);
    exec(`taskkill /PID ${pid} /T /F`, { timeout: 8000 }, (error) => {
      resolve(!error);
    });
  });
}

function killProcessesUnderDir(dirPath) {
  return new Promise((resolve) => {
    if (!dirPath || process.platform !== 'win32') return resolve(false);
    const escaped = dirPath.replace(/'/g, "''");
    const psCommand = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${escaped}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`;
    exec(`powershell -NoProfile -Command "${psCommand}"`, { timeout: 8000 }, (error) => {
      resolve(!error);
    });
  });
}

// ── Vigilancia de juegos lanzados por protocolo (steam://rungameid/...) ──
// Steam gestiona el proceso real del juego, así que no tenemos un child
// process propio que monitorear (como sí ocurre con .exe lanzados
// directamente). Para saber cuándo el juego se cierra y poder restaurar
// el launcher, resolvemos la carpeta de instalación desde el manifiesto
// de Steam y sondeamos periódicamente si algún proceso sigue corriendo
// desde esa carpeta.
function findSteamGameInstallDir(appId) {
  const steamPath = getSteamInstallPath();
  if (!steamPath) return null;

  const libraryFolders = getSteamLibraryFolders(steamPath);
  for (const steamappsDir of libraryFolders) {
    const manifestPath = path.join(steamappsDir, `appmanifest_${appId}.acf`);
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const content = fs.readFileSync(manifestPath, 'utf8');
      const match = content.match(/"installdir"\s+"([^"]*)"/i);
      if (match && match[1]) {
        return path.join(steamappsDir, 'common', match[1]);
      }
    } catch (err) {
      console.error('[Steam] Error leyendo manifest de', appId, err);
    }
  }
  return null;
}

function isProcessRunningUnderDir(dirPath) {
  return new Promise((resolve) => {
    if (!dirPath || process.platform !== 'win32') return resolve(false);
    const escaped = dirPath.replace(/'/g, "''");
    const psCommand = `(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like '${escaped}*' } | Select-Object -First 1 -ExpandProperty ProcessId)`;
    exec(`powershell -NoProfile -Command "${psCommand}"`, { timeout: 8000 }, (error, stdout) => {
      if (error) return resolve(false);
      resolve(Boolean(stdout && stdout.trim().length > 0));
    });
  });
}

// Verifica si hay algún proceso activo cuya ruta contenga el PackageFamilyName
// del juego UWP/MSIX. Esto es necesario porque los juegos de Xbox Game Pass
// y Microsoft Store corren desde C:\Program Files\WindowsApps\<pkg> y no desde
// C:\XboxGames\..., por lo que isProcessRunningUnderDir no los detecta.
function isUwpProcessRunning(packageFamilyName) {
  return new Promise((resolve) => {
    if (!packageFamilyName || process.platform !== 'win32') return resolve(false);

    // El PFN no aparece literalmente en la ruta de WindowsApps.
    // PFN:  Microsoft.MinecraftUWP_8wekyb3d8bbwe
    // Ruta: Microsoft.MinecraftUWP_1.26.6005.0_x64__8wekyb3d8bbwe\...
    // Windows inserta versión/arquitectura entre el nombre y el publisher ID.
    const separator = packageFamilyName.lastIndexOf('_');
    if (separator <= 0 || separator === packageFamilyName.length - 1) return resolve(false);

    const packageName = packageFamilyName.slice(0, separator).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const publisherId = packageFamilyName.slice(separator + 1).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pathPattern = `${packageName}_.+__${publisherId}(\\\\|$)`;
    const escapedPattern = pathPattern.replace(/'/g, "''");
    const psCommand = `(Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and $_.ExecutablePath -match '${escapedPattern}' } | Select-Object -First 1 -ExpandProperty ProcessId)`;
    exec(`powershell -NoProfile -Command "${psCommand}"`, { timeout: 8000 }, (error, stdout) => {
      if (error) return resolve(false);
      resolve(Boolean(stdout && stdout.trim().length > 0));
    });
  });
}

// ── Helpers Xbox / Game Pass ────────────────────────────────────────────────
// Lee MicrosoftGame.Config del juego (instalado en <Unidad>:\XboxGames\<Juego>)
// y devuelve el nombre de identidad del paquete y los .exe reales del juego.
// Esto NO depende del escaneo AppX, así que funciona aunque éste falle.
function parseXboxGameConfig(installDir) {
  const result = { identityName: null, executableNames: [] };
  if (!installDir) return result;
  const candidates = [
    path.join(installDir, 'Content', 'MicrosoftGame.Config'),
    path.join(installDir, 'MicrosoftGame.Config'),
  ];
  for (const cfg of candidates) {
    try {
      if (!fs.existsSync(cfg)) continue;
      const xml = fs.readFileSync(cfg, 'utf8');
      const identity = xml.match(/<Identity\b[^>]*?\bName="([^"]+)"/i);
      if (identity) result.identityName = identity[1];
      for (const m of xml.matchAll(/<Executable\b[^>]*?\bName="([^"]+)"/gi)) {
        const exe = path.win32.basename(m[1]).toLowerCase();
        if (exe && !result.executableNames.includes(exe)) result.executableNames.push(exe);
      }
      return result;
    } catch (_) { /* probar siguiente candidato */ }
  }
  return result;
}

// Obtiene el PackageFamilyName a partir del nombre de identidad del paquete.
function resolvePackageFamilyName(identityName) {
  return new Promise((resolve) => {
    if (!identityName || process.platform !== 'win32') return resolve(null);
    if (!/^[A-Za-z0-9._-]+$/.test(identityName)) return resolve(null);
    const ps = `(Get-AppxPackage -Name '${identityName}' | Select-Object -First 1 -ExpandProperty PackageFamilyName)`;
    const b64 = Buffer.from(ps, 'utf16le').toString('base64');
    exec(`powershell -NoProfile -NonInteractive -EncodedCommand ${b64}`, { timeout: 10000 }, (error, stdout) => {
      const value = (stdout || '').trim();
      resolve(!error && value ? value : null);
    });
  });
}

// Detecta si el juego Xbox/Game Pass está en ejecución. Combina tres señales:
//  1) nombre del .exe real (MicrosoftGame.Config) — la más fiable
//  2) ruta bajo la carpeta de instalación (XboxGames)
//  3) ruta bajo WindowsApps\<PackageName>_<versión>__<publisher>
// Se ignora gamelaunchhelper.exe: es un lanzador efímero que termina en
// segundos y contaba como "juego en ejecución" (o no llegaba a verse).
function isXboxGameProcessRunning({ installDir, packageFamilyName, packageName, executableNames }) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false);

    let pkg = packageName || '';
    if (!pkg && packageFamilyName) {
      const i = packageFamilyName.lastIndexOf('_');
      if (i > 0) pkg = packageFamilyName.slice(0, i);
    }
    const q = (v) => String(v || '').replace(/'/g, "''");
    const names = (executableNames || []).map((n) => `'${q(n.toLowerCase())}'`).join(',');

    const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$names = @(${names})
$dir = '${q(installDir)}'
$pkg = '${q(pkg)}'
$hit = Get-CimInstance Win32_Process | Where-Object {
  $n = ([string]$_.Name).ToLower()
  $p = [string]$_.ExecutablePath
  if ($n -eq 'gamelaunchhelper.exe') { return $false }
  if ($names.Count -gt 0 -and ($names -contains $n)) { return $true }
  if ($p) {
    if ($dir -and $p.StartsWith($dir, [System.StringComparison]::OrdinalIgnoreCase)) { return $true }
    if ($pkg -and ($p -like ('*\\WindowsApps\\' + $pkg + '_*'))) { return $true }
  }
  return $false
} | Select-Object -First 1 -ExpandProperty ProcessId
if ($hit) { Write-Output $hit }
`;
    const b64 = Buffer.from(ps, 'utf16le').toString('base64');
    exec(`powershell -NoProfile -NonInteractive -EncodedCommand ${b64}`, { timeout: 10000 }, (error, stdout) => {
      if (error) return resolve(false);
      resolve(Boolean(stdout && stdout.trim().length > 0));
    });
  });
}

function notifyGameBackgrounded(backgrounded) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('game-backgrounded', {
    backgrounded,
    game: activeGameInfo
      ? { id: activeGameInfo.id, title: activeGameInfo.title, image: activeGameInfo.image }
      : null,
  });
}

// Mejor esfuerzo: trae al frente la ventana del juego (Windows).
// Para UWP/Xbox puede no encontrar la ventana; en ese caso basta con
// que el launcher se oculte/minimice y Windows devuelva el foco al juego.
function focusGameWindow() {
  if (process.platform !== 'win32' || !activeGameInfo) return;
  const q = (v) => String(v || '').replace(/'/g, "''");
  const pid = Number(activeGameInfo.nativePid) || 0;
  const dir = q(activeGameInfo.installDir);

  const ps = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class WPS5Focus {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
}
"@
$pidHint = ${pid}
$dir = '${dir}'
$ids = @()
if ($pidHint -gt 0) { $ids += $pidHint }
if ($dir) {
  $ids += (Get-CimInstance Win32_Process | Where-Object {
    $_.ExecutablePath -and $_.ExecutablePath.StartsWith($dir, [System.StringComparison]::OrdinalIgnoreCase)
  } | ForEach-Object { $_.ProcessId })
}
$target = $ids | ForEach-Object { Get-Process -Id $_ } |
  Where-Object { $_.MainWindowHandle -ne 0 } |
  Sort-Object WorkingSet64 -Descending | Select-Object -First 1
if ($target) {
  $h = $target.MainWindowHandle
  if ([WPS5Focus]::IsIconic($h)) { [WPS5Focus]::ShowWindow($h, 9) | Out-Null }
  (New-Object -ComObject WScript.Shell).AppActivate($target.Id) | Out-Null
  [WPS5Focus]::SetForegroundWindow($h) | Out-Null
}
`;
  const b64 = Buffer.from(ps, 'utf16le').toString('base64');
  exec(`powershell -NoProfile -NonInteractive -EncodedCommand ${b64}`, { timeout: 10000 }, (err) => {
    if (err) console.warn('[GameSession] No se pudo enfocar la ventana del juego:', err.message);
  });
}

// Aplica el comportamiento configurado por el usuario cuando arranca un juego.
// Centraliza lo que antes eran dos bloques duplicados (uno en launch-app,
// otro en startSteamGameWatch) para que 'hide' | 'minimize' | 'background'
// se resuelvan siempre igual sin importar el origen del lanzamiento.
function suspendLauncherForGame(sourceLabel = 'Steam') {
  if (!mainWindow) return;

  // 1. Congelar rendering de background y timers en Chromium mientras se juega
  try {
    mainWindow.webContents.setBackgroundThrottling(true);
  } catch (_) { }

  // 2. Notificar al renderer para pausar todos los <video> y audios activos
  try {
    mainWindow.webContents.send('launcher-suspended', true);
  } catch (_) { }

  // 3. Pausar timers y polling de fondo (MediaSessions, progreso de descargas)
  pauseBackgroundTasksForGame();

  // 4. Liberar memoria heap de Node / V8 y purgar cachés del renderer
  try {
    if (typeof global.gc === 'function') global.gc();
  } catch (_) { }
  try {
    mainWindow.webContents.session.clearCache().catch(() => { });
    mainWindow.webContents.executeJavaScript(`
      if (typeof window.gc === 'function') {
        try { window.gc(); } catch (_) {}
      }
    `).catch(() => { });
  } catch (_) { }

  if (launcherPlayBehavior === 'minimize') {
    mainWindow.minimize();
    console.log(`Launcher minimizado (${sourceLabel})`);
  } else if (launcherPlayBehavior === 'background') {
    console.log(`Launcher permanece abierto en segundo plano (${sourceLabel})`);
    // No ocultamos ni minimizamos: el usuario eligió mantenerlo visible.
  } else {
    mainWindow.hide();
    showTrayIcon('WPS5 - Jugando');
    console.log(`Launcher suspendido (${sourceLabel}) — ventana oculta en bandeja`);
  }
}

// Restaura el foco del launcher al terminar el juego. Si estaba oculto o
// minimizado, restoreMainWindow() ya se encarga de traerlo de vuelta; si el
// usuario eligió 'background', la ventana nunca perdió visibilidad pero puede
// haber quedado detrás de la ventana del juego, así que solo la enfocamos.
function refocusLauncherAfterGame(sourceLabel = 'Steam', { force = false } = {}) {
  if (!mainWindow) return;
  try { mainWindow.webContents.setBackgroundThrottling(false); } catch (_) { }
  try { mainWindow.webContents.send('launcher-suspended', false); } catch (_) { }
  resumeBackgroundTasksAfterGame();

  if (force) {
    restoreMainWindow();
    console.log(`Launcher al frente (${sourceLabel})`);
  } else if (mainWindow.isMinimized() || !mainWindow.isVisible()) {
    setTimeout(() => {
      if (mainWindow) {
        restoreMainWindow();
        console.log(`Launcher restaurado (${sourceLabel})`);
      }
    }, 300);
  } else if (launcherPlayBehavior === 'background') {
    mainWindow.focus();
  }
}

function stopSteamGameWatch(id) {
  const timer = activeGameWatchers.get(id);
  if (timer) {
    clearInterval(timer);
    activeGameWatchers.delete(id);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// ── Trophy notification system (delegado a achievementNotifierService) ───────
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Encola una notificación de trofeo estilo Steam Achievement Notifier (SAN).
 */
function enqueueTrophyNotification(achievement, gameInfo) {
  achievementNotifierService.enqueueTrophy(achievement, gameInfo);
}

// ── Watcher de logros en tiempo real (Steam / RetroAchievements / Externos) ───

/**
 * Inicia la detección instantánea en tiempo real de logros Steam para el juego activo.
 */
function startTrophyPoller(id, appId, apiKey, steamId, gameInfo) {
  achievementNotifierService.startSteamWatcher(id, appId, { apiKey, steamId }, gameInfo);
}

function stopTrophyPoller(id) {
  achievementNotifierService.stopWatcher(id);
}

function stopAllTrophyPollers() {
  achievementNotifierService.stopAllWatchers();
}

// ─────────────────────────────────────────────────────────────────────────────
function startSteamGameWatch(id, appId, installDir, sourceLabel = 'Steam', gameMeta = {}, extraOpts = {}) {
  stopSteamGameWatch(id); // por si ya había un watcher previo para este id

  // Para juegos UWP/Xbox también vigilamos el PackageFamilyName del proceso
  // (los juegos de Game Pass corren desde WindowsApps, no desde XboxGames)
  const packageFamilyName = extraOpts.packageFamilyName || null;

  const POLL_MS = 4000;
  // Los juegos UWP/Xbox (Game Pass, Microsoft Store) pueden tardar varios minutos
  // en arrancar su proceso. Usamos un margen mayor para no restaurar el launcher
  // prematuramente mientras Minecraft (u otro juego UWP) todavia esta cargando.
  const MAX_WAIT_FOR_START_MS = (sourceLabel === 'Xbox' || packageFamilyName) ? 5 * 60 * 1000 : 90 * 1000;
  // ── Debounce de "juego cerrado" ──
  // isProcessRunningUnderDir() detecta CUALQUIER proceso cuyo ejecutable
  // viva dentro de la carpeta del juego, no solo el .exe principal. Muchos
  // juegos lanzan procesos auxiliares de vida muy corta al arrancar
  // (crash handlers de Unity/Unreal, instaladores de vc_redist, EAC/
  // BattlEye, sub-launchers...). Si uno de esos procesos es el primero en
  // detectarse y termina antes de que el .exe real del juego llegue a
  // correr, el poll siguiente ve "nada corriendo" y finish() interpretaba
  // eso como que el juego se cerró — recuperando el foco del launcher justo
  // cuando el juego real recién está abriendo en pantalla completa, lo que
  // hace que Windows lo minimice por perder el foco. Para evitarlo, SOLO
  // dentro de los primeros MIN_RUNNING_MS_BEFORE_EXIT desde la primera
  // detección exigimos varios polls seguidos sin proceso antes de confirmar
  // el cierre; pasada esa ventana de arranque, un solo poll sin proceso ya
  // es suficiente (así cerrar un juego que llevaba rato jugándose vuelve a
  // ser instantáneo, sin la demora artificial de esperar 3 polls siempre).
  const MISSES_TO_CONFIRM_EXIT = 3; // solo durante la ventana de arranque
  const MIN_RUNNING_MS_BEFORE_EXIT = 8 * 1000; // ventana de arranque
  let consecutiveMisses = 0;
  const startedAt = Date.now();
  let seenRunning = false;
  let firstSeenRunningAt = null;
  let gameExited = false;
  let launcherSuspended = false;

  // Registrar la sesión antes de iniciar el watcher. El manager es la
  // fuente de verdad del ciclo de vida; activeGameInfo se conserva como
  // adaptador compatible con el overlay y el resto del código existente.
  const sessionStart = gameSessionManager.startSession({
    id,
    title: gameMeta.title || sourceLabel,
    image: gameMeta.image || null,
    installDir,
    appId,
    source: sourceLabel,
    packageFamilyName,
  });
  if (!sessionStart.success) {
    console.warn('[GameSession] No se pudo iniciar sesión:', sessionStart.error);
    return;
  }

  activeGameInfo = {
    id,
    title: gameMeta.title || sourceLabel,
    image: gameMeta.image || null,
    installDir,
    appId,
    source: sourceLabel.toLowerCase(),
    nativePid: null,
  };
  // El overlay y la suspensión se activan cuando el watcher confirma
  // que el proceso del juego realmente apareció, no solo al solicitar el URI.

  // ── Poller de logros en tiempo real ──
  // Solo para juegos Steam con appId numérico válido. Las credenciales
  // (steamId / apiKey) se pasan desde el renderer al lanzar el juego
  // y se guardan en activeGameInfo para uso del poller.
  (() => {
    const numericAppId = typeof appId === 'string' ? parseInt(appId, 10) : appId;
    if (!Number.isFinite(numericAppId) || numericAppId <= 0) return;
    const creds = extraOpts.steamCreds || activeSteamCreds;
    if (!creds || !creds.steamId || !creds.apiKey) return;
    startTrophyPoller(id, numericAppId, creds.apiKey, creds.steamId, {
      id,
      title: gameMeta.title || sourceLabel,
      image: gameMeta.image || null,
    });
  })();

  // El launcher permanece disponible mientras la plataforma prepara el juego.

  const finish = (reason = 'process-exited') => {
    if (gameExited) return;
    gameExited = true;
    const finishedSession = gameSessionManager.finish(reason);
    if (!finishedSession.success && !activeGameInfo) return;
    stopSteamGameWatch(id);
    stopTrophyPoller(id); // detener polling de logros
    hideTrayIcon();

    // ── Limpieza de overlay tras salir del juego ──
    hideOverlayWindow();
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      try { overlayWindow.destroy(); } catch (_) { }
      overlayWindow = null;
    }
    gameBackgrounded = false;
    activeGameInfo = null;
    if (!overlayEnabled) {
      disableOverlayHotkey();
      stopGamepadOverlayListener();
    }

    if (mainWindow) {
      mainWindow.setAlwaysOnTop(false);
      mainWindow.webContents.send('game-closed', id);
      if (launcherSuspended) {
        refocusLauncherAfterGame(`juego de ${sourceLabel} finalizado`);
      }
    }
  };

  const timer = setInterval(async () => {
    try {
      let running = false;
      if (sourceLabel === 'Xbox') {
        // Xbox/Game Pass/Store: detección por nombre de .exe + carpeta + WindowsApps
        running = await isXboxGameProcessRunning({
          installDir,
          packageFamilyName,
          packageName: extraOpts.packageName || null,
          executableNames: extraOpts.executableNames || [],
        });
      } else {
        running = await isProcessRunningUnderDir(installDir);
        if (!running && packageFamilyName) {
          running = await isUwpProcessRunning(packageFamilyName);
        }
      }
      if (running) {
        consecutiveMisses = 0;
        if (!seenRunning) {
          seenRunning = true;
          firstSeenRunningAt = Date.now();
          gameSessionManager.markRunning();
          console.log(`[GameSession] ${gameMeta.title || sourceLabel}: RUNNING`);
          enableOverlayHotkey();
          startGamepadOverlayListener();
          suspendLauncherForGame(`juego de ${sourceLabel}`);
          launcherSuspended = true;
        }
        return;
      }
      if (seenRunning) {
        // No contamos un solo poll sin proceso como "cerrado" INMEDIATAMENTE
        // DESPUÉS DE ARRANCAR (puede ser un proceso auxiliar corto: crash
        // handler, vc_redist, EAC/BattlEye...). Pero una vez que el juego ya
        // lleva corriendo más de MIN_RUNNING_MS_BEFORE_EXIT de forma estable,
        // esa duda ya no aplica: un solo poll sin proceso es señal confiable
        // de que el juego cerró de verdad, así que confirmamos al toque en
        // vez de esperar varios polls (eso era lo que hacía tardar mucho en
        // volver al carrusel al cerrar un juego que llevaba rato corriendo).
        consecutiveMisses++;
        const runningForMs = firstSeenRunningAt ? Date.now() - firstSeenRunningAt : 0;
        const withinStartupGrace = runningForMs < MIN_RUNNING_MS_BEFORE_EXIT;
        // Para juegos UWP/Xbox el proceso puede desaparecer momentaneamente
        // (actualizaciones internas, cambio de proceso de Minecraft, etc.), por
        // lo que requerimos 3 polls consecutivos sin proceso antes de confirmar
        // el cierre, incluso fuera de la ventana de arranque.
        const isUwpWatch = !!(packageFamilyName || (sourceLabel === 'Xbox'));
        const missesNeeded = withinStartupGrace ? MISSES_TO_CONFIRM_EXIT : (isUwpWatch ? 2 : 1);
        if (consecutiveMisses >= missesNeeded) {
          console.log(`[${sourceLabel}] Proceso del juego finalizado, restaurando launcher (` + appId + ')');
          finish();
          return;
        }
        console.log(`[${sourceLabel}] Proceso no detectado tras ${runningForMs}ms de arranque (posible proceso auxiliar corto) — esperando confirmación (` + appId + ')');
        return;
      }
      if (Date.now() - startedAt > MAX_WAIT_FOR_START_MS) {
        console.warn(`[${sourceLabel}] No se detectó el proceso del juego tras`, MAX_WAIT_FOR_START_MS / 1000, 's — restaurando launcher');
        gameSessionManager.fail('start-timeout');
        finish('start-timeout');
      }
    } catch (err) {
      console.error(`[${sourceLabel}] Error verificando proceso en ejecución:`, err);
    }
  }, POLL_MS);

  activeGameWatchers.set(id, timer);
}


// Función para inyectar Base64 de imágenes locales
function injectMediaToBase64(item) {
  const newItem = { ...item };
  // Portada / Avatar
  const imageField = newItem.avatar ? 'avatar' : 'image';
  const targetPath = newItem[imageField];

  if (targetPath && fs.existsSync(targetPath)) {
    try {
      const ext = path.extname(targetPath).substring(1).toLowerCase();
      const mimeType = ext === 'jpg' ? 'jpeg' : (ext || 'png');
      const base64Data = fs.readFileSync(targetPath, 'base64');
      if (newItem.avatar) {
        newItem.avatarBase64 = `data:image/${mimeType};base64,${base64Data}`;
      } else {
        newItem.imageBase64 = `data:image/${mimeType};base64,${base64Data}`;
      }
    } catch (e) { console.error('Error leyendo imagen', e); }
  }
  // Fondo
  if (newItem.backgroundImage && fs.existsSync(newItem.backgroundImage)) {
    try {
      const ext = path.extname(newItem.backgroundImage).substring(1).toLowerCase();
      const mimeType = ext === 'jpg' ? 'jpeg' : (ext || 'png');
      const base64Data = fs.readFileSync(newItem.backgroundImage, 'base64');
      newItem.backgroundImageBase64 = `data:image/${mimeType};base64,${base64Data}`;
    } catch (e) { console.error('Error leyendo fondo', e); }
  }
  // Logo
  if (newItem.logo && fs.existsSync(newItem.logo)) {
    try {
      const ext = path.extname(newItem.logo).substring(1).toLowerCase();
      const mimeType = ext === 'jpg' ? 'jpeg' : (ext || 'png');
      const base64Data = fs.readFileSync(newItem.logo, 'base64');
      newItem.logoBase64 = `data:image/${mimeType};base64,${base64Data}`;
    } catch (e) { console.error('Error leyendo logo', e); }
  }
  return newItem;
}

function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

// Cualquier URL con un esquema de protocolo (steam:, mailto:, discord:, etc.)
// que no sea http(s). Estas siempre deben delegarse al sistema operativo
// (shell.openExternal) en vez de intentar "navegar" a ellas dentro de Electron,
// ya que Chromium no sabe renderizarlas y termina en una ventana en blanco.
function isCustomProtocolUrl(url) {
  if (typeof url !== 'string') return false;
  if (isHttpUrl(url)) return false;
  return /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(url);
}

function isExternalUrl(url) {
  return isHttpUrl(url) || isCustomProtocolUrl(url);
}

function shouldOpenInDefaultBrowser(targetUrl, currentUrl) {
  if (!isHttpUrl(targetUrl)) return false;
  try {
    if (!currentUrl) return true;
    const target = new URL(targetUrl);
    const current = new URL(currentUrl);
    return target.origin !== current.origin;
  } catch {
    return true;
  }
}

function isYouTubeUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'youtu.be' || host.endsWith('.youtu.be');
  } catch {
    return false;
  }
}

function shouldLaunchWebFullscreen(executablePath, appRecord) {
  if (!isHttpUrl(executablePath)) return false;
  if (appRecord?.type === 'web') return true;
  return isYouTubeUrl(executablePath);
}

function getWebBrowserProfileDir() {
  const profileDir = path.join(app.getPath('userData'), 'web-browser-profile');
  if (!fs.existsSync(profileDir)) {
    fs.mkdirSync(profileDir, { recursive: true });
  }
  return profileDir;
}

function tryLaunchBrowserFullscreen(url) {
  // Perfil dedicado: si Chrome/Edge ya está abierto, los flags se ignoran sin --user-data-dir
  const profileDir = getWebBrowserProfileDir();
  const args = [
    `--user-data-dir=${profileDir}`,
    `--app=${url}`,
    '--kiosk',
    '--no-first-run',
    '--no-default-browser-check',
  ];

  if (process.platform === 'win32') {
    const browserPaths = [
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(process.env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ];

    for (const browserPath of browserPaths) {
      if (browserPath && fs.existsSync(browserPath)) {
        spawn(browserPath, args, { detached: true, stdio: 'ignore' }).unref();
        return true;
      }
    }
    return false;
  }

  if (process.platform === 'darwin') {
    const browserPaths = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    ];

    for (const browserPath of browserPaths) {
      if (fs.existsSync(browserPath)) {
        spawn(browserPath, args, { detached: true, stdio: 'ignore' }).unref();
        return true;
      }
    }
  }

  return false;
}

function openElectronWebFullscreen(url) {
  if (webMediaWindow && !webMediaWindow.isDestroyed()) {
    webMediaWindow.close();
  }

  webMediaWindow = new BrowserWindow({
    show: false,
    fullscreen: true,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    icon: path.join(__dirname, '../assets/icons/logo.png'),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  attachExternalLinkHandlers(webMediaWindow);
  webMediaWindow.once('ready-to-show', () => {
    webMediaWindow.setFullScreen(true);
    webMediaWindow.show();
  });
  webMediaWindow.webContents.on('did-finish-load', () => {
    if (webMediaWindow && !webMediaWindow.isDestroyed()) {
      webMediaWindow.setFullScreen(true);
    }
  });
  webMediaWindow.loadURL(url);
  webMediaWindow.on('closed', () => {
    webMediaWindow = null;
  });
}

function openWebMediaFullscreen(url) {
  if (tryLaunchBrowserFullscreen(url)) {
    console.log('Web media abierto en navegador a pantalla completa:', url);
    setTimeout(showWebMediaCloseToast, 700);
    return;
  }
  console.log('Navegador no encontrado, usando ventana Electron a pantalla completa:', url);
  openElectronWebFullscreen(url);
  setTimeout(showWebMediaCloseToast, 700);
}

function showWebMediaCloseToast() {
  if (toastOverlayTimer) {
    clearTimeout(toastOverlayTimer);
    toastOverlayTimer = null;
  }
  if (toastOverlayWindow && !toastOverlayWindow.isDestroyed()) {
    toastOverlayWindow.close();
  }

  const display = screen.getPrimaryDisplay();
  const { width: screenWidth, height: screenHeight } = display.workAreaSize;
  const toastWidth = 420;
  const toastHeight = 60;
  const marginBottom = 52;

  toastOverlayWindow = new BrowserWindow({
    width: toastWidth,
    height: toastHeight,
    x: Math.round(display.workArea.x + (screenWidth - toastWidth) / 2),
    y: Math.round(display.workArea.y + screenHeight - toastHeight - marginBottom),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    focusable: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    hasShadow: false,
    show: false,
    ...(process.platform === 'win32' ? { type: 'toolbar' } : {}),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  toastOverlayWindow.setAlwaysOnTop(true, 'screen-saver');
  toastOverlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body {
    width: 100%;
    height: 100%;
    background: transparent;
    overflow: hidden;
    font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif;
  }
  .toast {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    width: 100%;
    height: 100%;
    background: rgba(18, 18, 20, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.12);
    border-radius: 12px;
    box-shadow: 0 8px 32px rgba(0, 0, 0, 0.55);
    animation: slideUp 0.35s ease-out;
  }
  @keyframes slideUp {
    from { opacity: 0; transform: translateY(18px); }
    to { opacity: 1; transform: translateY(0); }
  }
  .icon {
    color: #60A5FA;
    font-size: 18px;
    line-height: 1;
    font-weight: 700;
  }
  .keys { display: flex; align-items: center; gap: 6px; }
  .key {
    background: #2A2A2E;
    border: 1px solid rgba(255, 255, 255, 0.15);
    border-radius: 6px;
    padding: 5px 10px;
    color: #fff;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.5px;
  }
  .plus { color: rgba(255, 255, 255, 0.5); font-size: 14px; font-weight: 600; }
  .label { color: rgba(255, 255, 255, 0.85); font-size: 14px; font-weight: 600; }
</style>
</head>
<body>
  <div class="toast">
    <span class="icon">i</span>
    <div class="keys">
      <span class="key">ALT</span>
      <span class="plus">+</span>
      <span class="key">F4</span>
    </div>
    <span class="label">para cerrar</span>
  </div>
</body>
</html>`;

  toastOverlayWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

  toastOverlayWindow.once('ready-to-show', () => {
    if (toastOverlayWindow && !toastOverlayWindow.isDestroyed()) {
      toastOverlayWindow.showInactive();
    }
  });

  toastOverlayTimer = setTimeout(() => {
    if (toastOverlayWindow && !toastOverlayWindow.isDestroyed()) {
      toastOverlayWindow.close();
    }
    toastOverlayWindow = null;
    toastOverlayTimer = null;
  }, 5000);

  toastOverlayWindow.on('closed', () => {
    toastOverlayWindow = null;
    if (toastOverlayTimer) {
      clearTimeout(toastOverlayTimer);
      toastOverlayTimer = null;
    }
  });
}

function attachExternalLinkHandlers(win) {
  const wc = win.webContents;

  wc.setWindowOpenHandler(({ url }) => {
    if (shouldOpenInDefaultBrowser(url, wc.getURL())) {
      shell.openExternal(url).catch(console.error);
      return { action: 'deny' };
    }
    // steam://, mailto:, discord:, etc. — Chromium no puede renderizarlos,
    // así que se delegan siempre al sistema en vez de abrir una ventana vacía.
    if (isCustomProtocolUrl(url)) {
      shell.openExternal(url).catch(console.error);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  wc.on('will-navigate', (event, url) => {
    if (shouldOpenInDefaultBrowser(url, wc.getURL()) || isCustomProtocolUrl(url)) {
      event.preventDefault();
      shell.openExternal(url).catch(console.error);
    }
  });
}

const epicLocalService = new EpicLocalService();

function getEpicManifestsPath() {
  return epicLocalService.getManifestsPath();
}

function getEpicInstalledGames() {
  return epicLocalService.getInstalledGames();
}

// ── Detección de juegos de Xbox Game Pass y Microsoft Store ──
let xboxGamesCache = [];

function getXboxInstalledGames() {
  if (process.platform !== 'win32') return [];

  const games = [];
  const seenIds = new Set();
  const seenPaths = new Set();

  // 1. Escanear carpetas de instalación de Xbox (<Unidad>:\XboxGames en todas las unidades del sistema)
  const drives = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  for (const d of drives) {
    const xboxDir = `${d}:\\XboxGames`;
    if (!fs.existsSync(xboxDir)) continue;
    try {
      const folders = fs.readdirSync(xboxDir, { withFileTypes: true });
      for (const f of folders) {
        if (!f.isDirectory()) continue;
        const gameFolder = path.join(xboxDir, f.name);
        let configPath = path.join(gameFolder, 'Content', 'MicrosoftGame.Config');
        let contentDir = path.join(gameFolder, 'Content');
        if (!fs.existsSync(configPath)) {
          configPath = path.join(gameFolder, 'MicrosoftGame.Config');
          contentDir = gameFolder;
        }

        if (fs.existsSync(configPath)) {
          try {
            const xml = fs.readFileSync(configPath, 'utf8');
            const titleMatch = xml.match(/DefaultDisplayName="([^"]+)"/i);
            const exeMatch = xml.match(/<Executable[^>]+Name="([^"]+)"/i);
            const logoMatch = xml.match(/(?:Square150x150Logo|StoreLogo|Square44x44Logo)="([^"]+)"/i);
            const identityMatch = xml.match(/<Identity[^>]+Name="([^"]+)"/i);

            const title = titleMatch ? titleMatch[1] : f.name;
            const exeName = exeMatch ? exeMatch[1] : '';
            const helperPath = path.join(contentDir, 'gamelaunchhelper.exe');
            const exePath = exeName ? path.join(contentDir, exeName) : '';
            const launchPath = fs.existsSync(helperPath) ? helperPath : (fs.existsSync(exePath) ? exePath : gameFolder);

            let logoPath = null;
            if (logoMatch && logoMatch[1]) {
              const candidate = path.join(contentDir, logoMatch[1]);
              if (fs.existsSync(candidate)) logoPath = candidate;
            }
            if (!logoPath) {
              for (const name of ['Logo.png', 'StoreLogo.png', 'Square150x150Logo.png', 'LargeLogo.png', 'SmallLogo.png']) {
                const candidate = path.join(contentDir, name);
                if (fs.existsSync(candidate)) {
                  logoPath = candidate;
                  break;
                }
              }
            }

            let icon = null;
            if (logoPath && fs.existsSync(logoPath)) {
              try {
                const ext = path.extname(logoPath).toLowerCase();
                const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
                const b64 = fs.readFileSync(logoPath).toString('base64');
                icon = `data:${mime};base64,${b64}`;
              } catch (_) { }
            }

            const pkgName = identityMatch ? identityMatch[1] : f.name;
            const id = 'xbox_' + pkgName.replace(/[^a-zA-Z0-9_-]/g, '_');

            if (!seenIds.has(id)) {
              seenIds.add(id);
              if (launchPath) seenPaths.add(launchPath.toLowerCase());
              games.push({
                id,
                title,
                installLocation: gameFolder,
                contentDir,
                launchPath,
                logoPath,
                icon,
                packageName: pkgName,
                source: 'xbox',
              });
            }
          } catch (e) {
            console.error('[Xbox] Error leyendo config de', f.name, e.message);
          }
        }
      }
    } catch (e) {
      console.error('[Xbox] Error escaneando', xboxDir, e.message);
    }
  }

  // 2. Escanear paquetes AppX registrados (juegos de Microsoft Store / Xbox Game Pass)
  try {
    const psScript = `
$games = @()
$startApps = @{}
try {
    Get-StartApps | Where-Object { $_.AppID -like '*!*' } | ForEach-Object {
        $startApps[$_.AppID] = $_.Name
    }
} catch {}

Get-AppxPackage | Where-Object { -not $_.IsFramework -and -not $_.IsResourcePackage -and $_.InstallLocation -and (Test-Path $_.InstallLocation) } | ForEach-Object {
    $pkg = $_
    $loc = $pkg.InstallLocation
    $manifestPath = Join-Path $loc 'AppxManifest.xml'
    $cfgPath = Join-Path $loc 'MicrosoftGame.Config'
    if (-not (Test-Path $cfgPath)) {
        $cfgPath = Join-Path $loc 'Content\\MicrosoftGame.Config'
    }
    
    $isGame = $false
    $title = ''
    $appId = ''
    $logoFile = ''
    
    if (Test-Path $cfgPath) {
        $isGame = $true
        try {
            [xml]$cfgXml = Get-Content $cfgPath -Raw -ErrorAction SilentlyContinue
            $title = $cfgXml.Game.ShellVisuals.DefaultDisplayName
            $logoFile = $cfgXml.Game.ShellVisuals.Square150x150Logo
            if (-not $logoFile) { $logoFile = $cfgXml.Game.ShellVisuals.StoreLogo }
        } catch {}
    }
    
    if (Test-Path $manifestPath) {
        $raw = Get-Content $manifestPath -Raw -ErrorAction SilentlyContinue
        if ($raw -match 'windows\\.game' -or $raw -match 'ms-xbl-' -or $raw -match 'Microsoft\\.DirectXRuntime' -or $raw -match 'Category="windows\\.game"') {
            $isGame = $true
        }
        if ($raw -match '<Application\\s+[^>]*Id="([^"]+)"') {
            $appId = $matches[1]
        }
        if (-not $title -and $raw -match '<DisplayName>([^<]+)</DisplayName>') {
            $disp = $matches[1]
            if (-not ($disp -like 'ms-resource:*')) {
                $title = $disp
            }
        }
    }
    
    if ($pkg.Name -like 'Microsoft.XboxGamingOverlay' -or $pkg.Name -like 'Microsoft.GamingServices' -or $pkg.Name -like 'Microsoft.XboxSpeechToTextOverlay') {
        $isGame = $false
    }
    
    if ($isGame) {
        $aumid = ''
        if ($appId) {
            $aumid = $pkg.PackageFamilyName + '!' + $appId
        }
        if (-not $title -and $aumid -and $startApps[$aumid]) {
            $title = $startApps[$aumid]
        }
        if (-not $title) {
            foreach ($k in $startApps.Keys) {
                if ($k.StartsWith($pkg.PackageFamilyName)) {
                    $title = $startApps[$k]
                    if (-not $aumid) { $aumid = $k }
                    break
                }
            }
        }
        if (-not $title) {
            $title = $pkg.Name
        }

        $games += [PSCustomObject]@{
            PackageName = $pkg.Name
            PackageFamilyName = $pkg.PackageFamilyName
            InstallLocation = $loc
            Title = $title
            AppId = $appId
            AUMID = $aumid
            Logo = $logoFile
        }
    }
}
$games | ConvertTo-Json -Compress
`;

    const b64 = Buffer.from(psScript, 'utf16le').toString('base64');
    const raw = execSync(`powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${b64}`, {
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 15000,
    });

    if (raw && raw.trim()) {
      const parsed = JSON.parse(raw.trim());
      const appxList = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of appxList) {
        const pkgName = item.PackageName || item.PackageFamilyName;
        const id = 'xbox_' + pkgName.replace(/[^a-zA-Z0-9_-]/g, '_');
        const aumid = item.AUMID || (item.AppId ? `${item.PackageFamilyName}!${item.AppId}` : '');
        const launchPath = aumid ? `shell:AppsFolder\\${aumid}` : '';

        // Si ya fue detectado por la carpeta XboxGames, enriquecerlo con el AUMID oficial
        const normalizeXboxName = (value) => String(value || '')
          .toLowerCase()
          .replace(/\b(for windows|windows)\b/g, '')
          .replace(/[^a-z0-9]/g, '');
        const appxPackageName = String(item.PackageName || '').toLowerCase();
        const appxFamilyName = String(item.PackageFamilyName || '').toLowerCase();
        const appxTitle = normalizeXboxName(item.Title);

        const existingIdx = games.findIndex(g => {
          const cachedPackageName = String(g.packageName || '').toLowerCase();
          const cachedTitle = normalizeXboxName(g.title);
          const packageMatches = cachedPackageName && appxPackageName && (
            cachedPackageName === appxPackageName ||
            appxFamilyName.startsWith(cachedPackageName + '_') ||
            appxPackageName.startsWith(cachedPackageName + '.') ||
            cachedPackageName.startsWith(appxPackageName + '.')
          );
          const titleMatches = cachedTitle && appxTitle && cachedTitle === appxTitle;
          return g.id === id || packageMatches || titleMatches;
        });

        if (existingIdx !== -1) {
          if (aumid) games[existingIdx].aumid = aumid;
          if (item.PackageFamilyName) games[existingIdx].packageFamilyName = item.PackageFamilyName;
          if (item.PackageName) games[existingIdx].storePackageName = item.PackageName;
          if (!games[existingIdx].installLocation && item.InstallLocation) {
            games[existingIdx].installLocation = item.InstallLocation;
          }
        } else if (!seenIds.has(id)) {
          seenIds.add(id);
          let logoPath = null;
          let icon = null;
          if (item.Logo && item.InstallLocation) {
            const cand = path.join(item.InstallLocation, item.Logo);
            if (fs.existsSync(cand)) {
              logoPath = cand;
              try {
                const ext = path.extname(cand).toLowerCase();
                const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
                const b64 = fs.readFileSync(cand).toString('base64');
                icon = `data:${mime};base64,${b64}`;
              } catch (_) { }
            }
          }
          games.push({
            id,
            title: item.Title || pkgName,
            installLocation: item.InstallLocation,
            contentDir: item.InstallLocation,
            launchPath,
            aumid,
            packageFamilyName: item.PackageFamilyName || '',
            storePackageName: item.PackageName || '',
            logoPath,
            icon,
            packageName: pkgName,
            source: 'xbox',
          });
        }
      }
    }
  } catch (e) {
    console.error('[Xbox] Error escaneando AppX games:', e.message);
  }

  xboxGamesCache = games;
  console.log('[Xbox] Juegos instalados encontrados:', games.length);
  return games;
}

function findXboxGameInstallDir(appIdOrAumidOrPath) {
  if (!appIdOrAumidOrPath) return null;
  const lower = appIdOrAumidOrPath.toLowerCase();

  for (const g of xboxGamesCache) {
    if (g.aumid && g.aumid.toLowerCase() === lower) return g.installLocation || g.contentDir;
    if (g.id && g.id.toLowerCase() === lower) return g.installLocation || g.contentDir;
    if (g.packageName && g.packageName.toLowerCase() === lower) return g.installLocation || g.contentDir;
    if (g.launchPath && g.launchPath.toLowerCase() === lower) return g.installLocation || g.contentDir;
  }

  if (lower.includes('xboxgames')) {
    const parts = path.normalize(appIdOrAumidOrPath).split(path.sep);
    const xboxIdx = parts.findIndex(p => p.toLowerCase() === 'xboxgames');
    if (xboxIdx !== -1 && xboxIdx + 1 < parts.length) {
      return parts.slice(0, xboxIdx + 2).join(path.sep);
    }
  }

  return null;
}

// ── Vigilancia de juegos de Epic lanzados por protocolo ──
// Igual que con steam://rungameid/..., el Epic Games Launcher es quien
// gestiona el proceso real del juego, así que resolvemos la carpeta de
// instalación desde su manifiesto (Data/Manifests/*.item) para poder
// vigilarla y saber cuándo el juego se cierra.
function findEpicGameInstallDir(appName) {
  return epicLocalService.findGameInstallDir(appName);
}

function getSteamInstallPath() {
  if (process.platform === 'win32') {
    try {
      const { execSync } = require('child_process');
      const output = execSync('reg query "HKCU\\Software\\Valve\\Steam" /v SteamPath', {
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'ignore'],
      });
      const match = output.match(/SteamPath\s+REG_SZ\s+(.+)/);
      if (match) return match[1].trim();
    } catch (e) { /* fallback paths below */ }

    const defaults = [
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam'),
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Steam'),
    ];
    for (const candidate of defaults) {
      if (fs.existsSync(path.join(candidate, 'steam.exe'))) return candidate;
    }
  } else if (process.platform === 'linux') {
    const candidates = [
      path.join(process.env.HOME || '', '.steam', 'steam'),
      path.join(process.env.HOME || '', '.local', 'share', 'Steam'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(path.join(candidate, 'steam.sh'))) return candidate;
    }
  } else if (process.platform === 'darwin') {
    const candidate = path.join(process.env.HOME || '', 'Library', 'Application Support', 'Steam');
    if (fs.existsSync(path.join(candidate, 'Steam.app'))) return candidate;
  }
  return null;
}

function parseVdfLibraryPaths(content) {
  const paths = [];
  const regex = /"path"\s+"((?:[^"\\]|\\.)*)"/g;
  let match;
  while ((match = regex.exec(content)) !== null) {
    paths.push(match[1].replace(/\\\\/g, '\\'));
  }
  return paths;
}

function getSteamLibraryFolders(steamPath) {
  const folders = [path.join(steamPath, 'steamapps')];
  const vdfPath = path.join(steamPath, 'steamapps', 'libraryfolders.vdf');

  if (fs.existsSync(vdfPath)) {
    try {
      const content = fs.readFileSync(vdfPath, 'utf8');
      for (const libPath of parseVdfLibraryPaths(content)) {
        folders.push(path.join(libPath, 'steamapps'));
      }
    } catch (e) {
      console.error('Error reading libraryfolders.vdf:', e);
    }
  }

  // Deduplicar por ruta normalizada (case-insensitive en Windows), porque
  // libraryfolders.vdf casi siempre repite la carpeta principal como
  // entrada "0" y el Set() por string no la detecta si difiere el casing.
  const seen = new Set();
  const unique = [];
  for (const folder of folders) {
    const key = process.platform === 'win32'
      ? path.normalize(folder).toLowerCase()
      : path.normalize(folder);
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(folder);
    }
  }
  return unique;
}

// ── Apps de Steam que nunca deben mostrarse (descargas ni biblioteca) ──
const IGNORED_STEAM_APP_IDS = new Set(['228980']); // Steamworks Common Redistributables
const IGNORED_STEAM_NAME_RE = /^steamworks common redistributables/i;
function isIgnoredSteamApp(appId, name) {
  return (
    IGNORED_STEAM_APP_IDS.has(String(appId)) ||
    IGNORED_STEAM_NAME_RE.test(String(name || '').trim())
  );
}

function getInstalledSteamAppIds() {
  const steamPath = getSteamInstallPath();
  if (!steamPath) return [];

  const appIds = new Set();
  const libraryFolders = getSteamLibraryFolders(steamPath);

  // Bits reales de StateFlags (EAppState de SteamKit)
  const STATE_FULLY_INSTALLED = 0x4;
  const STATE_UPDATE_RUNNING = 0x100;
  const STATE_UPDATE_STARTED = 0x400;
  const STATE_VALIDATING = 0x20000;
  const STATE_PREALLOCATING = 0x80000;
  const STATE_DOWNLOADING = 0x100000;
  const STATE_STAGING = 0x200000;
  const STATE_COMMITTING = 0x400000;
  const STILL_WORKING_MASK =
    STATE_UPDATE_RUNNING | STATE_UPDATE_STARTED | STATE_VALIDATING |
    STATE_PREALLOCATING | STATE_DOWNLOADING | STATE_STAGING | STATE_COMMITTING;

  for (const steamappsDir of libraryFolders) {
    if (!fs.existsSync(steamappsDir)) continue;

    try {
      for (const file of fs.readdirSync(steamappsDir)) {
        const match = file.match(/^appmanifest_(\d+)\.acf$/i);
        if (!match) continue;

        const appId = match[1];
        const manifestPath = path.join(steamappsDir, file);

        try {
          const content = fs.readFileSync(manifestPath, 'utf8');
          const get = (key) => {
            const m = content.match(new RegExp('"' + key + '"\\s+"([^"]*)"'));
            return m ? m[1] : '';
          };

          const stateFlags = parseInt(get('StateFlags') || '0', 10) || 0;
          const bytesToDownload = parseInt(get('BytesToDownload') || '0', 10) || 0;
          const bytesDownloaded = parseInt(get('BytesDownloaded') || '0', 10) || 0;
          const downloadingFolder = path.join(steamappsDir, 'downloading', appId);

          const isFullyInstalled = (stateFlags & STATE_FULLY_INSTALLED) !== 0;
          const isStillWorking = (stateFlags & STILL_WORKING_MASK) !== 0;
          const hasPendingBytes = bytesToDownload > 0 && bytesDownloaded < bytesToDownload;
          const hasDownloadingFolder = fs.existsSync(downloadingFolder);

          const appName = get('name');
          if (isIgnoredSteamApp(appId, appName)) continue;

          // Solo lo contamos como "instalado" si Steam lo marca como
          // completamente instalado Y no hay ningún indicio de que
          // todavía se esté descargando/procesando.
          if (isFullyInstalled && !isStillWorking && !hasPendingBytes && !hasDownloadingFolder) {
            appIds.add(appId);
          }
        } catch { /* ignorar manifiesto corrupto/ilegible */ }
      }
    } catch (e) {
      console.error('Error scanning Steam library folder:', steamappsDir, e);
    }
  }

  return Array.from(appIds);
}

function getInstalledSteamAppsDetailed() {
  const steamPath = getSteamInstallPath();
  if (!steamPath) return [];

  const apps = [];
  const seenAppIds = new Set();
  const libraryFolders = getSteamLibraryFolders(steamPath);

  const STATE_FULLY_INSTALLED = 0x4;
  const STATE_UPDATE_RUNNING = 0x100;
  const STATE_UPDATE_STARTED = 0x400;
  const STATE_VALIDATING = 0x20000;
  const STATE_PREALLOCATING = 0x80000;
  const STATE_DOWNLOADING = 0x100000;
  const STATE_STAGING = 0x200000;
  const STATE_COMMITTING = 0x400000;
  const STILL_WORKING_MASK =
    STATE_UPDATE_RUNNING | STATE_UPDATE_STARTED | STATE_VALIDATING |
    STATE_PREALLOCATING | STATE_DOWNLOADING | STATE_STAGING | STATE_COMMITTING;

  for (const steamappsDir of libraryFolders) {
    if (!fs.existsSync(steamappsDir)) continue;

    try {
      for (const file of fs.readdirSync(steamappsDir)) {
        const match = file.match(/^appmanifest_(\d+)\.acf$/i);
        if (!match) continue;

        const appId = match[1];
        if (seenAppIds.has(appId)) continue;

        const manifestPath = path.join(steamappsDir, file);

        try {
          const content = fs.readFileSync(manifestPath, 'utf8');
          const get = (key) => {
            const m = content.match(new RegExp('"' + key + '"\\s+"([^"]*)"'));
            return m ? m[1] : '';
          };

          const stateFlags = parseInt(get('StateFlags') || '0', 10) || 0;
          const bytesToDownload = parseInt(get('BytesToDownload') || '0', 10) || 0;
          const bytesDownloaded = parseInt(get('BytesDownloaded') || '0', 10) || 0;
          const downloadingFolder = path.join(steamappsDir, 'downloading', appId);

          const isFullyInstalled = (stateFlags & STATE_FULLY_INSTALLED) !== 0;
          const isStillWorking = (stateFlags & STILL_WORKING_MASK) !== 0;
          const hasPendingBytes = bytesToDownload > 0 && bytesDownloaded < bytesToDownload;
          const hasDownloadingFolder = fs.existsSync(downloadingFolder);

          if (isFullyInstalled && !isStillWorking && !hasPendingBytes && !hasDownloadingFolder) {
            const name = get('name');
            if (name && !isIgnoredSteamApp(appId, name)) {
              apps.push({ appId, name });
              seenAppIds.add(appId);
            }
          }
        } catch { /* ignorar manifiesto corrupto/ilegible */ }
      }
    } catch (e) {
      console.error('Error scanning Steam library folder (detailed):', steamappsDir, e);
    }
  }

  return apps;
}

// ── Steam download progress tracking (real-time via content_log.txt + fs.watch) ──
const downloadInfoCache = new Map();
const downloadWatchers = [];
const watchedDirs = new Set();

function parseContentLogForDownloads() {
  const steamPath = getSteamInstallPath();
  if (!steamPath) return;

  const logPath = path.join(steamPath, 'logs', 'content_log.txt');
  if (!fs.existsSync(logPath)) return;

  try {
    const stat = fs.statSync(logPath);
    const readSize = Math.min(stat.size, 512 * 1024);
    const fd = fs.openSync(logPath, 'r');
    const buffer = Buffer.alloc(readSize);
    fs.readSync(fd, buffer, 0, readSize, stat.size - readSize);
    fs.closeSync(fd);

    const lines = buffer.toString('utf8').split(/\r?\n/);
    const now = Date.now();

    const parseTs = (line) => {
      const m = line.match(/^\[(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})\]/);
      return m ? new Date(`${m[1]}T${m[2]}`).getTime() : now; // hora local
    };

    // Última velocidad registrada (solo si es reciente, para no arrastrar
    // una velocidad vieja cuando la descarga ya se detuvo)
    let lastSpeed = 0;
    for (let i = lines.length - 1; i >= 0; i--) {
      const m = lines[i].match(/Current download rate:\s*([\d.]+)\s*Mbps/i);
      if (m) {
        lastSpeed = (now - parseTs(lines[i])) < 5 * 60 * 1000 ? parseFloat(m[1]) : 0;
        break;
      }
    }
    const speedBps = (lastSpeed * 1000000) / 8;

    // Último "update started" por AppID
    const appUpdates = new Map();
    for (const line of lines) {
      const m = line.match(/AppID\s+(\d+)\s+update started\s*:\s*download\s+(\d+)\/(\d+)/i);
      if (!m || isIgnoredSteamApp(m[1])) continue;
      appUpdates.set(m[1], {
        downloaded: parseInt(m[2], 10),
        total: parseInt(m[3], 10),
        timestamp: parseTs(line),
      });
    }

    for (const [appId, info] of appUpdates) {
      const cached = downloadInfoCache.get(appId);
      const isNewUpdate = !cached || cached.startTs !== info.timestamp || cached.total !== info.total;
      if (isNewUpdate) {
        const elapsed = Math.max(0, (now - info.timestamp) / 1000);
        downloadInfoCache.set(appId, {
          startTs: info.timestamp,
          total: info.total,
          downloaded: Math.min(info.total, info.downloaded + speedBps * elapsed),
          speed: lastSpeed,
          updated: now,
        });
      }
    }

    // Avanzar la estimación de todas las descargas conocidas
    for (const [, c] of downloadInfoCache) {
      if (c.updated === now) continue;
      c.downloaded = Math.min(c.total, c.downloaded + speedBps * ((now - c.updated) / 1000));
      c.speed = lastSpeed;
      c.updated = now;
    }
  } catch { /* ignore */ }
}

function setupDownloadWatchers() {
  const steamPath = getSteamInstallPath();
  if (!steamPath) return;

  const libraryFolders = getSteamLibraryFolders(steamPath);
  for (const steamappsDir of libraryFolders) {
    if (watchedDirs.has(steamappsDir) || !fs.existsSync(steamappsDir)) continue;
    watchedDirs.add(steamappsDir);

    try {
      const watcher = fs.watch(steamappsDir, { persistent: false }, (_eventType, filename) => {
        if (filename && filename.startsWith('appmanifest_') && filename.endsWith('.acf')) {
          parseContentLogForDownloads();
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send('steam-download-updated');
          }
        }
      });
      downloadWatchers.push(watcher);
    } catch { /* ignore */ }
  }
}

function broadcastDownloadProgress() {
  parseContentLogForDownloads();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('steam-download-updated');
  }
}

function getSteamDownloadProgress() {
  const steamPath = getSteamInstallPath();
  if (!steamPath) return [];

  const downloads = [];
  const seenAppIds = new Set(); // defensa extra por si algo se cuela duplicado
  const libraryFolders = getSteamLibraryFolders(steamPath);

  parseContentLogForDownloads();

  // Bits reales de StateFlags (EAppState de SteamKit)
  const STATE_UPDATE_RUNNING = 0x100;
  const STATE_UPDATE_PAUSED = 0x200;
  const STATE_UPDATE_STARTED = 0x400;
  const STATE_VALIDATING = 0x20000;
  const STATE_PREALLOCATING = 0x80000;
  const STATE_DOWNLOADING = 0x100000;
  const STATE_STAGING = 0x200000;
  const STATE_COMMITTING = 0x400000;

  for (const steamappsDir of libraryFolders) {
    if (!fs.existsSync(steamappsDir)) continue;

    try {
      const files = fs.readdirSync(steamappsDir);
      for (const file of files) {
        const match = file.match(/^appmanifest_(\d+)\.acf$/);
        if (!match) continue;

        const appId = match[1];
        if (seenAppIds.has(appId)) continue; // ya lo procesamos desde otra carpeta duplicada

        const manifestPath = path.join(steamappsDir, file);

        try {
          const content = fs.readFileSync(manifestPath, 'utf8');
          const get = (key) => {
            const m = content.match(new RegExp('"' + key + '"\\s+"([^"]*)"'));
            return m ? m[1] : '';
          };

          const name = get('name');
          if (isIgnoredSteamApp(appId, name)) continue;
          const bytesToDownload = parseInt(get('BytesToDownload') || '0', 10) || 0;
          const bytesDownloaded = parseInt(get('BytesDownloaded') || '0', 10) || 0;
          const bytesToStage = parseInt(get('BytesToStage') || '0', 10) || 0;
          const bytesStaged = parseInt(get('BytesStaged') || '0', 10) || 0;
          const stateFlags = parseInt(get('StateFlags') || '0', 10) || 0;

          const downloading = (stateFlags & (STATE_DOWNLOADING | STATE_PREALLOCATING | STATE_UPDATE_RUNNING | STATE_UPDATE_STARTED)) !== 0;
          const validating = (stateFlags & STATE_VALIDATING) !== 0;
          const paused = (stateFlags & STATE_UPDATE_PAUSED) !== 0;
          const isStaging = (stateFlags & (STATE_STAGING | STATE_COMMITTING)) !== 0;

          const downloadingFolder = path.join(steamappsDir, 'downloading', appId);
          const hasDownloadingFolder = fs.existsSync(downloadingFolder);

          const realTimeInfo = downloadInfoCache.get(appId);

          // Datos reales del manifiesto
          const manifestTotal = isStaging && bytesToStage > 0 ? bytesToStage : bytesToDownload;
          const manifestDone = isStaging && bytesToStage > 0 ? bytesStaged : bytesDownloaded;
          const manifestFrac = manifestTotal > 0 ? manifestDone / manifestTotal : 0;

          // Estimación en vivo (solo mientras realmente descarga)
          const rt = (!isStaging && !paused) ? realTimeInfo : null;
          const estFrac = rt && rt.total > 0 ? rt.downloaded / rt.total : 0;

          let frac;
          if (manifestFrac > 0) {
            // El manifiesto manda; la estimación solo lo "adelanta" hasta un 3 %
            frac = rt ? Math.min(Math.max(manifestFrac, estFrac), manifestFrac + 0.03) : manifestFrac;
          } else {
            frac = estFrac;
          }
          frac = Math.min(1, Math.max(0, frac));

          const total = manifestTotal > 0 ? manifestTotal : (rt?.total || realTimeInfo?.total || 0);
          const downloaded = Math.round(total * frac);
          const percent = frac * 100;
          const downloadSpeed = paused ? 0 : (rt?.speed || 0);

          const isActive = downloading || validating || paused || isStaging || hasDownloadingFolder;

          if (isActive) {
            seenAppIds.add(appId);
            downloads.push({
              appId, name,
              bytesToDownload: total,
              bytesDownloaded: downloaded,
              bytesToStage, bytesStaged,
              stateFlags,
              downloading: downloading || hasDownloadingFolder,
              validating, paused, percent, downloadSpeed,
            });
          }
        } catch { /* ignore malformed manifest */ }
      }
    } catch { /* ignore unreadable directory */ }
  }

  return downloads;
}

// Cuando el sistema (o una herramienta externa como Omniconsola) intenta
// abrir una segunda instancia del launcher, Electron dispara este evento en
// la instancia YA existente en vez de dejar que la nueva instancia arranque
// su propia ventana. En vez de ignorarlo, restauramos/enfocamos la ventana
// actual — así, si el launcher estaba minimizado por tener un juego abierto,
// simplemente se muestra de nuevo en lugar de quedar duplicado.
app.on('second-instance', () => {
  restoreMainWindow();
  hideTrayIcon();
});

app.whenReady().then(async () => {
  initDB();
  loadMetadataCache();
  startStoreBackend();
  startMediaSessionsBridge();
  setupDownloadWatchers();

  // Pre-calentar el Cloudflare Worker silenciosamente para eliminar la latencia de cold start
  fetch(`${WORKER_API_BASE}/`).catch(() => { });

  // Iniciar descarga offline de arte en segundo plano para juegos existentes (con retraso para no saturar al inicio)
  setTimeout(() => {
    migrateExistingGamesMedia();
  }, 15000);

  // Servidor http local para el build de producción (ver comentario junto
  // a createLocalStaticServer más arriba). En dev no hace falta: se usa
  // http://localhost:8081 servido por Expo.
  if (app.isPackaged) {
    try {
      localServerPort = await createLocalStaticServer(distPath);
      console.log('[LocalServer] Build de producción servida en http://127.0.0.1:' + localServerPort);
    } catch (err) {
      console.error('[LocalServer] No se pudo iniciar el servidor local, cayendo de vuelta a file:// (los embeds de YouTube probablemente fallarán):', err.message);
    }
  }

  // Backup timer: re-parse content_log.txt every 4 seconds for smooth progress
  downloadParseInterval = setInterval(() => {
    broadcastDownloadProgress();
  }, 2000);

  // Registrar protocolo personalizado para cargar imágenes locales y videos de forma segura
  // Usamos protocol.handle para mejor soporte en versiones recientes de Electron
  protocol.handle('local-file', async (request) => {
    try {
      const urlWithoutScheme = request.url.replace(/^local-file:\/+/i, '');
      if (urlWithoutScheme.startsWith('data:')) {
        return net.fetch(urlWithoutScheme);
      }
      let filePath = decodeURIComponent(urlWithoutScheme);

      // En Windows, las rutas pueden venir como /C:/ o C/ o C:/
      if (process.platform === 'win32') {
        if (filePath.startsWith('/')) filePath = filePath.slice(1);
        if (/^[a-zA-Z]\//.test(filePath)) {
          filePath = filePath[0] + ':' + filePath.slice(1);
        }
      }

      // Convertimos la ruta a un formato de URL de archivo válido
      const fileUrl = pathToFileURL(path.normalize(filePath)).toString();
      return net.fetch(fileUrl);
    } catch (err) {
      console.error('Protocol error:', err);
      return new Response('Error loading local file', { status: 500 });
    }
  });

  // ── Registro modular de handlers IPC (electron/ipc/*) ─────────────────
  const ipcState = {
    get mainWindow() { return mainWindow; },
    set mainWindow(v) { mainWindow = v; },
    get overlayWindow() { return overlayWindow; },
    set overlayWindow(v) { overlayWindow = v; },
    get overlayEnabled() { return overlayEnabled; },
    set overlayEnabled(v) { overlayEnabled = v; },
    get overlayCombo() { return overlayCombo; },
    set overlayCombo(v) { overlayCombo = v; },
    get launcherPlayBehavior() { return launcherPlayBehavior; },
    set launcherPlayBehavior(v) { launcherPlayBehavior = v; },
    get activeGameInfo() { return activeGameInfo; },
    set activeGameInfo(v) { activeGameInfo = v; },
    get gameBackgrounded() { return gameBackgrounded; },
    set gameBackgrounded(v) { gameBackgrounded = v; },
    get activeSteamCreds() { return activeSteamCreds; },
    set activeSteamCreds(v) { activeSteamCreds = v; },
    get highRefreshMode() { return highRefreshMode; },
    set highRefreshMode(v) { highRefreshMode = v; },
    get xboxGamesCache() { return xboxGamesCache; },
    set xboxGamesCache(v) { xboxGamesCache = v; },
    get wps5WebMediaHint() { return wps5WebMediaHint; },
    set wps5WebMediaHint(v) { wps5WebMediaHint = v; },
  };

  const epicAccountService = new EpicAccountService({
    userDataPath: app.getPath('userData'),
    safeStorage,
    BrowserWindow,
    getMainWindow: () => mainWindow,
    localService: epicLocalService,
  });
  const epicCatalogService = new EpicCatalogService({
    userDataPath: app.getPath('userData'),
    accountService: epicAccountService,
    localService: epicLocalService,
  });
  const epicLibraryService = new EpicLibraryService({
    userDataPath: app.getPath('userData'),
    dbPath,
    accountService: epicAccountService,
    localService: epicLocalService,
    catalogService: epicCatalogService,
    onLibraryUpdated: (epicGames) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('epic:library-updated', epicGames);
      }
    },
  });

  registerAllIpcHandlers({
    app,
    BrowserWindow,
    ipcMain,
    dialog,
    shell,
    state: ipcState,
    PERF_SETTINGS_PATH,
    WORKER_API_BASE,
    dbPath,
    gameSessionManager,
    achievementNotifierService,
    epicLocalService,
    epicAccountService,
    epicCatalogService,
    epicLibraryService,
    trophyPollerMap,
    activeGameWatchers,
    getDisplayRefreshInfo,
    toLocalFileUri,
    getOrCreateThumbnail,
    fetchMediaSessionsForRenderer,
    sendMediaControlAction,
    isExternalUrl,
    getEpicInstalledGames,
    getXboxInstalledGames,
    getInstalledSteamAppIds,
    getInstalledSteamAppsDetailed,
    getSteamDownloadProgress,
    fetchRawgFullData,
    fetchIgdbFullData,
    fetchSteamGridFullData,
    pickBestIgdbMatch,
    downloadAndCacheMedia,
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
    stopTrophyPoller,
    disableOverlayHotkey,
    stopGamepadOverlayListener,
    restoreMainWindow,
    enableOverlayHotkey,
    startGamepadOverlayListener,
    resolveXinputWatcherPath,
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
    refocusLauncherAfterGame,
    isProcessRunningUnderDir,
  });

  createWindow();

  // Cargar configuración de overlay del usuario guardado (persistencia entre reinicios).
  // Si no hay usuario con configuración, se mantienen los valores por defecto (enabled=true, combo=SELECT_START).
  try {
    const dbData = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    const users = dbData.users || [];
    const savedUser = users.find((u) => u && u.settings && typeof u.settings.overlayEnabled === 'boolean');
    if (savedUser) {
      overlayEnabled = savedUser.settings.overlayEnabled;
      if (savedUser.settings.overlayCombo) {
        overlayCombo = savedUser.settings.overlayCombo;
      }
      console.log(`[Overlay] Config cargada del usuario "${savedUser.id || '?'}": enabled=${overlayEnabled}, combo=${overlayCombo}`);
    } else {
      console.log('[Overlay] Sin usuario guardado con configuración de overlay, usando valores por defecto');
    }
  } catch (err) {
    console.warn('[Overlay] No se pudo cargar configuración desde db:', err.message);
  }

  // Inicializar overlay en arranque si está habilitado
  if (overlayEnabled) {
    enableOverlayHotkey();
    startGamepadOverlayListener();
  }

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  stopStoreBackend();
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  stopStoreBackend();
  stopMediaSessionsBridge();
  hideTrayIcon();
  disableOverlayHotkey();
  stopGamepadOverlayListener();
  globalShortcut.unregisterAll();
  showWindowsTaskbar(); // red de seguridad: nunca dejar la taskbar oculta al salir
  if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.destroy();
  stopAllTrophyPollers(); // detener todos los pollers de logros activos
  for (const id of Array.from(activeGameWatchers.keys())) {
    stopSteamGameWatch(id);
  }
  gameSessionManager.finish('application-quit');
  if (downloadParseInterval) {
    clearInterval(downloadParseInterval);
    downloadParseInterval = null;
  }
  for (const watcher of downloadWatchers) {
    try { watcher.close(); } catch { /* ignore */ }
  }
  downloadWatchers.length = 0;
});