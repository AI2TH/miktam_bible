/**
 * Pure validator/parser for shareable Church Calendar bundles:
 * - Google Sheets (one tab per church, or one sheet per church)
 * - CSV / Excel copy-pasted TSV tables
 * - JSON bundles (backwards-compatible fallback)
 *
 * Zero Expo/runtime imports so it can be unit-tested with `node --test`.
 */

export const DEFAULT_CHURCH_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1-OIRvxMIxHRQx9hx7k1ab41n_ZxBzqdQlpLzkZyFAHI/edit';

export interface GoogleSheetInfo {
  sheetId: string;
  gid?: string;
}

export interface GoogleSheetTab {
  name: string;
  gid: string;
}

export interface ValidatedPromiseEntry {
  calendarType: 'yearly' | 'monthly';
  targetDate: string; // 'YYYY' or 'YYYY-MM'
  bookNumber: number;
  chapter: number;
  verseNumber: number;
  versionId: string;
}

export interface ValidatedEventEntry {
  date: string; // 'YYYY-MM-DD'
  title: string;
  eventTime?: string;
  location?: string;
  notes?: string;
  reminderEnabled: boolean;
}

export interface ValidatedTodoEntry {
  date: string; // 'YYYY-MM-DD'
  title: string;
}

export interface ValidatedChurchCalendar {
  churchName: string;
  year?: number;
  promises: ValidatedPromiseEntry[];
  events: ValidatedEventEntry[];
  todos: ValidatedTodoEntry[];
}

export type ParseChurchCalendarResult =
  | { ok: true; pack: ValidatedChurchCalendar; warnings: string[] }
  | { ok: false; error: string };

const BOOK_ALIASES: Record<string, number> = {
  gen: 1, genesis: 1, exo: 2, exod: 2, exodus: 2, lev: 3, leviticus: 3,
  num: 4, numbers: 4, deu: 5, deut: 5, deuteronomy: 5,
  jos: 6, josh: 6, joshua: 6, jdg: 7, judg: 7, judges: 7, rut: 8, ruth: 8,
  '1sam': 9, '1 sam': 9, '1sa': 9, '2sam': 10, '2 sam': 10, '2sa': 10,
  '1kgs': 11, '1 kgs': 11, '1ki': 11, '1 ki': 11, '2kgs': 12, '2 kgs': 12, '2ki': 12, '2 ki': 12,
  '1chr': 13, '1 chr': 13, '1ch': 13, '2chr': 14, '2 chr': 14, '2ch': 14,
  ezr: 15, ezra: 15, neh: 16, nehemiah: 16, est: 17, esther: 17, job: 18,
  ps: 19, psa: 19, psalm: 19, psalms: 19,
  pro: 20, prov: 20, proverbs: 20, ecc: 21, eccl: 21, ecclesiastes: 21,
  sng: 22, song: 22, sos: 22,
  isa: 23, isaiah: 23, jer: 24, jeremiah: 24, lam: 25, lamentations: 25,
  eze: 26, ezek: 26, ezekiel: 26, dan: 27, daniel: 27,
  hos: 28, hosea: 28, joe: 29, joel: 29, amo: 30, amos: 30,
  oba: 31, obad: 31, obadiah: 31, jon: 32, jonah: 32,
  mic: 33, micah: 33, nah: 34, nahum: 34, hab: 35, habakkuk: 35,
  zep: 36, zeph: 36, zephaniah: 36, hag: 37, haggai: 37,
  zec: 38, zech: 38, zechariah: 38, mal: 39, malachi: 39,
  mat: 40, matt: 40, matthew: 40, mrk: 41, mk: 41, mark: 41,
  luk: 42, lk: 42, luke: 42, jhn: 43, jn: 43, john: 43,
  act: 44, acts: 44, rom: 45, romans: 45,
  '1cor': 46, '1 cor': 46, '1co': 46, '2cor': 47, '2 cor': 47, '2co': 47,
  gal: 48, galatians: 48, eph: 49, ephesians: 49,
  php: 50, phil: 50, philippians: 50, col: 51, colossians: 51,
  '1th': 52, '1 th': 52, '1thess': 52, '2th': 53, '2 th': 53, '2thess': 53,
  '1tim': 54, '1 tim': 54, '1ti': 54, '2tim': 55, '2 tim': 55, '2ti': 55,
  tit: 56, titus: 56, phm: 57, philem: 57, philemon: 57,
  heb: 58, hebrews: 58, jas: 59, jam: 59, james: 59,
  '1pet': 60, '1 pet': 60, '1pe': 60, '2pet': 61, '2 pet': 61, '2pe': 61,
  '1jn': 62, '1 jn': 62, '1jhn': 62, '2jn': 63, '2 jn': 63, '3jn': 64, '3 jn': 64,
  jud: 65, jude: 65, rev: 66, revelation: 66,
};

const MONTH_NAMES: Record<string, string> = {
  jan: '01', january: '01',
  feb: '02', february: '02',
  mar: '03', march: '03',
  apr: '04', april: '04',
  may: '05',
  jun: '06', june: '06',
  jul: '07', july: '07',
  aug: '08', august: '08',
  sep: '09', sept: '09', september: '09',
  oct: '10', october: '10',
  nov: '11', november: '11',
  dec: '12', december: '12',
};

