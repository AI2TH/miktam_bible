import { getDatabase, runWriteTransaction } from './database';
import { generateUUID } from '../utils/uuid';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import {
  eventDedupKey,
  todoDedupKey,
  type ValidatedChurchCalendar,
} from './churchCalendarImport';

export interface CalendarTodo {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  isCompleted: boolean;
  createdAt: string;
}

export interface CalendarEvent {
  id: string;
  date: string; // YYYY-MM-DD
  title: string;
  eventTime?: string; // e.g. "10:00 AM"
  location?: string;
  notes?: string;
  reminderEnabled: boolean;
  createdAt: string;
  /** False when the user saved with reminderEnabled=true while OS notifications are denied */
  reminderScheduled?: boolean;
}

/** Get all to-do items for a specific date */
export async function getTodosForDate(date: string): Promise<CalendarTodo[]> {
  try {
    const db = getDatabase();
    const rows = await db.getAllAsync<any>(
      'SELECT * FROM calendar_todos WHERE date = ? ORDER BY created_at ASC',
      [date]
    );
    return rows.map((r) => ({
      id: r.id,
      date: r.date,
      title: r.title,
      isCompleted: r.is_completed === 1,
      createdAt: r.created_at,
    }));
  } catch (e) {
    console.error('[calendarPlannerService] Failed to get todos:', e);
    return [];
  }
}

/** Add a new to-do task for a date */
export async function addTodo(date: string, title: string): Promise<CalendarTodo> {
  const db = getDatabase();
  const id = generateUUID();
  const now = new Date().toISOString();
  await db.runAsync(
    'INSERT INTO calendar_todos (id, date, title, is_completed, created_at) VALUES (?, ?, ?, 0, ?)',
    [id, date, title.trim(), now]
  );
  return {
    id,
    date,
    title: title.trim(),
    isCompleted: false,
    createdAt: now,
  };
}

/** Toggle completion state of a to-do item */
export async function toggleTodo(id: string, isCompleted: boolean): Promise<void> {
  try {
    const db = getDatabase();
    await db.runAsync('UPDATE calendar_todos SET is_completed = ? WHERE id = ?', [
      isCompleted ? 1 : 0,
      id,
    ]);
  } catch (e) {
    console.error('[calendarPlannerService] Failed to toggle todo:', e);
    throw e;
  }
}

/** Update an existing to-do item's title */
export async function updateTodo(id: string, title: string): Promise<void> {
  try {
    const db = getDatabase();
    await db.runAsync('UPDATE calendar_todos SET title = ? WHERE id = ?', [title.trim(), id]);
  } catch (e) {
    console.error('[calendarPlannerService] Failed to update todo:', e);
    throw e;
  }
}

/** Delete a to-do item */
export async function deleteTodo(id: string): Promise<void> {
  try {
    const db = getDatabase();
    await db.runAsync('DELETE FROM calendar_todos WHERE id = ?', [id]);
  } catch (e) {
    console.error('[calendarPlannerService] Failed to delete todo:', e);
    throw e;
  }
}

/** Get all scheduled events/meetings for a specific date (sorted chronologically) */
export async function getEventsForDate(date: string): Promise<CalendarEvent[]> {
  try {
    const db = getDatabase();
    const rows = await db.getAllAsync<any>(
      'SELECT * FROM calendar_events WHERE date = ? ORDER BY created_at ASC',
      [date]
    );
    return rows
      .map((r) => ({
        id: r.id,
        date: r.date,
        title: r.title,
        eventTime: r.event_time,
        location: r.location,
        notes: r.notes,
        reminderEnabled: r.reminder_enabled === 1,
        createdAt: r.created_at,
      }))
      .sort((a, b) => {
        if (!a.eventTime && !b.eventTime) return 0;
        if (!a.eventTime) return 1;
        if (!b.eventTime) return -1;
        const pa = parseEventTime(a.eventTime);
        const pb = parseEventTime(b.eventTime);
        return pa.hour * 60 + pa.minute - (pb.hour * 60 + pb.minute);
      });
  } catch (e) {
    console.error('[calendarPlannerService] Failed to get events:', e);
    return [];
  }
}

