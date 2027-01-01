import { animation } from '@/components/launcherMotion';
import React, { useState, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal, Platform, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { ConsoleItem } from '@/app/(tabs)/index';
import { soundService } from '@/services/soundService';
import ControlPrompt from '@/components/ControlPrompt';
import { PLATFORM_ICONS } from '@/constants/platforms';



interface Props {
  isVisible: boolean;
  games: ConsoleItem[];
  onClose: () => void;
  onLaunch: (item: ConsoleItem) => void;
  inputMode?: 'keyboard' | 'gamepad';
}

export default function RandomSelectorView({ isVisible, games, onClose, onLaunch, inputMode = 'keyboard' }: Props) {
  const [isRolling, setIsRolling] = useState(false);
  const [displayGames, setDisplayGames] = useState<ConsoleItem[]>([]);
  const [rollCount, setRollCount] = useState(0);

  const track = React.useRef<View>(null);
  const CARD_WIDTH = 240;
  const GAP = 30;
  const ITEM_SIZE = CARD_WIDTH + GAP;

  const startRoll = useCallback(() => {
    const available = games.filter(g => !g.isFolder && !g.isGrid && g.id !== '1' && g.id !== 'last_played');
    if (available.length === 0 || isRolling) return;

    setIsRolling(true);
    setRollCount(prev => prev + 1);

    // Create a long list for the conveyor belt (avoid consecutive repeats)
    const longList: ConsoleItem[] = [];
    let lastId = '';
    for (let i = 0; i < 45; i++) {
      let pick = available[Math.floor(Math.random() * available.length)];
      if (available.length > 1) {
        while (pick.id === lastId) {
          pick = available[Math.floor(Math.random() * available.length)];
        }
      }
      longList.push(pick);
      lastId = pick.id;
    }
    setDisplayGames(longList);

  }, [games, isRolling]);

  const wasVisible = React.useRef(false);
  useEffect(() => {
    if (isVisible && !wasVisible.current) startRoll();
    if (!isVisible && wasVisible.current) {
      setIsRolling(false);
      setDisplayGames([]);
    }
    wasVisible.current = isVisible;
  }, [isVisible, startRoll]);

  // Chromium anima la fila y las 45 tarjetas con el mismo progreso. Solo el
  // sonido de navegación necesita consultar la posición durante el giro.
  const winner = displayGames.length - 2;
  useEffect(() => {
    if (!isVisible || !isRolling || winner < 0) return;
    const node = track.current as unknown as HTMLElement | null;
    const finish = () => {
      setIsRolling(false);
      soundService.playActivation();
    };
    if (!node?.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      finish();
      return;
    }
    const roll = node.animate(
      [{ '--wps5-roll': '0' }, { '--wps5-roll': String(winner) }],
      { duration: 3800, fill: 'forwards', easing: 'cubic-bezier(.15,0,0,1)' }
    );
    let last = 0;
    let frame: number;
    const tick = () => {
      const progress = roll.effect?.getComputedTiming().progress;
      if (progress == null) return;
      const next = Math.ceil(progress * winner);
      if (next !== last) soundService.playNavigation();
      last = next;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    roll.onfinish = finish;
    return () => {
      roll.onfinish = null;
      roll.cancel();
      cancelAnimationFrame(frame);
    };
  }, [isVisible, isRolling, winner, rollCount]);

  useEffect(() => {
    const handleKeyDown = (e: any) => {
      if (!isVisible) return;

      if (e.key === 'Escape' || e.key === 'b' || e.key === 'B') {
        onClose();
      } else if (e.key === 'Enter' || e.key === 'a' || e.key === 'A') {
        if (!isRolling && displayGames.length > 0) {
          onLaunch(displayGames[winner]);
        }
      } else if (e.key === 'x' || e.key === 'X' || e.key === 'r' || e.key === 'R') {
        if (!isRolling) startRoll();
      }
    };

    if (Platform.OS === 'web') {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
  }, [isVisible, isRolling, displayGames, winner, startRoll, onClose, onLaunch]);

  const animatedStyle = animation('wps5View 300ms ease-out backwards');
  const rollWrapperStyle = {
    '--wps5-roll': isRolling ? '0' : String(Math.max(0, winner)),
    transform: `translateX(calc((-0.5 - var(--wps5-roll)) * ${ITEM_SIZE}px))`,
  };

  if (!isVisible) return null;

  return (
    <Modal visible={isVisible} transparent animationType="none">
      <View style={styles.container}>
        <BlurView intensity={80} tint="dark" style={StyleSheet.absoluteFill} />

        <View style={[styles.content, animatedStyle]}>
          <View style={styles.topHeader}>
            <View style={styles.slantedTag}>
              <Text style={styles.tagLabel}>TU JUEGO</Text>
              <Text style={styles.tagSubLabel}>ALEATORIO ES...</Text>
              <MaterialCommunityIcons name="dice-multiple" size={40} color="#000" style={{ marginTop: 2 }} />
            </View>
          </View>

          <View style={styles.cardsViewPort}>
            <View ref={track} style={[styles.rollWrapper, rollWrapperStyle]}>
              {displayGames.map((game, index) => (
                <RollCard
                  key={game.id + index}
                  game={game}
                  index={index}
                />
              ))}
            </View>
          </View>

          <View style={styles.bottomLeftControls}>
            <TouchableOpacity style={styles.controlBtn} onPress={onClose}>
              <ControlPrompt btn="B" label="VOLVER" inputMode={inputMode} />
            </TouchableOpacity>
          </View>

          <View style={styles.bottomRightControls}>
            <TouchableOpacity style={[styles.controlBtn, styles.primaryBtn]} onPress={startRoll} disabled={isRolling}>
              <ControlPrompt btn="X" label="REINTENTAR" inputMode={inputMode} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.controlBtn, styles.confirmBtn]}
              onPress={() => displayGames.length > 0 && onLaunch(displayGames[winner])}
              disabled={isRolling}
            >
              <ControlPrompt btn="A" label="INICIAR" inputMode={inputMode} />
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function RollCard({ game, index }: { game: ConsoleItem; index: number }) {
  const animatedStyle = {
    '--distance': `abs(${index} - var(--wps5-roll))`,
    transform: 'scale(calc(1.15 - .30 * min(1, var(--distance))))',
    opacity: 'max(0, 1 - .6 * var(--distance), .8 - .4 * var(--distance))',
  } as unknown as ViewStyle;

  const platformIcons: Record<string, string> = PLATFORM_ICONS;
  const platform = game.platform;
  const iconName = (platform && platformIcons[platform]) || 'alpha-z-box';

  return (
    <View style={[styles.cardWrapper, animatedStyle]}>
      <View style={styles.cardSlant}>
        <Image source={game.image} style={styles.cardImage} contentFit="cover" />
        <View style={styles.cardOverlay}>
          <View style={styles.gameLogoBox}>
            <MaterialCommunityIcons name={iconName as any} size={24} color="#FFF" />
          </View>
          <View style={styles.cardInfo}>
            <Text style={styles.cardTitle}>{game.title?.toUpperCase() || 'JUEGO'}</Text>
          </View>
        </View>
        <View style={styles.slantLines}>
          <View style={styles.slantLine} /><View style={styles.slantLine} /><View style={styles.slantLine} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
  },
  topHeader: {
    position: 'absolute',
    top: 40,
    left: 40,
    zIndex: 100,
  },
  slantedTag: {
    backgroundColor: '#CCFF00',
    padding: 12,
    transform: [{ skewX: '-15deg' }],
    width: 120,
  },
  tagLabel: {
    color: '#000',
    fontSize: 16,
    fontWeight: '900',
  },
  tagSubLabel: {
    color: '#000',
    fontSize: 8,
    fontWeight: 'bold',
    marginTop: -3,
  },
  tagNumber: {
    color: '#000',
    fontSize: 40,
    fontWeight: '900',
    marginTop: 2,
  },
  cardsViewPort: {
    width: '100%',
    height: 600,
    overflow: 'hidden',
    position: 'relative',
  },
  rollWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    position: 'absolute',
    left: '50%',
    height: '100%',
  },
  cardWrapper: {
    width: 240,
    height: 520,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#111',
    marginHorizontal: 15,
  },
  cardSlant: {
    flex: 1,
    position: 'relative',
  },
  cardImage: {
    width: '100%',
    height: '100%',
    opacity: 0.7,
  },
  cardOverlay: {
    ...StyleSheet.absoluteFillObject,
    padding: 20,
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  gameLogoBox: {
    width: 40,
    height: 40,
    backgroundColor: '#000',
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#FFF',
  },
  cardInfo: {
    marginTop: 40,
  },
  cardTitle: {
    color: '#FFF',
    fontSize: 28,
    fontWeight: '900',
    lineHeight: 28,
    marginBottom: 5,
  },
  slantLines: {
    position: 'absolute',
    bottom: 20,
    right: -20,
    transform: [{ rotate: '-45deg' }],
  },
  slantLine: {
    width: 300,
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginBottom: 10,
  },
  bottomLeftControls: {
    position: 'absolute',
    bottom: 40,
    left: 40,
    flexDirection: 'row',
    gap: 20,
  },
  bottomRightControls: {
    position: 'absolute',
    bottom: 40,
    right: 40,
    flexDirection: 'row',
    gap: 20,
  },
  controlBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.05)',
    paddingVertical: 4,
    paddingHorizontal: 10,
    borderRadius: 20,
  },
  primaryBtn: {
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  confirmBtn: {
    backgroundColor: 'rgba(0,255,255,0.1)',
  },
});
