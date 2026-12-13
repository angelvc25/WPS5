'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { EPIC_ERROR_CODES, sanitizeLogMessage, serializeEpicError } = require('../electron/services/epic/epicErrors');
const { EpicLocalService, parseSimpleIni, cleanGameTitle } = require('../electron/services/epic/EpicLocalService');
const { EpicAccountService } = require('../electron/services/epic/EpicAccountService');
const { EpicCatalogService } = require('../electron/services/epic/EpicCatalogService');
const { EpicLibraryService, buildEpicLaunchUri } = require('../electron/services/epic/EpicLibraryService');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wps5-epic-test-'));
}

function createMockSafeStorage(available = true) {
  return {
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from('ENC:' + Buffer.from(plain, 'utf8').toString('base64'), 'utf8'),
    decryptString: (buf) => {
      const str = buf.toString('utf8');
      if (!str.startsWith('ENC:')) throw new Error('Invalid encrypted buffer');
      return Buffer.from(str.slice(4), 'base64').toString('utf8');
    },
  };
}

function createMockResponse(status, bodyObj) {
  const text = typeof bodyObj === 'string' ? bodyObj : JSON.stringify(bodyObj);
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
  };
}

test('sanitizeLogMessage redacts tokens, auth codes, and Basic headers', () => {
  const raw = 'Authorization: Bearer abc123.xyz header {"access_token":"secret_tok","refresh_token":"ref_tok"} ?code=AUTH999';
  const cleaned = sanitizeLogMessage(raw);
  assert.equal(cleaned.includes('abc123.xyz'), false);
  assert.equal(cleaned.includes('secret_tok'), false);
  assert.equal(cleaned.includes('ref_tok'), false);
  assert.equal(cleaned.includes('AUTH999'), false);
  assert.match(cleaned, /\[REDACTED\]/);
});

test('EpicAccountService extracts authorizationCode from redirect URL and JSON body', () => {
  assert.equal(
    EpicAccountService.extractAuthorizationCode('https://localhost/launcher/authorized?code=abcdef1234567890abcdef', ''),
    'abcdef1234567890abcdef'
  );
  assert.equal(
    EpicAccountService.extractAuthorizationCode(
      'https://www.epicgames.com/id/api/redirect',
      JSON.stringify({ redirectUrl: 'https://localhost/launcher/authorized?code=xyz987', authorizationCode: 'CODE1234567890ABCD' })
    ),
    'CODE1234567890ABCD'
  );
});

