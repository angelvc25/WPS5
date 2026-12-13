# Epic Install Tracking — Bug Investigation Report

## Executive Summary

Three distinct root-cause bugs were found:

1. **Wrong game name + percent stuck at 0%** — `startEpicInstallTracker` is called with `appName` for both the `appName` and `title` arguments (the real display title is never passed). Additionally, `InstallSize` from the Epic manifest is usually 0 at download start, so the percent calculation always returns 0.

2. **Progress bar not showing in GameInfoPanel / Download button stays** — `activeEpicInstall` is looked up with `activeItemForDownload.appName`, but Epic games coming from the uninstalled-game list have no `appName` field set by `resolveEpicInstallPath` (the URL only encodes `appName` inside the path; the `ConsoleItem.appName` field is what matters). The lookup therefore returns `null` even while the tracker is running. Because `activeEpicInstall` is `null`, `GameInfoPanel` falls through to the Download button.

3. **`isInstalled` not updated after install completes** — The `finish()` function in `EpicInstallTracker` calls `epicLibraryService.syncLibrary('default', {})`, which writes updated `isInstalled: true` to `database.json` and then calls `this.onLibraryUpdated(merged.epicGames)`, which sends `epic:library-updated` to the renderer. The renderer hook (`useSteamSync`) already listens to this event and re-applies the game list. This path is **complete on paper**, but the auto-sync that runs at startup (4.5 s delay) sets `epicAutoSyncInFlightRef.current = true` and the `onEpicLibraryUpdated` listener inside the Phase-1 effect short-circuits when that ref is true (line `if (cancelled || !Array.isArray(updatedGames) || epicAutoSyncInFlightRef.current) return;`). Additionally, since the tracker always calls `syncLibrary('default', {})` without the user's actual Epic account tokens it may fall back to a local-only scan that sets `isInstalled` correctly — but only if `epicLocalService.getInstalledGames()` picks up the new manifest before the flag `bIsIncompleteInstall` is gone. If the tracker fires its final poll and the manifest scan races, the sync may still see the game as incomplete and emit a list where `isInstalled` remains `false`.

---

## Bug 1 — Wrong game name and 0% progress

### Root cause A: `title` passed as `appName`

**File:** `electron/ipc/system.js`

```js
// Line 337
startEpicInstallTracker(appName, appName, epicLocalService, epicLibraryService, mainWindow);
//                        ^^^^^^  ^^^^^^
//                        arg 1   arg 2 (title) — same value
```

The `open-external-url` IPC handler extracts `appName` from the install URL correctly (last colon-separated segment of the encoded path), but then passes `appName` as both the first and second argument. `startEpicInstallTracker`'s signature is:

```js
function startEpicInstallTracker(appName, title, epicLocalService, epicLibraryService, mainWindow)
```

So the tracker stores `title = appName` (e.g. `"Fortnite"` or `"b2d2fd5b4e7a4f4e96ee7f1a4b1a0ad6"`). Every `broadcast()` call and every entry in `getEpicInstallTrackers()` carries that raw `appName` as the display title. `useEpicInstalls.ts` stores the item as-is; `DownloadsExpandedCard.tsx` renders `item.title` at **line 304** — which is the `appName` string, not the human-readable game name.

**What is needed:** pass the game's real display title. The `open-external-url` handler does not receive the title from the renderer; it must be added to the call site.

**Call site in renderer** — `services/epicLaunchService.ts`, `resolveEpicInstallPath()`:

```ts
// epicLaunchService.ts lines 72-75
export function resolveEpicInstallPath(item: EpicLaunchableItem | null | undefined): string | undefined {
  if (!item || !isEpicGame(item) || isEpicGameInstalled(item)) return undefined;
  const appName = getEpicAppName(item);
  return appName ? buildEpicInstallUrl(appName, item.namespace, item.catalogItemId) : undefined;
}
```

The URL that reaches `open-external-url` is `com.epicgames.launcher://apps/<ns>:<catId>:<appName>?action=install`. The title is never embedded in the URL.

**Fix required:** embed the title in the URL as a query parameter (e.g. `&title=...`) or send it via a separate IPC call before/after `openExternalUrl`. The simplest approach is to add a `&title=<encodedTitle>` parameter to `buildEpicInstallUrl` and read it back in `system.js`.

---

