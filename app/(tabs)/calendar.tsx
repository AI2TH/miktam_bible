import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, ScrollView, View, TouchableOpacity, TextInput, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../../src/theme';
import { Header } from '../../src/components/shared/Header';
import { CalendarGrid } from '../../src/components/calendar/CalendarGrid';
import { ReadingStats } from '../../src/components/calendar/ReadingStats';
import { getReadingStats, getReadDatesInRange } from '../../src/services/readingProgressService';
import { getPromiseVerse, savePromiseVerse, deletePromiseVerse, SUGGESTED_PROMISE_VERSES, PromiseVerseInfo } from '../../src/services/calendarService';
import { getVerse } from '../../src/services/bibleService';
import { useReaderStore, CHAPTERS_PER_BOOK } from '../../src/stores/readerStore';
import { BOOK_NAMES } from '../../src/utils/constants';
import { cleanVerseText, getVersionAbbreviation } from '../../src/utils/bibleUtils';
import { getBookName } from '../../src/utils/bookTranslations';
import { BottomSheet } from '../../src/components/ui/BottomSheet';
import { Card } from '../../src/components/ui/Card';
import { Button } from '../../src/components/ui/Button';
import { Text } from '../../src/components/ui/Text';
import { startOfMonth, endOfMonth, format, parseISO, addMonths, subMonths } from 'date-fns';
import { Ionicons } from '@expo/vector-icons';
import { router, useNavigation } from 'expo-router';
import { isDatabaseInitialized } from '../../src/services/database';
import { guarded } from '../../src/utils/reportError';
import { DailyTodoList } from '../../src/components/calendar/DailyTodoList';
import { ChurchMeetingPlanner } from '../../src/components/calendar/ChurchMeetingPlanner';
import { ChurchImportSheet } from '../../src/components/calendar/ChurchImportSheet';
import { syncSubscribedChurchCalendars } from '../../src/services/churchCalendarSyncService';
import {
  getTodosForDate,
  addTodo,
  toggleTodo,
  updateTodo,
  deleteTodo,
  getEventsForDate,
  addEvent,
  updateEvent,
  deleteEvent,
  getCalendarBadgeDates,
  CalendarTodo,
  CalendarEvent,
  type ChurchImportSummary,
} from '../../src/services/calendarPlannerService';
import {
  getActiveReadingPlan,
  getTodayReading,
  getReadingForDate,
  completeDayReading,
  ReadingPlan,
  ReadingPlanDay,
} from '../../src/services/readingPlanService';

