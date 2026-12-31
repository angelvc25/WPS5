import type { useTranslation } from '@/contexts/LanguageContext';
import { Linking, Platform } from 'react-native';
import { isEpicGame, isEpicGameInstalled, type EpicLaunchableItem } from './epicLaunchService';
import { toastService } from './toastService';

// Consume la acción antes de iniciar una sesión, incluso si falla el instalador.
export function handleStoreInstall(
  item: EpicLaunchableItem & { title?: string },
  path: string | undefined,
  t: ReturnType<typeof useTranslation>['t'],
  onEpicInstall?: () => void,
): boolean {
  const epic = isEpicGame(item) && !isEpicGameInstalled(item);
  if (!epic && !/^steam:\/\/install\//i.test(path ?? '')) return false;
  if (!path) {
    toastService.show(t('epic.notInstalledToast'));
    return true;
  }

  if (epic) onEpicInstall?.();
  const open = async (url: string) => {
    const api = Platform.OS === 'web' && (window as any).electronAPI;
    if (api?.openExternalUrl) {
      const result = await api.openExternalUrl(url);
      if (result?.success === false) throw new Error(result.error);
    } else {
      await Linking.openURL(url);
    }
    if (epic) {
      toastService.show(t('epic.openingInstallerToast', { gameTitle: item.title ?? '' }), {
        icon: require('@/assets/images/Epicico.png'),
        source: 'epic',
      });
    }
  };
  void open(path).catch(() => toastService.show(t('toast.error')));
  return true;
}
