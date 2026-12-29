import React from 'react';
import {
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import appConfig from '../../app.json';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';

interface AboutScreenProps {
  onBack?: () => void;
}

export const AboutScreen: React.FC<AboutScreenProps> = ({ onBack }) => {
  const { navigateTo } = useAppStore();
  const { colors, fontFamily } = useTheme();

  const handleBack = () => {
    if (onBack) onBack();
    else navigateTo('Profile');
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgScreen }]}>
      <View style={[styles.header, { backgroundColor: colors.bgScreen }]}>
        <TouchableOpacity
          onPress={handleBack}
          style={styles.backButton}
          accessibilityRole="button"
          accessibilityLabel="Back to Profile"
        >
          <Ionicons name="chevron-back" size={24} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>
          About Remindd
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.identity}>
          <View style={[styles.appIcon, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="notifications-outline" size={32} color={colors.primary} />
          </View>
          <Text accessibilityRole="header" style={[styles.appName, { color: colors.textPrimary, fontFamily: fontFamily.bold }]}>
            Remindd
          </Text>
          <Text style={[styles.description, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
            A place for your reminders and the ones you share.
          </Text>
          <Text style={[styles.version, { color: colors.textMuted, fontFamily: fontFamily.medium }]}>
            Version {appConfig.expo.version}
          </Text>
        </View>

        <View style={[styles.section, { borderTopColor: colors.borderDefault }]}>
          <View style={[styles.sectionIcon, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="shield-checkmark-outline" size={21} color={colors.primary} />
          </View>
          <View style={styles.copy}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary, fontFamily: fontFamily.medium }]}>
              Private by design
            </Text>
            <Text style={[styles.sectionDescription, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
              Reminders, attachments, and chat replies stay end-to-end encrypted on your device.
            </Text>
          </View>
        </View>

        <View style={[styles.section, { borderTopColor: colors.borderDefault }]}>
          <View style={[styles.sectionIcon, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="mail-outline" size={21} color={colors.primary} />
          </View>
          <View style={styles.copy}>
            <Text style={[styles.sectionTitle, { color: colors.textPrimary, fontFamily: fontFamily.medium }]}>
              Stay in touch
            </Text>
            <Text style={[styles.sectionDescription, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
              Questions or ideas? Reach out anytime from Help &amp; feedback in Profile.
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 6,
  },
  backButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  heading: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.3,
  },
  content: {
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 32,
  },
  identity: {
    alignItems: 'center',
    paddingTop: 32,
    paddingBottom: 36,
  },
  appIcon: {
    width: 68,
    height: 68,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  appName: {
    fontSize: 28,
    lineHeight: 36,
    letterSpacing: -0.6,
  },
  description: {
    fontSize: 15,
    lineHeight: 23,
    textAlign: 'center',
    maxWidth: 260,
    marginTop: 10,
  },
  version: {
    fontSize: 12,
    lineHeight: 18,
    marginTop: 12,
  },
  section: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingVertical: 22,
  },
  sectionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
  },
  sectionTitle: {
    fontSize: 15,
    lineHeight: 22,
  },
  sectionDescription: {
    fontSize: 13,
    lineHeight: 20,
    marginTop: 4,
  },
});
