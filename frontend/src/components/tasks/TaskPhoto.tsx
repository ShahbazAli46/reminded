import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { loadTaskPhoto, restoreLocalPhoto } from '../../services/encryptedMediaService';
import { radius, shadows, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import type { TaskItem } from './TaskRowCard';

type Props = { task: TaskItem; account: number | null; onOpen: (uri: string) => void };

export function TaskPhoto({ task, account, onOpen }: Props) {
  const { colors } = useTheme();
  const { id, attachmentIv: iv, attachmentObjectId: objectId, attachmentName: name } = task;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const mounted = useRef(false);
  // The parent keys this row by account, task and attachment. Keep the decoded
  // URI only for the lifetime of this row, never in persistent task data.
  const openedPhoto = useRef<string | null>(null);
  const opening = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const open = async (chooseAgain = false) => {
    if (!iv || opening.current) return;
    if (!chooseAgain && openedPhoto.current) {
      onOpen(openedPhoto.current);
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
        setFailed(false);
        onOpen(photo);
      }
    } catch {
      if (mounted.current) setFailed(true);
    } finally {
      opening.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const hint = !iv ? 'Photo unavailable' : busy ? 'Opening photo…' : failed ? 'Couldn’t load photo. Tap to retry.' : 'Tap to view full image';
  return (
    <View style={[styles.frame, { backgroundColor: colors.bgCard, borderColor: colors.borderDefault }]}>
      <TouchableOpacity style={styles.row} onPress={() => open()} disabled={!iv || busy} activeOpacity={0.8}
        accessibilityRole="button" accessibilityLabel={`${name || 'Photo'}. ${hint}`} accessibilityState={{ busy, disabled: !iv || busy }}>
        <View style={[styles.icon, { backgroundColor: colors.primaryLight }]}>
          {busy ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="image" size={24} color={colors.primary} />}
        </View>
        <View style={styles.copy}>
          <Text style={[typography.bodyBold, { color: colors.textPrimary }]} numberOfLines={1}>{name || 'Photo'}</Text>
          <Text style={[typography.caption, { color: failed ? colors.textError : colors.textSecondary }]}>{hint}</Text>
        </View>
        {!!iv && <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />}
      </TouchableOpacity>
      {failed && task.isCreatedByMe && (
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
  icon: { width: 48, height: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, gap: 2 },
  action: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.md },
});
