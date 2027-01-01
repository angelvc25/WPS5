import { animation } from '@/components/launcherMotion';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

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

  const lastUriRef = useRef<string | null>(uri);
  const [pair, setPair] = useState<{ prev: string | null; current: string | null }>({
    prev: null,
    current: uri,
  });

  useEffect(() => {
    if (!uri || uri === lastUriRef.current) return;
    setPair({ prev: lastUriRef.current, current: uri });
    lastUriRef.current = uri;
  }, [uri]);

  const distance = { '--wps5-slide': transition === 'left' ? '100%' : '-100%' };
  const outgoingStyle = {
    ...distance, opacity: 0,
    ...animation(`wps5SlideOut ${SLIDE_MS}ms cubic-bezier(.33,1,.68,1) both`),
  };
  const incomingStyle = pair.prev ? {
    ...distance,
    ...animation(`wps5SlideIn ${SLIDE_MS}ms cubic-bezier(.33,1,.68,1) backwards`),
  } : undefined;

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 0, elevation: 0 }]} pointerEvents="none">
      {pair.prev && (
        <View key={pair.prev} style={[StyleSheet.absoluteFill, { zIndex: 10, elevation: 10 }, outgoingStyle]}>
          <Image
            source={{ uri: pair.prev }}
            style={{ width: windowWidth, height: windowHeight }}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        </View>
      )}
      {pair.current && (
        <View key={pair.current} style={[StyleSheet.absoluteFill, { zIndex: 11, elevation: 11 }, incomingStyle]}>
          <Image
            source={{ uri: pair.current }}
            style={{ width: windowWidth, height: windowHeight }}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        </View>
      )}
    </View>
  );
});

SlideshowOverlay.displayName = 'SlideshowOverlay';
