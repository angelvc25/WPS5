# Epic Game Launch Behavior Investigation

## Summary Answer

When an Epic game is launched and `findEpicGameInstallDir` succeeds, the launch flow is correct and the launcher should suspend. The bug occurs specifically when `findEpicGameInstallDir(epicAppName)` returns `null` — the Electron IPC handler in `library.js` falls back to opening the URL externally and returns `{ success: true, suspended: false }` instead of `{ success: true, suspended: true }`. The renderer interprets `suspended: false` as a non-persistent launch and clears the locked/launch-screen state after 5 seconds. Additionally, `soundService.stopBackground()` is only called inside the `.then()` callback of `launchApp` — it IS called even when `suspended: false` — but `soundService.pauseBackground()` / muting only happens via the `launcher-suspended` IPC event, which is only sent by `suspendLauncherForGame()`, which is only called inside `startSteamGameWatch` once the game process is detected. If `startSteamGameWatch` is never started (because `installDir` is null), the music muting event is never sent.

**Root cause:** `findEpicGameInstallDir` fails to resolve the install directory for the game, causing the `launch-app` handler to return `suspended: false`. The renderer then clears the launch screen after 5 seconds, and the `launcher-suspended` event is never emitted, so music continues and the UI unlocks.

---

## Evidence

### 1. The `handleLaunchApp` flow in `app/(tabs)/index.tsx`

**File:** `app/(tabs)/index.tsx`, starting at line 1740.

For an installed Epic game, `resolveSteamLaunchPath` (via `resolveEpicLaunchPath`) returns a URL like:

```
com.epicgames.launcher://apps/namespace%3AcatalogItemId%3AappName?action=launch&silent=true
```

This URL does **not** start with `http`, so the `if (launchPath.startsWith('http'))` branch at line ~1853 is skipped. Execution falls into the main `doFadeThenLaunch` block (line ~1872).

```typescript
// Lines 1838-1844: state is set for ALL platforms before the URL-type branch
soundService.playActivation();
launchFadeToBlack.value = 0;
setLaunchingItem(targetItem);     // ← launch screen shown
setIsLaunching(true);              // ← launcher locked
```

Then at lines ~1877-1915, `electronAPI.launchApp(id, launchPath, launchArgs)` is called inside `doFadeThenLaunch`. The `.then()` callback:

```typescript
// Lines 1883-1905 (the .then() after launchApp resolves)
soundService.stopBackground();      // ← music stops here (direct call)
// ... UI cleanup ...
if (!result?.suspended) {
  setTimeout(() => {
    setIsLaunching(false);           // ← launch screen CLEARED after 5s
    setLaunchingItem(null);
    launchFadeToBlack.value = 0;
  }, 5000);
}
// When result.suspended === true: setIsLaunching is NEVER cleared by the renderer.
// The main process sends 'game-closed' when the game exits, which the renderer
// uses to know when to unlock. But that only happens if startSteamGameWatch was started.
```

**Key observation:** When `suspended: true`, `setIsLaunching(false)` is never called from the renderer side — the launcher stays locked. When `suspended: false`, `setIsLaunching` is cleared after 5 seconds. The `soundService.stopBackground()` call happens in both cases, but `soundService.pauseBackground()` / muting only happens via the `launcher-suspended` IPC event (see Section 5).

---

### 2. The `launch-app` IPC handler in `electron/ipc/library.js`

**File:** `electron/ipc/library.js`, lines 445–470.

