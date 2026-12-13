'use strict';

const fs = require('fs');
const path = require('path');
const { EPIC_ERROR_CODES, EpicIntegrationError } = require('./epicErrors');
const { cleanGameTitle } = require('./EpicLocalService');

const DEFAULT_CATALOG_HOST = 'catalog-public-service-prod06.ol.epicgames.com';
const CATALOG_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias para metadatos estaticos del catalogo

const COVER_IMAGE_TYPES = [
  'DieselGameBoxTall',
  'OfferImageTall',
  'Thumbnail',
  'DieselGameBox',
  'OfferImageWide',
];

const BACKGROUND_IMAGE_TYPES = [
  'DieselStoreFrontWide',
  'OfferImageWide',
  'DieselGameBox',
  'DieselGameBoxWide',
  'FeaturedMedia',
];

const LOGO_IMAGE_TYPES = [
  'DieselGameBoxLogo',
  'ProductLogo',
];

function pickImageFromKeyImages(keyImages, preferredTypes) {
  if (!Array.isArray(keyImages) || keyImages.length === 0) return null;
  for (const type of preferredTypes) {
    const found = keyImages.find(
      (img) => img && img.url && String(img.type || '').toLowerCase() === type.toLowerCase()
    );
    if (found?.url) return found.url;
  }
  return null;
}

/**
 * Servicio de catalogo y normalizacion de metadatos de Epic Games Store.
 */
class EpicCatalogService {
  /**
   * @param {object} opts
   * @param {string} opts.userDataPath
   * @param {object} opts.accountService
   * @param {object} [opts.localService]
   * @param {object} [opts.fs]
   */
  constructor(opts = {}) {
    this.userDataPath = opts.userDataPath;
    this.accountService = opts.accountService;
    this.localService = opts.localService || null;
    this.fs = opts.fs || fs;
    this.cacheDir = path.join(this.userDataPath, 'epic-catalog-cache');
  }

  getCatalogBaseUrl() {
    const fromIni = this.localService?.getPortalEndpointsFromConfig?.();
    const host = fromIni?.catalogHost || DEFAULT_CATALOG_HOST;
    return `https://${host}/catalog/api/shared/namespace/`;
  }

  getCacheFilePath(namespace, catalogItemId, buildVersion = '') {
    const raw = `${namespace}_${catalogItemId}_${buildVersion}`.replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(this.cacheDir, `${raw}.json`);
  }

  readCachedCatalogMap(cachePath, { allowExpired = false } = {}) {
    if (!cachePath || !this.fs.existsSync(cachePath)) return null;
    try {
      const stat = this.fs.statSync(cachePath);
      if (!allowExpired && Date.now() - stat.mtimeMs > CATALOG_CACHE_TTL_MS) {
        return null;
      }
      const raw = this.fs.readFileSync(cachePath, 'utf8');
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  writeCachedCatalogMap(cachePath, data) {
    if (!cachePath || !data) return;
    try {
      this.fs.mkdirSync(this.cacheDir, { recursive: true });
      this.fs.writeFileSync(cachePath, JSON.stringify(data, null, 2));
    } catch (err) {
      console.warn('[EpicCatalog] Error guardando cache de catalogo:', err.message);
    }
  }

  /**
   * Equivalente a EpicAccountClient.GetCatalogItem() de Playnite, con soporte de
   * actualizacion forzada de metadatos y cache persistente.
   * @param {string} userId
   * @param {string} namespace
   * @param {string} catalogItemId
   * @param {object} [options]
   * @param {string} [options.buildVersion]
   * @param {boolean} [options.forceRefresh]
   * @returns {Promise<object>}
   */
  async getCatalogItem(userId, namespace, catalogItemId, options = {}) {
    if (!namespace || !catalogItemId) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.INVALID_INPUT,
        'Faltan namespace o catalogItemId para consultar el catalogo de Epic.'
      );
    }

    const cachePath = this.getCacheFilePath(namespace, catalogItemId, options.buildVersion || '');
    if (!options.forceRefresh) {
      const cached = this.readCachedCatalogMap(cachePath);
      if (cached && cached[catalogItemId]) {
        return cached[catalogItemId];
      }
    }

    const url = `${this.getCatalogBaseUrl()}${encodeURIComponent(namespace)}/bulk/items?id=${encodeURIComponent(catalogItemId)}&country=US&locale=en-US&includeMainGameDetails=true`;
    let catalogMap;
    try {
      catalogMap = await this.accountService.authenticatedGet(userId, url);
    } catch (err) {
      // Fallback a cache expirado si falla la red
      const stale = this.readCachedCatalogMap(cachePath, { allowExpired: true });
      if (stale && stale[catalogItemId]) {
        return stale[catalogItemId];
      }
      if (err instanceof EpicIntegrationError) throw err;
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.CATALOG_ERROR,
        `Error consultando el catalogo de Epic para ${catalogItemId}: ${err.message}`,
        { cause: err }
      );
    }

