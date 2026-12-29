import React, { useState, useEffect, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { openVoiceReply } from '../../services/voiceReply';
import { getVoiceBars, isVoiceRef } from '../../utils/chatVoice';
import { Ionicons } from '@expo/vector-icons';
import { Audio, type AVPlaybackStatus } from 'expo-av';
import { useTheme } from '../../theme/useTheme';
import { typography, spacing, radius } from '../../theme/tokens';
import { DEFAULT_API_URL } from '../../services/apiClient';

interface AudioPlayerProps {
  audioUrl: string;
  embedded?: boolean;
  voiceTaskId?: string;
  accountId?: number | null;
  durationText?: string;
  color?: string; // Optional custom tint color for the waveform/icons
}

export const AudioPlayer: React.FC<AudioPlayerProps> = ({ audioUrl, voiceTaskId, accountId = null, durationText, color, embedded = false }) => {
  const { colors } = useTheme();
  const [isPlaying, setIsPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [changingSpeed, setChangingSpeed] = useState(false);
  const soundRef = useRef<Audio.Sound | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const cleanup = useRef<(() => Promise<void>) | undefined>();

  const activeColor = color || colors.primary;

  useEffect(() => {
    setLoading(false);
    setFailed(false);
    setIsPlaying(false);
    setPosition(0);
    setSpeed(1);
    setChangingSpeed(false);
    return () => {
      generation.current++;
      const sound = soundRef.current;
      const dispose = cleanup.current;
      soundRef.current = null;
      cleanup.current = undefined;
      sound?.setOnPlaybackStatusUpdate(null);
      Promise.resolve(sound?.unloadAsync()).catch(() => {}).then(() => dispose?.()).catch(() => {});
    };
  }, [audioUrl, voiceTaskId]);

  const handlePlayPause = async () => {
    if (loading) return;
    const current = generation.current;
    let clip: Awaited<ReturnType<typeof openVoiceReply>> | undefined;
    setLoading(true);
    setFailed(false);
    try {
      if (isPlaying && soundRef.current) {
        await soundRef.current.pauseAsync();
        setIsPlaying(false);
      } else {
        if (!soundRef.current) {
          await Audio.setAudioModeAsync({
            playsInSilentModeIOS: true,
            allowsRecordingIOS: false,
          });

          if (voiceTaskId && isVoiceRef(audioUrl)) {
            clip = await openVoiceReply(voiceTaskId, audioUrl, accountId);
          }
          if (current !== generation.current) return;
          const fullUrl = clip?.uri ?? (/^(https?:|file:|content:|blob:|data:)/.test(audioUrl)
            ? audioUrl : `${DEFAULT_API_URL.replace('/api', '')}${audioUrl}`);

          const { sound } = await Audio.Sound.createAsync(
            { uri: fullUrl },
            { shouldPlay: false, isLooping: false, rate: speed, shouldCorrectPitch: true, progressUpdateIntervalMillis: 100 }
          );
          if (current !== generation.current) {
            await sound.unloadAsync();
            return;
          }
          cleanup.current = clip?.dispose;
          clip = undefined;
          soundRef.current = sound;
          sound.setOnPlaybackStatusUpdate(status => {
            if (soundRef.current === sound) onPlaybackStatusUpdate(sound, status);
          });
          await sound.playAsync();
          setIsPlaying(true);
        } else {
          await soundRef.current.playAsync();
          setIsPlaying(true);
        }
      }
    } catch {
      if (current !== generation.current) return;
      setFailed(true);
      setIsPlaying(false);
    } finally {
      if (current === generation.current) setLoading(false);
      await clip?.dispose().catch(() => {});
    }
  };

  const cycleSpeed = async () => {
    if (loading || changingSpeed) return;
    const current = generation.current;
    const next = speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1;
    setChangingSpeed(true);
    try {
      if (soundRef.current) await soundRef.current.setRateAsync(next, true);
      if (current === generation.current) setSpeed(next);
    } catch {
      if (current === generation.current) setFailed(true);
    } finally {
      if (current === generation.current) setChangingSpeed(false);
    }
  };

  const onPlaybackStatusUpdate = (sound: Audio.Sound, status: AVPlaybackStatus) => {
    if (status.isLoaded) {
      setPosition(status.positionMillis);
      setDuration(status.durationMillis || 0);
      if (status.didJustFinish) {
        setIsPlaying(false);
        setPosition(0);
        // Seeking alone preserves shouldPlay and can immediately restart the clip.
        sound.stopAsync().catch(() => {
          if (soundRef.current === sound) setFailed(true);
        });
      }
    }
  };

  const progressPercent = duration > 0 ? (position / duration) * 100 : 0;
  const bars = getVoiceBars(audioUrl);

  return (
    <View style={[styles.container, embedded ? { padding: 0 } : { backgroundColor: colors.bgSearch }]}>
      <TouchableOpacity
        style={[styles.playButton, { backgroundColor: activeColor }]}
        onPress={handlePlayPause}
        disabled={loading || changingSpeed}
        activeOpacity={0.8}
        accessibilityRole="button"
        accessibilityLabel={isPlaying ? 'Pause voice note' : 'Play voice note'}
      >
        {loading ? <ActivityIndicator size="small" color={colors.primaryTextOnDark} /> :
          <Ionicons name={isPlaying ? 'pause' : 'play'} size={14} color={colors.primaryTextOnDark} />}
      </TouchableOpacity>
      
      <View style={styles.waveformContainer}>
        {bars?.length ? <View style={{ flexDirection: 'row', alignItems: 'center', height: 28 }}>
          {bars.map((height, i) => <View key={i} style={{ flex: 1, marginHorizontal: 0.6, borderRadius: 2,
            height: Math.max(3, height), backgroundColor: activeColor, opacity: i * 100 < progressPercent * bars.length ? 1 : 0.38 }} />)}
        </View> : <View style={[styles.progressTrack, { backgroundColor: colors.borderDefault }]}>
          <View style={[styles.progressFill, { width: `${progressPercent}%`, backgroundColor: activeColor }]} />
        </View>}
      </View>

      <Text style={[styles.durationText, { color: colors.textSecondary }]}>
        {failed ? 'Tap to retry' : durationText || 'Voice Note'}
      </Text>
      {voiceTaskId && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Playback speed ${speed} times`}
          accessibilityHint="Cycles between normal, one and a half, and double speed"
          disabled={loading || changingSpeed}
          hitSlop={{ top: 8, bottom: 8, left: 3, right: 6 }}
          onPress={cycleSpeed}
          style={[styles.speedButton, { backgroundColor: embedded ? colors.bgCardSubtle : colors.primaryLight }]}
        >
          <Text style={[typography.subtextBold, { color: colors.primaryDark }]}>{speed}×</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.sm,
    borderRadius: radius.lg,
    marginVertical: spacing.xs,
  },
  playButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  waveformContainer: {
    flex: 1,
    height: 28,
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  speedButton: {
    minWidth: 44,
    minHeight: 28,
    marginLeft: spacing.sm,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  progressTrack: {
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    width: '100%',
  },
  progressFill: {
    height: '100%',
  },
  durationText: {
    ...typography.caption,
  },
});
