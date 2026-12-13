'use strict';

const fs = require('fs');
const path = require('path');
const { EPIC_ERROR_CODES, EpicIntegrationError } = require('./epicErrors');
const { EPIC_LAUNCHER_USER_AGENT } = require('./EpicLocalService');

// Credenciales publicas del cliente EpicGamesLauncher utilizadas en PlayniteExtensions (EpicAccountClient.cs)
const EPIC_LAUNCHER_CLIENT_ID = '34a02cf8f4414e29b15921876da36f9a';
const EPIC_LAUNCHER_AUTH_BASIC =
  'MzRhMDJjZjhmNDQxNGUyOWIxNTkyMTg3NmRhMzZmOWE6ZGFhZmJjY2M3Mzc3NDUwMzlkZmZlNTNkOTRmYzc2Y2Y=';

const DEFAULT_OAUTH_HOST = 'account-public-service-prod03.ol.epicgames.com';
const DEFAULT_ACCOUNT_HOST = 'account-public-service-prod03.ol.epicgames.com';

const EPIC_AUTH_CODE_URL = `https://www.epicgames.com/id/api/redirect?clientId=${EPIC_LAUNCHER_CLIENT_ID}&responseType=code`;
const EPIC_LOGIN_URL = 'https://www.epicgames.com/id/login?responseType=code';

const REQUEST_TIMEOUT_MS = 15000;
const AUTH_WINDOW_TIMEOUT_MS = 5 * 60 * 1000;
const TOKEN_REFRESH_SKEW_MS = 2 * 60 * 1000;

function sanitizeUserId(userId) {
  const clean = String(userId || 'default').trim().replace(/[^a-zA-Z0-9_-]/g, '_');
  return clean || 'default';
}

class EpicAccountService {
  /**
   * @param {object} opts
   * @param {string} opts.userDataPath
   * @param {object} [opts.safeStorage]
   * @param {Function} [opts.BrowserWindow]
   * @param {Function} [opts.getMainWindow]
   * @param {object} [opts.localService]
   * @param {Function} [opts.fetch]
   * @param {object} [opts.fs]
   */
  constructor(opts = {}) {
    this.userDataPath = opts.userDataPath;
    this.safeStorage = opts.safeStorage;
    this.BrowserWindow = opts.BrowserWindow || null;
    this.getMainWindow = opts.getMainWindow || (() => null);
    this.localService = opts.localService || null;
    this.fetch = opts.fetch || globalThis.fetch;
    this.fs = opts.fs || fs;
    this.authDir = path.join(this.userDataPath, 'epic-auth');
    this.authLocks = new Map();
  }

  getEndpoints() {
    const fromIni = this.localService?.getPortalEndpointsFromConfig?.();
    const oauthHost = fromIni?.oauthHost || DEFAULT_OAUTH_HOST;
    const accountHost = fromIni?.accountHost || DEFAULT_ACCOUNT_HOST;
    return {
      oauthUrl: `https://${oauthHost}/account/api/oauth/token`,
      accountUrl: `https://${accountHost}/account/api/public/account/`,
      killSessionUrl: `https://${oauthHost}/account/api/oauth/sessions/kill/`,
    };
  }

  getTokenFilePath(userId = 'default') {
    return path.join(this.authDir, `${sanitizeUserId(userId)}.bin`);
  }

  isSafeStorageReady() {
    return Boolean(
      this.safeStorage &&
      typeof this.safeStorage.isEncryptionAvailable === 'function' &&
      this.safeStorage.isEncryptionAvailable()
    );
  }

