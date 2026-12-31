'use strict';

const fs = require('fs').promises;
const path = require('path');
const tracked = new Map();
let pending;
let lastScan = 0;
let directoryCache;
let snapshot = {};

function startEpicInstallTracker(appName, title) {
  const key = appName.toLowerCase();
  if (!tracked.has(key)) tracked.set(key, { appName, title, requested: Date.now() });
  lastScan = 0;
}

// Only count files produced by the patcher, never the existing game or
// the compressed chunk cache. Abort large scans instead of blocking Electron.
async function stagingBytes(root, deadline) {
  const entries = await fs.readdir(root, { withFileTypes: true });
  let total = 0;
  for (const entry of entries) {
    if (Date.now() > deadline) throw Error('scan budget');
    const file = path.join(root, entry.name);
    if (entry.isDirectory()) total += await stagingBytes(file, deadline);
    else if (entry.isFile()) total += (await fs.stat(file)).size;
  }
  return total;
}

async function measureEpic(manifest) {
  const total = Number(manifest.DownloadSize);
  const done = Number(manifest.BytesDownloaded);
  if (total > 0 && Number.isFinite(done) && done >= 0 && done <= total) {
    return { installSize: total, bytesDownloaded: done, percent: Math.min(99, Math.floor(done * 100 / total)), estimated: false };
  }
  const installSize = Number(manifest.InstallSize) || 0;
  if (manifest.InstallLocation && installSize > 0) {
    try {
      const bytes = await stagingBytes(path.join(manifest.InstallLocation, '.egstore', 'bps', 'Install'), Date.now() + 750);
      if (bytes > 0 && bytes <= installSize) {
        return { installSize, bytesDownloaded: bytes, percent: Math.min(99, Math.floor(bytes * 100 / installSize)), estimated: true };
      }
    } catch { /* missing, locked or too many files */ }
  }
  return { installSize, bytesDownloaded: 0, percent: -1, estimated: false };
}

async function scan(local, win) {
  const manifests = new Map();
  let errors = false;
  // Resolving EGL v2 paths may query the Windows registry synchronously.
  if (!directoryCache || Date.now() > directoryCache.until || directoryCache.local !== local) {
    directoryCache = { local, dirs: local.getManifestDirectories(), until: Date.now() + 60000 };
  }
  for (const dir of directoryCache.dirs) {
    let files;
    try { files = await fs.readdir(dir); } catch { errors = true; continue; }
    for (const file of files) {
      if (!file.endsWith('.item')) continue;
      try {
        const item = JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'));
        if (local.isNonGameManifest(item)) continue;
        const key = String(item.AppName).toLowerCase();
        if (!manifests.has(key) || item.bIsIncompleteInstall === true) manifests.set(key, item);
      } catch { errors = true; }
    }
  }
  const now = Date.now();
  for (const [key, item] of manifests) {
    if (item.bIsIncompleteInstall !== true) continue;
    const prev = tracked.get(key);
    tracked.set(key, { appName: item.AppName, title: item.DisplayName || prev?.title || item.AppName,
      seen: now, measurement: await measureEpic(item) });
  }
  const result = Object.create(null);
  for (const [key, job] of tracked) {
    const item = manifests.get(key);
    const { appName, title } = job;
    if (item?.bIsIncompleteInstall === false && item.InstallLocation) {
      const installed = await fs.stat(item.InstallLocation).catch(() => null);
      if (installed?.isDirectory() && job.seen) {
        tracked.delete(key);
        if (win && !win.isDestroyed()) win.webContents.send('epic:install-completed', { appName, title });
        continue;
      }
    }
    // A missing manifest may mean cancellation or a transient rewrite.
    if (now - (job.seen || job.requested) > (job.seen && !errors ? 15000 : 120000)) {
      tracked.delete(key);
      continue;
    }
    result[appName] = { appName, title, isComplete: false, percent: -1,
      installSize: 0, bytesDownloaded: 0, ...job.measurement };
  }
  snapshot = result;
  lastScan = Date.now();
  return result;
}

// Home, the downloads panel and the game overlay share one disk scan.
function getEpicInstallTrackers(local, win) {
  if (pending) return pending;
  if (Date.now() - lastScan < 2200) return snapshot;
  pending = scan(local, win).finally(() => { pending = undefined; });
  return pending;
}

module.exports = { startEpicInstallTracker, getEpicInstallTrackers, measureEpic };
