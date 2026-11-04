import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';
import { TextInput } from '../components/common/TextInput';
import { CountryPickerModal } from '../components/common/CountryPickerModal';
import { AuthAction, AuthScreenLayout } from '../components/onboarding/AuthScreenLayout';
import { COUNTRIES, DEFAULT_COUNTRY, Country } from '../utils/countries';

export const PhoneEntryScreen: React.FC = () => {
  const { phoneNumber, setPhoneNumber, phoneError, setPhoneError, sendOtp, isLoadingAuth, navigateTo, setOtpCode, resetCountdown } = useAppStore();
  const { colors } = useTheme();
  const palette = colors.welcome;
  const [selectedCountry, setSelectedCountry] = useState<Country>(() =>
    [...COUNTRIES].sort((a, b) => b.dialCode.length - a.dialCode.length).find((country) => phoneNumber.startsWith(country.dialCode)) || DEFAULT_COUNTRY);
  const [localNumber, setLocalNumber] = useState(() => phoneNumber.startsWith(selectedCountry.dialCode) ? phoneNumber.slice(selectedCountry.dialCode.length) : '');
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const digits = localNumber.replace(/\D/g, '');
  const nationalNumber = selectedCountry.code === 'PK' ? digits.replace(/^0/, '') : digits;
  const fullNumber = `${selectedCountry.dialCode}${nationalNumber}`;
  const isFormValid = nationalNumber.length >= 6 && fullNumber.length <= 16;

  const handleContinue = async () => {
    if (isLoadingAuth) return;
    if (!isFormValid) { setPhoneError('Enter a valid mobile number.'); return; }
    setPhoneNumber(fullNumber);
    const success = await sendOtp(fullNumber);
    if (success && useAppStore.getState().currentScreen === 'PhoneEntry') {
      setOtpCode('');
      resetCountdown();
      navigateTo('OtpVerification');
    }
  };

  return <>
    <AuthScreenLayout title="Your number, please." description="Sign in or get started with your phone number."
      onBack={() => navigateTo('Welcome')}
      footer={<>
        <AuthAction title="Send code" onPress={handleContinue} disabled={!isFormValid} loading={isLoadingAuth} />
      </>}>
      <View style={[styles.phoneIcon, { backgroundColor: palette.tint }]}><Ionicons name="call-outline" size={25} color={palette.accent} /></View>
      <TextInput label="Phone number" countryCode={selectedCountry.dialCode} flag={selectedCountry.flag}
        onCountryCodePress={() => setShowCountryPicker(true)} placeholder={selectedCountry.placeholder}
        keyboardType="phone-pad" autoComplete="tel-national" textContentType="telephoneNumber"
        accessibilityLabel="Phone number" value={localNumber} editable={!isLoadingAuth}
        onChangeText={(value) => { setLocalNumber(value); if (phoneError) setPhoneError(''); }}
        error={phoneError} autoFocus returnKeyType="done" onSubmitEditing={handleContinue} />
      <Text style={[styles.helper, { color: palette.muted }]}>We'll send a 6-digit verification code.</Text>
      <View style={[styles.contactNote, { borderColor: palette.border }]}>
        <Ionicons name="people-outline" size={18} color={palette.accent} />
        <Text style={[styles.contactText, { color: palette.muted }]}>Your number helps people who know you find you.</Text>
      </View>
    </AuthScreenLayout>
    <CountryPickerModal visible={showCountryPicker} selectedCountry={selectedCountry}
      onSelect={(country) => { setSelectedCountry(country); if (phoneError) setPhoneError(''); }} onClose={() => setShowCountryPicker(false)} />
  </>;
};

const styles = StyleSheet.create({
  phoneIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 24 },
  helper: { fontSize: 12, lineHeight: 19, marginTop: 4 },
  contactNote: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 28, paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth },
  contactText: { flex: 1, fontSize: 12, lineHeight: 19 },
});
