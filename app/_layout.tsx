import { useEffect, useRef, useState } from 'react';
import { Stack, router } from 'expo-router';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { LogBox, View, Image, StyleSheet, ActivityIndicator, Text, AppState } from 'react-native';
import { initDatabase } from '../src/services/database';
import { initSafeStorage } from '../src/utils/storage';
import {
  ensureInitialNotificationPermission,
  initNotificationChannels,
  syncReadingPlanNotification,
  scheduleDailyVotdNotification,
} from '../src/services/notificationService';
import { resyncUpcomingEventReminders } from '../src/services/calendarPlannerService';
import { syncSubscribedChurchCalendars } from '../src/services/churchCalendarSyncService';
import { useSettingsStore } from '../src/stores/settingsStore';
import { useHighlightLabelsStore } from '../src/stores/highlightLabelsStore';
import { useReaderStore } from '../src/stores/readerStore';
import { useTheme } from '../src/theme';
import { ErrorBoundary } from '../src/components/shared/ErrorBoundary';

if (!__DEV__) {
  LogBox.ignoreAllLogs();
}
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [dbInitialized, setDbInitialized] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    Outfit: require('../assets/fonts/Outfit-Regular.ttf'),
    'Outfit-Medium': require('../assets/fonts/Outfit-Medium.ttf'),
    'Outfit-SemiBold': require('../assets/fonts/Outfit-SemiBold.ttf'),
    'Outfit-Bold': require('../assets/fonts/Outfit-Bold.ttf'),
    SourceSerif4: require('../assets/fonts/SourceSerif4-Regular.ttf'),
    'SourceSerif4-SemiBold': require('../assets/fonts/SourceSerif4-SemiBold.ttf'),
  });

  const [initError, setInitError] = useState<string | null>(null);
  const { isDark } = useTheme();
  const lastHandledNotifRef = useRef<string | null>(null);
  const lastResumeSyncRef = useRef<number>(0);

  useEffect(() => {
    console.log('[RootLayout] Initializing database and storage...');
    async function init() {
      try {
        await initSafeStorage();
        useSettingsStore.getState().hydrate();
        useHighlightLabelsStore.getState().hydrate().catch(() => {});
        await useReaderStore.getState().hydrateReaderState().catch(() => {});
        await initDatabase();
        initNotificationChannels().catch(() => {});
        // Prompt once on fresh installs (Android 13+ starts undetermined/blocked)
        await ensureInitialNotificationPermission().catch(() => false);
        // Reminders are pre-scheduled a few days ahead; top them up on every launch
        syncReadingPlanNotification().catch(() => {});
        const activeVersionId = useReaderStore.getState().currentVersionId;
        const { dailyVerseTime } = useSettingsStore.getState();
        scheduleDailyVotdNotification(activeVersionId, dailyVerseTime).catch(() => {});
        resyncUpcomingEventReminders().catch(() => {});
        // Quietly keep subscribed church calendars (Google Sheets tabs) up to date when online
        syncSubscribedChurchCalendars().catch(() => {});
        lastResumeSyncRef.current = Date.now();
        console.log('[RootLayout] Database and storage initialization complete');
        setDbInitialized(true);
      } catch (e: any) {
        console.error('[RootLayout] Initialization failed:', e);
        setInitError(e?.message || 'Failed to initialize database');
        setDbInitialized(true); // Allow app to mount error view
      }
    }
    init();
  }, []);

  useEffect(() => {
    if (!dbInitialized || initError) return;

    const handleNotificationResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const reqId = response.notification.request.identifier;
      const responseKey = `${reqId}:${response.actionIdentifier}`;
      if (lastHandledNotifRef.current === responseKey) return;
      lastHandledNotifRef.current = responseKey;

      const data = response.notification.request.content.data as Record<string, any> | undefined;
      if (!data?.type) return;
      requestAnimationFrame(() => {
        try {
          if (data.type === 'votd' && data.book && data.chapter) {
            router.push({
              pathname: '/(tabs)/read/[book]/[chapter]',
              params: {
                book: String(data.book),
                chapter: String(data.chapter),
                ...(data.verse ? { verse: String(data.verse) } : {}),
              },
            });
          } else if (data.type === 'plan_reading') {
            router.navigate('/(tabs)/plans' as any);
          } else if (data.type === 'event') {
            router.navigate('/(tabs)/calendar' as any);
          }
        } catch (e) {
          console.warn('[RootLayout] Notification navigation failed:', e);
        }
      });
    };

    Notifications.getLastNotificationResponseAsync()
      .then(handleNotificationResponse)
      .catch(() => {});

    const sub = Notifications.addNotificationResponseReceivedListener(handleNotificationResponse);
    const appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        const now = Date.now();
        if (now - lastResumeSyncRef.current < 60_000) return;
        lastResumeSyncRef.current = now;
        syncReadingPlanNotification().catch(() => {});
        const activeVersionId = useReaderStore.getState().currentVersionId;
        const { dailyVerseTime } = useSettingsStore.getState();
        scheduleDailyVotdNotification(activeVersionId, dailyVerseTime).catch(() => {});
        resyncUpcomingEventReminders().catch(() => {});
        syncSubscribedChurchCalendars().catch(() => {});
      }
    });
    return () => {
      sub.remove();
      appStateSub.remove();
    };
  }, [dbInitialized, initError]);

  useEffect(() => {
    console.log('[RootLayout] Status changed:', { fontsLoaded, fontError, dbInitialized });
    if ((fontsLoaded || fontError) && dbInitialized) {
      console.log('[RootLayout] Hiding splash screen');
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError, dbInitialized]);

  if ((!fontsLoaded && !fontError) || !dbInitialized) {
    return (
      <View style={splashStyles.container}>
        <StatusBar style="light" />
        <View style={splashStyles.content}>
          <Image
            source={require('../assets/splash-icon.png')}
            style={splashStyles.logo}
            resizeMode="contain"
          />
          <Text style={splashStyles.title}>MIKTAM BIBLE</Text>
          <Text style={splashStyles.subtitle}>Scripture • Study • Concordance</Text>
          <ActivityIndicator size="small" color="#C9A55C" style={splashStyles.spinner} />
        </View>
      </View>
    );
  }

  // Every screen needs the database; mounting them after a failed init would
  // only crash on getDatabase(). Show the error instead.
  if (initError) {
    return (
      <View style={splashStyles.container}>
        <StatusBar style="light" />
        <View style={splashStyles.content}>
          <Text style={splashStyles.title}>MIKTAM BIBLE</Text>
          <Text style={splashStyles.subtitle}>The Bible database could not be opened.</Text>
          <Text style={splashStyles.errorText}>{initError}</Text>
          <Text style={splashStyles.subtitle}>Please restart the app.</Text>
        </View>
      </View>
    );
  }

  return (
    <ErrorBoundary>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="chat" options={{ presentation: 'modal' }} />
        <Stack.Screen name="recordings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="bookmarks" options={{ presentation: 'modal' }} />
        <Stack.Screen name="studies" options={{ presentation: 'modal' }} />
        <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
        <Stack.Screen name="concordance/[strongsNumber]" options={{ presentation: 'card' }} />
        <Stack.Screen name="concordance/search" options={{ presentation: 'card' }} />
      </Stack>
    </ErrorBoundary>
  );
}

const splashStyles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0F0F14',
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  logo: {
    width: 160,
    height: 160,
    marginBottom: 20,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: '#C9A55C',
    letterSpacing: 2,
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    color: '#8A8A9E',
    letterSpacing: 1,
    marginBottom: 28,
  },
  errorText: {
    fontSize: 12,
    color: '#E57373',
    textAlign: 'center',
    marginBottom: 16,
  },
  spinner: {
    marginTop: 8,
  },
});
