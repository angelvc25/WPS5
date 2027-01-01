'use strict';

const fs = require('fs');
const path = require('path');
const { EPIC_ERROR_CODES, EpicIntegrationError, serializeEpicError } = require('./epicErrors');
const { EpicCatalogService } = require('./EpicCatalogService');
const { cleanGameTitle } = require('./EpicLocalService');

const DEFAULT_LIBRARY_HOST = 'library-service.live.use1a.on.epicgames.com';
const DEFAULT_SETTINGS = {
  importInstalledGames: true,
  importUninstalledGames: true,
  autoSyncOnStartup: true,
  updateMetadata: false,
  detectLocalInstalls: true,
  importEAGames: false,
  importUbisoftGames: false,
  lastSyncedAt: null,
};

function sanitizeUserId(userId) {
  const clean = String(userId || 'default').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return clean || 'default';
}

function buildEpicLaunchUri(appName, namespace = '', catalogItemId = '') {
  if (namespace && catalogItemId && appName) {
    const composite = `${namespace}:${catalogItemId}:${appName}`;
    return `com.epicgames.launcher://apps/${encodeURIComponent(composite)}?action=launch&silent=true`;
  }
  return `com.epicgames.launcher://apps/${encodeURIComponent(appName)}?action=launch&silent=true`;
}

