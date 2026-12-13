# Epic Install Tracking Bug Fix — Code Review

**Commit:** `7581fec` — `fix: Epic install tracking bugs 1A, 1B, 2, 3A, 3B, 3C`  
**Diff base:** `HEAD~1` (`3b808f0`)  
**Files changed:** 10

---

## Evidence summary

### Bug 1A — Title propagation to `startEpicInstallTracker`

**`services/epicLaunchService.ts`** — `buildEpicInstallUrl` added with correct `&title=<encodedTitle>` appended when title is non-empty. `resolveEpicInstallPath` calls `buildEpicInstallUrl(appName, item.namespace, item.catalogItemId, title)` where `title = (item as any).title`.

**`electron/ipc/system.js`** — Extracts `&title=` from the Epic launcher URL using `new URL(url.replace('com.epicgames.launcher://', 'https://dummy/'))`, decodes it with `decodeURIComponent`, and passes the result as the second argument to `startEpicInstallTracker`. The inner `try/catch` silences malformed URLs safely. `appName` extraction logic (splitting on `:`, taking the last segment) is unchanged and correct.

✅ Fix present and correct.

---

### Bug 1B — Indeterminate progress when `InstallSize` is 0

**`electron/services/epic/EpicInstallTracker.js`** — `knownInstallSize` field added to the tracker object (initialised to 0). In `poll()`, `installSize > 0` updates `knownInstallSize`; `effectiveInstallSize` uses that persisted value. `percent` is `-1` when `effectiveInstallSize === 0`. The `-1` sentinel is documented in the broadcast payload.

The completion broadcast in `finish()` uses `t.installSize` (the raw value from the last manifest read), which may be 0 if size was never populated. This means the final broadcast could carry `installSize: 0, bytesDownloaded: 0` while `percent: 100`. This is cosmetically inconsistent but not user-visible (the entry is removed 3 s after completion) and not a correctness failure.

**`components/DownloadsExpandedCard.tsx`** — `IndeterminateBar` component added, `Easing`, `withRepeat`, `withSequence` imported. Epic item rows check `item.percent === -1` before rendering either the indeterminate bar or the fill bar. The `%` text is replaced with `'...'` when `percent === -1`. The `translateX` percentage string cast is `as unknown as number` — this is a Reanimated web workaround for percentage-based transforms and matches the same pattern used elsewhere in this codebase.

**`components/GameInfoPanel.tsx`** — `EpicIndeterminateBar` added with the same animation logic. `Easing`, `withRepeat`, `withSequence` imported. `activeEpicInstall.percent !== -1` guards the percentage text. The `=== -1` branch renders `EpicIndeterminateBar`. Correct.

✅ Fix present and correct.

---

### Bug 2 — `downloadsByAppName` lookup casing mismatch

**`app/(tabs)/index.tsx`** — `activeEpicInstall` computation changed from a one-liner to an IIFE that:
1. Looks up `item.appName` directly.
2. Falls back to `item.id.replace(/^epic_/, '')` when that returns `undefined`.

This handles the case where the item was formatted with `appName` derived from `id` (e.g. `"epic_Fortnite"` → `"Fortnite"`) while the tracker key was set from the URL segment (e.g. `"Fortnite"`).

The task description mentioned `formatEpicList` normalization as part of this fix, but the diff shows no change to `formatEpicList`. The existing code already normalises `appName` as `g.appName || String(id).replace(/^epic_/, '')`, which is equivalent to `getEpicAppName`'s fallback. The two-step IIFE lookup in `index.tsx` is the operative fix and is sufficient.

✅ Fix present and correct.

---

### Bug 3A — `epicAutoSyncInFlightRef` guard dropped post-install library updates

**`hooks/useSteamSync.ts`** — Removed `|| epicAutoSyncInFlightRef.current` from the `onEpicLibraryUpdated` guard. The listener now processes any event when the effect is not cancelled and the payload is a valid array. The auto-sync phase-2 effect still sets and clears `epicAutoSyncInFlightRef`, but that ref no longer blocks the Phase-1 listener.

✅ Fix present and correct.

---

### Bug 3B — `syncLibrary` race with Epic manifest write

**`electron/services/epic/EpicInstallTracker.js`** — `syncLibrary` call in `finish()` wrapped in `setTimeout(..., 2000)`. The `epic:install-completed` IPC event is still emitted immediately so the front-end starts the 3 s countdown right away; the main-process resync fires 2 s later.

✅ Fix present and correct.

---

### Bug 3C — No `epic:install-completed` listener in `useSteamSync`

**`hooks/useSteamSync.ts`** — `removeInstallCompletedListener` registered via `electronAPI.onEpicInstallCompleted`. On completion, waits 3 s (checked against `cancelled`) then calls `syncEpicLibrary(userId)` and applies the result. Cleanup removes the IPC listener. `activeUserRef` added to avoid stale closure on `activeUser.id`. The `preload.js` already exposes `onEpicInstallCompleted`, confirmed at lines 93–97.

The `onEpicInstallCompleted` IPC channel is also consumed by `useEpicInstalls` (for UI state). Both handlers register independently via `ipcRenderer.on`; Electron supports multiple listeners on the same channel. No conflict.

✅ Fix present and correct.

---

### Ancillary changes (no approval scope issues)

- **`GameDetailView.tsx`** — Two call sites where Epic uninstalled games showed a toast now call `resolveEpicInstallPath` and open the install URL. `steamLaunchService.ts` — `resolveSteamLaunchPath` and `getGameActionKind` updated consistently to route uninstalled Epic items through the install URL. These are logically required by the main task (the Download button must work in `GameDetailView` as it does in `GameInfoPanel`).
- **`i18n/translations.ts`** — `epic.openingInstallerToast` added in ES/EN/PT.
- **TypeScript** — `EpicInstallItem.percent: number` typed; `-1` is a valid `number`. All new guards check `=== -1` before calling `.toFixed()` or `Math.round()`. No new type errors introduced.

---

## Verdict

No blockers found. All six sub-fixes are present and correctly implemented. No unintended behavior introduced.
