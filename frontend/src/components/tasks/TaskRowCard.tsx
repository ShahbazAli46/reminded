import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';
import { Avatar } from '../common/Avatar';
import { PriorityLevel } from '../common/PriorityTag';
import { TaskStatus } from '../common/StatusBadge';
import { reminderDueLabel, reminderGroup } from '../../utils/reminders';
import type { RepeatPattern } from '../common/RepeatPickerModal';

export interface TaskItem {
  createdAt?: string;
  updatedAt?: string;
  activityHistory?: import('../../utils/activity').TaskEvent[];
  id: string;
  title: string;
  assignerName: string;
  assignerInitials: string;
  assigneeName: string;
  assigneeInitials: string;
  assignerPhone?: string;
  assigneePhone?: string;
  isCreatedByMe: boolean;
  dueDateText: string;
  dueAt?: string;
  completedAt?: string;
  remindBefore?: string[];
  repeatPattern?: RepeatPattern;
  deliveryStatus?: 'sent' | 'delivered' | 'notified' | 'opened';
  note?: string;
  lastMessage?: string;
  lastMessageStatus?: 'sent' | 'delivered' | 'read' | 'sending' | 'failed';
  status: TaskStatus;
  priority: PriorityLevel;
  attachmentName?: string;
  attachmentObjectId?: string;
  attachmentIv?: string;
  audioNoteDuration?: string;
  audioNoteUri?: string;
  audioObjectId?: string;
  audioIv?: string;
}

interface TaskRowCardProps {
  task: TaskItem;
  onPress: () => void;
  onMarkDone?: () => void;
  replyCount?: number;
  now?: Date;
}

/**
 * 3-Tier Delivery & Reminder Ticks:
 * 1. Single tick (✓) 'sent': Created & pushed to server.
 * 2. Double ticks (✓✓) 'delivered': Ingested & saved on recipient device.
 * 3. Triple ticks (✓✓✓) 'notified': Alarm popped up on recipient phone at scheduled due time!
 */
export const StatusTicks: React.FC<{
  status?: 'sent' | 'delivered' | 'notified' | 'opened' | 'read' | 'sending' | 'failed';
  size?: number;
}> = ({ status = 'sent', size = 14 }) => {
  const { colors } = useTheme();

  if (status === 'sending') {
    return <Ionicons name="time-outline" size={size} color={colors.textMuted} />;
  }

  // 3 Ticks (✓✓✓): Notified at scheduled time or Opened
  if (status === 'notified' || status === 'opened' || status === 'read') {
    const tickColor = status === 'opened' || status === 'read' ? colors.ticks.read : colors.primary;
    return (
      <View
        style={styles.tripleTicksRow}
        accessibilityLabel="Notified at scheduled time (3 ticks)"
      >
        <Ionicons name="checkmark-done" size={size} color={tickColor} />
        <Ionicons name="checkmark" size={size} color={tickColor} style={{ marginLeft: -8 }} />
      </View>
    );
  }

  // 2 Ticks (✓✓): Delivered
  if (status === 'delivered') {
    return (
      <View accessibilityLabel="Delivered (2 ticks)">
        <Ionicons name="checkmark-done" size={size} color={colors.ticks.delivered} />
      </View>
    );
  }

  // 1 Tick (✓): Sent
  return (
    <View accessibilityLabel="Sent (1 tick)">
      <Ionicons name="checkmark" size={size} color={colors.ticks.sent} />
    </View>
  );
};

