import React from 'react';
import { PanResponder, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';
import { calendarDates, localDateKey, moveCalendarDate } from '../../utils/calendar';
import { reminderDirection, reminderGroup } from '../../utils/reminders';
import type { TaskItem } from './TaskRowCard';

export type ReminderView = 'Month' | 'Day' | 'List';

interface Props {
  view: Exclude<ReminderView, 'List'>;
  date: Date;
  now: Date;
  byDate: Map<string, TaskItem[]>;
  phone?: string;
  controls: React.ReactNode;
  onDateChange: (date: Date) => void;
  onToggleMonth: () => void;
}

export const ReminderCalendar: React.FC<Props> = ({ view, date, now, byDate, phone, controls, onDateChange, onToggleMonth }) => {
  const { colors } = useTheme();
  const month = view === 'Month';
  const days = calendarDates(date, month);
  const today = localDateKey(now);
  const selected = localDateKey(date);
  const count = byDate.get(selected)?.length ?? 0;
  const step = (amount: number) => onDateChange(moveCalendarDate(date, amount, month ? 'month' : 'day'));
  const swipe = PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy }) => Math.abs(dx) > 16 && Math.abs(dx) > 2 * Math.abs(dy),
    onPanResponderRelease: (_, { dx }) => {
      if (Math.abs(dx) >= 40) step(dx < 0 ? 1 : -1);
    },
  });

  return (
    <View>
      <View style={styles.navigation}>
        <Text accessibilityRole="header" style={[styles.month, { color: colors.textPrimary }]}>
          {date.toLocaleDateString(undefined, { month: 'long' })}{' '}
          <Text style={[styles.year, { color: colors.textSecondary }]}>{date.getFullYear()}</Text>
        </Text>
        <TouchableOpacity onPress={() => onDateChange(new Date(now))} style={styles.today}
          accessibilityRole="button" accessibilityLabel="Go to today">
          <Text style={[styles.action, { color: colors.primary }]}>Today</Text>
        </TouchableOpacity>
        {[-1, 1].map(amount => (
          <TouchableOpacity key={amount} style={styles.arrow} onPress={() => step(amount)}
            accessibilityRole="button" accessibilityLabel={`${amount < 0 ? 'Previous' : 'Next'} ${month ? 'month' : 'day'}`}>
            <Ionicons name={amount < 0 ? 'chevron-back' : 'chevron-forward'} size={20} color={colors.textPrimary} />
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.summary}>
        <Text style={[styles.count, { color: colors.textSecondary }]}>{count} {count === 1 ? 'reminder' : 'reminders'}</Text>
        {controls}
      </View>
      <View {...swipe.panHandlers}>
        <View style={styles.week}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(day =>
            <Text key={day} style={[styles.weekday, { color: colors.textSecondary }]}>{day}</Text>)}
        </View>
        {Array.from({ length: days.length / 7 }, (_, week) => (
          <View key={week} style={styles.week}>
            {days.slice(week * 7, week * 7 + 7).map(day => {
              const key = localDateKey(day);
              const active = key === selected;
              const outside = month && day.getMonth() !== date.getMonth();
              const tasks = byDate.get(key) || [];
              const overdue = tasks.some(task => reminderGroup(task, now) === 'Overdue');
              const accent = overdue ? colors.priority.High.text : colors.primary;
              const backgroundColor = active ? accent : overdue ? colors.priority.High.bg : 'transparent';
              const ink = active ? colors.primaryTextOnDark : overdue || key === today ? accent : outside ? colors.textMuted : colors.textPrimary;
              return (
                <TouchableOpacity key={key} onPress={() => onDateChange(day)} accessibilityRole="button"
                  accessibilityLabel={`${day.toLocaleDateString(undefined, { dateStyle: 'full' })}, ${tasks.length} ${tasks.length === 1 ? 'reminder' : 'reminders'}${key === today ? ', today' : ''}${overdue ? ', has overdue reminders' : ''}`}
                  accessibilityState={{ selected: active }} style={styles.cell}>
                  <View style={[styles.day, { backgroundColor }]}>
                    <Text style={[styles.number, { color: ink }, (active || overdue || key === today) && styles.strong]}>{day.getDate()}</Text>
                  </View>
                  <View style={styles.markers}>
                    {tasks.slice(0, 3).map(task => (
                      <View key={task.id} style={[styles.dot, { backgroundColor: reminderDirection(task, phone) === 'outgoing' ? colors.outgoing : colors.primary }]} />
                    ))}
                    {tasks.length > 3 && <Text style={[styles.more, { color: colors.textSecondary }]}>+{tasks.length - 3}</Text>}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>
      <TouchableOpacity onPress={onToggleMonth} style={styles.handleTarget}
        accessibilityRole="button" accessibilityLabel={month ? 'Collapse to week' : 'Show full month'}>
        <View style={[styles.divider, { backgroundColor: colors.borderDefault }]} />
        <View style={[styles.handle, { backgroundColor: colors.borderStrong }]} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  navigation: { flexDirection: 'row', alignItems: 'center', marginRight: -10, marginTop: 4 },
  month: { flex: 1, fontSize: 21, lineHeight: 28, letterSpacing: -0.6, fontFamily: 'PlusJakartaSans_700Bold' },
  year: { fontFamily: 'PlusJakartaSans_400Regular' },
  today: { minHeight: 44, paddingHorizontal: 9, justifyContent: 'center' },
  action: { fontFamily: 'Roboto_500Medium', fontSize: 15 },
  arrow: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  summary: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginBottom: 9 },
  count: { fontFamily: 'Roboto_400Regular', fontSize: 14, lineHeight: 20 },
  week: { flexDirection: 'row', marginHorizontal: -5 },
  weekday: { flex: 1, textAlign: 'center', fontFamily: 'Roboto_500Medium', fontSize: 13, lineHeight: 20, paddingVertical: 6 },
  cell: { flex: 1, alignItems: 'center', minHeight: 46, paddingTop: 1 },
  day: { minWidth: 33, minHeight: 33, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  number: { fontSize: 16, fontFamily: 'Roboto_400Regular', fontVariant: ['tabular-nums'] },
  strong: { fontFamily: 'Roboto_700Bold' },
  markers: { flexDirection: 'row', gap: 2.5, height: 10, alignItems: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3 },
  more: { fontSize: 9, lineHeight: 11, fontFamily: 'Roboto_500Medium', includeFontPadding: false },
  handleTarget: { height: 32, alignItems: 'center', justifyContent: 'center', gap: 5 },
  divider: { height: StyleSheet.hairlineWidth, width: '100%' },
  handle: { width: 32, height: 3, borderRadius: 2 },
});
