export interface EpicLaunchableItem {
  id?: string;
  platform?: string;
  platformId?: string;
  source?: string;
  path?: string;
  appName?: string;
  namespace?: string;
  catalogItemId?: string;
  isInstalled?: boolean;
}

export function isEpicGame(item: EpicLaunchableItem | null | undefined): boolean {
  if (!item) return false;
  return (
    item.platform === 'Epic' ||
    item.platformId === 'Epic' ||
    item.source === 'epic' ||
    String(item.id || '').startsWith('epic_')
  );
}

export function isEpicGameInstalled(item: EpicLaunchableItem | null | undefined): boolean {
  if (!item) return false;
  return item.isInstalled === true;
}

export function getEpicAppName(item: EpicLaunchableItem | null | undefined): string | null {
  if (!item) return null;
  if (item.appName && item.appName.trim()) return item.appName.trim();
  const idStr = String(item.id || '');
  if (idStr.startsWith('epic_')) {
    const rest = idStr.slice(5).trim();
    if (rest) return rest;
  }
  if (item.path) {
    const match = item.path.match(/^com\.epicgames\.launcher:\/\/apps\/([^?]+)\?action=launch/i);
    if (match) {
      const decoded = decodeURIComponent(match[1]);
      return decoded.includes(':') ? decoded.split(':').pop() || null : decoded;
    }
  }
  return null;
}

export function buildEpicRunUrl(appName: string, namespace?: string, catalogItemId?: string): string {
  if (namespace && catalogItemId && appName) {
    const composite = `${namespace}:${catalogItemId}:${appName}`;
    return `com.epicgames.launcher://apps/${encodeURIComponent(composite)}?action=launch&silent=true`;
  }
  return `com.epicgames.launcher://apps/${encodeURIComponent(appName)}?action=launch&silent=true`;
}

export function buildEpicInstallUrl(appName: string, namespace?: string, catalogItemId?: string, title?: string): string {
  let url: string;
  if (namespace && catalogItemId && appName) {
    const composite = `${namespace}:${catalogItemId}:${appName}`;
    url = `com.epicgames.launcher://apps/${encodeURIComponent(composite)}?action=install`;
  } else {
    url = `com.epicgames.launcher://apps/${encodeURIComponent(appName)}?action=install`;
  }
  if (title && title.trim()) {
    url += `&title=${encodeURIComponent(title.trim())}`;
  }
  return url;
}

export function resolveEpicLaunchPath(item: EpicLaunchableItem | null | undefined): string | undefined {
  if (!item || !isEpicGame(item)) return undefined;
  if (!isEpicGameInstalled(item)) return undefined;
  if (item.path) return item.path;
  const appName = getEpicAppName(item);
  return appName ? buildEpicRunUrl(appName, item.namespace, item.catalogItemId) : undefined;
}

export function resolveEpicInstallPath(item: EpicLaunchableItem | null | undefined): string | undefined {
  if (!item || !isEpicGame(item) || isEpicGameInstalled(item)) return undefined;
  const appName = getEpicAppName(item);
  const title = (item as any).title as string | undefined;
  return appName ? buildEpicInstallUrl(appName, item.namespace, item.catalogItemId, title) : undefined;
}

export function buildEpicUninstallUrl(appName: string, namespace?: string, catalogItemId?: string): string {
  if (namespace && catalogItemId && appName) {
    const composite = `${namespace}:${catalogItemId}:${appName}`;
    return `com.epicgames.launcher://apps/${encodeURIComponent(composite)}?action=uninstall`;
  }
  return `com.epicgames.launcher://apps/${encodeURIComponent(appName)}?action=uninstall`;
}

export function resolveEpicUninstallPath(item: EpicLaunchableItem | null | undefined): string | undefined {
  if (!item || !isEpicGame(item) || !isEpicGameInstalled(item)) return undefined;
  const appName = getEpicAppName(item);
  return appName ? buildEpicUninstallUrl(appName, item.namespace, item.catalogItemId) : undefined;
}
