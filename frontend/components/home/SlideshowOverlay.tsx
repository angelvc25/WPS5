import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

export interface SlideshowOverlayProps {
  images: string[];
  currentIndex: number;
  transition: string;
  windowWidth: number;
  windowHeight: number;
}

const SLIDE_MS = 900;

export const SlideshowOverlay = React.memo<SlideshowOverlayProps>(({
  images,
  currentIndex,
  transition,
  windowWidth,
  windowHeight,
}) => {
  const uri = images[currentIndex % images.length] ?? null;

  const progress = useSharedValue(1);
  const lastUriRef = useRef<string | null>(uri);
  const [pair, setPair] = useState<{ prev: string | null; current: string | null }>({
    prev: null,
    current: uri,
  });

  useEffect(() => {
    if (!uri || uri === lastUriRef.current) return;
    setPair({ prev: lastUriRef.current, current: uri });
    lastUriRef.current = uri;
    progress.value = 0;
    progress.value = withTiming(1, { duration: SLIDE_MS, easing: Easing.out(Easing.cubic) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uri]);

  const dir = transition === 'left' ? -1 : 1;

  const outgoingStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: progress.value * dir * windowWidth }],
    opacity: progress.value < 1 ? 1 : 0,
  }));

  const incomingStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: (1 - progress.value) * -dir * windowWidth }],
  }));

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 0, elevation: 0 }]} pointerEvents="none">
      {pair.prev && (
        <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 10, elevation: 10 }, outgoingStyle]}>
          <Image
            source={{ uri: pair.prev }}
            style={{ width: windowWidth, height: windowHeight }}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        </Animated.View>
      )}
      {pair.current && (
        <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 11, elevation: 11 }, incomingStyle]}>
          <Image
            source={{ uri: pair.current }}
            style={{ width: windowWidth, height: windowHeight }}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        </Animated.View>
      )}
    </View>
  );
});

SlideshowOverlay.displayName = 'SlideshowOverlay';
