import { animation, transition } from '@/components/launcherMotion';
import { useTravel } from './FocusMotion';
import { DownloadProgressFill } from './DownloadProgressFill';
import { isRetroPlatform } from '@/constants/platforms';
import { useTranslation } from '@/contexts/LanguageContext';
import { useIntroReady, useSplashDone } from '@/hooks/useLauncherSettled';
import type { SteamDownloadItem } from '@/hooks/useSteamDownloads';
import { getSteamAppId, isSteamGame } from '@/services/steamLaunchService';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { ConsoleItem } from '../app/(tabs)/index';
import { carouselOffset } from '../services/carouselMotion';
import AnimatedCardWrapper from './AnimatedCardWrapper';
import SpinningBorder, { SpinningBorderStyles } from './SpinningBorderConic';


interface ConsoleCarouselProps {
  currentData: ConsoleItem[];
  activeIndex: number;
  carouselKey: number;
  lastPlayedGame: ConsoleItem | null;
  focusArea: string;
  isContextMenuOpen: boolean;
  activeCardRef: React.RefObject<View | null>;
  handleAppPress: (index: number, item: ConsoleItem) => void;
  openContextMenu: () => void;
  setIsContextMenuOpen: (open: boolean) => void;
  CARD_SIZE: number;
  LEFT_PADDING: number;
  media: ConsoleItem[];
  games: ConsoleItem[];
  collapsed: boolean;
  downloadsByAppId?: Map<string, SteamDownloadItem>;
  isLaunching?: boolean;
}

// Conservar la imagen montada durante los cambios de foco. Las portadas de
// tienda aparecen con un fundido sobre el título cuando termina la descarga.
const CarouselCardImage = React.memo(function CarouselCardImage({
  source,
  itemId,
  storeTitle,
  size,
  isActive,
}: {
  source: any;
  itemId: string;
  storeTitle?: string;
  size: number;
  isActive: boolean;
}) {
  const normalizedSource = React.useMemo(
    () => (typeof source === 'string' ? { uri: source } : source),
    [source]
  );
  const style = React.useMemo(
    () => [styles.card, { width: size, height: size, borderRadius: size * 0.15 }],
    [size]
  );
  if (storeTitle) {
    // El título ocupa el mismo espacio que la portada, incluso sin conexión.
    return (
      <View style={[style, styles.storeCover]}>
        <Text style={styles.storeCoverTitle} numberOfLines={3}>{storeTitle}</Text>
        {normalizedSource && (
          <Image
            source={normalizedSource}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
            recyclingKey={itemId}
            transition={180}
            priority="high"
          />
        )}
      </View>
    );
  }
  return (
    <Image
      source={normalizedSource}
      style={style}
      contentFit="cover"
      cachePolicy="memory-disk"
      recyclingKey={itemId}
      transition={0}
      priority={isActive ? 'high' : 'low'}
    />
  );
});

