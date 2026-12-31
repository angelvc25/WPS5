'use strict';

// Steam's rate belongs to the whole client. Attribute a sample only when one
// AppID is transferring, and never integrate across pauses or long gaps.
function parseSteamLog(lines, now) {
  const jobs = new Map();
  const active = new Set();
  for (const line of lines) {
    const stamp = line.match(/^\[([\d-]+) ([\d:]+)\]/);
    if (!stamp) continue;
    const at = Date.parse(stamp[1] + 'T' + stamp[2]);
    if (!Number.isFinite(at) || at > now) continue;
    const app = line.match(/AppID\s+(\d+)\s+(.+)/i);
    if (app) {
      const [, id, event] = app;
      const start = event.match(/update started\s*:\s*download (\d+)\/(\d+)/i);
      if (start) {
        jobs.set(id, { total: +start[2], downloaded: +start[1], at, speed: 0 });
        active.add(id);
      } else if (/finished update|scheduler finished|App update changed\s*:\s*None|state changed\s*:\s*Fully Installed,?\s*$/i.test(event)) {
        jobs.delete(id);
        active.delete(id);
      } else if (/App update changed/i.test(event)) {
        if (/Downloading/i.test(event)) {
          if (!active.has(id) && jobs.has(id)) jobs.get(id).at = at;
          active.add(id);
        }
        else {
          active.delete(id);
          const job = jobs.get(id);
          if (job) { job.speed = 0; job.at = at; }
        }
      }
      continue;
    }
    const rate = line.match(/Current download rate:\s*([\d.]+)\s*Mbps/i);
    if (!rate || active.size !== 1) continue;
    const job = jobs.get(active.values().next().value);
    if (!job) continue;
    const speed = Number(rate[1]) * 125000;
    if (!Number.isFinite(speed)) continue;
    const elapsed = (at - job.at) / 1000;
    if (elapsed > 0 && elapsed <= 75) job.downloaded += speed * elapsed;
    job.speed = speed;
    job.at = at;
  }
  for (const [id, job] of jobs) {
    const age = (now - job.at) / 1000;
    if (age > 75 || !active.has(id) || active.size !== 1) jobs.delete(id);
    else job.downloaded = Math.min(job.total * .99, job.downloaded + job.speed * age);
  }
  return jobs;
}

function steamProgress(get, live) {
  const stateFlags = Number(get('StateFlags')) || 0;
  const paused = !!(stateFlags & 0x200);
  const validating = !paused && !!(stateFlags & 0x20000);
  const transferring = !!(stateFlags & 0x100000);
  const staging = !paused && !validating && !transferring && !!(stateFlags & 0x600000);
  // UPDATE_STARTED alone may remain set on a queued or interrupted job.
  const running = !!(stateFlags & (0x80000 | 0x100));
  if (!paused && !validating && !staging && !transferring && !running && !live) return null;

  const bytesToStage = Number(get('BytesToStage')) || 0;
  const bytesStaged = Number(get('BytesStaged')) || 0;
  const useStage = staging && bytesToStage > 0;
  const manifest = Number(get('BytesToDownload')) || 0;
  const rt = !paused && !validating && !staging && (!manifest || manifest === live?.total) ? live : null;
  const total = useStage ? bytesToStage : manifest || rt?.total || 0;
  const measured = useStage ? bytesStaged : Number(get('BytesDownloaded')) || 0;
  const done = Math.min(total, Math.max(measured, Math.floor(rt?.downloaded || 0)));
  return { stateFlags, paused, validating, staging, downloading: !paused && !validating && !staging,
    bytesToStage, bytesStaged, bytesToDownload: total, bytesDownloaded: done,
    percent: total ? 100 * done / total : 0, estimated: done > measured, downloadSpeed: rt?.speed || 0 };
}
module.exports = { parseSteamLog, steamProgress };
