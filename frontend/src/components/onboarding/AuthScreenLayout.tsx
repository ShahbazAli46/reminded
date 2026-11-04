import React from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';

interface LayoutProps {
  title: string;
  description: string;
  onBack: () => void;
  children: React.ReactNode;
  footer: React.ReactNode;
}

export const AuthScreenLayout: React.FC<LayoutProps> = ({ title, description, onBack, children, footer }) => {
  const { colors } = useTheme();
  const palette = colors.welcome;
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: palette.background }]}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}>
          <AuthHeader onBack={onBack} />
          <View style={styles.form}>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
            <Text style={[styles.description, { color: palette.muted }]}>{description}</Text>
            {children}
          </View>
          <View style={styles.footer}>{footer}</View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export const AuthHeader: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const { colors } = useTheme();
  const palette = colors.welcome;
  return <View style={styles.header}>
    <TouchableOpacity onPress={onBack} style={styles.back} accessibilityRole="button" accessibilityLabel="Go back">
      <Ionicons name="arrow-back" size={22} color={palette.muted} />
    </TouchableOpacity>
    <View style={styles.brandMark}>
      <Ionicons name="notifications" size={29} color={palette.accent} />
      <Ionicons name="checkmark" size={12} color={palette.background} style={styles.brandCheck} />
    </View>
    <Text style={[styles.brandName, { color: palette.accent }]}>Reminded</Text>
  </View>;
};

interface ActionProps { title: string; onPress: () => void; loading?: boolean; disabled?: boolean }

export const AuthAction: React.FC<ActionProps> = ({ title, onPress, loading = false, disabled = false }) => {
  const { colors, isDark } = useTheme();
  const palette = colors.welcome;
  const textColor = isDark ? palette.background : colors.primaryTextOnDark;
  return <TouchableOpacity onPress={onPress} disabled={disabled || loading} activeOpacity={.8}
    accessibilityRole="button" accessibilityState={{ disabled: disabled || loading, busy: loading }}
    style={[styles.action, { backgroundColor: palette.accent, opacity: disabled && !loading ? .45 : 1 }]}>
    {loading ? <ActivityIndicator color={textColor} /> : <>
      <Text style={[styles.actionText, { color: textColor }]}>{title}</Text>
      <Ionicons name="arrow-forward" size={18} color={textColor} />
    </>}
  </TouchableOpacity>;
};

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0 },
  content: { flexGrow: 1, paddingBottom: 24 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12, gap: 8 },
  back: { minHeight: 44, width: 44, justifyContent: 'center' },
  brandMark: { width: 29, height: 32, justifyContent: 'center' },
  brandCheck: { position: 'absolute', top: 9, left: 9 },
  brandName: { fontFamily: 'Roboto_500Medium', fontSize: 19, lineHeight: 25, letterSpacing: -.5 },
  form: { paddingHorizontal: 26, paddingTop: 28, paddingBottom: 32 },
  title: { fontFamily: 'Roboto_500Medium', fontSize: 22, lineHeight: 30, letterSpacing: -.55 },
  description: { fontFamily: 'Roboto_400Regular', fontSize: 14, lineHeight: 22, marginTop: 10, marginBottom: 28 },
  footer: { marginTop: 'auto', paddingHorizontal: 26, paddingTop: 16 },
  action: { borderRadius: 12, minHeight: 50, paddingHorizontal: 18, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  actionText: { fontFamily: 'Roboto_500Medium', fontSize: 14, lineHeight: 20 },
});
