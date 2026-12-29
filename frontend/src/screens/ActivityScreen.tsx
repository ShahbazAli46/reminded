import { PendingRequests } from '../components/tasks/PendingRequests';
import React, { useEffect, useMemo, useState } from 'react';
import { AppState, Platform, SafeAreaView, SectionList, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';
import { BottomTabBar } from '../components/navigation/BottomTabBar';
import { Avatar } from '../components/common/Avatar';
import { useActivity } from '../services/activity';

type Item = ReturnType<typeof useActivity>['items'][number];
type Filter = 'All' | 'Unread' | 'Messages' | 'Updates';
const filters: Filter[] = ['All', 'Unread', 'Messages', 'Updates'];
const icons: Record<Item['kind'], keyof typeof Ionicons.glyphMap> = {
  message: 'chatbubble-outline', voice: 'mic-outline', request: 'person-add-outline',
  assigned: 'notifications-outline', confirmation: 'checkmark-circle-outline',
  created: 'add-circle-outline', completed: 'checkmark-done-outline', cancelled: 'close-outline', rescheduled: 'calendar-outline',
  reopened: 'refresh-outline', declined: 'remove-circle-outline', accepted: 'checkmark-circle-outline',
};
function description(item: Item) {
  switch (item.kind) {
    case 'message': return item.count > 1 ? `sent ${item.count} messages` : 'sent a message';
    case 'voice': return item.count > 1 ? `sent ${item.count} messages` : 'sent a voice message';
    case 'request': return 'wants to send you reminders';
    case 'assigned': return 'assigned you a reminder';
    case 'created': return 'created a reminder';
    case 'confirmation': return 'marked a reminder as done';
    case 'completed': return 'confirmed completion';
    case 'cancelled': return 'cancelled a reminder';
    case 'rescheduled': return 'changed the schedule';
    case 'reopened': return 'reopened a reminder';
    case 'declined': return 'declined a reminder';
    case 'accepted': return 'accepted a reminder';
  }
}
function scheduleLabels(previous: string, next: string) {
  const from = new Date(previous), to = new Date(next);
  const sameDay = from.toDateString() === to.toDateString();
  const format = (date: Date) => date.toLocaleString(undefined, {
    hour: 'numeric', minute: '2-digit',
    ...(!sameDay && { month: 'short', day: 'numeric' }),
    ...(from.getFullYear() !== to.getFullYear() && { year: 'numeric' }),
  });
  return [format(from), format(to)];
}

function relativeTime(at: number, now: number) {
  const minutes = Math.max(0, Math.floor((now - at) / 60000));
  if (minutes < 1) return 'Now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
  return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

export const ActivityScreen: React.FC = () => {
  const { tasks, selectTask, updateTaskStatus } = useAppStore();
  const { items, markRead, markAllRead } = useActivity();
  const { colors } = useTheme();
  const [filter, setFilter] = useState<Filter>('All');
  const [now, setNow] = useState(Date.now);
  const unread = items.filter(item => item.unread).length;
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') setNow(Date.now()); });
    return () => { clearInterval(timer); listener.remove(); };
  }, []);
  const sections = useMemo(() => {
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today); yesterday.setDate(yesterday.getDate() - 1);
    const groups: { title: string; data: Item[] }[] = [
      { title: 'Today', data: [] }, { title: 'Yesterday', data: [] }, { title: 'Earlier', data: [] },
    ];
    items.forEach(item => {
      if (item.kind === 'request') return;
      const message = item.kind === 'message' || item.kind === 'voice';
      if ((filter === 'Unread' && !item.unread) || (filter === 'Messages' && !message) || (filter === 'Updates' && message)) return;
      groups[item.at >= today.getTime() ? 0 : item.at >= yesterday.getTime() ? 1 : 2].data.push(item);
    });
    return groups.filter(group => group.data.length);
  }, [items, filter, now]);
  const open = (item: Item) => {
    markRead(item.id);
    if (item.taskId && tasks.some(task => task.id === item.taskId)) selectTask(item.taskId);
  };
  const renderItem = ({ item }: { item: Item }) => {
    const task = tasks.find(task => task.id === item.taskId);
    const canConfirm = item.kind === 'confirmation' && task?.isCreatedByMe && task.status === 'Done, pending confirmation';
    const schedule = item.previousDueAt && item.newDueAt ? scheduleLabels(item.previousDueAt, item.newDueAt) : null;
    const canOpen = !!task;
    const initials = item.name.trim().split(/\s+/).map(word => word[0]).join('').slice(0, 2).toUpperCase();
    return <View style={[styles.row, { borderBottomColor: colors.borderLight, backgroundColor: item.unread ? colors.bgCard : 'transparent' }]}>
      <TouchableOpacity onPress={() => open(item)} disabled={!canOpen} accessibilityRole={canOpen ? 'button' : undefined}
        accessibilityLabel={`${item.name} ${description(item)}. ${item.title}. ${schedule ? schedule.join(' to ') : ''} ${item.unread ? 'Unread.' : ''}`} activeOpacity={0.7} style={styles.rowMain}>
        <View style={styles.avatar}><Avatar initials={initials} size={34} />
          <View style={[styles.eventIcon, { backgroundColor: colors.bgCard, borderColor: colors.bgCard }]}>
            <Ionicons name={icons[item.kind]} size={12} color={colors.primary} />
          </View>
        </View>
        <View style={styles.copy}>
          <Text style={[styles.summary, { color: colors.textPrimary }]} numberOfLines={2}>
            <Text style={styles.name}>{item.name}</Text>{' '}{description(item)}
          </Text>
          {!!item.title && <Text numberOfLines={1} style={[styles.taskTitle, { color: colors.textSecondary }]}>{item.title}</Text>}
          {schedule && <Text style={[styles.taskTitle, { color: colors.textSecondary }]}>
            <Text style={{ textDecorationLine: 'line-through' }}>{schedule[0]}</Text>
            {' → '}<Text style={{ color: colors.primary }}>{schedule[1]}</Text>
          </Text>}
        </View>
        <View style={styles.trailing}>
          <Text style={[styles.time, { color: item.unread ? colors.primary : colors.textSecondary }]}>{relativeTime(item.at, now)}</Text>
          {item.unread && <View style={[styles.unreadDot, { backgroundColor: colors.primary }]} />}
        </View>
      </TouchableOpacity>
      {canConfirm && <View style={styles.actions}>
        {canConfirm && <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Confirm completion of ${item.title}`}
          onPress={() => { updateTaskStatus(task!.id, 'Completed'); markRead(item.id); }} style={[styles.action, { backgroundColor: colors.primaryLight }]}>
          <Ionicons name="checkmark" size={14} color={colors.primaryDark} />
          <Text style={[styles.actionLabel, { color: colors.primaryDark }]}>Confirm completion</Text>
        </TouchableOpacity>}
      </View>}
    </View>;
  };

  return <SafeAreaView style={[styles.container, { backgroundColor: colors.bgScreen }]}>
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>Activity</Text>
        {unread > 0 && <View style={[styles.unreadCount, { backgroundColor: colors.primaryLight }]}>
          <Text style={[styles.count, { color: colors.primaryDark }]}>{unread > 99 ? '99+' : unread}</Text>
        </View>}
        <View style={styles.spacer} />
        <TouchableOpacity onPress={() => markAllRead()} disabled={!unread} accessibilityRole="button"
          accessibilityLabel="Mark all activity as read" style={styles.markRead}>
          <Ionicons name="checkmark-done-outline" size={18} color={unread ? colors.primary : colors.textMuted} />
          <Text style={[styles.markReadText, { color: unread ? colors.primary : colors.textMuted }]}>Mark all read</Text>
        </TouchableOpacity>
      </View>
    </View>
    <View style={[styles.filters, { borderBottomColor: colors.borderLight }]}>
      {filters.map(value => <TouchableOpacity key={value} accessibilityRole="tab" accessibilityState={{ selected: filter === value }}
        onPress={() => setFilter(value)} activeOpacity={0.7} style={[styles.filter, { backgroundColor: filter === value ? colors.primaryLight : 'transparent' }]}>
        <Text style={[styles.filterText, { color: filter === value ? colors.primaryDark : colors.textSecondary }]}>{value}</Text>
      </TouchableOpacity>)}
    </View>
    <SectionList sections={sections} keyExtractor={item => item.id} renderItem={renderItem} stickySectionHeadersEnabled={false}
      showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}
      ListHeaderComponent={<PendingRequests now={now} markRead={markRead} formatTime={relativeTime} />}
      renderSectionHeader={({ section }) => <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textSecondary }]}>{section.title}</Text>}
      ListEmptyComponent={<View style={styles.empty}>
        <View style={[styles.emptyIcon, { backgroundColor: colors.primaryLight }]}>
          <Ionicons name={filter === 'Unread' ? 'checkmark-done-outline' : 'time-outline'} size={26} color={colors.primary} />
        </View>
        <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>{filter === 'Unread' ? 'No unread timeline updates' : filter === 'Messages' ? 'No messages yet' : 'No other updates'}</Text>
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{filter === 'Unread' ? 'New activity will appear here.' : 'Replies and reminder updates will appear here.'}</Text>
      </View>} />
    <BottomTabBar />
  </SafeAreaView>;
};

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0 },
  header: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 8 },
  heading: { fontSize: 24, lineHeight: 30, fontFamily: 'PlusJakartaSans_700Bold', letterSpacing: -0.4 },
  unreadCount: { borderRadius: 10, minWidth: 23, alignItems: 'center', paddingHorizontal: 6, paddingVertical: 2 },
  count: { fontSize: 11, lineHeight: 16, fontFamily: 'Roboto_500Medium' },
  spacer: { flex: 1 },
  markRead: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingLeft: 8 },
  markReadText: { fontSize: 12, fontFamily: 'Roboto_500Medium' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, paddingHorizontal: 14, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  filter: { paddingHorizontal: 10, paddingVertical: 9, borderRadius: 18, minHeight: 36, justifyContent: 'center' },
  filterText: { fontSize: 12, lineHeight: 16, fontFamily: 'Roboto_500Medium' },
  content: { paddingBottom: 24 },
  sectionTitle: { fontSize: 11, lineHeight: 16, fontFamily: 'Roboto_500Medium', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8, letterSpacing: 0.3 },
  row: { borderBottomWidth: StyleSheet.hairlineWidth },
  rowMain: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 20, paddingVertical: 14, gap: 12 },
  avatar: { paddingTop: 1, position: 'relative' },
  eventIcon: { width: 19, height: 19, borderRadius: 10, borderWidth: 2, alignItems: 'center', justifyContent: 'center', position: 'absolute', bottom: -4, right: -5 },
  copy: { flex: 1, gap: 4 },
  summary: { fontSize: 13, lineHeight: 19, fontFamily: 'Roboto_400Regular' },
  name: { fontFamily: 'Roboto_500Medium' },
  taskTitle: { fontSize: 12, lineHeight: 17 },
  trailing: { alignItems: 'flex-end', gap: 10, minWidth: 32, paddingTop: 2 },
  time: { fontSize: 10, lineHeight: 14 },
  unreadDot: { width: 6, height: 6, borderRadius: 3, marginRight: 2 },
  actions: { flexDirection: 'row', gap: 8, paddingLeft: 66, paddingRight: 20, paddingBottom: 12 },
  action: { minHeight: 36, paddingHorizontal: 12, borderRadius: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  actionLabel: { fontSize: 11, lineHeight: 16, fontFamily: 'Roboto_500Medium' },
  empty: { paddingTop: 50, alignItems: 'center', paddingHorizontal: 44, paddingBottom: 70 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', marginBottom: 14 },
  emptyTitle: { fontSize: 15, lineHeight: 22, fontFamily: 'Roboto_500Medium', textAlign: 'center' },
  emptyText: { fontSize: 12, lineHeight: 19, textAlign: 'center', marginTop: 5, maxWidth: 245 },
});
