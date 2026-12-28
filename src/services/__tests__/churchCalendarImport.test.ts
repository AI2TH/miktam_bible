import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleSheetCsvUrl,
  buildGoogleSheetHtmlViewUrl,
  DEFAULT_CHURCH_SHEET_URL,
  AUTO_SYNC_MIN_INTERVAL_MS,
  buildSubscriptionId,
  eventDedupKey,
  extractGoogleSheetInfo,
  isSyncDue,
  parseChurchCalendarInput,
  parseChurchCalendarJson,
  parseChurchCalendarTable,
  parseDelimitedRows,
  parseGoogleSheetTabs,
  parseVerseReference,
  removeSubscription,
  SAMPLE_CHURCH_CALENDAR_CSV,
  SAMPLE_CHURCH_CALENDAR_JSON,
  todoDedupKey,
  upsertSubscription,
} from '../churchCalendarImport.ts';

const BOOKS: Record<number, string> = {
  1: 'Genesis',
  19: 'Psalms',
  24: 'Jeremiah',
  43: 'John',
  45: 'Romans',
  62: '1 John',
};

const CHAPTERS: Record<number, number> = {
  1: 50,
  19: 150,
  24: 52,
  43: 21,
  45: 16,
  62: 5,
};

test('parses sample church calendar JSON template cleanly', () => {
  const res = parseChurchCalendarJson(SAMPLE_CHURCH_CALENDAR_JSON, BOOKS, CHAPTERS, '2026');
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.pack.churchName, 'Grace Fellowship Church');
  assert.equal(res.pack.promises.length, 3);
  assert.equal(res.pack.events.length, 2);
  assert.equal(res.pack.todos.length, 1);
  assert.equal(res.warnings.length, 0);
});

test('parses sample church calendar CSV with quoted commas cleanly', () => {
  const res = parseChurchCalendarTable(SAMPLE_CHURCH_CALENDAR_CSV, BOOKS, CHAPTERS, '2026', 'TPM Karnataka');
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.pack.churchName, 'TPM Karnataka');
  assert.equal(res.pack.promises.length, 3);
  assert.equal(res.pack.events.length, 2);
  assert.equal(res.pack.events[0].reminderEnabled, true);
  assert.equal(res.pack.events[1].notes, 'Psalms 23, reflection');
  assert.equal(res.pack.events[1].reminderEnabled, false);
  assert.equal(res.pack.todos.length, 1);
  assert.equal(res.warnings.length, 0);
});

test('parses TSV copy-pasted straight from Excel with Reference column and flexible dates', () => {
  const tsv = [
    'type\tDATE\tTitle\tReference\tTime\tLocation\tReminder\tChurch',
    'Yearly\t2026\tYear Verse\tJeremiah 29:11\t\t\t\tCity Church',
    'Monthly\tJan 2026\tJan Verse\t1 John 3:16\t\t\t\tCity Church',
    'Meeting\t04/01/2026\tSunday Service\t\t9:30 AM\tMain Hall\tyes\tCity Church',
    'Task\t2026-01-10\tPrayer & Fasting\t\t\t\t\tCity Church',
    'Event\tbad-date\tShould Skip\t\t\t\t\tCity Church',
  ].join('\r\n');

  const res = parseChurchCalendarInput(tsv, BOOKS, CHAPTERS, '2026');
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.pack.churchName, 'City Church');
  assert.equal(res.pack.promises.length, 2);
  assert.equal(res.pack.promises[1].targetDate, '2026-01');
  assert.equal(res.pack.promises[1].bookNumber, 62);
  assert.equal(res.pack.promises[1].chapter, 3);
  assert.equal(res.pack.promises[1].verseNumber, 16);
  assert.equal(res.pack.events.length, 1);
  assert.equal(res.pack.events[0].date, '2026-01-04');
  assert.equal(res.pack.events[0].reminderEnabled, true);
  assert.equal(res.pack.todos.length, 1);
  assert.equal(res.warnings.length, 1);
});

