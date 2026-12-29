import React, { useState, useEffect } from 'react';
import {
  SafeAreaView,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { typography, spacing, radius, shadows } from '../theme/tokens';
import { useTheme } from '../theme/useTheme';
import { TextInput } from '../components/common/TextInput';
import { TextArea } from '../components/common/TextArea';
import { PriorityLevel } from '../components/common/PriorityTag';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'react-native';
import { Button } from '../components/common/Button';
import { useAppAlert } from '../components/common/AppAlert';
import { Avatar } from '../components/common/Avatar';
import { ContactPickerSheet } from './ContactPickerSheet';
import { DateTimePickerModal } from '../components/common/DateTimePickerModal';
import { RepeatPickerModal, RepeatPattern } from '../components/common/RepeatPickerModal';
import { PhotoPickerModal } from '../components/common/PhotoPickerModal';
import {
  DocumentScannerModal,
  ScannedPhotoResult,
} from '../components/common/DocumentScannerModal';
import {
  VoiceNoteRecorder,
  AudioNoteData,
} from '../components/common/VoiceNoteRecorder';
import { getInitials } from '../utils/initials';
import { CryptoService } from '../services/cryptoService';
import { api } from '../services/apiClient';
import { encryptAndUploadMedia, saveTaskPhoto, type EncryptedMediaReference } from '../services/encryptedMediaService';
import { pickDocumentAttachment } from '../services/chatAttachment';
import { IntervalReminderEditor, type IntervalReminderDraft } from '../components/common/IntervalReminderEditor';
import { intervalReminderOffsets } from '../utils/intervalReminders';

interface CreateTaskScreenProps {
  onBack?: () => void;
}

const getInitialScheduledDate = () => {
  const next = new Date();
  next.setSeconds(0, 0);
  next.setMinutes(next.getMinutes() + 15);
  return next;
};

const formatInitialSchedule = (date: Date) => {
  const hours = date.getHours();
  const hour12 = hours % 12 || 12;
  const ampm = hours >= 12 ? 'PM' : 'AM';
  return `Today · ${hour12}:${date.getMinutes().toString().padStart(2, '0')} ${ampm}`;
};

export const CreateTaskScreen: React.FC<CreateTaskScreenProps> = ({ onBack }) => {
  const {
    profileName,
    currentUser,
    selectedContact,
    defaultRemindBefore,
    addTask,
    navigateTo,
    setSelectedContact,
  } = useAppStore();
  const { colors } = useTheme();

  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');
  const [priority, setPriority] = useState<PriorityLevel>('Medium');
  const [selectedRemindBefore, setSelectedRemindBefore] = useState<string[]>(
    defaultRemindBefore ? [defaultRemindBefore] : ['15 min']
  );
  const [reminderMode, setReminderMode] = useState<'quick' | 'interval'>('quick');
  const [intervalDraft, setIntervalDraft] = useState<IntervalReminderDraft | null>(null);
  const [showContactSheet, setShowContactSheet] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const showAlert = useAppAlert();
  const showExpiredAlert = () => showAlert({
    icon: 'time-outline',
    title: 'That time has passed',
    message: 'Choose a future date and time for your reminder.',
    confirmLabel: 'Change date & time',
    onConfirm: () => setShowDatePicker(true),
  });
  const [showRepeatPicker, setShowRepeatPicker] = useState(false);
  const [repeatPattern, setRepeatPattern] = useState<RepeatPattern>('none');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(() => Keyboard.isVisible());

  // Photo & Scanner state
  const [showPhotoPicker, setShowPhotoPicker] = useState(false);
  const [showScannerModal, setShowScannerModal] = useState(false);
  const [rawImageUri, setRawImageUri] = useState<string | null>(null);
  const [attachedPhoto, setAttachedPhoto] = useState<(Omit<ScannedPhotoResult, 'mode'> & { mode: ScannedPhotoResult['mode'] | 'document' }) | null>(null);

  // Audio Note state
  const [audioNote, setAudioNote] = useState<AudioNoteData | null>(null);

  // Date & Time selection state
  const [scheduledDate, setScheduledDate] = useState<Date>(getInitialScheduledDate);
  const [formattedDueText, setFormattedDueText] = useState(() => formatInitialSchedule(scheduledDate));

  // Assignee registration status
  const [isRecipientRegistered, setIsRecipientRegistered] = useState<boolean | null>(null);
  const [recipientPublicKey, setRecipientPublicKey] = useState<string | null>(null);

  useEffect(() => {
    const show = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setKeyboardVisible(true)
    );
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const handleGoBack = () => {
    setSelectedContact(null);
    if (onBack) {
      onBack();
    } else {
      navigateTo('TaskList');
    }
  };

  useEffect(() => {
    let isMounted = true;
    if (selectedContact?.id === '__self__') {
      setIsRecipientRegistered(true);
      setRecipientPublicKey(currentUser?.publicKey || null);
      return () => {
        isMounted = false;
      };
    }
    if (selectedContact?.phone) {
      setIsRecipientRegistered(null);
      api
        .checkNumber(selectedContact.phone)
        .then((res) => {
          if (isMounted && res?.success && res?.data) {
            setIsRecipientRegistered(Boolean(res.data.isRegistered));
            setRecipientPublicKey(res.data.user?.publicKey || null);
          }
        })
        .catch(() => {
          if (isMounted) setIsRecipientRegistered(false);
        });
    } else {
      setIsRecipientRegistered(null);
      setRecipientPublicKey(null);
    }
    return () => {
      isMounted = false;
    };
  }, [selectedContact]);

  const toggleRemindBefore = (option: string) => {
    if (selectedRemindBefore.includes(option)) {
      setSelectedRemindBefore(selectedRemindBefore.filter((o) => o !== option));
    } else {
      setSelectedRemindBefore([...selectedRemindBefore, option]);
    }
  };

  const handleTakePhoto = async () => {
    setShowPhotoPicker(false);
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      showAlert({ icon: 'camera-outline', title: 'Camera access needed', message: 'Allow camera access to take pictures of documents.' });
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      quality: 0.9,
    });
    if (!result.canceled && result.assets?.[0]?.uri) {
      setRawImageUri(result.assets[0].uri);
      setShowScannerModal(true);
    }
  };

  const handleChooseLibrary = async () => {
    setShowPhotoPicker(false);
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showAlert({ icon: 'images-outline', title: 'Photo access needed', message: 'Allow access to your photos to choose an image.' });
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.9,
    });
    if (!result.canceled && result.assets?.[0]?.uri) {
      setRawImageUri(result.assets[0].uri);
      setShowScannerModal(true);
    }
  };

  const handleChooseDocument = async () => {
    setShowPhotoPicker(false);
    try {
      const picked = await pickDocumentAttachment();
      if (!picked) return;
      if (picked.kind === 'image') {
        setRawImageUri(picked.uri);
        setShowScannerModal(true);
      } else {
        setAttachedPhoto({ uri: picked.uri, fileName: picked.fileName, mode: 'document' });
      }
    } catch (error) {
      showAlert({ icon: 'document-outline', title: 'Could not attach document', message: (error as Error).message });
    }
  };

  const handleRemovePhoto = () => {
    setShowPhotoPicker(false);
    setAttachedPhoto(null);
    setRawImageUri(null);
  };

  const handleScannerAttach = (result: ScannedPhotoResult) => {
    setAttachedPhoto(result);
    setShowScannerModal(false);
  };

  const handleCreate = async () => {
    if (!title.trim() || !selectedContact || isSubmitting) return;
    if (!(scheduledDate.getTime() > Date.now())) {
      showExpiredAlert();
      return;
    }
    let reminderOffsets = selectedRemindBefore;
    if (reminderMode === 'interval') {
      try {
        if (!intervalDraft || intervalDraft.dueAt !== scheduledDate.getTime()) {
          throw new Error('Generate reminder dates for the selected due date before saving.');
        }
        reminderOffsets = intervalReminderOffsets(intervalDraft.dates, scheduledDate);
      } catch (error) {
        showAlert({ icon: 'calendar-outline', title: 'Check reminder dates', message: (error as Error).message });
        return;
      }
    }
    setIsSubmitting(true);
    const isSelfAssigned = selectedContact.id === '__self__';

    try {
      const taskId = `task_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      // 1. Calculate due timestamp
      const dueTimestamp = scheduledDate || new Date(Date.now() + 24 * 60 * 60 * 1000);

      // 2. Encrypt payload with task key (Zero-Knowledge E2EE)
      const taskKey = CryptoService.generateTaskKey();
      const identity = await CryptoService.getOrCreateIdentityKeypair();
      const recipientKey = isSelfAssigned ? identity.publicKey : recipientPublicKey;

      // Encrypt attachments locally and upload only ciphertext to private R2.
      // The task ID is supplied when available; during creation the authenticated
      // user may reserve an opaque object before the task row exists.
      let attachment: (EncryptedMediaReference & { fileName: string; mode: string }) | null = null;
      let audioAttachment: (EncryptedMediaReference & { durationText: string }) | null = null;
      if (attachedPhoto) {
        const saved = await saveTaskPhoto(currentUser?.id ?? null, taskId, attachedPhoto.uri, taskKey, true);
        attachment = { ...(saved as EncryptedMediaReference), fileName: attachedPhoto.fileName, mode: attachedPhoto.mode };
      }
      if (audioNote) {
        const uploaded = await encryptAndUploadMedia(undefined, audioNote.uri, taskKey);
        audioAttachment = { ...uploaded, durationText: audioNote.durationText };
      }

      const encPayload = await CryptoService.encryptText(
        JSON.stringify({
          title: title.trim(),
          details: details.trim() || '',
          attachment,
          audioAttachment,
        }),
        taskKey
      );
      const creatorTaskKey = await CryptoService.wrapTaskKey(taskKey, identity.publicKey, taskId);
      const assigneeTaskKey = recipientKey && /^[a-fA-F0-9]{64}$/.test(recipientKey)
        ? await CryptoService.wrapTaskKey(taskKey, recipientKey, taskId)
        : null;

      // 3. Prepare the server payload for the durable upload queue
      const apiPriority = priority.toLowerCase() as 'low' | 'medium' | 'high';
      const serverPayload: Parameters<typeof api.createTask>[0] = {
        id: taskId,
        assigneePhone: selectedContact.phone,
        assigneeName: selectedContact.name,
        encryptedTaskKeyForCreator: creatorTaskKey,
        encryptedTaskKeyForAssignee: assigneeTaskKey,
        encryptedPayload: encPayload.ciphertext,
        payloadIv: encPayload.iv,
        priority: apiPriority,
        dueAt: dueTimestamp.toISOString(),
        dueDateText: formattedDueText,
        remindBefore: reminderOffsets,
        repeatPattern,
        mediaObjectIds: [attachment?.objectId, audioAttachment?.objectId].filter(
          (value): value is string => Boolean(value),
        ),
        mediaUploadProofs: Object.fromEntries(
          [attachment, audioAttachment]
            .filter((item): item is { objectId: string; uploadProof: string } & typeof item =>
              Boolean(item?.objectId && item?.uploadProof),
            )
            .map((item) => [item.objectId, item.uploadProof]),
        ),
      };

      // 4. Commit locally with the upload job before leaving the form
      await addTask({
        id: taskId,
        title: title.trim(),
        assignerName: (currentUser?.name || profileName).split(' ')[0],
        assignerInitials: getInitials(currentUser?.name || profileName),
        assigneeName: selectedContact.name,
        assigneeInitials: selectedContact.initials,
        assigneePhone: selectedContact.phone,
        assignerPhone: currentUser?.phoneNumber,
        isCreatedByMe: true,
        dueDateText: formattedDueText,
        dueAt: dueTimestamp.toISOString(),
        remindBefore: reminderOffsets,
        repeatPattern,
        note: details.trim() || undefined,
        status: 'Upcoming',
        priority,
        attachmentName: attachedPhoto ? attachedPhoto.fileName : undefined,
        attachmentObjectId: attachment?.objectId,
        attachmentIv: attachment?.iv,
        audioNoteDuration: audioNote ? audioNote.durationText : undefined,
        audioNoteUri: audioNote ? audioNote.uri : undefined,
        audioObjectId: audioAttachment?.objectId,
        audioIv: audioAttachment?.iv,
      }, isSelfAssigned ? undefined : serverPayload);

      // Keep the usable task key only in the device's secure storage.
      await CryptoService.saveTaskKey(taskId, taskKey);

      setSelectedContact(null);
      setIsSubmitting(false);
      handleGoBack();
    } catch (err) {
      console.error('Task creation error:', err);
      setIsSubmitting(false);
      showAlert({ icon: 'alert-circle-outline', title: 'Could not save reminder', message: 'Please try again. Your reminder details are still here.' });
    }
  };

  const isValid =
    title.trim().length > 0 &&
    selectedContact !== null &&
    Boolean(formattedDueText) &&
    !isSubmitting;

  const repeatLabel = repeatPattern === 'none'
    ? 'Doesn’t repeat'
    : repeatPattern === 'daily'
      ? 'Every day'
      : repeatPattern === 'weekly'
        ? 'Every week'
        : 'Every month';

  const normalizeDigits = (val?: string) => {
    const digits = (val || '').replace(/\D/g, '');
    return digits.length > 10 ? digits.slice(-10) : digits;
  };
  const isMyselfSelected = Boolean(
    currentUser?.phoneNumber &&
      selectedContact?.phone &&
      normalizeDigits(currentUser.phoneNumber) === normalizeDigits(selectedContact.phone),
  );
  const toggleMyself = () => {
    if (isMyselfSelected) {
      setSelectedContact(null);
      return;
    }
    if (!currentUser?.phoneNumber) return;
    const displayName = currentUser.name || profileName || 'Myself';
    setSelectedContact({
      id: 'self',
      name: displayName,
      phone: currentUser.phoneNumber,
      initials: getInitials(displayName),
      isRegistered: true,
      publicKey: currentUser.publicKey,
    });
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgScreen }]}>
      <KeyboardAvoidingView
        style={styles.innerContainer}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Screen Header with Back Arrow */}
        <View style={[styles.headerRow, { backgroundColor: colors.bgCard, borderBottomColor: colors.borderDefault }]}>
          <TouchableOpacity
            onPress={handleGoBack}
            style={styles.backButton}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="chevron-back" size={26} color={colors.primary} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.textPrimary }]}>New reminder</Text>
          <View style={{ width: 36 }} />
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          {/* Remind Contact Field (clean without invite links) */}
          <View style={styles.fieldHeaderRow}>
            <Text style={[styles.fieldLabel, { color: colors.textPrimary, marginTop: 0, marginBottom: 0 }]}>Remind</Text>
            {Boolean(currentUser?.phoneNumber) && (
              <TouchableOpacity
                style={styles.myselfToggle}
                onPress={toggleMyself}
                activeOpacity={0.7}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isMyselfSelected }}
                accessibilityLabel="Assign reminder to myself"
              >
                <Ionicons
                  name={isMyselfSelected ? 'checkbox' : 'square-outline'}
                  size={20}
                  color={isMyselfSelected ? colors.primary : colors.textSecondary}
                />
                <Text style={[styles.myselfLabel, { color: isMyselfSelected ? colors.primary : colors.textSecondary }]}>
                  Myself
                </Text>
              </TouchableOpacity>
            )}
          </View>

          <TouchableOpacity
            style={[
              styles.pickerBox,
              { backgroundColor: colors.bgInput, borderColor: colors.borderDefault },
            ]}
            onPress={() => setShowContactSheet(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={
              selectedContact
                ? `Remind ${selectedContact.name}`
                : 'Choose who to remind'
            }
          >
            {selectedContact ? (
              <View style={styles.selectedContactRow}>
                <Avatar initials={selectedContact.initials} size={36} />
                <View style={styles.selectedContactText}>
                  <Text style={[styles.contactName, { color: colors.textPrimary }]} numberOfLines={1}>
                    {selectedContact.name}
                  </Text>
                  <Text style={[styles.contactPhone, { color: colors.textSecondary }]} numberOfLines={1}>
                    {selectedContact.phone}
                  </Text>
                </View>
              </View>
            ) : (
              <View style={styles.placeholderRow}>
                <Ionicons
                  name="person-add"
                  size={18}
                  color={colors.primary}
                  style={styles.pickerIcon}
                />
                <Text style={[styles.pickerPlaceholderText, { color: colors.textMuted }]}>
                  Choose who to remind
                </Text>
              </View>
            )}
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          {/* Title Input */}
          <TextInput
            label="Title"
            placeholder="e.g. Pick up dry cleaning"
            value={title}
            onChangeText={setTitle}
          />

          {/* Details Textarea */}
          <TextArea
            label="Details (optional)"
            placeholder="Add any instructions, invoice numbers, or notes..."
            value={details}
            onChangeText={setDetails}
          />

          {/* Date & Time Field */}
          <Text style={[styles.fieldLabel, { color: colors.textPrimary }]}>Date & time</Text>
          <TouchableOpacity
            style={[
              styles.pickerBox,
              { backgroundColor: colors.bgInput, borderColor: colors.borderDefault },
            ]}
            onPress={() => setShowDatePicker(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Date and time, ${formattedDueText}`}
          >
            <View style={styles.placeholderRow}>
              <Ionicons
                name="calendar-outline"
                size={18}
                color={colors.primary}
                style={styles.pickerIcon}
              />
              <Text style={[styles.pickerValueText, { color: colors.textPrimary }]} numberOfLines={1}>
                {formattedDueText}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <Text style={[styles.fieldLabel, { color: colors.textPrimary }]}>Reminder schedule</Text>
          <Text style={[styles.scheduleHelp, { color: colors.textSecondary }]}>Choose Multiple days to create and adjust several reminder dates before this task is due.</Text>
          <View style={styles.chipGroupRow}>
            {(['quick', 'interval'] as const).map((mode) => <TouchableOpacity key={mode}
              onPress={() => { setReminderMode(mode); if (mode === 'quick') setIntervalDraft(null); }}
              accessibilityRole="radio" accessibilityState={{ checked: reminderMode === mode }}
              style={[styles.scheduleMode, { borderColor: reminderMode === mode ? colors.primary : colors.borderDefault, backgroundColor: reminderMode === mode ? colors.primaryLight : colors.bgCard }]}>
              <Text style={{ color: reminderMode === mode ? colors.primary : colors.textSecondary }}>{mode === 'quick' ? 'Before due time' : 'Multiple days'}</Text>
            </TouchableOpacity>)}
          </View>
          {reminderMode === 'interval' ? <IntervalReminderEditor due={scheduledDate} onChange={setIntervalDraft} /> : <>
          <Text style={[styles.scheduleHelp, { color: colors.textSecondary }]}>A reminder at the due time is included. Add early alerts:</Text>
          <View style={styles.chipGroupRow}>
            {['1 hour', '30 min', '15 min', '10 min', '5 min'].map((option) => {
              const isSelected = selectedRemindBefore.includes(option);
              return (
                <TouchableOpacity
                  key={option}
                  onPress={() => toggleRemindBefore(option)}
                  style={[
                    styles.remindChip,
                    isSelected
                      ? [styles.remindChipSelected, { backgroundColor: colors.primaryLight, borderColor: colors.primary }]
                      : [styles.remindChipDefault, { backgroundColor: colors.bgCard, borderColor: colors.borderDefault }],
                  ]}
                  activeOpacity={0.8}
                  accessibilityRole="checkbox"
                  accessibilityLabel={`Remind ${option} before`}
                  accessibilityState={{ checked: isSelected }}
                >
                  {isSelected && (
                    <Ionicons
                      name="checkmark"
                      size={14}
                      color={colors.primary}
                      style={styles.remindChipCheck}
                    />
                  )}
                  <Text
                    style={[
                      styles.remindChipText,
                      isSelected
                        ? [styles.remindChipTextSelected, { color: colors.primary }]
                        : [styles.remindChipTextDefault, { color: colors.textSecondary }],
                    ]}
                  >
                    {option}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          </>}

          {/* Repeat Field */}
          <Text style={[styles.fieldLabel, { color: colors.textPrimary }]}>Repeat task</Text>
          <TouchableOpacity
            style={[
              styles.pickerBox,
              { backgroundColor: colors.bgInput, borderColor: colors.borderDefault },
            ]}
            onPress={() => setShowRepeatPicker(true)}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Repeat, ${repeatLabel}`}
          >
            <View style={styles.placeholderRow}>
              <Ionicons
                name="repeat-outline"
                size={18}
                color={colors.primary}
                style={styles.pickerIcon}
              />
              <Text style={[styles.pickerValueText, { color: colors.textPrimary }]}>
                {repeatLabel}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          {/* Priority Pill Group */}
          <Text style={[styles.fieldLabel, { color: colors.textPrimary }]}>Priority</Text>
          <View style={[styles.priorityContainer, { backgroundColor: colors.bgSubtle }]}>
            {(['Low', 'Medium', 'High'] as PriorityLevel[]).map((level) => {
              const isSelected = priority === level;
              return (
                <TouchableOpacity
                  key={level}
                  onPress={() => setPriority(level)}
                  style={[
                    styles.priorityPill,
                    isSelected
                      ? [styles.prioritySelectedPill, { backgroundColor: colors.bgCard, borderColor: colors.borderDefault }]
                      : styles.priorityDefaultPill,
                  ]}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`Priority ${level}`}
                >
                  <Text
                    style={[
                      styles.priorityPillText,
                      isSelected
                        ? [styles.prioritySelectedText, { color: colors.primary }]
                        : [styles.priorityDefaultText, { color: colors.textSecondary }],
                    ]}
                  >
                    {level}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Photo or Document Attachment Section */}
          <Text style={[styles.fieldLabel, { color: colors.textPrimary }]}>Photo or document (optional)</Text>
          {attachedPhoto ? (
            <TouchableOpacity
              style={[
                styles.photoPreviewCard,
                { backgroundColor: colors.bgCard, borderColor: colors.borderDefault },
              ]}
              onPress={() => setShowPhotoPicker(true)}
              activeOpacity={0.8}
            >
              <View style={styles.photoAttachedRow}>
                {attachedPhoto.mode === 'document' ? (
                  <View style={[styles.attachedThumbnail, { backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }]}>
                    <Ionicons name="document-text" size={24} color={colors.primary} />
                  </View>
                ) : (
                  <Image
                    source={{ uri: attachedPhoto.uri }}
                    style={styles.attachedThumbnail}
                    resizeMode="cover"
                  />
                )}
                <View style={styles.photoAttachedInfo}>
                  <Text style={[styles.photoTitleText, { color: colors.textPrimary }]} numberOfLines={1}>
                    {attachedPhoto.fileName}
                  </Text>
                  <View style={styles.badgeRow}>
                    <Ionicons
                      name={attachedPhoto.mode === 'scanned' ? 'sparkles' : attachedPhoto.mode === 'document' ? 'document-text' : 'image'}
                      size={12}
                      color={colors.primary}
                      style={{ marginRight: 4 }}
                    />
                    <Text style={[styles.photoSubtext, { color: colors.primary }]}>
                      {attachedPhoto.mode === 'scanned' ? 'Enhanced Scan' : attachedPhoto.mode === 'document' ? 'Document' : 'Original Photo'}
                    </Text>
                  </View>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setAttachedPhoto(null)}
                accessibilityRole="button"
                accessibilityLabel="Remove photo"
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <Ionicons name="close-circle" size={24} color={colors.textMuted} />
              </TouchableOpacity>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[
                styles.addPhotoDashedBox,
                { backgroundColor: colors.bgCard, borderColor: colors.borderDefault },
              ]}
              onPress={() => setShowPhotoPicker(true)}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Attach photo or document"
            >
              <Ionicons
                name="camera-outline"
                size={22}
                color={colors.primary}
                style={styles.addPhotoIcon}
              />
              <Text style={[styles.addPhotoText, { color: colors.textPrimary }]}>
                Attach photo or document
              </Text>
            </TouchableOpacity>
          )}

          {/* Voice Note Section */}
          <Text style={[styles.fieldLabel, { color: colors.textPrimary }]}>Voice note (optional)</Text>
          <VoiceNoteRecorder
            audioData={audioNote}
            onSaveAudio={(data) => setAudioNote(data)}
            onRemoveAudio={() => setAudioNote(null)}
          />

        </ScrollView>

        {!keyboardVisible && (
          <View style={[styles.footer, { backgroundColor: colors.bgCard, borderTopColor: colors.borderDefault }]}>
            <Button
              title={isSubmitting ? 'Creating reminder...' : 'Create reminder'}
              onPress={handleCreate}
              disabled={!isValid}
              style={styles.createButton}
            />
          </View>
        )}

        {/* Contact Picker Sheet Modal */}
        <ContactPickerSheet
          visible={showContactSheet}
          onClose={() => setShowContactSheet(false)}
        />

        {/* Date & Time Picker Modal */}
        <DateTimePickerModal
          visible={showDatePicker}
          onClose={() => setShowDatePicker(false)}
          onApply={(scheduleText, exactDate) => {
            if (!(exactDate.getTime() > Date.now())) {
              showExpiredAlert();
              return;
            }
            setFormattedDueText(scheduleText);
            setScheduledDate(exactDate);
          }}
          initialDate={scheduledDate}
        />

        <RepeatPickerModal
          visible={showRepeatPicker}
          value={repeatPattern}
          onClose={() => setShowRepeatPicker(false)}
          onSelect={setRepeatPattern}
        />

        {/* Photo Picker Modal (Camera vs Library) */}
        <PhotoPickerModal
          visible={showPhotoPicker}
          hasCustomPhoto={Boolean(attachedPhoto)}
          onClose={() => setShowPhotoPicker(false)}
          onTakePhoto={handleTakePhoto}
          onChooseLibrary={handleChooseLibrary}
          onChooseDocument={handleChooseDocument}
          onRemovePhoto={handleRemovePhoto}
          title="Attach Photo or Document"
          subtitle="Capture a new paper document or select from gallery"
          removeTitle="Remove Attachment"
          removeSubtitle="Delete the currently attached photo"
        />

        {/* Document Scanner Preview Screen (Original vs Scanned) */}
        <DocumentScannerModal
          visible={showScannerModal}
          imageUri={rawImageUri}
          onClose={() => setShowScannerModal(false)}
          onAttach={handleScannerAttach}
        />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  scheduleMode: { minHeight: 44, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, marginRight: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  scheduleHelp: { fontSize: 13, lineHeight: 19, marginBottom: 8 },
  myselfToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4, paddingLeft: 8 },
  myselfLabel: { ...typography.subtextBold },
  container: {
    flex: 1,
  },
  innerContainer: {
    flex: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) + spacing.sm : spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
  },
  backButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  headerTitle: {
    ...typography.h2,
    fontSize: 18,
  },
  scrollContent: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxl,
  },
  fieldHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  fieldLabel: {
    ...typography.subtextBold,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  pickerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: radius.md,
    borderWidth: 1,
    height: 52,
    paddingHorizontal: spacing.lg,
    marginVertical: spacing.xs,
  },
  placeholderRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: spacing.sm,
  },
  pickerIcon: {
    marginRight: spacing.sm,
  },
  pickerPlaceholderText: {
    ...typography.body,
  },
  pickerValueText: {
    ...typography.bodyBold,
    flexShrink: 1,
  },
  selectedContactRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: spacing.sm,
  },
  selectedContactText: {
    flex: 1,
    marginLeft: spacing.sm,
  },
  contactName: {
    ...typography.bodyBold,
  },
  contactPhone: {
    ...typography.caption,
  },
  priorityContainer: {
    flexDirection: 'row',
    borderRadius: radius.pill,
    padding: 4,
    marginVertical: spacing.xs,
  },
  priorityPill: {
    flex: 1,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  priorityDefaultPill: {
    backgroundColor: 'transparent',
  },
  prioritySelectedPill: {
    borderWidth: 1,
    ...shadows.card,
  },
  priorityPillText: {
    ...typography.subtextBold,
  },
  priorityDefaultText: {},
  prioritySelectedText: {
    fontWeight: '700',
  },
  addPhotoDashedBox: {
    height: 72,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: spacing.xs,
    flexDirection: 'row',
  },
  addPhotoIcon: {
    marginRight: spacing.sm,
  },
  addPhotoText: {
    ...typography.subtextBold,
  },
  photoPreviewCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 72,
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    marginVertical: spacing.xs,
    ...shadows.card,
  },
  photoAttachedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  attachedThumbnail: {
    width: 46,
    height: 46,
    borderRadius: radius.sm,
    marginRight: spacing.md,
  },
  photoAttachedInfo: {
    flex: 1,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  photoTitleText: {
    ...typography.bodyBold,
  },
  photoSubtext: {
    ...typography.caption,
    fontWeight: '600',
  },
  chipGroupRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginVertical: spacing.xs,
  },
  remindChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    marginRight: spacing.sm,
    marginBottom: spacing.sm,
  },
  remindChipCheck: {
    marginRight: 4,
  },
  remindChipDefault: {
    borderWidth: 1,
  },
  remindChipSelected: {
    borderWidth: 1,
  },
  remindChipText: {
    ...typography.subtextBold,
  },
  remindChipTextDefault: {},
  remindChipTextSelected: {
    fontWeight: '700',
  },
  disabledRepeatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: spacing.lg,
    opacity: 0.6,
  },
  repeatLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  repeatIcon: {
    marginRight: spacing.xs,
  },
  repeatText: {
    ...typography.body,
  },
  repeatRight: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  comingSoonText: {
    ...typography.subtext,
    marginRight: spacing.xs,
  },
  footer: {
    paddingHorizontal: spacing.xl,
    paddingVertical: spacing.lg,
    borderTopWidth: 1,
  },
  createButton: {
    width: '100%',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    justifyContent: 'flex-end',
  },
  datePickerCard: {
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.xl,
    ...shadows.modal,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.lg,
  },
  modalTitle: {
    ...typography.h2,
  },
  dateSectionLabel: {
    ...typography.subtextBold,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  dateGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  datePill: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  datePillDefault: {},
  datePillSelected: {},
  datePillText: {
    ...typography.subtextBold,
  },
  datePillTextDefault: {},
  datePillTextSelected: {
    fontWeight: '700',
  },
});