function normalizeTitleForMatch(title) {
  return cleanGameTitle(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function sanitizeImageValue(val) {
  if (!val) return undefined;
  if (typeof val === 'string') return val.trim() || undefined;
  if (typeof val === 'object' && typeof val.uri === 'string') return val.uri.trim() || undefined;
  return undefined;
}

/**
 * Orquesta la obtencion de la biblioteca de Epic, deduplicacion, asociacion
 * con instalaciones locales y persistencia segura en database.json.
 */
class EpicLibraryService {
  /**
   * @param {object} opts
   * @param {string} opts.userDataPath
   * @param {string} opts.dbPath
   * @param {object} opts.accountService
   * @param {object} opts.localService
   * @param {object} opts.catalogService
   * @param {Function} [opts.onLibraryUpdated]
   * @param {object} [opts.fs]
   */
  constructor(opts = {}) {
    this.userDataPath = opts.userDataPath;
    this.dbPath = opts.dbPath;
    this.accountService = opts.accountService;
    this.localService = opts.localService;
    this.catalogService = opts.catalogService;
    this.onLibraryUpdated = opts.onLibraryUpdated || (() => { });
    this.fs = opts.fs || fs;
    this.settingsPath = path.join(this.userDataPath, 'epic-settings.json');
    this.syncStatusByUser = new Map();
    this.activeSyncPromises = new Map();
  }

  getLibraryBaseHost() {
    const fromIni = this.localService?.getPortalEndpointsFromConfig?.();
    return fromIni?.libraryHost || DEFAULT_LIBRARY_HOST;
  }

  readAllSettings() {
    try {
      if (!this.fs.existsSync(this.settingsPath)) return {};
      const parsed = JSON.parse(this.fs.readFileSync(this.settingsPath, 'utf8'));
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  getSettings(userId = 'default') {
    const key = sanitizeUserId(userId);
    const all = this.readAllSettings();
    const userCfg = all[key] && typeof all[key] === 'object' ? all[key] : {};
    return {
      ...DEFAULT_SETTINGS,
      ...userCfg,
    };
  }

  updateSettings(userId = 'default', patch = {}) {
    if (!patch || typeof patch !== 'object') {
      throw new EpicIntegrationError(EPIC_ERROR_CODES.INVALID_INPUT, 'Configuracion invalida.');
    }
    const key = sanitizeUserId(userId);
    const all = this.readAllSettings();
    const current = this.getSettings(userId);

    const next = { ...current };
    const booleanKeys = [
      'importInstalledGames',
      'importUninstalledGames',
      'autoSyncOnStartup',
      'updateMetadata',
      'detectLocalInstalls',
      'importEAGames',
      'importUbisoftGames',
    ];
    for (const bKey of booleanKeys) {
      if (typeof patch[bKey] === 'boolean') {
        next[bKey] = patch[bKey];
      }
    }
    if (patch.lastSyncedAt === null || typeof patch.lastSyncedAt === 'number') {
      next.lastSyncedAt = patch.lastSyncedAt;
    }

    all[key] = next;
    try {
      this.fs.mkdirSync(path.dirname(this.settingsPath), { recursive: true });
      this.fs.writeFileSync(this.settingsPath, JSON.stringify(all, null, 2));
    } catch (err) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.PERSISTENCE_ERROR,
        `No se pudo guardar la configuracion de Epic: ${err.message}`,
        { cause: err }
      );
    }
    return next;
  }

  getSyncStatus(userId = 'default') {
    const key = sanitizeUserId(userId);
    return (
      this.syncStatusByUser.get(key) || {
        syncing: false,
        phase: 'idle',
        foundCount: 0,
        importedCount: 0,
        installedCount: 0,
        uninstalledCount: 0,
        lastSyncedAt: this.getSettings(userId).lastSyncedAt || null,
        error: null,
      }
    );
  }

  setSyncStatus(userId, patch) {
    const key = sanitizeUserId(userId);
    const next = {
      ...this.getSyncStatus(userId),
      ...patch,
    };
    this.syncStatusByUser.set(key, next);
    return next;
  }

  /**
   * Equivalente a EpicAccountClient.GetAssets() con paginacion por cursor.
   * @param {string} userId
   * @returns {Promise<{ assets: Array<object>, complete: boolean }>}
   */
  async fetchAccountAssets(userId) {
    const host = this.getLibraryBaseHost();
    const baseUrl = `https://${host}/library/api/public/items?includeMetadata=true&platform=Windows`;
    const assets = [];
    const seenCursors = new Set();

    const first = await this.accountService.authenticatedGet(userId, baseUrl);
    if (!first || !Array.isArray(first.records)) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.UNEXPECTED_RESPONSE,
        'La respuesta de biblioteca de Epic no contiene registros validos.'
      );
    }
    assets.push(...first.records);

    let nextCursor = first.responseMetadata?.nextCursor || null;
    while (nextCursor) {
      if (seenCursors.has(nextCursor)) break;
      seenCursors.add(nextCursor);
      const page = await this.accountService.authenticatedGet(
        userId,
        `${baseUrl}&cursor=${encodeURIComponent(nextCursor)}`
      );
      if (!page || !Array.isArray(page.records)) {
        throw new EpicIntegrationError(
          EPIC_ERROR_CODES.UNEXPECTED_RESPONSE,
          'Respuesta paginada incompleta de la biblioteca de Epic.'
        );
      }
      assets.push(...page.records);
      nextCursor = page.responseMetadata?.nextCursor || null;
    }

    return { assets, complete: true };
  }

  /**
   * Equivalente a EpicAccountClient.GetPlaytimeItems().
   * @param {string} userId
   * @param {string} accountId
   * @returns {Promise<Map<string, number>>} mapa appName -> minutos jugados
   */
  async fetchAccountPlaytimes(userId, accountId) {
    const map = new Map();
    if (!accountId) return map;
    const host = this.getLibraryBaseHost();
    const url = `https://${host}/library/api/public/playtime/account/${encodeURIComponent(accountId)}/all`;
    try {
      const list = await this.accountService.authenticatedGet(userId, url);
      if (Array.isArray(list)) {
        for (const item of list) {
          if (item?.artifactId && typeof item.totalTime === 'number') {
            map.set(String(item.artifactId).toLowerCase(), Math.round(item.totalTime / 60));
          }
        }
      }
    } catch (err) {
      console.warn('[EpicLibrary] No se pudo obtener el tiempo de juego de Epic:', err.message);
    }
    return map;
  }

  /**
   * Pre-filtra los assets siguiendo las reglas de Playnite (excluir namespace 'ue',
   * sandboxType 'PRIVATE' y appName vacio) y deduplica por appName.
   * @param {Array<object>} assets
   * @returns {Array<object>}
   */
  static filterAndDeduplicateAssets(assets) {
    const byAppName = new Map();
    for (const asset of assets || []) {
      if (!asset || !asset.appName) continue;
      if (asset.namespace === 'ue') continue;
      if (asset.sandboxType === 'PRIVATE') continue;
      const key = String(asset.appName).toLowerCase();
      if (!byAppName.has(key)) {
        byAppName.set(key, asset);
      }
    }
    return Array.from(byAppName.values());
  }

  /**
   * Fusiona los juegos obtenidos de la cuenta y/o instalaciones locales con
   * los registros existentes de database.json de forma idempotente, sin duplicar
   * ni sobrescribir datos personalizados del usuario.
   * @param {object} dbData
   * @param {Array<object>} incomingEpicGames
   * @param {object} options
   * @param {boolean} options.updateMetadata
   * @param {boolean} options.detectLocalInstalls
   * @param {boolean} options.accountSyncCompleted
   * @returns {{ games: Array<object>, added: number, updated: number, epicGames: Array<object> }}
   */
  static mergeEpicGamesIntoDatabase(dbData, incomingEpicGames, options = {}) {
    const existingGames = Array.isArray(dbData?.games) ? [...dbData.games] : [];
    const now = Date.now();
    let added = 0;
    let updated = 0;

    // Indices para encontrar juegos ya guardados por identificadores estables de Epic o titulo manual
    const findMatchIndex = (incoming) => {
      const targetId = `epic_${incoming.appName}`;
      const lowerAppName = String(incoming.appName || '').toLowerCase();
      const lowerCatalog = String(incoming.catalogItemId || '').toLowerCase();
      const lowerNs = String(incoming.namespace || '').toLowerCase();
      const normTitle = normalizeTitleForMatch(incoming.title);

      // 1. Coincidencia exacta por id estable de Epic o appName
      let idx = existingGames.findIndex((g) => {
        if (!g) return false;
        if (String(g.id) === targetId) return true;
        if (g.appName && String(g.appName).toLowerCase() === lowerAppName) return true;
        return false;
      });
      if (idx !== -1) return idx;

      // 2. Coincidencia por namespace + catalogItemId
      if (lowerCatalog && lowerNs) {
        idx = existingGames.findIndex(
          (g) =>
            g &&
            String(g.namespace || '').toLowerCase() === lowerNs &&
            String(g.catalogItemId || '').toLowerCase() === lowerCatalog
        );
        if (idx !== -1) return idx;
      }

      // 3. Juego manual ya existente con mismo titulo y plataforma Epic (o ruta Epic)
      if (normTitle) {
        idx = existingGames.findIndex((g) => {
          if (!g || g.id === '1' || g.id === '5' || g.id === 'last_played' || g.id === 'more_library') return false;
          const isAlreadyOtherPlatform =
            String(g.id || '').startsWith('steam_') ||
            String(g.id || '').startsWith('xbox_');
          if (isAlreadyOtherPlatform) return false;
          const gPlat = String(g.platform || '').toLowerCase();
          const gPath = String(g.path || '').toLowerCase();
          const isEpicHint = gPlat === 'epic' || gPath.includes('com.epicgames.launcher://');
          return isEpicHint && normalizeTitleForMatch(g.title) === normTitle;
        });
        if (idx !== -1) return idx;
      }

      return -1;
    };

    const incomingIds = new Set();

    for (const incoming of incomingEpicGames) {
      const stableId = `epic_${incoming.appName}`;
      incomingIds.add(stableId.toLowerCase());
      const matchIdx = findMatchIndex(incoming);

      const resolvedCover = sanitizeImageValue(incoming.cover);
      const resolvedBg = sanitizeImageValue(incoming.background);
      const resolvedLogo = sanitizeImageValue(incoming.logo);
      const launchUrl = incoming.isInstalled
        ? buildEpicLaunchUri(incoming.appName, incoming.namespace, incoming.catalogItemId)
        : '';

      if (matchIdx === -1) {
        const record = {
          id: stableId,
          title: incoming.title,
          type: 'game',
          platform: 'Epic',
          platformId: 'Epic',
          source: 'epic',
          appName: incoming.appName,
          namespace: incoming.namespace || '',
          catalogItemId: incoming.catalogItemId || '',
          sandboxType: incoming.sandboxType || 'LIVE',
          isInstalled: Boolean(incoming.isInstalled),
          installDir: incoming.installDir || '',
          executable: incoming.executable || '',
          path: launchUrl,
          image: resolvedCover || '',
          cover: resolvedCover || '',
          backgroundImage: resolvedBg || '',
          background: resolvedBg || '',
          logo: resolvedLogo || '',
          description: incoming.description || '',
          publisher: incoming.publisher || '',
          releaseDate: incoming.releaseDate || '',
          playtimeMinutes: Number(incoming.playtimeMinutes || 0),
          playtime_forever: Number(incoming.playtimeMinutes || 0),
          lastSyncedAt: now,
        };
        existingGames.push(record);
        added++;
      } else {
        const prev = existingGames[matchIdx];
        const hasCustomImage =
          Boolean(prev.customImage) ||
          (Boolean(prev.image) && (
            String(prev.image).startsWith('local-file://') ||
            String(prev.image).startsWith('data:') ||
            (Boolean(prev.cover) && prev.image !== prev.cover)
          ));
        const hasCustomBackground =
          Boolean(prev.customBackground) ||
          (Boolean(prev.backgroundImage) && (
            String(prev.backgroundImage).startsWith('local-file://') ||
            String(prev.backgroundImage).startsWith('data:') ||
            (Boolean(prev.background) && prev.backgroundImage !== prev.background)
          ));
        const hasCustomLogo = Boolean(prev.customLogo) || Boolean(prev.logo);
        const hasCustomTitle = Boolean(prev.customTitle);

        // Preservar id original si el usuario ya lo tenia agregado manualmente o con override
        const merged = {
          ...prev,
          id: prev.id || stableId,
          title: (!hasCustomTitle && options.updateMetadata) ? (incoming.title || prev.title) : (prev.title || incoming.title),
          type: prev.type || 'game',
          platform: prev.platform || 'Epic',
          platformId: prev.platformId || 'Epic',
          source: prev.source || 'epic',
          appName: incoming.appName,
          namespace: incoming.namespace || prev.namespace || '',
          catalogItemId: incoming.catalogItemId || prev.catalogItemId || '',
          sandboxType: incoming.sandboxType || prev.sandboxType || 'LIVE',
          isInstalled: Boolean(incoming.isInstalled),
          installDir: incoming.isInstalled ? (incoming.installDir || prev.installDir || '') : '',
          executable: incoming.isInstalled ? (incoming.executable || prev.executable || '') : '',
          path: incoming.isInstalled
            ? (prev.path && !String(prev.path).startsWith('com.epicgames.launcher://') ? prev.path : launchUrl)
            : '',
          lastSyncedAt: now,
        };

        // Nunca sobrescribir portadas/fondos/logos personalizados del usuario aunque updateMetadata este activo
        if (!hasCustomImage) {
          if (resolvedCover && (options.updateMetadata || !prev.image)) {
            merged.image = resolvedCover;
          }
          if (resolvedCover && (options.updateMetadata || !prev.cover)) {
            merged.cover = resolvedCover;
          }
        } else if (resolvedCover && !prev.cover) {
          merged.cover = resolvedCover;
        }

        if (!hasCustomBackground) {
          if (resolvedBg && (options.updateMetadata || !prev.backgroundImage)) {
            merged.backgroundImage = resolvedBg;
          }
          if (resolvedBg && (options.updateMetadata || !prev.background)) {
            merged.background = resolvedBg;
          }
        } else if (resolvedBg && !prev.background) {
          merged.background = resolvedBg;
        }

        if (!hasCustomLogo && resolvedLogo && (options.updateMetadata || !prev.logo)) {
          merged.logo = resolvedLogo;
        }

        if (options.updateMetadata) {
          if (incoming.description) merged.description = incoming.description;
          if (incoming.publisher) merged.publisher = incoming.publisher;
          if (incoming.releaseDate) merged.releaseDate = incoming.releaseDate;
        } else {
          if (!prev.description && incoming.description) merged.description = incoming.description;
          if (!prev.publisher && incoming.publisher) merged.publisher = incoming.publisher;
          if (!prev.releaseDate && incoming.releaseDate) merged.releaseDate = incoming.releaseDate;
        }

        // El total ajustado por el usuario en WPS5 tiene prioridad sobre la nube.
        const localMinutes = Number(prev.playtimeMinutes ?? prev.playtime_forever ?? 0);
        const cloudMinutes = Number(incoming.playtimeMinutes ?? 0);
        const finalMinutes = prev.manualPlaytime ? localMinutes : Math.max(localMinutes, cloudMinutes);
        merged.playtimeMinutes = finalMinutes;
        merged.playtime_forever = finalMinutes;

        existingGames[matchIdx] = merged;
        updated++;
      }
    }

    // Si se detectaron instalaciones locales, cualquier juego Epic previo que ya no este
    // presente en los manifiestos instalados debe marcarse isInstalled=false sin eliminarse.
    if (options.detectLocalInstalls) {
      const installedAppNames = new Set(
        incomingEpicGames.filter((g) => g.isInstalled).map((g) => String(g.appName).toLowerCase())
      );
      for (let i = 0; i < existingGames.length; i++) {
        const g = existingGames[i];
        if (!g) continue;
        const isEpicRecord =
          String(g.id || '').startsWith('epic_') ||
          String(g.source || '').toLowerCase() === 'epic';
        if (!isEpicRecord) continue;
        if (g.isInstalled === false) continue;

        const gAppName = String(g.appName || String(g.id || '').replace(/^epic_/, '')).toLowerCase();
        const appNameMissing = gAppName ? !installedAppNames.has(gAppName) : false;

        // Comprobar si el directorio de instalación ya no existe en disco.
        // Solo se usa como criterio de desinstalación cuando el appName además
        // no aparece en los manifiestos locales (evita falsos positivos durante
        // instalaciones en curso donde el .item aún no existe).
        const installDir = String(g.installDir || '').trim();
        const dirGone = installDir ? !require('fs').existsSync(installDir) : false;

        // Marcar como no instalado solo si AMBAS condiciones se cumplen:
        // - el appName no está en los manifiestos detectados, Y
        // - la carpeta de instalación no existe en disco (o no había carpeta).
        // Usar OR causaría falsos negativos en instalaciones en curso (sin .item aún)
        // y falsos positivos en juegos de cuenta sin instalación local.
        if (appNameMissing && (dirGone || !installDir)) {
          existingGames[i] = {
            ...g,
            isInstalled: false,
            installDir: '',
            executable: '',
            path: String(g.path || '').startsWith('com.epicgames.launcher://') ? '' : g.path,
            lastSyncedAt: now,
          };
          updated++;
        }
      }
    }

    const epicGames = existingGames.filter(
      (g) => g && (String(g.id || '').startsWith('epic_') || String(g.source || '').toLowerCase() === 'epic')
    );

    return {
      games: existingGames,
      added,
      updated,
      epicGames,
    };
  }

  readDb() {
    try {
      if (!this.fs.existsSync(this.dbPath)) {
        return { games: [], media: [], users: [] };
      }
      const parsed = JSON.parse(this.fs.readFileSync(this.dbPath, 'utf8'));
      return {
        games: Array.isArray(parsed?.games) ? parsed.games : [],
        media: Array.isArray(parsed?.media) ? parsed.media : [],
        users: Array.isArray(parsed?.users) ? parsed.users : [],
        ...parsed,
      };
    } catch (err) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.PERSISTENCE_ERROR,
        `Error leyendo database.json: ${err.message}`,
        { cause: err }
      );
    }
  }

  writeDb(dbData) {
    try {
      const tmpPath = `${this.dbPath}.epic.tmp.${Date.now()}`;
      this.fs.writeFileSync(tmpPath, JSON.stringify(dbData, null, 2));
      this.fs.renameSync(tmpPath, this.dbPath);
    } catch (err) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.PERSISTENCE_ERROR,
        `Error guardando database.json: ${err.message}`,
        { cause: err }
      );
    }
  }

  /**
   * Devuelve los juegos Epic ya persistidos en database.json (para inicio rapido/offline).
   * @returns {Array<object>}
   */
  getStoredEpicGames() {
    try {
      const dbData = this.readDb();
      return dbData.games.filter(
        (g) => g && (String(g.id || '').startsWith('epic_') || String(g.source || '').toLowerCase() === 'epic')
      );
    } catch {
      return [];
    }
  }

  /**
   * Ejecuta la sincronizacion completa (instalados locales + biblioteca de cuenta Epic)
   * y actualiza database.json de manera idempotente.
   * @param {string} [userId='default']
   * @param {object} [overrideOptions]
   */
  async syncLibrary(userId = 'default', overrideOptions = {}) {
    const key = sanitizeUserId(userId);
    if (this.activeSyncPromises.has(key)) {
      return this.activeSyncPromises.get(key);
    }

    const run = async () => {
      const settings = { ...this.getSettings(userId), ...overrideOptions };
      this.setSyncStatus(userId, {
        syncing: true,
        phase: 'starting',
        foundCount: 0,
        importedCount: 0,
        error: null,
      });

      const localGamesMap = new Map();
      let localManifestErrors = [];

      if (settings.detectLocalInstalls || settings.importInstalledGames) {
        this.setSyncStatus(userId, { phase: 'scanning-local' });
        try {
          const { errors } = this.localService.getInstalledManifests();
          localManifestErrors = errors || [];
          const installed = this.localService.getInstalledGames();
          for (const g of installed) {
            localGamesMap.set(g.appName.toLowerCase(), g);
          }
        } catch (err) {
          if (!this.accountService.loadTokens(userId)) {
            const serialized = serializeEpicError(err);
            this.setSyncStatus(userId, { syncing: false, phase: 'error', error: serialized });
            return { success: false, error: serialized, games: this.getStoredEpicGames() };
          }
          console.warn('[EpicSync] Error escaneando instalaciones locales:', err.message);
        }
      }

      const combinedGamesMap = new Map();
      if (settings.importInstalledGames) {
        for (const [appKey, localGame] of localGamesMap.entries()) {
          combinedGamesMap.set(appKey, { ...localGame });
        }
      }

      const tokens = this.accountService.loadTokens(userId);
      let accountSyncCompleted = false;
      let accountError = null;
      let catalogErrors = 0;

      if (tokens) {
        try {
          this.setSyncStatus(userId, { phase: 'fetching-assets' });
          const accountStatus = await this.accountService.verifyAccount(userId);
          if (!accountStatus.connected || accountStatus.offline) {
            throw new EpicIntegrationError(
              accountStatus.error?.code || EPIC_ERROR_CODES.NOT_AUTHENTICATED,
              accountStatus.error?.message || 'No se pudo verificar la cuenta de Epic Games.'
            );
          }

          const { assets } = await this.fetchAccountAssets(userId);
          const filteredAssets = EpicLibraryService.filterAndDeduplicateAssets(assets);
          const playtimes = await this.fetchAccountPlaytimes(userId, accountStatus.accountId);

          if (filteredAssets.length === 0 && combinedGamesMap.size === 0) {
            this.setSyncStatus(userId, {
              syncing: false,
              phase: 'done',
              foundCount: 0,
              importedCount: 0,
              installedCount: 0,
              uninstalledCount: 0,
              lastSyncedAt: Date.now(),
              error: {
                code: EPIC_ERROR_CODES.EMPTY_LIBRARY,
                message: 'La cuenta vinculada no tiene juegos importables en Epic Games.',
              },
            });
            this.updateSettings(userId, { lastSyncedAt: Date.now() });
            return {
              success: true,
              games: [],
              added: 0,
              updated: 0,
              foundCount: 0,
              importedCount: 0,
              warning: EPIC_ERROR_CODES.EMPTY_LIBRARY,
            };
          }

          this.setSyncStatus(userId, {
            phase: 'fetching-catalog',
            foundCount: filteredAssets.length,
          });

          for (const asset of filteredAssets) {
            const appKey = String(asset.appName).toLowerCase();
            const localInstall = localGamesMap.get(appKey) || null;
            const isInstalled = Boolean(localInstall);

            if (!isInstalled && !settings.importUninstalledGames) {
              continue;
            }
            if (isInstalled && !settings.importInstalledGames) {
              continue;
            }

            let catalogItem = null;
            try {
              catalogItem = await this.catalogService.getCatalogItem(
                userId,
                asset.namespace,
                asset.catalogItemId,
                {
                  buildVersion: asset.buildVersion || '',
                  forceRefresh: Boolean(settings.updateMetadata),
                }
              );
            } catch (catErr) {
              catalogErrors++;
              console.warn('[EpicSync] Error consultando catalogo para', asset.appName, ':', catErr.message);
              // Si esta instalado localmente podemos conservar sus datos basicos sin abortar toda la biblioteca
              if (!isInstalled) continue;
            }

            if (catalogItem && !EpicCatalogService.isImportableGameCatalogItem(catalogItem, settings)) {
              // Si es DLC/plugin/complemento, remover si entro solo por error de manifiesto
              if (!localInstall) continue;
            }

            const normalizedMeta = catalogItem
              ? EpicCatalogService.normalizeCatalogMetadata(asset, catalogItem)
              : {
                appName: asset.appName,
                namespace: asset.namespace || '',
                catalogItemId: asset.catalogItemId || '',
                sandboxType: asset.sandboxType || 'LIVE',
                title: localInstall?.title || asset.appName,
              };

            const playtimeMinutes = playtimes.get(appKey) ?? 0;

            combinedGamesMap.set(appKey, {
              ...(localInstall || {}),
              ...normalizedMeta,
              id: `epic_${asset.appName}`,
              isInstalled,
              installDir: localInstall?.installDir || '',
              executable: localInstall?.executable || '',
              playtimeMinutes,
            });
          }

          accountSyncCompleted = true;
        } catch (err) {
          accountError = serializeEpicError(err);
          console.warn('[EpicSync] Error sincronizando cuenta de Epic:', accountError.message);
        }
      }

      const incomingGames = Array.from(combinedGamesMap.values());
      const dbData = this.readDb();
      const merged = EpicLibraryService.mergeEpicGamesIntoDatabase(dbData, incomingGames, {
        updateMetadata: Boolean(settings.updateMetadata),
        detectLocalInstalls: Boolean(settings.detectLocalInstalls),
        accountSyncCompleted,
      });

      dbData.games = merged.games;
      this.writeDb(dbData);

      const syncedAt = Date.now();
      if (!accountError) {
        this.updateSettings(userId, { lastSyncedAt: syncedAt });
      }

      const installedCount = merged.epicGames.filter((g) => g.isInstalled !== false).length;
      const uninstalledCount = merged.epicGames.filter((g) => g.isInstalled === false).length;

      const statusPayload = {
        syncing: false,
        phase: accountError ? 'partial' : 'done',
        foundCount: incomingGames.length,
        importedCount: merged.added + merged.updated,
        installedCount,
        uninstalledCount,
        lastSyncedAt: accountError ? this.getSettings(userId).lastSyncedAt : syncedAt,
        catalogErrors,
        manifestErrors: localManifestErrors.length,
        error: accountError,
      };
      this.setSyncStatus(userId, statusPayload);
      this.onLibraryUpdated(merged.epicGames);

      return {
        success: !accountError || incomingGames.length > 0,
        games: merged.epicGames,
        added: merged.added,
        updated: merged.updated,
        foundCount: incomingGames.length,
        importedCount: merged.added + merged.updated,
        installedCount,
        uninstalledCount,
        lastSyncedAt: statusPayload.lastSyncedAt,
        error: accountError,
      };
    };

    const promise = run().finally(() => {
      this.activeSyncPromises.delete(key);
    });
    this.activeSyncPromises.set(key, promise);
    return promise;
  }
}

module.exports = {
  EpicLibraryService,
  DEFAULT_SETTINGS,
  buildEpicLaunchUri,
  normalizeTitleForMatch,
};
