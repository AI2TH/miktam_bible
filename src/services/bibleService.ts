import { getDatabase } from './database';
import type { Verse, Book, BibleVersion } from '../types/bible';
import { cleanVerseText } from '../utils/bibleUtils';

// ─── BIBLE VERSIONS ──────────────────────────────

function mapAndDedupeVersions(rows: any[], forceDownloaded: boolean = false): BibleVersion[] {
  const byId = new Map<string, BibleVersion>();
  for (const r of rows) {
    const key = String(r.id || '').toLowerCase().trim();
    if (!key) continue;
    const isDl = forceDownloaded || r.is_downloaded === 1 || key === 'kjv';
    const candidate: BibleVersion = {
      id: r.id,
      name: r.name,
      language: r.language,
      isDownloaded: isDl,
      downloadDate: r.download_date,
      totalSizeMb: r.total_size_mb,
    };
    const existing = byId.get(key);
    if (!existing) {
      byId.set(key, candidate);
    } else {
      // Prefer canonical lowercase id and preserve downloaded flag/date if either row had it
      const keepCandidate = candidate.id === key && existing.id !== key;
      const mergedDownloaded = existing.isDownloaded || candidate.isDownloaded;
      const base = keepCandidate ? candidate : existing;
      byId.set(key, {
        ...base,
        isDownloaded: mergedDownloaded,
        downloadDate: base.downloadDate || candidate.downloadDate || existing.downloadDate,
      });
    }
  }
  return Array.from(byId.values());
}

/** Get all registered Bible versions (downloaded or not) */
export async function getAllVersions(): Promise<BibleVersion[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<any>('SELECT * FROM bible_versions ORDER BY name');
  return mapAndDedupeVersions(rows, false);
}

/** Get only downloaded versions */
export async function getDownloadedVersions(): Promise<BibleVersion[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<any>(
    "SELECT * FROM bible_versions WHERE is_downloaded = 1 OR LOWER(id) = 'kjv' ORDER BY CASE WHEN LOWER(id) = 'kjv' THEN 0 ELSE 1 END, name ASC"
  );
  return mapAndDedupeVersions(rows, true);
}

export interface BibleLanguageRecord {
  code: string;
  name: string;
  localName: string;
  versionCount: number;
}

/** Get all registered languages ordered by name */
export async function getAllLanguages(): Promise<BibleLanguageRecord[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<any>(
    'SELECT * FROM bible_languages ORDER BY name'
  );
  return rows.map(r => ({
    code: r.code,
    name: r.name,
    localName: r.local_name,
    versionCount: r.version_count,
  }));
}

/** Get versions for a specific language or filter query */
export async function getVersionsByLanguage(langCode: string): Promise<BibleVersion[]> {
  const db = getDatabase();
  const query = langCode === 'all'
    ? 'SELECT * FROM bible_versions ORDER BY is_downloaded DESC, name ASC'
    : 'SELECT * FROM bible_versions WHERE language = ? ORDER BY is_downloaded DESC, name ASC';
  const params = langCode === 'all' ? [] : [langCode];
  const rows = await db.getAllAsync<any>(query, params);
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    language: r.language,
    isDownloaded: r.is_downloaded === 1,
    downloadDate: r.download_date,
    totalSizeMb: r.total_size_mb,
  }));
}

// ─── BOOKS ───────────────────────────────────────

/** Get all 66 books for a version, ordered by book_number */
export async function getBooks(versionId: string): Promise<Book[]> {
  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const db = getDatabase();
  const rows = await db.getAllAsync<any>(
    'SELECT * FROM books WHERE LOWER(version_id) = ? ORDER BY book_number',
    [normVersion]
  );
  return rows.map(r => ({
    id: r.id,
    versionId: r.version_id,
    bookNumber: r.book_number,
    name: r.name,
    abbreviation: r.abbreviation,
    testament: r.testament,
    totalChapters: r.total_chapters,
  }));
}

/** Get a single book by number */
export async function getBook(versionId: string, bookNumber: number): Promise<Book | null> {
  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const db = getDatabase();
  const row = await db.getFirstAsync<any>(
    'SELECT * FROM books WHERE LOWER(version_id) = ? AND book_number = ?',
    [normVersion, bookNumber]
  );
  if (!row) return null;
  return {
    id: row.id,
    versionId: row.version_id,
    bookNumber: row.book_number,
    name: row.name,
    abbreviation: row.abbreviation,
    testament: row.testament,
    totalChapters: row.total_chapters,
  };
}

// ─── VERSES ──────────────────────────────────────

