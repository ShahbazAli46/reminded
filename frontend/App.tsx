import 'fast-text-encoding';
import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View, useColorScheme, AppState, AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import NetInfo from '@react-native-community/netinfo';
import {
  useFonts,
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
} from '@expo-google-fonts/plus-jakarta-sans';
import {
  Roboto_400Regular,
  Roboto_500Medium,
  Roboto_700Bold,
} from '@expo-google-fonts/roboto';
import { AppAlertProvider } from './src/components/common/AppAlert';
import { AppNavigator } from './src/navigation/AppNavigator';
import { useAppStore } from './src/store/useAppStore';
import { LocalDatabase } from './src/services/localDatabase';
import { NotificationService } from './src/services/notificationService';
import { processBackgroundPush, registerBackgroundNotifications } from './src/services/backgroundNotifications';
import { cleanupTempDecryptedFiles } from './src/services/tempFileCleanup';
import { IncomingTaskToast } from './src/components/common/IncomingTaskToast';

export default function App() {
  const colorScheme = useColorScheme();
  const themePreference = useAppStore((state) => state.themePreference);
  const isDark = themePreference === 'system' ? colorScheme === 'dark' : themePreference === 'dark';

  React.useEffect(() => {
    let disposed = false;
    cleanupTempDecryptedFiles().catch(() => {});
    const ready = useAppStore.getState().initSession();
    registerBackgroundNotifications().catch((error) => console.warn('[BackgroundPush] Registration failed:', error));
    const hasSession = () => Boolean(useAppStore.getState().authToken);
    const handledResponses = new Set<string>();
    const handleResponse = async (response: Notifications.NotificationResponse) => {
      await ready;
      if (disposed || !hasSession()) return;
      const initialStore = useAppStore.getState();
      const token = initialStore.authToken;
      const userId = initialStore.currentUser?.id;
      const request = response.notification.request;
      const responseId = `${request.identifier}:${response.actionIdentifier}`;
      if (handledResponses.has(responseId) || !userId) return;
      handledResponses.add(responseId);
      const responseKey = `user:${userId}:last_notification_response_v1`;
      if (await LocalDatabase.getItem(responseKey) === responseId) return;
      if (disposed || useAppStore.getState().authToken !== token) return;
      const data = request.content.data as Record<string, any>;
      const isLocal = data?.type === 'reminder_alarm' || data?.localDisplay === true;
      // A remote tap can recover a missed push; local alerts open saved data only.
      if (!isLocal) await useAppStore.getState().syncData(true);
      if (disposed || useAppStore.getState().authToken !== token) return;
      await LocalDatabase.setItem(responseKey, responseId);
      if (disposed || useAppStore.getState().authToken !== token) return;
      const store = useAppStore.getState();
      const action = response.actionIdentifier;
      if (data?.taskId && action === 'SNOOZE_15M') {
        store.snoozeTask(data.taskId, new Date(Date.now() + 15 * 60 * 1000));
        return;
      }
      if (data?.taskId && action === 'SNOOZE_1H') {
        store.snoozeTask(data.taskId, new Date(Date.now() + 60 * 60 * 1000));
        return;
      }
      if (data?.taskId && action === 'MARK_DONE') {
        store.updateTaskStatus(data.taskId, 'Done, pending confirmation');
        return;
      }
      if (data?.taskId && store.tasks.some((task) => task.id === data.taskId)) store.selectTask(data.taskId);
      else if (['new_request', 'contact_request', 'requests'].includes(data?.type)) store.navigateTo('Activity');
      else store.navigateTo('TaskList');
    };
    ready.then(async () => {
      const response = await Notifications.getLastNotificationResponseAsync();
      if (response && !disposed) await handleResponse(response);
    }).catch(console.warn);

    const appStateSubscription = AppState.addEventListener('change', (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        ready.then(() => {
          if (disposed || !hasSession()) return;
          const store = useAppStore.getState();
          store.uploadPendingChanges().catch(() => {});
          NotificationService.reconcileDueAlarms(store.tasks).catch(() => {});
        }).catch((error) => console.warn('[App] Session refresh failed:', error));
      }
    });
    const unsubscribeNetwork = NetInfo.addEventListener((network) => {
      if (network.isConnected === null) return;
      ready.then(() => {
        if (!disposed) useAppStore.getState().setOffline(network.isConnected === false || network.isInternetReachable === false);
      }).catch((error) => console.warn('[App] Network session check failed:', error));
    });
    const unsubscribeNotifications = NotificationService.setupNotificationListeners({
      onReceived: async (notification) => {
        await ready;
        if (disposed || !hasSession()) return;
        const content = notification.request.content;
        const data = content.data as Record<string, any> | undefined;
        // Local alarms need no server fetch. Every remote notification is also a sync hint.
        if (data?.type === 'reminder_alarm' || data?.localDisplay === true) return;
        if (data?.backgroundSync === '1') {
          await processBackgroundPush(data).catch((error) => console.warn('[BackgroundPush] Sync deferred:', error));
          return;
        }
        await useAppStore.getState().syncData(true);
      },
      onResponse: (response) => { handleResponse(response).catch(console.warn); },
    });
    return () => {
      disposed = true;
      appStateSubscription.remove();
      unsubscribeNetwork();
      unsubscribeNotifications();
    };
  }, []);

  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    Roboto_400Regular,
    Roboto_500Medium,
    Roboto_700Bold,
  });

  React.useEffect(() => {
    if (fontError) console.warn('[Fonts] Failed to load custom fonts:', fontError);
  }, [fontError]);

  if (!fontsLoaded && !fontError) {
    return <View style={[styles.appContainer, { backgroundColor: isDark ? '#0B141A' : '#FFFFFF' }]} />;
  }

  return (
    <View style={[styles.appContainer, { backgroundColor: isDark ? '#0B141A' : '#FFFFFF' }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} backgroundColor="transparent" translucent />
      <AppAlertProvider>
        <AppNavigator />
        <IncomingTaskToast />
      </AppAlertProvider>
    </View>
  );
}

const styles = StyleSheet.create({
  appContainer: {
    flex: 1,
  },
});
