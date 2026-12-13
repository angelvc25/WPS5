# Epic game launch enters suspended/background state like Steam

When an Epic game is launched and `findEpicGameInstallDir` returns null (a cache-miss at launch time), the launcher was returning `{ suspended: false }` without calling `suspendLauncherForGame`, leaving music playing and the launcher unlocked. This commit patches that in two files: `EpicLocalService.js` gains a third, cache-bypassing manifest lookup so the install directory can be found from cold, and `library.js` adds a fallback suspension path for the case when the directory is still not found. A 90-second `game-closed` timer provides auto-recovery when no process watcher is running.

Watch for: **(confirmed)** the 90-second `setTimeout` is not stored in a variable, so it cannot be cleared if `startSteamGameWatch` later fires its own `game-closed` event — the renderer will receive two `game-closed` messages for the same game ID; **(confirmed)** the `isInstalled === false` guard appears twice inside the Epic block, the second one (inside `!installDir`) is unreachable because the first already returned; **(confirmed)** `suspendLauncherForGame` in the fallback path is called without `startSteamGameWatch`, so the watcher-side `launcherSuspended` flag is never set, meaning `refocusLauncherAfterGame` is not called on the automatic `game-closed` — the launcher unlocks visually but the refocus/restore step is skipped.

**Verdict**: NEEDS_CHANGES

---

## High-level view

The disk-read third lookup in `findGameInstallDir` bypasses both in-memory caches and validates that `InstallLocation` exists on disk before returning it. When it succeeds, the existing `startSteamGameWatch` path runs and the full suspension lifecycle (process watcher, refocus, overlay cleanup) works normally.

The fallback suspension path in `library.js` — reached when even the fresh disk read returns null — calls `suspendLauncherForGame` and schedules a 90-second timer to send `game-closed`. Because no `startSteamGameWatch` is running in this branch, there is no process watcher that could fire `game-closed` early, so the double-fire risk is real only if the third lookup in `EpicLocalService` starts succeeding more often than expected mid-session. However, the timer handle is not stored, so there is no way to cancel it even in a future refactor that does start a watcher here.

The `refocusLauncherAfterGame` call that normally restores window state after a game exits is wired inside `startSteamGameWatch`'s `finish()` closure, gated on `launcherSuspended`. The fallback path bypasses `startSteamGameWatch` entirely, so when the 90-second timer fires `game-closed` the renderer transitions out of the launch screen but the main window's `setAlwaysOnTop(false)` and `refocusLauncherAfterGame` calls are never made — the launcher may remain minimised or hidden after auto-recovery depending on the user's background setting.

The `isInstalled === false` check at line 449 (before `findEpicGameInstallDir` is called) already blocks all un-installed games. The duplicate check inside the `!installDir` branch is dead code — it can never fire.

---

<details>
<summary>Issues (3)</summary>

1. **Orphaned 90-second timer** — `setTimeout` is not assigned to a variable, making it impossible to cancel. If a future code path calls `startSteamGameWatch` from this branch (or if the third lookup starts succeeding more reliably), the renderer will receive a stale `game-closed` event 90 seconds after launch, incorrectly unlocking the launcher mid-session. Store the handle and clear it in a `game-closed` or `game-started` listener. (confirmed)

2. **`refocusLauncherAfterGame` skipped on auto-recovery** — `suspendLauncherForGame` is called in the fallback branch but the launcher is restored only via the renderer-side `game-closed` handler, not by `refocusLauncherAfterGame`. With settings like "hide launcher" or "always on top", the main window may stay minimised or on top after the 90-second timeout fires. The fix is either to call `refocusLauncherAfterGame` inside the `setTimeout` callback or to route the fallback through a minimal session that sets `launcherSuspended = true`. (confirmed)

3. **Dead `isInstalled === false` guard** — The check at line 458 (`appRecord.isInstalled === false` inside the `!installDir` branch) is unreachable because the identical check at line 449 returns before `findEpicGameInstallDir` is called. Remove it to avoid misleading future readers. (confirmed)

</details>

---

<details>
<summary>Details</summary>

### Fresh manifest disk read in `findGameInstallDir`

The third lookup calls `this.getManifestDirectories()` — which covers both the EGL v1 `ProgramData` path and the EGL v2 `import-scan/v1-items` and `manifests` subdirectories — then reads every `.item` file individually using `this.fs.readFileSync`. It validates both `AppName` match and `fs.existsSync(InstallLocation)` before returning. It does not write to `installedGamesCache` or `installedAppListCache`, satisfying the no-cache-side-effects requirement.

### Fallback suspension path and the uncleared timer

```
suspendLauncherForGame('Epic');
setTimeout(() => {
  if (state.mainWindow && !state.mainWindow.isDestroyed()) {
    state.mainWindow.webContents.send('game-closed', id);
  }
}, 90000);
return { success: true, suspended: true };
```

`suspendLauncherForGame` is the same call that runs inside `startSteamGameWatch` once a process is confirmed running. The difference is that the watcher sets `launcherSuspended = true` in a closure variable checked by `finish()`, which then calls `refocusLauncherAfterGame`. The fallback path has no such closure — sending `game-closed` to the renderer signals the UI to leave the launch screen but the main process does not call `refocusLauncherAfterGame`.

The timer handle must be stored to support cancellation:

```js
const recoveryTimer = setTimeout(() => { ... }, 90000);
// later, if watcher fires first: clearTimeout(recoveryTimer);
```

### Dead `isInstalled === false` duplicate

The Epic block opens with:

```js
if (appRecord && appRecord.isInstalled === false) {
  return { success: false, error: 'epic-game-not-installed' };
}
```

Any game with `isInstalled: false` exits here. The subsequent check at line 458 (`appRecord.isInstalled === false` inside `!installDir`) adds extra conditions (`source === 'epic'` or id prefix) but they are irrelevant — the outer guard already returned. Remove the inner guard.

</details>

---

<details>
<summary>File map</summary>

- `electron/ipc/library.js` — Epic launch block: added fallback `suspendLauncherForGame` call, 90-second `game-closed` timer, and updated return value to `{ suspended: true }`. See `git show HEAD` for the full diff.
- `electron/services/epic/EpicLocalService.js` — `findGameInstallDir`: added third lookup that reads `.item` manifest files directly from disk via `getManifestDirectories()`, bypassing both caches.

</details>
