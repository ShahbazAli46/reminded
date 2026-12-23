import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as FileSystem from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { getCachedTaskPhotoUri, loadTaskPhoto, restoreLocalPhoto } from '../../services/encryptedMediaService';
import { radius, shadows, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import type { TaskItem } from './TaskRowCard';

type Props = { task: TaskItem; account: number | null; onOpen: (uri: string) => void };

export function TaskPhoto({ task, account, onOpen }: Props) {
  const { colors } = useTheme();
  const { id, attachmentIv: iv, attachmentObjectId: objectId, attachmentName: name } = task;
  const isDocument = Boolean(name && !/\.(png|jpe?g|webp|gif|heic|heif)$/i.test(name));
  const initialUri = iv && !isDocument ? getCachedTaskPhotoUri(account, id, iv) : null;
  const [previewUri, setPreviewUri] = useState<string | null>(initialUri);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(false);
  const openedPhoto = useRef<string | null>(initialUri);
  const opening = useRef(false);

  useEffect(() => {
    mounted.current = true;
    if (iv && !isDocument && !openedPhoto.current) {
      loadTaskPhoto(account, id, iv, objectId)
        .then((photo) => {
          if (mounted.current) {
            openedPhoto.current = photo;
            setPreviewUri(photo);
            setFailed(false);
          }
        })
        .catch(() => {
          // Keep quiet on background preview attempt; tapping retries with visible error state.
        });
    }
    return () => { mounted.current = false; };
  }, [account, id, iv, objectId]);

  const open = async (chooseAgain = false) => {
    if (!iv || opening.current) return;
    const shareOrView = async (dataUri: string) => {
      if (!isDocument) {
        onOpen(dataUri);
        return;
      }
      if (Platform.OS === 'web' || !FileSystem.cacheDirectory) throw new Error('Document preview unavailable');
      const base64 = dataUri.includes(',') ? dataUri.slice(dataUri.indexOf(',') + 1) : dataUri;
      const safeName = (name || 'document').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
      const ext = safeName.toLowerCase().split('.').pop();
      const mimeType =
        ext === 'pdf' ? 'application/pdf'
        : ext === 'doc' ? 'application/msword'
        : ext === 'docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : ext === 'xls' ? 'application/vnd.ms-excel'
        : ext === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        : ext === 'txt' ? 'text/plain'
        : ext === 'zip' ? 'application/zip'
        : 'application/octet-stream';
      const targetUri = `${FileSystem.cacheDirectory}${iv.slice(0, 8)}_${safeName}`;
      await FileSystem.writeAsStringAsync(targetUri, base64, { encoding: FileSystem.EncodingType.Base64 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(targetUri, { mimeType, dialogTitle: name || 'Document' });
      } else {
        throw new Error('Sharing unavailable');
      }
    };
    if (!chooseAgain && openedPhoto.current) {
      await shareOrView(openedPhoto.current).catch(() => { if (mounted.current) setFailed(true); });
      return;
    }
    opening.current = true;
    setBusy(true);
    try {
      if (chooseAgain) {
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, quality: 0.9 });
        if (result.canceled || !mounted.current) return;
        await restoreLocalPhoto(account, id, iv, result.assets[0].uri);
      }
      const photo = await loadTaskPhoto(account, id, iv, objectId);
      if (mounted.current) {
        openedPhoto.current = photo;
        if (!isDocument) setPreviewUri(photo);
        setFailed(false);
        await shareOrView(photo);
      }
    } catch (err) {
      console.warn('[TaskPhoto] open failed:', err);
      if (mounted.current) setFailed(true);
    } finally {
      opening.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const hint = !iv
    ? isDocument ? 'Document unavailable' : 'Photo unavailable'
    : busy ? isDocument ? 'Opening document…' : 'Opening photo…'
    : failed ? 'Couldn’t open. Tap to retry.'
    : isDocument ? 'Tap to open document' : 'Tap to view full image';
  return (
    <View style={[styles.frame, { backgroundColor: colors.bgCard, borderColor: colors.borderDefault }]}>
      <TouchableOpacity style={styles.row} onPress={() => open()} disabled={!iv || busy} activeOpacity={0.8}
        accessibilityRole="button" accessibilityLabel={`${name || (isDocument ? 'Document' : 'Photo')}. ${hint}`} accessibilityState={{ busy, disabled: !iv || busy }}>
        <View style={[styles.icon, { backgroundColor: colors.primaryLight }]}>
          {busy ? (
            <ActivityIndicator color={colors.primary} />
          ) : !isDocument && previewUri ? (
            <Image source={{ uri: previewUri }} style={styles.thumbnail} resizeMode="cover" />
          ) : (
            <Ionicons name={isDocument ? 'document-text' : 'image'} size={24} color={colors.primary} />
          )}
        </View>
        <View style={styles.copy}>
          <Text style={[typography.bodyBold, { color: colors.textPrimary }]} numberOfLines={1}>{name || 'Photo'}</Text>
          <Text style={[typography.caption, { color: failed ? colors.textError : colors.textSecondary }]}>{hint}</Text>
        </View>
        {!!iv && <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
      </TouchableOpacity>
      {failed && !isDocument && task.isCreatedByMe && (
        <TouchableOpacity onPress={() => open(true)} disabled={busy} style={styles.action} accessibilityRole="button">
          <Text style={{ color: colors.primary }}>Choose photo again for this device</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.lg, borderWidth: 1, marginBottom: spacing.md, ...shadows.card },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  icon: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  thumbnail: { width: 48, height: 48 },
  copy: { flex: 1, gap: 2 },
  action: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
});
