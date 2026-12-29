import { getDatabase } from './database';
import { BOOK_NAMES } from '../utils/constants';
import { getBookName } from '../utils/bookTranslations';
import { cleanVerseText } from '../utils/bibleUtils';
import type { OriginalWord, StrongsEntry, CrossReferenceWithText } from '../types/concordance';

function safeJsonParse<T>(jsonStr: any, fallback: T): T {
  if (!jsonStr || typeof jsonStr !== 'string') return fallback;
  try {
    return JSON.parse(jsonStr) as T;
  } catch {
    return fallback;
  }
}

// ─── INTERLINEAR (Word-by-Word) ──────────────────

/**
 * Get all original language words for a specific verse.
 * Returns words in order (word_position) for interlinear display.
 */
export async function getOriginalWords(
  bookNumber: number,
  chapter: number,
  verseNumber: number
): Promise<OriginalWord[]> {
  const db = getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT * FROM original_words
     WHERE book_number = ? AND chapter = ? AND verse_number = ?
     ORDER BY word_position`,
    [bookNumber, chapter, verseNumber]
  );
  return rows.map(r => ({
    id: r.id,
    bookNumber: r.book_number,
    chapter: r.chapter,
    verseNumber: r.verse_number,
    wordPosition: r.word_position,
    originalText: r.original_text,
    transliteration: r.transliteration,
    strongsNumber: r.strongs_number,
    language: r.language,
    morphology: safeJsonParse(r.morphology, null),
    gloss: r.gloss,
  }));
}

// ─── STRONG'S DICTIONARY ─────────────────────────

/** Look up a single Strong's entry by number (e.g., "G26") */
export async function getStrongsEntry(strongsNumber: string): Promise<StrongsEntry | null> {
  const db = getDatabase();
  const row = await db.getFirstAsync<any>(
    'SELECT * FROM strongs_dictionary WHERE strongs_number = ?',
    [strongsNumber]
  );
  if (!row) return null;
  return {
    strongsNumber: row.strongs_number,
    language: row.language,
    originalWord: row.original_word,
    transliteration: row.transliteration,
    pronunciation: row.pronunciation || '',
    definition: row.definition,
    shortDefinition: row.short_definition || '',
    usageCount: row.usage_count,
    kjvTranslations: safeJsonParse(row.kjv_translations, []),
  };
}

export async function searchStrongs(query: string): Promise<StrongsEntry[]> {
  const db = getDatabase();

  // Normalize query (e.g. "g 26" -> "G26", "g-26" -> "G26")
  const normalized = query.replace(/[\s-]/g, '').toUpperCase();

  // Case 1: Exact Strong's Number Match (e.g., "G26" or "H26")
  if (/^[GH]\d+$/.test(normalized)) {
    // Try exact first
    let row = await db.getFirstAsync<any>(
      'SELECT * FROM strongs_dictionary WHERE strongs_number = ?',
      [normalized]
    );

    // Fallback: strip leading zeros (e.g. "G0026" -> "G26")
    if (!row) {
      const stripped = normalized.replace(/^([GH])0+/, '$1');
      row = await db.getFirstAsync<any>(
        'SELECT * FROM strongs_dictionary WHERE strongs_number = ?',
        [stripped]
      );
    }

    if (row) {
      return [{
        strongsNumber: row.strongs_number,
        language: row.language,
        originalWord: row.original_word,
        transliteration: row.transliteration,
        pronunciation: row.pronunciation || '',
        definition: row.definition,
        shortDefinition: row.short_definition || '',
        usageCount: row.usage_count,
        kjvTranslations: safeJsonParse(row.kjv_translations, []),
      }];
    }
  }

  // Case 2: Partial/Prefix Strong's Number Match (e.g., "G2" or "G26*")
  if (/^[GH]\d+\*?$/.test(normalized)) {
    const prefix = normalized.replace('*', '');
    const rows = await db.getAllAsync<any>(
      'SELECT * FROM strongs_dictionary WHERE strongs_number LIKE ? ORDER BY strongs_number LIMIT 100',
      [`${prefix}%`]
    );
    if (rows.length > 0) {
      return rows.map((row: any) => ({
        strongsNumber: row.strongs_number,
        language: row.language,
        originalWord: row.original_word,
        transliteration: row.transliteration,
        pronunciation: row.pronunciation || '',
        definition: row.definition,
        shortDefinition: row.short_definition || '',
        usageCount: row.usage_count,
        kjvTranslations: safeJsonParse(row.kjv_translations, []),
      }));
    }
  }

  // Case 3: Regular text FTS match in definitions + KJV translations UNION (with safe LIKE fallback)
  const cleanQuery = query.replace(/['\"*]/g, '').trim();
  if (!cleanQuery) return [];

  const escapedQuery = cleanQuery.toLowerCase().replace(/[\\%_]/g, '\\$&');
  const likePattern = `%"${escapedQuery}"%`;
  const ftsMatch = `"${cleanQuery}"*`;
  let rows: any[];
  try {
    rows = await db.getAllAsync<any>(
      `SELECT sd.*, 1 as is_kjv_match, 0 as fts_rank
       FROM strongs_dictionary sd
       WHERE LOWER(sd.kjv_translations) LIKE ? ESCAPE '\\'

       UNION ALL

       SELECT sd.*, 0 as is_kjv_match, f.rank as fts_rank
       FROM strongs_fts f
       JOIN strongs_dictionary sd ON sd.rowid = f.rowid
       WHERE f.strongs_fts MATCH ?
         AND sd.rowid NOT IN (
           SELECT rowid FROM strongs_dictionary WHERE LOWER(kjv_translations) LIKE ? ESCAPE '\\'
         )

       ORDER BY is_kjv_match DESC, fts_rank
       LIMIT 500`,
      [likePattern, ftsMatch, likePattern]
    );
  } catch {
    const looseLike = `%${escapedQuery}%`;
    rows = await db.getAllAsync<any>(
      `SELECT sd.*, CASE WHEN LOWER(sd.kjv_translations) LIKE ? ESCAPE '\\' THEN 1 ELSE 0 END as is_kjv_match
       FROM strongs_dictionary sd
       WHERE LOWER(sd.kjv_translations) LIKE ? ESCAPE '\\'
          OR LOWER(sd.definition) LIKE ? ESCAPE '\\'
          OR LOWER(sd.short_definition) LIKE ? ESCAPE '\\'
          OR LOWER(sd.transliteration) LIKE ? ESCAPE '\\'
       ORDER BY is_kjv_match DESC, sd.usage_count DESC
       LIMIT 500`,
      [likePattern, likePattern, looseLike, looseLike, looseLike]
    );
  }

  return rows.map((r: any) => ({
    strongsNumber: r.strongs_number,
    language: r.language,
    originalWord: r.original_word,
    transliteration: r.transliteration,
    pronunciation: r.pronunciation || '',
    definition: r.definition,
    shortDefinition: r.short_definition || '',
    usageCount: r.usage_count,
    kjvTranslations: safeJsonParse(r.kjv_translations, []),
  }));
}

/**
 * Find all verses that contain a specific Strong's number.
 * E.g., getVersesByStrongs("G26") → all verses with ἀγάπη (agape/love)
 */
export async function getVersesByStrongs(
  strongsNumber: string,
  versionId: string = 'kjv'
): Promise<{ bookNumber: number; chapter: number; verseNumber: number; text: string; bookName: string }[]> {
  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const normStrongs = strongsNumber.trim().toUpperCase();
  const db = getDatabase();
  let rows = await db.getAllAsync<any>(
    `SELECT DISTINCT ow.book_number, ow.chapter, ow.verse_number, v.text
     FROM original_words ow
     JOIN verses v ON v.book_number = ow.book_number
       AND v.chapter = ow.chapter
       AND v.verse_number = ow.verse_number
       AND LOWER(v.version_id) = ?
     WHERE UPPER(ow.strongs_number) = ?
     ORDER BY ow.book_number, ow.chapter, ow.verse_number
     LIMIT 300`,
    [normVersion, normStrongs]
  );
  // Fallback to KJV when the active translation is partial (e.g., NT-only looking up an OT Hebrew word)
  if (rows.length === 0 && normVersion !== 'kjv') {
    rows = await db.getAllAsync<any>(
      `SELECT DISTINCT ow.book_number, ow.chapter, ow.verse_number, v.text
       FROM original_words ow
       JOIN verses v ON v.book_number = ow.book_number
         AND v.chapter = ow.chapter
         AND v.verse_number = ow.verse_number
         AND LOWER(v.version_id) = 'kjv'
       WHERE UPPER(ow.strongs_number) = ?
       ORDER BY ow.book_number, ow.chapter, ow.verse_number
       LIMIT 300`,
      [normStrongs]
    );
  }
  return rows.map(r => ({
    bookNumber: r.book_number,
    chapter: r.chapter,
    verseNumber: r.verse_number,
    text: cleanVerseText(r.text),
    bookName: getBookName(r.book_number, normVersion) || BOOK_NAMES[r.book_number] || '',
  }));
}

// ─── CROSS-REFERENCES ────────────────────────────

/**
 * Get cross-references for a verse, with target verse text resolved.
 * Groups by relationship type. Returns max 20 cross-refs.
 */
export async function getCrossReferences(
  bookNumber: number,
  chapter: number,
  verseNumber: number,
  versionId: string = 'kjv'
): Promise<CrossReferenceWithText[]> {
  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const db = getDatabase();
  const rows = await db.getAllAsync<any>(
    `SELECT cr.*, COALESCE(v.text, v_kjv.text, '') as target_text,
       CASE WHEN v.text IS NOT NULL THEN v.version_id
            WHEN v_kjv.text IS NOT NULL THEN v_kjv.version_id END AS target_version_id
     FROM cross_references cr
     LEFT JOIN verses v ON v.book_number = cr.target_book
       AND v.chapter = cr.target_chapter
       AND v.verse_number = cr.target_verse_start
       AND LOWER(v.version_id) = ?
     LEFT JOIN verses v_kjv ON v_kjv.book_number = cr.target_book
       AND v_kjv.chapter = cr.target_chapter
       AND v_kjv.verse_number = cr.target_verse_start
       AND LOWER(v_kjv.version_id) = 'kjv'
     WHERE cr.source_book = ? AND cr.source_chapter = ? AND cr.source_verse_start = ?
     ORDER BY cr.confidence DESC, cr.votes DESC
     LIMIT 20`,
    [normVersion, bookNumber, chapter, verseNumber]
  );

  return rows.map(r => {
    const targetBookName = getBookName(r.target_book, r.target_version_id ?? normVersion) || BOOK_NAMES[r.target_book] || '';
    const targetLabel = r.target_verse_end
      ? `${targetBookName} ${r.target_chapter}:${r.target_verse_start}-${r.target_verse_end}`
      : `${targetBookName} ${r.target_chapter}:${r.target_verse_start}`;

    return {
      id: r.id,
      sourceBook: r.source_book,
      sourceChapter: r.source_chapter,
      sourceVerseStart: r.source_verse_start,
      sourceVerseEnd: r.source_verse_end,
      targetBook: r.target_book,
      targetChapter: r.target_chapter,
      targetVerseStart: r.target_verse_start,
      targetVerseEnd: r.target_verse_end,
      relationshipType: r.relationship_type,
      confidence: r.confidence,
      votes: r.votes,
      targetText: cleanVerseText(r.target_text || ''),
      targetVersionId: r.target_version_id,
      targetBookName,
      targetLabel,
    };
  });
}
