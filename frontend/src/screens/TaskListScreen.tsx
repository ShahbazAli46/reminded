import React, { useEffect, useState } from 'react';
import { AppState, Platform, SafeAreaView, SectionList, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';
import { AgendaRow } from '../components/tasks/AgendaRow';
import { TaskRowCard } from '../components/tasks/TaskRowCard';
import { ReminderCalendar, ReminderView } from '../components/tasks/ReminderCalendar';
import { calendarTaskGroups, localDateKey } from '../utils/calendar';
import { PersonFilterSheet } from '../components/tasks/PersonFilterSheet';
import { Avatar } from '../components/common/Avatar';
import { BottomTabBar } from '../components/navigation/BottomTabBar';
import { api } from '../services/apiClient';
import { resolveAvatarUri } from '../utils/avatar';
import { getInitials } from '../utils/initials';
import { dueTimestamp, REMINDER_SEGMENTS, REMINDER_GROUPS, reminderGroup, reminderPerson, tasksForSegment } from '../utils/reminders';

export const TaskListScreen: React.FC = () => {
  const { reminderSegment, setReminderSegment, selectedFilter, setSelectedFilter, selectedPersonKey, setSelectedPersonKey,
    tasks, contacts, chatMessages, selectTask, updateTaskStatus, navigateTo, profileName, profilePhoto, currentUser,
    pendingRequests, notificationsEnabled, toggleNotifications, syncData, isSyncing, syncError } = useAppStore();
  const { colors, isDark } = useTheme();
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

  const phone = currentUser?.phoneNumber;
  const changeView = (mode: ReminderView) => {
    setView(mode);
    setShowUndated(false);
  };
  const people = [...new Map(tasks.map((task) => {
    const person = reminderPerson(task, contacts);
    return [person.key, person] as const;
  })).values()].sort((a, b) => a.name.localeCompare(b.name));
  const query = searchQuery.trim().toLocaleLowerCase();
  const matchingTasks = tasks.filter((task) => {
    if (selectedPersonKey && reminderPerson(task, contacts).key !== selectedPersonKey) return false;
    return !query || `${task.title} ${task.note || ''} ${task.assignerName} ${task.assigneeName} ${reminderPerson(task, contacts).name}`.toLocaleLowerCase().includes(query);
  });
  const filteredTasks = matchingTasks.filter((task) => selectedFilter === 'All' || reminderGroup(task, now) === selectedFilter)
    .sort((a, b) => (dueTimestamp(a) ?? Infinity) - (dueTimestamp(b) ?? Infinity));
  const { byDate, undated } = calendarTaskGroups(filteredTasks);
  const dayTasks = byDate.get(localDateKey(calendarDate)) ?? [];
  const scope = view === 'List' ? filteredTasks : showUndated ? undated : dayTasks;
  const visibleTasks = tasksForSegment(scope, reminderSegment, phone);
  const calendarGroups = view === 'List' || showUndated || reminderSegment === 'All' ? byDate
    : new Map(Array.from(byDate, ([key, group]) => [key, tasksForSegment(group, reminderSegment, phone)] as const));
  const resultCount = visibleTasks.length;
  const sections = view === 'List'
    ? REMINDER_GROUPS.map((title) => ({ title, data: visibleTasks.filter((task) => reminderGroup(task, now) === title) }))
      .filter((section) => section.data.length > 0)
    : resultCount ? [{ title: 'Agenda', data: visibleTasks }] : [];
  const undatedCount = tasksForSegment(undated, reminderSegment, phone).length;
  const showUndatedToggle = view !== 'List' && (showUndated || undatedCount > 0);
  const isToday = localDateKey(calendarDate) === localDateKey(now);
  const dateLabel = calendarDate.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const agendaTitle = view === 'List' ? (selectedFilter === 'All' ? 'All reminders' : selectedFilter)
    : showUndated ? 'Without a date' : isToday ? 'Today' : dateLabel;
  const createReminder = () => navigateTo('CreateTask', view === 'List' || showUndated ? undefined : calendarDate);
  const changeCalendarDate = (date: Date) => { setCalendarDate(date); setShowUndated(false); };
  const hasFilters = reminderSegment !== 'All' || selectedFilter !== 'All' || selectedPersonKey !== null || !!query;
  const clearFilters = () => { setReminderSegment('All'); setSelectedFilter('All'); setSelectedPersonKey(null); setSearchQuery(''); };
  const activeFilterCount = Number(selectedFilter !== 'All') + Number(selectedPersonKey !== null) + Number(!!query);
  const openFilters = (search = false) => { setFocusSearch(search); setShowPeople(true); };

  const controls = (
    <View style={styles.calendarControls}>
      <TouchableOpacity onPress={() => openFilters()} style={[styles.filterButton, { borderColor: colors.borderDefault, backgroundColor: colors.bgSurface }]}
        accessibilityRole="button" accessibilityLabel={`Open reminder filters${activeFilterCount ? `, ${activeFilterCount} active` : ''}`} accessibilityState={{ expanded: showPeople }}>
        <Ionicons name="options-outline" size={20} color={colors.textPrimary} />
        {activeFilterCount > 0 && <View style={[styles.filterBadge, { backgroundColor: colors.primary }]}><Text style={[styles.filterBadgeText, { color: colors.primaryTextOnDark }]}>{activeFilterCount}</Text></View>}
      </TouchableOpacity>
      <View style={[styles.viewModes, { backgroundColor: colors.bgSearch }]}>
        {(['Month', 'Day', 'List'] as const).map((mode) => <TouchableOpacity key={mode}
          hitSlop={{ top: 6, bottom: 6 }}
          onPress={() => changeView(mode)} accessibilityRole="tab" accessibilityState={{ selected: view === mode }}
          style={[styles.viewMode, view === mode && [styles.selectedMode, { backgroundColor: colors.bgSurface }]]}>
          <Text style={[styles.viewModeText, { color: view === mode ? colors.primary : colors.textSecondary }]}>{mode}</Text>
        </TouchableOpacity>)}
      </View>
    </View>
  );

  const listHeader = (
    <View>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>Reminders</Text>
        <View style={styles.titleActions}>
          <TouchableOpacity style={styles.iconButton} onPress={() => openFilters(true)}
            accessibilityRole="button" accessibilityLabel="Search reminders" accessibilityState={{ expanded: showPeople }}>
            <Ionicons name="search-outline" size={24} color={colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigateTo('Profile')} style={styles.profileButton} accessibilityRole="button" accessibilityLabel="Open profile and settings">
            <Avatar
              initials={getInitials(currentUser?.name || profileName || 'Me')}
              source={(() => {
                const uri = resolveAvatarUri(profilePhoto || currentUser?.avatarUrl, api.getBaseOrigin());
                return uri ? { uri } : undefined;
              })()}
              size={34}
            />
          </TouchableOpacity>
        </View>
      </View>
      {(pendingRequests.length > 0 || showUndatedToggle) && <View style={styles.noticeRow}>
        {showUndatedToggle && <TouchableOpacity accessibilityRole="button"
          onPress={() => { setShowUndated(!showUndated); setView('Day'); }}
          accessibilityState={{ selected: showUndated }}
          style={[styles.compactNotice, { borderColor: colors.borderDefault, backgroundColor: showUndated ? colors.primaryLight : colors.bgSurface }]}>
          <Text style={[styles.compactNoticeText, { color: colors.primary }]}>No date · {undatedCount}</Text>
        </TouchableOpacity>}
        {pendingRequests.length > 0 && <TouchableOpacity style={[styles.compactNotice, { borderColor: colors.borderDefault, backgroundColor: colors.bgSurface }]}
          onPress={() => navigateTo('Activity')} accessibilityRole="button" accessibilityLabel={`Review ${pendingRequests.length} ${pendingRequests.length === 1 ? 'person who wants' : 'people who want'} to send reminders`}>
          <Text style={[styles.compactNoticeText, { color: colors.textPrimary }]}>{pendingRequests.length} {pendingRequests.length === 1 ? 'request' : 'requests'}</Text>
        </TouchableOpacity>}
      </View>}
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
      {view === 'List' || showUndated ? (
        <View style={styles.toolbar}>
          <Text style={[styles.count, { color: colors.textSecondary }]}>
            {resultCount} {resultCount === 1 ? 'reminder' : 'reminders'}
          </Text>
          {controls}
        </View>
      ) : (
        <ReminderCalendar view={view} date={calendarDate} now={now} byDate={calendarGroups} phone={phone}
          controls={controls} onDateChange={changeCalendarDate} onToggleMonth={() => changeView(view === 'Month' ? 'Day' : 'Month')} />
      )}
      <View style={styles.agendaHeader}>
        <Text accessibilityRole="header" style={[styles.agendaTitle, { color: colors.textPrimary }]}>
          {agendaTitle}
          {isToday && view !== 'List' && !showUndated && <Text style={[styles.date, { color: colors.textSecondary }]}>  {dateLabel}</Text>}
        </Text>
        <TouchableOpacity onPress={createReminder} activeOpacity={0.8} accessibilityRole="button"
          accessibilityLabel="Create a new reminder" style={styles.addTarget}>
          <View style={[styles.add, { backgroundColor: colors.primary }]}>
            <Ionicons name="add" size={24} color={colors.primaryTextOnDark} />
          </View>
        </TouchableOpacity>
      </View>
      <View style={styles.segments}>
        {REMINDER_SEGMENTS.map((segment) => {
          const selected = segment === reminderSegment;
          const count = selected ? resultCount : tasksForSegment(scope, segment, phone).length;
          return (
            <TouchableOpacity key={segment} onPress={() => setReminderSegment(segment)} activeOpacity={0.8}
              accessibilityRole="tab" accessibilityState={{ selected }}
              accessibilityLabel={`${segment}, ${count} ${count === 1 ? 'reminder' : 'reminders'}`}
              style={[styles.segment, { backgroundColor: selected ? colors.primary : colors.bgSearch }]}>
              <Text style={[styles.segmentText, { color: selected ? colors.primaryTextOnDark : colors.textSecondary }]}>
                {segment} ({count})
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: isDark ? colors.bgScreen : colors.bgSurface }]}>
      <View style={styles.fixedHeader}>
        {listHeader}
      </View>
      <View style={styles.listArea}>
        <SectionList refreshing={isSyncing} onRefresh={() => syncData(true)} sections={sections} keyExtractor={(task) => task.id}
          stickySectionHeadersEnabled={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={styles.listContent}
          renderSectionHeader={({ section }) => view === 'List' && selectedFilter === 'All' ? (
            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: section.title === 'Overdue' ? colors.textError : colors.textPrimary }]}>{section.title}</Text>
            </View>
          ) : null}
          renderItem={({ item }) => {
            const rowProps = {
              task: item, now, onPress: () => selectTask(item.id),
              replyCount: (chatMessages[item.id] || []).filter(message => message.type !== 'system').length,
              onMarkDone: () => updateTaskStatus(item.id, 'Done, pending confirmation'),
            };
            return view === 'List' ? <TaskRowCard {...rowProps} /> : <AgendaRow {...rowProps} phone={currentUser?.phoneNumber} />;
          }}
          ListEmptyComponent={<View style={styles.empty}>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              {hasFilters ? 'No matching reminders' : view === 'List' ? 'No reminders yet' : showUndated ? 'No undated reminders' : 'No reminders for this day'}
            </Text>
            {hasFilters && <TouchableOpacity onPress={clearFilters} style={styles.emptyAction} accessibilityRole="button">
              <Text style={[styles.emptyActionText, { color: colors.primary }]}>Clear filters</Text>
            </TouchableOpacity>}
          </View>} />
      </View>
      <BottomTabBar />
      <PersonFilterSheet visible={showPeople} people={people} selectedKey={selectedPersonKey}
        searchQuery={searchQuery} onSearchChange={setSearchQuery} onSelect={setSelectedPersonKey} onClose={() => setShowPeople(false)}
        focusSearch={focusSearch} selectedFilter={selectedFilter} onFilterChange={(filter) => { setSelectedFilter(filter); changeView('List'); }}
        onClearFilters={clearFilters} hasFilters={hasFilters} allReminders={view === 'List' && reminderSegment === 'All'}
        onViewAll={() => { setReminderSegment('All'); setSelectedFilter('All'); changeView('List'); setShowPeople(false); }} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, paddingTop: 10, paddingBottom: 8, gap: 8 },
  heading: { fontSize: 24, lineHeight: 30, letterSpacing: -0.4, fontFamily: 'PlusJakartaSans_700Bold', flex: 1 },
  titleActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  iconButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  filterButton: { width: 44, minHeight: 44, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  filterBadge: { position: 'absolute', top: -4, right: -4, minWidth: 18, minHeight: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  filterBadgeText: { fontSize: 11, lineHeight: 16, fontFamily: 'Roboto_500Medium' },
  profileButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  segments: { flexDirection: 'row', gap: 6, marginTop: 6, marginBottom: 8 },
  segment: { flexGrow: 1, flexShrink: 1, minHeight: 40, borderRadius: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, paddingVertical: 8 },
  segmentText: { textAlign: 'center', fontSize: 13, lineHeight: 18, fontFamily: 'Roboto_500Medium' },
  calendarControls: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 'auto' },
  viewModes: { width: 158, flexDirection: 'row', borderRadius: 10, padding: 3 },
  selectedMode: { shadowColor: '#141421', shadowOpacity: 0.10, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  toolbar: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4, marginBottom: 8 },
  count: { fontFamily: 'Roboto_400Regular', fontSize: 14, lineHeight: 20 },
  viewMode: { flex: 1, minHeight: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  viewModeText: { fontSize: 13, lineHeight: 16, fontFamily: 'Roboto_500Medium' },
  noticeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, minHeight: 44, marginBottom: 10 },
  compactNotice: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 8, minHeight: 44, borderWidth: 1, borderRadius: 12 },
  compactNoticeText: { fontSize: 13, lineHeight: 19 },
  notice: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 12, minHeight: 46, borderWidth: 1, borderRadius: 12, marginBottom: 10 },
  noticeText: { fontSize: 13, lineHeight: 19, flex: 1 },
  fixedHeader: { paddingHorizontal: 18 },
  listArea: { flex: 1 },
  listContent: { paddingHorizontal: 18, paddingBottom: 28, flexGrow: 1 },
  agendaHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  agendaTitle: { flex: 1, fontFamily: 'PlusJakartaSans_700Bold', fontSize: 20, lineHeight: 28, letterSpacing: -0.4 },
  date: { fontFamily: 'Roboto_400Regular', fontSize: 15, letterSpacing: 0 },
  addTarget: { alignItems: 'center', justifyContent: 'center', width: 44, height: 44, marginRight: -5 },
  add: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, paddingBottom: 8, gap: 12 },
  sectionTitle: { fontSize: 16, lineHeight: 22, fontFamily: 'Roboto_500Medium', flex: 1, letterSpacing: -0.1 },
  empty: { alignItems: 'center', paddingVertical: 20 },
  emptyText: { fontSize: 14, lineHeight: 21, fontFamily: 'Roboto_400Regular', textAlign: 'center' },
  emptyAction: { minHeight: 44, padding: 12, marginTop: 8, justifyContent: 'center' },
  emptyActionText: { fontSize: 14, fontFamily: 'Roboto_500Medium' },
});
