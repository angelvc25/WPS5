import { OptionPanel } from './FocusMotion';
import React from 'react';
import { View, Text, Image as RNImage, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTranslation } from '@/contexts/LanguageContext';
import type { UserProfile } from './UserSelectScreen';


interface ProfileDropdownMenuProps {
  focusedIndex: number;
  onPressItem: (index: number) => void;
  activeUser: UserProfile | null;
  isOnline: boolean;
}

export default function ProfileDropdownMenu({
  focusedIndex,
  onPressItem,
  activeUser,
  isOnline,
}: ProfileDropdownMenuProps) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const scale = Math.min(width / 1920, height / 1080);
  const px = (n: number) => Math.round(n * scale);
  const isLinked = !!activeUser?.settings?.onlineUserId;
  const icon = (name: keyof typeof Ionicons.glyphMap) => <Ionicons name={name} size={px(34)} color="#fff" />;
  const image = (source: number) => <RNImage source={source} style={{ width: px(32), height: px(32) }} resizeMode="contain" />;
  const options = [
    {
      label: t('profile.onlineStatus'), icon: icon('person'),
      detail: <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 0, marginLeft: px(24), gap: px(14) }}>
        <View style={{ width: px(13), height: px(13), borderRadius: px(7), backgroundColor: isOnline ? '#4CD964' : '#8E8E93' }} />
        <Text style={{ fontSize: px(24), fontFamily: 'SSTRg', color: '#bbb' }}>{t(isOnline ? 'common.online' : 'common.invisible')}</Text>
      </View>,
    },
    {
      label: t(isLinked ? 'profile.profile' : 'profile.signIn'),
      icon: isLinked ? image(require('@/assets/images/ProfilePicture.png')) : icon('log-in-outline'),
    },
    { label: t('profile.trophies'), icon: image(require('@/assets/images/logo-trophy.png')) },
    { label: t('profile.switchUser'), icon: icon('person') },
    { label: t('profile.exit'), icon: icon('log-out-outline') },
  ];
  return <OptionPanel profile scale={scale} title={activeUser?.name || 'Invitado'} index={focusedIndex}
    items={options.map((item, i) => ({ ...item, press: () => onPressItem(i) }))} />;
}
