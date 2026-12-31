import React from 'react';
import { useTranslation } from '@/contexts/LanguageContext';
import { OptionPanel } from './FocusMotion';

export type ProfileMenuMode = 'menu' | 'confirm';

export default function ProfileContextMenu({ mode, focusedIndex, userName, onPressItem, scale }: {
  mode: ProfileMenuMode;
  focusedIndex: number;
  userName: string;
  onPressItem: (index: number) => void;
  scale: number;
}) {
  const { t } = useTranslation();
  const confirm = mode === 'confirm';
  return <OptionPanel key={mode} compact scale={scale} index={focusedIndex}
    title={confirm ? t('userSelect.deleteConfirmTitle', { name: userName }) : undefined}
    items={confirm ? [
      { label: t('userSelect.deleteConfirmAction'), danger: true, press: () => onPressItem(0) },
      { label: t('common.cancel'), press: () => onPressItem(1) },
    ] : [
      { label: t('userSelect.rename') + '\u2026', press: () => onPressItem(0) },
      { label: t('userSelect.deleteProfile'), press: () => onPressItem(1) },
    ]} />;
}
