import React, { useState, useMemo } from 'react';
import {
  View,
  StyleSheet,
  TouchableOpacity,
  Modal,
  Switch,
  TextInput,
  ScrollView,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme';
import { Text } from '../ui/Text';
import { Card } from '../ui/Card';
import { Button } from '../ui/Button';
import { Ionicons } from '@expo/vector-icons';
import { format, parseISO } from 'date-fns';
import {
  READING_PLAN_DEFINITIONS,
  PlanType,
  ReadingPlan,
  ReadingPlanDay,
  getSchedulePreview,
  getAllPlanDays,
} from '../../services/readingPlanService';
import { firstUnreadChapter, formatDayProgress } from '../../services/readingPlanProgress';
import { getBookAbbreviation } from '../../utils/bookTranslations';
import { REPEAT_INTERVAL_OPTIONS } from '../../services/reminderSchedule';

interface ReadingPlanSectionProps {
  plan: ReadingPlan | null;
  todayReading: ReadingPlanDay | null;
  /** Earlier days of the plan that are not done yet, oldest first */
  pendingDays?: ReadingPlanDay[];
  /** The next days after today, so they can be read early */
  upcomingDays?: ReadingPlanDay[];
  onStartPlan: (
    type: PlanType,
    reminderTime: string | null,
    reminderEnabled: boolean,
    customConfig?: {
      title?: string;
      durationDays?: number;
      scope?: 'whole' | 'nt' | 'ot' | 'gospels' | 'wisdom';
      startDate?: string;
    },
    reminderRepeatHours?: number | null
  ) => Promise<void>;
  onCompleteDay: (dayNumber: number) => Promise<void>;
  /** Mark one chapter of a day read or unread (seq = position within the day) */
  onToggleChapter: (dayNumber: number, seq: number, isRead: boolean) => Promise<void>;
  onCancelPlan: () => void | Promise<void>;
  onUpdateReminder: (enabled: boolean, time: string | null, repeatHours?: number | null) => Promise<void>;
  onNavigateToReading: (bookNumber: number, chapter: number) => void;
}

const SCOPE_OPTIONS: { id: 'whole' | 'nt' | 'ot' | 'gospels' | 'wisdom'; label: string }[] = [
  { id: 'whole', label: '📖 Complete Bible (66 Books)' },
  { id: 'nt', label: '✝️ New Testament (27 Books)' },
  { id: 'ot', label: '📜 Old Testament (39 Books)' },
  { id: 'gospels', label: '🕊️ Gospels & Acts' },
  { id: 'wisdom', label: '💎 Psalms & Wisdom' },
];

/** Parse 'HH:mm'; null when missing or invalid */
function parseTime24(time24: string | null | undefined): { h: number; m: number } | null {
  if (!time24) return null;
  const [hStr, mStr] = time24.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return { h, m };
}

/** "7:30 AM" for '07:30'; null when no time is set */
export function formatTo12Hour(time24: string | null | undefined): string | null {
  const t = parseTime24(time24);
  if (!t) return null;
  const period = t.h >= 12 ? 'PM' : 'AM';
  const displayH = t.h % 12 || 12;
  return `${displayH}:${t.m.toString().padStart(2, '0')} ${period}`;
}

/** The current time rounded up to the next 5 minutes: where the steppers start when no time is set */
function nextFiveMinuteSlot(): { h: number; m: number } {
  const d = new Date();
  const total = Math.ceil((d.getHours() * 60 + d.getMinutes() + 1) / 5) * 5;
  return { h: Math.floor(total / 60) % 24, m: total % 60 };
}

/**
 * Custom Time Selector Component
 * Allows user to set ANY hour and minute (with steppers, AM/PM, and quick presets).
 * `value` null means no time picked yet: it shows "--:--" and nothing is saved
 * until the user changes it.
 */
export function CustomTimeSelector({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (time24: string) => void;
}) {
  const { colors, spacing, borderRadius } = useTheme();

  const picked = parseTime24(value);
  const base = picked ?? nextFiveMinuteSlot();
  const rawH = base.h;
  const rawM = base.m;

  const isPM = rawH >= 12;
  const hour12 = rawH % 12 || 12;
  const minute = rawM;

  const updateTime = (h12: number, m: number, pm: boolean) => {
    let finalH = h12;
    if (pm && finalH < 12) finalH += 12;
    if (!pm && finalH === 12) finalH = 0;
    const time24 = `${finalH.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
    onChange(time24);
  };

  const handleHourStep = (delta: number) => {
    let newH = hour12 + delta;
    if (newH < 1) newH = 12;
    if (newH > 12) newH = 1;
    updateTime(newH, minute, isPM);
  };

  const handleMinuteStep = (delta: number) => {
    let newM = minute + delta;
    if (newM < 0) newM = 55;
    if (newM >= 60) newM = 0;
    updateTime(hour12, newM, isPM);
  };

  const togglePeriod = (targetPM: boolean) => {
    if (!picked || targetPM !== isPM) {
      updateTime(hour12, minute, targetPM);
    }
  };

  const presets = [
    { label: '06:00 AM', time24: '06:00' },
    { label: '07:30 AM', time24: '07:30' },
    { label: '08:00 AM', time24: '08:00' },
    { label: '12:00 PM', time24: '12:00' },
    { label: '08:00 PM', time24: '20:00' },
    { label: '09:30 PM', time24: '21:30' },
  ];

  return (
    <View style={styles.timeSelectorWrap}>
      {/* Visual Clock Stepper Box */}
      <View
        style={[
          styles.timeStepperBox,
          { backgroundColor: colors.surface, borderColor: colors.border, borderRadius: borderRadius.md },
        ]}
      >
        {/* Hour Control */}
        <View style={styles.timeUnitCol}>
          <TouchableOpacity
            style={[styles.stepperBtn, { backgroundColor: colors.surfaceElevated }]}
            onPress={() => handleHourStep(1)}
          >
            <Ionicons name="chevron-up" size={18} color={colors.primary} />
          </TouchableOpacity>
          <Text variant="h1" style={{ fontWeight: '700', minWidth: 44, textAlign: 'center' }}>
            {picked ? hour12.toString().padStart(2, '0') : '--'}
          </Text>
          <TouchableOpacity
            style={[styles.stepperBtn, { backgroundColor: colors.surfaceElevated }]}
            onPress={() => handleHourStep(-1)}
          >
            <Ionicons name="chevron-down" size={18} color={colors.primary} />
          </TouchableOpacity>
          <Text variant="caption" color="textTertiary" style={{ marginTop: 2, fontSize: 10 }}>
            HOUR
          </Text>
        </View>

        <Text variant="h1" style={{ fontWeight: '700', marginBottom: 14 }}>
          :
        </Text>

        {/* Minute Control */}
        <View style={styles.timeUnitCol}>
          <TouchableOpacity
            style={[styles.stepperBtn, { backgroundColor: colors.surfaceElevated }]}
            onPress={() => handleMinuteStep(5)}
          >
            <Ionicons name="chevron-up" size={18} color={colors.primary} />
          </TouchableOpacity>
          <Text variant="h1" style={{ fontWeight: '700', minWidth: 44, textAlign: 'center' }}>
            {picked ? minute.toString().padStart(2, '0') : '--'}
          </Text>
          <TouchableOpacity
            style={[styles.stepperBtn, { backgroundColor: colors.surfaceElevated }]}
            onPress={() => handleMinuteStep(-5)}
          >
            <Ionicons name="chevron-down" size={18} color={colors.primary} />
          </TouchableOpacity>
          <Text variant="caption" color="textTertiary" style={{ marginTop: 2, fontSize: 10 }}>
            MIN
          </Text>
        </View>

        {/* AM / PM Toggle */}
        <View style={styles.ampmCol}>
          <TouchableOpacity
            style={[
              styles.ampmBtn,
              picked && !isPM ? { backgroundColor: colors.primary } : { backgroundColor: colors.surfaceElevated },
            ]}
            onPress={() => togglePeriod(false)}
          >
            <Text
              variant="caption"
              style={{ fontWeight: 'bold' }}
              color={picked && !isPM ? 'inverse' : 'textPrimary'}
            >
              AM
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.ampmBtn,
              picked && isPM ? { backgroundColor: colors.primary } : { backgroundColor: colors.surfaceElevated },
            ]}
            onPress={() => togglePeriod(true)}
          >
            <Text
              variant="caption"
              style={{ fontWeight: 'bold' }}
              color={picked && isPM ? 'inverse' : 'textPrimary'}
            >
              PM
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Quick Select Presets */}
      <View style={styles.presetChipsRow}>
        {presets.map((p) => {
          const isSelected = value === p.time24;
          return (
            <TouchableOpacity
              key={p.time24}
              onPress={() => onChange(p.time24)}
              style={[
                styles.presetChip,
                {
                  backgroundColor: isSelected ? colors.primary + '25' : colors.surface,
                  borderColor: isSelected ? colors.primary : colors.border,
                },
              ]}
            >
              <Text
                variant="caption"
                style={{ fontSize: 11, fontWeight: isSelected ? '700' : '500' }}
                color={isSelected ? 'primary' : 'textSecondary'}
              >
                {p.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

function repeatLabel(hours: number): string {
  return hours === 1 ? 'Every hour' : `Every ${hours} hours`;
}

/**
 * "Keep reminding me until today's reading is done": Off, or repeat every
 * 1, 2 or 3 hours from the reminder time until midnight.
 */
function RepeatUntilDoneSelector({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (hours: number | null) => void;
}) {
  const { colors } = useTheme();
  const options: (number | null)[] = [null, ...REPEAT_INTERVAL_OPTIONS];
  return (
    <View style={{ marginTop: 12 }}>
      <Text variant="bodySmall" style={{ fontWeight: 'bold' }}>
        Keep reminding me until today's reading is done
      </Text>
      <Text variant="caption" color="textTertiary" style={{ marginTop: 2 }}>
        Repeats from your reminder time until midnight, and stops as soon as every chapter of the day is read.
      </Text>
      <View style={styles.presetChipsRow}>
        {options.map((hours) => {
          const selected = value === hours;
          return (
            <TouchableOpacity
              key={String(hours)}
              onPress={() => onChange(hours)}
              style={[
                styles.presetChip,
                {
                  backgroundColor: selected ? colors.primary + '25' : colors.surface,
                  borderColor: selected ? colors.primary : colors.border,
                },
              ]}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
            >
              <Text
                variant="caption"
                style={{ fontSize: 11, fontWeight: selected ? '700' : '500' }}
                color={selected ? 'primary' : 'textSecondary'}
              >
                {hours === null ? 'Off' : repeatLabel(hours)}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

/** "Mon, 10 Nov" for a 'yyyy-MM-dd' plan date */
function formatPlanDate(dateKey?: string): string | null {
  if (!dateKey) return null;
  try {
    return format(parseISO(dateKey), 'EEE, d MMM');
  } catch {
    return dateKey;
  }
}

/** Number of pending days shown before "Show all" */
const PENDING_PREVIEW_COUNT = 3;

const DONE_GREEN = '#4E9F3D';
const PENDING_AMBER = '#E5A93C';

/** Where "Read" opens: the first chapter of the day not read yet */
function readTarget(day: ReadingPlanDay): { bookNumber: number; chapter: number } {
  const next = day.chapters && day.chapters.length > 0 ? firstUnreadChapter(day.chapters) : null;
  return next ?? { bookNumber: day.bookNumber, chapter: day.startChapter };
}

/** "1 of 3 read" when the day has several chapters, else null */
function progressLabel(day: ReadingPlanDay): string | null {
  if (!day.chapterCount || day.chapterCount < 2) return null;
  return formatDayProgress({ read: day.chaptersRead ?? 0, total: day.chapterCount });
}

/** One chip per chapter of a day; tapping a chip marks that chapter read or unread */
function ChapterChips({
  day,
  onToggle,
}: {
  day: ReadingPlanDay;
  onToggle: (seq: number, isRead: boolean) => void;
}) {
  const { colors } = useTheme();
  if (!day.chapters || day.chapters.length < 2) return null;
  return (
    <View style={styles.chapterChipRow}>
      {day.chapters.map((c) => {
        const read = day.isCompleted || c.isRead;
        const name = `${getBookAbbreviation(c.bookNumber)} ${c.chapter}`;
        return (
          <TouchableOpacity
            key={c.seq}
            onPress={() => onToggle(c.seq, !read)}
            style={[
              styles.chapterChip,
              {
                backgroundColor: read ? DONE_GREEN + '20' : colors.surfaceElevated,
                borderColor: read ? DONE_GREEN : colors.border,
              },
            ]}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: read }}
            accessibilityLabel={`${name}, ${read ? 'read' : 'not read'}`}
            hitSlop={{ top: 4, bottom: 4, left: 2, right: 2 }}
          >
            <Ionicons
              name={read ? 'checkmark-circle' : 'ellipse-outline'}
              size={14}
              color={read ? DONE_GREEN : colors.textTertiary}
            />
            <Text
              variant="caption"
              style={{ fontWeight: '600', color: read ? DONE_GREEN : colors.textPrimary }}
            >
              {name}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

interface PlanDayRowProps {
  day: ReadingPlanDay;
  onRead: () => void;
  onMarkDone: () => void;
  onToggleChapter: (seq: number, isRead: boolean) => void;
}

/** One plan day: day number, date, passage, and Read / Done actions */
function PlanDayRow({ day, onRead, onMarkDone, onToggleChapter }: PlanDayRowProps) {
  const { colors } = useTheme();
  const [showChapters, setShowChapters] = useState(false);
  const dateLabel = formatPlanDate(day.scheduledDate);
  const passage = day.readingLabel || `${day.bookName} ${day.startChapter}`;
  const progress = progressLabel(day);
  const partial = !day.isCompleted && (day.chaptersRead ?? 0) > 0;

  return (
    <View
      style={[
        styles.scheduleItemCard,
        {
          backgroundColor: colors.surface,
          borderColor: day.isCompleted ? '#4E9F3D50' : colors.border,
          flexWrap: 'wrap',
        },
      ]}
    >
      <View style={{ flex: 1, marginRight: 8 }}>
        <Text
          variant="caption"
          style={{ fontWeight: 'bold', color: day.isCompleted ? '#4E9F3D' : colors.primary }}
        >
          Day {day.dayNumber}
          {dateLabel ? (
            <Text variant="caption" color="textTertiary" style={{ fontWeight: 'normal' }}>
              {'  •  '}
              {dateLabel}
            </Text>
          ) : null}
        </Text>
        <Text variant="body" style={{ fontWeight: '600', marginTop: 2 }}>
          {passage}
        </Text>
        {progress && (
          <TouchableOpacity
            onPress={() => setShowChapters((v) => !v)}
            style={styles.progressToggle}
            accessibilityRole="button"
            accessibilityLabel={`${progress}. ${showChapters ? 'Hide' : 'Show'} chapters`}
          >
            <Text
              variant="caption"
              style={{
                fontWeight: '700',
                color: day.isCompleted ? DONE_GREEN : partial ? PENDING_AMBER : colors.textSecondary,
              }}
            >
              {progress}
            </Text>
            <Ionicons
              name={showChapters ? 'chevron-up' : 'chevron-down'}
              size={12}
              color={colors.textTertiary}
            />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.dayRowActions}>
        <TouchableOpacity
          style={[styles.smallActionBtn, { backgroundColor: colors.primary + '20' }]}
          onPress={onRead}
          accessibilityRole="button"
          accessibilityLabel={`Read day ${day.dayNumber}: ${passage}`}
        >
          <Ionicons name="book-outline" size={14} color={colors.primary} />
          <Text variant="caption" color="primary" style={{ fontWeight: 'bold' }}>
            Read
          </Text>
        </TouchableOpacity>

        {day.isCompleted ? (
          <View style={styles.doneCheck} accessibilityLabel={`Day ${day.dayNumber} done`}>
            <Ionicons name="checkmark-circle" size={18} color="#4E9F3D" />
          </View>
        ) : (
          <TouchableOpacity
            style={[styles.smallActionBtn, { backgroundColor: colors.surfaceElevated }]}
            onPress={onMarkDone}
            accessibilityRole="button"
            accessibilityLabel={`Mark day ${day.dayNumber} as done`}
          >
            <Ionicons name="checkmark-outline" size={14} color={colors.textSecondary} />
            <Text variant="caption" color="textSecondary" style={{ fontWeight: '600' }}>
              Done
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {showChapters && (
        <View style={{ width: '100%' }}>
          <ChapterChips day={day} onToggle={onToggleChapter} />
        </View>
      )}
    </View>
  );
}

export function ReadingPlanSection({
  plan,
  todayReading,
  pendingDays = [],
  upcomingDays = [],
  onStartPlan,
  onCompleteDay,
  onToggleChapter,
  onCancelPlan,
  onUpdateReminder,
  onNavigateToReading,
}: ReadingPlanSectionProps) {
  const { colors, spacing, borderRadius } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const modalMaxHeight = Math.max(360, windowHeight - Math.max(insets.top, 16) - Math.max(insets.bottom, 16) - 24);

  // Selector modal state
  const [selectorVisible, setSelectorVisible] = useState(false);
  const [selectedPlanType, setSelectedPlanType] = useState<PlanType>('1_year');
  // No reminder until the user picks a time
  const [reminderTime, setReminderTime] = useState<string | null>(null);
  const [reminderEnabled, setReminderEnabled] = useState(false);
  const [reminderRepeatHours, setReminderRepeatHours] = useState<number | null>(null);

  // Edit Time Modal for active plan
  const [editTimeModalVisible, setEditTimeModalVisible] = useState(false);
  const [editTimeValue, setEditTimeValue] = useState<string | null>(plan?.reminderTime ?? null);
  const [editRepeatHours, setEditRepeatHours] = useState<number | null>(plan?.reminderRepeatHours ?? null);

  // Full Schedule Explorer Modal
  const [scheduleExplorerVisible, setScheduleExplorerVisible] = useState(false);
  const [allDays, setAllDays] = useState<ReadingPlanDay[]>([]);
  const [scheduleFilter, setScheduleFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [searchDayText, setSearchDayText] = useState('');

  // Pending (missed) days list: collapsed to the oldest few by default
  const [showAllPending, setShowAllPending] = useState(false);
  const visiblePendingDays = showAllPending
    ? pendingDays
    : pendingDays.slice(0, PENDING_PREVIEW_COUNT);

  // Custom Plan Generator State
  const [customTitle, setCustomTitle] = useState('My Bible Plan');
  const [customDaysStr, setCustomDaysStr] = useState('90');
  const [customScope, setCustomScope] = useState<'whole' | 'nt' | 'ot' | 'gospels' | 'wisdom'>('whole');

  // Load all days when schedule explorer opens
  const handleOpenScheduleExplorer = async () => {
    if (!plan) return;
    const days = await getAllPlanDays(plan.id);
    setAllDays(days);
    setScheduleExplorerVisible(true);
  };

  const clampCustomDays = (raw: string) => {
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n) || n < 1) return 30;
    return Math.min(1095, n);
  };

  const closeSelectorModal = () => {
    setSelectorVisible(false);
    setReminderTime(null);
    setReminderEnabled(false);
    setReminderRepeatHours(null);
    setCustomTitle('My Bible Plan');
    setCustomDaysStr('90');
    setCustomScope('whole');
  };

  const handleStart = async () => {
    let customConfig;
    if (selectedPlanType === 'custom') {
      const parsedDays = clampCustomDays(customDaysStr);
      customConfig = {
        title: customTitle.trim() || 'Custom Reading Planner',
        durationDays: parsedDays,
        scope: customScope,
      };
    }
    await onStartPlan(
      selectedPlanType,
      reminderEnabled ? reminderTime : null,
      reminderEnabled && !!reminderTime,
      customConfig,
      reminderEnabled && reminderTime ? reminderRepeatHours : null
    );
    closeSelectorModal();
  };

  /** Saving a picked time turns the reminder on */
  const handleSaveActiveReminderTime = async () => {
    if (!plan || !editTimeValue) return;
    await onUpdateReminder(true, editTimeValue, editRepeatHours);
    setEditTimeModalVisible(false);
  };

  const handleTurnOffReminder = async () => {
    if (!plan) return;
    await onUpdateReminder(false, plan.reminderTime);
    setEditTimeModalVisible(false);
  };

  const activeReminderLabel = plan ? formatTo12Hour(plan.reminderTime) : null;
  const activeReminderOn = !!plan?.reminderEnabled && !!activeReminderLabel;

  const planTypes: PlanType[] = [
    '1_year',
    'navigators_4track',
    'csb_90',
    '6_months',
    '3_months',
    '2_months',
    'custom',
  ];

  // Schedule preview computed only when the configuration modal is open
  const previewSchedule = useMemo(() => {
    if (!selectorVisible) return [];
    return getSchedulePreview(
      selectedPlanType,
      5,
      selectedPlanType === 'custom' ? clampCustomDays(customDaysStr) : undefined,
      selectedPlanType === 'custom' ? customScope : undefined
    );
  }, [selectorVisible, selectedPlanType, customDaysStr, customScope]);

  // Filtered days in Schedule Explorer
  const filteredDays = allDays.filter((d) => {
    if (scheduleFilter === 'pending' && d.isCompleted) return false;
    if (scheduleFilter === 'completed' && !d.isCompleted) return false;
    if (searchDayText.trim()) {
      const q = searchDayText.trim().toLowerCase();
      const matchesDay = d.dayNumber.toString().includes(q);
      const matchesLabel = (d.readingLabel || '').toLowerCase().includes(q);
      return matchesDay || matchesLabel;
    }
    return true;
  });

  return (
    <View style={styles.container}>
      {/* Section Title */}
      <View style={styles.sectionHeader}>
        <View style={styles.titleRow}>
          <Ionicons name="ribbon-outline" size={20} color={colors.primary} />
          <Text variant="h2" style={{ fontWeight: '700' }}>
            Bible Reading Planner
          </Text>
        </View>
        {plan && (
          <TouchableOpacity onPress={onCancelPlan}>
            <Text variant="caption" color="textTertiary">
              Switch Planner
            </Text>
          </TouchableOpacity>
        )}
      </View>

      {/* No active plan: prompt user to choose one */}
      {!plan ? (
        <Card style={styles.noPlanCard} bordered>
          <Text variant="h3" style={{ fontWeight: '700', marginBottom: 4 }}>
            Start a Reading Planner Journey
          </Text>
          <Text variant="bodySmall" color="textSecondary" style={{ marginBottom: spacing.md }}>
            Stay disciplined with structured plans (Navigators 4-Track, CSB 90-Day, 1 Year) or build a custom plan with daily notifications.
          </Text>

          <View style={{ gap: spacing.sm }}>
            {planTypes.map((type) => {
              const def = READING_PLAN_DEFINITIONS[type];
              return (
                <TouchableOpacity
                  key={type}
                  activeOpacity={0.8}
                  onPress={() => {
                    setSelectedPlanType(type);
                    setSelectorVisible(true);
                  }}
                  style={[
                    styles.planOptionCard,
                    {
                      backgroundColor: colors.surface,
                      borderColor: type === 'custom' ? colors.primary : colors.border,
                      borderRadius: borderRadius.md,
                      padding: spacing.md,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <View style={styles.planBadgeRow}>
                      <Text variant="h3" style={{ fontWeight: '700', color: colors.primary }}>
                        {def.title}
                      </Text>
                      <View style={[styles.durationBadge, { backgroundColor: colors.surfaceElevated }]}>
                        <Text variant="caption" color="primary" style={{ fontWeight: 'bold' }}>
                          {def.durationDays} Days
                        </Text>
                      </View>
                    </View>
                    <Text variant="bodySmall" color="textSecondary" style={{ marginTop: 2 }}>
                      {def.description}
                    </Text>
                    <View style={styles.metaBadgeRow}>
                      <Text variant="caption" color="textTertiary">
                        Scope: {def.scope}
                      </Text>
                      <Text variant="caption" color="gold" style={{ fontWeight: '600' }}>
                        {def.dailyPace}
                      </Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
                </TouchableOpacity>
              );
            })}
          </View>
        </Card>
      ) : (
        /* Active Plan Progress Card */
        <Card style={styles.activePlanCard} bordered>
          {/* Header */}
          <View style={styles.activePlanHeader}>
            <View style={{ flex: 1, marginRight: 10 }}>
              <Text variant="h3" style={{ fontWeight: '700', color: colors.primary }}>
                {plan.title}
              </Text>
              <Text variant="caption" color="textSecondary">
                Day {plan.currentDay} of {plan.durationDays} • {plan.completedDaysCount} days completed
              </Text>
            </View>
            <View style={[styles.percentBadge, { backgroundColor: colors.primary }]}>
              <Text variant="caption" color="inverse" style={{ fontWeight: 'bold' }}>
                {plan.progressPercentage}%
              </Text>
            </View>
          </View>

          {/* Progress Bar */}
          <View style={[styles.progressBarBg, { backgroundColor: colors.surfaceElevated }]}>
            <View
              style={[
                styles.progressBarFill,
                {
                  backgroundColor: colors.primary,
                  width: `${Math.max(4, Math.min(100, plan.progressPercentage))}%`,
                },
              ]}
            />
          </View>

          {/* TODAY'S READING SECTION */}
          {todayReading && (
            <View
              style={[
                styles.todayReadingBox,
                {
                  backgroundColor: colors.surface,
                  borderColor: todayReading.isCompleted ? '#4E9F3D50' : colors.border,
                  borderRadius: borderRadius.md,
                  padding: spacing.md,
                },
              ]}
            >
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 6,
                }}
              >
                <View style={styles.todayHeader}>
                  <Ionicons
                    name={todayReading.isCompleted ? 'checkmark-circle' : 'book'}
                    size={18}
                    color={todayReading.isCompleted ? '#4E9F3D' : colors.primary}
                  />
                  <Text
                    variant="bodySmall"
                    style={{
                      fontWeight: 'bold',
                      color: todayReading.isCompleted ? '#4E9F3D' : colors.primary,
                    }}
                  >
                    {todayReading.isCompleted
                      ? `DAY ${todayReading.dayNumber}: COMPLETED ✓`
                      : `TODAY'S READING • DAY ${todayReading.dayNumber}`}
                  </Text>
                </View>

                {/* Status Badge */}
                <View
                  style={[
                    styles.statusBadge,
                    todayReading.isCompleted
                      ? { backgroundColor: '#4E9F3D20', borderColor: '#4E9F3D' }
                      : { backgroundColor: '#E5A93C20', borderColor: '#E5A93C' },
                  ]}
                >
                  <Text
                    variant="caption"
                    style={{
                      color: todayReading.isCompleted ? '#4E9F3D' : '#E5A93C',
                      fontWeight: 'bold',
                      fontSize: 11,
                    }}
                  >
                    {todayReading.isCompleted
                      ? '✓ Completed'
                      : progressLabel(todayReading) && (todayReading.chaptersRead ?? 0) > 0
                      ? `⏳ ${progressLabel(todayReading)}`
                      : '⏳ Pending'}
                  </Text>
                </View>
              </View>

              <Text variant="h2" style={{ fontWeight: '700', marginVertical: 4 }}>
                {todayReading.readingLabel || `${todayReading.bookName} ${todayReading.startChapter}`}
              </Text>

              {/* Each chapter of today's reading can be marked on its own */}
              {progressLabel(todayReading) && (
                <View style={{ marginBottom: 4 }}>
                  <Text variant="caption" color="textSecondary" style={{ fontWeight: '600' }}>
                    {progressLabel(todayReading)} • tap a chapter to mark it
                  </Text>
                  <ChapterChips
                    day={todayReading}
                    onToggle={(seq, isRead) => onToggleChapter(todayReading.dayNumber, seq, isRead)}
                  />
                </View>
              )}

              {/* Actions for Today */}
              <View style={styles.actionRow}>
                <Button
                  label="Read Now 📖"
                  onPress={() => {
                    const target = readTarget(todayReading);
                    onNavigateToReading(target.bookNumber, target.chapter);
                  }}
                  variant="primary"
                  style={{ flex: 1 }}
                />

                <Button
                  label={todayReading.isCompleted ? 'Done ✓' : 'Mark Done ✓'}
                  onPress={() => onCompleteDay(todayReading.dayNumber)}
                  variant={todayReading.isCompleted ? 'secondary' : 'outline'}
                  disabled={todayReading.isCompleted}
                  style={{ flex: 1 }}
                />
              </View>
            </View>
          )}

          {/* PENDING: earlier days that are not done yet */}
          {pendingDays.length > 0 && (
            <View style={styles.daySection}>
              <View style={styles.todayHeader}>
                <Ionicons name="alert-circle-outline" size={18} color="#E5A93C" />
                <Text variant="bodySmall" style={{ fontWeight: 'bold', color: '#E5A93C', flexShrink: 1 }}>
                  Pending: not yet done ({pendingDays.length})
                </Text>
              </View>
              <Text variant="caption" color="textTertiary" style={styles.daySectionHint}>
                Earlier days of this plan you haven't finished. Partly read days show how far you got.
              </Text>
              <View style={styles.dayList}>
                {visiblePendingDays.map((day) => (
                  <PlanDayRow
                    key={day.id}
                    day={day}
                    onRead={() => {
                      const target = readTarget(day);
                      onNavigateToReading(target.bookNumber, target.chapter);
                    }}
                    onMarkDone={() => onCompleteDay(day.dayNumber)}
                    onToggleChapter={(seq, isRead) => onToggleChapter(day.dayNumber, seq, isRead)}
                  />
                ))}
              </View>
              {pendingDays.length > PENDING_PREVIEW_COUNT && (
                <TouchableOpacity
                  onPress={() => setShowAllPending((v) => !v)}
                  style={styles.showAllBtn}
                  accessibilityRole="button"
                >
                  <Text variant="caption" color="primary" style={{ fontWeight: '700' }}>
                    {showAllPending ? 'Show fewer' : `Show all ${pendingDays.length} pending days`}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* READ AHEAD: the next few days, so they can be read early */}
          {upcomingDays.length > 0 && (
            <View style={styles.daySection}>
              <View style={styles.todayHeader}>
                <Ionicons name="play-forward-outline" size={18} color={colors.primary} />
                <Text variant="bodySmall" color="primary" style={{ fontWeight: 'bold', flexShrink: 1 }}>
                  Read ahead
                </Text>
              </View>
              <Text variant="caption" color="textTertiary" style={styles.daySectionHint}>
                Coming up next. Read and mark them done early if you have time.
              </Text>
              <View style={styles.dayList}>
                {upcomingDays.map((day) => (
                  <PlanDayRow
                    key={day.id}
                    day={day}
                    onRead={() => {
                      const target = readTarget(day);
                      onNavigateToReading(target.bookNumber, target.chapter);
                    }}
                    onMarkDone={() => onCompleteDay(day.dayNumber)}
                    onToggleChapter={(seq, isRead) => onToggleChapter(day.dayNumber, seq, isRead)}
                  />
                ))}
              </View>
            </View>
          )}

          {/* Schedule Explorer Button */}
          <TouchableOpacity
            style={[
              styles.explorerBtn,
              { backgroundColor: colors.surfaceElevated, borderColor: colors.border },
            ]}
            onPress={handleOpenScheduleExplorer}
          >
            <Ionicons name="calendar-outline" size={18} color={colors.primary} />
            <Text variant="bodySmall" style={{ fontWeight: '600', flex: 1 }} color="textPrimary">
              View Full Schedule ({plan.durationDays} Days)
            </Text>
            <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
          </TouchableOpacity>

          {/* Reminder Setting & Edit Time Button */}
          <View style={[styles.reminderBar, { borderTopColor: colors.border }]}>
            <TouchableOpacity
              style={styles.reminderInfo}
              activeOpacity={0.7}
              onPress={() => {
                setEditTimeValue(plan.reminderTime);
                setEditRepeatHours(plan.reminderRepeatHours);
                setEditTimeModalVisible(true);
              }}
              accessibilityRole="button"
              accessibilityLabel={
                activeReminderOn
                  ? `Daily reminder at ${activeReminderLabel}. Change time`
                  : 'Reminder off. Set a time'
              }
            >
              <Ionicons
                name={activeReminderOn ? 'notifications' : 'notifications-off-outline'}
                size={18}
                color={activeReminderOn ? colors.primary : colors.textTertiary}
              />
              <View style={{ flex: 1, marginRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                  <Text variant="caption" color="textPrimary" style={{ fontWeight: '700' }}>
                    {activeReminderOn ? `Daily reminder: ${activeReminderLabel}` : 'Reminder: off. Set a time'}
                  </Text>
                  <Ionicons name="pencil" size={12} color={colors.primary} />
                </View>
                <Text variant="caption" color="textTertiary" style={{ fontSize: 10 }}>
                  {!activeReminderOn
                    ? 'No reminder until you pick a time'
                    : plan.reminderRepeatHours
                    ? `${repeatLabel(plan.reminderRepeatHours)} until the day's reading is done`
                    : 'Tap to change the time'}
                </Text>
              </View>
            </TouchableOpacity>
            {/* The switch only appears once a time has been picked */}
            {activeReminderLabel && (
              <Switch
                value={activeReminderOn}
                onValueChange={(val) => onUpdateReminder(val, plan.reminderTime)}
                trackColor={{ false: colors.surfaceElevated, true: colors.primary }}
              />
            )}
          </View>
        </Card>
      )}

      {/* MODAL 1: Start Plan Configuration Modal */}
      <Modal
        visible={selectorVisible}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={closeSelectorModal}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[
            styles.modalOverlay,
            {
              paddingTop: Math.max(insets.top, 12),
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                borderRadius: borderRadius.lg,
                maxHeight: modalMaxHeight,
              },
            ]}
          >
            <View style={[styles.modalHeader, { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}>
              <Text variant="h2" style={{ flex: 1, marginRight: 8 }}>
                Configure Reading Planner
              </Text>
              <TouchableOpacity
                onPress={closeSelectorModal}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 12 }}
              showsVerticalScrollIndicator={true}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled={true}
            >
              <Text variant="h3" color="primary" style={{ fontWeight: '700' }}>
                {READING_PLAN_DEFINITIONS[selectedPlanType]?.title}
              </Text>
              <Text variant="bodySmall" color="textSecondary" style={{ marginBottom: spacing.sm }}>
                {READING_PLAN_DEFINITIONS[selectedPlanType]?.description}
              </Text>

              {/* Curriculum Preview (First 5 Days) */}
              <View
                style={[
                  styles.previewContainer,
                  { backgroundColor: colors.surfaceElevated, borderColor: colors.border },
                ]}
              >
                <View style={styles.previewHeader}>
                  <Ionicons name="list-outline" size={15} color={colors.primary} />
                  <Text variant="caption" color="primary" style={{ fontWeight: '700', flexShrink: 1 }}>
                    CURRICULUM PREVIEW (FIRST 5 DAYS):
                  </Text>
                </View>
                {previewSchedule.map((p) => (
                  <View key={p.dayNumber} style={styles.previewRow}>
                    <Text variant="caption" style={{ fontWeight: '700', width: 48 }} color="textSecondary">
                      Day {p.dayNumber}:
                    </Text>
                    <Text variant="caption" color="textPrimary" style={{ flex: 1, fontWeight: '600' }}>
                      {p.readingLabel}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Custom Generator Form */}
              {selectedPlanType === 'custom' && (
                <View
                  style={[
                    styles.customForm,
                    { borderColor: colors.border, backgroundColor: colors.surface + '60' },
                  ]}
                >
                  <Text variant="bodySmall" style={{ fontWeight: 'bold', marginBottom: 4 }}>
                    Planner Name:
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        color: colors.textPrimary,
                      },
                    ]}
                    value={customTitle}
                    onChangeText={setCustomTitle}
                    placeholder="e.g. My 40-Day Gospel Journey"
                    placeholderTextColor={colors.textTertiary}
                  />

                  <Text variant="bodySmall" style={{ fontWeight: 'bold', marginTop: 8, marginBottom: 4 }}>
                    Total Duration (Days):
                  </Text>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: colors.surface,
                        borderColor: colors.border,
                        color: colors.textPrimary,
                      },
                    ]}
                    value={customDaysStr}
                    onChangeText={setCustomDaysStr}
                    keyboardType="numeric"
                    placeholder="e.g. 30, 45, 90, 180"
                    placeholderTextColor={colors.textTertiary}
                  />

                  <Text variant="bodySmall" style={{ fontWeight: 'bold', marginTop: 8, marginBottom: 4 }}>
                    Scripture Scope:
                  </Text>
                  <View style={{ gap: 4 }}>
                    {SCOPE_OPTIONS.map((sc) => (
                      <TouchableOpacity
                        key={sc.id}
                        onPress={() => setCustomScope(sc.id)}
                        style={[
                          styles.scopeOption,
                          {
                            backgroundColor:
                              customScope === sc.id ? colors.primary + '20' : colors.surface,
                            borderColor: customScope === sc.id ? colors.primary : colors.border,
                          },
                        ]}
                      >
                        <Ionicons
                          name={customScope === sc.id ? 'radio-button-on' : 'radio-button-off'}
                          size={16}
                          color={customScope === sc.id ? colors.primary : colors.textTertiary}
                        />
                        <Text
                          variant="caption"
                          style={{ fontWeight: customScope === sc.id ? 'bold' : 'normal', flexShrink: 1 }}
                          color={customScope === sc.id ? 'primary' : 'textPrimary'}
                        >
                          {sc.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}

              {/* Notification Reminder Switch */}
              <View style={styles.modalSwitchRow}>
                <View style={{ flex: 1, marginRight: 8 }}>
                  <Text variant="body" style={{ fontWeight: '600' }}>
                    Daily Scripture Reminder
                  </Text>
                  <Text variant="caption" color="textSecondary">
                    {reminderEnabled && reminderTime
                      ? `Reminder at ${formatTo12Hour(reminderTime)} with the day's reading`
                      : 'Reminder: off. Set a time'}
                  </Text>
                </View>
                <Switch
                  value={reminderEnabled}
                  onValueChange={setReminderEnabled}
                  trackColor={{ false: colors.surfaceElevated, true: colors.primary }}
                />
              </View>

              {/* Custom Notification Time Picker */}
              {reminderEnabled && (
                <View style={{ marginVertical: spacing.xs }}>
                  <Text variant="bodySmall" style={{ fontWeight: 'bold', marginBottom: 6 }}>
                    Choose Notification Time:
                  </Text>
                  <CustomTimeSelector value={reminderTime} onChange={setReminderTime} />
                  {!reminderTime && (
                    <Text variant="caption" color="textTertiary" style={{ marginTop: 6 }}>
                      Pick a time to turn the reminder on. Without one, no reminder is sent.
                    </Text>
                  )}
                  <RepeatUntilDoneSelector value={reminderRepeatHours} onChange={setReminderRepeatHours} />
                </View>
              )}
            </ScrollView>

            <View
              style={[
                styles.modalActions,
                {
                  marginTop: 0,
                  paddingHorizontal: 18,
                  paddingTop: 12,
                  paddingBottom: 16,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                },
              ]}
            >
              <Button
                label="Cancel"
                onPress={closeSelectorModal}
                variant="outline"
                style={{ flex: 1 }}
              />
              <Button
                label="Start Plan"
                onPress={handleStart}
                variant="primary"
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL 2: Change Reminder Time for Active Plan */}
      <Modal
        visible={editTimeModalVisible}
        transparent
        statusBarTranslucent
        animationType="fade"
        onRequestClose={() => setEditTimeModalVisible(false)}
      >
        <View
          style={[
            styles.modalOverlay,
            {
              paddingTop: Math.max(insets.top, 12),
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          <View
            style={[
              styles.modalCard,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                borderRadius: borderRadius.lg,
                maxHeight: modalMaxHeight,
              },
            ]}
          >
            <View style={[styles.modalHeader, { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}>
              <Text variant="h3" style={{ fontWeight: '700', flex: 1, marginRight: 8 }}>
                Set Notification Time
              </Text>
              <TouchableOpacity
                onPress={() => setEditTimeModalVisible(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ flexShrink: 1 }}
              contentContainerStyle={{ paddingHorizontal: 18, paddingVertical: 12 }}
              showsVerticalScrollIndicator={true}
              keyboardShouldPersistTaps="handled"
            >
              <Text variant="caption" color="textSecondary" style={{ marginBottom: 10 }}>
                Select the exact time of day when you want your daily Bible reading reminder to fire.
              </Text>

              <CustomTimeSelector value={editTimeValue} onChange={setEditTimeValue} />
              <RepeatUntilDoneSelector value={editRepeatHours} onChange={setEditRepeatHours} />
            </ScrollView>

            <View
              style={[
                styles.modalActions,
                {
                  marginTop: 0,
                  paddingHorizontal: 18,
                  paddingTop: 12,
                  paddingBottom: 16,
                  borderTopWidth: StyleSheet.hairlineWidth,
                  borderTopColor: colors.border,
                },
              ]}
            >
              {activeReminderOn ? (
                <Button
                  label="Turn Off"
                  onPress={handleTurnOffReminder}
                  variant="outline"
                  style={{ flex: 1 }}
                />
              ) : (
                <Button
                  label="Cancel"
                  onPress={() => setEditTimeModalVisible(false)}
                  variant="outline"
                  style={{ flex: 1 }}
                />
              )}
              <Button
                label="Save Time"
                onPress={handleSaveActiveReminderTime}
                variant="primary"
                disabled={!editTimeValue}
                style={{ flex: 1 }}
              />
            </View>
          </View>
        </View>
      </Modal>

      {/* MODAL 3: Full Schedule Explorer */}
      <Modal
        visible={scheduleExplorerVisible}
        transparent
        statusBarTranslucent
        animationType="slide"
        onRequestClose={() => setScheduleExplorerVisible(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={[
            styles.modalOverlay,
            {
              paddingTop: Math.max(insets.top, 12),
              paddingBottom: Math.max(insets.bottom, 12),
            },
          ]}
        >
          <View
            style={[
              styles.explorerModalContent,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                borderRadius: borderRadius.lg,
                height: modalMaxHeight,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <Text variant="h2" numberOfLines={2}>{plan?.title || 'Reading Plan'}</Text>
                <Text variant="caption" color="textSecondary">
                  Full Schedule • {allDays.length} Days
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => setScheduleExplorerVisible(false)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Filter Tabs & Search */}
            <View style={styles.filterBar}>
              <View style={styles.filterTabs}>
                {(['all', 'pending', 'completed'] as const).map((tab) => {
                  const isSelected = scheduleFilter === tab;
                  return (
                    <TouchableOpacity
                      key={tab}
                      onPress={() => setScheduleFilter(tab)}
                      style={[
                        styles.filterTabBtn,
                        isSelected && {
                          backgroundColor: colors.primary,
                          borderColor: colors.primary,
                        },
                      ]}
                    >
                      <Text
                        variant="caption"
                        style={{ fontWeight: 'bold' }}
                        color={isSelected ? 'inverse' : 'textSecondary'}
                      >
                        {tab === 'all'
                          ? `All (${allDays.length})`
                          : tab === 'pending'
                          ? `Pending (${allDays.filter((d) => !d.isCompleted).length})`
                          : `Done (${allDays.filter((d) => d.isCompleted).length})`}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TextInput
                style={[
                  styles.searchDayInput,
                  {
                    backgroundColor: colors.surface,
                    borderColor: colors.border,
                    color: colors.textPrimary,
                  },
                ]}
                value={searchDayText}
                onChangeText={setSearchDayText}
                placeholder="Search day or book (e.g. 4, Matthew)..."
                placeholderTextColor={colors.textTertiary}
              />
            </View>

            {/* Schedule List */}
            <FlatList
              data={filteredDays}
              keyExtractor={(item) => item.id}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={{ paddingVertical: 8, gap: 8 }}
              renderItem={({ item }) => (
                <View
                  style={[
                    styles.scheduleItemCard,
                    {
                      backgroundColor: colors.surface,
                      borderColor: item.isCompleted ? '#4E9F3D50' : colors.border,
                    },
                  ]}
                >
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text
                        variant="caption"
                        style={{
                          fontWeight: 'bold',
                          color: item.isCompleted ? '#4E9F3D' : colors.primary,
                        }}
                      >
                        Day {item.dayNumber}
                      </Text>
                      {item.scheduledDate && (
                        <Text variant="caption" color="textTertiary">
                          • {item.scheduledDate}
                        </Text>
                      )}
                    </View>
                    <Text variant="body" style={{ fontWeight: '600', marginTop: 2 }}>
                      {item.readingLabel}
                    </Text>
                    {!item.isCompleted && (item.chaptersRead ?? 0) > 0 && progressLabel(item) && (
                      <Text variant="caption" style={{ fontWeight: '700', color: PENDING_AMBER }}>
                        {progressLabel(item)}
                      </Text>
                    )}
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TouchableOpacity
                      style={[styles.smallActionBtn, { backgroundColor: colors.primary + '20' }]}
                      onPress={() => {
                        setScheduleExplorerVisible(false);
                        const target = readTarget(item);
                        onNavigateToReading(target.bookNumber, target.chapter);
                      }}
                    >
                      <Ionicons name="book-outline" size={14} color={colors.primary} />
                      <Text variant="caption" color="primary" style={{ fontWeight: 'bold' }}>
                        Read
                      </Text>
                    </TouchableOpacity>

                    {!item.isCompleted ? (
                      <TouchableOpacity
                        style={[styles.smallActionBtn, { backgroundColor: colors.surfaceElevated }]}
                        onPress={async () => {
                          await onCompleteDay(item.dayNumber);
                          const updated = await getAllPlanDays(plan!.id);
                          setAllDays(updated);
                        }}
                      >
                        <Ionicons name="checkmark-outline" size={14} color={colors.textSecondary} />
                        <Text variant="caption" color="textSecondary" style={{ fontWeight: '600' }}>
                          Done
                        </Text>
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.doneCheck}>
                        <Ionicons name="checkmark-circle" size={18} color="#4E9F3D" />
                      </View>
                    )}
                  </View>
                </View>
              )}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  noPlanCard: {
    padding: 16,
  },
  planOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
  },
  planBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginRight: 8,
  },
  durationBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
  },
  metaBadgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
    paddingRight: 8,
  },
  activePlanCard: {
    padding: 16,
  },
  activePlanHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  percentBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  progressBarBg: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 14,
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  todayReadingBox: {
    borderWidth: 1,
    marginBottom: 12,
  },
  daySection: {
    marginBottom: 12,
  },
  daySectionHint: {
    marginTop: 2,
    marginBottom: 8,
  },
  dayList: {
    gap: 8,
  },
  dayRowActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  showAllBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 8,
  },
  todayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  statusBadge: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  explorerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginBottom: 12,
  },
  reminderBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
  },
  reminderInfo: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginRight: 8,
  },
  timeSelectorWrap: {
    gap: 8,
  },
  timeStepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingVertical: 12,
    borderWidth: 1,
  },
  timeUnitCol: {
    alignItems: 'center',
  },
  stepperBtn: {
    padding: 6,
    borderRadius: 6,
  },
  ampmCol: {
    gap: 6,
    marginLeft: 8,
  },
  ampmBtn: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    alignItems: 'center',
  },
  presetChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 4,
  },
  presetChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
  },
  previewContainer: {
    borderWidth: 1,
    borderRadius: 8,
    padding: 10,
    marginVertical: 10,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  previewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 2,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  modalCard: {
    borderWidth: 1,
    borderRadius: 16,
    overflow: 'hidden',
    width: '100%',
  },
  explorerModalContent: {
    borderWidth: 1,
    padding: 16,
    borderRadius: 16,
    overflow: 'hidden',
    width: '100%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  customForm: {
    borderWidth: 1,
    padding: 12,
    borderRadius: 10,
    marginVertical: 10,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 14,
  },
  scopeOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  modalSwitchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginVertical: 10,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 16,
  },
  filterBar: {
    gap: 8,
    marginVertical: 10,
  },
  filterTabs: {
    flexDirection: 'row',
    gap: 6,
  },
  filterTabBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  searchDayInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
  },
  scheduleItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderRadius: 8,
    borderWidth: 1,
  },
  smallActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  progressToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 4,
    alignSelf: 'flex-start',
  },
  chapterChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  chapterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: 14,
    borderWidth: 1,
  },
  doneCheck: {
    paddingHorizontal: 6,
  },
});
