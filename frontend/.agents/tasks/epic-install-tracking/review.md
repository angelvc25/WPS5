# Review: Epic Games Install Progress Tracking

## Evidence summary

Build evidence from commit `76e774e` message: `npx expo export --platform web — 0 errors, exported dist.`  
TypeScript evidence: `npx tsc --noEmit` on the working tree returns **exit code 1** with 9 errors (confirmed by spot-check run). The Expo export succeeds because it transpiles via Babel and does not perform full type-checking; the TypeScript errors are real and reachable at runtime through undefined-name references turned into implicit `any`.

---

## Blockers

### B1 — `EpicInstallItem` and `useEpicInstalls` not imported in `DownloadsExpandedCard.tsx`

**Files**: `components/DownloadsExpandedCard.tsx` lines 30 and 76.

The file uses `EpicInstallItem` as a prop-interface type (line 30) and calls `useEpicInstalls()` as a hook (line 76), but neither is imported. The import block (lines 1–25) contains no reference to `@/hooks/useEpicInstalls`.

**Compiler errors** (confirmed by `tsc --noEmit`):
```
DownloadsExpandedCard.tsx(30,18): error TS2304: Cannot find name 'EpicInstallItem'.
DownloadsExpandedCard.tsx(76,47): error TS2552: Cannot find name 'useEpicInstalls'.
DownloadsExpandedCard.tsx(367,34): error TS7006: Parameter 'item' implicitly has an 'any' type.
DownloadsExpandedCard.tsx(367,40): error TS7006: Parameter 'idx' implicitly has an 'any' type.
```

**User-visible consequence**: At runtime the `useEpicInstalls` identifier is `undefined`. Calling `undefined()` throws a `TypeError` the moment the downloads panel is opened. The panel crashes and no Epic install entries are shown.

**Correction**: Add the missing import at the top of the file:
```ts
import { useEpicInstalls, type EpicInstallItem } from '@/hooks/useEpicInstalls';
```

---

### B2 — `EpicInstallItem` and `useEpicInstalls` not imported in `hooks/useSteamSync.ts`

**Files**: `hooks/useSteamSync.ts` lines 55–56 and 126.

`EpicInstallItem` is used in the `UseSteamSyncResult` interface (lines 55–56) and `useEpicInstalls()` is called at line 126, but the import block (lines 1–18) contains no reference to `./useEpicInstalls`.

**Compiler errors** (confirmed by `tsc --noEmit`):
```
hooks/useSteamSync.ts(55,17): error TS2304: Cannot find name 'EpicInstallItem'.
hooks/useSteamSync.ts(56,35): error TS2304: Cannot find name 'EpicInstallItem'.
hooks/useSteamSync.ts(126,59): error TS2552: Cannot find name 'useEpicInstalls'.
```

**User-visible consequence**: `useEpicInstalls` resolves to `undefined` at runtime. Calling it inside `useSteamSync` throws a `TypeError` during the hook's initial render, crashing the entire home screen. `epicInstalls` and `downloadsByAppName` are never populated, so the Epic progress bar in `GameInfoPanel` never appears and `DownloadsExpandedCard` has no Epic data even if B1 were fixed.

**Correction**: Add the missing import:
```ts
import { useEpicInstalls, type EpicInstallItem } from './useEpicInstalls';
```

---

### B3 — `EpicInstallItem` not imported in `components/GameInfoPanel.tsx`

**Files**: `components/GameInfoPanel.tsx` line 117.

`EpicInstallItem` appears in the `GameInfoPanelProps` interface (`activeEpicInstall?: EpicInstallItem | null`) but is not imported. The import block (lines 1–26) has no reference to `useEpicInstalls`.

**Compiler error** (confirmed by `tsc --noEmit`):
```
components/GameInfoPanel.tsx(117,23): error TS2304: Cannot find name 'EpicInstallItem'.
```

**User-visible consequence**: Under strict mode the type resolves to `any`. The prop is accepted without type safety but, more critically, combined with B2 the value passed from `index.tsx` is always `null` (since `downloadsByAppName` is never populated), so the Epic progress bar never renders.

**Correction**: Add the missing import:
```ts
import { type EpicInstallItem } from '@/hooks/useEpicInstalls';
```

---

## Non-blocking observations (informational only, not blockers)

- **Completion detection logic** (`EpicInstallTracker.js` `poll()`): The two-stage check — first `epicLocalService.getInstalledGames()` (which already filters out manifests without a valid `installLocation` on disk), then falling back to `bIsIncompleteInstall === false` on the raw manifest — is correct. A game appears in `getInstalledGames()` only when the manifest exists and the folder exists, which matches "installation complete."
- **Interval/timeout cleanup**: `finish()` calls `clearInterval` + `clearTimeout` and deletes the tracker. The 2-hour safety timeout also calls `clearInterval`. No leak path found.
- **IPC registration**: `get-epic-install-progress` is registered in `registerEpicIpc` and exposed in `preload.js` as `getEpicInstallProgress`. The three new preload entries (`getEpicInstallProgress`, `onEpicInstallProgress`, `onEpicInstallCompleted`) all remove their listeners correctly via the returned cleanup function.
- **Steam functionality**: No existing Steam download state or hooks were modified. `useSteamDownloads` is called independently in `DownloadsExpandedCard` and in `useSteamSync`. All Steam-specific paths are untouched.
- **`useEpicInstalls` subscribe/unsubscribe**: The two listeners (`onEpicInstallProgress`, `onEpicInstallCompleted`) are registered in a single `useEffect` with both callbacks as dependencies (both are `useCallback` with empty deps). The returned cleanup removes both. `mountedRef` guards stale state updates after unmount. The 3-second post-completion cleanup uses a plain `setTimeout` without storing the ID — if the component unmounts between completion and the 3-second timer firing, the state setter is called on an unmounted component. This does not crash in React 18 (the warning was removed) and does not cause a data loss, so it is not a blocker.
- **`appName` as title in tracker**: `startEpicInstallTracker` is called with `appName` as both `appName` and `title` (system.js line 337). The displayed title in the UI is therefore the technical `appName` string rather than a human-readable game title. This is a cosmetic limitation present in the original design; it is not a correctness or safety failure.