function resolveBookNumber(raw: unknown, bookNames: Record<number, string>): number | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 66) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim().toLowerCase().replace(/\.$/, '').replace(/\s+/g, ' ');
    if (/^\d+$/.test(trimmed)) {
      const n = parseInt(trimmed, 10);
      return n >= 1 && n <= 66 ? n : null;
    }
    for (const [k, name] of Object.entries(bookNames)) {
      if (name.toLowerCase() === trimmed) return Number(k);
    }
    if (BOOK_ALIASES[trimmed]) return BOOK_ALIASES[trimmed];
    const compact = trimmed.replace(/\s+/g, '');
    if (BOOK_ALIASES[compact]) return BOOK_ALIASES[compact];
  }
  return null;
}

function isValidYear(s: unknown): s is string {
  return typeof s === 'string' && /^\d{4}$/.test(s.trim());
}

function isValidYearMonth(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = s.trim().match(/^(\d{4})-(\d{2})$/);
  if (!m) return false;
  const month = parseInt(m[2], 10);
  return month >= 1 && month <= 12;
}

function isValidDateString(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = s.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, mo - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === mo - 1 && check.getUTCDate() === d;
}

function normalizeYear(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}$/.test(s)) return s;
  const m = s.match(/(\d{4})/);
  return m ? m[1] : null;
}

function normalizeYearMonth(raw: string): string | null {
  const s = raw.trim();
  // YYYY-MM or YYYY-M or YYYY/MM
  let m = s.match(/^(\d{4})[-/](\d{1,2})(?:[-/]\d{1,2})?$/);
  if (m) {
    const mo = parseInt(m[2], 10);
    if (mo >= 1 && mo <= 12) {
      return `${m[1]}-${String(mo).padStart(2, '0')}`;
    }
    return null;
  }
  // "Jan 2026" or "January-2026"
  m = s.match(/^([A-Za-z]+)[\s,-]+(\d{4})$/);
  if (m) {
    const mo = MONTH_NAMES[m[1].toLowerCase()];
    if (mo) return `${m[2]}-${mo}`;
  }
  // "2026 Jan"
  m = s.match(/^(\d{4})[\s,-]+([A-Za-z]+)$/);
  if (m) {
    const mo = MONTH_NAMES[m[2].toLowerCase()];
    if (mo) return `${m[1]}-${mo}`;
  }
  return null;
}

function normalizeDateString(raw: string): string | null {
  const s = raw.trim();
  // YYYY-MM-DD or YYYY-M-D or YYYY/M/D
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (m) {
    const candidate = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
    return isValidDateString(candidate) ? candidate : null;
  }
  // "4 Jan 2026" or "04-Jan-2026"
  m = s.match(/^(\d{1,2})[\s,-]+([A-Za-z]+)[\s,-]+(\d{4})$/);
  if (m) {
    const mo = MONTH_NAMES[m[2].toLowerCase()];
    if (mo) {
      const candidate = `${m[3]}-${mo}-${m[1].padStart(2, '0')}`;
      return isValidDateString(candidate) ? candidate : null;
    }
  }
  // "Jan 4, 2026"
  m = s.match(/^([A-Za-z]+)[\s]+(\d{1,2}),?[\s]+(\d{4})$/);
  if (m) {
    const mo = MONTH_NAMES[m[1].toLowerCase()];
    if (mo) {
      const candidate = `${m[3]}-${mo}-${m[2].padStart(2, '0')}`;
      return isValidDateString(candidate) ? candidate : null;
    }
  }
  // DD/MM/YYYY or DD-MM-YYYY (unambiguous when first number > 12, or treated as DD/MM/YYYY for church sheets)
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (m) {
    const candidate = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return isValidDateString(candidate) ? candidate : null;
  }
  return null;
}

const MAX_MULTI_DAY_SPAN = 31;
const MAX_RECURRENCE_DATES = 366;

const WEEKDAY_MAP: Record<string, number> = {
  sun: 0, sunday: 0, sundays: 0,
  mon: 1, monday: 1, mondays: 1,
  tue: 2, tues: 2, tuesday: 2, tuesdays: 2,
  wed: 3, wednesday: 3, wednesdays: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, thursdays: 4,
  fri: 5, friday: 5, fridays: 5,
  sat: 6, saturday: 6, saturdays: 6,
};

function dateStrToUtcMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