test('EpicAccountService refuses plaintext token storage when safeStorage is unavailable', async () => {
  const tmp = makeTempDir();
  try {
    const accountService = new EpicAccountService({
      userDataPath: tmp,
      safeStorage: createMockSafeStorage(false),
      fetch: async () => createMockResponse(200, {}),
    });

    await assert.rejects(
      () => accountService.exchangeAuthorizationCode('user1', 'VALIDCODE12345678'),
      (err) => err.code === EPIC_ERROR_CODES.SAFE_STORAGE_UNAVAILABLE
    );
    assert.equal(fs.existsSync(accountService.getTokenFilePath('user1')), false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('EpicAccountService handles auth exchange, persistence, token refresh on 401, offline check, and logout', async () => {
  const tmp = makeTempDir();
  try {
    let callCount = 0;
    const mockFetch = async (url, opts) => {
      callCount++;
      if (url.includes('/account/api/oauth/token')) {
        if (String(opts.body).includes('grant_type=authorization_code')) {
          return createMockResponse(200, {
            access_token: 'tok_v1',
            refresh_token: 'ref_v1',
            token_type: 'bearer',
            account_id: 'acc_123',
            displayName: 'VianaPlayer',
            expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
            refresh_expires_at: new Date(Date.now() + 86400 * 1000).toISOString(),
          });
        }
        if (String(opts.body).includes('grant_type=refresh_token')) {
          return createMockResponse(200, {
            access_token: 'tok_v2',
            refresh_token: 'ref_v2',
            token_type: 'bearer',
            account_id: 'acc_123',
            displayName: 'VianaPlayer',
            expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
            refresh_expires_at: new Date(Date.now() + 86400 * 1000).toISOString(),
          });
        }
      }
      if (url.includes('/account/api/public/account/acc_123')) {
        if (opts.headers.Authorization === 'bearer tok_v1') {
          return createMockResponse(401, { errorCode: 'errors.com.epicgames.common.authentication.token_verification_failed' });
        }
        if (opts.headers.Authorization === 'bearer tok_v2') {
          return createMockResponse(200, { id: 'acc_123', displayName: 'VianaPlayer' });
        }
      }
      if (url.includes('/sessions/kill/')) {
        return createMockResponse(204, '');
      }
      throw new Error('Unexpected URL: ' + url);
    };

    const accountService = new EpicAccountService({
      userDataPath: tmp,
      safeStorage: createMockSafeStorage(true),
      fetch: mockFetch,
    });

    // 1. Exchange code -> encrypted file created (not plaintext)
    await accountService.exchangeAuthorizationCode('1', 'AUTH_CODE_TEST_123456');
    const tokenFile = accountService.getTokenFilePath('1');
    assert.equal(fs.existsSync(tokenFile), true);
    const rawDisk = fs.readFileSync(tokenFile, 'utf8');
    assert.equal(rawDisk.includes('tok_v1'), false);

    // 2. Verify triggers refresh on expired/rejected tok_v1 -> upgrades to tok_v2
    const status = await accountService.verifyAccount('1');
    assert.equal(status.connected, true);
    assert.equal(status.accountId, 'acc_123');
    assert.equal(status.displayName, 'VianaPlayer');
    assert.equal(accountService.loadTokens('1').access_token, 'tok_v2');

    // 3. Offline behavior preserves session gracefully
    const offlineAccountService = new EpicAccountService({
      userDataPath: tmp,
      safeStorage: createMockSafeStorage(true),
      fetch: async () => { throw new Error('fetch failed'); },
    });
    const offlineStatus = await offlineAccountService.verifyAccount('1');
    assert.equal(offlineStatus.connected, true);
    assert.equal(offlineStatus.offline, true);
    assert.equal(offlineStatus.displayName, 'VianaPlayer');

    // 4. Logout clears tokens
    await accountService.logout('1');
    assert.equal(fs.existsSync(tokenFile), false);
    const afterLogout = await accountService.verifyAccount('1');
    assert.equal(afterLogout.connected, false);
    assert.ok(callCount >= 3);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('EpicLocalService detects multi-drive manifests, LauncherInstalled fallback, filters DLC/UE plugins, and parses composite launch URIs', () => {
  const tmp = makeTempDir();
  try {
    const programData = path.join(tmp, 'ProgramData');
    const manifestsDir = path.join(programData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    const ueDir = path.join(programData, 'Epic', 'UnrealEngineLauncher');
    const game1Dir = path.join(tmp, 'DriveD', 'EpicGames', 'AlanWake2');
    const game2MovedDir = path.join(tmp, 'DriveE', 'Games', 'Hades');
    const dlcDir = path.join(tmp, 'DriveD', 'EpicGames', 'AlanWake2DLC');
    const uePluginDir = path.join(tmp, 'DriveD', 'UEPlugins', 'Megascans');

    fs.mkdirSync(manifestsDir, { recursive: true });
    fs.mkdirSync(ueDir, { recursive: true });
    fs.mkdirSync(game1Dir, { recursive: true });
    fs.mkdirSync(game2MovedDir, { recursive: true });
    fs.mkdirSync(dlcDir, { recursive: true });
    fs.mkdirSync(uePluginDir, { recursive: true });

    fs.writeFileSync(path.join(game1Dir, 'AlanWake2.exe'), '');
    fs.writeFileSync(path.join(game2MovedDir, 'Hades.exe'), '');

    fs.writeFileSync(
      path.join(ueDir, 'LauncherInstalled.dat'),
      JSON.stringify({
        InstallationList: [
          { AppName: 'HadesApp', InstallLocation: game2MovedDir, AppVersion: '1.0' },
        ],
      })
    );

    fs.writeFileSync(
      path.join(manifestsDir, 'game1.item'),
      JSON.stringify({
        AppName: 'AlanWake2App',
        CatalogNamespace: 'ns1',
        CatalogItemId: 'cat1',
        DisplayName: 'Alan Wake 2™',
        InstallLocation: game1Dir,
        LaunchExecutable: 'AlanWake2.exe',
        AppCategories: ['games', 'applications'],
      })
    );

    // Moved game whose manifest InstallLocation is stale, resolved via LauncherInstalled.dat
    fs.writeFileSync(
      path.join(manifestsDir, 'game2.item'),
      JSON.stringify({
        AppName: 'HadesApp',
        CatalogNamespace: 'ns2',
        CatalogItemId: 'cat2',
        DisplayName: 'Hades',
        InstallLocation: path.join(tmp, 'NonExistentDrive', 'Hades'),
        LaunchExecutable: 'Hades.exe',
        AppCategories: ['games', 'applications'],
      })
    );

    // Non-launchable DLC should be excluded
    fs.writeFileSync(
      path.join(manifestsDir, 'dlc.item'),
      JSON.stringify({
        AppName: 'AlanWake2SeasonPass',
        MainGameAppName: 'AlanWake2App',
        DisplayName: 'Alan Wake 2 DLC',
        InstallLocation: dlcDir,
        AppCategories: ['addons'],
      })
    );

    // UE plugin should be excluded
    fs.writeFileSync(
      path.join(manifestsDir, 'plugin.item'),
      JSON.stringify({
        AppName: 'MegascansPlugin',
        DisplayName: 'Megascans Plugin',
        InstallLocation: uePluginDir,
        CompatibleApps: ['UE_5.3'],
        AppCategories: ['plugins/engine'],
      })
    );

    const localService = new EpicLocalService({
      env: { ProgramData: programData, __EPIC_SKIP_REGISTRY__: '1', __EPIC_SKIP_DRIVE_SCAN__: '1' },
      platform: 'win32',
    });

    const installed = localService.getInstalledGames();
    assert.equal(installed.length, 2);
    const aw2 = installed.find((g) => g.appName === 'AlanWake2App');
    const hades = installed.find((g) => g.appName === 'HadesApp');
    assert.equal(aw2.title, 'Alan Wake 2');
    assert.equal(hades.installDir, path.normalize(game2MovedDir));
    assert.equal(localService.findGameInstallDir('ns1:cat1:AlanWake2App'), path.normalize(game1Dir));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('EpicCatalogService filters non-game assets per Playnite rules and normalizes metadata', () => {
  assert.equal(
    EpicCatalogService.isImportableGameCatalogItem({
      categories: [{ path: 'applications' }, { path: 'games' }],
    }),
    true
  );
  assert.equal(
    EpicCatalogService.isImportableGameCatalogItem({
      categories: [{ path: 'applications' }, { path: 'addons' }],
      mainGameItem: { id: 'base1' },
    }),
    false
  );
  assert.equal(
    EpicCatalogService.isImportableGameCatalogItem({
      categories: [{ path: 'applications' }, { path: 'addons/launchable' }],
      mainGameItem: { id: 'base1' },
    }),
    true
  );
  assert.equal(
    EpicCatalogService.isImportableGameCatalogItem({
      categories: [{ path: 'applications' }, { path: 'digitalextras' }],
    }),
    false
  );
  assert.equal(
    EpicCatalogService.isImportableGameCatalogItem({
      categories: [{ path: 'applications' }],
      customAttributes: { ThirdPartyManagedApp: { type: 'STRING', value: 'The EA App' } },
    }),
    false
  );

  const meta = EpicCatalogService.normalizeCatalogMetadata(
    { appName: 'RocketLeague', namespace: 'nsRL', catalogItemId: 'catRL', sandboxType: 'LIVE' },
    {
      title: 'Rocket League®',
      description: 'Car soccer',
      developer: 'Psyonix',
      releaseInfo: [{ dateAdded: '2020-09-23T00:00:00.000Z' }],
      keyImages: [
        { type: 'DieselGameBoxTall', url: 'https://cdn.epic/cover.jpg' },
        { type: 'DieselStoreFrontWide', url: 'https://cdn.epic/bg.jpg' },
      ],
    }
  );
  assert.equal(meta.title, 'Rocket League');
  assert.equal(meta.cover, 'https://cdn.epic/cover.jpg');
  assert.equal(meta.background, 'https://cdn.epic/bg.jpg');
  assert.equal(meta.releaseDate, '2020-09-23');
});

test('EpicLibraryService syncs paginated assets, avoids duplicates, detects uninstalls, and preserves manual/other-platform data', async () => {
  const tmp = makeTempDir();
  try {
    const programData = path.join(tmp, 'ProgramData');
    const manifestsDir = path.join(programData, 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
    const installedGameDir = path.join(tmp, 'Games', 'Control');
    fs.mkdirSync(manifestsDir, { recursive: true });
    fs.mkdirSync(installedGameDir, { recursive: true });
    fs.writeFileSync(path.join(installedGameDir, 'Control.exe'), '');

    const manifestPath = path.join(manifestsDir, 'control.item');
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        AppName: 'ControlApp',
        CatalogNamespace: 'nsCtrl',
        CatalogItemId: 'catCtrl',
        DisplayName: 'Control',
        InstallLocation: installedGameDir,
        LaunchExecutable: 'Control.exe',
        AppCategories: ['applications'],
      })
    );

    const dbPath = path.join(tmp, 'database.json');
    fs.writeFileSync(
      dbPath,
      JSON.stringify({
        games: [
          { id: 'steam_620', title: 'Portal 2', platform: 'Steam', isFavorite: true },
          { id: 'epic_ControlApp', title: 'Control (Custom)', platform: 'Epic', isFavorite: true, isPinned: true, image: 'local-file:///C:/custom.jpg' },
        ],
        media: [],
        users: [{ id: '1', name: 'Player 1' }],
      })
    );

    const mockFetch = async (url) => {
      if (url.includes('/account/api/public/account/acc_1')) {
        return createMockResponse(200, { id: 'acc_1', displayName: 'Tester' });
      }
      if (url.includes('/library/api/public/items') && !url.includes('cursor=')) {
        return createMockResponse(200, {
          responseMetadata: { nextCursor: 'page2' },
          records: [
            { appName: 'ControlApp', namespace: 'nsCtrl', catalogItemId: 'catCtrl', buildVersion: '1.0', sandboxType: 'LIVE' },
            { appName: 'UE_Asset', namespace: 'ue', catalogItemId: 'catUE', sandboxType: 'LIVE' },
          ],
        });
      }
      if (url.includes('cursor=page2')) {
        return createMockResponse(200, {
          responseMetadata: { nextCursor: null },
          records: [
            { appName: 'ControlApp', namespace: 'nsCtrl', catalogItemId: 'catCtrl', buildVersion: '1.0', sandboxType: 'LIVE' }, // duplicate
            { appName: 'CelesteApp', namespace: 'nsCel', catalogItemId: 'catCel', buildVersion: '1.2', sandboxType: 'LIVE' },
          ],
        });
      }
      if (url.includes('/playtime/account/acc_1/all')) {
        return createMockResponse(200, [
          { accountId: 'acc_1', artifactId: 'ControlApp', totalTime: 7200 },
        ]);
      }
      if (url.includes('/namespace/nsCtrl/bulk/items')) {
        return createMockResponse(200, {
          catCtrl: {
            id: 'catCtrl',
            title: 'Control',
            description: 'Action adventure',
            categories: [{ path: 'applications' }],
            keyImages: [{ type: 'DieselGameBoxTall', url: 'https://cdn.epic/control.jpg' }],
          },
        });
      }
      if (url.includes('/namespace/nsCel/bulk/items')) {
        return createMockResponse(200, {
          catCel: {
            id: 'catCel',
            title: 'Celeste',
            description: 'Platformer',
            categories: [{ path: 'applications' }],
            keyImages: [{ type: 'DieselGameBoxTall', url: 'https://cdn.epic/celeste.jpg' }],
          },
        });
      }
      throw new Error('Unexpected fetch: ' + url);
    };

    const localService = new EpicLocalService({ env: { ProgramData: programData, __EPIC_SKIP_REGISTRY__: '1', __EPIC_SKIP_DRIVE_SCAN__: '1' }, platform: 'win32' });
    const accountService = new EpicAccountService({
      userDataPath: tmp,
      safeStorage: createMockSafeStorage(true),
      localService,
      fetch: mockFetch,
    });
    accountService.saveTokens('1', {
      access_token: 'tok_ok',
      refresh_token: 'ref_ok',
      token_type: 'bearer',
      account_id: 'acc_1',
      expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
      refresh_expires_at: new Date(Date.now() + 86400 * 1000).toISOString(),
    });

    const catalogService = new EpicCatalogService({ userDataPath: tmp, accountService, localService });
    const libraryService = new EpicLibraryService({
      userDataPath: tmp,
      dbPath,
      accountService,
      localService,
      catalogService,
    });

    // First sync
    const res1 = await libraryService.syncLibrary('1');
    assert.equal(res1.success, true);
    assert.equal(res1.games.length, 2);

    const db1 = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    assert.equal(db1.games.some((g) => g.id === 'steam_620' && g.isFavorite === true), true);
    const ctrl1 = db1.games.find((g) => g.id === 'epic_ControlApp');
    const cel1 = db1.games.find((g) => g.id === 'epic_CelesteApp');
    assert.equal(ctrl1.title, 'Control (Custom)'); // preserved custom title
    assert.equal(ctrl1.isFavorite, true); // preserved favorite
    assert.equal(ctrl1.isPinned, true); // preserved pin
    assert.equal(ctrl1.image, 'local-file:///C:/custom.jpg'); // preserved custom cover
    assert.equal(ctrl1.playtimeMinutes, 120); // 7200s -> 120m
    assert.equal(ctrl1.isInstalled, true);
    assert.equal(ctrl1.path, buildEpicLaunchUri('ControlApp', 'nsCtrl', 'catCtrl'));
    assert.equal(cel1.isInstalled, false);
    assert.equal(cel1.path, '');

    // Second sync -> idempotent (no duplicates)
    const res2 = await libraryService.syncLibrary('1');
    assert.equal(res2.games.length, 2);
    const db2 = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    assert.equal(db2.games.length, 3); // steam_620 + Control + Celeste

    // Uninstall Control -> isInstalled becomes false, record preserved
    fs.unlinkSync(manifestPath);
    const res3 = await libraryService.syncLibrary('1');
    assert.equal(res3.games.length, 2);
    const ctrl3 = res3.games.find((g) => g.id === 'epic_ControlApp');
    assert.equal(ctrl3.isInstalled, false);
    assert.equal(ctrl3.path, '');
    assert.equal(ctrl3.isFavorite, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('parseSimpleIni and serializeEpicError handle edge cases safely', () => {
  const ini = parseSimpleIni('[Portal.OnlineSubsystemMcp.OnlineIdentityMcp Prod]\nDomain=account-public-service-prod03.ol.epicgames.com/\n');
  assert.equal(
    ini['Portal.OnlineSubsystemMcp.OnlineIdentityMcp Prod'].Domain,
    'account-public-service-prod03.ol.epicgames.com/'
  );
  assert.equal(cleanGameTitle('Fortnite™ ®'), 'Fortnite');
  const netErr = serializeEpicError(new Error('fetch failed'));
  assert.equal(netErr.code, EPIC_ERROR_CODES.NETWORK_ERROR);
  assert.equal(netErr.retryable, true);
});

test('EpicLibraryService preserves existing database games on network error and merges manual Epic games without duplication', async () => {
  const tmp = makeTempDir();
  try {
    const dbPath = path.join(tmp, 'database.json');
    fs.writeFileSync(
      dbPath,
      JSON.stringify({
        games: [
          {
            id: 'manual_100',
            title: 'Celeste',
            platform: 'Epic',
            path: 'com.epicgames.launcher://apps/CelesteApp?action=launch&silent=true',
            isFavorite: true,
            playtimeMinutes: 45,
          },
          {
            id: 'xbox_minecraft',
            title: 'Minecraft',
            platform: 'Xbox',
          },
        ],
        media: [],
        users: [],
      })
    );

    const localService = new EpicLocalService({ env: { ProgramData: path.join(tmp, 'NoProgramData'), __EPIC_SKIP_REGISTRY__: '1', __EPIC_SKIP_DRIVE_SCAN__: '1' }, platform: 'win32' });
    const failingAccountService = new EpicAccountService({
      userDataPath: tmp,
      safeStorage: createMockSafeStorage(true),
      localService,
      fetch: async () => { throw new Error('fetch failed'); },
    });
    failingAccountService.saveTokens('1', {
      access_token: 'tok_ok',
      refresh_token: 'ref_ok',
      token_type: 'bearer',
      account_id: 'acc_1',
      expires_at: new Date(Date.now() + 3600 * 1000).toISOString(),
      refresh_expires_at: new Date(Date.now() + 86400 * 1000).toISOString(),
    });

    const catalogService = new EpicCatalogService({ userDataPath: tmp, accountService: failingAccountService, localService });
    const libraryService = new EpicLibraryService({
      userDataPath: tmp,
      dbPath,
      accountService: failingAccountService,
      localService,
      catalogService,
    });

    // Offline sync should not delete manual or Xbox entries
    const offlineSync = await libraryService.syncLibrary('1');
    assert.ok(offlineSync.error);
    const dbAfterOffline = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    assert.equal(dbAfterOffline.games.length, 2);
    assert.equal(dbAfterOffline.games[0].id, 'manual_100');
    assert.equal(dbAfterOffline.games[1].id, 'xbox_minecraft');

    // Merge incoming Epic Celeste should attach to manual_100 without duplicating
    const merged = EpicLibraryService.mergeEpicGamesIntoDatabase(
      dbAfterOffline,
      [
        {
          appName: 'CelesteApp',
          namespace: 'nsCel',
          catalogItemId: 'catCel',
          title: 'Celeste',
          isInstalled: false,
          playtimeMinutes: 10,
        },
      ],
      { updateMetadata: false, detectLocalInstalls: false, accountSyncCompleted: true }
    );
    assert.equal(merged.games.length, 2);
    const cel = merged.games.find((g) => g.id === 'manual_100');
    assert.equal(cel.appName, 'CelesteApp');
    assert.equal(cel.isFavorite, true);
    assert.equal(cel.playtimeMinutes, 45); // preserves higher local playtime
    assert.equal(cel.isInstalled, false);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Epic IPC handlers validate inputs and never expose tokens', async () => {
  const { registerEpicIpc } = require('../electron/ipc/epic');
  const handlers = new Map();
  const mockIpcMain = {
    handle: (channel, fn) => handlers.set(channel, fn),
  };

  registerEpicIpc({
    ipcMain: mockIpcMain,
    epicAccountService: {
      verifyAccount: async () => ({ connected: false, accountId: null, displayName: null }),
      loginInteractive: async () => ({ success: false }),
      logout: async () => ({ success: true }),
    },
    epicLibraryService: {
      getSettings: () => ({ importInstalledGames: true, importUninstalledGames: true, autoSyncOnStartup: true, updateMetadata: false, detectLocalInstalls: true, lastSyncedAt: null }),
      updateSettings: (_u, patch) => ({ ...patch }),
      getSyncStatus: () => ({ syncing: false, phase: 'idle', foundCount: 0, importedCount: 0, lastSyncedAt: null, error: null }),
      syncLibrary: async () => ({ success: true, games: [] }),
      getStoredEpicGames: () => [],
    },
    epicLocalService: {
      isLauncherInstalled: () => false,
    },
  });

  assert.equal(handlers.has('epic:get-account-status'), true);
  assert.equal(handlers.has('epic:login'), true);
  assert.equal(handlers.has('epic:logout'), true);
  assert.equal(handlers.has('epic:sync-library'), true);
  assert.equal(handlers.has('epic:get-sync-status'), true);
  assert.equal(handlers.has('epic:get-library-settings'), true);
  assert.equal(handlers.has('epic:update-library-settings'), true);

  const badSettings = await handlers.get('epic:update-library-settings')(null, { userId: '1', settings: { importInstalledGames: 'not-a-bool' } });
  assert.equal(badSettings.success, false);
  assert.equal(badSettings.error.code, EPIC_ERROR_CODES.INVALID_INPUT);

  const goodStatus = await handlers.get('epic:get-account-status')(null, { userId: '1' });
  assert.equal(goodStatus.success, true);
  assert.equal(goodStatus.connected, false);
});

test('EpicLocalService detects Epic Games Launcher v2 (com.epicgames.eglv2) manifests and activity signals', () => {
  const tmp = makeTempDir();
  try {
    const localAppData = path.join(tmp, 'LocalAppData');
    const eglV2Dir = path.join(localAppData, 'com.epicgames.eglv2');
    const v1ItemsDir = path.join(eglV2Dir, 'import-scan', 'v1-items');
    const downloadDir = path.join(eglV2Dir, 'download');
    const settingsDir = path.join(eglV2Dir, 'settings');
    const game1Dir = path.join(tmp, 'DriveE', 'Epic Games', 'TheCallistoProtocol');
    const game2Dir = path.join(tmp, 'DriveC', 'Users', 'Tester', 'Epic Games', 'Hades');

    fs.mkdirSync(v1ItemsDir, { recursive: true });
    fs.mkdirSync(downloadDir, { recursive: true });
    fs.mkdirSync(settingsDir, { recursive: true });
    fs.mkdirSync(game1Dir, { recursive: true });
    fs.mkdirSync(path.join(game2Dir, '.egstore'), { recursive: true });
    fs.writeFileSync(path.join(game1Dir, 'TheCallistoProtocol.exe'), '');

    fs.writeFileSync(
      path.join(v1ItemsDir, 'CALLISTO.item'),
      JSON.stringify({
        AppName: '256ba8bdd1ff4c26a0b2d3776d1a1bf6',
        CatalogNamespace: '6b0541b5d9aa476cbf407643ab3b1d7d',
        CatalogItemId: '96571224db9a4dae8414e06050230e51',
        DisplayName: 'The Callisto Protocol',
        InstallLocation: game1Dir,
        LaunchExecutable: 'TheCallistoProtocol.exe',
        AppCategories: ['games', 'applications'],
      })
    );

    fs.writeFileSync(
      path.join(settingsDir, 'app-settings.json'),
      JSON.stringify({ defaultInstallDir: path.dirname(game2Dir) })
    );
    fs.writeFileSync(
      path.join(downloadDir, 'activity.json'),
      JSON.stringify({
        acc1: [
          { key: '6b0541b5d9aa476cbf407643ab3b1d7d:96571224db9a4dae8414e06050230e51:256ba8bdd1ff4c26a0b2d3776d1a1bf6', kind: 'installed' },
          { key: 'nsHades:catHades:HadesApp', kind: 'installed' },
        ],
      })
    );

    const localService = new EpicLocalService({
      env: {
        ProgramData: path.join(tmp, 'NoProgramData'),
        LOCALAPPDATA: localAppData,
        __EPIC_SKIP_REGISTRY__: '1',
        __EPIC_SKIP_DRIVE_SCAN__: '1',
      },
      platform: 'win32',
    });

    assert.equal(localService.isLauncherInstalled(), true);
    const installed = localService.getInstalledGames();
    assert.equal(installed.length, 2);

    const callisto = installed.find((g) => g.appName === '256ba8bdd1ff4c26a0b2d3776d1a1bf6');
    const hades = installed.find((g) => g.appName === 'HadesApp');
    assert.equal(callisto.title, 'The Callisto Protocol');
    assert.equal(callisto.installDir, path.normalize(game1Dir));
    assert.equal(callisto.isInstalled, true);
    assert.equal(hades.installDir, path.normalize(game2Dir));
    assert.equal(hades.isInstalled, true);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('EpicLibraryService never overwrites custom user covers/backgrounds/logos even when updateMetadata is true', () => {
  const db = {
    games: [
      {
        id: 'epic_CustomApp',
        appName: 'CustomApp',
        title: 'Custom Game',
        platform: 'Epic',
        image: 'https://cdn.steamgriddb.com/custom-cover.png',
        cover: 'https://cdn.epic/catalog-cover.jpg',
        backgroundImage: 'https://cdn.steamgriddb.com/custom-bg.png',
        background: 'https://cdn.epic/catalog-bg.jpg',
        logo: 'https://cdn.steamgriddb.com/custom-logo.png',
        customImage: true,
        customBackground: true,
        customLogo: true,
      },
      {
        id: 'epic_SgdbHttpApp',
        appName: 'SgdbHttpApp',
        title: 'SGDB HTTP Game',
        platform: 'Epic',
        image: 'https://cdn.steamgriddb.com/user-chosen.png',
        cover: 'https://cdn.epic/default-cover.jpg',
      },
    ],
  };

  const merged = EpicLibraryService.mergeEpicGamesIntoDatabase(
    db,
    [
      {
        appName: 'CustomApp',
        title: 'Epic Official Title',
        cover: 'https://cdn.epic/new-catalog-cover.jpg',
        background: 'https://cdn.epic/new-catalog-bg.jpg',
        logo: 'https://cdn.epic/new-catalog-logo.png',
        isInstalled: true,
      },
      {
        appName: 'SgdbHttpApp',
        title: 'SGDB HTTP Game',
        cover: 'https://cdn.epic/default-cover.jpg',
        isInstalled: false,
      },
    ],
    { updateMetadata: true, detectLocalInstalls: true, accountSyncCompleted: true }
  );

  const custom = merged.games.find((g) => g.id === 'epic_CustomApp');
  const sgdb = merged.games.find((g) => g.id === 'epic_SgdbHttpApp');
  assert.equal(custom.image, 'https://cdn.steamgriddb.com/custom-cover.png');
  assert.equal(custom.backgroundImage, 'https://cdn.steamgriddb.com/custom-bg.png');
  assert.equal(custom.logo, 'https://cdn.steamgriddb.com/custom-logo.png');
  assert.equal(sgdb.image, 'https://cdn.steamgriddb.com/user-chosen.png');
});
