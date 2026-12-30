import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import BackgroundVideo from '../BackgroundVideo';
import ClockText from '../ClockText';

interface UserPowerModalProps {
  visible: boolean;
  onClose: () => void;
  activeUser: any;
  modalSelectedIndex: number;
  setModalSelectedIndex: (idx: number) => void;
  onOpenSettings: () => void;
  onChangeUser: () => void;
  onRequestShutdown: () => void;
  styles: any;
}

export function UserPowerModal({
  visible,
  onClose,
  activeUser,
  modalSelectedIndex,
  setModalSelectedIndex,
  onOpenSettings,
  onChangeUser,
  onRequestShutdown,
  styles,
}: UserPowerModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <TouchableOpacity style={styles.userModalOverlay} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity activeOpacity={1} onPress={(e) => e.stopPropagation()} style={{ width: '100%', alignItems: 'center' }}>
          <View style={styles.userModalContent}>
            <View style={styles.userModalHeader}>
              <View style={styles.modalAvatarContainer}>
                {activeUser?.avatar ? (
                  <Image
                    source={{
                      uri:
                        activeUser?.settings?.useSteamAvatar && activeUser?.steamAvatarUrl
                          ? activeUser.steamAvatarUrl
                          : (activeUser as any).avatarBase64 || activeUser.avatar,
                    }}
                    style={styles.modalAvatar}
                    contentFit="contain"
                  />
                ) : (
                  <View style={styles.defaultAvatarModal}>
                    <Ionicons name="person" size={24} color="#FFF" />
                  </View>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.userModalHeaderName}>{activeUser?.name}</Text>
                <Text style={styles.userModalHeaderStatus}>Online</Text>
              </View>
            </View>
            <View style={styles.powerButtonsContainer}>
              <TouchableOpacity
                style={[styles.powerButton, modalSelectedIndex === 0 && styles.powerButtonActive, modalSelectedIndex === 0 && styles.buttonFocused]}
                activeOpacity={0.8}
                onPress={() => {
                  setModalSelectedIndex(0);
                  onClose();
                  onOpenSettings();
                }}
              >
                <Ionicons name="settings-outline" size={48} color={modalSelectedIndex === 0 ? styles.powerIconActive.color : styles.powerIcon.color} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.powerButton, modalSelectedIndex === 1 && styles.powerButtonActive, modalSelectedIndex === 1 && styles.buttonFocused]}
                activeOpacity={0.8}
                onPress={() => setModalSelectedIndex(1)}
              >
                <Ionicons name="log-out-outline" size={48} color={modalSelectedIndex === 1 ? styles.powerIconActive.color : styles.powerIcon.color} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.powerButton, modalSelectedIndex === 2 && styles.powerButtonActive, modalSelectedIndex === 2 && styles.buttonFocused]}
                activeOpacity={0.8}
                onPress={() => {
                  setModalSelectedIndex(2);
                  onClose();
                  onChangeUser();
                }}
              >
                <Ionicons name="sync-outline" size={48} color={modalSelectedIndex === 2 ? styles.powerIconActive.color : styles.powerIcon.color} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.powerButton, modalSelectedIndex === 3 && styles.powerButtonActive, modalSelectedIndex === 3 && styles.buttonFocused]}
                activeOpacity={0.8}
                onPress={() => {
                  setModalSelectedIndex(3);
                  onClose();
                  onRequestShutdown();
                }}
              >
                <Ionicons name="power-outline" size={48} color={modalSelectedIndex === 3 ? styles.powerIconActive.color : styles.powerIcon.color} />
              </TouchableOpacity>
            </View>
            <View style={styles.userModalFooter}>
              <View style={styles.statusInfo}>
                <Ionicons name="desktop-outline" size={16} color="#A0A0C0" />
                <Text style={styles.statusText}>WPS5 Console</Text>
              </View>
              <Text style={styles.statusSeparator}>|</Text>
              <View style={styles.statusInfo}>
                <Ionicons name="time-outline" size={16} color="#A0A0C0" />
                <ClockText clock24={activeUser?.settings?.clock24} style={styles.statusText} />
              </View>
            </View>
          </View>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

interface LaunchingOverlayModalProps {
  visible: boolean;
  launchingItem: any;
  launchFadeToBlackStyle: any;
  styles: any;
}

export function LaunchingOverlayModal({
  visible,
  launchingItem,
  launchFadeToBlackStyle,
  styles,
}: LaunchingOverlayModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      {launchingItem ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, { zIndex: 1000, backgroundColor: '#000' }]}
          entering={FadeIn.duration(800)}
          exiting={FadeOut.duration(800)}
        >
          {launchingItem.backgroundImage ? (
            <Image
              source={launchingItem.backgroundImage}
              style={StyleSheet.absoluteFillObject}
              contentFit="cover"
            />
          ) : launchingItem.image ? (
            <Image
              source={launchingItem.image}
              style={StyleSheet.absoluteFillObject}
              contentFit="cover"
            />
          ) : null}

          <View style={styles.launchingOverlay}>
            <Animated.View style={{ alignItems: 'center', marginBottom: 40 }} entering={FadeIn.delay(600).duration(2000)}>
              {launchingItem.logo ? (
                <Image
                  source={launchingItem.logo}
                  style={{ width: 450, height: 180, marginBottom: 20 }}
                  contentFit="contain"
                />
              ) : (
                <Text style={[styles.ps5Title, { fontSize: 42, textAlign: 'center', marginBottom: 20, fontWeight: '200' }]} numberOfLines={1}>
                  {launchingItem.title}
                </Text>
              )}
            </Animated.View>
          </View>

          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: '#000', zIndex: 10 }, launchFadeToBlackStyle]}
          />
        </Animated.View>
      ) : (
        <BlurView intensity={90} tint="dark" style={StyleSheet.absoluteFill} />
      )}
    </Modal>
  );
}

interface ShutdownOverlayModalProps {
  visible: boolean;
  suspendCustomActive: boolean;
  suspendDefaultFailed: boolean;
  suspendVideoSource: any;
  onFinishShutdown: () => void;
  onCustomFailed: () => void;
  onDefaultFailed: () => void;
}

export function ShutdownOverlayModal({
  visible,
  suspendCustomActive,
  suspendDefaultFailed,
  suspendVideoSource,
  onFinishShutdown,
  onCustomFailed,
  onDefaultFailed,
}: ShutdownOverlayModalProps) {
  return (
    <Modal visible={visible} transparent animationType="fade">
      <View style={[StyleSheet.absoluteFill, { backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' }]}>
        {suspendCustomActive || !suspendDefaultFailed ? (
          <BackgroundVideo
            key={suspendCustomActive ? 'suspend-custom' : 'suspend-default'}
            source={suspendVideoSource}
            style={StyleSheet.absoluteFillObject}
            resizeMode="cover"
            muted={false}
            shouldPlay
            isLooping={false}
            onEnd={onFinishShutdown}
            onError={() => {
              if (suspendCustomActive) {
                onCustomFailed();
                return;
              }
              onDefaultFailed();
              onFinishShutdown();
            }}
          />
        ) : (
          <Ionicons name="power-outline" size={64} color="#FFFFFF" />
        )}
      </View>
    </Modal>
  );
}