### Root cause B: `InstallSize` is 0 at download start, so percent is always 0

**File:** `electron/services/epic/EpicInstallTracker.js`, `poll()` function:

```js
// Lines 118-124
const installSize = Number(manifestData.InstallSize || 0);
// ...
const percent = installSize > 0
  ? Math.min(99, Math.round((bytesDownloaded / installSize) * 100))
  : 0;                // ← always hits this branch when size is unknown
```

Epic's `.item` manifest is written early in the installation process, but `InstallSize` is only filled once Epic has fully resolved the download manifest. For the first several polls (sometimes the entire download depending on game), `InstallSize` is `0` or absent, making the denominator zero and the percent always `0`.

**Evidence:** `readManifestItem()` reads the first `.item` file for the given `appName` with no retry or fallback; there is no alternative size source.

**Fix required:** when `installSize` is 0, attempt to derive a rough total from an alternative source (e.g., re-reading `InstallSize` from the manifest after a few polls) or display an indeterminate progress state rather than a stuck `0%`. A secondary improvement is to show a spinner/indeterminate bar when `installSize === 0` instead of a frozen progress bar.

---

## Bug 2 — Progress bar not showing in GameInfoPanel

### Root cause: `downloadsByAppName` lookup uses a field that is not set for uninstalled items

**File:** `app/(tabs)/index.tsx`, lines 2676–2679:

```ts
const activeEpicInstall = activeItemForDownload && (activeItemForDownload as any).appName
  ? downloadsByAppName.get((activeItemForDownload as any).appName) ?? null
  : null;
```

This correctly reads `.appName` from the `ConsoleItem`. For Epic games already in the library this field is set during `formatEpicList()` in `useSteamSync.ts`:

```ts
// useSteamSync.ts (inside formatEpicList)
const appName = g.appName || String(id).replace(/^epic_/, '');
return { ..., appName, ... };
```

However, the tracker is started via `open-external-url` with the raw `appName` extracted from the install URL. The `appName` stored in the tracker map is the last segment of the encoded path, e.g. `"Fortnite"`. The `ConsoleItem.appName` for uninstalled games is populated from `database.json` via `fetchStoredEpicGames`. If the game was added via Epic account sync, `appName` matches. But **if the launcher derives `appName` from the URL segment** and the item in the game list uses a different casing or format, the `Map.get()` call misses.

More critically: when the user clicks "Descargar" for an uninstalled game, `resolveEpicInstallPath` builds the install URL using `item.appName` (from the `ConsoleItem`). The same `appName` is encoded into the URL, and `system.js` extracts it back via regex. So the keys *should* match — **unless** `ConsoleItem.appName` is undefined/null for some items.

Checking `formatEpicList`:
```ts
const appName = g.appName || String(id).replace(/^epic_/, '');
```
If `g.appName` is falsy (some games from the stored DB may lack the field), `appName` is derived from the `id`. But the tracker `appName` comes from parsing the install URL: `segments[segments.length - 1]` of the decoded composite. If those two paths produce different strings (e.g. `"fortnite"` vs `"Fortnite"` or `"epic_fortnite"` minus prefix vs the raw name), the map lookup fails silently.

**Additionally:** even when keys match perfectly, there is a timing window. The tracker is started on the main process when `open-external-url` returns. The renderer calls `useEpicInstalls.getEpicInstallProgress()` on mount only. If the component that uses `downloadsByAppName` mounted before the tracker started, it misses the initial seed. It then depends entirely on the `epic-install-progress` push event arriving and updating the map — which works, but only after the first 5-second poll interval.

**Fix required:**
1. Ensure `appName` is always populated on `ConsoleItem` for Epic games (normalize to the same casing used by the tracker).
2. The tracker should fire one immediate `broadcast()` with an initial `percent: 0` before the first 5-second poll (this already exists as `poll()` is called once immediately, but the renderer may not be listening yet). The preload's `onEpicInstallProgress` subscription in `useEpicInstalls` is registered in a `useEffect` that runs after mount — which is fine, but the initial seed from `getEpicInstallProgress()` IPC call also runs after mount, so the race is bounded to one React commit.

---

## Bug 3 — `isInstalled` not updated after install completes

### Path from tracker to renderer

**Step 1 — tracker `finish()` calls `syncLibrary`:**