const renderPlatformBadge = (item: ConsoleItem, lastPlayedGame: ConsoleItem | null) => {
  const platformSource = item.isLastPlayed ? (lastPlayedGame ?? item) : item;
  const steamGame = isSteamGame(platformSource as any);
  const platformId = platformSource.platform || (steamGame ? 'Steam' : 'PC');
  const isRetro =
    platformId === 'Retro' ||
    Boolean((platformSource as any).retroSystem) ||
    isRetroPlatform(platformId);
  const isPS3 = platformId === 'PS3';
  const isPS5 = !isRetro && (platformId === 'PS5' || platformId === 'PS1' || platformId === 'PS2' || platformId === 'PS4' || platformId === 'PC');
  const isXbox = platformId === 'Xbox';
  const isSwitch = platformId === 'Switch';
  const badgeLabel = isRetro
    ? ((platformSource as any).retroSystem?.trim() || platformId)
    : platformId;

  const isEpicGame = platformId === 'Epic';
  const platformBgColor = isEpicGame
    ? '#000000'
    : steamGame
      ? 'rgba(2, 15, 36, 1)'
      : isPS3
        ? 'rgba(0, 0, 0, 1)'
        : isXbox
          ? 'rgba(88, 151, 69, 0)'
          : isSwitch
            ? 'rgba(255, 40, 40, 0)'
            : isRetro
              ? 'rgba(175, 202, 21, 1)'
              : 'white';

  return (
    <View style={[styles.platformBadge, { backgroundColor: 'transparent', paddingHorizontal: 0, paddingVertical: 0 }]}>
      {steamGame ? (
        <Image
          source={require('@/assets/images/steam_simple_icon.png')}
          style={[styles.platformBadgeImage, { width: 40 }]}
          contentFit="contain"
        />
      ) : isEpicGame ? (
        <Image
          source={require('@/assets/images/epic_game_simple_icon.png')}
          style={[styles.platformBadgeImage, { width: 40 }]}
          contentFit="contain"
        />
      ) : isPS3 ? (
        <View style={[styles.platformBadge, { backgroundColor: platformBgColor }]}>
          <Text style={{
            color: '#ffffffff',
            fontFamily: 'SSTBadge',
            fontSize: 13,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            {badgeLabel}
          </Text>
        </View>
      ) : isXbox ? (
        <View style={[styles.platformBadge, { backgroundColor: platformBgColor, padding: 0 }]}>
          <Image
            source={require('@/assets/images/xbox_simple_icon.png')}
            style={styles.platformBadgeImage2}
            contentFit="contain"
          />
        </View>
      ) : isSwitch ? (
        <View style={[styles.platformBadge, { backgroundColor: platformBgColor, padding: 0 }]}>
          <Image
            source={require('@/assets/images/swich_simple_icon.png')}
            style={styles.platformBadgeImage2}
            contentFit="contain"
          />
        </View>
      ) : isRetro ? (
        <View style={[styles.platformRow, { backgroundColor: platformBgColor }]}>
          <Image
            source={require('@/assets/images/retroBadge.png')}
            style={styles.platformBadgeImage3}
            contentFit="contain"
          />
          <Text style={[styles.platformBadgeText, { fontFamily: 'SSTMediumIt', fontSize: 14, color: 'white' }]}>
            {badgeLabel}
          </Text>
        </View>
      ) : (
        <View style={styles.platformBadge}>
          <Text style={styles.platformBadgeText}>
            {badgeLabel}
          </Text>
        </View>
      )}
    </View>
  );
};

interface CarouselCardItemProps {
  item: ConsoleItem;
  index: number;
  isActive: boolean;
  carouselKey: number;
  CARD_SIZE: number;
  focusArea: string;
  isContextMenuOpen: boolean;
  setIsContextMenuOpen: (open: boolean) => void;
  openContextMenu: () => void;
  handleAppPress: (index: number, item: ConsoleItem) => void;
  activeCardRef: React.RefObject<View | null>;
  lastPlayedGame: ConsoleItem | null;
  downloadsByAppId?: Map<string, SteamDownloadItem>;
  favoriteMedia: ConsoleItem[];
  favoriteGames: ConsoleItem[];
  spinningBorderContainerStyle: any;
  spinningBorderStyle: any;
  activeImageStyle: any;
  inactiveImageStyle: any;
  titleText: string;
}

const CarouselCardItem = React.memo(function CarouselCardItem({
  item,
  index,
  isActive,
  carouselKey,
  CARD_SIZE,
  focusArea,
  isContextMenuOpen,
  setIsContextMenuOpen,
  openContextMenu,
  handleAppPress,
  activeCardRef,
  lastPlayedGame,
  downloadsByAppId,
  favoriteMedia,
  favoriteGames,
  spinningBorderContainerStyle,
  spinningBorderStyle,
  activeImageStyle,
  inactiveImageStyle,
  titleText,
}: CarouselCardItemProps) {
  // La etiqueta (plataforma + título) entra con fundido: esperar al fin del splash
  // para que se vea y no se ejecute oculta durante el arranque.
  const splashDone = useSplashDone();
  const introReady = useIntroReady();
  const isHomeCard = item.id === '1';
  const isStoreCard = item.id === '5';

  const customOpacity = isHomeCard
    ? (isActive ? 0.9 : 0.9)
    : isStoreCard
      ? (isActive ? 0.9 : 0.9)
      : 1;

  let cardContent: React.ReactNode;

  if (item.id === 'more_library') {
    const libraryContent = (
      <BlurView intensity={40} tint="dark" style={[styles.card, styles.moreCard, { overflow: 'hidden', padding: 0, opacity: 0.8, width: CARD_SIZE, height: CARD_SIZE, borderRadius: CARD_SIZE * 0.15 }]}>
        <Image
          source={require('@/assets/images/Libreria.jpeg')}
          style={{
            width: '100%',
            height: '100%',
          }}
          contentFit="cover"
        />
      </BlurView>
    );

    cardContent = (
      <AnimatedCardWrapper cardSize={CARD_SIZE} key={`more-${carouselKey}`} isActive={isActive} style={{ opacity: 0.75 }} entryIndex={index}>
        <TouchableOpacity onPress={() => handleAppPress(index, item)} activeOpacity={0.9}>
          <View style={isActive ? activeImageStyle : inactiveImageStyle}>
            {libraryContent}
          </View>
          {isActive && (
            <View style={[spinningBorderContainerStyle, spinningBorderStyle]}>
              <SpinningBorder size={CARD_SIZE} />
            </View>
          )}
        </TouchableOpacity>
      </AnimatedCardWrapper>
    );
  } else if (item.isGrid) {
    cardContent = (
      <AnimatedCardWrapper cardSize={CARD_SIZE} key={`grid-${carouselKey}`} isActive={isActive} style={{ opacity: customOpacity }} entryIndex={index}>
        <TouchableOpacity onPress={() => handleAppPress(index, item)} activeOpacity={0.9}>
          <View style={[styles.card, styles.folderCard, { width: CARD_SIZE, height: CARD_SIZE, borderRadius: CARD_SIZE * 0.15 }]}>
            <View style={styles.folderCardHeader}>
              <MaterialCommunityIcons name="view-grid" size={14} color="rgba(255,255,255,0.7)" />
              <Text style={styles.folderCardTitle}> Media</Text>
            </View>
            <View style={styles.folderCardContent}>
              {favoriteMedia.length === 0 ? (
                <Ionicons name="apps-outline" size={28} color="rgba(255,255,255,0.2)" />
              ) : favoriteMedia.length === 1 ? (
                <Image source={favoriteMedia[0].image} style={{ width: '100%', height: '100%' }} contentFit="cover" cachePolicy="memory-disk" transition={0} />
              ) : (
                <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap' }}>
                  {favoriteMedia.slice(0, 4).map((f, fi) => (
                    <Image key={fi} source={f.image} style={{ width: '50%', height: '50%' }} contentFit="cover" />
                  ))}
                </View>
              )}
            </View>
          </View>
          {isActive && (
            <View style={[spinningBorderContainerStyle, spinningBorderStyle]}>
              <SpinningBorder size={CARD_SIZE} />
            </View>
          )}
        </TouchableOpacity>
      </AnimatedCardWrapper>
    );
  } else if (item.isFolder) {
    cardContent = (
      <AnimatedCardWrapper cardSize={CARD_SIZE} key={`folder-${carouselKey}`} isActive={isActive} entryIndex={index}>
        <TouchableOpacity onPress={() => handleAppPress(index, item)} activeOpacity={0.9}>
          <View style={[styles.card, styles.folderCard, { width: CARD_SIZE, height: CARD_SIZE, borderRadius: CARD_SIZE * 0.15 }]}>
            <View style={styles.folderCardHeader}>
              <Ionicons name="heart" size={14} color="rgba(255,100,100,0.9)" />
              <Text style={styles.folderCardTitle}> Favs</Text>
            </View>
            <View style={styles.folderCardContent}>
              {favoriteGames.length === 0 ? (
                <Ionicons name="star-outline" size={28} color="rgba(255,255,255,0.2)" />
              ) : favoriteGames.length === 1 ? (
                <Image source={favoriteGames[0].image} style={{ width: '100%', height: '100%' }} contentFit="cover" cachePolicy="memory-disk" transition={0} />
              ) : (
                <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap' }}>
                  {favoriteGames.slice(0, 4).map((f, fi) => (
                    <Image key={fi} source={f.image} style={{ width: '50%', height: '50%' }} contentFit="cover" />
                  ))}
                </View>
              )}
            </View>
          </View>
          {isActive && (
            <View style={[spinningBorderContainerStyle, spinningBorderStyle]}>
              <SpinningBorder size={CARD_SIZE} />
            </View>
          )}
        </TouchableOpacity>
      </AnimatedCardWrapper>
    );
  } else if (item.isLastPlayed && !lastPlayedGame) {
    cardContent = (
      <AnimatedCardWrapper cardSize={CARD_SIZE} key={`lp-${carouselKey}`} isActive={isActive} style={{ opacity: customOpacity }} entryIndex={index}>
        <TouchableOpacity onPress={() => handleAppPress(index, item)} activeOpacity={0.9}>
          <BlurView intensity={30} tint="dark" style={[styles.card, styles.emptyCard, { width: CARD_SIZE, height: CARD_SIZE, borderRadius: CARD_SIZE * 0.15 }]}>
            <MaterialCommunityIcons name="history" size={32} color={isActive ? "rgba(255,255,255,0.6)" : "rgba(255,255,255,0.2)"} />
          </BlurView>
          {isActive && (
            <View style={[spinningBorderContainerStyle, spinningBorderStyle]}>
              <SpinningBorder size={CARD_SIZE} />
            </View>
          )}
        </TouchableOpacity>
      </AnimatedCardWrapper>
    );
  } else {
    const game = item.isLastPlayed && lastPlayedGame ? lastPlayedGame : item;
    const storeGame = /^(steam|epic)_/.test(game.id);
    const imgSource = game.image ?? (storeGame ? null : item.image);
    const itemAppId = getSteamAppId(item as any);
    const download = itemAppId ? downloadsByAppId?.get(itemAppId) : undefined;
    const showMiniProgress = !!download && !isActive;

    const cardImage = (
      <View>
        <CarouselCardImage
          source={imgSource}
          itemId={String(game.id)}
          storeTitle={storeGame ? (game.title || game.id) : undefined}
          size={CARD_SIZE}
          isActive={isActive}
        />
        {showMiniProgress && (
          <View style={styles.miniProgressTrack} pointerEvents="none">
            <DownloadProgressFill percent={download!.percent} paused={download!.paused} />
          </View>
        )}
      </View>
    );

    cardContent = (
      <AnimatedCardWrapper cardSize={CARD_SIZE} key={`${item.id}-${carouselKey}`} isActive={isActive} style={{ opacity: customOpacity }} entryIndex={index} syncedCard={storeGame && carouselKey === 0}>
        <TouchableOpacity onPress={() => handleAppPress(index, item)} activeOpacity={0.9}>
          <View style={isActive ? activeImageStyle : inactiveImageStyle}>
            {cardImage}
          </View>
          {isActive && (
            <View style={[spinningBorderContainerStyle, spinningBorderStyle]}>
              <SpinningBorder size={CARD_SIZE} />
            </View>
          )}
        </TouchableOpacity>
      </AnimatedCardWrapper>
    );
  }

  return (
    <View
      ref={isActive ? (activeCardRef as any) : null}
      key={item.id}
      style={{
        position: 'relative',
        overflow: 'visible',
        zIndex: isActive ? 10 : 1,
        opacity: customOpacity,
      }}
    >
      {cardContent}
      {isActive && splashDone && introReady && (
        <Animated.View
          style={[
            styles.activeLabelContainer,
            {
              top: CARD_SIZE + 6 * CARD_SIZE / 106,
              left: CARD_SIZE * 184 / 106,
              transformOrigin: 'left top',
              transform: [{ scale: CARD_SIZE / 106 }],
            },
          ]}
          entering={FadeIn.delay(350).duration(450)}
        >
          {item.id !== '1' &&
            item.id !== '5' &&
            item.id !== 'more_library' &&
            renderPlatformBadge(item, lastPlayedGame)}

          <Text
            style={[
              styles.activeGameTitle,
              { fontSize: 30 },
            ]}
            numberOfLines={1}
          >
            {titleText}
          </Text>

          {/* Options button to open context menu via mouse/click */}
          <TouchableOpacity
            activeOpacity={0.7}
            style={{
              marginLeft: 6,
              paddingHorizontal: 4,
              display: 'none',
            }}
            onPress={() => {
              if (isContextMenuOpen) {
                setIsContextMenuOpen(false);
              } else {
                openContextMenu();
              }
            }}
          >
            <Ionicons
              name="ellipsis-vertical"
              size={14}
              color="#FFF"
            />
          </TouchableOpacity>
        </Animated.View>
      )}
    </View>
  );
}, (prev, next) => {
  if (prev.index !== next.index) return false;
  if (prev.isActive !== next.isActive) return false;
  if (next.isActive) {
    if (prev.spinningBorderStyle !== next.spinningBorderStyle) return false;
    if (prev.focusArea !== next.focusArea) return false;
    if (prev.isContextMenuOpen !== next.isContextMenuOpen) return false;
    if (prev.titleText !== next.titleText) return false;
  }
  if (prev.item !== next.item) return false;
  if (prev.CARD_SIZE !== next.CARD_SIZE) return false;
  if (prev.carouselKey !== next.carouselKey) return false;
  if (prev.item.isLastPlayed && prev.lastPlayedGame !== next.lastPlayedGame) return false;
  if (prev.item.isGrid && prev.favoriteMedia !== next.favoriteMedia) return false;
  if (prev.item.isFolder && prev.favoriteGames !== next.favoriteGames) return false;

  const prevAppId = getSteamAppId(prev.item as any);
  const nextAppId = getSteamAppId(next.item as any);
  if (prevAppId || nextAppId) {
    const prevDl = prevAppId ? prev.downloadsByAppId?.get(prevAppId) : undefined;
    const nextDl = nextAppId ? next.downloadsByAppId?.get(nextAppId) : undefined;
    if (prevDl !== nextDl) return false;
  }
  return true;
});

const ConsoleCarouselComponent = ({
  currentData,
  activeIndex,
  carouselKey,
  lastPlayedGame,
  focusArea,
  isContextMenuOpen,
  activeCardRef,
  handleAppPress,
  openContextMenu,
  setIsContextMenuOpen,
  CARD_SIZE,
  LEFT_PADDING,
  media,
  games,
  collapsed,
  downloadsByAppId,
  isLaunching = false,
}: ConsoleCarouselProps) => {
  const { t } = useTranslation();

  const lastWheel = React.useRef(-Infinity);
  const touchStart = React.useRef<{ x: number; y: number } | null>(null);
  const suppressClick = React.useRef(false);
  const moveBy = (delta: number) => {
    const next = activeIndex + Math.sign(delta);
    if (delta && currentData[next]) handleAppPress(next, currentData[next]);
  };
  const onWheel = (event: React.WheelEvent) => {
    const dx = event.deltaX || (event.shiftKey ? event.deltaY : 0);
    if (Math.abs(dx) < 3 || (!event.shiftKey && Math.abs(dx) < Math.abs(event.deltaY))) return;
    if (event.timeStamp - lastWheel.current < 130) return;
    lastWheel.current = event.timeStamp;
    moveBy(dx);
  };
  const onTouchEnd = (event: React.TouchEvent) => {
    const start = touchStart.current;
    touchStart.current = null;
    if (!start) return;
    const end = event.changedTouches[0];
    const dx = start.x - end.clientX;
    if (Math.abs(dx) < Math.max(30, Math.abs(start.y - end.clientY))) return;
    // El clic sintetizado tras deslizar no debe lanzar el juego recién enfocado.
    suppressClick.current = true;
    moveBy(dx);
  };

  const favoriteMedia = React.useMemo(() => media.filter(m => m.isFavorite), [media]);
  const favoriteGames = React.useMemo(() => games.filter(g => g.isFavorite), [games]);

  const travel = useTravel(activeIndex, Infinity);
  const activeImageStyle = transition({ opacity: collapsed ? 0 : 1 }, 'opacity', 300);
  const inactiveImageStyle = undefined;
  const showBorder = focusArea === 'main_carousel' && !isLaunching && !isContextMenuOpen;
  const spinningBorderStyle = React.useMemo(() => ({
    ...transition({
      opacity: showBorder ? 1 : 0,
      transform: [{ scale: showBorder ? 1 : 1.15 }],
    }, 'opacity transform', 320, 'ease-out'),
    ...animation('wps5Fade 200ms ease-out 250ms backwards'),
  }), [showBorder]);

  // Container style for the spinning border wrapper - ensures proper positioning context
  const spinningBorderContainerStyle = React.useMemo(() => ({
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 10,
    pointerEvents: 'none' as const,
  }), []);

  // Precalienta el arte y el fondo de las tarjetas vecinas (±2) cada vez que
  // se mueve el foco: cuando el usuario llega a un juego Steam, su portada y
  // su héroe ya están en caché y ni el scale ni el crossfade sufren tirones.
  // Fire-and-forget con Set deduplicado: no re-descarga lo ya pedido.
  const prefetchedUrisRef = React.useRef<Set<string>>(new Set());

  React.useEffect(() => {
    const warm: string[] = [];
    const pushSource = (src: any) => {
      const uri = typeof src === 'string' ? src : (src?.uri ? String(src.uri) : null);
      if (uri && /^https?:\/\//.test(uri)) warm.push(uri);
    };
    for (let i = Math.max(0, activeIndex - 2); i <= Math.min(currentData.length - 1, activeIndex + 2); i++) {
      if (i === activeIndex) continue;
      const item = currentData[i];
      if (!item) continue;
      pushSource(item.isLastPlayed ? (lastPlayedGame?.image ?? item.image) : item.image);
      const lastAppId = lastPlayedGame ? getSteamAppId(lastPlayedGame as any) : null;
      const lastBg = lastPlayedGame?.backgroundImage ||
        (lastAppId ? `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${lastAppId}/library_hero.jpg` : null) ||
        lastPlayedGame?.image;
      pushSource(item.isLastPlayed ? lastBg : (item as any).backgroundImage);
    }
    const toPrefetch = [...new Set(warm)].filter(uri => !prefetchedUrisRef.current.has(uri)).slice(0, 8);
    toPrefetch.forEach((uri) => {
      prefetchedUrisRef.current.add(uri);
      Image.prefetch(uri).catch(() => { });
    });
  }, [activeIndex, currentData, lastPlayedGame]);

  if (currentData.length === 0) {
    return (
      <View style={styles.mediaEmptyContainer}>
        <Ionicons name="film-outline" size={80} color="rgba(255,255,255,0.15)" />
        <Text style={styles.mediaEmptyText}>No hay aplicaciones de multimedia</Text>
      </View>
    );
  }

  return (
    <>
      <SpinningBorderStyles />
      <div
        onWheel={onWheel}
        onPointerDownCapture={() => { suppressClick.current = false; }}
        onTouchStart={event => {
          const touch = event.touches[0];
          touchStart.current = event.touches.length === 1 ? { x: touch.clientX, y: touch.clientY } : null;
        }}
        onTouchEnd={onTouchEnd}
        onClickCapture={event => {
          if (suppressClick.current && event.detail) event.stopPropagation();
          suppressClick.current = false;
        }}
        style={{
          '--cover-sweep': travel === 'left' ? 'reverse' : 'normal',
          position: 'relative', height: '100%', overflow: 'clip', touchAction: 'pan-y',
        } as React.CSSProperties}
      >
        {currentData.map((item, index) => {
          const isActive = index === activeIndex;
          const titleText = item.id === 'more_library'
            ? t('library.title')
            : item.isLastPlayed
              ? (lastPlayedGame?.title || t('lastPlayed.title'))
              : item.title;

          return (
            <div
              key={item.id}
              style={{
                '--wps5-card-x': `${carouselOffset(index - activeIndex, CARD_SIZE)}px`,
                position: 'absolute', left: LEFT_PADDING, top: CARD_SIZE * 20 / 106,
                width: CARD_SIZE * 180 / 106, pointerEvents: 'none', zIndex: isActive ? 10 : 1,
              } as React.CSSProperties}
            >
              <CarouselCardItem
                item={item}
                index={index}
                isActive={isActive}
                carouselKey={carouselKey}
                CARD_SIZE={CARD_SIZE}
                focusArea={focusArea}
                isContextMenuOpen={isContextMenuOpen}
                setIsContextMenuOpen={setIsContextMenuOpen}
                openContextMenu={openContextMenu}
                handleAppPress={handleAppPress}
                activeCardRef={activeCardRef}
                lastPlayedGame={lastPlayedGame}
                downloadsByAppId={downloadsByAppId}
                favoriteMedia={favoriteMedia}
                favoriteGames={favoriteGames}
                spinningBorderContainerStyle={spinningBorderContainerStyle}
                spinningBorderStyle={spinningBorderStyle}
                activeImageStyle={activeImageStyle}
                inactiveImageStyle={inactiveImageStyle}
                titleText={titleText}
              />
            </div>
          );
        })}
      </div>
    </>
  );
};

export const ConsoleCarousel = React.memo(ConsoleCarouselComponent);

const styles = StyleSheet.create({
  card: {
    width: 120,
    height: 120,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0)',
  },
  storeCover: {
    overflow: 'hidden',
    backgroundColor: '#172438',
    justifyContent: 'center',
  },
  storeCoverTitle: {
    color: '#e0e8f4',
    fontSize: 14,
    textAlign: 'center',
    paddingHorizontal: 8,
  },
  moreCard: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyCard: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  folderCard: {
    padding: 10,
    overflow: 'hidden',
    width: 120,
    height: 120,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.06)',
  },
  folderCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  folderCardTitle: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  folderCardContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderRadius: 6,
  },
  activeLabelContainer: {
    position: 'absolute',
    top: 120,
    left: 190,
    flexDirection: 'row',
    alignItems: 'center',
    zIndex: 100,
    minWidth: 500,
  },
  platformBadge: {
    backgroundColor: 'white',
    borderRadius: 4,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginRight: 5,
    marginLeft: 2,
    marginTop: 8,
    marginBottom: 5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  platformBadgeText: {
    color: '#000000ff',
    fontFamily: 'SSTBadge',
    fontSize: 13,
  },
  steamPlatformContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },

  steamPlatformIcon: {
    marginRight: 6,
  },

  steamPlatformBadgeText: {
    color: '#000000',
    // Cambia esta fuente por la que quieras utilizar para Steam
    fontFamily: 'SSTBoldIt',
    fontSize: 13,
  },
  platformBadgeImage: {
    width: 55,
    height: 30,
    marginTop: 6,
    marginBottom: 2,
    // backgroundColor: 'black',
    borderRadius: 4,
  },
  platformBadgeImage2: {
    width: 30,
    height: 24,
    // marginTop: 4,
    padding: 0
  },
  platformBadgeImage3: {
    width: 30,
    height: 24,
    marginBottom: 6,
  },
  platformRow: {
    backgroundColor: 'white',
    borderRadius: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    height: 30,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginRight: 5,
    marginLeft: 2,
    marginBottom: 5,
  },
  activeGameTitle: {
    color: '#FFFFFF',
    fontFamily: 'SSTLight',
    fontSize: 30,
    fontWeight: '300',
    textShadow: '0px 0px 2px rgba(0,0,0,0.5)',
    whiteSpace: 'nowrap',
  } as any,
  mediaEmptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 60,
  },
  mediaEmptyText: {
    color: 'rgba(255,255,255,0.3)',
    fontSize: 16,
    marginTop: 15,
    fontWeight: '600',
  },
  miniProgressTrack: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 6,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(0,0,0,0.55)',
    overflow: 'hidden',
  },
});

export default ConsoleCarousel;
