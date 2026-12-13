'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { parse } = require('url');

function registerSteamIpc(ctx) {
  const {
    ipcMain,
    shell,
    getInstalledSteamAppIds,
    getInstalledSteamAppsDetailed,
    getSteamDownloadProgress,
    getEpicInstalledGames,
    getXboxInstalledGames,
  } = ctx;

  ipcMain.handle('get-steam-installed-apps', async () => {
    try {
      const appIds = getInstalledSteamAppIds();
      return { success: true, appIds };
    } catch (error) {
      console.error('Error getting installed Steam apps:', error);
      return { success: false, appIds: [], error: error.message };
    }
  });

  ipcMain.handle('get-steam-installed-apps-detailed', async () => {
    try {
      const apps = getInstalledSteamAppsDetailed();
      return { success: true, apps };
    } catch (error) {
      console.error('Error getting installed Steam apps (detailed):', error);
      return { success: false, apps: [], error: error.message };
    }
  });

  ipcMain.handle('get-steam-download-progress', async () => {
    try {
      return getSteamDownloadProgress();
    } catch (error) {
      console.error('Error getting Steam download progress:', error);
      return [];
    }
  });

  ipcMain.handle('get-epic-installed-games', async () => {
    try {
      const games = getEpicInstalledGames();
      return { success: true, games };
    } catch (error) {
      console.error('[Epic] Error getting installed games:', error);
      return { success: false, games: [], error: error.message };
    }
  });

  ipcMain.handle('get-xbox-installed-games', async () => {
    try {
      const games = getXboxInstalledGames();
      return { success: true, games };
    } catch (error) {
      console.error('[Xbox] Error getting installed games:', error);
      return { success: false, games: [], error: error.message };
    }
  });

  // ── Login de Steam OpenID a través del navegador por defecto ────────────
  ipcMain.handle('steam-login', async () => {
    return new Promise((resolve) => {
      const PORT = 31415;
      const returnUrl = `http://localhost:${PORT}/auth/steam/return`;

      const server = http.createServer((req, res) => {
        const parsedUrl = parse(req.url, true);

        if (parsedUrl.pathname === '/auth/steam/return') {
          try {
            const claimedId = parsedUrl.query['openid.claimed_id'];
            if (claimedId) {
              const steamId = claimedId.split('/').pop();
              const wps5SvgPath = path.join(__dirname, '../..', 'assets', 'icons', 'wps5FullWhite.svg');
              const steamPngPath = path.join(__dirname, '../..', 'assets', 'icons', 'steam.png');
              const wps5SvgContent = fs.existsSync(wps5SvgPath)
                ? fs.readFileSync(wps5SvgPath, 'utf8')
                : '';
              const steamPngB64 = fs.existsSync(steamPngPath)
                ? `data:image/png;base64,${fs.readFileSync(steamPngPath).toString('base64')}`
                : '';

              res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
              res.end(`
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Steam conectado</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    height: 100vh; display: flex; align-items: center; justify-content: center;
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    background: #1E1E1E; color: #fff;
  }
  .container { text-align: center; max-width: 600px; padding: 40px; }
  .layout { display: flex; align-items: center; justify-content: center; gap: 32px; margin-bottom: 32px; }
  .wps5-logo { width: 140px; height: 140px; display: flex; align-items: center; justify-content: center; }
  .wps5-logo svg { width: 140px; height: 140px; }
  .steam-logo img { width: 120px; height: 120px; object-fit: contain; }
  .divider { font-size: 36px; font-weight: 700; color: #555; }
  .title { font-size: 24px; font-weight: 400; color: #fff; margin-bottom: 16px; }
  .subtitle { font-size: 14px; color: #aaa; line-height: 1.6; }
  .subtitle a { color: #66c0f4; text-decoration: none; font-weight: 500; }
  .subtitle a:hover { text-decoration: underline; }
  .links { margin-top: 24px; display: flex; align-items: center; justify-content: center; gap: 8px; font-size: 13px; }
  .links span { color: #555; }
  .links a { color: #888; text-decoration: none; font-weight: 500; }
  .links a:hover { color: #fff; }
  .fade-in { opacity: 0; animation: fadeIn 0.5s ease forwards; }
  .fade-in-d1 { animation-delay: 0.1s; }
  .fade-in-d2 { animation-delay: 0.2s; }
  .fade-in-d3 { animation-delay: 0.35s; }
  @keyframes fadeIn { to { opacity: 1; } }
</style>
</head>
<body>
  <div class="container">
    <div class="layout fade-in">
      <div class="wps5-logo">${wps5SvgContent}</div>
      <span class="divider">×</span>
      <div class="steam-logo"><img src="${steamPngB64}" alt="Steam"></div>
    </div>
    <h1 class="title fade-in fade-in-d1">Te has conectado correctamente.</h1>
    <p class="subtitle fade-in fade-in-d2">Puedes cerrar esta ventana o <a href="#" onclick="window.close()">cerrarla automaticamente</a>.</p>
    <div class="links fade-in fade-in-d3">
      <a href="https://store.steampowered.com" target="_blank">Steam Store</a>
      <span>|</span>
      <a href="https://steamcommunity.com" target="_blank">Community</a>
    </div>
  </div>
</body>
</html>
              `);
              server.close();
              resolve({ success: true, steamId });
            } else {
              res.writeHead(400, { 'Content-Type': 'text/plain' });
              res.end('Error: No se encontró el SteamID en la respuesta.');
              server.close();
              resolve({ success: false, error: 'No se encontró el SteamID en la respuesta' });
            }
          } catch (e) {
            res.writeHead(500, { 'Content-Type': 'text/plain' });
            res.end('Error interno.');
            server.close();
            resolve({ success: false, error: e.message });
          }
        } else {
          res.writeHead(404);
          res.end('Not found');
        }
      });

      server.listen(PORT, '127.0.0.1', () => {
        const openIdUrl = `https://steamcommunity.com/openid/login?openid.ns=http://specs.openid.net/auth/2.0&openid.mode=checkid_setup&openid.return_to=${returnUrl}&openid.realm=http://localhost:${PORT}&openid.identity=http://specs.openid.net/auth/2.0/identifier_select&openid.claimed_id=http://specs.openid.net/auth/2.0/identifier_select`;
        shell.openExternal(openIdUrl).catch((err) => {
          server.close();
          resolve({ success: false, error: 'Error al abrir el navegador: ' + err.message });
        });
      });

      setTimeout(() => {
        if (server.listening) {
          server.close();
          resolve({ success: false, error: 'Tiempo de espera agotado' });
        }
      }, 3 * 60 * 1000);
    });
  });
}

module.exports = { registerSteamIpc };