```javascript
// Lines 445-470
const epicRunMatch = executablePath.match(/^com\.epicgames\.launcher:\/\/apps\/([^?]+)\?action=launch/i);
if (epicRunMatch) {
  if (appRecord && appRecord.isInstalled === false) {
    return { success: false, error: 'epic-game-not-installed' };
  }
  const rawAppParam = decodeURIComponent(epicRunMatch[1]);
  const epicAppName = rawAppParam.includes(':') ? rawAppParam.split(':').pop() : rawAppParam;
  const installDir = findEpicGameInstallDir(epicAppName);  // ← key lookup
  if (!installDir) {
    // *** FALLBACK PATH — no startSteamGameWatch, no suspension ***
    console.warn('[Epic] No se pudo resolver la carpeta de instalación de', epicAppName, '- el launcher no se suspenderá');
    shell.openExternal(executablePath).catch(console.error);
    return { success: true, suspended: false };             // ← BUG TRIGGER
  }
  // *** HAPPY PATH — full suspension ***
  shell.openExternal(executablePath).catch(console.error);
  startSteamGameWatch(id, epicAppName, installDir, 'Epic', {
    title: appRecord?.title,
    image: resolveAppRecordThumbnail(appRecord),
  });
  return { success: true, suspended: true };
}
```

When `findEpicGameInstallDir` returns `null`:
- `startSteamGameWatch` is NOT called → no process watcher → no `suspendLauncherForGame()` → no `launcher-suspended` IPC event.
- Returns `{ success: true, suspended: false }` → renderer clears the launch screen after 5 seconds.

---

### 3. `findEpicGameInstallDir` / `EpicLocalService.findGameInstallDir`

**File:** `electron/main.js`, line 2929:
```javascript
function findEpicGameInstallDir(appName) {
  return epicLocalService.findGameInstallDir(appName);
}
```

**File:** `electron/services/epic/EpicLocalService.js`, lines 630–646:
```javascript
findGameInstallDir(appNameOrComposite) {
  const raw = String(appNameOrComposite).trim();
  const targetAppName = raw.includes(':') ? raw.split(':').pop() : raw;
  const lowerTarget = targetAppName.toLowerCase();
  const installed = this.getInstalledGames();
  const found = installed.find((g) => g.appName.toLowerCase() === lowerTarget);
  if (found?.installDir) return found.installDir;

  const appList = this.getInstalledAppList();
  const fallbackApp = appList.find(
    (a) => a?.AppName && String(a.AppName).toLowerCase() === lowerTarget
      && a.InstallLocation && this.fs.existsSync(a.InstallLocation)
  );
  return fallbackApp ? path.normalize(fallbackApp.InstallLocation) : null;
}
```

The function extracts the `appName` from the composite `namespace:catalogItemId:appName` string (takes the last segment after `:`). It first queries the in-memory installed games list from `useSteamSync`/`epicLibraryService`, then falls back to reading Epic's local `AppList` manifests. If the game's `installDir` field is missing or the manifest is not in the cache, it returns `null`.

The IPC handler in `library.js` itself also strips the last `:` segment before calling `findEpicGameInstallDir` (line ~452: `const epicAppName = rawAppParam.includes(':') ? rawAppParam.split(':').pop() : rawAppParam`), so both layers do this parsing independently — the input to `findGameInstallDir` is already the bare `appName`.

**Likely failure mode:** The `epicLocalService` cache may not be populated at launch time, or the game's `installDir` is missing from the stored manifest. This causes the lookup to return `null` despite the game being installed, triggering the fallback path that skips suspension.

---

### 4. The Steam launch path (working correctly)

**File:** `electron/ipc/library.js`, lines 430–443:
```javascript
const steamRunMatch = executablePath.match(/^steam:\/\/rungameid\/(\d+)$/i);
if (steamRunMatch) {
  const appId = steamRunMatch[1];
  shell.openExternal(executablePath).catch(console.error);
  const installDir = findSteamGameInstallDir(appId);
  if (!installDir) {
    console.warn('[Steam] No se pudo resolver...el launcher no se suspenderá');
    return { success: true, suspended: false };
  }
  startSteamGameWatch(id, appId, installDir, 'Steam', { ... });
  return { success: true, suspended: true };
}
```

Steam has the same `findSteamGameInstallDir` → `startSteamGameWatch` pattern, with the same fallback `suspended: false` if `installDir` is not found. The difference is that for Steam, `findSteamGameInstallDir` reads from Steam's `libraryfolders.vdf` and `appmanifest_<appId>.acf` files, which are well-structured and reliably available, so it succeeds much more consistently than the Epic equivalent.

---

