import React, { useEffect } from 'react';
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
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';

interface EncryptionDetailsScreenProps {
  onBack?: () => void;
}

const PROTECTED_ITEMS: {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  description: string;
}[] = [
  {
    icon: 'document-text-outline',
    title: 'Reminder titles & notes',
    description: 'Encrypted on your device before syncing or sharing with anyone.',
  },
  {
    icon: 'chatbubble-ellipses-outline',
    title: 'Chat messages',
    description: 'Only you and the other participant can read replies inside a reminder.',
  },
  {
    icon: 'mic-outline',
    title: 'Attachments & voice notes',
    description: 'Photos, files, and voice clips are encrypted before upload.',
  },
];

export const EncryptionDetailsScreen: React.FC<EncryptionDetailsScreenProps> = ({ onBack }) => {
  const { publicKeyFingerprint, fetchIdentityFingerprint, navigateTo } = useAppStore();
  const { colors, fontFamily, radius, shadows } = useTheme();

  useEffect(() => {
    fetchIdentityFingerprint();
  }, [fetchIdentityFingerprint]);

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
          End-to-end encryption
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.hero}>
          <View style={[styles.shieldCircle, { backgroundColor: colors.status.DonePending.bg }]}>
            <Ionicons name="shield-checkmark-outline" size={32} color={colors.status.DonePending.text} />
          </View>
          <Text style={[styles.heroTitle, { color: colors.textPrimary, fontFamily: fontFamily.bold }]}>
            Zero-knowledge privacy
          </Text>
          <Text style={[styles.heroSubtitle, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
            Your private reminders are encrypted directly on your device. Nobody else — not even Remindd servers — can read them.
          </Text>
        </View>

        <Text style={[styles.groupTitle, { color: colors.textSecondary, fontFamily: fontFamily.bold }]}>
          Identity key
        </Text>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.bgCard, borderColor: colors.borderDefault, borderRadius: radius.lg },
            shadows.card,
          ]}
        >
          <View style={styles.keyRow}>
            <View style={[styles.iconBox, { backgroundColor: colors.primaryLight }]}>
              <Ionicons name="key-outline" size={18} color={colors.primary} />
            </View>
            <View style={styles.copy}>
              <Text style={[styles.rowTitle, { color: colors.textPrimary, fontFamily: fontFamily.medium }]}>
                Key fingerprint
              </Text>
              <Text style={[styles.rowDescription, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
                Stored securely on this device
              </Text>
            </View>
            <View style={[styles.fingerprintBadge, { backgroundColor: colors.primaryLight }]}>
              <Text style={[styles.fingerprintText, { color: colors.primary, fontFamily: fontFamily.bold }]}>
                {publicKeyFingerprint}
              </Text>
            </View>
          </View>
        </View>

        <Text style={[styles.groupTitle, { color: colors.textSecondary, fontFamily: fontFamily.bold }]}>
          What is protected
        </Text>
        <View
          style={[
            styles.card,
            { backgroundColor: colors.bgCard, borderColor: colors.borderDefault, borderRadius: radius.lg },
            shadows.card,
          ]}
        >
          {PROTECTED_ITEMS.map((item, index) => (
            <View
              key={item.title}
              style={[
                styles.itemRow,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderLight },
              ]}
            >
              <View style={[styles.iconBox, { backgroundColor: colors.bgSubtle }]}>
                <Ionicons name={item.icon} size={18} color={colors.primary} />
              </View>
              <View style={styles.copy}>
                <Text style={[styles.rowTitle, { color: colors.textPrimary, fontFamily: fontFamily.medium }]}>
                  {item.title}
                </Text>
                <Text style={[styles.rowDescription, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
                  {item.description}
                </Text>
              </View>
            </View>
          ))}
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
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 32,
  },
  hero: {
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 12,
  },
  shieldCircle: {
    width: 68,
    height: 68,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  heroTitle: {
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.3,
  },
  heroSubtitle: {
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 300,
    marginTop: 8,
  },
  groupTitle: {
    fontSize: 11,
    lineHeight: 15,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginLeft: 4,
    marginTop: 12,
    marginBottom: 8,
  },
  card: {
    borderWidth: 1,
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  keyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    gap: 12,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 14,
    gap: 12,
  },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  rowDescription: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 2,
  },
  fingerprintBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  fingerprintText: {
    fontSize: 12,
    lineHeight: 16,
  },
});