function utcMsToDateStr(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Expand an inclusive YYYY-MM-DD range (capped safely at MAX_MULTI_DAY_SPAN). */
export function expandDateRange(
  startDate: string,
  endDate: string,
  maxDays: number = MAX_MULTI_DAY_SPAN
): string[] {
  if (!isValidDateString(startDate)) return [];
  if (!isValidDateString(endDate)) return [startDate];
  const startMs = dateStrToUtcMs(startDate);
  const endMs = dateStrToUtcMs(endDate);
  if (endMs < startMs) return [startDate];
  const dates: string[] = [];
  const DAY_MS = 24 * 60 * 60 * 1000;
  for (let ms = startMs; ms <= endMs && dates.length < maxDays; ms += DAY_MS) {
    dates.push(utcMsToDateStr(ms));
  }
  return dates;
}

/**
 * Extract a multi-day `{ start, end }` range from text such as:
 * - "2027-01-07 to 2027-01-10"
 * - "Jan 7-10, 2027"
 * - "Apr 29-May 2, 2027"
 * - "Fasting & Waiting Meetings (Mar 22-27, 2027)"
 * - "7-10 Jan 2027"
 */
export function extractDateRangeFromText(
  text: string,
  fallbackYear?: string
): { start: string; end: string } | null {
  const s = text.trim();
  if (!s) return null;

  // ISO range: "2027-01-07 to 2027-01-10" or "2027-01-07 - 2027-01-10"
  let m = s.match(/(\d{4}-\d{2}-\d{2})\s*(?:to|through|[-–—])\s*(\d{4}-\d{2}-\d{2})/i);
  if (m && isValidDateString(m[1]) && isValidDateString(m[2])) {
    return { start: m[1], end: m[2] };
  }

  // Cross-month: "Apr 29-May 2, 2027" or "Jul 30 - Aug 1, 2027"
  m = s.match(/\b([A-Za-z]+)\.?\s+(\d{1,2})\s*(?:to|through|[-–—])\s*([A-Za-z]+)\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?/i);
  if (m) {
    const mo1 = MONTH_NAMES[m[1].toLowerCase()];
    const mo2 = MONTH_NAMES[m[3].toLowerCase()];
    const yr1 = m[5] || fallbackYear;
    if (mo1 && mo2 && yr1 && /^\d{4}$/.test(yr1)) {
      const yr2 = Number(mo2) < Number(mo1) ? String(Number(yr1) + 1) : yr1;
      const start = `${yr1}-${mo1}-${m[2].padStart(2, '0')}`;
      const end = `${yr2}-${mo2}-${m[4].padStart(2, '0')}`;
      if (isValidDateString(start) && isValidDateString(end)) {
        return { start, end };
      }
    }
  }

  // Same-month (Month first): "Jan 7-10, 2027" or "Mar 22-27"
  m = s.match(/\b([A-Za-z]+)\.?\s+(\d{1,2})\s*(?:to|through|[-–—])\s*(\d{1,2})(?:,?\s*(\d{4}))?/i);
  if (m) {
    const mo = MONTH_NAMES[m[1].toLowerCase()];
    const yr = m[4] || fallbackYear;
    if (mo && yr && /^\d{4}$/.test(yr)) {
      const start = `${yr}-${mo}-${m[2].padStart(2, '0')}`;
      const end = `${yr}-${mo}-${m[3].padStart(2, '0')}`;
      if (isValidDateString(start) && isValidDateString(end) && dateStrToUtcMs(end) >= dateStrToUtcMs(start)) {
        return { start, end };
      }
    }
  }

  // Same-month (Day first): "7-10 Jan 2027" or "7-10 Jan"
  m = s.match(/\b(\d{1,2})\s*(?:to|through|[-–—])\s*(\d{1,2})\s+([A-Za-z]+)\.?(?:,?\s*(\d{4}))?/i);
  if (m) {
    const mo = MONTH_NAMES[m[3].toLowerCase()];
    const yr = m[4] || fallbackYear;
    if (mo && yr && /^\d{4}$/.test(yr)) {
      const start = `${yr}-${mo}-${m[1].padStart(2, '0')}`;
      const end = `${yr}-${mo}-${m[2].padStart(2, '0')}`;
      if (isValidDateString(start) && isValidDateString(end) && dateStrToUtcMs(end) >= dateStrToUtcMs(start)) {
        return { start, end };
      }
    }
  }

  return null;
}

type RecurrenceRule =
  | { kind: 'daily' }
  | { kind: 'monthly' }
  | { kind: 'weekly'; weekdays: number[] };

function parseWeekdayToken(token: string): number | null {
  const clean = token.trim().toLowerCase().replace(/^every\s+/, '').replace(/\.$/, '');
  return clean in WEEKDAY_MAP ? WEEKDAY_MAP[clean] : null;
}

function parseRecurrenceRule(
  rawRepeat?: unknown,
  rawDaysOfWeek?: unknown
): RecurrenceRule | null {
  // Explicit daysOfWeek array (JSON: ["sun", "wed"] or [0, 3])
  if (Array.isArray(rawDaysOfWeek) && rawDaysOfWeek.length > 0) {
    const days = new Set<number>();
    for (const item of rawDaysOfWeek) {
      if (typeof item === 'number' && Number.isInteger(item) && item >= 0 && item <= 6) {
        days.add(item);
      } else if (typeof item === 'string') {
        const w = parseWeekdayToken(item);
        if (w !== null) days.add(w);
      }
    }
    if (days.size > 0) return { kind: 'weekly', weekdays: [...days].sort((a, b) => a - b) };
  }

  if (typeof rawRepeat !== 'string') return null;
  const s = rawRepeat.trim().toLowerCase();
  if (!s || s === 'none' || s === 'once' || s === 'no') return null;

  if (s === 'daily' || s === 'every day' || s === 'everyday') return { kind: 'daily' };
  if (s === 'monthly' || s === 'every month') return { kind: 'monthly' };
  if (s === 'weekly' || s === 'every week') return { kind: 'weekly', weekdays: [] };

  // "every sunday", "weekly:sunday", "sun, wed", "sundays"
  const stripped = s.replace(/^(weekly\s*:\s*|every\s+)/, '');
  const tokens = stripped.split(/[,/&]+|\band\b/).map((t) => t.trim()).filter(Boolean);
  const days = new Set<number>();
  for (const tok of tokens) {
    const w = parseWeekdayToken(tok);
    if (w !== null) days.add(w);
  }
  if (days.size === tokens.length && days.size > 0) {
    return { kind: 'weekly', weekdays: [...days].sort((a, b) => a - b) };
  }

  return null;
}

/** Expand a recurring rule into concrete YYYY-MM-DD dates (capped at MAX_RECURRENCE_DATES). */
export function expandRecurrenceDates(
  rule: RecurrenceRule,
  startDate: string | null,
  endDate: string | null,
  defaultYear: string,
  maxDates: number = MAX_RECURRENCE_DATES
): string[] {
  const safeYear = /^\d{4}$/.test(defaultYear) ? defaultYear : String(new Date().getFullYear());
  const effectiveStart = startDate && isValidDateString(startDate) ? startDate : `${safeYear}-01-01`;
  const effectiveEnd =
    endDate && isValidDateString(endDate)
      ? endDate
      : `${effectiveStart.slice(0, 4)}-12-31`;

  const startMs = dateStrToUtcMs(effectiveStart);
  const endMs = dateStrToUtcMs(effectiveEnd);
  if (endMs < startMs) return [effectiveStart];

  const DAY_MS = 24 * 60 * 60 * 1000;
  const dates: string[] = [];

  if (rule.kind === 'daily') {
    for (let ms = startMs; ms <= endMs && dates.length < maxDates; ms += DAY_MS) {
      dates.push(utcMsToDateStr(ms));
    }
    return dates;
  }

  if (rule.kind === 'monthly') {
    const startDt = new Date(startMs);
    const targetDom = startDt.getUTCDate();
    let y = startDt.getUTCFullYear();
    let mo = startDt.getUTCMonth();
    while (dates.length < maxDates) {
      const candidate = new Date(Date.UTC(y, mo, targetDom));
      // Skip months that don't have day 29/30/31 instead of overflowing into next month
      if (candidate.getUTCMonth() === mo) {
        const ms = candidate.getTime();
        if (ms > endMs) break;
        if (ms >= startMs) dates.push(utcMsToDateStr(ms));
      }
      mo++;
      if (mo > 11) {
        mo = 0;
        y++;
      }
      if (Date.UTC(y, mo, 1) > endMs) break;
    }
    return dates;
  }

  // Weekly: if no weekdays explicitly listed, repeat on startDate's weekday
  const targetWeekdays =
    rule.weekdays.length > 0 ? new Set(rule.weekdays) : new Set([new Date(startMs).getUTCDay()]);
  for (let ms = startMs; ms <= endMs && dates.length < maxDates; ms += DAY_MS) {
    if (targetWeekdays.has(new Date(ms).getUTCDay())) {
      dates.push(utcMsToDateStr(ms));
    }
  }
  return dates;
}

function resolveEventDates(params: {
  rawDate?: string;
  rawEndDate?: string;
  rawRepeat?: unknown;
  rawDaysOfWeek?: unknown;
  notes?: string;
  defaultYear: string;
}): string[] {
  const rawDate = (params.rawDate || '').trim();
  const rawEndDate = (params.rawEndDate || '').trim();
  const parsedEnd = rawEndDate ? normalizeDateString(rawEndDate) : null;

  // 1. Check explicit recurrence rule (or weekday shorthand inside Date like "Every Sunday")
  const dateAsRecurrence = !normalizeDateString(rawDate) ? parseRecurrenceRule(rawDate) : null;
  const recurrence = parseRecurrenceRule(params.rawRepeat, params.rawDaysOfWeek) || dateAsRecurrence;
  if (recurrence) {
    const start = dateAsRecurrence ? null : (normalizeDateString(rawDate) || null);
    return expandRecurrenceDates(recurrence, start, parsedEnd, params.defaultYear);
  }

  // 2. Check range right inside the Date cell (e.g. "2027-01-07 to 2027-01-10" or "Jan 7-10, 2027")
  const inlineRange = extractDateRangeFromText(rawDate, params.defaultYear);
  if (inlineRange) {
    return expandDateRange(inlineRange.start, parsedEnd || inlineRange.end);
  }

  // 3. Single normalized start date
  const startDate = normalizeDateString(rawDate);
  if (!startDate) return [];

  // 4. Explicit EndDate column / field
  if (parsedEnd && dateStrToUtcMs(parsedEnd) >= dateStrToUtcMs(startDate)) {
    return expandDateRange(startDate, parsedEnd);
  }

  // 5. Fallback: multi-day span embedded in Notes (e.g. TPM sheet: Date=2027-01-07, Notes="Jan 7-10, 2027")
  // Only expand when the Notes range starts on the exact same startDate so unrelated dates aren't expanded.
  if (params.notes) {
    const notesRange = extractDateRangeFromText(params.notes, startDate.slice(0, 4));
    if (notesRange && notesRange.start === startDate && dateStrToUtcMs(notesRange.end) > dateStrToUtcMs(startDate)) {
      return expandDateRange(notesRange.start, notesRange.end);
    }
  }

  return [startDate];
}

/** Parse a compact scripture reference like "Psalms 23:1", "1 John 3:16", or "Jer 29:11-13". */
export function parseVerseReference(
  raw: string,
  bookNames: Record<number, string>
): { bookNumber: number; chapter: number; verseNumber: number } | null {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  const m = cleaned.match(/^([1-3]?\s*[A-Za-z][A-Za-z\s.]*?)\s+(\d+)\s*:\s*(\d+)/);
  if (!m) return null;
  const bookNumber = resolveBookNumber(m[1], bookNames);
  if (!bookNumber) return null;
  const chapter = parseInt(m[2], 10);
  const verseNumber = parseInt(m[3], 10);
  if (!Number.isInteger(chapter) || chapter < 1 || !Number.isInteger(verseNumber) || verseNumber < 1) {
    return null;
  }
  return { bookNumber, chapter, verseNumber };
}

function validatePromise(
  raw: any,
  calendarType: 'yearly' | 'monthly',
  targetDate: string,
  bookNames: Record<number, string>,
  chaptersPerBook: Record<number, number>
): { entry?: ValidatedPromiseEntry; warning?: string } {
  if (!raw || typeof raw !== 'object') {
    return { warning: `Skipped invalid ${calendarType} promise for ${targetDate}` };
  }
  const bookNumber = resolveBookNumber(raw.book ?? raw.bookNumber, bookNames);
  const chapter = Number(raw.chapter);
  const verseNumber = Number(raw.verse ?? raw.verseNumber);
  if (!bookNumber) {
    return { warning: `Unknown book "${String(raw.book ?? raw.bookNumber)}" in ${calendarType} promise (${targetDate})` };
  }
  const maxCh = chaptersPerBook[bookNumber] || 150;
  if (!Number.isInteger(chapter) || chapter < 1 || chapter > maxCh) {
    return { warning: `Invalid chapter ${String(raw.chapter)} for ${bookNames[bookNumber] || bookNumber} (${targetDate})` };
  }
  if (!Number.isInteger(verseNumber) || verseNumber < 1) {
    return { warning: `Invalid verse ${String(raw.verse ?? raw.verseNumber)} (${targetDate})` };
  }
  const versionId = typeof raw.version === 'string' && raw.version.trim()
    ? raw.version.trim().toLowerCase()
    : 'kjv';
  return {
    entry: { calendarType, targetDate, bookNumber, chapter, verseNumber, versionId },
  };
}

// ─── Google Sheets URL & Tab Discovery Helpers ───────────────────────────────

export function extractGoogleSheetInfo(input: string): GoogleSheetInfo | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/docs\.google\.com\/spreadsheets\/d\/([A-Za-z0-9_-]+)/i);
  if (match) {
    const gidMatch = trimmed.match(/[?#&]gid=(\d+)/i);
    return { sheetId: match[1], gid: gidMatch?.[1] };
  }
  return null;
}

export function buildGoogleSheetHtmlViewUrl(input: string): string | null {
  const info = extractGoogleSheetInfo(input);
  if (!info) return null;
  return `https://docs.google.com/spreadsheets/d/${info.sheetId}/htmlview`;
}

export function buildGoogleSheetCsvUrl(
  input: string,
  options?: { tabName?: string; gid?: string }
): string | null {
  const info = extractGoogleSheetInfo(input);
  if (!info) return null;
  const tabName = options?.tabName?.trim();
  if (tabName) {
    return `https://docs.google.com/spreadsheets/d/${info.sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tabName)}`;
  }
  const gid = options?.gid?.trim() || info.gid;
  if (gid && /^\d+$/.test(gid)) {
    return `https://docs.google.com/spreadsheets/d/${info.sheetId}/export?format=csv&gid=${gid}`;
  }
  return `https://docs.google.com/spreadsheets/d/${info.sheetId}/export?format=csv`;
}

function unescapeJsString(raw: string): string {
  return raw
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .replace(/\\x([0-9A-Fa-f]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u([0-9A-Fa-f]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

/** Extract sheet tabs (`{ name, gid }`) from Google Sheets `/htmlview` HTML. */
export function parseGoogleSheetTabs(html: string): GoogleSheetTab[] {
  const tabs: GoogleSheetTab[] = [];
  const seen = new Set<string>();
  const pattern = /items\.push\(\{\s*name:\s*"((?:\\.|[^"\\])*)"[^}]*?gid:\s*"(\d+)"/g;
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(html)) !== null) {
    const name = unescapeJsString(m[1]).trim();
    const gid = m[2];
    if (!name || seen.has(gid)) continue;
    seen.add(gid);
    tabs.push({ name, gid });
  }
  return tabs;
}

// ─── RFC-4180 CSV / TSV Table Parser ─────────────────────────────────────────

function countDelimiterOutsideQuotes(line: string, delim: string): number {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delim) {
      count++;
    }
  }
  return count;
}

