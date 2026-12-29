import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { useAppAlert } from '../components/common/AppAlert';
import { useTheme } from '../theme/useTheme';
import { Avatar } from '../components/common/Avatar';
import { TextInput } from '../components/common/TextInput';
import { Button } from '../components/common/Button';
import { PhotoPickerModal } from '../components/common/PhotoPickerModal';
import { ModalShell } from '../components/common/ModalShell';
import { BottomTabBar } from '../components/navigation/BottomTabBar';
import { api } from '../services/apiClient';
import { resolveAvatarUri } from '../utils/avatar';
import { getInitials } from '../utils/initials';
import type { ThemePreference } from '../services/storageService';

const DEFAULT_ALERT_OPTIONS = ['5 min', '10 min', '15 min', '30 min', '1 hour'];
const APPEARANCE_OPTIONS: { value: ThemePreference; label: string; description: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { value: 'system', label: 'System', description: 'Match your device appearance', icon: 'phone-portrait-outline' },
  { value: 'light', label: 'Light', description: 'Always use light theme', icon: 'sunny-outline' },
  { value: 'dark', label: 'Dark', description: 'Always use dark theme', icon: 'moon-outline' },
];
const SUPPORT_EMAIL = 'support@remindd.app';
const PRIVACY_POLICY_URL = 'https://remindd.app/privacy';

interface SettingRowProps {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value?: string;
  iconBg?: string;
  iconColor?: string;
  labelColor?: string;
  showDivider?: boolean;
  onPress?: () => void;
  rightElement?: React.ReactNode;
}

