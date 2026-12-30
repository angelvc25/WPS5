import type { UserProfile } from '@/components/UserSelectScreen';
import { automaticProfile, removePin, setAutomaticProfile } from './profileLogin';
import { forgetProfileSession } from './onlineAccountService';

const usersKey = 'console_users';

export function localProfiles(): UserProfile[] {
  return JSON.parse(localStorage.getItem(usersKey) ?? '[]');
}

export async function deleteLocalProfile(id: string): Promise<UserProfile[]> {
  // Read again after confirmation so recent changes to other profiles survive.
  const profiles = localProfiles();
  const remaining = profiles.filter(profile => profile.id !== id);
  if (remaining.length !== profiles.length - 1) throw new Error('Profile not found or ambiguous');

  const api = (window as any).electronAPI;
  if (api && !(await api.saveUsers(remaining))?.success) throw new Error('Could not save profiles');

  localStorage.setItem(usersKey, JSON.stringify(remaining));
  if (localStorage.getItem('console_last_user_id') === id) localStorage.removeItem('console_last_user_id');
  if (automaticProfile() === id) setAutomaticProfile(null);
  removePin(id);
  forgetProfileSession(id);
  return remaining;
}
