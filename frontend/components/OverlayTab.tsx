import { transition, usePresence } from '@/components/launcherMotion';
import React from 'react';
import { View, StyleSheet, TouchableOpacity, Text, Platform, Modal } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';

interface OverlayTabProps {
  isVisible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}

export default function OverlayTab({ isVisible, onClose, title, children }: OverlayTabProps) {
  const { mounted, shown } = usePresence(isVisible, 400);
  const animatedBackdropStyle = transition({ opacity: shown ? 1 : 0 }, 'opacity', 350);
  const animatedPanelStyle = transition({
    transform: [{ translateX: shown ? 0 : 500 }],
  }, 'transform', isVisible ? 400 : 300);
  if (!mounted) return null;

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <View style={[StyleSheet.absoluteFill, styles.backdrop, animatedBackdropStyle]}>
        <TouchableOpacity style={StyleSheet.absoluteFill} activeOpacity={1} onPress={onClose}>
          <BlurView intensity={45} tint="dark" style={StyleSheet.absoluteFill} />
        </TouchableOpacity>

        <View style={[styles.panel, animatedPanelStyle]}>
          <BlurView intensity={70} tint="dark" style={StyleSheet.absoluteFill} />

          <View style={styles.header}>
            <Text style={styles.title}>{title}</Text>
            <TouchableOpacity style={styles.closeButton} onPress={onClose}>
              <Ionicons name="close" size={24} color="#FFF" />
            </TouchableOpacity>
          </View>

          <View style={styles.divider} />

          <View style={styles.content}>
            {children}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  panel: {
    width: '40%',
    minWidth: 420,
    height: '100%',
    backgroundColor: 'rgba(15, 23, 42, 0.4)',
    borderLeftWidth: 1,
    borderLeftColor: 'rgba(255, 255, 255, 0.1)',
    boxShadow: '-10px 0px 30px rgba(0, 0, 0, 0.5)',
    padding: 30,
    elevation: 20,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
  },
  title: {
    color: '#FFF',
    fontSize: 24,
    fontFamily: 'SSTBold',
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  closeButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: {
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.1)',
    marginVertical: 20,
  },
  content: {
    flex: 1,
  },
});
