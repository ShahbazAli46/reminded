import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore, type AppScreen } from '../../store/useAppStore';
import { useTheme } from '../../theme/useTheme';
import { useActivity } from '../../services/activity';

export const BottomTabBar: React.FC = () => {
  const { currentScreen, navigateTo } = useAppStore();
  const { colors } = useTheme();
  const needsReview = useActivity().items.filter(item => item.unread).length;
  const tabs: { screen: AppScreen; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { screen: 'TaskList', label: 'Reminders', icon: 'notifications-outline' },
    { screen: 'Activity', label: 'Activity', icon: 'time-outline' },
    { screen: 'Profile', label: 'Profile', icon: 'person-outline' },
    { screen: 'About', label: 'About', icon: 'information-circle-outline' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.bottomBarBg, borderTopColor: colors.bottomBarBorder }]}>
      {tabs.map((tab) => {
        const active = currentScreen === tab.screen || (tab.screen === 'Activity' && currentScreen === 'Requests');
        const color = active ? colors.primary : colors.tabInactive;
        return (
          <TouchableOpacity key={tab.screen} onPress={() => navigateTo(tab.screen)} activeOpacity={0.75}
            style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected: active }}
            accessibilityLabel={tab.screen === 'Activity' && needsReview > 0 ? `Activity, ${needsReview} unread` : tab.label}>
            <View style={[styles.icon, { backgroundColor: active ? colors.tabActiveBg : 'transparent' }]}>
              <Ionicons name={tab.icon} size={23} color={color} />
              {tab.screen === 'Activity' && needsReview > 0 && <View style={[styles.badge, { backgroundColor: colors.unreadBadge, borderColor: colors.bottomBarBg }]}>
                <Text style={{ color: colors.primaryTextOnDark, fontSize: 10, fontFamily: 'Roboto_700Bold' }}>{needsReview > 99 ? '99+' : needsReview}</Text>
              </View>}
            </View>
            <Text style={[styles.label, { color, fontFamily: active ? 'Roboto_500Medium' : 'Roboto_400Regular' }]}>{tab.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 10, paddingTop: 6, paddingBottom: 7 },
  tab: { flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 },
  icon: { width: 48, height: 30, borderRadius: 15, position: 'relative', alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -4, right: -2, minWidth: 19, height: 19, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1.5 },
  label: { fontSize: 11, lineHeight: 16, marginTop: 3 },
});
