import React, { useEffect, useState } from 'react';
import { AppState, Platform, SafeAreaView, SectionList, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';
import { TaskRowCard } from '../components/tasks/TaskRowCard';
import { ReminderCalendar, ReminderView } from '../components/tasks/ReminderCalendar';
import { calendarTaskGroups, localDateKey } from '../utils/calendar';
import { PersonFilterSheet } from '../components/tasks/PersonFilterSheet';
import { Avatar } from '../components/common/Avatar';
import { BottomTabBar } from '../components/navigation/BottomTabBar';
import { getInitials } from '../utils/initials';
import { dueTimestamp, REMINDER_GROUPS, reminderGroup, reminderPerson } from '../utils/reminders';

export const TaskListScreen: React.FC = () => {
  const { segmentIndex, setSegmentIndex, selectedFilter, setSelectedFilter, selectedPersonKey, setSelectedPersonKey,
    tasks, contacts, chatMessages, selectTask, updateTaskStatus, navigateTo, profileName, profilePhoto, currentUser,
    pendingRequests, notificationsEnabled, toggleNotifications, syncData, isSyncing, syncError } = useAppStore();
  const { colors } = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [showPeople, setShowPeople] = useState(false);
  const [focusSearch, setFocusSearch] = useState(false);
  const [view, setView] = useState<ReminderView>('Month');
  const [calendarDate, setCalendarDate] = useState(() => new Date());
  const [showUndated, setShowUndated] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') setNow(new Date()); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);

  useEffect(() => {
    if (selectedFilter === 'Today') {
      setSelectedFilter('All'); setCalendarDate(new Date()); setView('Day');
    }
  }, [selectedFilter, setSelectedFilter]);

  const normalizePhoneDigits = (value?: string) => {
    const digits = (value || '').replace(/\D/g, '');
    return digits.length > 10 ? digits.slice(-10) : digits;
  };
  const myPhone = normalizePhoneDigits(currentUser?.phoneNumber);
  const isAssignedToMe = (task: typeof tasks[number]) => {
    if (!task.isCreatedByMe) return true;
    const assignee = normalizePhoneDigits(task.assigneePhone);
    return Boolean(myPhone && assignee && myPhone === assignee);
  };
  const segmentTasks = tasks.filter((task) =>
    segmentIndex === 0 ? isAssignedToMe(task) : task.isCreatedByMe
  );
  const people = [...new Map(segmentTasks.map((task) => {
    const person = reminderPerson(task, contacts);
    return [person.key, person] as const;
  })).values()].sort((a, b) => a.name.localeCompare(b.name));
  const query = searchQuery.trim().toLocaleLowerCase();
  const matchingTasks = segmentTasks.filter((task) => {
    if (selectedPersonKey && reminderPerson(task, contacts).key !== selectedPersonKey) return false;
    return !query || `${task.title} ${task.note || ''} ${task.assignerName} ${task.assigneeName} ${reminderPerson(task, contacts).name}`.toLocaleLowerCase().includes(query);
  });
  const overdueCount = matchingTasks.filter((task) => reminderGroup(task, now) === 'Overdue').length;
  const filteredTasks = matchingTasks.filter((task) => selectedFilter === 'All' || reminderGroup(task, now) === selectedFilter)
    .sort((a, b) => (dueTimestamp(a) ?? Infinity) - (dueTimestamp(b) ?? Infinity));
  const listSections = REMINDER_GROUPS.map((title) => ({ title, data: filteredTasks.filter((task) => reminderGroup(task, now) === title) }))
    .filter((section) => section.data.length > 0);
  const { byDate, undated } = calendarTaskGroups(filteredTasks);
  const dayTasks = showUndated ? undated : byDate.get(localDateKey(calendarDate)) || [];
  const daySections = showUndated ? [{ title: 'Without a date', data: dayTasks }]
    : [...new Set(dayTasks.map((task) => new Date(dueTimestamp(task)!).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })))].map((time) => ({
      title: time, data: dayTasks.filter((task) => new Date(dueTimestamp(task)!).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) === time),
    }));
  const sections = view === 'List' ? listSections : view === 'Day' ? daySections : [];
  const changeCalendarDate = (date: Date) => { setCalendarDate(date); setShowUndated(false); };
  const hasFilters = selectedFilter !== 'All' || selectedPersonKey !== null || !!query;
  const clearFilters = () => { setSelectedFilter('All'); setSelectedPersonKey(null); setSearchQuery(''); };
  const activeFilterCount = Number(selectedFilter !== 'All') + Number(selectedPersonKey !== null) + Number(!!query);
  const showOverdue = overdueCount > 0 && !(view === 'List' && selectedFilter === 'Overdue');
  const openFilters = (search = false) => { setFocusSearch(search); setShowPeople(true); };

  const listHeader = (
    <View>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>Your reminders</Text>
        <View style={styles.titleActions}>
          <TouchableOpacity style={styles.iconButton} onPress={() => openFilters(true)}
            accessibilityRole="button" accessibilityLabel="Search reminders" accessibilityState={{ expanded: showPeople }}>
            <Ionicons name="search-outline" size={23} color={colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => openFilters()} style={[styles.filterButton, { borderColor: colors.borderDefault, backgroundColor: colors.bgSurface }]}
            accessibilityRole="button" accessibilityLabel={`Open reminder filters${activeFilterCount ? `, ${activeFilterCount} active` : ''}`} accessibilityState={{ expanded: showPeople }}>
            <Ionicons name="options-outline" size={20} color={colors.textSecondary} />
            {activeFilterCount > 0 && <View style={[styles.filterBadge, { backgroundColor: colors.primary }]}><Text style={[styles.filterBadgeText, { color: colors.primaryTextOnDark }]}>{activeFilterCount}</Text></View>}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigateTo('Profile')} style={styles.profileButton} accessibilityRole="button" accessibilityLabel="Open profile and settings">
            <Avatar initials={getInitials(currentUser?.name || profileName || 'Me')} source={profilePhoto ? { uri: profilePhoto } : currentUser?.avatarUrl ? { uri: currentUser.avatarUrl } : undefined} size={32} />
          </TouchableOpacity>
        </View>
      </View>
      <View style={[styles.segments, { backgroundColor: colors.bgSearch }]}>
        {['For me', 'From me'].map((label, index) => (
          <TouchableOpacity key={label} onPress={() => setSegmentIndex(index)} activeOpacity={0.8}
            accessibilityRole="tab" accessibilityState={{ selected: segmentIndex === index }}
            style={[styles.segment, segmentIndex === index && { backgroundColor: colors.bgSurface }]}>
            <Text style={[styles.segmentText, { color: segmentIndex === index ? colors.primary : colors.textSecondary }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <View style={styles.noticeRow}>
      {showOverdue && <TouchableOpacity
        onPress={() => { setSelectedFilter('Overdue'); setView('List'); setShowUndated(false); }}
        style={[styles.compactNotice, { borderColor: colors.borderDefault, backgroundColor: colors.bgSurface }]}
        accessibilityRole="button" accessibilityLabel={`Show ${overdueCount} overdue reminders`}>
        <Text style={[styles.compactNoticeText, { color: colors.textError }]}>{overdueCount} due</Text>
      </TouchableOpacity>}
      {pendingRequests.length > 0 && <TouchableOpacity style={[styles.compactNotice, { borderColor: colors.borderDefault, backgroundColor: colors.bgSurface }]}
        onPress={() => navigateTo('Requests')} accessibilityRole="button" accessibilityLabel={`Review ${pendingRequests.length} ${pendingRequests.length === 1 ? 'person who wants' : 'people who want'} to send reminders`}>
        <Text style={[styles.compactNoticeText, { color: colors.textPrimary }]}>{pendingRequests.length} {pendingRequests.length === 1 ? 'request' : 'requests'}</Text>
      </TouchableOpacity>}
      <View style={[styles.viewModes, { borderColor: colors.borderDefault }]}>
        {(['Month', 'Day', 'List'] as const).map((mode) => <TouchableOpacity key={mode}
          hitSlop={{ top: 6, bottom: 6 }}
          onPress={() => { setView(mode); setShowUndated(false); }} accessibilityRole="tab" accessibilityState={{ selected: view === mode }}
          style={[styles.viewMode, view === mode && { backgroundColor: colors.primaryLight }]}>
          <Text style={[styles.viewModeText, { color: view === mode ? colors.primary : colors.textSecondary }]}>{mode}</Text>
        </TouchableOpacity>)}
      </View>
      </View>
      {syncError && <TouchableOpacity style={[styles.notice, { borderColor: colors.borderDefault }]}
        onPress={() => syncData(true)} accessibilityRole="button" accessibilityLabel="Retry refresh">
        <Ionicons name="cloud-offline-outline" size={18} color={colors.textSecondary} />
        <Text style={[styles.noticeText, { color: colors.textSecondary }]}>{syncError}</Text>
      </TouchableOpacity>}
      {!notificationsEnabled && <TouchableOpacity style={[styles.notice, { borderColor: colors.borderDefault }]}
        onPress={toggleNotifications} accessibilityRole="button" accessibilityLabel="Turn on reminder notifications">
        <Ionicons name="notifications-off-outline" size={18} color={colors.textSecondary} />
        <Text style={[styles.noticeText, { color: colors.textSecondary }]}>Notifications are off. Turn them on</Text>
        <Ionicons name="chevron-forward" size={17} color={colors.textSecondary} />
      </TouchableOpacity>}
      {view === 'List' && <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary, marginTop: 12, marginBottom: 8 }]}>{selectedFilter === 'All' ? 'All reminders' : `${selectedFilter} reminders`}</Text>}
      {view !== 'List' && <>
        <ReminderCalendar view={view} date={calendarDate} now={now} byDate={byDate} undatedCount={undated.length} showUndated={showUndated}
          onDateChange={changeCalendarDate} onSelectDay={(date) => { changeCalendarDate(date); setView('Day'); }}
          onShowUndated={() => { setView('Day'); setShowUndated(true); }} />
      </>}
      {view === 'List' && selectedFilter !== 'All' && <View style={styles.listTopSpace} />}
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgScreen }]}>
      <View style={styles.listArea}>
        <SectionList refreshing={isSyncing} onRefresh={() => syncData(true)} sections={sections} keyExtractor={(task) => task.id} ListHeaderComponent={listHeader}
          stickySectionHeadersEnabled={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={styles.listContent}
          renderSectionHeader={({ section }) => view === 'Day' || (view === 'List' && selectedFilter === 'All') ? (
            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: section.title === 'Overdue' ? colors.textError : colors.textPrimary }]}>{section.title}</Text>
            </View>
          ) : null}
          renderItem={({ item }) => <TaskRowCard task={item} now={now} onPress={() => selectTask(item.id)}
            replyCount={(chatMessages[item.id] || []).filter((message) => message.type !== 'system').length}
            onMarkDone={() => updateTaskStatus(item.id, 'Done, pending confirmation')} />}
          ListEmptyComponent={view === 'Month' ? null : <View style={styles.empty}>
            <View style={[styles.emptyIcon, { backgroundColor: colors.primaryLight }]}><Ionicons name={hasFilters ? 'search-outline' : 'checkbox-outline'} size={29} color={colors.primary} /></View>
            <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>{view === 'Day' ? showUndated ? 'No reminders without a date' : 'No reminders for this day' : hasFilters ? 'No matching reminders' : 'A little breathing room'}</Text>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{hasFilters ? 'Try another date or person, or clear your filters.' : view === 'Day' ? 'Choose another date or create a reminder.' : segmentIndex === 0 ? 'Reminders people send you will appear here.' : 'Send your first reminder to keep things moving.'}</Text>
            <TouchableOpacity onPress={hasFilters ? clearFilters : () => navigateTo('CreateTask')} style={styles.emptyAction} accessibilityRole="button">
              <Text style={[styles.emptyActionText, { color: colors.primary }]}>{hasFilters ? 'Clear filters' : 'Create a reminder'}</Text>
            </TouchableOpacity>
          </View>} />
        <TouchableOpacity onPress={() => navigateTo('CreateTask')} activeOpacity={0.85}
          accessibilityRole="button" accessibilityLabel="Create a new reminder" style={[styles.fab, { backgroundColor: colors.primary }]}>
          <Ionicons name="add" size={24} color={colors.primaryTextOnDark} />
        </TouchableOpacity>
      </View>
      <BottomTabBar />
      <PersonFilterSheet visible={showPeople} people={people} selectedKey={selectedPersonKey}
        searchQuery={searchQuery} onSearchChange={setSearchQuery} onSelect={setSelectedPersonKey} onClose={() => setShowPeople(false)}
        focusSearch={focusSearch} selectedFilter={selectedFilter} onFilterChange={(filter) => { setSelectedFilter(filter); setView('List'); setShowUndated(false); }}
        onClearFilters={clearFilters} hasFilters={hasFilters} allReminders={view === 'List'}
        onViewAll={() => { setSelectedFilter('All'); setView('List'); setShowUndated(false); setShowPeople(false); }} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, marginBottom: 12, gap: 8 },
  heading: { fontSize: 22, lineHeight: 28, letterSpacing: -0.4, fontFamily: 'Roboto_500Medium', flex: 1 },
  titleActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  iconButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  filterButton: { width: 44, minHeight: 44, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  filterBadge: { position: 'absolute', top: -4, right: -4, minWidth: 18, minHeight: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  filterBadgeText: { fontSize: 11, lineHeight: 16, fontFamily: 'Roboto_500Medium' },
  profileButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  segments: { flexDirection: 'row', padding: 4, borderRadius: 14, marginBottom: 12 },
  segment: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 10 },
  segmentText: { fontSize: 14, lineHeight: 20, fontFamily: 'Roboto_500Medium' },
  viewModes: { flex: 1, maxWidth: 160, marginLeft: 'auto', flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: 2 },
  viewMode: { flex: 1, minHeight: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  viewModeText: { fontSize: 12, lineHeight: 16, fontFamily: 'Roboto_500Medium' },
  noticeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, marginBottom: 10 },
  compactNotice: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8, minHeight: 44, borderWidth: 1, borderRadius: 12 },
  compactNoticeText: { fontSize: 13, lineHeight: 19 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12, minHeight: 46, borderWidth: 1, borderRadius: 12, marginBottom: 10 },
  noticeText: { fontSize: 13, lineHeight: 19, flex: 1 },
  listArea: { flex: 1 },
  listContent: { paddingHorizontal: 20, paddingBottom: 100, flexGrow: 1 },
  listTopSpace: { height: 8 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, paddingBottom: 8, gap: 12 },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontFamily: 'Roboto_500Medium', flex: 1, letterSpacing: -0.1 },
  fab: { position: 'absolute', bottom: 18, right: 20, width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', elevation: 4, shadowColor: '#274A73', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.18, shadowRadius: 8 },
  empty: { alignItems: 'center', paddingVertical: 40, paddingHorizontal: 20 },
  emptyIcon: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  emptyTitle: { fontSize: 18, lineHeight: 24, fontFamily: 'Roboto_700Bold', textAlign: 'center' },
  emptyText: { fontSize: 14, lineHeight: 21, marginTop: 8, textAlign: 'center' },
  emptyAction: { minHeight: 44, padding: 12, marginTop: 8, justifyContent: 'center' },
  emptyActionText: { fontSize: 14, fontFamily: 'Roboto_500Medium' },
});
