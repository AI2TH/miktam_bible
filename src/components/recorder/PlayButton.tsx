import React, { useEffect, useRef } from 'react';
import { TouchableOpacity, StyleSheet, Alert, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus, setAudioModeAsync } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';

// Global active-playback lock so tapping Play on a second memo pauses the first
let activePauseFn: (() => void) | null = null;

function formatSeconds(secs: number): string {
  if (!Number.isFinite(secs) || secs <= 0) return '0:00';
  const total = Math.floor(secs);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface PlayButtonProps {
  uri: string;
}

export function PlayButton({ uri }: PlayButtonProps) {
  const { colors } = useTheme();
  const validUri = uri && uri.trim().length > 0 ? uri : null;
  const player = useAudioPlayer(validUri);
  const status = useAudioPlayerStatus(player);
  const playerRef = useRef(player);
  playerRef.current = player;

  // Stable pause callback identity across re-renders caused by useAudioPlayerStatus
  const myPauseRef = useRef<(() => void) | null>(null);
  if (myPauseRef.current === null) {
    myPauseRef.current = () => {
      try {
        playerRef.current.pause();
      } catch {
        // Ignore disposed player
      }
    };
  }

  useEffect(() => {
    const pauseFn = myPauseRef.current;
    return () => {
      if (pauseFn && activePauseFn === pauseFn) {
        pauseFn();
        activePauseFn = null;
      }
    };
  }, []);

  const handlePlayPause = async () => {
    if (!validUri) {
      Alert.alert('Audio Unavailable', 'This recording has no saved audio file.');
      return;
    }
    const myPause = myPauseRef.current!;
    try {
      if (status.playing) {
        player.pause();
        if (activePauseFn === myPause) {
          activePauseFn = null;
        }
      } else {
        if (activePauseFn && activePauseFn !== myPause) {
          activePauseFn();
        }
        activePauseFn = myPause;
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        }).catch(() => {});
        // Guard against another memo starting while awaiting audio mode setup
        if (activePauseFn !== myPause) return;

        const atEnd =
          status.didJustFinish ||
          (status.duration > 0 && status.currentTime >= status.duration - 0.15);
        if (atEnd) {
          await player.seekTo(0);
          if (activePauseFn !== myPause) return;
        }
        player.play();
      }
    } catch (e) {
      if (activePauseFn === myPause) activePauseFn = null;
      console.warn('[PlayButton] Playback error:', e);
      Alert.alert('Playback Error', 'Could not play this audio recording.');
    }
  };

  const showProgress = status.playing || (status.currentTime > 0 && status.duration > 0);

  return (
    <View style={styles.wrap}>
      {showProgress && (
        <Text variant="caption" color="textSecondary" style={styles.timeText}>
          {formatSeconds(status.currentTime)}
          {status.duration > 0 ? ` / ${formatSeconds(status.duration)}` : ''}
        </Text>
      )}
      <TouchableOpacity
        style={[styles.btn, { backgroundColor: colors.primary, opacity: validUri ? 1 : 0.4 }]}
        onPress={handlePlayPause}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? 'Pause recording' : 'Play recording'}
        hitSlop={{ top: 5, bottom: 5, left: 5, right: 5 }}
      >
        <Ionicons name={status.playing ? 'pause' : 'play'} size={18} color={colors.textInverse} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginLeft: 8,
  },
  timeText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
  btn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