function detectDelimiter(text: string): ',' | '\t' | ';' {
  const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const tabs = countDelimiterOutsideQuotes(firstLine, '\t');
  const commas = countDelimiterOutsideQuotes(firstLine, ',');
  const semis = countDelimiterOutsideQuotes(firstLine, ';');
  if (tabs > 0 && tabs >= commas) return '\t';
  if (semis > commas && semis > 0) return ';';
  return ',';
}

/** Parse CSV, TSV (Excel copy-paste), or semicolon-delimited rows into string[][]. */
export function parseDelimitedRows(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  if (!text.trim()) return [];
  const delim = detectDelimiter(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  row.push(field.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  return rows;
}

type CanonicalColumn =
  | 'type'
  | 'date'
  | 'endDate'
  | 'repeat'
  | 'title'
  | 'book'
  | 'chapter'
  | 'verse'
  | 'reference'
  | 'version'
  | 'time'
  | 'location'
  | 'notes'
  | 'reminder'
  | 'church';

const HEADER_ALIASES: Record<string, CanonicalColumn> = {
  type: 'type',
  'entry type': 'type',
  category: 'type',
  kind: 'type',
  date: 'date',
  'start date': 'date',
  'target date': 'date',
  month: 'date',
  year: 'date',
  when: 'date',
  'end date': 'endDate',
  enddate: 'endDate',
  to: 'endDate',
  until: 'endDate',
  repeat: 'repeat',
  recurrence: 'repeat',
  recurring: 'repeat',
  frequency: 'repeat',
  days: 'repeat',
  'days of week': 'repeat',
  title: 'title',
  name: 'title',
  event: 'title',
  subject: 'title',
  description: 'title',
  task: 'title',
  book: 'book',
  'bible book': 'book',
  chapter: 'chapter',
  ch: 'chapter',
  verse: 'verse',
  v: 'verse',
  vs: 'verse',
  reference: 'reference',
  scripture: 'reference',
  passage: 'reference',
  version: 'version',
  translation: 'version',
  time: 'time',
  'start time': 'time',
  location: 'location',
  venue: 'location',
  place: 'location',
  notes: 'notes',
  note: 'notes',
  details: 'notes',
  reminder: 'reminder',
  notify: 'reminder',
  alert: 'reminder',
  church: 'church',
  'church name': 'church',
};

function parseTruthy(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  return v === 'true' || v === 'yes' || v === 'y' || v === '1' || v === 'on';
}

function normalizeRowType(raw: string): 'yearly' | 'monthly' | 'event' | 'todo' | null {
  const v = raw.trim().toLowerCase();
  if (v === 'yearly' || v === 'year' || v === 'yearly promise' || v === 'yearly_promise') return 'yearly';
  if (v === 'monthly' || v === 'month' || v === 'monthly promise' || v === 'monthly_promise') return 'monthly';
  if (v === 'event' || v === 'meeting' || v === 'service' || v === 'session') return 'event';
  if (v === 'todo' || v === 'to-do' || v === 'task' || v === 'prayer' || v === 'checklist') return 'todo';
  return null;
}

/** Validate and normalize a CSV / TSV spreadsheet table into a Church Calendar pack. */
export function parseChurchCalendarTable(
  rawTable: string,
  bookNames: Record<number, string>,
  chaptersPerBook: Record<number, number>,
  defaultYear: string = String(new Date().getFullYear()),
  defaultChurchName?: string
): ParseChurchCalendarResult {
  const rows = parseDelimitedRows(rawTable);
  if (rows.length === 0) {
    return {
      ok: false,
      error: 'This sheet is empty. Copy the sample template into Row 1, fill in your church dates, and try again.',
    };
  }

  const headerRow = rows[0];
  const colIndex: Partial<Record<CanonicalColumn, number>> = {};
  headerRow.forEach((rawCol, idx) => {
    const key = rawCol.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
    const canonical = HEADER_ALIASES[key];
    if (canonical && colIndex[canonical] === undefined) {
      colIndex[canonical] = idx;
    }
  });

  if (colIndex.type === undefined || colIndex.date === undefined) {
    return {
      ok: false,
      error: 'Missing required columns. Row 1 must include at least "Type" and "Date" (see Load Sample for the template).',
    };
  }

  if (rows.length < 2) {
    return {
      ok: false,
      error: 'Header row found, but no calendar rows below it yet.',
    };
  }

  const getCell = (row: string[], col: CanonicalColumn): string => {
    const idx = colIndex[col];
    if (idx === undefined || idx >= row.length) return '';
    return row[idx].trim();
  };

  let churchName = defaultChurchName?.trim() || 'Church Calendar';
  let yearNum: number | undefined;
  const promises: ValidatedPromiseEntry[] = [];
  const events: ValidatedEventEntry[] = [];
  const todos: ValidatedTodoEntry[] = [];
  const warnings: string[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const lineNum = i + 1;
    const rawType = getCell(row, 'type');
    const rawDate = getCell(row, 'date');
    const rowChurch = getCell(row, 'church');
    if (rowChurch && (!defaultChurchName || churchName === defaultChurchName.trim())) {
      churchName = rowChurch;
    }

    if (!rawType && !rawDate) continue;
    const kind = normalizeRowType(rawType);
    if (!kind) {
      warnings.push(`Row ${lineNum}: unknown Type "${rawType}" (use yearly, monthly, event, or todo)`);
      continue;
    }

    if (kind === 'yearly' || kind === 'monthly') {
      const targetDate =
        kind === 'yearly'
          ? normalizeYear(rawDate || defaultYear)
          : normalizeYearMonth(rawDate);
      if (!targetDate) {
        warnings.push(
          `Row ${lineNum}: invalid ${kind} date "${rawDate}" (use ${kind === 'yearly' ? 'YYYY' : 'YYYY-MM'})`
        );
        continue;
      }
      if (!yearNum && /^\d{4}/.test(targetDate)) {
        yearNum = Number(targetDate.slice(0, 4));
      }

      const rawBook = getCell(row, 'book');
      const rawChapter = getCell(row, 'chapter');
      const rawVerse = getCell(row, 'verse');
      const rawRef = getCell(row, 'reference') || (!rawBook && !rawChapter ? rawVerse : '');
      const version = getCell(row, 'version') || 'kjv';

      let bookVal: string | number = rawBook;
      let chapterVal: number = Number(rawChapter);
      let verseVal: number = Number(rawVerse);

      if (rawRef && (!rawBook || !rawChapter)) {
        const parsedRef = parseVerseReference(rawRef, bookNames);
        if (parsedRef) {
          bookVal = parsedRef.bookNumber;
          chapterVal = parsedRef.chapter;
          verseVal = parsedRef.verseNumber;
        }
      }

      const res = validatePromise(
        { book: bookVal, chapter: chapterVal, verse: verseVal, version },
        kind,
        targetDate,
        bookNames,
        chaptersPerBook
      );
      if (res.entry) promises.push(res.entry);
      if (res.warning) warnings.push(`Row ${lineNum}: ${res.warning}`);
      continue;
    }

    const rawEndDate = getCell(row, 'endDate');
    const rawRepeat = getCell(row, 'repeat');
    const title = getCell(row, 'title');
    if (!title) {
      warnings.push(`Row ${lineNum}: missing Title for ${kind} on ${rawDate || rawRepeat || 'unknown date'}`);
      continue;
    }

    if (kind === 'event') {
      const eventTime = getCell(row, 'time') || undefined;
      const location = getCell(row, 'location') || undefined;
      const notes = getCell(row, 'notes') || undefined;
      const reminderEnabled = parseTruthy(getCell(row, 'reminder'));
      const expandedDates = resolveEventDates({
        rawDate,
        rawEndDate,
        rawRepeat,
        notes,
        defaultYear: yearNum ? String(yearNum) : defaultYear,
      });
      if (expandedDates.length === 0) {
        warnings.push(`Row ${lineNum}: invalid date "${rawDate}" (use YYYY-MM-DD, range, or "Every Sunday")`);
        continue;
      }
      if (!yearNum) {
        yearNum = Number(expandedDates[0].slice(0, 4));
      }
      for (const date of expandedDates) {
        events.push({ date, title, eventTime, location, notes, reminderEnabled });
      }
    } else {
      const expandedDates = resolveEventDates({
        rawDate,
        rawEndDate,
        rawRepeat,
        defaultYear: yearNum ? String(yearNum) : defaultYear,
      });
      if (expandedDates.length === 0) {
        warnings.push(`Row ${lineNum}: invalid date "${rawDate}" (use YYYY-MM-DD)`);
        continue;
      }
      if (!yearNum) {
        yearNum = Number(expandedDates[0].slice(0, 4));
      }
      for (const date of expandedDates) {
        todos.push({ date, title });
      }
    }
  }

  if (promises.length === 0 && events.length === 0 && todos.length === 0) {
    return {
      ok: false,
      error: warnings[0] || 'No valid promises, events, or to-dos were found in this sheet.',
    };
  }

  return {
    ok: true,
    pack: {
      churchName,
      year: yearNum ?? Number(defaultYear),
      promises,
      events,
      todos,
    },
    warnings,
  };
}

/** Validate and normalize a Church Calendar JSON string. */
export function parseChurchCalendarJson(
  rawJson: string,
  bookNames: Record<number, string>,
  chaptersPerBook: Record<number, number>,
  defaultYear: string = String(new Date().getFullYear())
): ParseChurchCalendarResult {
  if (!rawJson || !rawJson.trim()) {
    return { ok: false, error: 'Please paste a Church Calendar sheet/CSV or enter a Google Sheet URL first.' };
  }

  let data: any;
  try {
    data = JSON.parse(rawJson.trim());
  } catch {
    return { ok: false, error: 'Invalid JSON format. Check commas, quotes, and brackets.' };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'Church Calendar JSON must be a top-level object.' };
  }

  const churchName =
    typeof data.churchName === 'string' && data.churchName.trim()
      ? data.churchName.trim()
      : 'Church Calendar';
  const yearStr = isValidYear(data.year)
    ? data.year.trim()
    : typeof data.year === 'number' && Number.isInteger(data.year) && data.year >= 1900 && data.year <= 2200
      ? String(data.year)
      : defaultYear;

  const promises: ValidatedPromiseEntry[] = [];
  const events: ValidatedEventEntry[] = [];
  const todos: ValidatedTodoEntry[] = [];
  const warnings: string[] = [];

  if (data.yearlyPromise) {
    const target = isValidYear(data.yearlyPromise.year) ? data.yearlyPromise.year.trim() : yearStr;
    const res = validatePromise(data.yearlyPromise, 'yearly', target, bookNames, chaptersPerBook);
    if (res.entry) promises.push(res.entry);
    if (res.warning) warnings.push(res.warning);
  }

  if (Array.isArray(data.monthlyPromises)) {
    for (const item of data.monthlyPromises) {
      const monthRaw = item?.month ?? item?.targetDate;
      if (!isValidYearMonth(monthRaw)) {
        warnings.push(`Skipped monthly promise with invalid month "${String(monthRaw)}" (use YYYY-MM)`);
        continue;
      }
      const res = validatePromise(item, 'monthly', monthRaw.trim(), bookNames, chaptersPerBook);
      if (res.entry) promises.push(res.entry);
      if (res.warning) warnings.push(res.warning);
    }
  }

  if (Array.isArray(data.events)) {
    for (const ev of data.events) {
      if (!ev || typeof ev !== 'object' || typeof ev.title !== 'string' || !ev.title.trim()) {
        warnings.push(`Skipped invalid event entry (${String(ev?.date || 'no date')})`);
        continue;
      }
      const notes = typeof ev.notes === 'string' && ev.notes.trim() ? ev.notes.trim() : undefined;
      const expandedDates = resolveEventDates({
        rawDate: typeof ev.date === 'string' ? ev.date : '',
        rawEndDate: typeof ev.endDate === 'string' ? ev.endDate : '',
        rawRepeat: ev.repeat ?? ev.recurrence,
        rawDaysOfWeek: ev.daysOfWeek,
        notes,
        defaultYear: yearStr,
      });
      if (expandedDates.length === 0) {
        warnings.push(`Skipped invalid event entry (${String(ev?.date || 'no date')})`);
        continue;
      }
      const eventTime = typeof ev.time === 'string' && ev.time.trim() ? ev.time.trim() : undefined;
      const location = typeof ev.location === 'string' && ev.location.trim() ? ev.location.trim() : undefined;
      const reminderEnabled = ev.reminder === true;
      for (const date of expandedDates) {
        events.push({
          date,
          title: ev.title.trim(),
          eventTime,
          location,
          notes,
          reminderEnabled,
        });
      }
    }
  }

  if (Array.isArray(data.todos)) {
    for (const td of data.todos) {
      if (!td || typeof td !== 'object' || typeof td.title !== 'string' || !td.title.trim()) {
        warnings.push(`Skipped invalid to-do entry (${String(td?.date || 'no date')})`);
        continue;
      }
      const notes = typeof td.notes === 'string' && td.notes.trim() ? td.notes.trim() : undefined;
      const expandedDates = resolveEventDates({
        rawDate: typeof td.date === 'string' ? td.date : '',
        rawEndDate: typeof td.endDate === 'string' ? td.endDate : '',
        rawRepeat: td.repeat ?? td.recurrence,
        rawDaysOfWeek: td.daysOfWeek,
        notes,
        defaultYear: yearStr,
      });
      if (expandedDates.length === 0) {
        warnings.push(`Skipped invalid to-do entry (${String(td?.date || 'no date')})`);
        continue;
      }
      for (const date of expandedDates) {
        todos.push({ date, title: td.title.trim() });
      }
    }
  }

  if (promises.length === 0 && events.length === 0 && todos.length === 0) {
    return {
      ok: false,
      error: warnings[0] || 'No valid promises, events, or to-dos were found in this JSON.',
    };
  }

  return {
    ok: true,
    pack: { churchName, year: Number(yearStr), promises, events, todos },
    warnings,
  };
}

/** Auto-detect JSON vs CSV/TSV spreadsheet input. */
export function parseChurchCalendarInput(
  raw: string,
  bookNames: Record<number, string>,
  chaptersPerBook: Record<number, number>,
  defaultYear: string = String(new Date().getFullYear()),
  defaultChurchName?: string
): ParseChurchCalendarResult {
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    return { ok: false, error: 'Please paste rows from Excel/Google Sheets or load a Google Sheet URL first.' };
  }
  if (cleaned.startsWith('{')) {
    return parseChurchCalendarJson(cleaned, bookNames, chaptersPerBook, defaultYear);
  }
  return parseChurchCalendarTable(cleaned, bookNames, chaptersPerBook, defaultYear, defaultChurchName);
}

