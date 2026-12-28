import AsyncStorage from '@react-native-async-storage/async-storage';
import { BOOK_NAMES } from '../utils/constants';
import { CHAPTERS_PER_BOOK } from '../stores/readerStore';
import { isDatabaseInitialized } from './database';
import { importChurchCalendar, type ChurchImportSummary } from './calendarPlannerService';
import {
  isSyncDue,
  parseChurchCalendarInput,
  removeSubscription,
  upsertSubscription,
  type ChurchCalendarSubscription,
} from './churchCalendarImport';

const STORAGE_KEY = 'church_calendar_subscriptions_v1';
const FETCH_TIMEOUT_MS = 10000;

let activeSyncPromise: Promise<AutoSyncResult> | null = null;

export interface AutoSyncResult {
  synced: number;
  failed: number;
  promisesSaved: number;
  eventsAdded: number;
  todosAdded: number;
}

async function fetchTextWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function getChurchCalendarSubscriptions(): Promise<ChurchCalendarSubscription[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ChurchCalendarSubscription =>
        !!item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.csvUrl === 'string' &&
        typeof item.churchName === 'string'
    );
  } catch (e) {
    console.warn('[ChurchSync] Could not read subscriptions:', e);
    return [];
  }
}

async function persistSubscriptions(list: ChurchCalendarSubscription[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

export async function saveChurchCalendarSubscription(
  sub: ChurchCalendarSubscription
): Promise<ChurchCalendarSubscription[]> {
  const current = await getChurchCalendarSubscriptions();
  const next = upsertSubscription(current, sub);
  await persistSubscriptions(next);
  return next;
}

export async function removeChurchCalendarSubscription(
  id: string
): Promise<ChurchCalendarSubscription[]> {
  const current = await getChurchCalendarSubscriptions();
  const next = removeSubscription(current, id);
  await persistSubscriptions(next);
  return next;
}

function summarizeImport(summary: ChurchImportSummary): string {
  const parts: string[] = [];
  if (summary.eventsAdded > 0) parts.push(`+${summary.eventsAdded} events`);
  if (summary.todosAdded > 0) parts.push(`+${summary.todosAdded} tasks`);
  if (summary.promisesSaved > 0) parts.push(`${summary.promisesSaved} promises`);
  return parts.length > 0 ? parts.join(', ') : 'Up to date';
}

async function syncSingleSubscription(
  sub: ChurchCalendarSubscription
): Promise<{ ok: boolean; summary?: ChurchImportSummary; updated?: ChurchCalendarSubscription }> {
  const res = await fetchTextWithTimeout(sub.csvUrl);
  if (!res.ok) return { ok: false };
  const raw = await res.text();
  if (!raw.trim() || /^\s*<!doctype html/i.test(raw) || /^\s*<html/i.test(raw)) {
    return { ok: false };
  }

  const parsed = parseChurchCalendarInput(
    raw,
    BOOK_NAMES,
    CHAPTERS_PER_BOOK,
    String(new Date().getFullYear()),
    sub.tabName || sub.churchName
  );
  if (!parsed.ok) return { ok: false };

  const summary = await importChurchCalendar(parsed.pack);
  const updated: ChurchCalendarSubscription = {
    ...sub,
    churchName: parsed.pack.churchName || sub.churchName,
    lastSyncedAt: new Date().toISOString(),
    lastAddedSummary: summarizeImport(summary),
  };
  return { ok: true, summary, updated };
}

/**
 * Syncs subscribed Google Sheet tabs / CSV URLs silently in the background.
 * - Safe offline: network errors are swallowed cleanly without bothering the user.
 * - Deduplicated: existing events/tasks are skipped; only newly added items are inserted.
 * - Throttled by default (3h interval per tab) unless `{ force: true }` is passed.
 */
export async function syncSubscribedChurchCalendars(
  options?: { force?: boolean }
): Promise<AutoSyncResult> {
  if (activeSyncPromise) return activeSyncPromise;

  const run = async (): Promise<AutoSyncResult> => {
    const empty: AutoSyncResult = { synced: 0, failed: 0, promisesSaved: 0, eventsAdded: 0, todosAdded: 0 };
    if (!isDatabaseInitialized()) return empty;

    const subs = await getChurchCalendarSubscriptions();
    if (subs.length === 0) return empty;

    const force = options?.force === true;
    const due = force ? subs : subs.filter((s) => isSyncDue(s));
    if (due.length === 0) return empty;

    let updatedList = subs.slice();
    const result: AutoSyncResult = { ...empty };

    for (const sub of due) {
      try {
        const outcome = await syncSingleSubscription(sub);
        if (outcome.ok && outcome.summary && outcome.updated) {
          updatedList = upsertSubscription(updatedList, outcome.updated);
          result.synced++;
          result.promisesSaved += outcome.summary.promisesSaved;
          result.eventsAdded += outcome.summary.eventsAdded;
          result.todosAdded += outcome.summary.todosAdded;
        } else {
          result.failed++;
        }
      } catch {
        // Offline or timeout — retry on next launch/open
        result.failed++;
      }
    }

    if (result.synced > 0) {
      await persistSubscriptions(updatedList).catch(() => {});
    }
    return result;
  };

  activeSyncPromise = run().finally(() => {
    activeSyncPromise = null;
  });
  return activeSyncPromise;
}
