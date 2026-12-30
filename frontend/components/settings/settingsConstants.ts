import { Platform } from 'react-native';
import { type SteamDeckRepoPost, type SteamDeckRepoVideoType } from '../../services/steamDeckRepoService';

export function compareVersions(a: string, b: string): number {
  const aParts = a.split('.').map(Number);
  const bParts = b.split('.').map(Number);
  const length = Math.max(aParts.length, bParts.length);

  for (let i = 0; i < length; i++) {
    const aNum = aParts[i] || 0;
    const bNum = bParts[i] || 0;
    if (aNum > bNum) return 1;
    if (aNum < bNum) return -1;
  }
  return 0;
}

export type SettingsScreenType =
  | 'main'
  | 'guide'
  | 'accessibility'
  | 'users_and_accounts'
  | 'profile'
  | 'profile_edit'
  | 'profile_edit_detail'
  | 'online_auth'
  | 'emulation'
  | 'themes'
  | 'sound'
  | 'storage'
  | 'network'
  | 'notifications'
  | 'captures'
  | 'system';

export const OVERLAY_COMBO_OPTIONS = [
  { id: 'SELECT_START', labelKey: 'settings.comboSelectStart' },
  { id: 'L3_R3', labelKey: 'settings.comboL3R3' },
  { id: 'L1_R1', labelKey: 'settings.comboL1R1' },
  { id: 'L2_R2_START', labelKey: 'settings.comboL2R2Start' },
  { id: 'PS_START', labelKey: 'settings.comboPsStart' },
] as const;

export const GAMEPAD_BUTTON_NAMES: Record<number, string> = {
  0: 'A/×',
  1: 'B/○',
  2: 'X/□',
  3: 'Y/△',
  4: 'L1',
  5: 'R1',
  6: 'L2',
  7: 'R2',
  8: 'Select/Share',
  9: 'Start/Options',
  10: 'L3',
  11: 'R3',
  12: 'D↑',
  13: 'D↓',
  14: 'D←',
  15: 'D→',
  16: 'Guía / PS',
};

export function formatCustomCombo(combo: string): string {
  if (!combo?.startsWith('RAW:')) return combo;
  const indices = combo.substring(4).split(',').map(Number);
  return indices.map((i) => GAMEPAD_BUTTON_NAMES[i] ?? `Btn${i}`).join(' + ');
}

export type SplashFilterType = SteamDeckRepoVideoType | 'downloaded';

export type DownloadedSplashPost = SteamDeckRepoPost & {
  downloadedAt: number;
  lastTarget: 'boot' | 'suspend';
};

export type SplashModalAction = { id: 'boot' | 'suspend' | 'remove'; label: string };

export const SPLASH_DOWNLOADED_STORAGE_KEY = 'wps5_splash_downloaded_v1';

export function applyOverlaySettingsToElectron(enabled: boolean, combo: string) {
  if (Platform.OS === 'web' && (window as any).electronAPI?.setOverlaySettings) {
    (window as any).electronAPI.setOverlaySettings({ enabled, combo });
  }
}

export type LauncherPlayBehavior = 'hide' | 'minimize' | 'background';

export const LAUNCHER_BEHAVIOR_OPTIONS: {
  id: LauncherPlayBehavior;
  labelKey: string;
  descKey: string;
}[] = [
  { id: 'hide', labelKey: 'settings.launcherBehaviorHide', descKey: 'settings.launcherBehaviorHideDesc' },
  { id: 'minimize', labelKey: 'settings.launcherBehaviorMinimize', descKey: 'settings.launcherBehaviorMinimizeDesc' },
  { id: 'background', labelKey: 'settings.launcherBehaviorBackground', descKey: 'settings.launcherBehaviorBackgroundDesc' },
];

export function applyLauncherBehaviorToElectron(behavior: LauncherPlayBehavior) {
  if (Platform.OS === 'web' && (window as any).electronAPI?.setLauncherPlayBehavior) {
    (window as any).electronAPI.setLauncherPlayBehavior(behavior);
  }
}

export const HIGH_REFRESH_OPTIONS: { id: 'auto' | 'on'; label: string; desc: string }[] = [
  {
    id: 'auto',
    label: 'Auto (recommended)',
    desc: 'Follow the monitor refresh rate (165 fps on a 165 Hz screen)',
  },
  {
    id: 'on',
    label: 'Uncapped',
    desc: 'Remove the frame rate limit. Only if the FPS counter shows 60 fps on a high refresh monitor (uses more CPU)',
  },
];
