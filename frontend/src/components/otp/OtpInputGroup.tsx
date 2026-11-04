import React, { useRef, useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput as RNTextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';

interface OtpInputGroupProps {
  value: string;
  onChange: (value: string) => void;
  hasError?: boolean;
  errorMessage?: string;
  resendCountdown?: number;
  onResendPress?: () => void;
  disabled?: boolean;
}

export const OtpInputGroup: React.FC<OtpInputGroupProps> = ({ value, onChange, hasError = false, errorMessage, resendCountdown = 0, onResendPress, disabled = false }) => {
  const { colors } = useTheme();
  const palette = colors.welcome;
  const input = useRef<RNTextInput>(null);
  const [focused, setFocused] = useState(false);
  const countdown = `${Math.floor(resendCountdown / 60).toString().padStart(2, '0')}:${(resendCountdown % 60).toString().padStart(2, '0')}`;

  return <View style={styles.container}>
    <Pressable onPress={() => input.current?.focus()} disabled={disabled} style={styles.inputArea} accessible={false}>
      <View style={styles.boxes} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {Array.from({ length: 6 }, (_, index) => <View key={index} style={[styles.box, {
          borderColor: hasError ? colors.otpError.border : focused && Math.min(value.length, 5) === index ? palette.accent : palette.border,
          borderWidth: focused && Math.min(value.length, 5) === index ? 1.5 : 1,
          backgroundColor: hasError ? colors.otpError.bg : palette.surface,
        }]}><Text style={[styles.digit, { color: hasError ? colors.otpError.text : colors.textPrimary }]}>{value[index] || ''}</Text></View>)}
      </View>
      <RNTextInput ref={input} style={styles.input} value={value} onChangeText={(text) => onChange(text.replace(/\D/g, '').slice(0, 6))}
        keyboardType="number-pad" textContentType="oneTimeCode" autoComplete={Platform.OS === 'android' ? 'sms-otp' : 'one-time-code'}
        importantForAutofill="yes" maxLength={12} editable={!disabled} autoFocus caretHidden selectionColor="transparent"
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} accessibilityLabel="6-digit verification code" />
    </Pressable>
    {hasError && <View style={styles.error} accessibilityLiveRegion="polite">
      <Ionicons name="information-circle-outline" size={17} color={colors.textError} />
      <Text style={[styles.errorText, { color: colors.textError }]}>{errorMessage || "That code doesn't look right. Try again."}</Text>
    </View>}
    <View style={styles.resend}>
      <Text style={[styles.helper, { color: palette.muted }]}>Didn't receive a code?</Text>
      {resendCountdown > 0 ? <Text style={[styles.countdown, { color: palette.muted }]}>Resend in {countdown}</Text> :
        <TouchableOpacity onPress={onResendPress} disabled={disabled} style={styles.resendButton} activeOpacity={.7}
          accessibilityRole="button" accessibilityLabel="Resend verification code" accessibilityState={{ disabled }}>
          <Text style={[styles.resendText, { color: palette.accent, opacity: disabled ? .5 : 1 }]}>Resend code</Text>
        </TouchableOpacity>}
    </View>
  </View>;
};

const styles = StyleSheet.create({
  container: { width: '100%' },
  inputArea: { position: 'relative', width: '100%', minHeight: 56 },
  boxes: { flexDirection: 'row', gap: 8 },
  box: { flex: 1, minWidth: 0, minHeight: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  digit: { fontFamily: 'Roboto_500Medium', fontSize: 22, lineHeight: 30 },
  input: { ...StyleSheet.absoluteFillObject, opacity: .02, color: 'transparent', backgroundColor: 'transparent', fontSize: 1 },
  error: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  errorText: { flex: 1, fontSize: 12, lineHeight: 19 },
  resend: { alignItems: 'flex-start', marginTop: 24 },
  helper: { fontSize: 13, lineHeight: 21 },
  countdown: { fontSize: 12, lineHeight: 19, marginTop: 6 },
  resendButton: { minHeight: 44, justifyContent: 'center' },
  resendText: { fontFamily: 'Roboto_500Medium', fontSize: 13, lineHeight: 20 },
});