export default function CalendarScreen() {
  const { colors, spacing, borderRadius } = useTheme();
  const navigation = useNavigation();
  const { currentVersionId, navigateTo } = useReaderStore();

  const [stats, setStats] = useState({ totalChaptersRead: 0, totalReadingTimeSecs: 0, chaptersReadThisWeek: 0 });
  const [readDates, setReadDates] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Promise Verses State
  const [yearlyPromise, setYearlyPromise] = useState<PromiseVerseInfo | null>(null);
  const [monthlyPromise, setMonthlyPromise] = useState<PromiseVerseInfo | null>(null);

  // Selector Modal State
  const [showSelector, setShowSelector] = useState(false);
  const [selectorType, setSelectorType] = useState<'monthly' | 'yearly'>('yearly');
  const [selectorMode, setSelectorMode] = useState<'suggested' | 'custom'>('suggested');
  const [showImportSheet, setShowImportSheet] = useState(false);

  // Custom Selection State
  const [customBookNum, setCustomBookNum] = useState<number>(43); // Default John
  const [customChapter, setCustomChapter] = useState<string>('3');
  const [customVerse, setCustomVerse] = useState<string>('16');
  const [savingCustom, setSavingCustom] = useState(false);

  // Planner & Reading Plan State
  const todayStr = format(new Date(), 'yyyy-MM-dd');
  const [visibleMonth, setVisibleMonth] = useState<Date>(() => startOfMonth(new Date()));
  const visibleMonthRef = useRef(visibleMonth);
  visibleMonthRef.current = visibleMonth;
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  // The focus listener outlives renders; it reads the current date from this ref
  const selectedDateRef = useRef(selectedDate);
  selectedDateRef.current = selectedDate;
  // Only the latest planner load may set state (switching dates quickly)
  const plannerRequestRef = useRef(0);
  const [todos, setTodos] = useState<CalendarTodo[]>([]);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [todoDates, setTodoDates] = useState<string[]>([]);
  const [eventDates, setEventDates] = useState<string[]>([]);
  const [readingPlan, setReadingPlan] = useState<ReadingPlan | null>(null);
  const [todayReading, setTodayReading] = useState<ReadingPlanDay | null>(null);
  const [dateReading, setDateReading] = useState<ReadingPlanDay | null>(null);

  const currentYear = format(visibleMonth, 'yyyy');
  const currentMonthStr = format(visibleMonth, 'yyyy-MM');

  const loadPlannerData = async (targetDate: string, monthDate: Date = visibleMonthRef.current) => {
    const requestId = ++plannerRequestRef.current;
    const isLatest = () => requestId === plannerRequestRef.current;
    try {
      if (!isDatabaseInitialized()) return;
      const start = format(startOfMonth(monthDate), 'yyyy-MM-dd');
      const end = format(endOfMonth(monthDate), 'yyyy-MM-dd');
      const [dayTodos, dayEvents, dReading, badgeDates] = await Promise.all([
        getTodosForDate(targetDate),
        getEventsForDate(targetDate),
        getReadingForDate(targetDate),
        getCalendarBadgeDates(start, end),
      ]);
      if (!isLatest()) return;
      setTodos(dayTodos);
      setEvents(dayEvents);
      setDateReading(dReading);
      setTodoDates(badgeDates.todoDates);
      setEventDates(badgeDates.eventDates);
    } catch (e) {
      console.error('[Calendar] Failed to load planner data:', e);
    }
  };

  const loadPlanData = async (isActive: () => boolean = () => true) => {
    try {
      if (!isDatabaseInitialized()) return;
      const plan = await getActiveReadingPlan();
      if (!isActive()) return;
      setReadingPlan(plan);
      if (plan) {
        const reading = await getTodayReading(plan.id);
        if (isActive()) setTodayReading(reading);
      } else {
        setTodayReading(null);
      }
    } catch (e) {
      console.error('[Calendar] Failed to load reading plan data:', e);
    }
  };

  /**
   * `signal` is shared by reference with the effect that started the load, so
   * setting signal.cancelled on unmount stops every load still running
   * (a boolean argument was copied and never changed).
   */
  const loadProgressAndPromises = async (signal: { cancelled: boolean } = { cancelled: false }) => {
    const isActive = () => !signal.cancelled;
    try {
      let retries = 0;
      while (!isDatabaseInitialized() && retries < 15) {
        if (!isActive()) return;
        await new Promise((resolve) => setTimeout(resolve, 300));
        retries++;
      }

      if (!isDatabaseInitialized()) {
        console.warn('[Calendar] Database was not initialized after retries. Aborting load.');
        return;
      }

      const currentStats = await getReadingStats();
      if (isActive()) setStats(currentStats);

      const monthDate = visibleMonthRef.current;
      const start = format(startOfMonth(monthDate), 'yyyy-MM-dd');
      const end = format(endOfMonth(monthDate), 'yyyy-MM-dd');
      const dates = await getReadDatesInRange(start, end);
      if (isActive()) setReadDates(dates);

      // Load Promise Verses for the viewed year / month
      const viewedYear = format(monthDate, 'yyyy');
      const viewedMonthStr = format(monthDate, 'yyyy-MM');
      const yrPromise = await getPromiseVerse('yearly', viewedYear, currentVersionId);
      if (isActive()) setYearlyPromise(yrPromise);

      const mthPromise = await getPromiseVerse('monthly', viewedMonthStr, currentVersionId);
      if (isActive()) setMonthlyPromise(mthPromise);

      // Load Planner & Plan data
      if (isActive()) {
        await loadPlannerData(selectedDateRef.current, monthDate);
        await loadPlanData(isActive);
      }
    } catch (e) {
      console.error('[Calendar] Failed to load progress or promise data:', e);
    } finally {
      if (isActive()) setLoading(false);
    }
  };

  useEffect(() => {
    const signal = { cancelled: false };
    loadProgressAndPromises(signal);
    const unsubscribe = navigation.addListener('focus', () => {
      loadProgressAndPromises(signal);
    });
    return () => {
      signal.cancelled = true;
      unsubscribe();
    };
  }, [currentVersionId, navigation, visibleMonth]);

  useEffect(() => {
    const signal = { cancelled: false };
    syncSubscribedChurchCalendars()
      .then((res) => {
        if (!signal.cancelled && (res.eventsAdded > 0 || res.todosAdded > 0 || res.promisesSaved > 0)) {
          loadProgressAndPromises(signal);
        }
      })
      .catch(() => {});
    return () => {
      signal.cancelled = true;
    };
  }, []);

  useEffect(() => {
    loadPlannerData(selectedDate, visibleMonthRef.current);
  }, [selectedDate]);

  const handleAddTodo = guarded('Calendar', async (title: string) => {
    await addTodo(selectedDate, title);
    await loadPlannerData(selectedDate, visibleMonth);
  }, 'Could not add the to-do.');

  const handleToggleTodo = guarded('Calendar', async (id: string, completed: boolean) => {
    await toggleTodo(id, completed);
    await loadPlannerData(selectedDate, visibleMonth);
  }, 'Could not update the to-do.');

  const handleUpdateTodo = guarded('Calendar', async (id: string, title: string) => {
    await updateTodo(id, title);
    await loadPlannerData(selectedDate, visibleMonth);
  }, 'Could not update the to-do.');

  const handleDeleteTodo = guarded('Calendar', async (id: string) => {
    await deleteTodo(id);
    await loadPlannerData(selectedDate, visibleMonth);
  }, 'Could not delete the to-do.');

  const handleAddEvent = guarded('Calendar', async (event: Omit<CalendarEvent, 'id' | 'createdAt'>) => {
    const saved = await addEvent(event);
    await loadPlannerData(selectedDate, visibleMonth);
    if (event.reminderEnabled && saved.reminderScheduled === false) {
      Alert.alert(
        'Meeting Saved — Notifications Blocked',
        'Enable notifications for Miktam Bible in System Settings so meeting reminders can fire.'
      );
    }
  }, 'Could not save the event.');

  const handleUpdateEvent = guarded('Calendar', async (id: string, patch: Partial<Omit<CalendarEvent, 'id' | 'createdAt'>>) => {
    const res = await updateEvent(id, patch);
    await loadPlannerData(selectedDate, visibleMonth);
    if (patch.reminderEnabled && res.reminderScheduled === false) {
      Alert.alert(
        'Meeting Updated — Notifications Blocked',
        'Enable notifications for Miktam Bible in System Settings so meeting reminders can fire.'
      );
    }
  }, 'Could not update the event.');

  const handleDeleteEvent = guarded('Calendar', async (id: string) => {
    await deleteEvent(id);
    await loadPlannerData(selectedDate, visibleMonth);
  }, 'Could not delete the event.');

  const handleCompletePlanDay = guarded('Calendar', async (dayNumber: number) => {
    if (!readingPlan) return;
    await completeDayReading(readingPlan.id, dayNumber);
    await Promise.all([loadPlanData(), loadPlannerData(selectedDate, visibleMonth)]);
    Alert.alert('Congratulations! 🎉', "Today's Bible reading marked as complete! Keep it up.");
  }, 'Could not mark the reading as complete.');

  const handleNavigateToReading = (bookNum: number, chapNum: number) => {
    navigateTo(bookNum, chapNum);
    router.push({
      pathname: '/(tabs)/read/[book]/[chapter]',
      params: { book: bookNum.toString(), chapter: chapNum.toString() },
    });
  };

  const handleOpenSelector = (type: 'monthly' | 'yearly') => {
    setSelectorType(type);
    setSelectorMode('suggested');
    setCustomBookNum(43);
    setCustomChapter('3');
    setCustomVerse('16');
    setShowSelector(true);
  };

  const handleChurchCalendarImported = (summary: ChurchImportSummary, churchName: string) => {
    setShowImportSheet(false);
    let jumpedNote = '';
    if (summary.firstDate) {
      const targetMonth = summary.firstDate.slice(0, 7);
      const visibleMonthKey = format(visibleMonthRef.current, 'yyyy-MM');
      if (targetMonth !== visibleMonthKey) {
        const parsed = parseISO(summary.firstDate);
        if (!Number.isNaN(parsed.getTime())) {
          setVisibleMonth(startOfMonth(parsed));
          setSelectedDate(summary.firstDate);
          jumpedNote = `\n\nShowing ${format(parsed, 'MMMM yyyy')} on the calendar.`;
        }
      }
    }
    loadProgressAndPromises();
    Alert.alert(
      'Calendar Imported',
      `${churchName}:\n• ${summary.promisesSaved} promise verse(s) saved\n• ${summary.eventsAdded} meeting(s) added (${summary.eventsSkipped} skipped as duplicates)\n• ${summary.todosAdded} task(s) added (${summary.todosSkipped} skipped)${jumpedNote}`
    );
  };

  const handleSelectSuggested = async (suggested: typeof SUGGESTED_PROMISE_VERSES[0]) => {
    try {
      const targetDate = selectorType === 'yearly' ? currentYear : currentMonthStr;
      
      // Save promise verse
      await savePromiseVerse(
        selectorType,
        targetDate,
        suggested.versionId,
        suggested.bookNumber,
        suggested.chapter,
        suggested.verseNumber,
        'suggested'
      );

      setShowSelector(false);
      loadProgressAndPromises();
      Alert.alert('Success', `Promise verse of the ${selectorType === 'yearly' ? 'Year' : 'Month'} set successfully!`);
    } catch (e) {
      console.error('[Calendar] Failed to save suggested promise:', e);
      Alert.alert('Error', 'Failed to save promise verse. Please try again.');
    }
  };

  const handleSaveCustom = async () => {
    const chapTrim = customChapter.trim();
    const verseTrim = customVerse.trim();
    if (!/^\d+$/.test(chapTrim)) {
      Alert.alert('Invalid Chapter', 'Please enter a valid chapter number.');
      return;
    }
    if (!/^\d+$/.test(verseTrim)) {
      Alert.alert('Invalid Verse', 'Please enter a valid verse number.');
      return;
    }
    const chapNum = parseInt(chapTrim, 10);
    const vNum = parseInt(verseTrim, 10);

    if (chapNum <= 0) {
      Alert.alert('Invalid Chapter', 'Please enter a valid chapter number.');
      return;
    }
    if (vNum <= 0) {
      Alert.alert('Invalid Verse', 'Please enter a valid verse number.');
      return;
    }

    const maxChapters = CHAPTERS_PER_BOOK[customBookNum] || 50;
    if (chapNum > maxChapters) {
      Alert.alert('Invalid Chapter', `The book of ${getBookName(customBookNum, currentVersionId)} only has ${maxChapters} chapters.`);
      return;
    }

    setSavingCustom(true);
    try {
      // 1. Fetch verse text to verify offline availability
      const dbVerse = await getVerse(currentVersionId, customBookNum, chapNum, vNum);
      let saveVersion = currentVersionId;
      if (!dbVerse) {
        // Fallback to KJV lookup in case the preferred version has partial text
        const fallbackVerse = await getVerse('kjv', customBookNum, chapNum, vNum);
        if (!fallbackVerse) {
          Alert.alert(
            'Verse Not Found',
            `Could not find ${getBookName(customBookNum, currentVersionId)} ${chapNum}:${vNum} in your downloaded versions. Make sure you select a valid verse.`
          );
          setSavingCustom(false);
          return;
        }
        saveVersion = 'kjv';
      }

      // 2. Save custom promise verse with the version where it actually exists
      const targetDate = selectorType === 'yearly' ? currentYear : currentMonthStr;
      await savePromiseVerse(
        selectorType,
        targetDate,
        saveVersion,
        customBookNum,
        chapNum,
        vNum,
        'custom'
      );

      setShowSelector(false);
      loadProgressAndPromises();
      Alert.alert('Success', `Custom promise verse of the ${selectorType === 'yearly' ? 'Year' : 'Month'} set successfully!`);
    } catch (e) {
      console.error('[Calendar] Failed to save custom promise:', e);
      Alert.alert('Error', 'Failed to save custom promise verse.');
    } finally {
      setSavingCustom(false);
    }
  };

  const handleNavigateToPromise = (promise: PromiseVerseInfo) => {
    navigateTo(promise.bookNumber, promise.chapter);
    router.push({
      pathname: '/(tabs)/read/[book]/[chapter]',
      params: {
        book: promise.bookNumber.toString(),
        chapter: promise.chapter.toString(),
        verse: promise.verseNumber.toString(),
      },
    });
  };

  const handleRemovePromise = (type: 'monthly' | 'yearly') => {
    Alert.alert(
      'Remove Promise Verse',
      `Are you sure you want to remove your promise verse of the ${type === 'yearly' ? 'Year' : 'Month'}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              const targetDate = type === 'yearly' ? currentYear : currentMonthStr;
              await deletePromiseVerse(type, targetDate);
              loadProgressAndPromises();
            } catch (err) {
              console.error('[Calendar] Failed to delete promise:', err);
              Alert.alert('Error', 'Could not remove this promise verse.');
            }
          }
        }
      ]
    );
  };

  const displayYearlyPromise: PromiseVerseInfo = yearlyPromise || {
    id: 'default-yearly',
    source: 'suggested',
    versionId: currentVersionId || 'kjv',
    bookNumber: 24,
    chapter: 29,
    verseNumber: 11,
    calendarType: 'yearly',
    targetDate: currentYear,
    createdAt: '',
    verseText: 'For I know the thoughts that I think toward you, saith the LORD, thoughts of peace, and not of evil, to give you an expected end.',
    bookName: 'Jeremiah',
  };

  const displayMonthlyPromise: PromiseVerseInfo = monthlyPromise || {
    id: 'default-monthly',
    source: 'suggested',
    versionId: currentVersionId || 'kjv',
    bookNumber: 50,
    chapter: 4,
    verseNumber: 13,
    calendarType: 'monthly',
    targetDate: currentMonthStr,
    createdAt: '',
    verseText: 'I can do all things through Christ which strengtheneth me.',
    bookName: 'Philippians',
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={[styles.container, { backgroundColor: colors.background }]}>
      <Header
        title="Calendar"
        rightAction={
          <TouchableOpacity
            onPress={() => setShowImportSheet(true)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityLabel="Import church calendar"
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: borderRadius.full,
              paddingHorizontal: 10,
              paddingVertical: 6,
            }}
          >
            <Ionicons name="cloud-download-outline" size={16} color={colors.primary} />
            <Text variant="caption" color="primary" style={{ fontWeight: '700' }}>
              Import
            </Text>
          </TouchableOpacity>
        }
      />
      <ScrollView contentContainerStyle={[styles.content, { padding: spacing.base, gap: spacing.lg, paddingBottom: spacing['2xl'] }]} showsVerticalScrollIndicator={false}>
        {/* ─── 1. PROMISE VERSES ON TOP (Gold Premium Aesthetic) ─── */}
        <View style={styles.sectionHeader}>
          <Ionicons name="sparkles" size={18} color={colors.primary} />
          <Text variant="h2" style={styles.sectionTitle}>
            My Promise Scriptures
          </Text>
        </View>

        {/* Promise of the Year */}
        <Card style={[styles.promiseCard, { borderColor: colors.primary, borderWidth: 1 }]} elevation="md">
          <View style={styles.promiseHeader}>
            <View style={[styles.goldBadge, { backgroundColor: colors.primaryMuted }]}>
              <Text variant="caption" color="primary" style={{ fontWeight: 'bold' }}>
                PROMISE OF THE YEAR {currentYear}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 0 }}>
              <TouchableOpacity
                onPress={() => handleOpenSelector('yearly')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
              >
                <Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} />
                <Text variant="caption" color="primary" style={{ fontWeight: 'bold' }}>
                  Change
                </Text>
              </TouchableOpacity>
              {yearlyPromise && (
                <TouchableOpacity onPress={() => handleRemovePromise('yearly')}>
                  <Ionicons name="trash-outline" size={16} color={colors.textTertiary} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          <View style={{ gap: spacing.sm }}>
            <Text variant="scripture" style={styles.promiseText}>
              "{cleanVerseText(displayYearlyPromise.verseText || '')}"
            </Text>
            <View style={styles.promiseFooter}>
              <Text variant="bodySmall" color="primary" style={{ fontWeight: 'bold' }}>
                — {getBookName(displayYearlyPromise.bookNumber, currentVersionId)} {displayYearlyPromise.chapter}:{displayYearlyPromise.verseNumber} ({displayYearlyPromise.versionId.toUpperCase()})
              </Text>
              <TouchableOpacity onPress={() => handleNavigateToPromise(displayYearlyPromise)}>
                <Text variant="caption" color="secondary" style={styles.readLink}>
                  Read Chapter →
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Card>

        {/* Promise of the Month */}
        <Card style={[styles.promiseCard, { borderColor: colors.border, borderWidth: 1 }]} elevation="sm">
          <View style={styles.promiseHeader}>
            <View style={[styles.silverBadge, { backgroundColor: colors.surfaceMuted }]}>
              <Text variant="caption" color="textSecondary" numberOfLines={1} style={{ fontWeight: 'bold' }}>
                PROMISE OF THE MONTH ({format(visibleMonth, 'MMM yyyy')})
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 0 }}>
              <TouchableOpacity
                onPress={() => handleOpenSelector('monthly')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
              >
                <Ionicons name="swap-horizontal-outline" size={16} color={colors.primary} />
                <Text variant="caption" color="primary" style={{ fontWeight: 'bold' }}>
                  Change
                </Text>
              </TouchableOpacity>
              {monthlyPromise && (
                <TouchableOpacity onPress={() => handleRemovePromise('monthly')}>
                  <Ionicons name="trash-outline" size={16} color={colors.textTertiary} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          <View style={{ gap: spacing.sm }}>
            <Text variant="scripture" style={styles.promiseText}>
              "{cleanVerseText(displayMonthlyPromise.verseText || '')}"
            </Text>
            <View style={styles.promiseFooter}>
              <Text variant="bodySmall" color="primary" style={{ fontWeight: 'bold' }}>
                — {getBookName(displayMonthlyPromise.bookNumber, currentVersionId)} {displayMonthlyPromise.chapter}:{displayMonthlyPromise.verseNumber} ({displayMonthlyPromise.versionId.toUpperCase()})
              </Text>
              <TouchableOpacity onPress={() => handleNavigateToPromise(displayMonthlyPromise)}>
                <Text variant="caption" color="secondary" style={styles.readLink}>
                  Read Chapter →
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </Card>

        {/* ─── 2. CALENDAR ATTENDANCE GRID ─── */}
        <View style={styles.sectionHeader}>
          <Ionicons name="calendar-outline" size={18} color={colors.primary} />
          <Text variant="h2" style={styles.sectionTitle}>
            Calendar & Attendance
          </Text>
        </View>

        <CalendarGrid
          readDates={readDates}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          todoDates={todoDates}
          eventDates={eventDates}
          visibleMonth={visibleMonth}
          onPrevMonth={() => setVisibleMonth((prev) => startOfMonth(subMonths(prev, 1)))}
          onNextMonth={() => setVisibleMonth((prev) => startOfMonth(addMonths(prev, 1)))}
          onGoToToday={() => {
            const now = new Date();
            setVisibleMonth(startOfMonth(now));
            setSelectedDate(format(now, 'yyyy-MM-dd'));
          }}
        />

        {/* ─── 3. SPIRITUAL PLANNER & SCHEDULE ─── */}
        <View style={styles.sectionHeader}>
          <Ionicons name="clipboard-outline" size={18} color={colors.primary} />
          <Text variant="h2" style={styles.sectionTitle}>
            Spiritual Planner & Schedule
          </Text>
        </View>

        {/* Bible Reading Plan Quick Hub Card */}
        {readingPlan ? (
          <Card style={[styles.planBannerCard, { borderColor: colors.primary, borderWidth: 1 }]} elevation="sm">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="ribbon" size={18} color={colors.primary} />
                  <Text variant="h3" color="primary" style={{ fontWeight: 'bold' }}>
                    {readingPlan.title}
                  </Text>
                </View>
                <Text variant="caption" color="textSecondary">
                  Day {readingPlan.currentDay} of {readingPlan.durationDays} • {readingPlan.progressPercentage}% completed
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => router.navigate('/(tabs)/plans' as any)}
                style={[styles.planLinkChip, { backgroundColor: colors.surfaceElevated, borderColor: colors.border, borderWidth: 1 }]}
              >
                <Text variant="caption" color="primary" style={{ fontWeight: 'bold' }}>
                  Manage Planner →
                </Text>
              </TouchableOpacity>
            </View>
          </Card>
        ) : (
          <Card style={styles.planBannerCard} elevation="sm" bordered>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="ribbon-outline" size={18} color={colors.primary} />
                  <Text variant="h3" color="primary" style={{ fontWeight: 'bold' }}>
                    Bible Reading Journey
                  </Text>
                </View>
                <Text variant="caption" color="textSecondary">
                  1-Year, 6-Month, CSB 90-Day, Navigators, or Custom Planner Generator
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => router.navigate('/(tabs)/plans' as any)}
                style={[styles.planLinkChip, { backgroundColor: colors.primary }]}
              >
                <Text variant="caption" color="inverse" style={{ fontWeight: 'bold' }}>
                  Open Planner →
                </Text>
              </TouchableOpacity>
            </View>
          </Card>
        )}

        {/* Selected Day Details: Daily To-Dos & Church Meetings */}
        <View style={{ gap: spacing.md, marginTop: spacing.xs }}>
          <View style={styles.selectedDateHeader}>
            <View style={{ flex: 1 }}>
              <Text variant="h2" style={{ fontWeight: '700' }}>
                {format(parseISO(selectedDate), 'EEEE, MMMM d, yyyy')}
              </Text>
              <Text variant="caption" color="textSecondary">
                {selectedDate === todayStr ? 'Today • Daily Schedule & Planner' : 'Selected Day Schedule & Planner'}
              </Text>
            </View>
            {selectedDate !== todayStr && (
              <TouchableOpacity
                onPress={() => {
                  const now = new Date();
                  setVisibleMonth(startOfMonth(now));
                  setSelectedDate(format(now, 'yyyy-MM-dd'));
                }}
                style={[
                  styles.todayChip,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text variant="caption" color="primary" style={{ fontWeight: 'bold' }}>
                  Back to Today
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {/* Scheduled Bible Reading for Selected Date */}
          {dateReading && (
            <Card style={styles.dateReadingCard} bordered>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="book" size={17} color={colors.primary} />
                  <Text variant="caption" color="primary" style={{ fontWeight: 'bold', letterSpacing: 0.5 }}>
                    SCHEDULED BIBLE READING:
                  </Text>
                </View>

                {/* Status Badge: Pending vs Completed */}
                <View
                  style={[
                    styles.statusBadge,
                    dateReading.isCompleted
                      ? { backgroundColor: '#4E9F3D20', borderColor: '#4E9F3D' }
                      : { backgroundColor: '#E5A93C20', borderColor: '#E5A93C' },
                  ]}
                >
                  <Text
                    variant="caption"
                    style={{
                      color: dateReading.isCompleted ? '#4E9F3D' : '#E5A93C',
                      fontWeight: 'bold',
                      fontSize: 11,
                    }}
                  >
                    {dateReading.isCompleted ? '✓ Completed' : '⏳ Pending'}
                  </Text>
                </View>
              </View>

              <Text variant="h2" style={{ fontWeight: '700', marginVertical: 4 }}>
                {dateReading.readingLabel || `${dateReading.bookName} ${dateReading.startChapter === dateReading.endChapter ? dateReading.startChapter : `${dateReading.startChapter} - ${dateReading.endChapter}`}`}
              </Text>

              <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
                <Button
                  label="Read Now 📖"
                  onPress={() => handleNavigateToReading(dateReading.bookNumber, dateReading.startChapter)}
                  variant="primary"
                  style={{ flex: 1 }}
                />
                {!dateReading.isCompleted && (
                  <Button
                    label="Mark Done ✓"
                    onPress={() => handleCompletePlanDay(dateReading.dayNumber)}
                    variant="outline"
                    style={{ flex: 1 }}
                  />
                )}
              </View>
            </Card>
          )}

          {/* Daily To-Do List */}
          <DailyTodoList
            date={selectedDate}
            formattedDate={format(parseISO(selectedDate), 'MMMM d')}
            todos={todos}
            onAddTodo={handleAddTodo}
            onToggleTodo={handleToggleTodo}
            onUpdateTodo={handleUpdateTodo}
            onDeleteTodo={handleDeleteTodo}
          />

          {/* Church Meeting Planner */}
          <ChurchMeetingPlanner
            date={selectedDate}
            formattedDate={format(parseISO(selectedDate), 'MMMM d')}
            events={events}
            onAddEvent={handleAddEvent}
            onUpdateEvent={handleUpdateEvent}
            onDeleteEvent={handleDeleteEvent}
          />
        </View>

        {/* Statistics Panels */}
        <View style={styles.sectionHeader}>
          <Ionicons name="stats-chart-outline" size={18} color={colors.primary} />
          <Text variant="h2" style={styles.sectionTitle}>
            Reading Metrics
          </Text>
        </View>
        <ReadingStats stats={stats} />
      </ScrollView>

      {/* ─── PROMISE SELECTOR BOTTOM SHEET ─── */}
      <BottomSheet
        visible={showSelector}
        onClose={() => setShowSelector(false)}
        title={`Set Promise of the ${selectorType === 'yearly' ? 'Year' : 'Month'}`}
        maxHeight="85%"
      >
        <View style={{ gap: spacing.md, paddingVertical: spacing.sm }}>
          
          {/* Tabs for Suggested vs Custom */}
          <View style={[styles.tabBar, { backgroundColor: colors.surface, borderRadius: borderRadius.md }]}>
            <TouchableOpacity
              style={[
                styles.tabItem,
                selectorMode === 'suggested' && { backgroundColor: colors.primary, borderRadius: borderRadius.md }
              ]}
              onPress={() => setSelectorMode('suggested')}
            >
              <Text
                variant="bodySmall"
                style={{ fontWeight: 'bold' }}
                color={selectorMode === 'suggested' ? 'inverse' : 'textSecondary'}
              >
                Suggested Promises
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.tabItem,
                selectorMode === 'custom' && { backgroundColor: colors.primary, borderRadius: borderRadius.md }
              ]}
              onPress={() => setSelectorMode('custom')}
            >
              <Text
                variant="bodySmall"
                style={{ fontWeight: 'bold' }}
                color={selectorMode === 'custom' ? 'inverse' : 'textSecondary'}
              >
                Custom Verse
              </Text>
            </TouchableOpacity>
          </View>

          {/* Mode 1: Suggested list */}
          {selectorMode === 'suggested' && (
            <View style={{ gap: spacing.base }}>
              <Text variant="bodySmall" color="textSecondary" style={{ fontStyle: 'italic' }}>
                Select one of these curated encouraging promise verses:
              </Text>
              {SUGGESTED_PROMISE_VERSES.map((item, idx) => (
                <TouchableOpacity
                  key={idx}
                  activeOpacity={0.8}
                  onPress={() => handleSelectSuggested(item)}
                >
                  <Card style={styles.suggestedCard} bordered>
                    <Text variant="scripture" style={[styles.suggestedText, { marginBottom: spacing.xs }]}>
                      "{cleanVerseText(item.text)}"
                    </Text>
                    <Text variant="bodySmall" color="primary" style={{ fontWeight: 'bold', textAlign: 'right' }}>
                      — {getBookName(item.bookNumber, currentVersionId)} {item.chapter}:{item.verseNumber}
                    </Text>
                  </Card>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Mode 2: Custom Pickers */}
          {selectorMode === 'custom' && (
            <View style={{ gap: spacing.md }}>
              <Text variant="bodySmall" color="textSecondary">
                Enter coordinates for any verse in the Bible. It will be fetched offline from your current translation ({getVersionAbbreviation(currentVersionId)}).
              </Text>

              {/* Book Picker list */}
              <Text variant="bodySmall" style={{ fontWeight: 'bold' }}>
                Select Book:
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: spacing.xs, paddingBottom: spacing.xs }}
              >
                {Object.entries(BOOK_NAMES).map(([numStr, name]) => {
                  const num = parseInt(numStr);
                  const isSelected = customBookNum === num;
                  return (
                    <TouchableOpacity
                      key={num}
                      onPress={() => setCustomBookNum(num)}
                      style={[
                        styles.bookChip,
                        {
                          backgroundColor: isSelected ? colors.primary : colors.surface,
                          borderColor: colors.border,
                          borderWidth: 1,
                          borderRadius: borderRadius.full,
                          paddingHorizontal: spacing.base,
                          paddingVertical: spacing.xs,
                        }
                      ]}
                    >
                      <Text
                        variant="caption"
                        style={{ fontWeight: 'bold' }}
                        color={isSelected ? 'inverse' : 'textPrimary'}
                      >
                        {getBookName(num, currentVersionId)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* Chapter and Verse Numbers */}
              <View style={styles.numericRow}>
                <View style={{ flex: 1, gap: spacing.xs }}>
                  <Text variant="bodySmall" style={{ fontWeight: 'bold' }}>
                    Chapter Number:
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        color: colors.textPrimary,
                        borderRadius: borderRadius.md,
                        padding: spacing.sm,
                      }
                    ]}
                    keyboardType="numeric"
                    value={customChapter}
                    onChangeText={setCustomChapter}
                    placeholder="e.g. 3"
                    placeholderTextColor={colors.textTertiary}
                  />
                </View>

                <View style={{ flex: 1, gap: spacing.xs }}>
                  <Text variant="bodySmall" style={{ fontWeight: 'bold' }}>
                    Verse Number:
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        color: colors.textPrimary,
                        borderRadius: borderRadius.md,
                        padding: spacing.sm,
                      }
                    ]}
                    keyboardType="numeric"
                    value={customVerse}
                    onChangeText={setCustomVerse}
                    placeholder="e.g. 16"
                    placeholderTextColor={colors.textTertiary}
                  />
                </View>
              </View>

              <Button
                label="Save Custom Promise Verse"
                onPress={handleSaveCustom}
                loading={savingCustom}
                style={{ marginTop: spacing.md }}
              />
            </View>
          )}

        </View>
      </BottomSheet>
      {/* ─── CHURCH CALENDAR IMPORT SHEET ─── */}
      <BottomSheet
        visible={showImportSheet}
        onClose={() => setShowImportSheet(false)}
        title="Import Church Calendar"
        maxHeight="88%"
      >
        {showImportSheet && (
          <ChurchImportSheet
            defaultYear={currentYear}
            onImported={handleChurchCalendarImported}
            onSynced={() => loadProgressAndPromises()}
          />
        )}
      </BottomSheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
  },
  sectionTitle: {
    fontWeight: 'bold',
    marginLeft: 8,
  },
  promiseCard: {
    width: '100%',
    padding: 16,
  },
  promiseHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
  },
  goldBadge: {
    flexShrink: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  silverBadge: {
    flexShrink: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  promiseText: {
    fontStyle: 'italic',
    lineHeight: 24,
    fontSize: 16,
  },
  promiseFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  readLink: {
    fontWeight: 'bold',
    textDecorationLine: 'underline',
  },
  emptyPromiseContainer: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  tabBar: {
    flexDirection: 'row',
    padding: 4,
    width: '100%',
  },
  tabItem: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestedCard: {
    padding: 12,
    width: '100%',
  },
  suggestedText: {
    fontSize: 14,
    lineHeight: 20,
    fontStyle: 'italic',
  },
  bookChip: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  numericRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  input: {
    borderWidth: 1,
    fontSize: 16,
    textAlign: 'center',
  },
  selectedDateHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  todayChip: {
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
  },
  dateReadingCard: {
    padding: 16,
  },
  statusBadge: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  planBannerCard: {
    padding: 14,
  },
  planLinkChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
});

