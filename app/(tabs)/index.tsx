import React, { useEffect, useState } from 'react';
import Constants from 'expo-constants';
import { View, StyleSheet, ScrollView, TouchableOpacity, Image, Modal, Share, Alert, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useNavigation } from 'expo-router';
import { useTheme } from '../../src/theme';
import { Text } from '../../src/components/ui/Text';
import { Card } from '../../src/components/ui/Card';
import { Button } from '../../src/components/ui/Button';
import { Header } from '../../src/components/shared/Header';
import { getStreakCount, getReadingStats } from '../../src/services/readingProgressService';
import { useReaderStore } from '../../src/stores/readerStore';
import { getVerse } from '../../src/services/bibleService';
import { BOOK_NAMES } from '../../src/utils/constants';
import { cleanVerseText, formatScriptureRef } from '../../src/utils/bibleUtils';
import { getBookName } from '../../src/utils/bookTranslations';
import { Ionicons } from '@expo/vector-icons';
import { isDatabaseInitialized } from '../../src/services/database';
import { loadVerseOfTheDay } from '../../src/services/verseOfTheDayService';
import { scheduleDailyVotdNotification } from '../../src/services/notificationService';
import { useSettingsStore } from '../../src/stores/settingsStore';
import { CustomTimeSelector, formatTo12Hour } from '../../src/components/calendar/ReadingPlanSection';