test('handles RFC-4180 escaped quotes and blank lines', () => {
  const rows = parseDelimitedRows('\uFEFFType,Notes\n\nevent,"He said ""Amen"", then prayed"\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[1][1], 'He said "Amen", then prayed');
});

test('extracts Google Sheet ID, gid, CSV export URLs, and tab metadata', () => {
  const url = 'https://docs.google.com/spreadsheets/d/1-OIRvxMIxHRQx9hx7k1ab41n_ZxBzqdQlpLzkZyFAHI/edit?gid=0#gid=0';
  const info = extractGoogleSheetInfo(url);
  assert.deepEqual(info, {
    sheetId: '1-OIRvxMIxHRQx9hx7k1ab41n_ZxBzqdQlpLzkZyFAHI',
    gid: '0',
  });
  assert.equal(
    buildGoogleSheetCsvUrl(url),
    'https://docs.google.com/spreadsheets/d/1-OIRvxMIxHRQx9hx7k1ab41n_ZxBzqdQlpLzkZyFAHI/export?format=csv&gid=0'
  );
  assert.equal(
    buildGoogleSheetCsvUrl(DEFAULT_CHURCH_SHEET_URL, { tabName: 'TPM Karnataka' }),
    'https://docs.google.com/spreadsheets/d/1-OIRvxMIxHRQx9hx7k1ab41n_ZxBzqdQlpLzkZyFAHI/gviz/tq?tqx=out:csv&sheet=TPM%20Karnataka'
  );
  assert.equal(
    buildGoogleSheetHtmlViewUrl(url),
    'https://docs.google.com/spreadsheets/d/1-OIRvxMIxHRQx9hx7k1ab41n_ZxBzqdQlpLzkZyFAHI/htmlview'
  );

  const html = `items.push({name: "TPM Karnataka", pageUrl: "https:\\/\\/docs.google.com\\/...", gid: "0",initialSheet: true});items.push({name: "Grace \\"City\\"", pageUrl: "...", gid: "12345"});`;
  assert.deepEqual(parseGoogleSheetTabs(html), [
    { name: 'TPM Karnataka', gid: '0' },
    { name: 'Grace "City"', gid: '12345' },
  ]);
});

test('parses compact scripture references', () => {
  assert.deepEqual(parseVerseReference('Psalms 23:1', BOOKS), { bookNumber: 19, chapter: 23, verseNumber: 1 });
  assert.deepEqual(parseVerseReference('1 John 3:16-18', BOOKS), { bookNumber: 62, chapter: 3, verseNumber: 16 });
  assert.equal(parseVerseReference('NotABook 1:1', BOOKS), null);
});

test('supports numeric bookNumber, aliases, and skips invalid JSON entries with warnings', () => {
  const raw = JSON.stringify({
    churchName: 'Test Church',
    year: 2026,
    monthlyPromises: [
      { month: '2026-03', book: 'ps', chapter: 23, verse: 1 },
      { month: '2026-13', book: 'John', chapter: 3, verse: 16 },
      { month: '2026-04', book: 62, chapter: 99, verse: 1 },
    ],
    events: [
      { date: '2026-02-31', title: 'Bad date' },
      { date: '2026-03-08', title: 'Prayer Night', time: '7:00 PM' },
    ],
  });
  const res = parseChurchCalendarJson(raw, BOOKS, CHAPTERS, '2026');
  assert.equal(res.ok, true);
  if (!res.ok) return;
  assert.equal(res.pack.promises.length, 1);
  assert.equal(res.pack.promises[0].bookNumber, 19);
  assert.equal(res.pack.events.length, 1);
  assert.equal(res.warnings.length, 3);
});

test('rejects invalid JSON, empty tables, and missing columns', () => {
  assert.equal(parseChurchCalendarJson('{bad json', BOOKS, CHAPTERS).ok, false);
  assert.equal(parseChurchCalendarJson('{}', BOOKS, CHAPTERS).ok, false);
  assert.equal(parseChurchCalendarTable('', BOOKS, CHAPTERS).ok, false);
  assert.equal(parseChurchCalendarTable('Foo,Bar\n1,2', BOOKS, CHAPTERS).ok, false);
});

test('dedup keys normalize case and whitespace', () => {
  assert.equal(
    eventDedupKey('2026-01-04', 'Sunday Worship', '10:00 AM'),
    eventDedupKey('2026-01-04', ' sunday worship ', '10:00 am')
  );
  assert.equal(
    todoDedupKey('2026-01-01', 'Fast & Pray'),
    todoDedupKey('2026-01-01', 'fast & pray ')
  );
});

test('manages multi-tab subscriptions and auto-sync throttling', () => {
  const sheetUrl = DEFAULT_CHURCH_SHEET_URL;
  const idA = buildSubscriptionId(sheetUrl, 'TPM Karnataka', '0');
  const idB = buildSubscriptionId(sheetUrl, 'TPM Conventions 2027', '12345');
  assert.notEqual(idA, idB);

  const subA = {
    id: idA,
    sourceUrl: sheetUrl,
    csvUrl: buildGoogleSheetCsvUrl(sheetUrl, { gid: '0' })!,
    tabName: 'TPM Karnataka',
    gid: '0',
    churchName: 'TPM Karnataka',
    lastSyncedAt: '2026-12-28T08:00:00.000Z',
  };
  const subB = {
    id: idB,
    sourceUrl: sheetUrl,
    csvUrl: buildGoogleSheetCsvUrl(sheetUrl, { gid: '12345' })!,
    tabName: 'TPM Conventions 2027',
    gid: '12345',
    churchName: 'TPM Conventions 2027',
  };

  let list = upsertSubscription([], subA);
  list = upsertSubscription(list, subB);
  assert.equal(list.length, 2);

  // Upserting existing id updates in place without creating duplicates
  list = upsertSubscription(list, { ...subA, lastAddedSummary: '+2 events' });
  assert.equal(list.length, 2);
  assert.equal(list[0].lastAddedSummary, '+2 events');

  const lastMs = Date.parse(subA.lastSyncedAt);
  assert.equal(isSyncDue(subA, lastMs + 60_000), false);
  assert.equal(isSyncDue(subA, lastMs + AUTO_SYNC_MIN_INTERVAL_MS + 1), true);
  assert.equal(isSyncDue(subB, lastMs), true);

  list = removeSubscription(list, idA);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, idB);
});