    if (!catalogMap || typeof catalogMap !== 'object' || !catalogMap[catalogItemId]) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.CATALOG_ERROR,
        `No se encontro el articulo de catalogo ${catalogItemId} (${namespace}) en Epic.`
      );
    }

    this.writeCachedCatalogMap(cachePath, catalogMap);
    return catalogMap[catalogItemId];
  }

  /**
   * Reglas exactas de Playnite (EpicLibrary.GetLibraryGames) para filtrar activos no jugables
   * (DLCs, extras digitales, plugins de Unreal Engine y opcionalmente EA App / Ubisoft Connect).
   * @param {object} catalogItem
   * @param {object} [settings]
   * @returns {boolean} true si debe importarse como juego independiente
   */
  static isImportableGameCatalogItem(catalogItem, settings = {}) {
    if (!catalogItem || typeof catalogItem !== 'object') return false;
    const categories = Array.isArray(catalogItem.categories) ? catalogItem.categories : [];
    const hasCategory = (target) => categories.some((c) => c && c.path === target);

    if (!hasCategory('applications')) {
      return false;
    }

    if (catalogItem.mainGameItem != null && !hasCategory('addons/launchable')) {
      return false;
    }

    if (hasCategory('digitalextras') || hasCategory('plugins') || hasCategory('plugins/engine')) {
      return false;
    }

    const customAttrs = catalogItem.customAttributes || {};
    const thirdPartyApp = String(customAttrs.ThirdPartyManagedApp?.value || '').toLowerCase();
    if (thirdPartyApp === 'the ea app' && !settings.importEAGames) {
      return false;
    }

    const partnerLink = String(customAttrs.partnerLinkType?.value || '').toLowerCase();
    if (partnerLink === 'ubisoft' && !settings.importUbisoftGames) {
      return false;
    }

    return true;
  }

  /**
   * Normaliza un item del catalogo + asset de biblioteca al formato de metadatos de WConsole.
   * @param {object} asset
   * @param {object} catalogItem
   * @returns {object}
   */
  static normalizeCatalogMetadata(asset, catalogItem) {
    const keyImages = Array.isArray(catalogItem?.keyImages) ? catalogItem.keyImages : [];
    const releaseDates = Array.isArray(catalogItem?.releaseInfo)
      ? catalogItem.releaseInfo.map((r) => r?.dateAdded).filter(Boolean)
      : [];
    const releaseDate = releaseDates[0] || catalogItem?.creationDate || null;

    return {
      appName: asset.appName,
      namespace: asset.namespace || catalogItem?.namespace || '',
      catalogItemId: asset.catalogItemId || catalogItem?.id || '',
      sandboxType: asset.sandboxType || 'LIVE',
      title: cleanGameTitle(catalogItem?.title || asset.appName),
      description: String(catalogItem?.description || '').trim(),
      publisher: catalogItem?.developer ? String(catalogItem.developer).trim() : '',
      releaseDate: releaseDate ? String(releaseDate).slice(0, 10) : '',
      cover: pickImageFromKeyImages(keyImages, COVER_IMAGE_TYPES),
      background: pickImageFromKeyImages(keyImages, BACKGROUND_IMAGE_TYPES),
      logo: pickImageFromKeyImages(keyImages, LOGO_IMAGE_TYPES),
    };
  }
}

module.exports = {
  EpicCatalogService,
  pickImageFromKeyImages,
};
