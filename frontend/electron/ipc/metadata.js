'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function sanitizeAudioPackId(packId) {
  const clean = String(packId || '').trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-_]{0,63}$/.test(clean)) return null;
  return clean;
}

function extractZipBufferZipSlipSafe(buffer, destDir) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);
  let eocdOffset = -1;
  const minEocd = 22;
  const maxComment = 0xffff;
  const searchStart = Math.max(0, buffer.length - minEocd - maxComment);
  for (let i = buffer.length - minEocd; i >= searchStart; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocdOffset = i; break; }
  }
  if (eocdOffset < 0) throw new Error('ZIP inválido (sin EOCD).');
  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);
  const MAX_FILES = 300;
  const MAX_TOTAL = 300 * 1024 * 1024;
  const MAX_SINGLE = 100 * 1024 * 1024;
  if (entryCount > MAX_FILES) throw new Error(`ZIP con demasiados ficheros (${entryCount}).`);

  const extracted = [];
  let totalBytes = 0;
  let offset = cdOffset;
  for (let n = 0; n < entryCount; n++) {
    if (offset + 46 > buffer.length) throw new Error('ZIP truncado (central directory).');
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('ZIP corrupto (central directory).');
    const method = buffer.readUInt16LE(offset + 10);
    const compSize = buffer.readUInt32LE(offset + 20);
    const uncompSize = buffer.readUInt32LE(offset + 24);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const rawName = buffer.toString('utf8', offset + 46, offset + 46 + nameLen);
    offset += 46 + nameLen + extraLen + commentLen;

    const normalized = rawName.replace(/\\/g, '/').replace(/^\//, '');
    if (!normalized || normalized.endsWith('/') || normalized.startsWith('__MACOSX/')) continue;
    const targetPath = path.normalize(path.join(destDir, normalized));
    if (!targetPath.startsWith(path.normalize(destDir) + path.sep)) continue;
    if (method !== 0 && method !== 8) continue;
    if (uncompSize > MAX_SINGLE) throw new Error(`Fichero demasiado grande: ${normalized}`);
    totalBytes += uncompSize;
    if (totalBytes > MAX_TOTAL) throw new Error('ZIP demasiado grande una vez extraído.');

    if (localHeaderOffset + 30 > buffer.length) throw new Error('ZIP truncado (local header).');
    if (buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) throw new Error('ZIP corrupto (local header).');
    const lhNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const lhExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > buffer.length) throw new Error('ZIP truncado (datos).');
    const compData = buffer.subarray(dataStart, dataEnd);

    const content = method === 0 ? Buffer.from(compData) : zlib.inflateRawSync(compData);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, content);
    extracted.push({ name: path.basename(targetPath), rel: normalized, size: content.length });
  }
  return extracted;
}