/** Update an existing scheduled church meeting / event */
export async function updateEvent(
  id: string,
  patch: Partial<Omit<CalendarEvent, 'id' | 'createdAt'>>
): Promise<{ reminderScheduled: boolean }> {
  const db = getDatabase();
  const existing = await db.getFirstAsync<any>('SELECT * FROM calendar_events WHERE id = ?', [id]);
  if (!existing) return { reminderScheduled: false };
  const nextDate = patch.date ?? existing.date;
  const nextTitle = (patch.title ?? existing.title).trim();
  if (!nextTitle) {
    throw new Error('Event title cannot be empty.');
  }
  const nextTime = patch.eventTime !== undefined ? patch.eventTime : existing.event_time;
  const nextLocation = patch.location !== undefined ? patch.location : existing.location;
  const nextNotes = patch.notes !== undefined ? patch.notes : existing.notes;
  const nextReminder = patch.reminderEnabled !== undefined ? patch.reminderEnabled : existing.reminder_enabled === 1;

  await db.runAsync(
    `UPDATE calendar_events
     SET date = ?, title = ?, event_time = ?, location = ?, notes = ?, reminder_enabled = ?
     WHERE id = ?`,
    [nextDate, nextTitle, nextTime || null, nextLocation || null, nextNotes || null, nextReminder ? 1 : 0, id]
  );

  let reminderScheduled = !nextReminder;
  if (Platform.OS !== 'web') {
    await Notifications.cancelScheduledNotificationAsync(eventReminderId(id)).catch(() => {});
    if (nextReminder) {
      reminderScheduled = await scheduleEventReminder(id, nextDate, nextTime || undefined, nextTitle, nextLocation || undefined, { prompt: true }).catch(() => false);
    }
  }
  return { reminderScheduled };
}

