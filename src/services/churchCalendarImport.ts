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
  'target date': 'date',
  month: 'date',
  year: 'date',
  when: 'date',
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

    const normalizedDate = normalizeDateString(rawDate);
    if (!normalizedDate) {
      warnings.push(`Row ${lineNum}: invalid date "${rawDate}" (use YYYY-MM-DD)`);
      continue;
    }
    if (!yearNum) {
      yearNum = Number(normalizedDate.slice(0, 4));
    }

    const title = getCell(row, 'title');
    if (!title) {
      warnings.push(`Row ${lineNum}: missing Title for ${kind} on ${normalizedDate}`);
      continue;
    }

    if (kind === 'event') {
      const eventTime = getCell(row, 'time') || undefined;
      const location = getCell(row, 'location') || undefined;
      const notes = getCell(row, 'notes') || undefined;
      const reminderEnabled = parseTruthy(getCell(row, 'reminder'));
      events.push({ date: normalizedDate, title, eventTime, location, notes, reminderEnabled });
    } else {
      todos.push({ date: normalizedDate, title });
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
      if (!ev || typeof ev !== 'object' || !isValidDateString(ev.date) || typeof ev.title !== 'string' || !ev.title.trim()) {
        warnings.push(`Skipped invalid event entry (${String(ev?.date || 'no date')})`);
        continue;
      }
      events.push({
        date: ev.date.trim(),
        title: ev.title.trim(),
        eventTime: typeof ev.time === 'string' && ev.time.trim() ? ev.time.trim() : undefined,
        location: typeof ev.location === 'string' && ev.location.trim() ? ev.location.trim() : undefined,
        notes: typeof ev.notes === 'string' && ev.notes.trim() ? ev.notes.trim() : undefined,
        reminderEnabled: ev.reminder === true,
      });
    }
  }

  if (Array.isArray(data.todos)) {
    for (const td of data.todos) {
      if (!td || typeof td !== 'object' || !isValidDateString(td.date) || typeof td.title !== 'string' || !td.title.trim()) {
        warnings.push(`Skipped invalid to-do entry (${String(td?.date || 'no date')})`);
        continue;
      }
      todos.push({ date: td.date.trim(), title: td.title.trim() });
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
