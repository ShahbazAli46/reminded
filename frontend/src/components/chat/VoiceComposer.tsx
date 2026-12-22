import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, PermissionsAndroid, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Audio } from 'expo-av';
import { Ionicons } from '@expo/vector-icons';
import { waveform } from '../../services/voiceReply';
import { useTheme } from '../../theme/useTheme';
import { useAppAlert } from '../common/AppAlert';

export type VoiceClip = { uri: string; peaks: number[]; durationMs: number; durationText: string };
type Props = React.PropsWithChildren<{ hasText: boolean; onSend: (clip: VoiceClip) => Promise<boolean | undefined> }>;
type Session = { x: number; started: number; handsFree: boolean; samples: number[]; recording?: Audio.Recording; cancelled: boolean; ended: boolean };
const time = (seconds: number) => Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');

async function microphoneAccess() {
  if (Platform.OS === 'android') {
    const mic = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
    if (await PermissionsAndroid.check(mic)) return true;
    return await PermissionsAndroid.request(mic) === PermissionsAndroid.RESULTS.GRANTED;
  }
  return (await Audio.requestPermissionsAsync()).granted;
}

async function discard(uri?: string | null) {
  if (!uri) return;
  if (Platform.OS === 'web') URL.revokeObjectURL(uri);
  else await require('expo-file-system').deleteAsync(uri, { idempotent: true }).catch(() => {});
}

