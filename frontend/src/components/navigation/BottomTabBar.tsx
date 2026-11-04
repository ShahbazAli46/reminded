import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore, type AppScreen } from '../../store/useAppStore';
import { useTheme } from '../../theme/useTheme';

export const BottomTabBar: React.FC = () => {
  const { currentScreen, navigateTo, pendingRequests, tasks } = useAppStore();
  const { colors } = useTheme();
  const needsReview = pendingRequests.length + tasks.filter((task) => task.isCreatedByMe && task.status === 'Done, pending confirmation').length;
  const tabs: { screen: AppScreen; label: string; icon: keyof typeof Ionicons.glyphMap; activeIcon: keyof typeof Ionicons.glyphMap }[] = [
    { screen: 'TaskList', label: 'Reminders', icon: 'notifications-outline', activeIcon: 'notifications' },
    { screen: 'Activity', label: 'Activity', icon: 'time-outline', activeIcon: 'time-outline' },
    { screen: 'Profile', label: 'Profile', icon: 'person-outline', activeIcon: 'person-outline' },
  ];

  return (
    <View style={[styles.container, { backgroundColor: colors.bottomBarBg, borderTopColor: colors.bottomBarBorder }]}>
      {tabs.map((tab) => {
        const active = currentScreen === tab.screen || (tab.screen === 'Activity' && currentScreen === 'Requests');
        const color = active ? colors.primary : colors.tabInactive;
        return (
          <TouchableOpacity key={tab.screen} onPress={() => navigateTo(tab.screen)} activeOpacity={0.75}
            style={styles.tab} accessibilityRole="tab" accessibilityState={{ selected: active }}
            accessibilityLabel={tab.screen === 'Activity' && needsReview > 0 ? `Activity, ${needsReview} items need your attention` : tab.label}>
            <View style={styles.icon}>
              <Ionicons name={active ? tab.activeIcon : tab.icon} size={25} color={color} />
              {tab.screen === 'Activity' && needsReview > 0 && <View style={[styles.dot, { backgroundColor: colors.textError, borderColor: colors.bottomBarBg }]} />}
            </View>
            <Text style={[styles.label, { color, fontFamily: active ? 'Roboto_700Bold' : 'Roboto_400Regular' }]}>{tab.label}</Text>
            <View style={[styles.indicator, { backgroundColor: active ? colors.primary : 'transparent' }]} />
          </TouchableOpacity>
        );
      })}
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 },
  tab: { flex: 1, minHeight: 54, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  icon: { position: 'relative', alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: -1, right: -4, width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
  label: { fontSize: 12, lineHeight: 17, marginTop: 4 },
  indicator: { width: 32, height: 2, borderRadius: 1, marginTop: 5 },
});
