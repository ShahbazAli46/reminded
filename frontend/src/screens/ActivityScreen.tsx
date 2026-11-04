import React from 'react';
import { Platform, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';
import { BottomTabBar } from '../components/navigation/BottomTabBar';
import { Avatar } from '../components/common/Avatar';
import { TaskRowCard } from '../components/tasks/TaskRowCard';

export const ActivityScreen: React.FC = () => {
  const { tasks, pendingRequests, navigateTo, selectTask } = useAppStore();
  const { colors } = useTheme();
  const waiting = tasks.filter((task) => task.status === 'Done, pending confirmation');
  const history = tasks.filter((task) => task.status === 'Completed' || task.status === 'Cancelled' || task.status === 'Declined')
    .sort((a, b) => (Date.parse(b.completedAt || '') || 0) - (Date.parse(a.completedAt || '') || 0));
  const heading = (label: string, count: number) => <View style={styles.sectionHeader}>
    <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.textPrimary }]}>{label}</Text>
    <Text style={[styles.count, { color: colors.textSecondary }]}>{count}</Text>
  </View>;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.bgScreen }]}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.textPrimary }]}>Activity</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>Requests, confirmations, and finished reminders.</Text>
        {heading('Reminder requests', pendingRequests.length)}
        {pendingRequests.length > 0 ? pendingRequests.map((request) => (
          <TouchableOpacity key={request.id} onPress={() => navigateTo('Requests')} activeOpacity={0.75}
            accessibilityRole="button" accessibilityLabel={`Review reminder request from ${request.senderName}`}
            style={[styles.request, { backgroundColor: colors.bgCard, borderColor: colors.borderDefault }]}>
            <Avatar initials={request.senderInitials} size={40} />
            <View style={styles.requestCopy}>
              <Text style={[styles.requestName, { color: colors.textPrimary }]}>{request.senderName}</Text>
              <Text style={[styles.requestText, { color: colors.textSecondary }]}>Wants to send you reminders</Text>
              <Text numberOfLines={2} style={[styles.requestTitle, { color: colors.textPrimary }]}>{request.taskTitle}</Text>
            </View>
            <Ionicons name="chevron-forward" size={19} color={colors.primary} />
          </TouchableOpacity>
        )) : <Text style={[styles.emptySection, { color: colors.textSecondary }]}>No new requests. You're all caught up.</Text>}
        {waiting.length > 0 && <>
          {heading('Awaiting confirmation', waiting.length)}
          {waiting.map((task) => <View key={task.id}>
            <Text style={[styles.reviewHint, { color: colors.textSecondary }]}>{task.isCreatedByMe ? `${task.assigneeName} marked this done. Open it to confirm or reopen.` : `Waiting for ${task.assignerName} to confirm.`}</Text>
            <TaskRowCard task={task} onPress={() => selectTask(task.id)} />
          </View>)}
        </>}
        {history.length > 0 && <>
          {heading('Finished reminders', history.length)}
          {history.map((task) => <TaskRowCard key={task.id} task={task} onPress={() => selectTask(task.id)} />)}
        </>}
      </ScrollView>
      <BottomTabBar />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: Platform.OS === 'android' ? (StatusBar.currentHeight || 24) : 0 },
  content: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 24 },
  heading: { fontSize: 28, lineHeight: 36, fontFamily: 'Roboto_700Bold', letterSpacing: -0.5 },
  subtitle: { fontSize: 14, lineHeight: 21, marginTop: 8, marginBottom: 12 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 20, paddingBottom: 12, gap: 12 },
  sectionTitle: { fontSize: 19, lineHeight: 26, fontFamily: 'Roboto_700Bold', flex: 1 },
  count: { fontSize: 14 },
  request: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 14, borderWidth: 1, marginBottom: 12 },
  requestCopy: { flex: 1 },
  requestName: { fontSize: 15, fontFamily: 'Roboto_700Bold', lineHeight: 21 },
  requestText: { fontSize: 12, lineHeight: 18, marginTop: 2 },
  requestTitle: { fontSize: 14, lineHeight: 20, marginTop: 8 },
  emptySection: { fontSize: 14, lineHeight: 21, paddingVertical: 16 },
  reviewHint: { fontSize: 12, lineHeight: 18, marginBottom: 8 },
});
