import React from 'react';
import { TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme';

interface PlayButtonProps {
  uri: string;
}

export function PlayButton({ uri }: PlayButtonProps) {
  const { colors } = useTheme();
  const validUri = uri && uri.trim().length > 0 ? uri : null;
  const player = useAudioPlayer(validUri);
  const status = useAudioPlayerStatus(player);

  const handlePlayPause = async () => {
    if (!validUri) {
      Alert.alert('Audio Unavailable', 'This recording has no saved audio file.');
      return;
    }
    try {
      if (status.playing) {
        player.pause();
      } else {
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
