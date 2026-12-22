import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';
import { dueTimestamp, reminderDirection, reminderDueLabel, reminderGroup } from '../../utils/reminders';
import { StatusTicks, type TaskItem } from './TaskRowCard';

interface Props {
  task: TaskItem;
  phone?: string;
  now: Date;
  replyCount: number;
  onPress: () => void;
  onMarkDone: () => void;
}

export const AgendaRow = ({ task, phone, now, replyCount, onPress, onMarkDone }: Props) => {
  const { colors } = useTheme();
  const direction = reminderDirection(task, phone);
  const outgoing = direction === 'outgoing';
  const person = direction === 'personal' ? 'Personal' : outgoing ? `To ${task.assigneeName}` : `From ${task.assignerName}`;
  const group = reminderGroup(task, now);
  const pending = task.status === 'Upcoming' || task.status === 'Pending';
  const done = task.status === 'Completed';
  const canceled = task.status === 'Cancelled' || task.status === 'Declined';
  const timestamp = dueTimestamp(task);
  const time = timestamp === null ? task.dueDateText :
    new Date(timestamp).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const metadata = [person, !pending && !done && group, replyCount > 0 && `${replyCount} ${replyCount === 1 ? 'reply' : 'replies'}`].filter(Boolean).join(' · ');
  const circle = pending
    ? <View style={[styles.circle, { borderColor: colors.textMuted }]} />
    : <Ionicons name={done ? 'checkmark-circle' : canceled ? 'close-circle-outline' : 'time-outline'}
        size={22} color={done ? colors.status.Completed.text : colors.textSecondary} />;
  return (
    <View style={[styles.row, { borderBottomColor: colors.borderDefault }]}>
      {pending && !outgoing ? (
        <TouchableOpacity style={styles.check} accessibilityRole="button" accessibilityLabel={`Mark ${task.title} done`} onPress={onMarkDone}>
          {circle}
        </TouchableOpacity>
      ) : <TouchableOpacity style={styles.check} onPress={onPress} accessible={false}>{circle}</TouchableOpacity>}
      <TouchableOpacity style={styles.content} onPress={onPress} accessibilityRole="button"
        accessibilityLabel={`${task.title}. ${reminderDueLabel(task, now)}. ${metadata}. ${group}.`}>
        <View style={styles.copy}>
          <Text numberOfLines={2} style={[styles.title, { color: done || canceled ? colors.textSecondary : colors.textPrimary },
            (done || canceled) && styles.closed]}>{task.title}</Text>
          <View style={styles.meta}>
            {direction !== 'personal' && <Ionicons name="arrow-up-outline" size={16}
              style={{ transform: [{ rotate: outgoing ? '45deg' : '225deg' }] }} color={outgoing ? colors.outgoing : colors.primary} />}
            <Text numberOfLines={2} style={[styles.person, { color: colors.textSecondary }]}>{metadata}</Text>
            {task.attachmentName && <Ionicons name="attach" size={15} color={colors.textSecondary} />}
            {task.audioNoteDuration && <Ionicons name="mic-outline" size={14} color={colors.textSecondary} />}
          </View>
        </View>
        <View style={styles.trailing}>
          {!!time && <Text style={[styles.time, { color: group === 'Overdue' ? colors.textError : colors.textSecondary }]}>{time}</Text>}
          <View style={styles.meta}>
            {task.priority === 'High' && pending && <Ionicons name="flag" size={14} color={colors.priority.Medium.dot} />}
            {outgoing && task.deliveryStatus && pending && <StatusTicks status={task.deliveryStatus} />}
          </View>
        </View>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth, minHeight: 68 },
  check: { width: 44, marginLeft: -11, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 20, height: 20, borderWidth: 1.4, borderRadius: 10 },
  content: { flex: 1, flexDirection: 'row', gap: 10, paddingVertical: 12, minHeight: 68 },
  copy: { flex: 1, gap: 3 },
  title: { fontSize: 15, lineHeight: 21, letterSpacing: -0.2, fontFamily: 'PlusJakartaSans_700Bold' },
  closed: { textDecorationLine: 'line-through' },
  meta: { flexDirection: 'row', gap: 4, alignItems: 'center' },
  person: { flexShrink: 1, fontSize: 13, lineHeight: 18, fontFamily: 'Roboto_400Regular' },
  trailing: { maxWidth: '35%', alignItems: 'flex-end', gap: 5 },
  time: { fontSize: 14, lineHeight: 21, textAlign: 'right', fontFamily: 'Roboto_400Regular', fontVariant: ['tabular-nums'] },
});