function registerMetadataIpc(ctx) {
  const {
    app,
    BrowserWindow,
    ipcMain,
    WORKER_API_BASE,
    fetchRawgFullData,
    fetchIgdbFullData,
    fetchSteamGridFullData,
    pickBestIgdbMatch,
    downloadAndCacheMedia,
  } = ctx;

  const getAudioPacksBaseDir = () => path.join(app.getPath('userData'), 'WConsole', 'audio');

  // ── RAWG ──────────────────────────────────────────────────────────────
  ipcMain.handle('fetch-rawg-game-data', async (_event, title) => {
    if (!title || typeof title !== 'string') return { success: false, error: 'Título no proporcionado' };
    try {
      const json = await fetchRawgFullData(title);
      if (!json || !json.game) return { success: false, error: json?.error || 'Juego no encontrado en RAWG' };
      return { success: true, data: json.game };
    } catch (error) {
      console.error('[RAWG][main] Error buscando juego:', error);
      return { success: false, error: error?.message || 'Error al consultar RAWG' };
    }
  });

  ipcMain.handle('fetch-rawg-screenshots', async (_event, title) => {
    if (!title || typeof title !== 'string') return { success: false, error: 'Título no proporcionado' };
    try {
      const json = await fetchRawgFullData(title);
      return { success: true, data: json?.screenshots || [] };
    } catch (error) {
      console.error('[RAWG Screenshots] Error:', error);
      return { success: false, error: error?.message || 'Error al consultar capturas de RAWG' };
    }
  });

  ipcMain.handle('fetch-rawg-videos', async (_event, title) => {
    if (!title || typeof title !== 'string') return { success: false, error: 'Título no proporcionado' };
    try {
      const json = await fetchRawgFullData(title);
      return { success: true, data: json?.movies || [] };
    } catch (error) {
      console.error('[RAWG Videos] Error:', error);
      return { success: false, error: error?.message || 'Error al consultar videos de RAWG' };
    }
  });

  // ── IGDB ──────────────────────────────────────────────────────────────
  ipcMain.handle('fetch-igdb-videos', async (_event, title) => {
    if (!title) return { success: false, error: 'Título no proporcionado' };
    try {
      const data = await fetchIgdbFullData(title);
      if (!data || !data.success || !data.games || data.games.length === 0) {
        return { success: false, error: 'No se encontró el juego en IGDB' };
      }

      const candidates = data.games;
      const best = pickBestIgdbMatch(candidates, title);
      const game = (best && Array.isArray(best.videos) && best.videos.some((v) => v?.video_id))
        ? best
        : candidates.find((g) => Array.isArray(g?.videos) && g.videos.some((v) => v?.video_id)) || best;
      const rawVideos = (game && game.videos) || [];

      const videos = rawVideos
        .filter((v) => v.video_id)
        .map((v) => ({
          id: `igdb_video_${v.id || v.video_id}`,
          type: 'movie',
          name: v.name || '',
          videoId: v.video_id,
          thumbnail: `https://img.youtube.com/vi/${v.video_id}/hqdefault.jpg`,
          full: `https://img.youtube.com/vi/${v.video_id}/hqdefault.jpg`,
          youtube_id: v.video_id,
          youtube_url: `https://www.youtube.com/watch?v=${v.video_id}`,
          embed_url: `https://www.youtube.com/embed/${v.video_id}`,
          source: 'igdb',
        }));

      return { success: true, data: videos };
    } catch (error) {
      console.error('Error buscando videos en IGDB via Worker:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('fetch-igdb-assets', async (_event, title) => {
    if (!title) return { success: false, error: 'Título no proporcionado' };

    const buildUrl = (rawUrl, size) => {
      if (!rawUrl) return '';
      let u = rawUrl;
      if (u.startsWith('//')) u = 'https:' + u;
      return u.replace(/\/t_[^\/]+\//, `/${size}/`);
    };

    try {
      const data = await fetchIgdbFullData(title);
      if (!data || !data.success || !data.games || data.games.length === 0) {
        return { success: false, error: 'No se encontró el juego en IGDB' };
      }

      const game = pickBestIgdbMatch(data.games, title);
      const covers = (game.cover?.url ? [game.cover] : []).map((c) => ({
        id: `igdb_cover_${c.id || 0}`,
        url: buildUrl(c.url, 't_cover_big'),
        thumb: buildUrl(c.url, 't_thumb'),
        width: 264,
        height: 374,
        author: null,
      }));
      const artworks = (game.artworks || []).filter((a) => a.url).map((a) => ({
        id: `igdb_artwork_${a.id || 0}`,
        url: buildUrl(a.url, 't_1080p'),
        thumb: buildUrl(a.url, 't_thumb'),
        width: 1920,
        height: 1080,
        author: null,
      }));
      const screenshots = (game.screenshots || []).filter((s) => s.url).map((s) => ({
        id: `igdb_screenshot_${s.id || 0}`,
        url: buildUrl(s.url, 't_screenshot_huge'),
        thumb: buildUrl(s.url, 't_thumb'),
        width: 1280,
        height: 720,
        author: null,
      }));

      return { success: true, data: { covers, artworks, screenshots } };
    } catch (error) {
      console.error('Error buscando assets en IGDB via Worker:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('fetch-game-data', async (_event, title) => {
    if (!title) return { success: false, error: 'Título no proporcionado' };
    try {
      const json = await fetchIgdbFullData(title);
      if (json && json.success && json.games && json.games.length > 0) {
        return { success: true, data: pickBestIgdbMatch(json.games, title) };
      }
      return { success: false, error: 'No se encontró el juego' };
    } catch (error) {
      console.error('Error buscando datos en IGDB via Worker:', error);
      return { success: false, error: error.message };
    }
  });

  // ── Noticias & Ofertas ────────────────────────────────────────────────
  ipcMain.handle('fetch-news', async () => {
    try {
      const response = await fetch(`${WORKER_API_BASE}/api/news`);
      if (!response.ok) throw new Error(`Worker respondió ${response.status}`);
      return await response.json();
    } catch (error) {
      console.error('Error fetching news in main:', error);
      return { status: 'error', message: error.message };
    }
  });

  const steamLanguage = lang => lang === 'en' ? 'english' : lang === 'pt' ? 'brazilian' : 'spanish';
  ipcMain.handle('fetch-steam-page', async (_event, input) => {
    if (typeof input.assets === 'string' && /^\d{1,10}(,\d{1,10}){0,24}$/.test(input.assets)) {
      const request = {
        ids: input.assets.split(',').map(id => ({ appid: Number(id) })),
        context: { language: steamLanguage(input.language), country_code: 'US' },
        data_request: { include_assets: true },
      };
      const endpoint = new URL('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/');
      endpoint.searchParams.set('input_json', JSON.stringify(request));
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(5000) });
      if (!response.ok) throw new Error('Steam ' + response.status);
      return response.json();
    }
    const { appid, start, sort_by, specials, maxprice, category2, tags } = input;
    const url = new URL(appid ? 'https://store.steampowered.com/api/appdetails' : 'https://store.steampowered.com/search/results/');
    const params = url.searchParams;
    params.set('cc', 'US');
    params.set('l', steamLanguage(input.language));
    if (appid) {
      if (!/^\d{1,10}$/.test(appid)) throw new Error('Invalid Steam ID');
      params.set('appids', appid);
      params.set('filters','basic,price_overview,release_date,publishers,genres,screenshots,ratings');
    } else {
      params.set('infinite','1');
      params.set('category1','998');
      params.set('count','25');
      params.set('start', /^\d{1,7}$/.test(start) ? start : '0');
      if (['Released_DESC','Released_ASC','Price_ASC','Price_DESC','Name_ASC','Name_DESC'].includes(sort_by)) params.set('sort_by',sort_by);
      if (specials === '1') params.set('specials','1');
      if (['free','10','20','50'].includes(maxprice)) params.set('maxprice',maxprice);
      if (category2 === '28') params.set('category2','28');
      if (/^\d{1,6}$/.test(tags)) params.set('tags',tags);
    }
    const response = await fetch(url, { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('Steam ' + response.status);
    return response.json();
  });

  ipcMain.handle('fetch-steam-specials', async (_event, term, language) => {
    try {
      const query = typeof term === 'string' ? term.trim().slice(0, 100) : '';
      const endpoint = query ? 'storesearch' : 'featuredcategories';
      const params = new URLSearchParams({ l: steamLanguage(language), cc: 'US' });
      if (query) params.set('term', query);
      const response = await fetch('https://store.steampowered.com/api/' + endpoint + '/?' + params, {
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error('Network response was not ok');
      return await response.json();
    } catch (error) {
      console.error('Error fetching Steam specials in main:', error);
      return { success: false, error: error.message };
    }
  });

  // ── SteamGridDB & Caché ───────────────────────────────────────────────
  ipcMain.handle('fetch-steamgrid-data', async (_event, title) => {
    if (!title) return { success: false, error: 'Título no proporcionado' };
    try {
      const json = await fetchSteamGridFullData(title);
      if (!json || !json.success || !json.game) {
        return { success: false, error: json?.error || 'Juego no encontrado en SteamGridDB' };
      }

      const grids = Array.isArray(json.grids) ? json.grids : [];
      const squareGrid = grids.find((g) => {
        const w = Number(g?.width) || 0;
        const h = Number(g?.height) || 0;
        return w > 0 && w === h;
      });
      const chosenGrid = squareGrid || grids[0];
      const grid = chosenGrid?.url || chosenGrid?.thumb || null;
      const hero = json.heroes?.[0]?.url || json.heroes?.[0]?.thumb || null;
      const logo = json.logos?.[0]?.url || json.logos?.[0]?.thumb || null;

      return { success: true, data: { grid, hero, logo } };
    } catch (error) {
      console.error('Error buscando en SteamGridDB via Worker:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('fetch-steamgrid-assets', async (_event, title) => {
    if (!title) return { success: false, error: 'Título no proporcionado' };
    try {
      const json = await fetchSteamGridFullData(title);
      if (!json || !json.success || !json.game) {
        return { success: false, error: json?.error || 'Juego no encontrado en SteamGridDB' };
      }
      return {
        success: true,
        data: {
          grids: json.grids || [],
          heroes: json.heroes || [],
          logos: json.logos || [],
          icons: json.icons || [],
        },
      };
    } catch (error) {
      console.error('Error buscando todos los assets en SteamGridDB via Worker:', error);
      return { success: false, error: error.message };
    }
  });

  ipcMain.handle('cache-media-url', async (_event, url) => {
    if (!url || typeof url !== 'string') return url;
    return downloadAndCacheMedia(url);
  });

  // ── Splash Videos & DeckThemes Audio Packs ────────────────────────────
  ipcMain.handle('download-splash-video', async (_event, url, target) => {
    try {
      if (target !== 'boot' && target !== 'suspend') {
        return { success: false, error: `Target inválido: ${target}` };
      }
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
        return { success: false, error: 'URL de descarga inválida.' };
      }

      const splashDir = path.join(app.getPath('userData'), 'WConsole', 'splash');
      if (!fs.existsSync(splashDir)) fs.mkdirSync(splashDir, { recursive: true });

      const response = await fetch(url);
      if (!response.ok) {
        return { success: false, error: `SteamDeckRepo respondió ${response.status} ${response.statusText}` };
      }

      const arrayBuffer = await response.arrayBuffer();
      const destPath = path.join(splashDir, `${target}.webm`);
      const tmpPath = `${destPath}.tmp`;
      fs.writeFileSync(tmpPath, Buffer.from(arrayBuffer));
      fs.renameSync(tmpPath, destPath);

      return { success: true, path: destPath };
    } catch (error) {
      console.error('Error downloading splash video:', error);
      return { success: false, error: error?.message || String(error) };
    }
  });

  ipcMain.handle('download-deck-audio-pack', async (_event, url, packId, kind) => {
    try {
      const cleanId = sanitizeAudioPackId(packId);
      if (!cleanId) return { success: false, error: 'ID de pack inválido.' };
      if (kind !== 'audio' && kind !== 'music') return { success: false, error: `Tipo inválido: ${kind}` };
      if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) {
        return { success: false, error: 'URL de descarga inválida.' };
      }
      const baseDir = getAudioPacksBaseDir();
      const destDir = path.join(baseDir, cleanId);
      fs.mkdirSync(destDir, { recursive: true });

      const response = await fetch(url);
      if (!response.ok) {
        return { success: false, error: `DeckThemes respondió ${response.status} ${response.statusText}` };
      }
      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      fs.rmSync(destDir, { recursive: true, force: true });
      fs.mkdirSync(destDir, { recursive: true });
      extractZipBufferZipSlipSafe(buffer, destDir);

      if (!fs.existsSync(path.join(destDir, 'pack.json'))) {
        try {
          const topDirs = fs.readdirSync(destDir, { withFileTypes: true }).filter((d) => d.isDirectory());
          if (topDirs.length === 1) {
            const sub = path.join(destDir, topDirs[0].name);
            if (fs.existsSync(path.join(sub, 'pack.json'))) {
              for (const child of fs.readdirSync(sub)) {
                fs.renameSync(path.join(sub, child), path.join(destDir, child));
              }
              fs.rmdirSync(sub);
            }
          }
        } catch { /* sigue con lo extraído tal cual */ }
      }

      const files = [];
      const walkAudioDir = (dir, base) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            if (entry.name === '__MACOSX') continue;
            walkAudioDir(full, base);
          } else if (entry.isFile()) {
            const rel = path.relative(base, full).replace(/\\/g, '/');
            files.push({ name: entry.name, rel, size: fs.statSync(full).size });
          }
        }
      };
      walkAudioDir(destDir, destDir);

      let packJson = null;
      const packJsonPath = path.join(destDir, 'pack.json');
      if (fs.existsSync(packJsonPath)) {
        try { packJson = JSON.parse(fs.readFileSync(packJsonPath, 'utf8')); } catch { packJson = null; }
      }

      return { success: true, dir: destDir, files, packJson };
    } catch (error) {
      console.error('Error downloading deck audio pack:', error);
      return { success: false, error: error?.message || String(error) };
    }
  });

  ipcMain.handle('remove-deck-audio-pack', async (_event, dir) => {
    try {
      if (typeof dir !== 'string' || !dir) return { success: false, error: 'Ruta inválida.' };
      const baseDir = path.normalize(getAudioPacksBaseDir()) + path.sep;
      const target = path.normalize(dir);
      if (!target.startsWith(baseDir) || target === path.normalize(getAudioPacksBaseDir())) {
        return { success: false, error: 'Ruta fuera de la carpeta de audio.' };
      }
      fs.rmSync(target, { recursive: true, force: true });
      return { success: true };
    } catch (error) {
      console.error('Error removing deck audio pack:', error);
      return { success: false, error: error?.message || String(error) };
    }
  });

  // ── KHInsider Scraper & Downloader ────────────────────────────────────
  let khinsiderScraperWindow = null;

  function getKhinsiderScraperWindow() {
    if (khinsiderScraperWindow && !khinsiderScraperWindow.isDestroyed()) {
      return khinsiderScraperWindow;
    }
    khinsiderScraperWindow = new BrowserWindow({
      show: false,
      width: 1280,
      height: 800,
      webPreferences: { offscreen: true, images: false, webSecurity: false },
    });
    return khinsiderScraperWindow;
  }

  ipcMain.handle('khinsider-search', async (_event, query) => {
    if (!query || typeof query !== 'string') return { success: false, albums: [] };
    const cleanQuery = query.trim();
    if (!cleanQuery) return { success: false, albums: [] };

    try {
      const url = `https://downloads.khinsider.com/search?search=${encodeURIComponent(cleanQuery)}`;
      let html = '';

      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        const res = await fetch(url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
          },
        });
        clearTimeout(timeout);
        if (res.ok) html = await res.text();
      } catch (_) { }

      if (!html || html.includes('challenges.cloudflare.com') || html.includes('Just a moment')) {
        const win = getKhinsiderScraperWindow();
        await win.loadURL(url);
        await new Promise((r) => setTimeout(r, 1800));
        html = await win.webContents.executeJavaScript('document.documentElement.outerHTML');
      }

      const albums = [];
      const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
      let rowMatch;
      while ((rowMatch = rowRegex.exec(html)) !== null) {
        const rowHtml = rowMatch[1];
        if (rowHtml.includes('<th')) continue;

        const cells = [];
        const cellRegex = /<td[^>]*>([\s\S]*?)<\/td>/gi;
        let cellMatch;
        while ((cellMatch = cellRegex.exec(rowHtml)) !== null) cells.push(cellMatch[1]);
        if (cells.length < 2) continue;

        const imgMatch = cells[0].match(/<img[^>]+src="([^"]+)"/i);
        const cover = imgMatch ? imgMatch[1] : '';
        const titleLinkMatch = cells[1].match(/<a\s+href="(\/game-soundtracks\/album\/[^"]+)">([\s\S]*?)<\/a>/i);
        if (!titleLinkMatch) continue;

        const albumPath = titleLinkMatch[1];
        const albumUrl = albumPath.startsWith('http') ? albumPath : `https://downloads.khinsider.com${albumPath}`;
        const title = titleLinkMatch[2].replace(/<[^>]+>/g, '').trim();
        const platform = (cells[2] || '').replace(/<[^>]+>/g, '').trim();
        const type = (cells[3] || '').replace(/<[^>]+>/g, '').trim();
        const year = (cells[4] || '').replace(/<[^>]+>/g, '').trim();

        albums.push({
          id: albumPath.replace('/game-soundtracks/album/', ''),
          title,
          albumUrl,
          cover,
          platform,
          type,
          year,
        });
      }

      return { success: true, albums };
    } catch (err) {
      console.error('[KHInsider] Error searching:', err);
      return { success: false, error: err.message, albums: [] };
    }
  });

  ipcMain.handle('khinsider-get-album', async (_event, albumUrl) => {
    if (!albumUrl) return { success: false, error: 'URL requerida' };
    try {
      const win = getKhinsiderScraperWindow();
      await win.loadURL(albumUrl);

      const start = Date.now();
      let hasSonglist = false;
      while (Date.now() - start < 9000) {
        try {
          hasSonglist = await win.webContents.executeJavaScript('!!document.getElementById("songlist")');
          if (hasSonglist) break;
        } catch (_) { }
        await new Promise((r) => setTimeout(r, 400));
      }

      if (!hasSonglist) return { success: false, error: 'No se pudo cargar la lista de canciones del álbum' };

      const albumData = await win.webContents.executeJavaScript(`(() => {
        const titleEl = document.querySelector('h2') || document.querySelector('h1');
        const title = titleEl ? titleEl.innerText.trim() : document.title.split('MP3')[0].trim();
        const cover = document.querySelector('.albumImage img')?.src ||
                      document.querySelector('img[src*="soundtracks"]')?.src || '';

        const rows = Array.from(document.querySelectorAll('#songlist tr:not(#songlist_header)'));
        const tracks = [];

        for (const row of rows) {
          const link = row.querySelector('.playlistRow a') ||
                       row.querySelector('a[href*="/game-soundtracks/album/"]');
          if (!link) continue;

          const cells = Array.from(row.querySelectorAll('td')).map((td) => td.innerText.trim());
          const durationCell = cells.find((c) => /^\\d{1,2}:\\d{2}$/.test(c)) || '';
          const numberCell = cells.find((c) => /^\\d{1,3}\\.?$/.test(c)) || '';
          const sizeCell = cells.find((c) => /\\d+\\.?\\d*\\s*(MB|KB)/i.test(c)) || '';

          tracks.push({
            number: numberCell.replace(/\\.$/, ''),
            title: link.innerText.trim(),
            duration: durationCell,
            size: sizeCell,
            trackUrl: link.href,
          });
        }

        return { title, cover, tracks };
      })()`);

      return { success: true, album: albumData };
    } catch (err) {
      console.error('[KHInsider] Error getting album:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('khinsider-get-track-audio', async (_event, trackPageUrl) => {
    if (!trackPageUrl) return { success: false, error: 'URL requerida' };
    try {
      const win = getKhinsiderScraperWindow();
      await win.loadURL(trackPageUrl);

      const start = Date.now();
      let audioUrl = null;
      while (Date.now() - start < 8000) {
        try {
          audioUrl = await win.webContents.executeJavaScript(`(() => {
            const audioEl = document.querySelector('audio source') || document.querySelector('audio');
            if (audioEl && audioEl.src && audioEl.src.startsWith('http')) return audioEl.src;
            const mp3Link = document.querySelector('a[href$=".mp3"]');
            if (mp3Link && mp3Link.href.startsWith('http')) return mp3Link.href;
            const anyAudio = Array.from(document.querySelectorAll('a')).find((a) =>
              (a.href.includes('.mp3') || a.href.includes('.flac') || a.href.includes('.ogg')) &&
              !a.href.includes('/album/')
            );
            return anyAudio ? anyAudio.href : null;
          })()`);
          if (audioUrl) break;
        } catch (_) { }
        await new Promise((r) => setTimeout(r, 350));
      }

      if (!audioUrl) return { success: false, error: 'No se encontró archivo de audio reproducible' };
      return { success: true, audioUrl };
    } catch (err) {
      console.error('[KHInsider] Error getting track audio:', err);
      return { success: false, error: err.message };
    }
  });

  ipcMain.handle('khinsider-download-track', async (_event, audioUrl) => {
    if (!audioUrl || typeof audioUrl !== 'string') return { success: false, error: 'URL requerida' };
    try {
      const localUri = await downloadAndCacheMedia(audioUrl);
      return { success: true, localUri };
    } catch (err) {
      console.error('[KHInsider] Error downloading track:', err);
      return { success: false, error: err.message, localUri: audioUrl };
    }
  });
}

module.exports = { registerMetadataIpc };
