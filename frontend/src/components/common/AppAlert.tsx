import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { radius, shadows, spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';
import { Button } from './Button';

interface AlertOptions {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  confirmLabel?: string;
  onConfirm?: () => void;
  cancelLabel?: string;
  onCancel?: () => void;
  destructive?: boolean;
}

const AlertContext = createContext<((options: AlertOptions) => void) | null>(null);

export function useAppAlert() {
  const showAlert = useContext(AlertContext);
  if (!showAlert) throw new Error('useAppAlert requires AppAlertProvider');
  return showAlert;
}

export function AppAlertProvider({ children }: React.PropsWithChildren) {
  const [queue, setQueue] = useState<Array<{ id: number; options: AlertOptions }>>([]);
  const nextId = useRef(0);
  const showAlert = useCallback((options: AlertOptions) => {
    Keyboard.dismiss();
    const entry = { id: nextId.current++, options };
    setQueue(current => [...current, entry]);
  }, []);
  const current = queue[0];
  return (
    <AlertContext.Provider value={showAlert}>
      {children}
      {current && (
        <AppAlert key={current.id} {...current.options} onClose={() => setQueue(entries => entries.slice(1))} />
      )}
    </AlertContext.Provider>
  );
}

export function AppAlert({
  icon, title, message, confirmLabel = 'Got it', onConfirm, cancelLabel, onCancel, destructive, onClose,
}: AlertOptions & { onClose: () => void }) {
  const { colors } = useTheme();
  const [visible, setVisible] = useState(true);
  const choice = useRef<'confirm' | 'cancel' | null>(null);
  const finish = () => {
    const callback = choice.current === 'confirm' ? onConfirm : onCancel;
    onClose();
    callback?.();
  };
  const dismiss = (action: 'confirm' | 'cancel') => {
    if (choice.current) return;
    choice.current = action;
    // On iOS a follow-up picker can only open once the dialog has dismissed.
    if (Platform.OS === 'ios') setVisible(false);
    else finish();
  };
  const cancel = () => dismiss('cancel');

  return (
    <Modal transparent visible={visible} animationType="fade" statusBarTranslucent
      onRequestClose={cancel} onDismiss={Platform.OS === 'ios' ? finish : undefined}>
      <View style={styles.overlay} accessibilityViewIsModal>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={cancel} />
        <View style={[styles.card, { backgroundColor: colors.bgSurface }]}>
          <ScrollView bounces={false} contentContainerStyle={styles.content}>
            <View style={[styles.icon, { backgroundColor: destructive ? colors.priority.High.bg : colors.primaryLight }]}>
              <Ionicons accessible={false} name={icon} size={32} color={destructive ? colors.priority.High.text : colors.primary} />
            </View>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.textPrimary }]}>{title}</Text>
            <Text accessibilityRole="alert" style={[styles.message, { color: colors.textSecondary }]}>{message}</Text>
            <Button title={confirmLabel} variant={destructive ? 'danger' : 'primary'}
              onPress={() => dismiss('confirm')} style={styles.button} />
            {cancelLabel && <Button title={cancelLabel} variant="secondary" onPress={cancel} style={styles.cancel} />}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0, 0, 0, 0.6)' },
  card: { width: '88%', maxWidth: 380, maxHeight: '85%', borderRadius: radius.xl, ...shadows.modal },
  content: { alignItems: 'center', padding: spacing.xxl },
  icon: { width: 64, height: 64, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg },
  title: { ...typography.h2, textAlign: 'center' },
  message: { ...typography.body, textAlign: 'center', marginTop: spacing.sm, marginBottom: spacing.xxl },
  button: { width: '100%' },
  cancel: { width: '100%', marginTop: spacing.sm },
});