export default function HomeScreen() {
  const { colors, spacing, borderRadius, isDark } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();
  const { currentBookNumber, currentChapter, currentVersionId, navigateTo } = useReaderStore();
  const { setThemeMode, dailyVerseTime, setDailyVerseTime } = useSettingsStore();
  const [verseTimeModalVisible, setVerseTimeModalVisible] = useState(false);
  const [verseTimeDraft, setVerseTimeDraft] = useState<string | null>(null);
  const dailyVerseLabel = formatTo12Hour(dailyVerseTime);

  const [streak, setStreak] = useState(0);
  const [stats, setStats] = useState({ totalChaptersRead: 0, totalReadingTimeSecs: 0, chaptersReadThisWeek: 0 });
  const [votd, setVotd] = useState({ ref: 'John 3:16', text: 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life.', book: 43, chapter: 3, verse: 16 });

  useEffect(() => {
    let active = true;
    async function loadHomeData() {
      try {
        let retries = 0;
        while (!isDatabaseInitialized() && retries < 15) {
          if (!active) return;
          await new Promise((resolve) => setTimeout(resolve, 300));
          retries++;
        }

        if (!isDatabaseInitialized()) {
          console.warn('[Home] Database was not initialized after retries. Aborting load.');
          return;
        }

        const streakCount = await getStreakCount();
        if (active) setStreak(streakCount);

        const progressStats = await getReadingStats();
        if (active) setStats(progressStats);

        // Fetch dynamic randomized Verse of the Day for current user & version
        const dailyVotd = await loadVerseOfTheDay(currentVersionId);
        if (dailyVotd && active) {
          setVotd(dailyVotd);
        }

        // One daily verse notification a day: 12:00 AM unless the user chose
        // another time or turned it off. Carries the same verse as the card above.
        scheduleDailyVotdNotification(currentVersionId, useSettingsStore.getState().dailyVerseTime).catch((err) =>
          console.warn('[Home] Failed to schedule daily VOTD notification:', err)
        );
      } catch (e) {
        console.warn('[Home] Failed to load statistics or VOTD from database:', e);
      }
    }
    loadHomeData();
    const unsubscribe = navigation.addListener('focus', () => {
      loadHomeData();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [currentVersionId, navigation]);

  const handleContinueReading = () => {
    router.push({
      pathname: '/(tabs)/read/[book]/[chapter]',
      params: { book: currentBookNumber.toString(), chapter: currentChapter.toString() }
    });
  };

  const openVerseTimeModal = () => {
    setVerseTimeDraft(dailyVerseTime);
    setVerseTimeModalVisible(true);
  };

  const saveDailyVerseTime = async (time: string | null) => {
    setDailyVerseTime(time);
    setVerseTimeModalVisible(false);
    try {
      await scheduleDailyVotdNotification(currentVersionId, time, { prompt: time !== null });
    } catch (err) {
      console.warn('[Home] Failed to update daily verse notification:', err);
    }
  };

  const handleReadVotd = () => {
    navigateTo(votd.book, votd.chapter);
    router.push({
      pathname: '/(tabs)/read/[book]/[chapter]',
      params: {
        book: votd.book.toString(),
        chapter: votd.chapter.toString(),
        verse: votd.verse.toString(),
      },
    });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <Header
        title="Home"
        rightAction={
          <TouchableOpacity
            onPress={() => router.push('/settings' as any)}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: 1,
              justifyContent: 'center',
              alignItems: 'center',
            }}
            accessibilityRole="button"
            accessibilityLabel="Open settings"
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
          >
            <Ionicons name="settings-outline" size={18} color={colors.primary} />
          </TouchableOpacity>
        }
      />
      <ScrollView contentContainerStyle={[styles.container, { padding: spacing.base, paddingBottom: spacing.xl }]} showsVerticalScrollIndicator={false}>

        {/* Live Reading Snapshot Strip */}
        <View style={[styles.statsStrip, { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: borderRadius.lg, marginBottom: spacing.md }]}>
          <View style={styles.statCol}>
            <Text variant="h3" color="primary" style={{ fontWeight: '800' }}>{streak}</Text>
            <Text variant="caption" color="textSecondary">Day Streak</Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
          <View style={styles.statCol}>
            <Text variant="h3" color="primary" style={{ fontWeight: '800' }}>{stats.chaptersReadThisWeek}</Text>
            <Text variant="caption" color="textSecondary">This Week</Text>
          </View>
          <View style={[styles.statDivider, { backgroundColor: colors.border }]} />
          <View style={styles.statCol}>
            <Text variant="h3" color="primary" style={{ fontWeight: '800' }}>{stats.totalChaptersRead}</Text>
            <Text variant="caption" color="textSecondary">Total Ch.</Text>
          </View>
        </View>

        {/* Continue Reading Card */}
        <Card style={[styles.continueCard, { marginBottom: spacing.md }]} bordered>
          <View style={styles.cardHeader}>
            <Ionicons name="bookmark-outline" color={colors.primary} size={22} />
            <Text variant="h3" style={[styles.cardTitle, { marginLeft: spacing.xs }]}>
              Continue Study
            </Text>
          </View>
          <Text variant="body" style={[styles.continueText, { marginVertical: spacing.sm }]}>
            {getBookName(currentBookNumber, currentVersionId)} {currentChapter}
          </Text>
          <Button label="Resume Reading" onPress={handleContinueReading} variant="primary" />
        </Card>

        {/* Verse of the Day Card */}
        <Card style={[styles.votdCard, { marginBottom: spacing.md }]} bordered>
          <View style={styles.cardHeader}>
            <Ionicons name="sparkles-outline" color={colors.primary} size={22} />
            <Text variant="h3" style={[styles.cardTitle, { marginLeft: spacing.xs, flex: 1 }]}>
              Verse of the Day
            </Text>
          </View>
          <Text variant="scripture" style={[styles.votdText, { marginVertical: spacing.md }]}>
            "{votd.text}"
          </Text>
          <View style={styles.votdFooter}>
            <Text variant="bodySmall" color="primary" style={{ fontWeight: 'bold', flex: 1 }}>
              — {formatScriptureRef({ bookNumber: votd.book, chapter: votd.chapter, verseNumber: votd.verse }, currentVersionId)}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <TouchableOpacity
                onPress={() => {
                  const ref = formatScriptureRef({ bookNumber: votd.book, chapter: votd.chapter, verseNumber: votd.verse }, currentVersionId);
                  Share.share({ message: `"${votd.text}"\n— ${ref}` }).catch(() => {});
                }}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel="Share Verse of the Day"
              >
                <Ionicons name="share-social-outline" size={18} color={colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={handleReadVotd}
                accessibilityRole="button"
                accessibilityLabel="Read chapter context for Verse of the Day"
              >
                <Text variant="caption" color="secondary" style={styles.readContextText}>
                  Read Context →
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Daily verse notification (8:00 AM default; user can customize or turn off) */}
          <TouchableOpacity
            onPress={openVerseTimeModal}
            style={[styles.verseNotifyRow, { borderTopColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel={
              dailyVerseLabel
                ? `Daily verse at ${dailyVerseLabel}. Change`
                : 'Daily verse notification off. Set a time'
            }
          >
            <Ionicons
              name={dailyVerseLabel ? 'notifications' : 'notifications-off-outline'}
              size={16}
              color={dailyVerseLabel ? colors.primary : colors.textTertiary}
            />
            <Text variant="caption" color="textSecondary" style={{ flex: 1, fontWeight: '600' }}>
              {dailyVerseLabel
                ? `Daily verse at ${dailyVerseLabel} · Change`
                : 'Daily verse notification: off. Set a time'}
            </Text>
            <Ionicons name="pencil" size={12} color={colors.primary} />
          </TouchableOpacity>
        </Card>

        <Modal
          visible={verseTimeModalVisible}
          transparent
          statusBarTranslucent
          animationType="fade"
          onRequestClose={() => setVerseTimeModalVisible(false)}
        >
          <View style={[styles.modalOverlay, { paddingTop: Math.max(insets.top, 16), paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View
              style={[
                styles.modalCard,
                {
                  backgroundColor: colors.background,
                  borderColor: colors.border,
                  borderRadius: borderRadius.lg,
                  maxHeight: Math.round(windowHeight * 0.86),
                },
              ]}
            >
              <Text variant="h3" style={{ fontWeight: '700' }}>
                Daily verse notification
              </Text>
              <Text variant="caption" color="textSecondary" style={{ marginVertical: 6 }}>
                Once a day, the verse shown on Home that day, with its reference.
              </Text>
              <ScrollView
                style={{ flexShrink: 1 }}
                contentContainerStyle={{ paddingVertical: 4 }}
                showsVerticalScrollIndicator={true}
              >
                <CustomTimeSelector value={verseTimeDraft} onChange={setVerseTimeDraft} />
              </ScrollView>
              <View style={styles.modalActions}>
                <Button
                  label={dailyVerseTime ? 'Turn Off' : 'Cancel'}
                  onPress={() =>
                    dailyVerseTime ? saveDailyVerseTime(null) : setVerseTimeModalVisible(false)
                  }
                  variant="outline"
                  style={{ flex: 1 }}
                />
                <Button
                  label="Save Time"
                  onPress={() => saveDailyVerseTime(verseTimeDraft)}
                  variant="primary"
                  disabled={!verseTimeDraft}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          </View>
        </Modal>

        {/* Quick Action Grid */}
        <Text variant="h3" style={[styles.gridTitle, { marginBottom: spacing.sm }]}>
          Study Tools
        </Text>
        <View style={styles.grid}>


          <TouchableOpacity
            onPress={() => router.push('/(tabs)/plans' as any)}
            style={[styles.gridItem, { backgroundColor: colors.surface, borderRadius: borderRadius.md, padding: spacing.md }]}
          >
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryMuted }]}>
              <Ionicons name="ribbon-outline" color={colors.primary} size={24} />
            </View>
            <Text variant="bodySmall" style={styles.gridText}>Bible Planner</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/studies' as any)}
            style={[styles.gridItem, { backgroundColor: colors.surface, borderRadius: borderRadius.md, padding: spacing.md }]}
          >
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryMuted }]}>
              <Ionicons name="journal-outline" color={colors.primary} size={24} />
            </View>
            <Text variant="bodySmall" style={styles.gridText}>Study Notes</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/bookmarks')}
            style={[styles.gridItem, { backgroundColor: colors.surface, borderRadius: borderRadius.md, padding: spacing.md }]}
          >
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryMuted }]}>
              <Ionicons name="star-outline" color={colors.primary} size={24} />
            </View>
            <Text variant="bodySmall" style={styles.gridText}>Highlights</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/concordance/search')}
            style={[styles.gridItem, { backgroundColor: colors.surface, borderRadius: borderRadius.md, padding: spacing.md }]}
          >
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryMuted }]}>
              <Ionicons name="search-circle-outline" color={colors.primary} size={24} />
            </View>
            <Text variant="bodySmall" style={styles.gridText}>Concordance</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/recordings')}
            style={[styles.gridItem, { backgroundColor: colors.surface, borderRadius: borderRadius.md, padding: spacing.md }]}
          >
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryMuted }]}>
              <Ionicons name="mic-outline" color={colors.primary} size={24} />
            </View>
            <Text variant="bodySmall" style={styles.gridText}>Voice Notes</Text>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => router.push('/(tabs)/calendar')}
            style={[styles.gridItem, { backgroundColor: colors.surface, borderRadius: borderRadius.md, padding: spacing.md }]}
          >
            <View style={[styles.iconCircle, { backgroundColor: colors.primaryMuted }]}>
              <Ionicons name="calendar-outline" color={colors.primary} size={24} />
            </View>
            <Text variant="bodySmall" style={styles.gridText}>Calendar</Text>
          </TouchableOpacity>
        </View>

        {/* Subtle Footer Branding */}
        <View style={styles.footerBranding}>
          <Image
            source={require('../../assets/icon.png')}
            style={[styles.footerLogo, { borderColor: colors.border }]}
            resizeMode="cover"
          />
          <Text variant="bodySmall" color="textSecondary" style={{ fontWeight: '600', marginTop: 8 }}>
            Miktam Bible
          </Text>
          <Text variant="caption" color="textTertiary" style={{ marginTop: 2 }}>
            Your offline study companion • v{Constants.expoConfig?.version || '1.2.10'}
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  statsStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    paddingVertical: 12,
    paddingHorizontal: 8,
  },
  statCol: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
  },
  statDivider: {
    width: StyleSheet.hairlineWidth,
    height: 28,
  },
  container: {
    flexGrow: 1,
  },
  footerBranding: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 28,
    marginBottom: 20,
    paddingVertical: 12,
  },
  footerLogo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardTitle: {
    fontWeight: 'bold',
  },
  continueCard: {
    width: '100%',
  },
  continueText: {
    fontWeight: '700',
    fontSize: 20,
  },
  votdCard: {
    width: '100%',
  },
  aiCard: {
    width: '100%',
  },
  offlineBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  votdText: {
    fontStyle: 'italic',
    lineHeight: 28,
  },
  votdFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  verseNotifyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    borderWidth: 1,
    padding: 20,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  readContextText: {
    fontWeight: 'bold',
    textDecorationLine: 'underline',
  },
  gridTitle: {
    fontWeight: 'bold',
    marginTop: 8,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    rowGap: 12,
  },
  gridItem: {
    width: '48%',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 3.84,
    elevation: 2,
  },
  iconCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  gridText: {
    fontWeight: 'bold',
  },
});
