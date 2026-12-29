import { expect, mock, test } from 'bun:test';

const state = {
  currentScreen: 'TaskList', tasks: [], pendingRequests: [],
  themePreference: 'system',
  navigateTo: screen => { state.currentScreen = screen; },
};
mock.module('react-native', () => ({
  StyleSheet: { create: styles => styles, hairlineWidth: 1 }, Platform: { OS: 'android' },
  StatusBar: { currentHeight: 24 }, View: 'View', Text: 'Text', TouchableOpacity: 'TouchableOpacity',
  ScrollView: 'ScrollView', SafeAreaView: 'SafeAreaView', useColorScheme: () => 'light',
}));
mock.module('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
mock.module('../src/store/useAppStore', () => ({
  useAppStore: selector => (typeof selector === 'function' ? selector(state) : state),
}));
const activity = { items: [] };
mock.module('../src/services/activity', () => ({ useActivity: () => activity }));
const { BottomTabBar } = await import('../src/components/navigation/BottomTabBar');
const { AboutScreen } = await import('../src/screens/AboutScreen');
const tabs = () => BottomTabBar().props.children.map(item => item.props);

test('each tab opens its screen and only the current tab is selected', () => {
  const screens = ['TaskList', 'Activity', 'Profile'];
  expect(tabs().map(tab => tab.accessibilityLabel)).toEqual(['Reminders', 'Activity', 'Profile']);
  screens.forEach((screen, index) => {
    tabs()[index].onPress();
    expect(state.currentScreen).toBe(screen);
    expect(tabs().map(tab => tab.accessibilityState.selected)).toEqual(screens.map(item => item === screen));
  });
  // About is now pushed from Profile and does not render the bottom tab bar.
  const aboutTree = AboutScreen({});
  expect(aboutTree.props.children.at(-1).type).not.toBe(BottomTabBar);
  const backButton = aboutTree.props.children[0].props.children[0];
  backButton.props.onPress();
  expect(state.currentScreen).toBe('Profile');
});

test('requests still highlight Activity and announce items needing review', () => {
  state.currentScreen = 'Requests';
  activity.items = [{ unread: true }, { unread: true }, { unread: false }];
  expect(tabs()[1].accessibilityState.selected).toBe(true);
  expect(tabs()[1].accessibilityLabel).toContain('2 unread');
});