/** Schedule a church meeting / event */
export async function addEvent(
  event: Omit<CalendarEvent, 'id' | 'createdAt'>
): Promise<CalendarEvent> {
  const db = getDatabase();
  const id = generateUUID();
  const now = new Date().toISOString();

  await db.runAsync(
    `INSERT INTO calendar_events (id, date, title, event_time, location, notes, reminder_enabled, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      event.date,
      event.title.trim(),
      event.eventTime || null,
      event.location || null,
      event.notes || null,
      event.reminderEnabled ? 1 : 0,
      now,
    ]
  );

  // If reminder is enabled, prompt explicitly and schedule local notification
  let reminderScheduled = !event.reminderEnabled;
  if (event.reminderEnabled && Platform.OS !== 'web') {
    try {
      reminderScheduled = await scheduleEventReminder(id, event.date, event.eventTime, event.title, event.location, { prompt: true });
    } catch (err) {
      console.warn('[calendarPlannerService] Failed to schedule event reminder notification:', err);
      reminderScheduled = false;
    }
  }

  return {
    id,
    date: event.date,
    title: event.title.trim(),
    eventTime: event.eventTime,
    location: event.location,
    notes: event.notes,
    reminderEnabled: event.reminderEnabled,
    createdAt: now,
    reminderScheduled,
  };
}

/** Delete an event */
export async function deleteEvent(id: string): Promise<void> {
  try {
    const db = getDatabase();
    await db.runAsync('DELETE FROM calendar_events WHERE id = ?', [id]);
  } catch (e) {
    console.error('[calendarPlannerService] Failed to delete event:', e);
    throw e;
  }
  // Cancel the pending reminder so a deleted event does not still notify
  if (Platform.OS !== 'web') {
    try {
      await Notifications.cancelScheduledNotificationAsync(eventReminderId(id));
    } catch (e) {
      console.warn('[calendarPlannerService] Failed to cancel event reminder:', e);
    }
  }
}

/** Get dates within a range that have todos or events (for calendar day dots) */
export async function getCalendarBadgeDates(
  startDate: string,
  endDate: string
): Promise<{ todoDates: string[]; eventDates: string[] }> {
  try {
    const db = getDatabase();
    const todoRows = await db.getAllAsync<{ date: string }>(
      'SELECT DISTINCT date FROM calendar_todos WHERE date BETWEEN ? AND ?',
      [startDate, endDate]
    );
    const eventRows = await db.getAllAsync<{ date: string }>(
      'SELECT DISTINCT date FROM calendar_events WHERE date BETWEEN ? AND ?',
      [startDate, endDate]
    );

    return {
      todoDates: todoRows.map((r) => r.date),
      eventDates: eventRows.map((r) => r.date),
    };
  } catch (e) {
    console.error('[calendarPlannerService] Failed to get badge dates:', e);
    return { todoDates: [], eventDates: [] };
  }
}

export interface ChurchImportSummary {
  promisesSaved: number;
  eventsAdded: number;
  eventsSkipped: number;
  todosAdded: number;
  todosSkipped: number;
  /** Earliest YYYY-MM-DD event or todo date in the imported pack (used to jump calendar view) */
  firstDate?: string;
}

/**
 * Atomically import a validated church calendar bundle into SQLite:
 * - Saves yearly/monthly promise verses (overwriting same type + targetDate)
 * - Adds meetings/events & to-dos while skipping duplicates on re-import
 * - Schedules local reminders for future events after commit
 */
export async function importChurchCalendar(pack: ValidatedChurchCalendar): Promise<ChurchImportSummary> {
  const now = new Date().toISOString();
  const createdEvents: Array<{ id: string; date: string; time?: string; title: string; location?: string }> = [];
  let promisesSaved = 0;
  let eventsAdded = 0;
  let eventsSkipped = 0;
  let todosAdded = 0;
  let todosSkipped = 0;

  await runWriteTransaction(async (db) => {
    for (const p of pack.promises) {
      await db.runAsync(
        'DELETE FROM verse_calendar WHERE calendar_type = ? AND target_date = ?',
        [p.calendarType, p.targetDate]
      );
      await db.runAsync(
        `INSERT INTO verse_calendar (id, source, version_id, book_number, chapter, verse_number, calendar_type, target_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [generateUUID(), `church:${pack.churchName}`, p.versionId, p.bookNumber, p.chapter, p.verseNumber, p.calendarType, p.targetDate]
      );
      promisesSaved++;
    }

    const existingEvents = await db.getAllAsync<{ date: string; title: string; event_time: string | null }>(
      'SELECT date, title, event_time FROM calendar_events'
    );
    const seenEvents = new Set(existingEvents.map((e) => eventDedupKey(e.date, e.title, e.event_time)));

    for (const ev of pack.events) {
      const key = eventDedupKey(ev.date, ev.title, ev.eventTime);
      if (seenEvents.has(key)) {
        eventsSkipped++;
        continue;
      }
      seenEvents.add(key);
      const id = generateUUID();
      await db.runAsync(
        `INSERT INTO calendar_events (id, date, title, event_time, location, notes, reminder_enabled, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, ev.date, ev.title, ev.eventTime || null, ev.location || null, ev.notes || null, ev.reminderEnabled ? 1 : 0, now]
      );
      eventsAdded++;
      if (ev.reminderEnabled) {
        createdEvents.push({ id, date: ev.date, time: ev.eventTime, title: ev.title, location: ev.location });
      }
    }

    const existingTodos = await db.getAllAsync<{ date: string; title: string }>(
      'SELECT date, title FROM calendar_todos'
    );
    const seenTodos = new Set(existingTodos.map((t) => todoDedupKey(t.date, t.title)));

    for (const td of pack.todos) {
      const key = todoDedupKey(td.date, td.title);
      if (seenTodos.has(key)) {
        todosSkipped++;
        continue;
      }
      seenTodos.add(key);
      await db.runAsync(
        'INSERT INTO calendar_todos (id, date, title, is_completed, created_at) VALUES (?, ?, ?, 0, ?)',
        [generateUUID(), td.date, td.title, now]
      );
      todosAdded++;
    }
  });

  if (Platform.OS !== 'web') {
    const windowCutoffMs = Date.now() + IMPORTED_REMINDER_WINDOW_DAYS * 24 * 60 * 60 * 1000;
    const upcomingEvents = createdEvents
      .map((ev) => {
        const { hour, minute } = parseEventTime(ev.time);
        const [y, m, d] = ev.date.split('-').map(Number);
        return { ev, ms: new Date(y, m - 1, d, hour, minute).getTime() };
      })
      .filter((x) => x.ms > Date.now() && x.ms <= windowCutoffMs)
      .sort((a, b) => a.ms - b.ms)
      .slice(0, MAX_IMPORTED_REMINDERS);

    for (const { ev } of upcomingEvents) {
      try {
        await scheduleEventReminder(ev.id, ev.date, ev.time, ev.title, ev.location);
      } catch (err) {
        console.warn('[calendarPlannerService] Failed to schedule imported event reminder:', err);
      }
    }
  }

  const allDates = [
    ...pack.events.map((e) => e.date),
    ...pack.todos.map((t) => t.date),
  ]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const firstDate = allDates[0];

  return { promisesSaved, eventsAdded, eventsSkipped, todosAdded, todosSkipped, firstDate };
}

let eventResyncPromise: Promise<number> | null = null;

/** Re-schedule reminders for upcoming events within the next 14 days (capped at 15, sorted chronologically). */
export async function resyncUpcomingEventReminders(): Promise<number> {
  if (Platform.OS === 'web') return 0;
  if (eventResyncPromise) return eventResyncPromise;

  const run = async (): Promise<number> => {
    try {
      const { status } = await Notifications.getPermissionsAsync();
      if (status !== 'granted') return 0;
      const db = getDatabase();
      const nowMs = Date.now();
      const today = new Date(nowMs);
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      const cutoff = new Date(nowMs + IMPORTED_REMINDER_WINDOW_DAYS * 24 * 60 * 60 * 1000);
      const cutoffStr = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(cutoff.getDate()).padStart(2, '0')}`;

      const rows = await db.getAllAsync<any>(
        `SELECT id, date, event_time, title, location
         FROM calendar_events
         WHERE reminder_enabled = 1 AND date >= ? AND date <= ?`,
        [todayStr, cutoffStr]
      );
      const upcoming = rows
        .map((r) => {
          const { hour, minute } = parseEventTime(r.event_time || undefined);
          const [y, m, d] = String(r.date).split('-').map(Number);
          return { r, ms: new Date(y, m - 1, d, hour, minute).getTime() };
        })
        .filter((x) => x.ms > nowMs)
        .sort((a, b) => a.ms - b.ms)
        .slice(0, MAX_IMPORTED_REMINDERS);

      const existingAll = (await Notifications.getAllScheduledNotificationsAsync())
        .filter((n) => n.identifier?.startsWith(EVENT_REMINDER_PREFIX));
      const existingById = new Map(existingAll.map((n) => [n.identifier, n]));
      const keepIds = new Set(upcoming.map(({ r }) => eventReminderId(r.id)));

      // Cancel stale event reminders (deleted, disabled, edited to later date, or pushed out of window)
      for (const n of existingAll) {
        if (!keepIds.has(n.identifier)) {
          await Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {});
        }
      }

      let scheduled = 0;
      for (const { r } of upcoming) {
        await scheduleEventReminder(
          r.id,
          r.date,
          r.event_time || undefined,
          r.title,
          r.location || undefined,
          { existing: existingById.get(eventReminderId(r.id)) }
        ).catch(() => {});
        scheduled++;
      }
      return scheduled;
    } catch (e) {
      console.warn('[calendarPlannerService] Failed to resync event reminders:', e);
      return 0;
    }
  };

  eventResyncPromise = run().finally(() => {
    eventResyncPromise = null;
  });
  return eventResyncPromise;
}