const SettingRow: React.FC<SettingRowProps> = ({
  icon,
  label,
  value,
  iconBg,
  iconColor,
  labelColor,
  showDivider = false,
  onPress,
  rightElement,
}) => {
  const { colors, fontFamily } = useTheme();
  const content = (
    <View
      style={[
        styles.settingRow,
        showDivider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderLight },
      ]}
    >
      <View style={[styles.settingIconWrapper, { backgroundColor: iconBg || colors.primaryLight }]}>
        <Ionicons name={icon} size={18} color={iconColor || colors.primary} />
      </View>
      <Text
        style={[
          styles.settingLabel,
          { color: labelColor || colors.textPrimary, fontFamily: fontFamily.medium },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
      {rightElement ? (
        rightElement
      ) : (
        <View style={styles.rowRight}>
          {value ? (
            <Text style={[styles.rowValue, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
              {value}
            </Text>
          ) : null}
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </View>
      )}
    </View>
  );

  if (!onPress) return content;
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={value ? `${label}, ${value}` : label}>
      {content}
    </TouchableOpacity>
  );
};

export const ProfileScreen: React.FC = () => {
  const {
    currentUser,
    phoneNumber,
    profileName,
    profilePhoto,
    uploadProfilePhoto,
    removeProfilePhoto,
    saveProfile,
    notificationsEnabled,
    toggleNotifications,
    themePreference,
    setThemePreference,
    defaultRemindBefore,
    setDefaultRemindBefore,
    logout,
    deleteAccount,
    openBlockModal,
    navigateTo,
  } = useAppStore();

  const { colors, fontFamily, radius, shadows } = useTheme();
  const showAlert = useAppAlert();

  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState(profileName);
  const [nameError, setNameError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [showAlertPicker, setShowAlertPicker] = useState(false);
  const [showAppearancePicker, setShowAppearancePicker] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);

  useEffect(() => {
    setEditedName(profileName);
  }, [profileName]);

  const uploadSelectedAsset = async (uri: string, mimeType?: string | null) => {
    setIsUploadingPhoto(true);
    const result = await uploadProfilePhoto(uri, mimeType);
    setIsUploadingPhoto(false);
    if (!result.ok) {
      showAlert({
        icon: 'alert-circle-outline',
        title: 'Photo upload failed',
        message: result.error || 'Could not upload your profile photo. Please try again.',
      });
    }
  };

  const handleTakePhoto = async () => {
    setShowPhotoModal(false);
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      showAlert({ icon: 'camera-outline', title: 'Camera access needed', message: 'Allow camera access to take a profile photo.' });
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    const asset = !result.canceled ? result.assets?.[0] : undefined;
    if (asset?.uri) {
      await uploadSelectedAsset(asset.uri, asset.mimeType);
    }
  };

  const handleChooseLibrary = async () => {
    setShowPhotoModal(false);
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showAlert({ icon: 'images-outline', title: 'Photo access needed', message: 'Allow access to your photos to choose a profile picture.' });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    const asset = !result.canceled ? result.assets?.[0] : undefined;
    if (asset?.uri) {
      await uploadSelectedAsset(asset.uri, asset.mimeType);
    }
  };

  const handleRemovePhoto = async () => {
    setShowPhotoModal(false);
    setIsUploadingPhoto(true);
    const ok = await removeProfilePhoto();
    setIsUploadingPhoto(false);
    if (!ok) {
      showAlert({
        icon: 'alert-circle-outline',
        title: 'Couldn’t remove photo',
        message: 'Please check your connection and try again.',
      });
    }
  };

  const handleSaveName = async () => {
    const trimmed = editedName.trim();
    if (!trimmed) {
      setNameError('Please enter your name.');
      return;
    }
    setNameError('');
    setIsSaving(true);
    const ok = await saveProfile(trimmed);
    setIsSaving(false);
    if (!ok) {
      setNameError('Could not update your name. Please check your connection and try again.');
      return;
    }
    setIsEditingName(false);
  };

  const handleOpenExternal = async (url: string, fallbackTitle: string, fallbackMessage: string) => {
    try {
      const supported = await Linking.canOpenURL(url);
      if (supported) {
        await Linking.openURL(url);
        return;
      }
    } catch {
      // fall through to alert
    }
    showAlert({ icon: 'open-outline', title: fallbackTitle, message: fallbackMessage });
  };

  const handleNotificationsToggle = () => {
    if (!notificationsEnabled) {
      toggleNotifications();
      return;
    }
    showAlert({
      icon: 'notifications-off-outline',
      title: 'Turn off notifications?',
      message:
        'Remindd relies on notifications for reminder alarms, shared updates, and new messages. If you turn them off, you may miss important reminders.',
      cancelLabel: 'Cancel',
      confirmLabel: 'Okay',
      destructive: true,
      onConfirm: () => toggleNotifications(),
    });
  };

  const handleLogoutPress = () => {
    showAlert({
      icon: 'log-out-outline',
      title: 'Log out',
      message: 'Are you sure you want to log out from this device? Your local session will be closed.',
      cancelLabel: 'Cancel',
      confirmLabel: 'Log out',
      destructive: true,
      onConfirm: () => logout(),
    });
  };

  const handleDeletePress = () => {
    showAlert({
      icon: 'trash-outline',
      title: 'Delete account',
      message: 'Are you sure you want to permanently delete your account? All your reminders, messages, and local data will be permanently removed and cannot be recovered.',
      cancelLabel: 'Cancel',
      confirmLabel: 'Delete account',
      destructive: true,
      onConfirm: () => {
        deleteAccount().catch(() => {
          showAlert({ icon: 'alert-circle-outline', title: 'Couldn’t delete account', message: 'Please try again.' });
        });
      },
    });
  };

  const rawPhone = currentUser?.phoneNumber || phoneNumber || '';
  const displayPhone = rawPhone
    ? (rawPhone.startsWith('+92') && rawPhone.length === 13
        ? `${rawPhone.slice(0, 3)} ${rawPhone.slice(3, 6)} ${rawPhone.slice(6)}`
        : rawPhone)
    : 'No phone connected';
  const displayName = currentUser?.name || profileName || 'User';
  const resolvedPhoto = resolveAvatarUri(profilePhoto || currentUser?.avatarUrl || null, api.getBaseOrigin());
  const initials = getInitials(displayName);
  const appearanceLabel = APPEARANCE_OPTIONS.find((opt) => opt.value === themePreference)?.label || 'System';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgScreen }]}>
      <View style={[styles.headerContainer, { backgroundColor: colors.bgScreen }]}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>
          Profile
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Identity Section */}
        <View style={styles.identityBlock}>
          <View style={styles.avatarWrap}>
            <Avatar
              initials={initials}
              source={resolvedPhoto ? { uri: resolvedPhoto } : undefined}
              size={84}
              showCameraBadge={!isUploadingPhoto}
              onPress={isUploadingPhoto ? undefined : () => setShowPhotoModal(true)}
              accessibilityLabel={isUploadingPhoto ? 'Uploading profile photo' : 'Change profile photo'}
            />
            {isUploadingPhoto ? (
              <View style={styles.avatarLoadingOverlay}>
                <ActivityIndicator size="small" color="#FFFFFF" />
              </View>
            ) : null}
          </View>

          <View style={styles.nameRow}>
            <Text style={[styles.userName, { color: colors.textPrimary, fontFamily: fontFamily.bold }]}>
              {displayName}
            </Text>
            <TouchableOpacity
              onPress={() => {
                setEditedName(displayName);
                setNameError('');
                setIsEditingName(true);
              }}
              style={[styles.editPencilButton, { backgroundColor: colors.primaryLight }]}
              accessibilityRole="button"
              accessibilityLabel="Edit profile name"
            >
              <Ionicons name="pencil" size={14} color={colors.primary} />
            </TouchableOpacity>
          </View>

          <View style={styles.phoneRow}>
            <Text style={[styles.phoneText, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
              {displayPhone}
            </Text>
            {rawPhone ? (
              <Ionicons
                name="checkmark-circle"
                size={15}
                color={colors.status.DonePending.dot}
                style={styles.verifiedIcon}
              />
            ) : null}
          </View>
        </View>

        {/* Preferences */}
        <Text style={[styles.sectionGroupTitle, { color: colors.textSecondary, fontFamily: fontFamily.bold }]}>
          Preferences
        </Text>
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.bgCard, borderColor: colors.borderDefault, borderRadius: radius.lg },
            shadows.card,
          ]}
        >
          <SettingRow
            icon="notifications-outline"
            label="Notifications"
            rightElement={
              <Switch
                value={notificationsEnabled}
                onValueChange={handleNotificationsToggle}
                trackColor={{ false: colors.borderStrong, true: colors.primaryLight }}
                thumbColor={notificationsEnabled ? colors.primary : colors.bgSurface}
              />
            }
          />
          <SettingRow
            icon="alarm-outline"
            label="Default reminder alert"
            value={defaultRemindBefore}
            showDivider
            onPress={() => setShowAlertPicker(true)}
          />
          <SettingRow
            icon="color-palette-outline"
            label="Appearance"
            value={appearanceLabel}
            showDivider
            onPress={() => setShowAppearancePicker(true)}
          />
        </View>

        {/* Privacy & Security */}
        <Text style={[styles.sectionGroupTitle, { color: colors.textSecondary, fontFamily: fontFamily.bold }]}>
          Privacy &amp; security
        </Text>
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.bgCard, borderColor: colors.borderDefault, borderRadius: radius.lg },
            shadows.card,
          ]}
        >
          <SettingRow
            icon="lock-closed-outline"
            label="End-to-end encryption"
            iconBg={colors.status.DonePending.bg}
            iconColor={colors.status.DonePending.text}
            onPress={() => navigateTo('EncryptionDetails')}
          />
          <SettingRow
            icon="ban-outline"
            label="Blocked contacts"
            iconBg={colors.priority.High.bg}
            iconColor={colors.priority.High.dot}
            showDivider
            onPress={openBlockModal}
          />
        </View>

        {/* Help & Information */}
        <Text style={[styles.sectionGroupTitle, { color: colors.textSecondary, fontFamily: fontFamily.bold }]}>
          Help &amp; information
        </Text>
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.bgCard, borderColor: colors.borderDefault, borderRadius: radius.lg },
            shadows.card,
          ]}
        >
          <SettingRow
            icon="chatbubble-outline"
            label="Help & feedback"
            onPress={() => setShowHelpModal(true)}
          />
          <SettingRow
            icon="information-circle-outline"
            label="About Remindd"
            showDivider
            onPress={() => navigateTo('About')}
          />
          <SettingRow
            icon="document-text-outline"
            label="Privacy policy"
            showDivider
            onPress={() =>
              handleOpenExternal(
                PRIVACY_POLICY_URL,
                'Privacy policy',
                `Visit ${PRIVACY_POLICY_URL} to view Remindd's privacy policy.`
              )
            }
          />
        </View>

        {/* Account */}
        <Text style={[styles.sectionGroupTitle, { color: colors.textSecondary, fontFamily: fontFamily.bold }]}>
          Account
        </Text>
        <View
          style={[
            styles.sectionCard,
            { backgroundColor: colors.bgCard, borderColor: colors.borderDefault, borderRadius: radius.lg },
            shadows.card,
          ]}
        >
          <SettingRow
            icon="log-out-outline"
            label="Log out"
            iconBg={colors.bgSubtle}
            iconColor={colors.textPrimary}
            onPress={handleLogoutPress}
            rightElement={<View />}
          />
          <SettingRow
            icon="trash-outline"
            label="Delete account"
            iconBg={colors.otpError.bg}
            iconColor={colors.textError}
            labelColor={colors.textError}
            showDivider
            onPress={handleDeletePress}
            rightElement={<View />}
          />
        </View>
      </ScrollView>

      <BottomTabBar />

      {/* Photo Picker Modal */}
      <PhotoPickerModal
        visible={showPhotoModal}
        onClose={() => setShowPhotoModal(false)}
        onTakePhoto={handleTakePhoto}
        onChooseLibrary={handleChooseLibrary}
        onRemovePhoto={handleRemovePhoto}
        hasCustomPhoto={Boolean(resolvedPhoto)}
      />

      {/* Edit Name Modal */}
      <ModalShell
        visible={isEditingName}
        onClose={() => !isSaving && setIsEditingName(false)}
        variant="center"
        contentStyle={{ backgroundColor: colors.bgCard }}
      >
        <Text style={[styles.modalTitle, { color: colors.textPrimary, fontFamily: fontFamily.bold }]}>
          Edit profile name
        </Text>
        <Text style={[styles.modalSubtitle, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
          This is the display name your contacts see when you share reminders.
        </Text>

        <TextInput
          label="Full name"
          value={editedName}
          onChangeText={(val) => {
            setEditedName(val);
            if (nameError) setNameError('');
          }}
          placeholder="e.g. Shahbaz Ali"
          error={nameError || undefined}
          autoFocus
        />

        <View style={styles.modalButtonRow}>
          <Button
            title="Cancel"
            variant="text"
            onPress={() => setIsEditingName(false)}
            disabled={isSaving}
            style={{ flex: 1, marginRight: 8 }}
          />
          <Button
            title={isSaving ? 'Saving...' : 'Save'}
            onPress={handleSaveName}
            style={{ flex: 1, marginLeft: 8 }}
            disabled={!editedName.trim() || isSaving}
          />
        </View>
      </ModalShell>

      {/* Default Reminder Alert Picker */}
      <ModalShell visible={showAlertPicker} onClose={() => setShowAlertPicker(false)}>
        <Text style={[styles.sheetTitle, { color: colors.textPrimary, fontFamily: fontFamily.bold }]}>
          Default reminder alert
        </Text>
        <Text style={[styles.sheetSubtitle, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
          Pre-selected early alert when creating a new reminder.
        </Text>
        {DEFAULT_ALERT_OPTIONS.map((option, index) => {
          const selected = defaultRemindBefore === option;
          return (
            <TouchableOpacity
              key={option}
              activeOpacity={0.7}
              onPress={() => {
                setDefaultRemindBefore(option);
                setShowAlertPicker(false);
              }}
              style={[
                styles.pickerRow,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderLight },
              ]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <Text
                style={[
                  styles.pickerLabel,
                  {
                    flex: 1,
                    color: selected ? colors.primary : colors.textPrimary,
                    fontFamily: selected ? fontFamily.bold : fontFamily.regular,
                  },
                ]}
              >
                {option} before
              </Text>
              {selected ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
            </TouchableOpacity>
          );
        })}
      </ModalShell>

      {/* Appearance Picker */}
      <ModalShell visible={showAppearancePicker} onClose={() => setShowAppearancePicker(false)}>
        <Text style={[styles.sheetTitle, { color: colors.textPrimary, fontFamily: fontFamily.bold }]}>
          Appearance
        </Text>
        <Text style={[styles.sheetSubtitle, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
          Choose how Remindd looks on this device.
        </Text>
        {APPEARANCE_OPTIONS.map((option, index) => {
          const selected = themePreference === option.value;
          return (
            <TouchableOpacity
              key={option.value}
              activeOpacity={0.7}
              onPress={() => {
                setThemePreference(option.value);
                setShowAppearancePicker(false);
              }}
              style={[
                styles.pickerRow,
                index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderLight },
              ]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <View style={[styles.settingIconWrapper, { backgroundColor: selected ? colors.primaryLight : colors.bgSubtle }]}>
                <Ionicons name={option.icon} size={18} color={selected ? colors.primary : colors.textSecondary} />
              </View>
              <View style={styles.pickerCopy}>
                <Text
                  style={[
                    styles.pickerLabel,
                    {
                      color: selected ? colors.primary : colors.textPrimary,
                      fontFamily: selected ? fontFamily.bold : fontFamily.medium,
                    },
                  ]}
                >
                  {option.label}
                </Text>
                <Text style={[styles.pickerDesc, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
                  {option.description}
                </Text>
              </View>
              {selected ? <Ionicons name="checkmark" size={20} color={colors.primary} /> : null}
            </TouchableOpacity>
          );
        })}
      </ModalShell>

      {/* Help & Feedback Sheet */}
      <ModalShell visible={showHelpModal} onClose={() => setShowHelpModal(false)}>
        <Text style={[styles.sheetTitle, { color: colors.textPrimary, fontFamily: fontFamily.bold }]}>
          Help &amp; feedback
        </Text>
        <Text style={[styles.sheetSubtitle, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
          Found a bug or have an idea to make Remindd better? We’d love to hear from you.
        </Text>
        <Button
          title={`Email ${SUPPORT_EMAIL}`}
          onPress={() => {
            setShowHelpModal(false);
            handleOpenExternal(
              `mailto:${SUPPORT_EMAIL}?subject=Remindd%20Feedback`,
              'Email support',
              `Send your feedback to ${SUPPORT_EMAIL}.`
            );
          }}
        />
        <Button
          title="Close"
          variant="text"
          onPress={() => setShowHelpModal(false)}
          style={{ marginTop: 8 }}
        />
      </ModalShell>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0,
  },
  headerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 52,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 6,
  },
  heading: {
    fontFamily: 'PlusJakartaSans_700Bold',
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 28,
  },
  identityBlock: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 20,
  },
  avatarWrap: {
    position: 'relative',
    width: 84,
    height: 84,
  },
  avatarLoadingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: 42,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
  },
  userName: {
    fontSize: 20,
    lineHeight: 26,
    letterSpacing: -0.3,
  },
  editPencilButton: {
    marginLeft: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
  },
  phoneText: {
    fontSize: 13,
    lineHeight: 18,
  },
  verifiedIcon: {
    marginLeft: 5,
  },
  sectionGroupTitle: {
    fontSize: 11,
    lineHeight: 15,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginLeft: 4,
    marginTop: 10,
    marginBottom: 8,
  },
  sectionCard: {
    borderWidth: 1,
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    paddingVertical: 10,
  },
  settingIconWrapper: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  settingLabel: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    marginRight: 8,
  },
  rowRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowValue: {
    fontSize: 13,
    lineHeight: 18,
  },
  modalTitle: {
    fontSize: 18,
    lineHeight: 24,
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 16,
  },
  modalButtonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  sheetTitle: {
    fontSize: 18,
    lineHeight: 24,
    marginBottom: 4,
  },
  sheetSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 14,
  },
  pickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 52,
    paddingVertical: 10,
  },
  pickerCopy: {
    flex: 1,
    marginRight: 8,
  },
  pickerLabel: {
    fontSize: 14,
    lineHeight: 20,
  },
  pickerDesc: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 1,
  },
});
