# Epic Download Button & Progress Tracking — Investigation Report

## Summary

Steam has a complete download-state pipeline: it detects installed apps via `installedSteamAppIds` (a `Set<string>` polled from ACF manifests), shows "Descargar" on the button when an app is not in that set, and tracks live progress by parsing `content_log.txt` + `appmanifest_*.acf` files every 2 s, broadcasting results to the renderer over `get-steam-download-progress`. Epic has the `isInstalled` boolean on every game record, the `getGameActionKind` function already returns `'download'` for uninstalled Epic games, and clicking the button already opens `com.epicgames.launcher://…?action=install`. What **does not exist** yet is any post-click progress tracking: there is no equivalent of `getSteamDownloadProgress` for Epic, no polling hook, and the launcher never re-syncs `isInstalled` automatically after the Epic Launcher finishes installing a game.

---

## 1. How Steam determines installed vs not installed

**File:** `services/steamLaunchService.ts` — `isSteamGameInstalled()`

```ts
// steamLaunchService.ts:30-35
export function isSteamGameInstalled(
  item: { id: string },
  installedAppIds: Set<string> | readonly string[] | null | undefined
): boolean {
  const appId = getSteamAppId(item);
  if (!appId || !installedAppIds) return true;
  if (installedAppIds instanceof Set) return installedAppIds.has(appId);
  return installedAppIds.includes(appId);
}
```

The source of truth is `installedSteamAppIds`, a `Set<string>` populated by `hooks/useSteamSync.ts` via `electronAPI.getSteamInstalledApps()` (IPC channel `get-steam-installed-apps`). The main process function `getInstalledSteamAppIds()` reads `appmanifest_*.acf` files from every Steam library folder looking for `"StateFlags"` having the `STATE_FULLY_INSTALLED` bit (0x4). The result lands in `useSteamSync` and is passed through the entire component tree as a prop named `installedSteamAppIds`.

**Epic** uses a different mechanism: a boolean field `isInstalled` on each game object in `database.json`, written by `EpicLibraryService.mergeEpicGamesIntoDatabase()`. It is `true` when a matching `.item` manifest was found in `%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests` at last sync time (`EpicLocalService.getInstalledGames()`). **This field is not refreshed automatically** — it only updates on the next `epic:sync-library` call.

---

## 2. How the Download button appears for Steam games

**File:** `services/steamLaunchService.ts` — `getGameActionKind()`

```ts
// steamLaunchService.ts (around line 90-100)
if (isSteamGame(item) && installedSteamAppIds && !isSteamGameInstalled(item, installedSteamAppIds)) {
  return 'download';
}
```

`getGameActionKind()` returns `'download'` when a Steam game's appId is absent from `installedSteamAppIds`. `getGameActionLabel()` maps that to the `t('action.download')` string. This label is computed in two places:

- `components/GameInfoPanel.tsx` line ~338: `getGameActionLabel(activeItem, installedSteamAppIds, { … })`
- `app/(tabs)/index.tsx` line ~2681: same call for the main carousel button

Both receive `installedSteamAppIds` as a prop drilled from `useSteamSync`.

For **Epic**, `getGameActionKind()` checks:

```ts
// steamLaunchService.ts (around line 80-83)
if (isEpicGame(item as any) && !isEpicGameInstalled(item as any)) {
  return resolveEpicInstallPath(item as any) ? 'download' : 'notInstalled';
}
```

`isEpicGameInstalled()` reads `item.isInstalled !== false` (`epicLaunchService.ts:29`). So **the "Descargar" label already appears for uninstalled Epic games**, provided `isInstalled` is `false` in the stored record.

---

## 3. Steam download progress tracking

**Architecture:**

1. **Main process** (`electron/main.js` ~line 3259): `getSteamDownloadProgress()` reads `content_log.txt` and all `appmanifest_*.acf` files in every Steam library, parses `StateFlags`, `BytesDownloaded`, `BytesToDownload`, `DownloadThrottleKbps`, and computes `percent` + `downloadSpeed`. A timer (`broadcastDownloadProgress`, ~line 3252) fires every 2 s and emits `steam-download-updated` to the renderer window.

2. **IPC bridge** (`electron/ipc/steam.js` line 40–45): `get-steam-download-progress` handle returns `getSteamDownloadProgress()` synchronously on request.

