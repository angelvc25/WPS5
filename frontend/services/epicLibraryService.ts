export interface EpicAccountStatus {
  success: boolean;
  connected: boolean;
  offline?: boolean;
  accountId?: string | null;
  displayName?: string | null;
  lastSyncedAt?: number | null;
  error?: { code: string; message: string; retryable?: boolean } | null;
}

export interface EpicLibrarySettings {
  importInstalledGames: boolean;
  importUninstalledGames: boolean;
  autoSyncOnStartup: boolean;
  updateMetadata: boolean;
  detectLocalInstalls: boolean;
  importEAGames?: boolean;
  importUbisoftGames?: boolean;
  lastSyncedAt: number | null;
}

export interface EpicSyncStatus {
  syncing: boolean;
  phase: string;
  foundCount: number;
  importedCount: number;
  installedCount?: number;
  uninstalledCount?: number;
  lastSyncedAt: number | null;
  catalogErrors?: number;
  manifestErrors?: number;
  error?: { code: string; message: string; retryable?: boolean } | null;
}

export interface EpicSyncResult {
  success: boolean;
  games: any[];
  added?: number;
  updated?: number;
  foundCount?: number;
  importedCount?: number;
  installedCount?: number;
  uninstalledCount?: number;
  lastSyncedAt?: number | null;
  warning?: string;
  error?: { code: string; message: string; retryable?: boolean } | null;
}

function getElectronApi(): any {
  if (typeof window === 'undefined') return null;
  return (window as any).electronAPI || null;
}

export async function getEpicAccountStatus(userId?: string): Promise<EpicAccountStatus> {
  const api = getElectronApi();
  if (!api?.epicGetAccountStatus) {
    return { success: false, connected: false };
  }
  return api.epicGetAccountStatus(userId || 'default');
}

export async function loginEpicAccount(userId?: string): Promise<EpicAccountStatus> {
  const api = getElectronApi();
  if (!api?.epicLogin) {
    return {
      success: false,
      connected: false,
      error: { code: 'DESKTOP_ONLY', message: 'Solo disponible en escritorio.' },
    };
  }
  return api.epicLogin(userId || 'default');
}

export async function logoutEpicAccount(userId?: string): Promise<{ success: boolean; error?: any }> {
  const api = getElectronApi();
  if (!api?.epicLogout) {
    return { success: false };
  }
  return api.epicLogout(userId || 'default');
}

export async function getEpicLibrarySettings(userId?: string): Promise<{
  success: boolean;
  launcherInstalled?: boolean;
  settings: EpicLibrarySettings;
}> {
  const api = getElectronApi();
  const fallback: EpicLibrarySettings = {
    importInstalledGames: true,
    importUninstalledGames: true,
    autoSyncOnStartup: true,
    updateMetadata: false,
    detectLocalInstalls: true,
    lastSyncedAt: null,
  };
  if (!api?.epicGetLibrarySettings) {
    return { success: false, launcherInstalled: false, settings: fallback };
  }
  const res = await api.epicGetLibrarySettings(userId || 'default');
  return {
    success: Boolean(res?.success),
    launcherInstalled: Boolean(res?.launcherInstalled),
    settings: res?.settings || fallback,
  };
}

export async function updateEpicLibrarySettings(
  userId: string | undefined,
  patch: Partial<EpicLibrarySettings>
): Promise<{ success: boolean; settings?: EpicLibrarySettings; error?: any }> {
  const api = getElectronApi();
  if (!api?.epicUpdateLibrarySettings) {
    return { success: false };
  }
  return api.epicUpdateLibrarySettings(userId || 'default', patch);
}

export async function syncEpicLibrary(
  userId?: string,
  options?: Partial<EpicLibrarySettings>
): Promise<EpicSyncResult> {
  const api = getElectronApi();
  if (!api?.epicSyncLibrary) {
    return { success: false, games: [] };
  }
  return api.epicSyncLibrary(userId || 'default', options);
}

export async function getEpicSyncStatus(userId?: string): Promise<EpicSyncStatus | null> {
  const api = getElectronApi();
  if (!api?.epicGetSyncStatus) return null;
  const res = await api.epicGetSyncStatus(userId || 'default');
  return res?.success ? res.status : null;
}

export async function fetchStoredEpicGames(): Promise<any[]> {
  const api = getElectronApi();
  if (!api?.epicGetStoredGames) return [];
  try {
    const res = await api.epicGetStoredGames();
    return res?.success && Array.isArray(res.games) ? res.games : [];
  } catch {
    return [];
  }
}