/** Schedule a notification for an event */
const EVENT_REMINDER_PREFIX = 'event_';

function eventReminderId(eventId: string): string {
  return `${EVENT_REMINDER_PREFIX}${eventId}`;
}

const MAX_IMPORTED_REMINDERS = 15;
const IMPORTED_REMINDER_WINDOW_DAYS = 14;

/** Parse time strings like "10:00 AM", "10:00 AM - 12:00 PM", "9.30 AM", "7 PM", "10am", or "14:30" into 24h { hour, minute }. */
export function parseEventTime(timeStr?: string): { hour: number; minute: number } {
  if (!timeStr) return { hour: 9, minute: 0 };
  // Use the start time if a range like "10:00 AM - 12:00 PM" or "6:30 PM to 8:30 PM" is given
  const startPart = timeStr.trim().split(/\s*(?:[-–—]|\bto\b)\s*/i)[0]?.trim() || '';
  const match = startPart.match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(AM|PM)?$/i);
  if (!match) return { hour: 9, minute: 0 };
  let h = parseInt(match[1], 10);
  const m = match[2] ? parseInt(match[2], 10) : 0;
  const period = match[3]?.toUpperCase();
  if (period === 'PM' && h < 12) h += 12;
  if (period === 'AM' && h === 12) h = 0;
  if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
    return { hour: h, minute: m };
  }
  return { hour: 9, minute: 0 };
}

async function scheduleEventReminder(
  eventId: string,
  dateStr: string,
  timeStr?: string,
  title?: string,
  location?: string,
  options?: { prompt?: boolean; existing?: Notifications.NotificationRequest }
): Promise<boolean> {
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && options?.prompt) {
    const req = await Notifications.requestPermissionsAsync();
    status = req.status;
  }
  if (status !== 'granted') return false;

  const { hour, minute } = parseEventTime(timeStr);
  const [year, month, day] = dateStr.split('-').map(Number);
  const eventDate = new Date(year, month - 1, day, hour, minute);
  // Notify 30 minutes before the meeting starts (or at start time if < 30m away)
  const leadDate = new Date(eventDate.getTime() - 30 * 60 * 1000);
  const targetDate = leadDate.getTime() > Date.now() ? leadDate : eventDate;

  if (targetDate.getTime() > Date.now()) {
    const notifTitle = `Reminder: ${title || 'Church Meeting'}`;
    const notifBody = `${timeStr ? timeStr + ' - ' : ''}${title || 'Event'}${
      location ? ` at ${location}` : ''
    }`;
    const existing = options?.existing;
    const existingData = existing?.content?.data as Record<string, any> | undefined;
    if (
      existing &&
      existing.content?.title === notifTitle &&
      existing.content?.body === notifBody &&
      existingData?.date === dateStr &&
      existingData?.manualDismiss === 1
    ) {
      return true;
    }

    await Notifications.scheduleNotificationAsync({
      identifier: eventReminderId(eventId),
      content: {
        title: notifTitle,
        body: notifBody,
        sound: true,
        autoDismiss: false,
        sticky: false,
        color: '#C9A55C',
        data: { type: 'event', date: dateStr, eventId, manualDismiss: 1 },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: targetDate,
        channelId: 'default',
      },
    });
    return true;
  }
  return true;
}
