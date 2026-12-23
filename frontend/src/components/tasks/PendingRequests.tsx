import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore, type ReminderRequest } from '../../store/useAppStore';
import { useTheme } from '../../theme/useTheme';
import { useAppAlert } from '../common/AppAlert';
import { Avatar } from '../common/Avatar';

export function PendingRequests({ now, markRead, formatTime }: {
  now: number; markRead: (id: string) => void; formatTime: (at: number, now: number) => string;
}) {
  const { pendingRequests, approveRequest, declineRequest, blockRequest } = useAppStore();
  const { colors } = useTheme();
  const alert = useAppAlert();
  const [menu, setMenu] = useState<string | null>(null);
  const rows = [...pendingRequests].sort((a, b) => (Date.parse(b.createdAt || b.requestedAt) || 0)
    - (Date.parse(a.createdAt || a.requestedAt) || 0));
  if (!rows.length) return null;

  function respond(request: ReminderRequest, action: 'accept' | 'decline' | 'block') {
    setMenu(null);
    const apply = () => {
      markRead('request:' + request.id);
      ({ accept: approveRequest, decline: declineRequest, block: blockRequest })[action](request.id);
    };
    if (action === 'accept') return apply();
    const block = action === 'block';
    alert({
      title: block ? 'Block sender?' : 'Decline request?',
      icon: block ? 'ban-outline' : 'close-circle-outline',
      message: block
        ? `Block reminder requests from ${request.senderName}?` : `Decline the request from ${request.senderName}?`,
      confirmLabel: block ? 'Block sender' : 'Decline', cancelLabel: 'Cancel', destructive: true, onConfirm: apply,
    });
  }

  return <View style={{ backgroundColor: colors.bgCard }}>
    <View style={styles.heading}>
      <Ionicons name="mail-unread-outline" size={16} color={colors.primary} />
      <Text accessibilityRole="header" style={[styles.bold, { color: colors.textPrimary }]}>Pending requests ({rows.length})</Text>
    </View>
    {rows.map(request => {
      const key = request.id;
      const at = Date.parse(request.createdAt || request.requestedAt);
      return <View key={key} style={[styles.row, { borderBottomColor: colors.borderLight }]}>
        <Avatar size={34} initials={request.senderInitials} />
        <View style={{ flex: 1 }}>
          <View style={styles.line}>
            <Text numberOfLines={1} style={[styles.bold, { color: colors.textPrimary }]}>{request.senderName}</Text>
            {!!at && <Text style={[styles.small, { color: colors.textSecondary }]}>{formatTime(at, now)}</Text>}
            <TouchableOpacity hitSlop={8} accessibilityRole="button" accessibilityLabel={`Options for ${request.senderName}`}
              accessibilityState={{ expanded: menu === key }} onPress={() => setMenu(menu === key ? null : key)}>
              <Ionicons name="ellipsis-horizontal" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
          <Text numberOfLines={2} style={[styles.title, { color: colors.textPrimary }]}>
            {request.senderId ? 'Wants permission to send you reminders' : request.taskTitle}
          </Text>
          {!!request.taskDueDate && <Text style={[styles.small, { color: colors.textSecondary }]}>{request.taskDueDate}</Text>}
          <View style={[styles.line, { marginTop: 7, flexWrap: 'wrap' }]}>
            <TouchableOpacity accessibilityRole="button" onPress={() => respond(request, 'accept')} style={[styles.action, { backgroundColor: colors.primary }]}>
              <Text style={[styles.label, { color: colors.primaryTextOnDark }]}>Accept</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" onPress={() => respond(request, 'decline')} style={[styles.action, { backgroundColor: colors.bgSubtle }]}>
              <Text style={[styles.label, { color: colors.textPrimary }]}>Decline</Text>
            </TouchableOpacity>
            {menu === key && <TouchableOpacity accessibilityRole="button" onPress={() => respond(request, 'block')} style={styles.action}>
              <Text style={[styles.label, { color: colors.textError }]}>Block sender</Text>
            </TouchableOpacity>}
          </View>
        </View>
      </View>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  heading: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 4, gap: 7 },
  row: { flexDirection: 'row', paddingHorizontal: 18, paddingVertical: 11, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  bold: { flex: 1, fontFamily: 'Roboto_500Medium', fontSize: 13, lineHeight: 19 },
  title: { fontSize: 13, lineHeight: 19, marginVertical: 2 },
  small: { fontSize: 11, lineHeight: 16 },
  action: { minHeight: 34, paddingHorizontal: 14, borderRadius: 9, justifyContent: 'center' },
  label: { fontSize: 12, fontFamily: 'Roboto_500Medium' },
});