export const TaskRowCard: React.FC<TaskRowCardProps> = ({ task, onPress, onMarkDone, replyCount = 0, now }) => {
  const { colors } = useTheme();
  const group = reminderGroup(task, now);
  const overdue = group === 'Overdue';
  const closed = ['Completed', 'Cancelled', 'Declined'].includes(group);
  const personName = task.isCreatedByMe ? `To ${task.assigneeName}` : `From ${task.assignerName}`;
  const personInitials = task.isCreatedByMe ? task.assigneeInitials : task.assignerInitials;
  const canMarkDone = !task.isCreatedByMe && (task.status === 'Upcoming' || task.status === 'Pending');
  const dueColor = overdue ? colors.textError : closed ? colors.textSecondary : colors.primary;
  const deliveryLabel = task.deliveryStatus === 'opened' ? 'Seen'
    : task.deliveryStatus === 'notified' ? 'Reminder delivered'
    : task.deliveryStatus === 'delivered' ? 'Delivered' : undefined;

  return (
    <View style={[
      styles.card,
      { backgroundColor: colors.bgCard, borderColor: colors.borderDefault },
      overdue && { borderLeftWidth: 3, borderLeftColor: colors.textError },
    ]}>
      <TouchableOpacity onPress={onPress} activeOpacity={0.75} accessibilityRole="button"
        accessibilityLabel={`${task.title}. ${reminderDueLabel(task, now)}. ${personName}. ${group}.`}
        style={styles.mainContent}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, { color: colors.textPrimary }]} numberOfLines={2}>{task.title}</Text>
          {task.priority === 'High' && !closed && (
            <View accessibilityLabel="High priority" style={styles.flag}>
              <Ionicons name="flag" size={19} color={colors.priority.Medium.dot} />
            </View>
          )}
        </View>
        <View style={styles.dueRow}>
          <Ionicons name={group === 'Completed' ? 'checkmark-circle-outline' : 'time-outline'} size={18} color={dueColor} />
          <Text style={[styles.dueText, { color: dueColor }]}>{reminderDueLabel(task, now)}</Text>
        </View>
        {!['Overdue', 'Today', 'Upcoming'].includes(group) && (
          <Text style={[styles.stateText, { color: group === 'Completed' ? colors.status.Completed.text : colors.textSecondary }]}>{group}</Text>
        )}
      </TouchableOpacity>
      <View style={styles.footer}>
        <TouchableOpacity onPress={onPress} activeOpacity={0.75} style={styles.person}
          accessibilityRole="button" accessibilityLabel={`Open reminder ${personName}`}>
          <Avatar initials={personInitials} size={30} />
          <Text style={[styles.personText, { color: colors.textSecondary }]} numberOfLines={1}>{personName}</Text>
        </TouchableOpacity>
        <View style={styles.metadata}>
          {replyCount > 0 ? (
            <TouchableOpacity onPress={onPress} style={styles.replyButton} accessibilityRole="button"
              accessibilityLabel={`Open ${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`}>
              <Ionicons name="chatbubble-outline" size={17} color={colors.textSecondary} />
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>{replyCount} {replyCount === 1 ? 'reply' : 'replies'}</Text>
            </TouchableOpacity>
          ) : (task.attachmentName || task.audioNoteDuration) ? (
            <Ionicons name={task.attachmentName ? 'attach-outline' : 'mic-outline'} size={18}
              color={colors.textSecondary} accessibilityLabel={task.attachmentName ? 'Has attachment' : 'Has voice note'} />
          ) : null}
          {canMarkDone && onMarkDone && (
            <TouchableOpacity onPress={onMarkDone} style={styles.doneTarget} activeOpacity={0.7}
              accessibilityRole="button" accessibilityLabel={`Mark ${task.title} done`}>
              <View style={[styles.doneCircle, { borderColor: colors.textSecondary }]}>
                <Ionicons name="checkmark" size={20} color={colors.textSecondary} />
              </View>
            </TouchableOpacity>
          )}
          {task.isCreatedByMe && deliveryLabel && !closed && replyCount === 0 && (
            <Text style={[styles.metaText, { color: colors.textSecondary }]}>{deliveryLabel}</Text>
          )}
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, marginBottom: 8, overflow: 'hidden' },
  mainContent: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6, minHeight: 72 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { flex: 1, fontSize: 15, lineHeight: 20, fontFamily: 'Roboto_500Medium', letterSpacing: -0.1 },
  flag: { paddingTop: 2 },
  dueRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 6 },
  dueText: { fontSize: 13, lineHeight: 18, flexShrink: 1, fontFamily: 'Roboto_400Regular' },
  stateText: { fontSize: 11, lineHeight: 16, marginTop: 5, fontFamily: 'Roboto_500Medium' },
  footer: { paddingLeft: 16, paddingRight: 8, paddingBottom: 7, flexDirection: 'row', alignItems: 'center', gap: 8 },
  person: { flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 40, gap: 7 },
  personText: { fontSize: 12, fontFamily: 'Roboto_400Regular', flexShrink: 1 },
  metadata: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  replyButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 11, lineHeight: 16, flexShrink: 1 },
  doneTarget: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  doneCircle: { width: 30, height: 30, borderRadius: 15, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tripleTicksRow: { flexDirection: 'row', alignItems: 'center' },
});
