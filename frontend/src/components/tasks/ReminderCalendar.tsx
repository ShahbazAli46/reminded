import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/useTheme';
import { localDateKey, monthCalendarDays, moveCalendarDate } from '../../utils/calendar';
import type { TaskItem } from './TaskRowCard';

export type ReminderView = 'Month' | 'Day' | 'List';

interface Props {
  view: Exclude<ReminderView, 'List'>;
  date: Date;
  now: Date;
  byDate: Map<string, TaskItem[]>;
  undatedCount: number;
  showUndated: boolean;
  onDateChange: (date: Date) => void;
  onSelectDay: (date: Date) => void;
  onShowUndated: () => void;
}

export const ReminderCalendar: React.FC<Props> = ({ view, date, now, byDate, undatedCount, showUndated, onDateChange, onSelectDay, onShowUndated }) => {
  const { colors } = useTheme();
  const month = view === 'Month';
  const days = monthCalendarDays(date);
  const count = month ? days.reduce((total, day) => total + (day ? byDate.get(localDateKey(day))?.length || 0 : 0), 0)
    : showUndated ? undatedCount : byDate.get(localDateKey(date))?.length || 0;
  const label = showUndated ? 'Without a date' : month ? date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
    : date.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  return (
    <View style={styles.container}>
      <View style={styles.navigation}>
        <TouchableOpacity style={styles.arrow} onPress={() => onDateChange(moveCalendarDate(date, -1, month ? 'month' : 'day'))}
          accessibilityRole="button" accessibilityLabel={`Previous ${month ? 'month' : 'day'}`}>
          <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
        <Text accessibilityRole="header" style={[styles.dateLabel, { color: colors.textPrimary }]}>{label}</Text>
        <TouchableOpacity style={styles.arrow} onPress={() => onDateChange(moveCalendarDate(date, 1, month ? 'month' : 'day'))}
          accessibilityRole="button" accessibilityLabel={`Next ${month ? 'month' : 'day'}`}>
          <Ionicons name="chevron-forward" size={22} color={colors.textPrimary} />
        </TouchableOpacity>
      </View>
      <View style={styles.summary}>
        <Text style={[styles.caption, { color: colors.textSecondary }]}>{count} {count === 1 ? 'reminder' : 'reminders'}{month ? ' this month' : showUndated ? ' without a date' : ' this day'}</Text>
        <TouchableOpacity onPress={() => onDateChange(new Date(now))} style={styles.today} accessibilityRole="button" accessibilityLabel="Go to today">
          <Text style={[styles.actionText, { color: colors.primary }]}>Today</Text>
        </TouchableOpacity>
      </View>
      {month && <View style={[styles.calendar, { backgroundColor: colors.bgSurface, borderColor: colors.borderDefault }]}>
        <View style={styles.week}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => <View key={day} style={styles.weekday}><Text style={[styles.weekdayText, { color: colors.textSecondary }]}>{day}</Text></View>)}
        </View>
        {Array.from({ length: days.length / 7 }, (_, week) => <View key={week} style={styles.week}>
          {days.slice(week * 7, week * 7 + 7).map((day, index) => {
            if (!day) return <View key={`empty-${index}`} style={styles.emptyCell} />;
            const key = localDateKey(day);
            const today = key === localDateKey(now);
            const selected = key === localDateKey(date) && !showUndated;
            const taskCount = byDate.get(key)?.length || 0;
            return <TouchableOpacity key={key} onPress={() => onSelectDay(day)} accessibilityRole="button"
              accessibilityLabel={`${day.toLocaleDateString(undefined, { dateStyle: 'full' })}, ${taskCount} ${taskCount === 1 ? 'reminder' : 'reminders'}${today ? ', today' : ''}`}
              accessibilityState={{ selected }} style={[styles.cell, { borderColor: selected ? colors.primary : today ? colors.borderStrong : colors.bgSurface, backgroundColor: selected ? colors.primaryLight : colors.bgSurface }]}>
              <Text style={[styles.dayNumber, { color: today || selected ? colors.primary : colors.textPrimary, fontFamily: today || selected ? 'Roboto_700Bold' : 'Roboto_400Regular' }]}>{day.getDate()}</Text>
              {taskCount > 0 && <View style={[styles.badge, { backgroundColor: colors.primary }]}><Text style={[styles.count, { color: colors.primaryTextOnDark }]}>{taskCount}</Text></View>}
            </TouchableOpacity>;
          })}
        </View>)}
      </View>}
      {month && <Text style={[styles.hint, { color: colors.textSecondary }]}>Tap a date to see its reminders in time order.</Text>}
      {undatedCount > 0 && <TouchableOpacity onPress={onShowUndated} style={[styles.undated, { borderColor: showUndated ? colors.primary : colors.borderDefault, backgroundColor: showUndated ? colors.primaryLight : colors.bgSurface }]}
        accessibilityRole="button" accessibilityState={{ selected: showUndated }} accessibilityLabel={`Show ${undatedCount} reminders without a date`}>
        <Ionicons name="calendar-outline" size={18} color={colors.primary} />
        <Text style={[styles.undatedText, { color: colors.textPrimary }]}>No date · {undatedCount}</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
      </TouchableOpacity>}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { marginTop: 8, marginBottom: 12 },
  navigation: { flexDirection: 'row', alignItems: 'center' },
  arrow: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  dateLabel: { flex: 1, textAlign: 'center', fontSize: 17, lineHeight: 24, fontFamily: 'Roboto_500Medium' },
  summary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 8 },
  caption: { flex: 1, fontSize: 13, lineHeight: 20 },
  today: { minHeight: 44, paddingHorizontal: 12, justifyContent: 'center' },
  actionText: { fontSize: 14, fontFamily: 'Roboto_500Medium' },
  calendar: { borderWidth: 1, borderRadius: 14, padding: 4 },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  weekdayText: { fontSize: 11, fontFamily: 'Roboto_500Medium' },
  cell: { flex: 1, minHeight: 64, borderWidth: 1, borderRadius: 8, alignItems: 'center', paddingVertical: 8, gap: 4 },
  emptyCell: { flex: 1, minHeight: 64 },
  dayNumber: { fontSize: 15, lineHeight: 20 },
  badge: { minWidth: 20, paddingHorizontal: 4, borderRadius: 8, alignItems: 'center' },
  count: { fontSize: 11, lineHeight: 16, fontFamily: 'Roboto_500Medium' },
  hint: { fontSize: 12, lineHeight: 18, marginTop: 12, textAlign: 'center' },
  undated: { borderWidth: 1, borderRadius: 12, minHeight: 44, padding: 12, marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  undatedText: { flex: 1, fontSize: 14, fontFamily: 'Roboto_500Medium' },
});