`electron/services/epic/EpicInstallTracker.js`, lines 86–90:
```js
function finish() {
  // ...
  epicLibraryService.syncLibrary('default', {}).catch((err) => {
    console.warn('[Epic] Auto-resync failed:', err.message);
  });
}
```

**Step 2 — `syncLibrary` writes DB and calls `onLibraryUpdated`:**

`EpicLibraryService.js`, line 743:
```js
this.onLibraryUpdated(merged.epicGames);
```

**Step 3 — `onLibraryUpdated` sends IPC push:**

`electron/main.js`, lines 3477–3481:
```js
onLibraryUpdated: (epicGames) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('epic:library-updated', epicGames);
  }
},
```

**Step 4 — renderer listener in `useSteamSync.ts`:**

```ts
const removeEpicUpdatedListener = (window as any).electronAPI?.onEpicLibraryUpdated
  ? (window as any).electronAPI.onEpicLibraryUpdated((updatedGames: any[]) => {
    if (cancelled || !Array.isArray(updatedGames) || epicAutoSyncInFlightRef.current) return;
    void applyEpicGamesAndEnrichMissing(updatedGames, false, () => cancelled);
    onEpicSyncedRef.current?.();
  })
  : null;
```

### Root cause A: `epicAutoSyncInFlightRef` guard blocks the update

