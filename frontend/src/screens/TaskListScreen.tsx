import React, { useEffect, useState } from 'react';
import { AppState, Platform, SafeAreaView, ScrollView, SectionList, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';
import { TaskRowCard } from '../components/tasks/TaskRowCard';
import { PersonFilterSheet } from '../components/tasks/PersonFilterSheet';
import { FilterChip } from '../components/common/FilterChip';
import { Avatar } from '../components/common/Avatar';
import { BottomTabBar } from '../components/navigation/BottomTabBar';
import { getInitials } from '../utils/initials';
import { dueTimestamp, REMINDER_FILTERS, REMINDER_GROUPS, reminderGroup, reminderPerson } from '../utils/reminders';

export const TaskListScreen: React.FC = () => {
  const { segmentIndex, setSegmentIndex, selectedFilter, setSelectedFilter, selectedPersonKey, setSelectedPersonKey,
    tasks, contacts, chatMessages, selectTask, updateTaskStatus, navigateTo, profileName, profilePhoto, currentUser,
    pendingRequests, notificationsEnabled, toggleNotifications, syncData, isSyncing, syncError } = useAppStore();
  const { colors } = useTheme();
  const [searchQuery, setSearchQuery] = useState('');
  const [showPeople, setShowPeople] = useState(false);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') setNow(new Date()); });
    return () => { clearInterval(timer); subscription.remove(); };
  }, []);

  const segmentTasks = tasks.filter((task) => task.isCreatedByMe === (segmentIndex === 1));
  const people = [...new Map(segmentTasks.map((task) => {
    const person = reminderPerson(task, contacts);
    return [person.key, person] as const;
  })).values()].sort((a, b) => a.name.localeCompare(b.name));
  const query = searchQuery.trim().toLocaleLowerCase();
  const filteredTasks = segmentTasks.filter((task) => {
    if (selectedPersonKey && reminderPerson(task, contacts).key !== selectedPersonKey) return false;
    if (selectedFilter !== 'All' && reminderGroup(task, now) !== selectedFilter) return false;
    return !query || `${task.title} ${task.note || ''} ${task.assignerName} ${task.assigneeName} ${reminderPerson(task, contacts).name}`.toLocaleLowerCase().includes(query);
  }).sort((a, b) => (dueTimestamp(a) ?? Infinity) - (dueTimestamp(b) ?? Infinity));
  const sections = REMINDER_GROUPS.map((title) => ({ title, data: filteredTasks.filter((task) => reminderGroup(task, now) === title) }))
    .filter((section) => section.data.length > 0);
  const hasFilters = selectedFilter !== 'All' || selectedPersonKey !== null || searchQuery.length > 0;
  const clearFilters = () => { setSelectedFilter('All'); setSelectedPersonKey(null); setSearchQuery(''); };

  const listHeader = (
    <View>
      <View style={styles.titleRow}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>Your reminders</Text>
        <View style={styles.titleActions}>
          <TouchableOpacity style={styles.iconButton} onPress={() => setShowPeople(true)}
            accessibilityRole="button" accessibilityLabel="Search reminders" accessibilityState={{ expanded: showPeople }}>
            <Ionicons name="search-outline" size={23} color={colors.textSecondary} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setShowPeople(true)} style={[styles.filterButton, { borderColor: colors.borderDefault, backgroundColor: colors.bgSurface }]}
            accessibilityRole="button" accessibilityLabel="Open reminder filters" accessibilityState={{ expanded: showPeople }}>
            <Ionicons name="options-outline" size={20} color={colors.textSecondary} />
            {(selectedFilter !== 'All' || selectedPersonKey !== null) && <View style={[styles.filterDot, { backgroundColor: colors.primary }]} />}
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
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {REMINDER_FILTERS.map((filter) => {
          const count = filter === 'Overdue'
            ? tasks.filter((t) => t.status !== 'Completed' && t.status !== 'Cancelled' && t.status !== 'Declined' && t.dueAt && new Date(t.dueAt).getTime() < now.getTime()).length
            : filter === 'Today'
            ? tasks.filter((t) => {
                if (t.status === 'Completed' || t.status === 'Cancelled' || t.status === 'Declined' || !t.dueAt) return false;
                const d = new Date(t.dueAt);
                const ref = new Date(now);
                return d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth() && d.getDate() === ref.getDate();
              }).length
            : 0;
          const label = count > 0 ? `${filter} (${count})` : filter;
          return <FilterChip key={filter} label={label} selected={selectedFilter === filter} onPress={() => setSelectedFilter(filter)} />;
        })}
      </ScrollView>
      {(() => {
        const overdueCount = tasks.filter((t) => t.status !== 'Completed' && t.status !== 'Cancelled' && t.status !== 'Declined' && t.dueAt && new Date(t.dueAt).getTime() < now.getTime()).length;
        const todayCount = tasks.filter((t) => {
          if (t.status === 'Completed' || t.status === 'Cancelled' || t.status === 'Declined' || !t.dueAt) return false;
          const d = new Date(t.dueAt);
          const ref = new Date(now);
          return d.getFullYear() === ref.getFullYear() && d.getMonth() === ref.getMonth() && d.getDate() === ref.getDate();
        }).length;
        if (overdueCount === 0 && todayCount === 0) return null;
        return (
          <View style={[styles.notice, { borderColor: colors.borderDefault, backgroundColor: colors.bgSurface, justifyContent: 'space-between' }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Ionicons name={overdueCount > 0 ? 'alert-circle-outline' : 'today-outline'} size={18} color={overdueCount > 0 ? colors.textError : colors.primary} />
              <Text style={[styles.noticeText, { color: colors.textPrimary }]}>
                {overdueCount > 0 ? `${overdueCount} overdue` : ''}{overdueCount > 0 && todayCount > 0 ? ' · ' : ''}{todayCount > 0 ? `${todayCount} due today` : ''}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {overdueCount > 0 && (
                <TouchableOpacity onPress={() => setSelectedFilter('Overdue')}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textError }}>Overdue</Text>
                </TouchableOpacity>
              )}
              {todayCount > 0 && (
                <TouchableOpacity onPress={() => setSelectedFilter('Today')}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.primary }}>Today</Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        );
      })()}
      {pendingRequests.length > 0 && <TouchableOpacity style={[styles.notice, { borderColor: colors.borderDefault, backgroundColor: colors.bgSurface }]}
        onPress={() => navigateTo('Requests')} accessibilityRole="button" accessibilityLabel={`Review ${pendingRequests.length} reminder requests`}>
        <Ionicons name="person-add-outline" size={19} color={colors.primary} />
        <Text style={[styles.noticeText, { color: colors.textPrimary }]}>{pendingRequests.length === 1 ? '1 person wants' : `${pendingRequests.length} people want`} to send reminders</Text>
        <Ionicons name="chevron-forward" size={17} color={colors.textSecondary} />
      </TouchableOpacity>}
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
      {selectedFilter !== 'All' && <View style={styles.listTopSpace} />}
    </View>
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgScreen }]}>
      <View style={styles.listArea}>
        <SectionList refreshing={isSyncing} onRefresh={() => syncData(true)} sections={sections} keyExtractor={(task) => task.id} ListHeaderComponent={listHeader}
          stickySectionHeadersEnabled={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag"
          contentContainerStyle={styles.listContent}
          renderSectionHeader={({ section }) => selectedFilter === 'All' ? (
            <View style={styles.sectionHeader}>
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: section.title === 'Overdue' ? colors.textError : colors.textPrimary }]}>{section.title}</Text>
            </View>
          ) : null}
          renderItem={({ item }) => <TaskRowCard task={item} now={now} onPress={() => selectTask(item.id)}
            replyCount={(chatMessages[item.id] || []).filter((message) => message.type !== 'system').length}
            onMarkDone={() => updateTaskStatus(item.id, 'Done, pending confirmation')} />}
          ListEmptyComponent={<View style={styles.empty}>
            <View style={[styles.emptyIcon, { backgroundColor: colors.primaryLight }]}><Ionicons name={hasFilters ? 'search-outline' : 'checkbox-outline'} size={29} color={colors.primary} /></View>
            <Text style={[styles.emptyTitle, { color: colors.textPrimary }]}>{hasFilters ? 'No matching reminders' : 'A little breathing room'}</Text>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>{hasFilters ? 'Try another date or person, or clear your filters.' : segmentIndex === 0 ? 'Reminders people send you will appear here.' : 'Send your first reminder to keep things moving.'}</Text>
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
        searchQuery={searchQuery} onSearchChange={setSearchQuery} onSelect={setSelectedPersonKey} onClose={() => setShowPeople(false)} />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, marginBottom: 12, gap: 8 },
  heading: { fontSize: 22, lineHeight: 28, letterSpacing: -0.4, fontFamily: 'Roboto_500Medium', flex: 1 },
  titleActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  iconButton: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  filterButton: { width: 40, height: 40, borderWidth: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  filterDot: { position: 'absolute', top: 7, right: 7, width: 6, height: 6, borderRadius: 3 },
  profileButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  segments: { flexDirection: 'row', padding: 4, borderRadius: 14 },
  segment: { flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 10 },
  segmentText: { fontSize: 14, lineHeight: 20, fontFamily: 'Roboto_500Medium' },
  filters: { paddingVertical: 10 },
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
