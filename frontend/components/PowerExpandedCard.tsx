import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { ActionPanel } from './ControlPanel';
import { useTranslation } from '@/contexts/LanguageContext';
import { soundService } from '@/services/soundService';

const POWER_OPTIONS = ['shutdown', 'restart', 'close'] as const;
export type PowerAction = typeof POWER_OPTIONS[number];

interface PowerExpandedCardProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectAction: (action: PowerAction) => void;
  index?: 5 | 10;
}

export default function PowerExpandedCard({
  isOpen,
  onClose,
  onSelectAction,
  index = 5,
}: PowerExpandedCardProps) {
  const { t } = useTranslation();

  const [focusedRow, setFocusedRow] = useState(0);
  useEffect(() => {
    if (isOpen) setFocusedRow(0);
  }, [isOpen]);

  const triggerAction = (action: PowerAction) => {
    soundService.playActivation?.();
    onClose();
    onSelectAction(action);
  };

  useEffect(() => {
    if (!isOpen || Platform.OS !== 'web') return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        e.stopPropagation();
        soundService.playBack?.();
        onClose();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setFocusedRow((prev) => Math.max(0, prev - 1));
        soundService.playNavigation();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        setFocusedRow((prev) => Math.min(POWER_OPTIONS.length - 1, prev + 1));
        soundService.playNavigation();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
      } else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        const selected = POWER_OPTIONS[focusedRow];
        if (selected && !e.repeat) triggerAction(selected);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [isOpen, focusedRow, onClose, onSelectAction]);

  return (
    <ActionPanel open={isOpen} index={index} title={t('power.title')} onClose={onClose}
      actions={POWER_OPTIONS} focus={focusedRow} onFocus={setFocusedRow} onSelect={triggerAction}
      items={{
        shutdown: { icon: 'power-outline', label: t('power.shutdownPc'), description: t('power.shutdownPcDesc') },
        restart: { icon: 'refresh-outline', label: t('power.restartPc'), description: t('power.restartPcDesc') },
        close: { icon: 'exit-outline', label: t('power.closeAppOnly'), description: t('power.closeAppOnlyDesc') },
      }}
    />
  );
}
