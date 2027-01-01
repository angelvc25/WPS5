const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getApps: () => ipcRenderer.invoke('get-apps'),
  getUsers: () => ipcRenderer.invoke('get-users'),
  saveApp: (appData) => ipcRenderer.invoke('save-app', appData),
  saveUsers: (users) => ipcRenderer.invoke('save-users', users),
  launchApp: (id, path, launchArgs, artwork) => ipcRenderer.invoke('launch-app', id, path, launchArgs, artwork),
  selectFile: () => ipcRenderer.invoke('select-file'),
  listImportFiles: (folder, kind) => ipcRenderer.invoke('list-import-files', folder, kind),
  selectImage: () => ipcRenderer.invoke('select-image'),
  selectVideo: () => ipcRenderer.invoke('select-video'),
  selectAudio: () => ipcRenderer.invoke('select-audio'),
  updateApp: (appData) => ipcRenderer.invoke('update-app', appData),
  closeApp: () => ipcRenderer.invoke('close-app'),
  powerAction: (action) => ipcRenderer.invoke('power-action', action),
  fetchGameData: (title) => ipcRenderer.invoke('fetch-game-data', title),
  fetchIgdbAssets: (title) => ipcRenderer.invoke('fetch-igdb-assets', title),
  fetchSteamGridData: (title) => ipcRenderer.invoke('fetch-steamgrid-data', title),
  fetchSteamGridAssets: (title) => ipcRenderer.invoke('fetch-steamgrid-assets', title),
  fetchRawgGameData: (title) => ipcRenderer.invoke('fetch-rawg-game-data', title),
  fetchRawgScreenshots: (title) => ipcRenderer.invoke('fetch-rawg-screenshots', title),
  fetchRawgVideos: (title) => ipcRenderer.invoke('fetch-rawg-videos', title),
  fetchIgdbVideos: (title) => ipcRenderer.invoke('fetch-igdb-videos', title),
  getStorageInfo: () => ipcRenderer.invoke('get-storage-info'),
  openScreenshots: () => ipcRenderer.invoke('open-screenshots'),
  openGameLocation: (path) => ipcRenderer.invoke('open-game-location', path),
  deleteApp: (id) => ipcRenderer.invoke('delete-app', id),
  fetchNews: () => ipcRenderer.invoke('fetch-news'),
  fetchSteamPage: (params) => ipcRenderer.invoke('fetch-steam-page', params),
  fetchSteamSpecials: (term, language) => ipcRenderer.invoke('fetch-steam-specials', term, language),
  selectCaptureFolder: () => ipcRenderer.invoke('select-capture-folder'),
  getLatestCapture: (folderPath) => ipcRenderer.invoke('get-latest-capture', folderPath),
  listFolderImages: (folderPath) => ipcRenderer.invoke('list-folder-images', folderPath),
  getDefaultWallpaperFolder: () => ipcRenderer.invoke('get-default-wallpaper-folder'),
  getDefaultCaptureFolder: () => ipcRenderer.invoke('get-default-capture-folder'),
  listFolderAvatars: (folderPath) => ipcRenderer.invoke('list-folder-avatars', folderPath),
  getDefaultAvatarFolder: () => ipcRenderer.invoke('get-default-avatar-folder'),
  openExternalUrl: (url) => ipcRenderer.invoke('open-external-url', url),
  steamLogin: () => ipcRenderer.invoke('steam-login'),
  getSteamInstalledApps: () => ipcRenderer.invoke('get-steam-installed-apps'),
  getSteamInstalledAppsDetailed: () => ipcRenderer.invoke('get-steam-installed-apps-detailed'),
  getEpicInstalledGames: () => ipcRenderer.invoke('get-epic-installed-games'),
  epicGetAccountStatus: (userId) => ipcRenderer.invoke('epic:get-account-status', { userId }),
  epicLogin: (userId) => ipcRenderer.invoke('epic:login', { userId }),
  epicLogout: (userId) => ipcRenderer.invoke('epic:logout', { userId }),
  epicSyncLibrary: (userId, options) => ipcRenderer.invoke('epic:sync-library', { userId, options }),
  epicGetSyncStatus: (userId) => ipcRenderer.invoke('epic:get-sync-status', { userId }),
  epicGetLibrarySettings: (userId) => ipcRenderer.invoke('epic:get-library-settings', { userId }),
  epicUpdateLibrarySettings: (userId, settings) => ipcRenderer.invoke('epic:update-library-settings', { userId, settings }),
  epicGetStoredGames: () => ipcRenderer.invoke('epic:get-stored-games'),
  onEpicLibraryUpdated: (callback) => {
    const listener = (_event, games) => callback(games);
    ipcRenderer.on('epic:library-updated', listener);
    return () => ipcRenderer.removeListener('epic:library-updated', listener);
  },
  getXboxInstalledGames: () => ipcRenderer.invoke('get-xbox-installed-games'),
  getInstalledPrograms: () => ipcRenderer.invoke('get-installed-programs'),
  detectEmulatorExe: (exeNames) => ipcRenderer.invoke('detect-emulator-exe', exeNames),
  scanRoms: (dir, extensions, specialFiles) => ipcRenderer.invoke('scan-roms', dir, extensions, specialFiles),
  onGameClosed: (callback) => {
    const listener = (_event, id) => callback(id);
    ipcRenderer.on('game-closed', listener);
    return () => ipcRenderer.removeListener('game-closed', listener);
  },
  onLauncherSuspended: (callback) => {
    const listener = (_event, suspended) => callback(suspended);
    ipcRenderer.on('launcher-suspended', listener);
    return () => ipcRenderer.removeListener('launcher-suspended', listener);
  },
  onAppUpdated: (callback) => {
    const listener = (_event, app) => callback(app);
    ipcRenderer.on('app-updated', listener);
    return () => ipcRenderer.removeListener('app-updated', listener);
  },
  cacheMediaUrl: (url) => ipcRenderer.invoke('cache-media-url', url),
  khinsiderSearch: (query) => ipcRenderer.invoke('khinsider-search', query),
  khinsiderGetAlbum: (albumUrl) => ipcRenderer.invoke('khinsider-get-album', albumUrl),
  khinsiderGetTrackAudio: (trackPageUrl) => ipcRenderer.invoke('khinsider-get-track-audio', trackPageUrl),
  khinsiderDownloadTrack: (audioUrl) => ipcRenderer.invoke('khinsider-download-track', audioUrl),
  removeGameClosedListener: () => ipcRenderer.removeAllListeners('game-closed'),
  getMediaSessions: () => ipcRenderer.invoke('get-media-sessions'),
  mediaControl: (action, target) => ipcRenderer.invoke('media-control', action, target),
  getSteamDownloadProgress: () => ipcRenderer.invoke('get-steam-download-progress'),
  onSteamDownloadUpdated: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('steam-download-updated', listener);
    return () => ipcRenderer.removeListener('steam-download-updated', listener);
  },
  getEpicInstallProgress: () => ipcRenderer.invoke('get-epic-install-progress'),
  onEpicInstallProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('epic-install-progress', listener);
    return () => ipcRenderer.removeListener('epic-install-progress', listener);
  },
  onEpicInstallCompleted: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('epic:install-completed', listener);
    return () => ipcRenderer.removeListener('epic:install-completed', listener);
  },
  onMediaSessionsChanged: (callback) => {
    const listener = (_event, sessions) => callback(sessions);
    ipcRenderer.on('media-sessions-changed', listener);
    return () => ipcRenderer.removeListener('media-sessions-changed', listener);
  },
  // ── Logros de juegos PC manuales (detecta AppID automáticamente desde el exe) ─
  getPcGameAchievements: (exePath, steamApiKey, lang) =>
    ipcRenderer.invoke('get-pc-game-achievements', exePath, steamApiKey, lang),
  // ── Logros de juegos externos (emuladores Steam + GreenLuma) ──────────────
  // Devuelve un NormalizedSummary (mismo shape que SteamGameAchievementsSummary)
  // o null si no se encuentran datos en disco/registro.
  getExternalAchievements: (appId, steamApiKey, lang) =>
    ipcRenderer.invoke('get-external-achievements', appId, steamApiKey, lang),
  // ── Trofeos RPCS3 vía NPcommID directo ────────────────────────────────────
  // rpcs3Dir: carpeta raíz de RPCS3 (contiene rpcs3.exe + dev_hdd0/)
  // npCommId: NPcommID del juego ("NPWR00001-A", etc.)
  getRpcs3Trophies: (rpcs3Dir, npCommId) =>
    ipcRenderer.invoke('get-rpcs3-trophies', rpcs3Dir, npCommId),
  // ── Trofeos RPCS3 resolviendo desde un .lnk ───────────────────────────────
  // lnkPath:  ruta al .lnk del juego PS3
  // rpcs3Dir: carpeta raíz de RPCS3 configurada en Settings
  resolveRpcs3LnkTrophies: (lnkPath, rpcs3Dir) =>
    ipcRenderer.invoke('resolve-rpcs3-lnk-trophies', lnkPath, rpcs3Dir),
  resolveRpcs3RomTrophies: (romPath, rpcs3Dir, titleHint) =>
    ipcRenderer.invoke('resolve-rpcs3-rom-trophies', romPath, rpcs3Dir, titleHint),
  // ── RetroAchievements (juegos clásicos: PS1, PS2, SNES, N64, GBA, etc.) ──
  // gameTitle: título del juego en el launcher
  // platform:  string de plataforma (e.g. "ps2", "snes", "gba")
  // username:  nombre de usuario de RetroAchievements (puede ser vacío para solo ver logros)
  // apiKey:    API Key de RetroAchievements del usuario
  getRetroAchievements: (gameTitle, platform, username, apiKey) =>
    ipcRenderer.invoke('get-retro-achievements', gameTitle, platform, username, apiKey),
  // ── Overlay ─────────────────────────────────────────────────────────────
  getActiveGameInfo: () => ipcRenderer.invoke('get-active-game-info'),
  closeCurrentGame: (installDir) => ipcRenderer.invoke('close-current-game', installDir),
  setOverlayPause: enabled => ipcRenderer.invoke('set-overlay-pause', enabled),
  onOverlayPauseFailed: callback => {
    const listener = () => callback();
    ipcRenderer.on('overlay-pause-failed', listener);
    return () => ipcRenderer.removeListener('overlay-pause-failed', listener);
  },
  hideOverlay: () => ipcRenderer.invoke('hide-overlay'),
  toggleOverlay: () => ipcRenderer.invoke('toggle-overlay'),
  setOverlaySettings: (settings) => ipcRenderer.invoke('set-overlay-settings', settings),
  getOverlaySettings: () => ipcRenderer.invoke('get-overlay-settings'),
  captureOverlayCombo: () => ipcRenderer.invoke('capture-overlay-combo'),
  setLauncherPlayBehavior: (behavior) => ipcRenderer.invoke('set-launcher-play-behavior', behavior),
  getLauncherPlayBehavior: () => ipcRenderer.invoke('get-launcher-play-behavior'),
  showMainWindowToSwitchGame: () => ipcRenderer.invoke('show-main-window-to-switch-game'),
  quitToDesktop: () => ipcRenderer.invoke('quit-to-desktop'),
  overlayReady: () => ipcRenderer.send('overlay-ready'),
  onGameMinimized: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('overlay-game-minimized', listener);
    return () => ipcRenderer.removeListener('overlay-game-minimized', listener);
  },
  onOverlayShown: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('overlay-shown', listener);
    return () => ipcRenderer.removeListener('overlay-shown', listener);
  },

  returnToHome: () => ipcRenderer.invoke('return-to-home'),
  resumeGame: () => ipcRenderer.invoke('resume-game'),
  getActiveGameSession: () => ipcRenderer.invoke('get-active-game-session'),
  onGameBackgrounded: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('game-backgrounded', listener);
    return () => ipcRenderer.removeListener('game-backgrounded', listener);
  },
  // ── Trofeos en tiempo real ────────────────────────────────────────────────
  // El main process notifica al renderer cuando detecta un logro desbloqueado
  // durante la sesión de juego. El renderer reproduce el sonido.
  onTrophyUnlocked: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('trophy-unlocked', listener);
    return () => ipcRenderer.removeListener('trophy-unlocked', listener);
  },
  // Envía las credenciales Steam del perfil activo al main process para que
  // pueda iniciar el poller de logros sin acceder al localStorage del renderer.
  setActiveSteamCredentials: (creds) => ipcRenderer.invoke('set-active-steam-credentials', creds),
  // Muestra una notificación de trofeo desde el renderer (p.ej. al cerrar el juego).
  showTrophyNotification: (achievement, gameInfo) => ipcRenderer.invoke('show-trophy-notification', achievement, gameInfo),
  // ── Configuración y Test de Notificaciones de Trofeos estilo PS5 ─────────
  getTrophyNotificationConfig: () => ipcRenderer.invoke('ach-notifier:get-config'),
  setTrophyNotificationConfig: (cfg) => ipcRenderer.invoke('ach-notifier:set-config', cfg),
  testTrophyNotification: (rarity, lang) => ipcRenderer.invoke('ach-notifier:test-trophy', rarity, lang),
  setAppLanguage: (lang) => ipcRenderer.send('ach-notifier:set-language', lang),
  getTrophyThemes: () => ipcRenderer.invoke('ach-notifier:get-themes'),
  importTrophyTheme: () => ipcRenderer.invoke('ach-notifier:import-theme'),
  exportTrophyTheme: () => ipcRenderer.invoke('ach-notifier:export-theme'),
  pickTrophyAssetFile: (type) => ipcRenderer.invoke('ach-notifier:pick-file', type),
  resetTrophyConfig: () => ipcRenderer.invoke('ach-notifier:reset-config'),
  // ── Splash Videos (SteamDeckRepo) ─────────────────────────────────────────
  // Descarga un video de boot/suspend desde SteamDeckRepo y lo guarda en
  // userData/WConsole/splash/{boot|suspend}.webm. Devuelve
  // { success, path } o { success: false, error }.
  downloadSplashVideo: (url, target) => ipcRenderer.invoke('download-splash-video', url, target),
  // ── Audio packs (DeckThemes) ────────────────────────────────────────────
  // Descarga y extrae un zip de DeckThemes a userData/WConsole/audio/<packId>/.
  // Devuelve { success, dir, files, packJson } o { success: false, error }.
  downloadDeckAudioPack: (url, packId, kind) => ipcRenderer.invoke('download-deck-audio-pack', url, packId, kind),
  // Borra la carpeta de un pack instalado. Solo acepta rutas dentro de audio/.
  removeDeckAudioPack: (dir) => ipcRenderer.invoke('remove-deck-audio-pack', dir),
  // ── Galería de medios ────────────────────────────────────────────────────
  deleteImageFile: (filePath) => ipcRenderer.invoke('delete-image-file', filePath),
  // ── Info de GPU / Aceleración por hardware ──────────────────────────────
  getGpuInfo: () => ipcRenderer.invoke('get-gpu-info'),
  // ── Info de displays / frecuencia de refresco (alto refresco) ───────────
  // Devuelve { displays, primaryRefreshRate, targetRefreshRate,
  // highRefreshMode, highRefreshApplied }.
  networkStatus: () => ipcRenderer.invoke('wps-network-status'),
  setInterfaceOnline: enabled => ipcRenderer.invoke('wps-interface-online', enabled),
  openDeviceSettings: page => ipcRenderer.invoke('wps-device-settings', page),
  openDateTimeSettings: () => ipcRenderer.invoke('open-date-time-settings'),
  consoleStartup: (enabled) => ipcRenderer.invoke('console-startup', enabled),
  getDisplayInfo: () => ipcRenderer.invoke('get-display-info'),
  // Cambia el modo de alto refresco ('auto' | 'on' | 'off'). El switch de
  // Chromium solo se puede aplicar al arrancar: requiere reiniciar.
  setHighRefreshMode: (mode) => ipcRenderer.invoke('set-high-refresh-mode', mode),
  // ── Batería de mandos PlayStation (DualShock 4 / DualSense) vía HID ─────────
  // Devuelve [{ vendorId, productId, model, battery (0..1 | null), charging, wired }].
  getPsBatteries: () => ipcRenderer.invoke('get-ps-batteries'),
  // ── Dispositivos de salida de audio en Windows ────────────────────────────
  getAudioOutputDevices: () => ipcRenderer.invoke('get-audio-output-devices'),
  setAudioOutputDevice: (deviceId) => ipcRenderer.invoke('set-audio-output-device', deviceId),
});

// ── Detección de ventana overlay ────────────────────────────────────────────
// Antes usábamos un preload.js separado (preloadOverlay.js) que hacía
// `require('./preload.js')`. Bajo preload en modo sandbox (default en
// Electron moderno), el `require()` disponible es un shim restringido que
// SOLO resuelve módulos nativos de Node/Electron — no archivos locales
// propios — así que ese require fallaba con "module not found" y mataba
// el preload completo en silencio.
//
// En su lugar, usamos un único preload.js para ambas ventanas y detectamos
// si esta ventana es el overlay leyendo `process.argv`, que se puebla con
// lo que pasemos en `webPreferences.additionalArguments` al crear el
// BrowserWindow del overlay en main.js. `process.argv` sí está disponible
// en preload sandboxeado (es parte del objeto `process` polyfilleado).
if (process.argv.includes('--wps5-overlay')) {
  contextBridge.exposeInMainWorld('WPS5_OVERLAY', true);
}
