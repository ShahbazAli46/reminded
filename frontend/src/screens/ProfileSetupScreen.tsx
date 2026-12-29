import React, { useState } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  TouchableWithoutFeedback,
  Keyboard,
  TouchableOpacity,
  StatusBar,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { typography, spacing, shadows } from '../theme/tokens';
import { useAppAlert } from '../components/common/AppAlert';
import { useTheme } from '../theme/useTheme';
import { AuthHeader } from '../components/onboarding/AuthScreenLayout';
import { Avatar } from '../components/common/Avatar';
import { TextInput } from '../components/common/TextInput';
import { Button } from '../components/common/Button';
import { PhotoPickerModal } from '../components/common/PhotoPickerModal';
import { getInitials } from '../utils/initials';

export const ProfileSetupScreen: React.FC = () => {
  const { colors } = useTheme();
  const showAlert = useAppAlert();
  const styles = createStyles(colors);
  const { profileName, profilePhoto, setProfilePhoto, uploadProfilePhoto, saveProfile, isLoadingAuth, navigateTo } =
    useAppStore();
  const [name, setName] = useState(profileName || 'Shahbaz Ali');
  const [photoUri, setPhotoUri] = useState<string | null>(profilePhoto || null);
  const [photoMimeType, setPhotoMimeType] = useState<string | null>(null);
  const [errorText, setErrorText] = useState('');
  const [showPhotoModal, setShowPhotoModal] = useState(false);

  const trimmedName = name.trim();
  const isNameValid = trimmedName.length >= 2;
  const currentInitials = getInitials(trimmedName);

  const handleTakePhoto = async () => {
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
    if (!result.canceled && result.assets?.[0]?.uri) {
      setPhotoUri(result.assets[0].uri);
      setPhotoMimeType(result.assets[0].mimeType || null);
    }
  };

  const handleChooseLibrary = async () => {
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
    if (!result.canceled && result.assets?.[0]?.uri) {
      setPhotoUri(result.assets[0].uri);
      setPhotoMimeType(result.assets[0].mimeType || null);
    }
  };

  const handleRemovePhoto = () => {
    setPhotoUri(null);
    setPhotoMimeType(null);
  };

  const handleContinue = async () => {
    if (!isNameValid) {
      setErrorText('Please enter your name (at least 2 characters).');
      return;
    }
    setErrorText('');
    setProfilePhoto(photoUri);
    await saveProfile(trimmedName);
    if (photoUri) {
      await uploadProfilePhoto(photoUri, photoMimeType);
    }
    navigateTo('TaskList');
  };

  return (
    <SafeAreaView style={styles.container}>
      <AuthHeader onBack={() => navigateTo('OtpVerification')} />
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <KeyboardAvoidingView
          style={styles.innerContainer}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.content}>
            <Text style={styles.title}>Make it yours</Text>
            <Text style={styles.subtitle}>
              Help people recognize your reminders.
            </Text>

            {/* Avatar with Camera badge & real photo picker */}
            <View style={styles.avatarWrapper}>
              <View style={styles.avatarContainerShadow}>
                <Avatar
                  initials={isNameValid ? currentInitials : ''}
                  source={photoUri ? { uri: photoUri } : undefined}
                  size={80}
                  showCameraBadge
                  onPress={() => setShowPhotoModal(true)}
                  accessibilityLabel="Change profile photo"
                />
              </View>
              <TouchableOpacity
                onPress={() => setShowPhotoModal(true)}
                activeOpacity={0.7}
                style={styles.photoHintButton}
              >
                <Text style={styles.photoHintText}>
                  {photoUri ? 'Photo selected · Tap to change' : 'Tap camera to add photo (optional)'}
                </Text>
              </TouchableOpacity>
            </View>

            {/* Mandatory Name Field */}
            <TextInput
              label="Your name *"
              placeholder="e.g. Shahbaz Ali"
              value={name}
              onChangeText={(text) => {
                setName(text);
                if (errorText) setErrorText('');
              }}
              error={errorText}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={isNameValid ? handleContinue : undefined}
            />

            <Text style={styles.helperText}>
              {isNameValid
                ? `"${currentInitials}" will be shown as your avatar.`
                : 'Enter your name so recipients recognize your reminders.'}
            </Text>
          </View>

          {/* Footer with Mandatory Continue Button */}
          <View style={styles.footer}>
            <Button
              title={isLoadingAuth ? 'Saving profile...' : 'Continue'}
              onPress={handleContinue}
              disabled={!isNameValid || isLoadingAuth}
              style={styles.continueButton}
            />
          </View>
        </KeyboardAvoidingView>
      </TouchableWithoutFeedback>

      {/* Custom Bottom Sheet Modal for Photo Selection */}
      <PhotoPickerModal
        visible={showPhotoModal}
        hasCustomPhoto={Boolean(photoUri)}
        onClose={() => setShowPhotoModal(false)}
        onTakePhoto={handleTakePhoto}
        onChooseLibrary={handleChooseLibrary}
        onRemovePhoto={handleRemovePhoto}
      />
    </SafeAreaView>
  );
};

const createStyles = (colors: ReturnType<typeof useTheme>['colors']) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.welcome.background,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0,
  },
  innerContainer: {
    flex: 1,
    paddingHorizontal: 26,
    paddingTop: spacing.xxl,
    paddingBottom: spacing.xl,
    justifyContent: 'space-between',
  },
  content: {
    flex: 1,
  },
  title: {
    fontFamily: 'Roboto_500Medium',
    fontSize: 22,
    lineHeight: 30,
    letterSpacing: -.55,
    color: colors.textPrimary,
    marginBottom: spacing.xs,
  },
  subtitle: {
    ...typography.body,
    color: colors.textSecondary,
    marginBottom: spacing.xxl,
  },
  avatarWrapper: {
    alignItems: 'center',
    marginVertical: spacing.xl,
  },
  avatarContainerShadow: {
    ...shadows.card,
    borderRadius: 40,
  },
  photoHintButton: {
    marginTop: spacing.sm,
    paddingVertical: 2,
    paddingHorizontal: 8,
  },
  photoHintText: {
    ...typography.caption,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  helperText: {
    ...typography.subtext,
    color: colors.textMuted,
    textAlign: 'center',
    marginTop: spacing.sm,
    lineHeight: 18,
  },
  footer: {
    width: '100%',
    alignItems: 'center',
  },
  continueButton: {
    width: '100%',
    borderRadius: 12,
  },
});