  ensureSafeStorageReady() {
    if (!this.isSafeStorageReady()) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.SAFE_STORAGE_UNAVAILABLE,
        'El cifrado seguro del sistema (Electron safeStorage) no esta disponible; no se guardaran tokens en texto plano.'
      );
    }
  }

  saveTokens(userId, tokenPayload) {
    this.ensureSafeStorageReady();
    if (!tokenPayload || !tokenPayload.access_token || !tokenPayload.account_id) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.UNEXPECTED_RESPONSE,
        'Respuesta de tokens de Epic incompleta.'
      );
    }

    try {
      this.fs.mkdirSync(this.authDir, { recursive: true });
      const encryptedBuffer = this.safeStorage.encryptString(JSON.stringify(tokenPayload));
      const filePath = this.getTokenFilePath(userId);
      const tmpPath = `${filePath}.tmp.${Date.now()}`;
      this.fs.writeFileSync(tmpPath, encryptedBuffer);
      this.fs.renameSync(tmpPath, filePath);
    } catch (err) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.PERSISTENCE_ERROR,
        `No se pudieron guardar las credenciales cifradas de Epic: ${err.message}`,
        { cause: err }
      );
    }
  }

  loadTokens(userId = 'default') {
    const filePath = this.getTokenFilePath(userId);
    if (!this.fs.existsSync(filePath)) return null;
    this.ensureSafeStorageReady();

    try {
      const encrypted = this.fs.readFileSync(filePath);
      const json = this.safeStorage.decryptString(encrypted);
      const parsed = JSON.parse(json);
      if (!parsed || !parsed.access_token || !parsed.account_id) {
        return null;
      }
      return parsed;
    } catch (err) {
      console.warn('[EpicAuth] No se pudieron descifrar tokens guardados:', err.message);
      return null;
    }
  }

  clearTokens(userId = 'default') {
    const filePath = this.getTokenFilePath(userId);
    try {
      if (this.fs.existsSync(filePath)) {
        this.fs.unlinkSync(filePath);
      }
    } catch (err) {
      console.warn('[EpicAuth] Error eliminando archivo de tokens:', err.message);
    }
  }

  isTokenExpiringSoon(tokens) {
    if (!tokens?.expires_at) return false;
    const expiresMs = Date.parse(tokens.expires_at);
    if (!Number.isFinite(expiresMs)) return false;
    return Date.now() + TOKEN_REFRESH_SKEW_MS >= expiresMs;
  }

  isRefreshTokenExpired(tokens) {
    if (!tokens?.refresh_expires_at) return false;
    const refreshExpiresMs = Date.parse(tokens.refresh_expires_at);
    if (!Number.isFinite(refreshExpiresMs)) return false;
    return Date.now() >= refreshExpiresMs;
  }

  async fetchJsonWithTimeout(url, options = {}) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs || REQUEST_TIMEOUT_MS);
    try {
      const response = await this.fetch(url, {
        ...options,
        signal: controller.signal,
      });
      const text = await response.text();
      let data = null;
      if (text) {
        try {
          data = JSON.parse(text);
        } catch {
          data = null;
        }
      }
      return { ok: response.ok, status: response.status, data, rawText: text };
    } catch (err) {
      if (err?.name === 'AbortError') {
        throw new EpicIntegrationError(
          EPIC_ERROR_CODES.NETWORK_ERROR,
          'Tiempo de espera agotado al conectar con los servicios de Epic Games.',
          { retryable: true, cause: err }
        );
      }
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.NETWORK_ERROR,
        `Error de conexion con Epic Games: ${err.message}`,
        { retryable: true, cause: err }
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async exchangeAuthorizationCode(userId, authorizationCode) {
    const cleanCode = String(authorizationCode || '').trim().replace(/^"+|"+$/g, '');
    if (!cleanCode) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.AUTH_FAILED,
        'No se obtuvo el codigo de autorizacion de Epic Games.'
      );
    }

    this.ensureSafeStorageReady();
    const { oauthUrl } = this.getEndpoints();
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      code: cleanCode,
      token_type: 'eg1',
    }).toString();

    const res = await this.fetchJsonWithTimeout(oauthUrl, {
      method: 'POST',
      headers: {
        Authorization: `basic ${EPIC_LAUNCHER_AUTH_BASIC}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': EPIC_LAUNCHER_USER_AGENT,
      },
      body,
    });

    if (!res.ok || !res.data || res.data.errorCode || !res.data.access_token) {
      const epicErr = res.data?.errorCode || `HTTP ${res.status}`;
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.AUTH_FAILED,
        `Epic rechazo el intercambio de autorizacion (${epicErr}).`,
        { statusCode: res.status, epicErrorCode: res.data?.errorCode || null }
      );
    }

    this.saveTokens(userId, res.data);
    return res.data;
  }

  async refreshTokens(userId = 'default') {
    const existing = this.loadTokens(userId);
    if (!existing?.refresh_token) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.NOT_AUTHENTICATED,
        'No hay sesion de Epic Games guardada.'
      );
    }
    if (this.isRefreshTokenExpired(existing)) {
      this.clearTokens(userId);
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.TOKEN_EXPIRED,
        'La sesion de Epic Games expiro. Vuelve a vincular tu cuenta.'
      );
    }

    const { oauthUrl } = this.getEndpoints();
    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: existing.refresh_token,
      token_type: 'eg1',
    }).toString();

    const res = await this.fetchJsonWithTimeout(oauthUrl, {
      method: 'POST',
      headers: {
        Authorization: `basic ${EPIC_LAUNCHER_AUTH_BASIC}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': EPIC_LAUNCHER_USER_AGENT,
      },
      body,
    });

    if (!res.ok || !res.data || res.data.errorCode || !res.data.access_token) {
      const epicCode = res.data?.errorCode || null;
      const isRevoked =
        res.status === 400 ||
        res.status === 401 ||
        /invalid_token|invalid_grant|expired|oauth/i.test(String(epicCode || ''));
      if (isRevoked) {
        this.clearTokens(userId);
      }
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.TOKEN_REFRESH_FAILED,
        `No se pudo renovar la sesion de Epic Games${epicCode ? ` (${epicCode})` : ''}.`,
        { statusCode: res.status, epicErrorCode: epicCode, retryable: !isRevoked }
      );
    }

    this.saveTokens(userId, res.data);
    return res.data;
  }

  /**
   * Devuelve un access_token valido (renovandolo si esta por expirar).
   * @param {string} [userId='default']
   * @param {object} [options]
   * @param {boolean} [options.forceRefresh=false]
   * @returns {Promise<object>}
   */
  async getValidTokens(userId = 'default', options = {}) {
    const tokens = this.loadTokens(userId);
    if (!tokens) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.NOT_AUTHENTICATED,
        'No hay ninguna cuenta de Epic Games vinculada.'
      );
    }
    if (options.forceRefresh || this.isTokenExpiringSoon(tokens)) {
      return this.refreshTokens(userId);
    }
    return tokens;
  }

  /**
   * Ejecuta una peticion GET autenticada a servicios de Epic con renovacion automatica
   * si el token expiro o fue invalidado (errorCode de Epic o HTTP 401).
   * @param {string} userId
   * @param {string} url
   * @returns {Promise<any>}
   */
  async authenticatedGet(userId, url) {
    let tokens = await this.getValidTokens(userId);
    let res = await this.fetchJsonWithTimeout(url, {
      method: 'GET',
      headers: {
        Authorization: `${tokens.token_type || 'bearer'} ${tokens.access_token}`,
        'User-Agent': EPIC_LAUNCHER_USER_AGENT,
      },
    });

    const hasTokenError =
      res.status === 401 ||
      (res.data?.errorCode && /expired_token|invalid_token|token_verification_failed|malformed_token/i.test(res.data.errorCode));

    if (hasTokenError) {
      tokens = await this.refreshTokens(userId);
      res = await this.fetchJsonWithTimeout(url, {
        method: 'GET',
        headers: {
          Authorization: `${tokens.token_type || 'bearer'} ${tokens.access_token}`,
          'User-Agent': EPIC_LAUNCHER_USER_AGENT,
        },
      });
    }

    if (res.status === 429) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.RATE_LIMITED,
        'Epic Games ha limitado temporalmente las solicitudes. Intenta de nuevo en unos minutos.',
        { statusCode: 429, retryable: true }
      );
    }

    if (res.data && typeof res.data === 'object' && !Array.isArray(res.data) && res.data.errorCode) {
      const code = String(res.data.errorCode);
      if (/expired_token|invalid_token|token_verification_failed/i.test(code)) {
        throw new EpicIntegrationError(
          EPIC_ERROR_CODES.TOKEN_EXPIRED,
          `El token de Epic Games expiro (${code}).`,
          { statusCode: res.status, epicErrorCode: code }
        );
      }
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.UNEXPECTED_RESPONSE,
        `Error de Epic Games (${code}).`,
        { statusCode: res.status, epicErrorCode: code }
      );
    }

    if (!res.ok || res.data === null) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.UNEXPECTED_RESPONSE,
        `Respuesta inesperada de Epic Games (HTTP ${res.status}).`,
        { statusCode: res.status, retryable: res.status >= 500 }
      );
    }

    return res.data;
  }

  /**
   * Verifica la identidad de la cuenta autenticada llamando a Account Public Service.
   * @param {string} [userId='default']
   * @returns {Promise<{ connected: boolean, accountId: string | null, displayName: string | null, offline?: boolean, error?: object }>}
   */
  async verifyAccount(userId = 'default') {
    const tokens = this.loadTokens(userId);
    if (!tokens) {
      return { connected: false, accountId: null, displayName: null };
    }

    const { accountUrl } = this.getEndpoints();
    try {
      const account = await this.authenticatedGet(userId, `${accountUrl}${encodeURIComponent(tokens.account_id)}`);
      if (!account || account.id !== tokens.account_id) {
        return {
          connected: false,
          accountId: null,
          displayName: null,
          error: {
            code: EPIC_ERROR_CODES.UNEXPECTED_RESPONSE,
            message: 'No se pudo verificar la identidad de la cuenta de Epic.',
          },
        };
      }
      return {
        connected: true,
        accountId: account.id,
        displayName: account.displayName || tokens.displayName || account.id,
      };
    } catch (err) {
      if (err instanceof EpicIntegrationError && err.code === EPIC_ERROR_CODES.NETWORK_ERROR) {
        // Sin internet: conservar sesion local si el refresh token aun no caduco
        if (!this.isRefreshTokenExpired(tokens)) {
          return {
            connected: true,
            offline: true,
            accountId: tokens.account_id,
            displayName: tokens.displayName || tokens.account_id,
            error: { code: err.code, message: err.message },
          };
        }
      }
      return {
        connected: false,
        accountId: null,
        displayName: null,
        error: {
          code: err.code || EPIC_ERROR_CODES.AUTH_FAILED,
          message: err.message || 'Sesion de Epic no valida.',
        },
      };
    }
  }

  /**
   * Extrae un authorizationCode de una URL de redireccion o contenido JSON/HTML de Epic.
   * @param {string} url
   * @param {string} [bodyText]
   * @returns {string | null}
   */
  static extractAuthorizationCode(url, bodyText = '') {
    const urlStr = String(url || '');
    const urlMatch = urlStr.match(/(?:localhost\/launcher\/authorized|[?&]code=)([a-zA-Z0-9]+)/i);
    if (urlStr.includes('code=')) {
      try {
        const parsed = new URL(urlStr);
        const codeParam = parsed.searchParams.get('code');
        if (codeParam && /^[a-zA-Z0-9]{16,}$/.test(codeParam)) return codeParam;
      } catch {
        if (urlMatch && urlMatch[1]) return urlMatch[1];
      }
    }

    const text = String(bodyText || '').trim();
    if (!text) return null;

    if (text.startsWith('{')) {
      try {
        const parsed = JSON.parse(text);
        if (parsed?.authorizationCode && typeof parsed.authorizationCode === 'string') {
          return parsed.authorizationCode.trim();
        }
        if (parsed?.redirectUrl && typeof parsed.redirectUrl === 'string') {
          const inner = parsed.redirectUrl.match(/[?&]code=([a-zA-Z0-9]+)/i);
          if (inner && inner[1]) return inner[1];
        }
      } catch {
        // Ignorar texto que no sea JSON valido
      }
    }

    const redirectMatch = text.match(/localhost\/launcher\/authorized\?code=([a-zA-Z0-9]+)/i);
    if (redirectMatch && redirectMatch[1]) {
      return redirectMatch[1];
    }

    return null;
  }

  /**
   * Abre la ventana oficial de inicio de sesion de Epic Games (sin manejar contraseñas en WConsole)
   * y completa el intercambio OAuth2 por authorization_code.
   * @param {string} [userId='default']
   * @returns {Promise<{ success: boolean, accountId?: string, displayName?: string, error?: object }>}
   */
  async loginInteractive(userId = 'default') {
    this.ensureSafeStorageReady();
    if (!this.BrowserWindow) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.AUTH_FAILED,
        'BrowserWindow no disponible para autenticacion.'
      );
    }

    if (this.authLocks.get(userId)) {
      throw new EpicIntegrationError(
        EPIC_ERROR_CODES.AUTH_FAILED,
        'Ya hay un inicio de sesion de Epic Games en curso.'
      );
    }

    this.authLocks.set(userId, true);
    let authWindow = null;

    try {
      const authorizationCode = await new Promise((resolve, reject) => {
        let settled = false;
        let timeoutId = null;

        const finish = (err, code) => {
          if (settled) return;
          settled = true;
          if (timeoutId) clearTimeout(timeoutId);
          if (authWindow && !authWindow.isDestroyed()) {
            try {
              authWindow.webContents.session.clearStorageData().catch(() => { });
            } catch { /* noop */ }
            authWindow.close();
          }
          if (err) reject(err);
          else resolve(code);
        };

        const parentWindow = this.getMainWindow?.();
        authWindow = new this.BrowserWindow({
          width: 580,
          height: 720,
          parent: parentWindow && !parentWindow.isDestroyed() ? parentWindow : undefined,
          modal: Boolean(parentWindow && !parentWindow.isDestroyed()),
          show: true,
          autoHideMenuBar: true,
          title: 'Epic Games — Iniciar sesión',
          webPreferences: {
            partition: 'epic-auth-session',
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
          },
        });

        const wc = authWindow.webContents;
        wc.setUserAgent(EPIC_LAUNCHER_USER_AGENT);

        // Limpiar cookies previas para permitir cambiar de cuenta limpiamente
        wc.session.clearStorageData().catch(() => { });

        let requestedAuthRedirect = false;

        const inspectCurrentPage = async (urlHint) => {
          if (settled || !authWindow || authWindow.isDestroyed()) return;
          try {
            const currentUrl = urlHint || wc.getURL();
            const directCode = EpicAccountService.extractAuthorizationCode(currentUrl, '');
            if (directCode) {
              finish(null, directCode);
              return;
            }

            const bodyText = await wc.executeJavaScript(
              'document.body ? (document.body.innerText || document.body.textContent || "") : ""',
              true
            );
            const extracted = EpicAccountService.extractAuthorizationCode(currentUrl, bodyText);
            if (extracted) {
              finish(null, extracted);
              return;
            }

            // Si Epic redirigio fuera de /id/login a una pagina ya autenticada sin devolver code=
            // directamente, consultamos /id/api/redirect dentro de la misma sesion con cookies.
            const isStillInAuthFlow =
              !currentUrl ||
              currentUrl === 'about:blank' ||
              currentUrl.includes('/id/login') ||
              currentUrl.includes('/id/register') ||
              currentUrl.includes('/id/logout') ||
              currentUrl.includes('/id/api/redirect');

            if (!isStillInAuthFlow && !requestedAuthRedirect && currentUrl.includes('epicgames.com')) {
              requestedAuthRedirect = true;
              await authWindow.loadURL(EPIC_AUTH_CODE_URL, { userAgent: EPIC_LAUNCHER_USER_AGENT });
            }
          } catch {
            // Seguir esperando navegacion
          }
        };

        wc.on('will-redirect', (_event, url) => {
          const code = EpicAccountService.extractAuthorizationCode(url, '');
          if (code) finish(null, code);
        });

        wc.on('will-navigate', (_event, url) => {
          const code = EpicAccountService.extractAuthorizationCode(url, '');
          if (code) finish(null, code);
        });

        wc.on('did-navigate', (_event, url) => {
          void inspectCurrentPage(url);
        });

        wc.on('did-finish-load', () => {
          void inspectCurrentPage();
        });

        authWindow.on('closed', () => {
          finish(
            new EpicIntegrationError(
              EPIC_ERROR_CODES.AUTH_CANCELLED,
              'Ventana de inicio de sesión de Epic Games cerrada antes de completar.'
            )
          );
        });

        timeoutId = setTimeout(() => {
          finish(
            new EpicIntegrationError(
              EPIC_ERROR_CODES.AUTH_TIMEOUT,
              'Tiempo de espera agotado al iniciar sesion en Epic Games.'
            )
          );
        }, AUTH_WINDOW_TIMEOUT_MS);

        authWindow.loadURL(EPIC_LOGIN_URL, { userAgent: EPIC_LAUNCHER_USER_AGENT }).catch((err) => {
          finish(
            new EpicIntegrationError(
              EPIC_ERROR_CODES.NETWORK_ERROR,
              `No se pudo cargar la pagina de inicio de sesion de Epic Games: ${err.message}`,
              { retryable: true, cause: err }
            )
          );
        });
      });

      this.clearTokens(userId);
      await this.exchangeAuthorizationCode(userId, authorizationCode);
      const account = await this.verifyAccount(userId);
      if (!account.connected) {
        this.clearTokens(userId);
        throw new EpicIntegrationError(
          EPIC_ERROR_CODES.AUTH_FAILED,
          account.error?.message || 'No se pudo verificar la cuenta de Epic Games tras el inicio de sesion.'
        );
      }

      return {
        success: true,
        accountId: account.accountId,
        displayName: account.displayName,
      };
    } finally {
      this.authLocks.delete(userId);
    }
  }

  /**
   * Revoca la sesion actual en Epic (si es posible) y elimina los tokens cifrados del dispositivo.
   * @param {string} [userId='default']
   */
  async logout(userId = 'default') {
    const tokens = this.loadTokens(userId);
    if (tokens?.access_token) {
      const { killSessionUrl } = this.getEndpoints();
      try {
        await this.fetchJsonWithTimeout(`${killSessionUrl}${encodeURIComponent(tokens.access_token)}`, {
          method: 'DELETE',
          headers: {
            Authorization: `${tokens.token_type || 'bearer'} ${tokens.access_token}`,
            'User-Agent': EPIC_LAUNCHER_USER_AGENT,
          },
          timeoutMs: 5000,
        });
      } catch {
        // Aunque falle la revocacion remota (p.ej. offline), eliminamos credenciales locales
      }
    }
    this.clearTokens(userId);
    return { success: true };
  }
}

module.exports = {
  EpicAccountService,
  EPIC_LAUNCHER_CLIENT_ID,
  EPIC_LOGIN_URL,
};
