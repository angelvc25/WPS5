import { useTranslation } from '@/contexts/LanguageContext';
import { TranslationKey } from '@/i18n/translations';
import React from 'react';
import { useWindowDimensions } from 'react-native';
import { gamePanel, OptionPanel } from './FocusMotion';

export function libraryMenuPosition(
  card: { left: number; top: number; width: number },
  width: number, height: number, rows: number,
) {
  const scale = Math.min(width / 1920, height / 1080);
  const px = (n: number) => Math.round(n * scale);
  const panelWidth = px(gamePanel.width);
  const panelHeight = Math.min(rows, gamePanel.maxRows) * px(gamePanel.row) + 2 * px(gamePanel.padding);
  const edge = px(16);
  const right = card.left + card.width + edge;
  return {
    left: right + panelWidth <= width - edge ? right : Math.max(edge, card.left - panelWidth - edge),
    top: Math.max(edge, Math.min(card.top - px(7), height - panelHeight - edge)),
  };
}

interface GameContextMenuProps {
  focusedIndex: number;
  onPressItem: (action: number | string) => void;
  /** Estado actual de "fijado" del juego seleccionado */
  isPinned?: boolean;
  /** Se llama al activar/desactivar el switch de fijar */
  onTogglePin?: () => void;
  /** Estado actual de "favorito" del juego seleccionado */
  isFavorite?: boolean;
  /** Se llama al activar/desactivar el favorito */
  onToggleFavorite?: () => void;
  /** Modo de visualización: 'carousel' (por defecto) o 'library' */
  mode?: 'carousel' | 'library';
  /** true si el juego es de Epic Games y está actualmente instalado (muestra la opción de desinstalar via Epic) */
  isEpicInstalled?: boolean;
  // ─── Submenu props ────────────────────────────────────────────────────────
  submenuMode?: 'collections' | 'create' | null;
  collections?: Array<{ id: string; name: string }>;
  onAddToCollection?: (collectionId: string) => void;
  onCreateCollection?: (name: string) => void;
  onBackFromSubmenu?: () => void;
  submenuFocusIndex?: number;
  newCollectionName?: string;
}

export default function GameContextMenu({
  focusedIndex,
  onPressItem,
  isPinned = false,
  onTogglePin,
  isFavorite = false,
  onToggleFavorite,
  mode = 'carousel',
  isEpicInstalled = false,
  submenuMode = null,
  collections = [],
  onAddToCollection,
  onCreateCollection,
  onBackFromSubmenu,
  submenuFocusIndex = 0,
  newCollectionName = '',
}: GameContextMenuProps) {
  const { t } = useTranslation();

  const isLibraryMode = mode === 'library';

  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const scale = Math.min(windowWidth / 1920, windowHeight / 1080);
  if (isLibraryMode && submenuMode) {
    const back = { label: t('context.backToMenu'), press: onBackFromSubmenu };
    return <OptionPanel key={submenuMode} scale={scale} index={submenuMode === 'create' ? 0 : submenuFocusIndex}
      items={submenuMode === 'create' ? [
        back,
        { label: newCollectionName || t('context.collectionNamePlaceholder') },
      ] : [
        back,
        ...collections.map(col => ({ label: col.name, press: () => onAddToCollection?.(col.id) })),
        { label: t('context.createCollection'), press: () => onCreateCollection?.('') },
      ]} />;
  }

  const options = isLibraryMode
    ? [
        { id: 'delete', labelKey: 'context.delete' as TranslationKey },
        { id: 'location', labelKey: 'context.location' as TranslationKey },
        { id: 'addToCollection', labelKey: 'context.addToCollection' as TranslationKey },
        ...(isEpicInstalled
          ? [{ id: 'epicUninstall', labelKey: 'context.epicUninstall' as TranslationKey }]
          : []),
      ]
    : [
        { id: 'manage', labelKey: 'context.manage' as TranslationKey },
        { id: 'location', labelKey: 'context.location' as TranslationKey },
        { id: 'delete', labelKey: 'context.delete' as TranslationKey },
      ];

  return <OptionPanel key="game" scale={scale} index={focusedIndex} items={[
    ...options.map((opt, i) => ({ label: t(opt.labelKey), press: () => onPressItem(isLibraryMode ? opt.id : i) })),
    { label: t(isFavorite ? 'context.unfavorite' : 'context.favorite'), press: onToggleFavorite },
    { label: t('context.pinToHome'), checked: isPinned, press: onTogglePin },
  ]} />;
}
