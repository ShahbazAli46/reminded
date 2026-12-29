import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../store/useAppStore';
import { useTheme } from '../theme/useTheme';
import { api } from '../services/apiClient';
import { resolveAvatarUri } from '../utils/avatar';
import { useAppAlert } from '../components/common/AppAlert';
import { ModalShell } from '../components/common/ModalShell';
import { Avatar } from '../components/common/Avatar';
import { Button } from '../components/common/Button';
import { getInitials } from '../utils/initials';

interface BlockedRelation {
  id: number;
  sender_id: number;
  sender_name?: string | null;
  sender_phone?: string | null;
  sender_avatar?: string | null;
}

export const BlockConfirmationModal: React.FC = () => {
  const { showBlockModal, closeBlockModal } = useAppStore();
  const { colors, fontFamily, radius } = useTheme();
  const showAlert = useAppAlert();

  const [blocked, setBlocked] = useState<BlockedRelation[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unblockingId, setUnblockingId] = useState<number | null>(null);

  const loadBlocked = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getBlockedContacts();
      setBlocked(Array.isArray(res?.data) ? res.data : []);
    } catch {
      setError('Could not load blocked contacts. Please try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (showBlockModal) {
      loadBlocked();
    }
  }, [showBlockModal, loadBlocked]);

  const handleUnblock = async (item: BlockedRelation) => {
    const label = item.sender_name || item.sender_phone || 'this contact';
    setUnblockingId(item.sender_id);
    try {
      const res = await api.unblockContact(item.sender_id);
      if (!res?.success) {
        throw new Error('Unblock failed');
      }
      setBlocked((prev) => prev.filter((row) => row.sender_id !== item.sender_id));
    } catch {
      showAlert({
        icon: 'alert-circle-outline',
        title: 'Couldn’t unblock',
        message: `Could not unblock ${label}. Please try again.`,
      });
    } finally {
      setUnblockingId(null);
    }
  };

  return (
    <ModalShell
      visible={showBlockModal}
      onClose={closeBlockModal}
      variant="bottomSheet"
      contentStyle={styles.sheet}
    >
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.textPrimary, fontFamily: fontFamily.bold }]}>
          Blocked contacts
        </Text>
        <TouchableOpacity
          onPress={closeBlockModal}
          style={[styles.closeButton, { backgroundColor: colors.bgSubtle, borderRadius: radius.pill }]}
          accessibilityRole="button"
          accessibilityLabel="Close blocked contacts"
        >
          <Ionicons name="close" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.stateBox}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.stateText, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
            Loading blocked contacts...
          </Text>
        </View>
      ) : error ? (
        <View style={styles.stateBox}>
          <Ionicons name="alert-circle-outline" size={28} color={colors.textMuted} />
          <Text style={[styles.stateText, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
            {error}
          </Text>
          <Button title="Retry" variant="secondary" onPress={loadBlocked} style={styles.retryBtn} />
        </View>
      ) : blocked.length === 0 ? (
        <View style={styles.stateBox}>
          <View style={[styles.emptyIcon, { backgroundColor: colors.bgSubtle }]}>
            <Ionicons name="ban-outline" size={24} color={colors.textMuted} />
          </View>
          <Text style={[styles.emptyTitle, { color: colors.textPrimary, fontFamily: fontFamily.semiBold }]}>
            No blocked contacts
          </Text>
          <Text style={[styles.stateText, { color: colors.textSecondary, fontFamily: fontFamily.regular }]}>
            Blocked senders will appear here so you can manage or unblock them anytime.
          </Text>
        </View>
      ) : (
        <FlatList
          data={blocked}
          keyExtractor={(item) => String(item.sender_id)}
          style={styles.list}
          renderItem={({ item, index }) => {
            const name = item.sender_name || item.sender_phone || 'Unknown contact';
            const sub = item.sender_name ? item.sender_phone : null;
            const busy = unblockingId === item.sender_id;
            return (
              <View
                style={[
                  styles.row,
                  index > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderLight },
                ]}
              >
                <Avatar
                  initials={getInitials(name)}
                  source={(() => {
                    const uri = resolveAvatarUri(item.sender_avatar, api.getBaseOrigin());
                    return uri ? { uri } : undefined;
                  })()}
                  size={40}
                />
                <View style={styles.rowText}>
                  <Text style={[styles.rowName, { color: colors.textPrimary, fontFamily: fontFamily.medium }]} numberOfLines={1}>
                    {name}
                  </Text>
                  {sub ? (
                    <Text style={[styles.rowSub, { color: colors.textSecondary, fontFamily: fontFamily.regular }]} numberOfLines={1}>
                      {sub}
                    </Text>
                  ) : null}
                </View>
                <TouchableOpacity
                  onPress={() => handleUnblock(item)}
                  disabled={busy}
                  activeOpacity={0.75}
                  style={[
                    styles.unblockButton,
                    {
                      backgroundColor: colors.bgSubtle,
                      borderColor: colors.borderDefault,
                    },
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={`Unblock ${name}`}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Text style={[styles.unblockText, { color: colors.primary, fontFamily: fontFamily.semiBold }]}>
                      Unblock
                    </Text>
                  )}
                </TouchableOpacity>
              </View>
            );
          }}
        />
      )}
    </ModalShell>
  );
};

const styles = StyleSheet.create({
  sheet: {
    maxHeight: '75%',
    paddingBottom: 28,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  title: {
    fontSize: 18,
    lineHeight: 24,
  },
  closeButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stateBox: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 16,
  },
  emptyIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 15,
    lineHeight: 22,
    marginBottom: 4,
  },
  stateText: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 8,
  },
  retryBtn: {
    marginTop: 16,
    minWidth: 120,
  },
  list: {
    maxHeight: 340,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 12,
  },
  rowText: {
    flex: 1,
  },
  rowName: {
    fontSize: 14,
    lineHeight: 20,
  },
  rowSub: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 1,
  },
  unblockButton: {
    minWidth: 78,
    height: 34,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unblockText: {
    fontSize: 12,
    lineHeight: 16,
  },
});