// Recently read chapters, so going back and forth between chapters (and the
// reader's re-render on open) does not query the database again.
const CHAPTER_CACHE_LIMIT = 30;
const chapterCache = new Map<string, Verse[]>();
const chapterRequests = new Map<string, Promise<Verse[]>>();

/** Forget cached chapters. Call after a translation is downloaded or deleted. */
export function clearChapterCache(): void {
  chapterCache.clear();
  chapterRequests.clear();
}

export function getChapterVerses(
  versionId: string,
  bookNumber: number,
  chapter: number
): Promise<Verse[]> {
  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const key = `${normVersion}|${bookNumber}|${chapter}`;

  const cached = chapterCache.get(key);
  if (cached) {
    // Refresh its position so the most recently read chapters are kept
    chapterCache.delete(key);
    chapterCache.set(key, cached);
    return Promise.resolve(cached);
  }

  // Share one query between callers asking for the same chapter at once
  const inFlight = chapterRequests.get(key);
  if (inFlight) return inFlight;

  const request = queryChapterVerses(normVersion, bookNumber, chapter)
    .then((verses) => {
      // Never cache an empty chapter list so transient lock/load issues never stick
      if (verses.length > 0 && chapterRequests.get(key) === request) {
        chapterCache.set(key, verses);
        if (chapterCache.size > CHAPTER_CACHE_LIMIT) {
          const oldest = chapterCache.keys().next().value;
          if (oldest !== undefined) chapterCache.delete(oldest);
        }
      }
      return verses;
    })
    .finally(() => {
      if (chapterRequests.get(key) === request) chapterRequests.delete(key);
    });
  chapterRequests.set(key, request);
  return request;
}

async function queryChapterVerses(
  normVersion: string,
  bookNumber: number,
  chapter: number
): Promise<Verse[]> {
  console.log(`[bibleService] getChapterVerses called for versionId="${normVersion}", bookNumber=${bookNumber}, chapter=${chapter}`);
  const db = getDatabase();
  try {
    let rows = await db.getAllAsync<any>(
      `SELECT * FROM verses
       WHERE LOWER(version_id) = ? AND book_number = ? AND chapter = ?
       ORDER BY verse_number`,
      [normVersion, bookNumber, chapter]
    );

    // Only fallback if this version has ZERO verses in the database (e.g. unseeded study module)
    // Never fallback if the version exists locally but simply doesn't contain this book (e.g. partial NT or Psalms)
    if (rows.length === 0 && normVersion !== 'kjv') {
      const anyVerses = await db.getFirstAsync<any>(
        'SELECT id FROM verses WHERE LOWER(version_id) = ? LIMIT 1',
        [normVersion]
      );
      if (!anyVerses) {
        console.log(`[bibleService] No verses at all in DB for ${normVersion}, falling back to kjv`);
        rows = await db.getAllAsync<any>(
          `SELECT * FROM verses
           WHERE LOWER(version_id) = 'kjv' AND book_number = ? AND chapter = ?
           ORDER BY verse_number`,
          [bookNumber, chapter]
        );
      }
    }

    console.log(`[bibleService] getChapterVerses fetched ${rows.length} verses`);
    return rows.map(r => ({
      id: r.id,
      versionId: r.version_id,
      bookNumber: r.book_number,
      chapter: r.chapter,
      verseNumber: r.verse_number,
      text: r.text,
    }));
  } catch (err) {
    console.error(`[bibleService] getChapterVerses failed:`, err);
    throw err;
  }
}

/** Get a single verse */
export async function getVerse(
  versionId: string,
  bookNumber: number,
  chapter: number,
  verseNumber: number
): Promise<Verse | null> {
  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const db = getDatabase();
  const row = await db.getFirstAsync<any>(
    `SELECT * FROM verses
     WHERE LOWER(version_id) = ? AND book_number = ? AND chapter = ? AND verse_number = ?`,
    [normVersion, bookNumber, chapter, verseNumber]
  );
  if (!row) return null;
  return {
    id: row.id,
    versionId: row.version_id,
    bookNumber: row.book_number,
    chapter: row.chapter,
    verseNumber: row.verse_number,
    text: cleanVerseText(row.text),
  };
}

/** Get total chapter count for a book */
export async function getChapterCount(versionId: string, bookNumber: number): Promise<number> {
  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const db = getDatabase();
  const row = await db.getFirstAsync<{ cnt: number }>(
    'SELECT MAX(chapter) as cnt FROM verses WHERE LOWER(version_id) = ? AND book_number = ?',
    [normVersion, bookNumber]
  );
  return row?.cnt ?? 0;
}