3. **Preload** (`electron/preload.js` line 81–87): exposes `getSteamDownloadProgress()` (invoke) and `onSteamDownloadUpdated(callback)` (listener).

4. **Hook** (`hooks/useSteamDownloads.ts`): `useSteamDownloads(2000)` calls `electronAPI.getSteamDownloadProgress()` immediately and then either subscribes to `onSteamDownloadUpdated` push events (preferred) or falls back to `setInterval` every 2 s. It tracks completions by diffing the previous poll map.

5. **Integration** (`hooks/useSteamSync.ts` line ~121–139): `useSteamDownloads()` is called; its `downloads` array is turned into `downloadsByAppId: Map<string, SteamDownloadItem>` and `downloadingSteamGames: ConsoleItem[]` (Steam games currently being downloaded shown at the top of the carousel).

6. **UI** (`app/(tabs)/index.tsx` line ~2672–2673): `activeDownload` is derived by looking up the active carousel item's Steam appId in `downloadsByAppId`. It is passed to `GameInfoPanel` which shows a progress bar instead of the Play button when it is non-null.

7. **Downloads panel** (`components/DownloadsExpandedCard.tsx`): calls `useSteamDownloads(2000)` directly to render the full download list with progress bars and speed.

**All items in the download UI are hardcoded with the `"Steam"` platform badge** — there is no Epic entry in `DownloadsExpandedCard`.

---

## 4. Epic: does the Download button exist and what happens on click?

**Yes, the button already renders** (see §2). When `isInstalled === false` and `appName` is known, `resolveEpicInstallPath()` builds:

```
com.epicgames.launcher://apps/<namespace>:<catalogItemId>:<appName>?action=install
```

(`epicLaunchService.ts:46–55`)

`handleLaunchApp` in `app/(tabs)/index.tsx` (line ~1805–1820) intercepts this case:

```ts
if (isEpicGame(targetItem) && !isEpicGameInstalled(targetItem)) {
  const installUrl = resolveEpicInstallPath(targetItem);
  if (!installUrl) {
    toastService.show(t('epic.notInstalledToast'));
    return;
  }
  soundService.playActivation();
  void window.electronAPI.openExternalUrl(installUrl);
  toastService.show(t('epic.openingInstallerToast', { gameTitle: targetItem.title }), { … });
  return;
}
```

This opens the Epic Games Launcher via `shell.openExternal` (IPC `open-external-url`). The launcher opens its own install dialog. **The launcher process then returns immediately** — there is no subsequent polling, no re-sync, and no state change in `database.json` until the user manually triggers `epic:sync-library` again.

---

## 5. Epic install URL scheme

`epicLaunchService.ts:buildEpicInstallUrl()` produces:

- With namespace + catalogItemId: `com.epicgames.launcher://apps/<ns>:<catId>:<appName>?action=install`
- Without: `com.epicgames.launcher://apps/<appName>?action=install`

This is the standard EGL deep-link that opens the launcher and pre-populates the install dialog. It is functionally equivalent to what Heroic Games Launcher and Playnite use for the same purpose.

---

## 6. Epic progress tracking — current state and what's available

**Currently:** Nothing. After clicking "Descargar" the launcher has no mechanism to know:
- whether the install is in progress
- what percentage has downloaded
- when it finishes (and `isInstalled` should flip to `true`)

**What can be polled on Windows to detect Epic install progress:**

| Source | What it provides | Reliability |
|--------|-----------------|-------------|
| `%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests\*.item` | Appears when install completes; `bIsIncompleteInstall` field present during partial install | Reliable for completion detection |
| `EpicLocalService.getInstalledGames()` | Already implemented — detects all installed games from manifests | Re-runnable, already in codebase |
| `%LocalAppData%\com.epicgames.eglv2\download\activity.json` | Contains `kind: "installed"` entries — already read by `EpicLocalService.getEglV2InstalledSignals()` | Present on EGL v2 only |
| `%LocalAppData%\com.epicgames.eglv2\cache\disk-size-cache.json` | `bytes` field per app — grows during download | Approximate progress only |
| Registry: `HKLM\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\<appName>` | Added after install completes | Completion only |
| `%ProgramData%\Epic\EpicGamesLauncher\Data\Manifests\*.item` → `bIsIncompleteInstall: true` + `InstallSize` vs actual folder size | Can estimate % by comparing folder size to `InstallSize` | Rough, available during install |

