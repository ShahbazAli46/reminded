import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore, type AppScreen } from '../../store/useAppStore';
import { useTheme } from '../../theme/useTheme';

export const BottomTabBar: React.FC = () => {
  const { currentScreen, navigateTo, pendingRequests, tasks } = useAppStore();
  const { colors } = useTheme();
  const needsReview = pendingRequests.length + tasks.filter((task) => task.isCreatedByMe && task.status === 'Done, pending confirmation').length;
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
            accessibilityLabel={tab.screen === 'Activity' && needsReview > 0 ? `Activity, ${needsReview} items need your attention` : tab.label}>
            <View style={[styles.icon, { backgroundColor: active ? colors.tabActiveBg : 'transparent' }]}>
              <Ionicons name={tab.icon} size={23} color={color} />
              {tab.screen === 'Activity' && needsReview > 0 && <View style={[styles.dot, { backgroundColor: colors.textError, borderColor: colors.bottomBarBg }]} />}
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
  dot: { position: 'absolute', top: 1, right: 9, width: 8, height: 8, borderRadius: 4, borderWidth: 2 },
  label: { fontSize: 11, lineHeight: 16, marginTop: 3 },
});
