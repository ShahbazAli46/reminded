import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  formatFileSize,
  getCachedChatImageUri,
  loadChatImageUri,
  openChatDocument,
  type FileAttachmentMeta,
} from '../../services/chatAttachment';
import { radius, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

interface Props {
  account: number | null;
  taskId: string;
  meta: FileAttachmentMeta;
  onOpenImage?: (uri: string) => void;
}

export const ChatAttachmentView: React.FC<Props> = ({ account, taskId, meta, onOpenImage }) => {
  const { colors } = useTheme();
  const initialUri = meta.kind === 'image' ? getCachedChatImageUri(account, taskId, meta.mediaIv) : null;
  const [imageUri, setImageUri] = useState<string | null>(initialUri);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    if (meta.kind === 'image' && !imageUri) {
      loadChatImageUri(account, taskId, meta)
        .then((uri) => {
          if (mounted.current) {
            setImageUri(uri);
            setFailed(false);
          }
        })
        .catch(() => {
          if (mounted.current) setFailed(true);
        });
    }
    return () => {
      mounted.current = false;
    };
  }, [account, taskId, meta.mediaIv]);

  const handlePress = async () => {
    if (busy) return;
    if (meta.kind === 'image') {
      if (imageUri) {
        onOpenImage?.(imageUri);
        return;
      }
      setBusy(true);
      try {
        const uri = await loadChatImageUri(account, taskId, meta);
        if (mounted.current) {
          setImageUri(uri);
          setFailed(false);
          onOpenImage?.(uri);
        }
      } catch {
        if (mounted.current) setFailed(true);
      } finally {
        if (mounted.current) setBusy(false);
      }
      return;
    }

    // Document: read strictly from local disk cache once downloaded, else download once and cache.
    setBusy(true);
    try {
      await openChatDocument(account, taskId, meta);
      if (mounted.current) setFailed(false);
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  if (meta.kind === 'image') {
    return (
      <TouchableOpacity
        onPress={handlePress}
        activeOpacity={0.9}
        accessibilityRole="button"
        accessibilityLabel={`Photo ${meta.fileName}. Tap to view full image.`}
        style={styles.imageContainer}
      >
        {imageUri ? (
          <Image source={{ uri: imageUri }} style={styles.imagePreview} resizeMode="cover" />
        ) : (
          <View style={[styles.imagePlaceholder, { backgroundColor: colors.bgSubtle }]}>
            {busy ? (
              <ActivityIndicator color={colors.primary} />
            ) : (
              <Ionicons name={failed ? 'alert-circle-outline' : 'image-outline'} size={28} color={failed ? colors.textError : colors.textMuted} />
            )}
            <Text style={[typography.caption, { color: failed ? colors.textError : colors.textMuted, marginTop: 4 }]}>
              {failed ? 'Tap to retry' : 'Loading photo…'}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  }

  const sizeLabel = formatFileSize(meta.size);
  const subLabel = busy ? 'Opening…' : failed ? 'Couldn’t open. Tap to retry.' : [sizeLabel, 'Tap to open'].filter(Boolean).join(' · ');

  return (
    <TouchableOpacity
      onPress={handlePress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`Document ${meta.fileName}. ${subLabel}`}
      style={[styles.docCard, { backgroundColor: colors.bgSubtle, borderColor: colors.borderDefault }]}
    >
      <View style={[styles.docIconBox, { backgroundColor: colors.primaryLight }]}>
        {busy ? (
          <ActivityIndicator size="small" color={colors.primary} />
        ) : (
          <Ionicons name="document-text-outline" size={22} color={colors.primary} />
        )}
      </View>
      <View style={styles.docInfo}>
        <Text numberOfLines={1} style={[typography.subtextBold, { color: colors.textPrimary }]}>
          {meta.fileName}
        </Text>
        <Text numberOfLines={1} style={[typography.caption, { color: failed ? colors.textError : colors.textSecondary }]}>
          {subLabel}
        </Text>
      </View>
      <Ionicons name="open-outline" size={16} color={colors.textMuted} />
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  imageContainer: {
    borderRadius: radius.md,
    overflow: 'hidden',
    marginBottom: spacing.xs,
  },
  imagePreview: {
    width: 210,
    height: 160,
    borderRadius: radius.md,
  },
  imagePlaceholder: {
    width: 210,
    height: 140,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    minWidth: 210,
    maxWidth: 240,
    marginBottom: spacing.xs,
  },
  docIconBox: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docInfo: {
    flex: 1,
    gap: 1,
  },
});