The startup auto-sync (Phase 2 effect in `useSteamSync.ts`) sets `epicAutoSyncInFlightRef.current = true` before the 4.5 s delay fires and sets it back to `false` in the `finally` block. But if a game install completes while this sync is in flight (or if the timer hasn't fired yet and the guard is already `true` from a prior run), the `onEpicLibraryUpdated` listener returns early:

```ts
if (cancelled || !Array.isArray(updatedGames) || epicAutoSyncInFlightRef.current) return;
//                                                ^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^^
//                                                silently drops the update if startup sync is running
```

**File:** `hooks/useSteamSync.ts`, Phase-1 `useEffect`, inside the `onEpicLibraryUpdated` callback. The guard was added to prevent the live-push from racing with the startup sync, but it has the side-effect of swallowing the post-install library update if the two overlap.

### Root cause B: `syncLibrary` called without Epic account tokens → `isInstalled` may still be `false`

`EpicInstallTracker.finish()` calls `syncLibrary('default', {})`. The `syncLibrary` implementation tries to contact the Epic account API; if the user is not logged in (or the tokens expired), it falls back to `localGamesMap` only. The critical path in `mergeEpicGamesIntoDatabase` sets `isInstalled: Boolean(incoming.isInstalled)`. For the game that just installed, the manifest `bIsIncompleteInstall` should now be absent (that is what triggered `finish()`), so `epicLocalService.getInstalledGames()` should return it. The race, however, is:

1. `poll()` sees the manifest without `bIsIncompleteInstall` → calls `finish()`.
2. `finish()` immediately calls `syncLibrary`.
3. `syncLibrary` calls `epicLocalService.getInstalledGames()`, which re-reads the manifests directory.
4. Epic's launcher may still be writing the final manifest at this exact moment.

If the manifest scan in step 3 completes before Epic finishes writing, the game might not appear in `installedGames` yet, causing `mergeEpicGamesIntoDatabase` to set `isInstalled: false` and clearing `installDir`/`executable`. The `onLibraryUpdated` push is then sent with the game still marked uninstalled.

Additionally, after `EpicInstallTracker.finish()` there is **no retry** — if the first sync misses the new installation, nothing triggers another sync.

### Root cause C: `epicInstall-completed` event is not consumed by `useSteamSync`

`EpicInstallTracker.finish()` also sends:

```js
mainWindow.webContents.send('epic:install-completed', { appName });
```

The preload exposes `onEpicInstallCompleted` and `useEpicInstalls` listens to it, but `useSteamSync` does **not** listen to `epic:install-completed` to trigger a library sync. The only mechanism to update `isInstalled` is via `epic:library-updated`, which as described above can be blocked by the `epicAutoSyncInFlightRef` guard.

---

## Recommended Fixes

### Fix Bug 1A — Pass real title to tracker

In `services/epicLaunchService.ts`, extend `buildEpicInstallUrl` to accept an optional `title` parameter and encode it:

```ts
export function buildEpicInstallUrl(appName, namespace?, catalogItemId?, title?: string): string {
  let url = ...; // existing logic
  if (title) url += `&title=${encodeURIComponent(title)}`;
  return url;
}
```

In `resolveEpicInstallPath`, pass `item.title` (or the display name from the `ConsoleItem`) into `buildEpicInstallUrl`.

In `electron/ipc/system.js`, extract `title` from the URL before calling `startEpicInstallTracker`:

```js
const titleParam = new URL(url.replace('com.epicgames.launcher://', 'https://dummy/')).searchParams.get('title');
const displayTitle = titleParam ? decodeURIComponent(titleParam) : appName;
startEpicInstallTracker(appName, displayTitle, epicLocalService, epicLibraryService, mainWindow);
```

### Fix Bug 1B — Handle unknown `InstallSize`

When `installSize === 0` in `poll()`, emit `percent: -1` or a sentinel, and display a spinner/indeterminate bar in `DownloadsExpandedCard` and `GameInfoPanel` instead of `0%`.

Alternatively, re-read the manifest on each poll and store the last known non-zero `installSize` in the tracker to avoid regressing when Epic temporarily writes `0`:

```js
if (installSize > 0) t.installSize = installSize;
const percent = t.installSize > 0 ? Math.min(99, ...) : -1;
```

### Fix Bug 2 — Ensure `appName` consistency and listener timing

In `resolveEpicInstallPath` / the caller in `index.tsx`, confirm that the `ConsoleItem.appName` used for the map lookup is the same string passed to `startEpicInstallTracker`. Normalize to the casing from the manifest (Epic uses mixed-case `appName` exactly as stored).

The simplest approach: when `downloadsByAppName` returns no match for `item.appName`, fall back to lookup by `item.id.replace('epic_', '')`.

### Fix Bug 3 — Remove or narrow the `epicAutoSyncInFlightRef` guard

In `useSteamSync.ts`, the `onEpicLibraryUpdated` listener should not block on `epicAutoSyncInFlightRef`. The guard was meant to prevent a double-apply during startup; instead, let the push always apply and rely on idempotency of `applyEpicGamesAndEnrichMissing`:

```ts
// Before:
if (cancelled || !Array.isArray(updatedGames) || epicAutoSyncInFlightRef.current) return;
// After:
if (cancelled || !Array.isArray(updatedGames)) return;
```

Additionally, add a small delay (`setTimeout(..., 2000)`) inside `finish()` before calling `syncLibrary`, to let Epic's launcher finish writing the final manifest before the scan runs. This avoids the manifest-write race.

Finally, have `useSteamSync` also listen for `epic:install-completed` as a fallback trigger that calls `syncEpicLibrary` directly:

```ts
const removeInstallCompletedListener = window.electronAPI?.onEpicInstallCompleted?.((data) => {
  setTimeout(() => syncEpicLibrary(userId).then(...), 3000);
});
```

---

## File/Line Reference Table

| File | Relevant lines | Bug |
|---|---|---|
| `electron/ipc/system.js` | 337 — `startEpicInstallTracker(appName, appName, ...)` | 1A |
| `electron/services/epic/EpicInstallTracker.js` | 118–124 — `percent` calculation using `InstallSize` | 1B |
| `electron/services/epic/EpicInstallTracker.js` | 85–90 — `finish()` calls `syncLibrary` immediately with no delay | 3B |
| `services/epicLaunchService.ts` | 72–75 — `resolveEpicInstallPath` builds URL without title | 1A |
| `app/(tabs)/index.tsx` | 2676–2679 — `activeEpicInstall` lookup by `.appName` | 2 |
| `hooks/useSteamSync.ts` | Phase-1 `useEffect`, `onEpicLibraryUpdated` callback — `epicAutoSyncInFlightRef` guard | 3A |
| `hooks/useSteamSync.ts` | No `onEpicInstallCompleted` listener | 3C |
| `components/DownloadsExpandedCard.tsx` | 304 — renders `item.title` (which equals raw `appName`) | 1A |
| `components/GameInfoPanel.tsx` | 555–576 — `activeEpicInstall` branch renders percent progress bar | 2 |
| `electron/main.js` | 3477–3481 — `onLibraryUpdated` sends `epic:library-updated` | 3 (working) |
| `electron/services/epic/EpicLibraryService.js` | 743 — `this.onLibraryUpdated(merged.epicGames)` | 3 (working) |