export function eventDedupKey(date: string, title: string, eventTime?: string | null): string {
  return `${date.trim()}|${title.trim().toLowerCase()}|${(eventTime || '').trim().toLowerCase()}`;
}

export function todoDedupKey(date: string, title: string): string {
  return `${date.trim()}|${title.trim().toLowerCase()}`;
}

// ─── Subscribed Church Calendar Auto-Sync Helpers ────────────────────────────

export interface ChurchCalendarSubscription {
  id: string;
  sourceUrl: string;
  csvUrl: string;
  tabName?: string;
  gid?: string;
  churchName: string;
  lastSyncedAt?: string;
  lastAddedSummary?: string;
}

export const AUTO_SYNC_MIN_INTERVAL_MS = 3 * 60 * 60 * 1000; // 3 hours

export function buildSubscriptionId(sourceUrl: string, tabName?: string, gid?: string): string {
  const info = extractGoogleSheetInfo(sourceUrl);
  if (info) {
    if (gid && /^\d+$/.test(gid.trim())) return `gsheet:${info.sheetId}:gid:${gid.trim()}`;
    if (tabName?.trim()) return `gsheet:${info.sheetId}:tab:${tabName.trim().toLowerCase()}`;
    if (info.gid) return `gsheet:${info.sheetId}:gid:${info.gid}`;
    return `gsheet:${info.sheetId}:default`;
  }
  return `url:${sourceUrl.trim().toLowerCase()}`;
}

