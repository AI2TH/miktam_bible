import React, { useEffect, useRef } from 'react';
import { TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme';

// Global active-playback lock so tapping Play on a second memo pauses the first
let activePauseFn: (() => void) | null = null;

interface PlayButtonProps {
  uri: string;
}

export function PlayButton({ uri }: PlayButtonProps) {
  const { colors } = useTheme();
  const validUri = uri && uri.trim().length > 0 ? uri : null;
  const player = useAudioPlayer(validUri);
  const status = useAudioPlayerStatus(player);
  const myPauseRef = useRef<() => void>(() => {});

  myPauseRef.current = () => {
    try {
      player.pause();
    } catch {
      // Ignore disposed player
    }
  };

  useEffect(() => {
    return () => {
      if (activePauseFn === myPauseRef.current) {
        activePauseFn = null;
      }
    };
  }, []);

  const handlePlayPause = async () => {
    if (!validUri) {
      Alert.alert('Audio Unavailable', 'This recording has no saved audio file.');
      return;
    }
    try {
      if (status.playing) {
        player.pause();
        if (activePauseFn === myPauseRef.current) {
          activePauseFn = null;
        }
      } else {
        if (activePauseFn && activePauseFn !== myPauseRef.current) {
          activePauseFn();
        }
        activePauseFn = myPauseRef.current;
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        }).catch(() => {});
        const atEnd =
          status.didJustFinish ||
          (status.duration > 0 && status.currentTime >= status.duration - 0.15);
        if (atEnd) {
          await player.seekTo(0);
        }
        player.play();
      }
    } catch (e) {
      console.warn('[PlayButton] Playback error:', e);
      Alert.alert('Playback Error', 'Could not play this audio recording.');
    }
  };

  return (
    <TouchableOpacity
      style={[styles.btn, { backgroundColor: colors.primary, opacity: validUri ? 1 : 0.4 }]}
      onPress={handlePlayPause}
      accessibilityRole="button"
      accessibilityLabel={status.playing ? 'Pause recording' : 'Play recording'}
      hitSlop={{ top: 5, bottom: 5, left: 5, right: 5 }}
    >
      <Ionicons name={status.playing ? 'pause' : 'play'} size={18} color={colors.textInverse} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  btn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
});
