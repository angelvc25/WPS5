'use strict';

/**
 * Codigos de error estructurados para la integracion nativa de Epic Games Store.
 * Ningun mensaje incluye tokens, cookies ni credenciales.
 */
const EPIC_ERROR_CODES = {
  NOT_AUTHENTICATED: 'EPIC_NOT_AUTHENTICATED',
  TOKEN_EXPIRED: 'EPIC_TOKEN_EXPIRED',
  TOKEN_REFRESH_FAILED: 'EPIC_TOKEN_REFRESH_FAILED',
  SAFE_STORAGE_UNAVAILABLE: 'EPIC_SAFE_STORAGE_UNAVAILABLE',
  AUTH_CANCELLED: 'EPIC_AUTH_CANCELLED',
  AUTH_TIMEOUT: 'EPIC_AUTH_TIMEOUT',
  AUTH_FAILED: 'EPIC_AUTH_FAILED',
  NETWORK_ERROR: 'EPIC_NETWORK_ERROR',
  UNEXPECTED_RESPONSE: 'EPIC_UNEXPECTED_RESPONSE',
  EMPTY_LIBRARY: 'EPIC_EMPTY_LIBRARY',
  CATALOG_ERROR: 'EPIC_CATALOG_ERROR',
  MANIFEST_ERROR: 'EPIC_MANIFEST_ERROR',
  DUPLICATE_GAME: 'EPIC_DUPLICATE_GAME',
  PERSISTENCE_ERROR: 'EPIC_PERSISTENCE_ERROR',
  RATE_LIMITED: 'EPIC_RATE_LIMITED',
  INVALID_INPUT: 'EPIC_INVALID_INPUT',
};

class EpicIntegrationError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {object} [options]
   */
  constructor(code, message, options = {}) {
    super(message || code);
    this.name = 'EpicIntegrationError';
    this.code = code || EPIC_ERROR_CODES.UNEXPECTED_RESPONSE;
    this.retryable = Boolean(options.retryable);
    this.statusCode = options.statusCode ?? null;
    this.epicErrorCode = options.epicErrorCode ?? null;
    if (options.cause) {
      this.cause = options.cause;
    }
  }
}

/**
 * Redacta tokens o secretos que pudieran colarse en mensajes externos.
 * @param {unknown} input
 * @returns {string}
 */
function sanitizeLogMessage(input) {
  const text = String(input ?? '');
  return text
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [REDACTED]')
    .replace(/("(?:access_token|refresh_token|authorizationCode|sid|code|token|cookie)"\s*:\s*")([^"]+)(")/gi, '$1[REDACTED]$3')
    .replace(/(code=|refresh_token=|access_token=|sid=)([^&\s]+)/gi, '$1[REDACTED]');
}

/**
 * Convierte un error arbitrario en una respuesta segura serializable por IPC.
 * @param {unknown} err
 * @returns {{ code: string, message: string, retryable: boolean, epicErrorCode: string | null }}
 */
function serializeEpicError(err) {
  if (err instanceof EpicIntegrationError) {
    return {
      code: err.code,
      message: sanitizeLogMessage(err.message),
      retryable: err.retryable,
      epicErrorCode: err.epicErrorCode || null,
    };
  }
  const msg = sanitizeLogMessage(err?.message || String(err || 'Error desconocido en Epic'));
  const isNetwork =
    err?.name === 'AbortError' ||
    /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|network/i.test(msg);
  return {
    code: isNetwork ? EPIC_ERROR_CODES.NETWORK_ERROR : EPIC_ERROR_CODES.UNEXPECTED_RESPONSE,
    message: msg,
    retryable: isNetwork,
    epicErrorCode: null,
  };
}

module.exports = {
  EPIC_ERROR_CODES,
  EpicIntegrationError,
  sanitizeLogMessage,
  serializeEpicError,
};
