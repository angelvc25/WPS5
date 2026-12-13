import React, { useCallback, useEffect } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { type SteamMediaItem } from '../../services/steamMediaService';
import { ResizeMode, Video } from '../AppVideo';
import YoutubePlayer from '../YoutubePlayer';

const DetailLightboxImage = React.memo(({
  uri,
  thumbnail,
}: {
  uri: string;
  thumbnail?: string;
}) => {
  const opacity = useSharedValue(0);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.value,
  }));

  const animateIn = useCallback(() => {
    opacity.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.cubic) });
  }, [opacity]);

  useEffect(() => {
    animateIn();
  }, [animateIn]);

  return (
    <Animated.View style={[{ width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }, animatedStyle]}>
      {Platform.OS === 'web' && (
        <style>
          {`
            @keyframes wps5-lightbox-fade {
              0% { opacity: 0; }
              100% { opacity: 1; }
            }
          `}
        </style>
      )}
      <Image
        source={{ uri }}
        placeholder={thumbnail ? { uri: thumbnail } : undefined}
        placeholderContentFit="contain"
        style={[
          { width: '100%', height: '100%' },
          Platform.OS === 'web' && ({
            animation: 'wps5-lightbox-fade 300ms ease-out both',
          } as any),
        ]}
        contentFit="contain"
        cachePolicy="memory-disk"
        onLoad={animateIn}
        onError={animateIn}
      />
    </Animated.View>
  );
});
DetailLightboxImage.displayName = 'DetailLightboxImage';

interface DetailLightboxModalProps {
  steamMedia: SteamMediaItem[];
  selectedMediaIndex: number | null;
  setSelectedMediaIndex: React.Dispatch<React.SetStateAction<number | null>>;
  lightboxPlayerWidth: number;
  lightboxPlayerHeight: number;
  styles: any;
  s: (px: number) => number;
}

export function DetailLightboxModal({
  steamMedia,
  selectedMediaIndex,
  setSelectedMediaIndex,
  lightboxPlayerWidth,
  lightboxPlayerHeight,
  styles,
  s,
}: DetailLightboxModalProps) {
  const selectedMedia = selectedMediaIndex !== null ? steamMedia[selectedMediaIndex] ?? null : null;

  return (
    <Modal
      visible={selectedMediaIndex !== null}
      transparent
      animationType="fade"
      onRequestClose={() => setSelectedMediaIndex(null)}
    >
      <View style={styles.lightboxOverlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFillObject}
          activeOpacity={1}
          onPress={() => setSelectedMediaIndex(null)}
        />

        <View style={styles.lightboxContent} pointerEvents="box-none">
          {selectedMedia?.type === 'movie' && selectedMedia.mp4_url ? (
            <Video
              source={{ uri: selectedMedia.mp4_url }}
              style={styles.lightboxVideo}
              resizeMode={ResizeMode.CONTAIN}
              shouldPlay
              useNativeControls
            />
          ) : selectedMedia?.type === 'movie' && (selectedMedia as any).youtube_id ? (
            <YoutubePlayer
              key={(selectedMedia as any).youtube_id}
              height={lightboxPlayerHeight}
              width={lightboxPlayerWidth}
              videoId={(selectedMedia as any).youtube_id}
              play
            />
          ) : selectedMedia?.full ? (
            <DetailLightboxImage
              key={selectedMedia.id || selectedMedia.full}
              uri={selectedMedia.full}
              thumbnail={selectedMedia.thumbnail}
            />
          ) : null}

          <TouchableOpacity
            style={styles.lightboxCloseBtn}
            onPress={() => setSelectedMediaIndex(null)}
          >
            <Ionicons name="close" size={s(24)} color="#FFF" />
          </TouchableOpacity>

          {selectedMedia?.type === 'movie' && (
            <View style={styles.lightboxBadge}>
              <Ionicons name="play-circle" size={s(14)} color="#FFF" />
              <Text style={styles.lightboxBadgeText}>Trailer</Text>
            </View>
          )}

          {steamMedia.length > 1 && selectedMediaIndex !== null && (
            <View style={styles.lightboxCounter}>
              <Text style={styles.lightboxCounterText}>
                {selectedMediaIndex + 1} / {steamMedia.length}
              </Text>
            </View>
          )}
        </View>

        {selectedMediaIndex !== null && selectedMediaIndex > 0 && (
          <TouchableOpacity
            style={[styles.lightboxArrow, styles.lightboxArrowLeft]}
            onPress={() => setSelectedMediaIndex((prev) => (prev !== null ? prev - 1 : prev))}
          >
            <Ionicons name="chevron-back" size={s(28)} color="#FFF" />
          </TouchableOpacity>
        )}

        {selectedMediaIndex !== null && selectedMediaIndex < steamMedia.length - 1 && (
          <TouchableOpacity
            style={[styles.lightboxArrow, styles.lightboxArrowRight]}
            onPress={() => setSelectedMediaIndex((prev) => (prev !== null ? prev + 1 : prev))}
          >
            <Ionicons name="chevron-forward" size={s(28)} color="#FFF" />
          </TouchableOpacity>
        )}

        {steamMedia.length > 1 && (
          <View style={styles.lightboxStrip} pointerEvents="box-none">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.lightboxStripContent}
            >
              {steamMedia.map((m, i) => (
                <TouchableOpacity
                  key={m.id}
                  onPress={() => setSelectedMediaIndex(i)}
                  style={[
                    styles.lightboxThumb,
                    selectedMediaIndex === i && styles.lightboxThumbActive,
                  ]}
                >
                  <Image
                    source={{ uri: m.thumbnail }}
                    style={{ width: '100%', height: '100%' }}
                    contentFit="cover"
                  />
                  {m.type === 'movie' && (
                    <View style={styles.lightboxThumbPlay}>
                      <Ionicons name="play" size={s(10)} color="#FFF" />
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}
      </View>
    </Modal>
  );
}