The most practical approach is a **poll of `EpicLocalService.getInstalledGames()`** every few seconds after an install is initiated. When the appName appears in the returned list, `isInstalled` can flip to `true` and the button changes to "Jugar" without a full library sync. Progress percentage can be approximated from `disk-size-cache.json` or folder-vs-manifest-size comparison.

---

## 7. IPC channels: Epic vs Steam

| Channel | Transport | Direction | Purpose |
|---------|-----------|-----------|---------|
| `get-steam-installed-apps` | invoke | R→M | Returns `Set<string>` of fully-installed Steam appIds |
| `get-steam-download-progress` | invoke | R→M | Returns array of active Steam downloads with percent/speed |
| `steam-download-updated` | push | M→R | Fired every ~2 s when downloads are active |
| `get-epic-installed-games` | invoke | R→M | Returns array from `EpicLocalService.getInstalledGames()` |
| `epic:sync-library` | invoke | R→M | Full sync: manifests + account API, updates database.json |
| `epic:get-sync-status` | invoke | R→M | Returns current sync phase (syncing / done / error) |
| `epic:library-updated` | push | M→R | Fired after `syncLibrary()` completes with the new game list |

**Missing for Epic download tracking:** There is no equivalent of `get-steam-download-progress` for Epic. No periodic poll of local manifest files is initiated when an install starts, and there is no IPC channel that broadcasts Epic install progress.

---

## Conclusions and Recommendations

### What already works
- The "Descargar" button renders for uninstalled Epic games (via `getGameActionKind` → `'download'`).
- Clicking it opens the Epic Games Launcher install dialog via the `com.epicgames.launcher://` URL scheme.
- A toast appears acknowledging the action.

### What is broken / missing
1. **No install-progress tracking.** After the user starts an install in the EGL window, the launcher never knows about it. The game's `isInstalled` stays `false` indefinitely.
2. **No automatic re-sync after install.** Even when the install finishes, the button stays "Descargar" until the user manually syncs.
3. **`DownloadsExpandedCard` is Steam-only.** It calls `useSteamDownloads` and hardcodes the "Steam" badge; it cannot show Epic downloads.

### Recommended fixes (do not implement — plan only)

**A. Poll `getInstalledGames()` after install is initiated**

In the main process, after `open-external-url` is called with an `?action=install` URL, start a lightweight interval (e.g., 5 s) that calls `EpicLocalService.getInstalledGames()`. When the target `appName` appears (or `bIsIncompleteInstall` disappears from its `.item` manifest), emit an `epic:install-completed` push event with the appName. Stop the interval after completion or after a timeout (e.g., 2 hours).

**B. Approximate progress via manifest `bIsIncompleteInstall` + folder size**

While an install is in progress, an `.item` file exists in the Manifests directory with `"bIsIncompleteInstall": true`. Its `InstallSize` field gives the expected final size. The actual install folder size (computed with `fs.stat` recursively or via `EpicLocalService.getEglV2InstalledSignals()` → `disk-size-cache.json`) divided by `InstallSize` gives an approximate percentage. This can be broadcast as a simplified progress object on a new IPC channel (e.g., `get-epic-install-progress`).

**C. Auto-resync on `epic:install-completed`**

When the renderer receives `epic:install-completed`, call `epicLibraryService.syncLibrary()` for the affected user. This flips `isInstalled` to `true` in `database.json` and triggers `epic:library-updated`, which the renderer already listens to in `useSteamSync.ts` to update the game list.

**D. Add Epic entries to `DownloadsExpandedCard`**

Create a parallel `useEpicInstalls` hook (analogous to `useSteamDownloads`) that listens to `get-epic-install-progress` / `epic:install-completed` events. Pass its data to `DownloadsExpandedCard` alongside `useSteamDownloads` results, rendering items with an "Epic" platform badge.

**E. No change needed for the button label logic**

`getGameActionKind` and `getGameActionLabel` already handle the Epic `'download'` case. The only issue is that `isInstalled` does not flip back to `true` after install — fixed by recommendation C.