export function upsertSubscription(
  list: ChurchCalendarSubscription[],
  next: ChurchCalendarSubscription
): ChurchCalendarSubscription[] {
  const idx = list.findIndex((item) => item.id === next.id);
  if (idx === -1) return [...list, next];
  const updated = list.slice();
  updated[idx] = { ...list[idx], ...next };
  return updated;
}

export function removeSubscription(
  list: ChurchCalendarSubscription[],
  id: string
): ChurchCalendarSubscription[] {
  return list.filter((item) => item.id !== id);
}

export function isSyncDue(
  sub: ChurchCalendarSubscription,
  nowMs: number = Date.now(),
  minIntervalMs: number = AUTO_SYNC_MIN_INTERVAL_MS
): boolean {
  if (!sub.lastSyncedAt) return true;
  const lastMs = Date.parse(sub.lastSyncedAt);
  if (!Number.isFinite(lastMs)) return true;
  return nowMs - lastMs >= minIntervalMs;
}

export const SAMPLE_CHURCH_CALENDAR_CSV = [
  'Type,Date,Title,Book,Chapter,Verse,Version,Time,Location,Notes,Reminder',
  'yearly,2026,Yearly Promise,Jeremiah,29,11,kjv,,,,',
  'monthly,2026-01,January Promise,Psalms,23,1,kjv,,,,',
  'monthly,2026-02,February Promise,Romans,8,28,kjv,,,,',
  'event,2026-01-04,Sunday Worship Service,,,,,10:00 AM,Main Sanctuary,Communion Sunday,Yes',
  'event,2026-01-07,Midweek Bible Study,,,,,7:00 PM,Fellowship Hall,"Psalms 23, reflection",No',
  'todo,2026-01-01,New Year Fasting & Prayer,,,,,,,,',
].join('\n');

export const SAMPLE_CHURCH_CALENDAR_JSON = JSON.stringify(
  {
    schemaVersion: 1,
    churchName: 'Grace Fellowship Church',
    year: 2026,
    yearlyPromise: { book: 'Jeremiah', chapter: 29, verse: 11, version: 'kjv' },
    monthlyPromises: [
      { month: '2026-01', book: 'Psalms', chapter: 23, verse: 1 },
      { month: '2026-02', book: 'Romans', chapter: 8, verse: 28 },
    ],
    events: [
      {
        date: '2026-01-04',
        title: 'Sunday Worship Service',
        time: '10:00 AM',
        location: 'Main Sanctuary',
        notes: 'Communion Sunday',
        reminder: true,
      },
      {
        date: '2026-01-07',
        title: 'Midweek Bible Study',
        time: '7:00 PM',
        location: 'Fellowship Hall',
        notes: 'Psalms 23 reflection',
        reminder: false,
      },
    ],
    todos: [
      { date: '2026-01-01', title: 'New Year Fasting & Prayer' },
    ],
  },
  null,
  2
);