export function VoiceComposer({ children, hasText, onSend }: Props) {
  const { colors } = useTheme();
  const alert = useAppAlert();
  const session = useRef<Session | null>(null);
  const mounted = useRef(true);
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [atLimit, setAtLimit] = useState(false);
  const [hint, setHint] = useState(false);
  const [bars, setBars] = useState<number[]>([]);
  const [elapsed, setElapsed] = useState(0);
  const seconds = Math.floor(elapsed / 1000);
  const [pending, setPending] = useState<VoiceClip | null>(null);
  const [busy, setBusy] = useState(false);
  const draft = useRef<VoiceClip | null>(null);

  async function send(clip: VoiceClip) {
    draft.current = clip;
    setBusy(true);
    try {
      if (await onSend(clip)) {
        draft.current = null;
        await discard(clip.uri);
      }
    } finally {
      if (mounted.current) { setBusy(false); setPending(draft.current); }
    }
  }

  async function finish(cancel: boolean, limit = false) {
    const s = session.current;
    if (!s) return;
    if (cancel) s.cancelled = true;
    if (s.ended) return;
    s.ended = true;
    if (!s.recording) {
      if (mounted.current) setActive(false);
      return;
    }
    const recorder = s.recording;
    recorder.setOnRecordingStatusUpdate(null);
    try {
      const status = await recorder.stopAndUnloadAsync();
      const uri = recorder.getURI();
      const durationMs = status.durationMillis || 0;
      if (!mounted.current || s.cancelled || !uri || durationMs < 400) {
        await discard(uri);
        if (mounted.current && !s.cancelled) setHint(true);
        return;
      }
      setActive(false);
      const clip = { uri, durationMs, peaks: waveform(s.samples), durationText: time(Math.max(1, Math.round(durationMs / 1000))) };
      if (limit && s.handsFree) {
        draft.current = clip;
        setAtLimit(true);
        setPending(clip);
      } else await send(clip);
    } catch {
      if (mounted.current && !s.cancelled) setHint(true);
    } finally {
      session.current = null;
      if (mounted.current) setActive(false);
      Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => {});
    }
  }

  useEffect(() => {
    mounted.current = true;
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active' && !askingPermission.current) void finish(true);
    });
    return () => {
      mounted.current = false;
      listener.remove();
      void finish(true);
      void discard(draft.current?.uri);
    };
  }, []);

  useEffect(() => {
    if (!hint) return;
    const timer = setTimeout(() => setHint(false), 2200);
    return () => clearTimeout(timer);
  }, [hint]);

  const askingPermission = useRef(false);
  async function start(x: number) {
    if (session.current || busy || pending) return;
    const s: Session = { x, started: Date.now(), handsFree: false, samples: [], cancelled: false, ended: false };
    session.current = s;
    setReady(false); setHandsFree(false); setAtLimit(false);
    setHint(false); setActive(true); setElapsed(0); setBars([]);
    let stage = 'checking microphone access';
    let recorder: Audio.Recording | undefined;
    const timeout = setTimeout(() => {
      if (session.current !== s || s.recording) return;
      askingPermission.current = false;
      session.current = null;
      const notify = !s.ended && mounted.current;
      s.ended = true;
      s.cancelled = true;
      if (mounted.current) setActive(false);
      if (notify) alert({ title: 'Microphone timed out', message: `The phone stopped responding while ${stage}. Tap the mic to retry.`, icon: 'mic-off-outline' });
      if (__DEV__) console.log('[Voice] timeout', stage);
    }, 10000);
    try {
      askingPermission.current = true;
      const granted = await microphoneAccess();
      if (session.current !== s) return;
      askingPermission.current = false;
      if (!granted) {
        if (mounted.current) alert({ title: 'Microphone access needed', message: 'Allow microphone access to record a voice reply.', icon: 'mic-off-outline' });
        return;
      }
      if (s.ended) return;
      stage = 'setting up audio';
      if (Platform.OS === 'ios') await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      if (s.ended) return;
      if (AppState.currentState !== 'active') return;
      stage = 'preparing the recorder';
      const preset = Audio.RecordingOptionsPresets.HIGH_QUALITY;
      const recording = recorder = new Audio.Recording();
      await recording.prepareToRecordAsync({
        ...preset, isMeteringEnabled: true,
        android: { ...preset.android, numberOfChannels: 1, bitRate: 32000 },
        ios: { ...preset.ios, numberOfChannels: 1, bitRate: 32000 },
        web: { ...preset.web, bitsPerSecond: 32000 },
      });
      if (s.ended) return;
      stage = 'starting the recorder';
      const initial = await recording.startAsync();
      if (s.ended) return;
      if (!initial.isRecording) throw new Error('Recorder did not start');
      recording.setProgressUpdateInterval(75);
      recording.setOnRecordingStatusUpdate(status => {
        if (!status.isRecording || s.ended || !mounted.current) return;
        // This Expo AV Android version reports 20 * ln(amplitude), iOS uses decibels.
        const db = (status.metering ?? -160) / (Platform.OS === 'android' ? Math.LN10 : 1);
        const level = Math.max(0, Math.min(1, (db + 60) / 60));
        s.samples.push(3 + Math.round(25 * level * level));
        setBars(s.samples.slice(-26));
        setElapsed(status.durationMillis);
        if (status.durationMillis >= 60000 && s.recording) void finish(false, true);
      });
      s.recording = recording;
      setReady(true);
      if (__DEV__) console.log('[Voice] recording started');
    } catch (error) {
      if (__DEV__) console.log('[Voice] failed', stage, error);
      if (mounted.current && !s.ended) alert({ title: 'Couldn’t record', message: `There was a problem ${stage}. Please try again.`, icon: 'mic-off-outline' });
    } finally {
      clearTimeout(timeout);
      if (!s.recording && recorder) {
        await recorder.stopAndUnloadAsync().catch(() => {});
        await discard(recorder.getURI());
      }
      if (!s.recording && session.current === s) {
        askingPermission.current = false;
        session.current = null;
        if (mounted.current) { setActive(false); setHint(s.ended && !s.cancelled); }
        Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => {});
      }
    }
  }

  if (busy) return <View style={styles.row}><ActivityIndicator color={colors.primary} /><Text style={{ color: colors.textSecondary }}>Sending voice note…</Text></View>;
  if (pending) return <View style={styles.row}>
    <Pressable accessibilityLabel="Discard recording" hitSlop={10} onPress={() => {
      void discard(pending.uri); draft.current = null; setPending(null);
    }}><Ionicons name="trash-outline" size={22} color={colors.textError} /></Pressable>
    <Text style={{ flex: 1, color: colors.textPrimary }}>Voice note · {pending.durationText}</Text>
    <Pressable hitSlop={10} onPress={() => { setAtLimit(false); void send(pending); }}><Text style={{ color: colors.primary }}>{atLimit ? 'Send' : 'Retry'}</Text></Pressable>
  </View>;
  return <>
    <View style={[styles.row, (active || hint) && styles.hidden]}>{children}</View>
    {hint && <Text style={{ flex: 1, color: colors.textSecondary }}>No audio captured. Try again.</Text>}
    {active && !ready && <View style={styles.row}><ActivityIndicator color={colors.primary} /><Text style={{ color: colors.textSecondary }}>Starting microphone…</Text>
      <Pressable onPress={() => void finish(true)} hitSlop={8}><Text style={{ color: colors.primary }}>Cancel</Text></Pressable>
    </View>}
    {active && ready && <View style={styles.row}>
      {handsFree && <Pressable accessibilityLabel="Discard recording" accessibilityRole="button" hitSlop={10} onPress={() => void finish(true)}>
        <Ionicons name="trash-outline" size={22} color={colors.textError} />
      </Pressable>}
      <Text style={{ color: colors.textPrimary, fontVariant: ['tabular-nums'] }}>{time(seconds)}</Text>
      <View style={styles.wave}>{bars.map((height, i) => <View key={i} style={{
        height, flex: 1, maxWidth: 3, borderRadius: 2, backgroundColor: colors.primary,
      }} />)}</View>
      <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{handsFree ? 'Recording' : seconds >= 50 ? `Sends in ${Math.max(0, 60 - seconds)}s` : '‹ Slide to cancel'}</Text>
    </View>}
    {active && handsFree ? <Pressable accessibilityRole="button" accessibilityLabel="Send voice note"
      disabled={!ready || elapsed < 400} onPress={() => void finish(false)}
      style={[styles.mic, { backgroundColor: colors.primary, opacity: ready && elapsed >= 400 ? 1 : 0.5 }]}>
      <Ionicons name="send" size={20} color={colors.primaryTextOnDark} />
    </Pressable> : !hasText && <View accessible accessibilityRole="button" accessibilityLabel="Record voice reply"
      accessibilityHint="Tap for hands-free recording or hold and release to send. Slide left to cancel."
      style={[styles.mic, { backgroundColor: active ? colors.textError : colors.primary }]}
      onStartShouldSetResponder={() => true}
      onResponderGrant={event => { void start(event.nativeEvent.pageX); }}
      onResponderMove={event => {
        if (session.current && session.current.x - event.nativeEvent.pageX > 70) void finish(true);
      }}
      onResponderTerminationRequest={() => false}
      onResponderTerminate={() => void finish(true)}
      onResponderRelease={() => {
        const s = session.current;
        if (!s || s.ended) return;
        if (Date.now() - s.started < 400) {
          s.handsFree = true;
          setHandsFree(true);
        } else void finish(false);
      }}>
      <Ionicons name="mic" size={21} color={colors.primaryTextOnDark} />
    </View>}
  </>;
}

const styles = StyleSheet.create({
  row: { flex: 1, height: 42, flexDirection: 'row', alignItems: 'center', gap: 8, marginRight: 8 },
  hidden: { display: 'none' },
  wave: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 1.5 },
  mic: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center', marginRight: -7 },
});
