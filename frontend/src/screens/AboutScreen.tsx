import React from 'react';
import { Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import appConfig from '../../app.json';
import { BottomTabBar } from '../components/navigation/BottomTabBar';
import { useTheme } from '../theme/useTheme';

export const AboutScreen: React.FC = () => {
  const { colors } = useTheme();

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgScreen }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>About</Text>
        <View style={styles.identity}>
          <View style={[styles.appIcon, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="notifications-outline" size={32} color={colors.primary} />
          </View>
          <Text accessibilityRole="header" style={[styles.appName, { color: colors.textPrimary }]}>Remindd</Text>
          <Text style={[styles.description, { color: colors.textSecondary }]}>
            A place for your reminders and the ones you share.
          </Text>
          <Text style={[styles.version, { color: colors.textMuted }]}>Version {appConfig.expo.version}</Text>
        </View>
        <View style={[styles.section, { borderTopColor: colors.borderDefault }]}>
          <View style={[styles.sectionIcon, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="mail-outline" size={21} color={colors.primary} />
          </View>
          <View style={styles.copy}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>Stay in touch</Text>
            <Text style={[styles.sectionDescription, { color: colors.textSecondary }]}>
              Contact details will be available here soon.
            </Text>
          </View>
        </View>
        <View style={[styles.section, { borderTopColor: colors.borderDefault }]}>
          <View style={[styles.sectionIcon, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="options-outline" size={21} color={colors.primary} />
          </View>
          <View style={styles.copy}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary }]}>More to come</Text>
            <Text style={[styles.sectionDescription, { color: colors.textSecondary }]}>
              More information and options will be added here.
            </Text>
          </View>
        </View>
      </ScrollView>
      <BottomTabBar />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0 },
  content: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 32 },
  heading: { fontSize: 24, lineHeight: 30, fontFamily: 'PlusJakartaSans_700Bold', letterSpacing: -0.4, minHeight: 52, textAlignVertical: 'center', paddingVertical: 8 },
  identity: { alignItems: 'center', paddingTop: 40, paddingBottom: 36 },
  appIcon: { width: 68, height: 68, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  appName: { fontSize: 28, lineHeight: 36, fontFamily: 'Roboto_700Bold', letterSpacing: -0.6 },
  description: { fontSize: 15, lineHeight: 23, fontFamily: 'Roboto_400Regular', textAlign: 'center', maxWidth: 260, marginTop: 10 },
  version: { fontSize: 12, lineHeight: 18, fontFamily: 'Roboto_400Regular', marginTop: 12 },
  section: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 22 },
  sectionIcon: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1 },
  sectionTitle: { fontSize: 15, lineHeight: 22, fontFamily: 'Roboto_500Medium' },
  sectionDescription: { fontSize: 13, lineHeight: 20, fontFamily: 'Roboto_400Regular', marginTop: 4 },
});
