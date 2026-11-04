import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';
import { OtpInputGroup } from '../components/otp/OtpInputGroup';
import { AuthAction, AuthScreenLayout } from '../components/onboarding/AuthScreenLayout';

export const OtpVerificationScreen: React.FC = () => {
  const { phoneNumber, otpCode, setOtpCode, otpError, resendCountdown, decrementCountdown, resetCountdown, verifyOtp, sendOtp, navigateTo, isLoadingAuth } = useAppStore();
  const { colors } = useTheme();
  const palette = colors.welcome;
  const verifying = useRef(false);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    const timer = setInterval(decrementCountdown, 1000);
    return () => clearInterval(timer);
  }, [decrementCountdown]);

  useEffect(() => { if (!phoneNumber) navigateTo('PhoneEntry'); }, [phoneNumber, navigateTo]);

  const handleVerify = async (code = otpCode) => {
    if (code.length !== 6 || !phoneNumber || verifying.current || isLoadingAuth || resending) return;
    verifying.current = true;
    try {
      const result = await verifyOtp(code);
      if (result.success && useAppStore.getState().currentScreen === 'OtpVerification') navigateTo(result.isNewUser ? 'ProfileSetup' : 'TaskList');
    } finally { verifying.current = false; }
  };

  const handleResend = async () => {
    if (!phoneNumber || resendCountdown > 0 || isLoadingAuth || resending) return;
    setResending(true);
    try {
      if (await sendOtp(phoneNumber)) { setOtpCode(''); resetCountdown(); }
    } finally { setResending(false); }
  };

  return <AuthScreenLayout title="Check your messages" description="Enter the 6-digit code sent to your phone."
    onBack={() => navigateTo('PhoneEntry')}
    footer={<>
      <AuthAction title="Verify code" onPress={() => handleVerify()} disabled={otpCode.length !== 6 || resending} loading={isLoadingAuth && !resending} />
      <Text style={[styles.footerNote, { color: palette.muted }]}>Your reminders are one step away.</Text>
    </>}>
    <View style={styles.phoneRow}>
      <Text style={[styles.phone, { color: colors.textPrimary }]}>{phoneNumber}</Text>
      <TouchableOpacity onPress={() => navigateTo('PhoneEntry')} style={styles.changeNumber} disabled={isLoadingAuth || resending}
        accessibilityRole="button" accessibilityLabel="Change phone number">
        <Text style={[styles.changeText, { color: palette.accent }]}>Change number</Text>
      </TouchableOpacity>
    </View>
    <OtpInputGroup value={otpCode} onChange={(value) => { setOtpCode(value); if (value.length === 6) handleVerify(value); }}
      hasError={otpError} errorMessage="That code doesn't look right. Try again."
      resendCountdown={resendCountdown} onResendPress={handleResend} disabled={isLoadingAuth || resending} />
  </AuthScreenLayout>;
};

const styles = StyleSheet.create({
  phoneRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, marginBottom: 20 },
  phone: { fontSize: 15, lineHeight: 22, fontFamily: 'Roboto_500Medium' },
  changeNumber: { minHeight: 44, justifyContent: 'center' },
  changeText: { fontSize: 13, lineHeight: 20, fontFamily: 'Roboto_500Medium' },
  footerNote: { fontSize: 11, lineHeight: 18, textAlign: 'center', marginTop: 16 },
});
