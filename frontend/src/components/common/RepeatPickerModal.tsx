import React from 'react';
import { Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ModalShell } from './ModalShell';
import { spacing, typography } from '../../theme/tokens';
import { useTheme } from '../../theme/useTheme';

export type RepeatPattern = 'none' | 'daily' | 'weekly' | 'monthly';

interface RepeatPickerModalProps {
  visible: boolean;
  value: RepeatPattern;
  onClose: () => void;
  onSelect: (value: RepeatPattern) => void;
}

const OPTIONS: Array<{ value: RepeatPattern; label: string; description: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { value: 'none', label: 'Doesn’t repeat', description: 'One-time reminder', icon: 'calendar-outline' },
  { value: 'daily', label: 'Every day', description: 'Repeat daily at the same time', icon: 'sunny-outline' },
  { value: 'weekly', label: 'Every week', description: 'Repeat weekly on the same day', icon: 'repeat-outline' },
  { value: 'monthly', label: 'Every month', description: 'Repeat monthly on the same date', icon: 'calendar-number-outline' },
];

export const RepeatPickerModal: React.FC<RepeatPickerModalProps> = ({
  visible,
  value,
  onClose,
  onSelect,
}) => {
  const { colors } = useTheme();

  return (
    <ModalShell visible={visible} onClose={onClose}>
      <Text style={[styles.title, { color: colors.textPrimary }]}>Repeat reminder</Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Choose how often this reminder should repeat.</Text>

      <View style={styles.options}>
        {OPTIONS.map((option) => {
          const selected = option.value === value;
          return (
            <TouchableOpacity
              key={option.value}
              onPress={() => {
                onSelect(option.value);
                onClose();
              }}
              style={[
                styles.option,
                { borderColor: selected ? colors.primary : colors.borderDefault, backgroundColor: selected ? colors.primaryLight : colors.bgCard },
              ]}
              activeOpacity={0.8}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={option.label}
            >
              <View style={[styles.iconWrap, { backgroundColor: selected ? colors.primaryTint : colors.bgSubtle }]}>
                <Ionicons name={option.icon} size={19} color={selected ? colors.primary : colors.textSecondary} />
              </View>
              <View style={styles.copy}>
                <Text style={[styles.label, { color: colors.textPrimary }]}>{option.label}</Text>
                <Text style={[styles.description, { color: colors.textSecondary }]}>{option.description}</Text>
              </View>
              <Ionicons
                name={selected ? 'checkmark-circle' : 'ellipse-outline'}
                size={22}
                color={selected ? colors.primary : colors.borderStrong}
              />
            </TouchableOpacity>
          );
        })}
      </View>
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  title: {
    ...typography.h2,
    marginBottom: 4,
  },
  subtitle: {
    ...typography.subtext,
    marginBottom: spacing.lg,
  },
  options: {
    gap: spacing.sm,
  },
  option: {
    minHeight: 68,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing.sm,
  },
  copy: {
    flex: 1,
  },
  label: {
    ...typography.bodyBold,
  },
  description: {
    ...typography.caption,
    marginTop: 2,
  },
});
