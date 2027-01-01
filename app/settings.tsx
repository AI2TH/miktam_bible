import React, { useEffect, useState } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Alert,
  Linking,
  Share,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useTheme } from '../src/theme';
import { Header } from '../src/components/shared/Header';
import { Card } from '../src/components/ui/Card';
import { Text } from '../src/components/ui/Text';
import { Button } from '../src/components/ui/Button';
import { useSettingsStore } from '../src/stores/settingsStore';
import { useReaderStore } from '../src/stores/readerStore';
import { useHighlightLabelsStore } from '../src/stores/highlightLabelsStore';
import { getAllNotes } from '../src/services/noteService';
import { getAllBookmarks } from '../src/services/bookmarkService';
import { getDatabase, isDatabaseInitialized } from '../src/services/database';
import { getChurchCalendarSubscriptions } from '../src/services/churchCalendarSyncService';
import {
  requestNotificationPermissions,
  scheduleDailyVotdNotification,
  syncReadingPlanNotification,
} from '../src/services/notificationService';
import { resyncUpcomingEventReminders } from '../src/services/calendarPlannerService';
import { formatTo12Hour } from '../src/components/calendar/ReadingPlanSection';
import { guarded } from '../src/utils/reportError';

export default function SettingsScreen() {
  const { colors, spacing, borderRadius } = useTheme();
  const { themeMode, setThemeMode, dailyVerseTime } = useSettingsStore();
  const { currentVersionId, fontSize, setFontSize } = useReaderStore();
  const { labels } = useHighlightLabelsStore();

  const [notifStatus, setNotifStatus] = useState<string>('checking');
  const [scheduledCount, setScheduledCount] = useState<number | null>(null);
  const [downloadedCount, setDownloadedCount] = useState<number>(1);
  const [syncedTabsCount, setSyncedTabsCount] = useState<number>(0);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    let active = true;
    Notifications.getPermissionsAsync()
      .then((res) => {
        if (active) setNotifStatus(res.status);
      })
      .catch(() => {
        if (active) setNotifStatus('unknown');
      });

    Notifications.getAllScheduledNotificationsAsync()
      .then((list) => {
        if (active) setScheduledCount(list.length);
      })
      .catch(() => {});

    getChurchCalendarSubscriptions()
      .then((list) => {
        if (active) setSyncedTabsCount(list.length);
      })
      .catch(() => {});

    if (isDatabaseInitialized()) {
      getDatabase()
        .getFirstAsync<{ count: number }>(
          'SELECT COUNT(*) as count FROM bible_versions WHERE is_downloaded = 1'
        )
        .then((row) => {
          if (active && row) setDownloadedCount(row.count);
        })
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, []);

  const handleExportBackup = guarded('Settings', async () => {
    if (!isDatabaseInitialized()) {
      Alert.alert('Not Ready', 'Please wait for the database to finish loading.');
      return;
    }
    setExporting(true);
    try {
      const db = getDatabase();
      const [
        notes,
        bookmarks,
        todos,
        events,
        plans,
        planDays,
        planDayChapters,
        readingProgress,
        verseCalendar,
        recordings,
        profile,
        churchSubscriptions,
      ] = await Promise.all([
        getAllNotes().catch(() => []),
        getAllBookmarks().catch(() => []),
        db.getAllAsync('SELECT * FROM calendar_todos').catch(() => []),
        db.getAllAsync('SELECT * FROM calendar_events').catch(() => []),
        db.getAllAsync('SELECT * FROM reading_plans').catch(() => []),
        db.getAllAsync('SELECT * FROM reading_plan_days').catch(() => []),
        db.getAllAsync('SELECT * FROM reading_plan_day_chapters').catch(() => []),
        db.getAllAsync('SELECT * FROM reading_progress').catch(() => []),
        db.getAllAsync('SELECT * FROM verse_calendar').catch(() => []),
        db.getAllAsync('SELECT * FROM recordings').catch(() => []),
        db.getAllAsync('SELECT * FROM profile').catch(() => []),
        getChurchCalendarSubscriptions().catch(() => []),
      ]);
      const backupPayload = JSON.stringify(
        {
          app: 'Miktam Bible',
          version: Constants.expoConfig?.version || '1.2.12',
          exportedAt: new Date().toISOString(),
          highlightLabels: labels,
          notes,
          bookmarks,
          calendarTodos: todos,
          calendarEvents: events,
          readingPlans: plans,
          readingPlanDays: planDays,
          readingPlanDayChapters: planDayChapters,
          readingProgress,
          verseCalendar,
          recordings,
          profile,
          churchCalendarSubscriptions: churchSubscriptions,
        },
        null,
        2
      );
      await Share.share({
        title: `Miktam Bible Backup (${new Date().toISOString().slice(0, 10)})`,
        message: backupPayload,
      });
    } finally {
      setExporting(false);
    }
  }, 'Could not export backup data.');

  const themeOptions: { id: 'system' | 'light' | 'dark'; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
    { id: 'system', label: 'System', icon: 'phone-portrait-outline' },
    { id: 'light', label: 'Light', icon: 'sunny-outline' },
    { id: 'dark', label: 'Dark', icon: 'moon-outline' },
  ];

  const appVersion = Constants.expoConfig?.version || '1.2.12';

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Settings" showBack={true} showThemeToggle={false} />

      <ScrollView contentContainerStyle={{ padding: spacing.base, gap: spacing.md, paddingBottom: spacing['2xl'] }}>
        {/* Appearance */}
        <Card bordered style={styles.sectionCard}>
          <Text variant="h3" style={styles.sectionTitle}>Appearance</Text>
          <View style={styles.themeRow}>
            {themeOptions.map((opt) => {
              const active = themeMode === opt.id;
              return (
                <TouchableOpacity
                  key={opt.id}
                  onPress={() => setThemeMode(opt.id)}
                  style={[
                    styles.themeBtn,
                    {
                      backgroundColor: active ? colors.primary : colors.surfaceElevated,
                      borderColor: active ? colors.primary : colors.border,
                      borderRadius: borderRadius.md,
                    },
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${opt.label} theme`}
                >
                  <Ionicons
                    name={opt.icon}
                    size={16}
                    color={active ? colors.textInverse : colors.textSecondary}
                  />
                  <Text
                    variant="caption"
                    color={active ? 'inverse' : 'textPrimary'}
                    style={{ fontWeight: active ? '700' : '500' }}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[styles.settingRow, { borderTopColor: colors.border, marginTop: 12, paddingTop: 12 }]}>
            <View style={{ flex: 1 }}>
              <Text variant="bodySmall" style={{ fontWeight: '600' }}>Scripture Font Size</Text>
              <Text variant="caption" color="textSecondary">Currently {fontSize}px</Text>
            </View>
            <View style={styles.fontControls}>
              <TouchableOpacity
                onPress={() => setFontSize(fontSize - 1)}
                style={[styles.stepBtn, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel="Decrease scripture font size"
              >
                <Text variant="bodySmall" style={{ fontWeight: '700' }}>A-</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setFontSize(fontSize + 1)}
                style={[styles.stepBtn, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel="Increase scripture font size"
              >
                <Text variant="bodySmall" style={{ fontWeight: '700' }}>A+</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Card>

        {/* Notifications */}
        <Card bordered style={styles.sectionCard}>
          <Text variant="h3" style={styles.sectionTitle}>Notifications</Text>
          <View style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <Text variant="bodySmall" style={{ fontWeight: '600' }}>System Permission</Text>
              <Text
                variant="caption"
                color={
                  notifStatus === 'granted'
                    ? 'success'
                    : notifStatus === 'denied'
                      ? 'error'
                      : 'textSecondary'
                }
              >
                {notifStatus === 'granted'
                  ? 'Allowed'
                  : notifStatus === 'denied'
                    ? 'Blocked — reminders will not show'
                    : notifStatus === 'undetermined'
                      ? 'Not set'
                      : notifStatus === 'checking'
                        ? 'Checking...'
                        : notifStatus}
              </Text>
            </View>
            {notifStatus === 'undetermined' ? (
              <Button
                label="Grant Permission"
                variant="outline"
                onPress={guarded('Settings', async () => {
                  const granted = await requestNotificationPermissions();
                  setNotifStatus(granted ? 'granted' : 'denied');
                }, 'Could not request notification permission.')}
              />
            ) : notifStatus === 'denied' ? (
              <Button
                label="Open Settings"
                variant="outline"
                onPress={() =>
                  Linking.openSettings().catch(() =>
                    Alert.alert('Unable to Open Settings', 'Please open Android Settings and enable notifications for Miktam Bible.')
                  )
                }
              />
            ) : null}
          </View>
          <View style={[styles.settingRow, { borderTopColor: colors.border, paddingTop: 10 }]}>
            <View style={{ flex: 1 }}>
              <Text variant="bodySmall" style={{ fontWeight: '600' }}>Daily Verse Reminder</Text>
              <Text variant="caption" color="textSecondary">
                {dailyVerseTime ? `Every day at ${formatTo12Hour(dailyVerseTime) || dailyVerseTime}` : 'Turned off'}
              </Text>
            </View>
            <Button
              label="Change"
              variant="ghost"
              onPress={() => router.navigate('/(tabs)' as any)}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <Button
              label="Test Notification"
              variant="outline"
              style={{ flex: 1 }}
              onPress={guarded('Settings', async () => {
                const granted = await requestNotificationPermissions();
                if (!granted) {
                  setNotifStatus('denied');
                  Alert.alert('Notifications Blocked', 'Enable notifications for Miktam Bible in System Settings.');
                  return;
                }
                setNotifStatus('granted');
                await Notifications.scheduleNotificationAsync({
                  content: {
                    title: 'Miktam Bible',
                    body: 'Notifications are working! Tap will keep it here until you swipe it away.',
                    sound: true,
                    autoDismiss: false,
                    sticky: false,
                    color: '#C9A55C',
                    data: { type: 'plan_reading', manualDismiss: 1 },
                  },
                  trigger: null,
                });
              }, 'Could not send test notification.')}
            />
            <Button
              label="Resync All"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={guarded('Settings', async () => {
                const granted = await requestNotificationPermissions();
                if (!granted) {
                  setNotifStatus('denied');
                  Alert.alert('Notifications Blocked', 'Enable notifications in System Settings first.');
                  return;
                }
                setNotifStatus('granted');
                await Promise.all([
                  scheduleDailyVotdNotification(currentVersionId, dailyVerseTime),
                  syncReadingPlanNotification(),
                  resyncUpcomingEventReminders(),
                ]);
                const list = await Notifications.getAllScheduledNotificationsAsync().catch(() => null);
                if (list) setScheduledCount(list.length);
                Alert.alert('Reminders Synced', 'Daily Verse, Reading Plan, and upcoming church meeting reminders have been refreshed.');
              }, 'Could not resync reminders.')}
            />
          </View>
          <Text variant="caption" color="textTertiary" style={{ marginTop: 4 }}>
            {scheduledCount !== null ? `${scheduledCount} upcoming reminder(s) scheduled. ` : ''}All reminders stay in your notification shade until you dismiss them manually. On phones with aggressive battery saving (Xiaomi, Oppo, Vivo, Realme), set Battery to &quot;Unrestricted&quot;.
          </Text>
        </Card>

        {/* Data & Storage */}
        <Card bordered style={styles.sectionCard}>
          <Text variant="h3" style={styles.sectionTitle}>Data, Storage &amp; Backup</Text>
          <View style={styles.settingRow}>
            <View style={{ flex: 1 }}>
              <Text variant="bodySmall" style={{ fontWeight: '600' }}>Offline Bibles</Text>
              <Text variant="caption" color="textSecondary">
                {downloadedCount} downloaded • Active: {currentVersionId.toUpperCase()}
              </Text>
            </View>
            <Button
              label="Manage"
              variant="ghost"
              onPress={() => router.navigate('/(tabs)/read' as any)}
            />
          </View>

          <View style={[styles.settingRow, { borderTopColor: colors.border, paddingTop: 10 }]}>
            <View style={{ flex: 1 }}>
              <Text variant="bodySmall" style={{ fontWeight: '600' }}>Synced Church Calendars</Text>
              <Text variant="caption" color="textSecondary">
                {syncedTabsCount} auto-synced tab(s)
              </Text>
            </View>
            <Button
              label="Open"
              variant="ghost"
              onPress={() => router.navigate('/(tabs)/calendar' as any)}
            />
          </View>

          <View style={{ marginTop: 8 }}>
            <Button
              label="Export Notes, Highlights & Plans (JSON)"
              onPress={handleExportBackup}
              loading={exporting}
              variant="secondary"
              icon={<Ionicons name="download-outline" size={18} color={colors.primary} />}
            />
          </View>
        </Card>

        {/* About & Links */}
        <Card bordered style={styles.sectionCard}>
          <Text variant="h3" style={styles.sectionTitle}>About Miktam Bible</Text>
          <Text variant="bodySmall" color="textSecondary">
            Version {appVersion} • 100% private &amp; offline-first. No ads or tracking.
          </Text>
          <View style={{ gap: 6, marginTop: 8 }}>
            <TouchableOpacity
              onPress={() =>
                Linking.openURL('https://ai2th.github.io/privacy.html').catch(() =>
                  Alert.alert('Could Not Open Link', 'Please visit https://ai2th.github.io/privacy.html in your browser.')
                )
              }
              style={styles.linkRow}
              accessibilityRole="link"
            >
              <Ionicons name="shield-checkmark-outline" size={16} color={colors.primary} />
              <Text variant="bodySmall" color="primary" style={{ fontWeight: '600' }}>Privacy Policy</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() =>
                Linking.openURL('mailto:ai2thc@gmail.com?subject=Miktam%20Bible%20Feedback').catch(() =>
                  Alert.alert('No Email App Found', 'You can reach us at ai2thc@gmail.com.')
                )
              }
              style={styles.linkRow}
              accessibilityRole="link"
            >
              <Ionicons name="mail-outline" size={16} color={colors.primary} />
              <Text variant="bodySmall" color="primary" style={{ fontWeight: '600' }}>Send Feedback (ai2thc@gmail.com)</Text>
            </TouchableOpacity>
          </View>
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  sectionCard: { padding: 16, gap: 10 },
  sectionTitle: { fontWeight: '700' },
  themeRow: { flexDirection: 'row', gap: 8 },
  themeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    paddingVertical: 10,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'transparent',
  },
  fontControls: { flexDirection: 'row', gap: 8 },
  stepBtn: {
    width: 40,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
});