### 5. The `suspendLauncherForGame` / music mute flow

**File:** `electron/main.js`, lines 1994–2028.

```javascript
function suspendLauncherForGame(sourceLabel = 'Steam') {
  // 1. Throttle background rendering
  mainWindow.webContents.setBackgroundThrottling(true);
  // 2. Send 'launcher-suspended' true → renderer pauses video + music
  mainWindow.webContents.send('launcher-suspended', true);
  // 3. Pause background tasks (MediaSessions, download progress)
  pauseBackgroundTasksForGame();
  // 4. Memory purge
  // ...
  if (launcherPlayBehavior === 'minimize') { mainWindow.minimize(); }
  else if (launcherPlayBehavior === 'background') { /* stay open */ }
  // else: 'hide' (default) — mainWindow.hide()
}
```

This is only called from inside `startSteamGameWatch` once the game process is first detected running (line ~2239). If `startSteamGameWatch` is never called (Epic `installDir` lookup fails), `suspendLauncherForGame` is never called, so the `launcher-suspended` event is never sent.

**File:** `app/(tabs)/index.tsx`, lines 1955–1979 (the renderer side):
```typescript
electronAPI.onLauncherSuspended(async (suspended: boolean) => {
  if (suspended) {
    document.querySelectorAll('video').forEach(v => v.pause());
    soundService.pauseBackground();
    await soundService.setBackgroundMuted(true);   // ← music muted here
    void stopFocusAudio(false);
  } else {
    // resume ...
  }
});
```

Music muting happens only via this `launcher-suspended` event. `soundService.stopBackground()` in the `.then()` callback (line 1884) stops playback immediately, but if the launcher unlocks after 5 seconds (when `suspended: false`), background music resumes because `soundService.playBackground()` is called when the suspended=false event fires. Without the `launcher-suspended` event, the music plays through.

---

### 6. The install path (working, different branch)

**File:** `app/(tabs)/index.tsx`, lines 1806–1821:
```typescript
if (isEpicGame(targetItem as any) && !isEpicGameInstalled(targetItem as any)) {
  const installUrl = resolveEpicInstallPath(targetItem as any);
  if (!installUrl) { toastService.show(...); return; }
  soundService.playActivation();
  if (Platform.OS === 'web' && (window as any).electronAPI?.openExternalUrl) {
    void (window as any).electronAPI.openExternalUrl(installUrl);
  } else {
    void Linking.openURL(installUrl);
  }
  toastService.show(t('epic.openingInstallerToast', ...));
  return;  // ← early return; NO setIsLaunching(true), NO launch screen
}
```

The install path (`action=install`) correctly calls `openExternalUrl` and returns early **without** setting the locked state. This is correct because the launcher should stay interactive during a download. This path is NOT the one being reported as broken.

---

## Divergence Point

The bug is in `electron/ipc/library.js` around line 457:

```
findEpicGameInstallDir(epicAppName)
         ↓ returns null
shell.openExternal(url) — game opens
return { success: true, suspended: false }   ← UI unlocks after 5s, music plays
```

Versus the working path when installDir resolves:

```
findEpicGameInstallDir(epicAppName)
         ↓ returns "/path/to/game"
shell.openExternal(url) — game opens
startSteamGameWatch(...) — process watcher starts
  → detects game running → suspendLauncherForGame()
    → sends 'launcher-suspended' true → music muted
    → behavior: minimize/background/hide applied
return { success: true, suspended: true }   ← UI stays locked until game exits
```

---

## Conclusions and Recommended Fixes

### Fix 1 (Primary): Improve `findGameInstallDir` reliability in EpicLocalService

**File:** `electron/services/epic/EpicLocalService.js`, `findGameInstallDir` method.

The fallback to `getInstalledAppList()` should work if the manifest files exist, but the in-memory cache from `getInstalledGames()` may not be populated at the time `launch-app` is called. Add a forced re-read from disk when both lookups return null:

```javascript
findGameInstallDir(appNameOrComposite) {
  // ... existing logic ...
  // If both caches miss, force a fresh scan of Epic manifests from disk
  const refreshed = this._readManifestsFromDisk();  // new: direct disk read
  const fromDisk = refreshed.find(m => m.appName.toLowerCase() === lowerTarget);
  return fromDisk?.installDir ? path.normalize(fromDisk.installDir) : null;
}
```

### Fix 2 (Fallback): Handle `suspended: false` for Epic games in the renderer

**File:** `app/(tabs)/index.tsx`, lines 1900–1904.

When `result.suspended` is false but the item is an Epic game, do not clear the launch screen immediately — the game is still running, the launcher just couldn't attach a watcher. At minimum, keep the launch screen visible longer, and explicitly stop the music:

```typescript
if (!result?.suspended) {
  // Epic games may succeed without a watcher; keep the screen up longer
  const clearDelay = isEpicGame(targetItem as any) ? 15000 : 5000;
  setTimeout(() => {
    setIsLaunching(false);
    setLaunchingItem(null);
    launchFadeToBlack.value = 0;
  }, clearDelay);
}
```

This is a mitigation, not a true fix. The real fix is Fix 1.

### Fix 3 (Root fix): If `installDir` is null, attempt a sync before falling back

**File:** `electron/ipc/library.js`, lines 455–465.

Before returning `suspended: false`, try a synchronous re-scan of the Epic manifests to get the installDir:

```javascript
const installDir = findEpicGameInstallDir(epicAppName)
  || epicLocalService.findGameInstallDirFromDisk(epicAppName);  // new direct-read method
if (!installDir) {
  shell.openExternal(executablePath).catch(console.error);
  return { success: true, suspended: false };
}
```

### Fix 4 (Enhancement): Emit `launcher-suspended` even when `suspended: false`

**File:** `electron/ipc/library.js` after the Epic fallback block.

If `installDir` lookup fails and we cannot track the game, still emit `launcher-suspended` true so the renderer mutes audio and enters background mode — with a timeout to auto-recover after a generous duration (e.g. 60s) if the game is not detected via `game-closed`:

```javascript
if (!installDir) {
  shell.openExternal(executablePath).catch(console.error);
  // Suspend UI even without a watcher
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('launcher-suspended', true);
    // Auto-recover after 60s if no game-closed event fires
    setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('launcher-suspended', false);
        mainWindow.webContents.send('game-closed', id);
      }
    }, 60000);
  }
  return { success: true, suspended: false };
}
```

---

## File/Symbol Reference

| File | Relevant location |
|---|---|
| `app/(tabs)/index.tsx` | Line 1740: `handleLaunchApp` definition |
| `app/(tabs)/index.tsx` | Lines 1806–1821: Epic install early return (no lock) |
| `app/(tabs)/index.tsx` | Lines 1838–1844: `setIsLaunching(true)` / `setLaunchingItem` for all games |
| `app/(tabs)/index.tsx` | Lines 1853–1872: `startsWith('http')` branch (not taken for `com.epicgames.launcher://`) |
| `app/(tabs)/index.tsx` | Lines 1877–1915: `doFadeThenLaunch` → `launchApp` → `result.suspended` check |
| `app/(tabs)/index.tsx` | Lines 1954–1979: `onLauncherSuspended` handler (mutes music) |
| `electron/ipc/library.js` | Lines 445–470: `launch-app` Epic branch; `findEpicGameInstallDir` → `startSteamGameWatch` or fallback |
| `electron/main.js` | Lines 1994–2028: `suspendLauncherForGame` (sends `launcher-suspended` true, applies behavior) |
| `electron/main.js` | Lines 2097–2242: `startSteamGameWatch` (process watcher; calls `suspendLauncherForGame` on first detection) |
| `electron/services/epic/EpicLocalService.js` | Lines 630–646: `findGameInstallDir` |
| `services/epicLaunchService.ts` | `buildEpicRunUrl`, `resolveEpicLaunchPath` (builds `com.epicgames.launcher://` URL) |
| `services/steamLaunchService.ts` | `resolveSteamLaunchPath` (called in renderer to get the URL to pass to `launchApp`) |
