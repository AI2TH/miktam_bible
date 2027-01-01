import { initSearchDatabase } from './database';
import { rrfMerge } from '../utils/rrfMerge';
import { BOOK_NAMES } from '../utils/constants';
import { getBookName } from '../utils/bookTranslations';
import { cleanVerseText } from '../utils/bibleUtils';
import { buildRankedSearch, toPage, tokenizeQuery } from './searchQuery';
import type { SearchResult } from '../types/bible';

/**
 * Full-text search using FTS5 with highlighted snippets.
 * Returns ranked results with book name resolved.
 */
const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are', 'as', 'at',
  'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by',
  'did', 'do', 'does', 'doing', 'down', 'during',
  'each',
  'for', 'from', 'further',
  'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his', 'how',
  'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself',
  'me', 'more', 'most', 'my', 'myself',
  'no', 'nor', 'not',
  'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our', 'ours', 'ourselves', 'out', 'over', 'own',
  'same', 'she', 'should', 'so', 'some', 'such',
  'than', 'that', 'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there', 'these', 'they', 'this', 'those', 'through', 'to', 'too',
  'under', 'until', 'up',
  'very',
  'was', 'we', 'were', 'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'with',
  'you', 'your', 'yours', 'yourself', 'yourselves',
  // KJV / Biblical common words
  'shall', 'shalt', 'will', 'wilt', 'unto', 'thee', 'thou', 'thy', 'ye', 'hath', 'hast', 'saith', 'said', 'say'
]);

const SYNONYMS: Record<string, string[]> = {
  'worry': ['care', 'careful', 'thought', 'afraid', 'fear', 'troubled', 'worry'],
  'worried': ['care', 'careful', 'thought', 'afraid', 'fear', 'troubled', 'worry'],
  'worrying': ['care', 'careful', 'thought', 'afraid', 'fear', 'troubled', 'worry'],
  'anxious': ['care', 'careful', 'thought', 'afraid', 'fear', 'troubled', 'worry'],
  'anxiety': ['care', 'careful', 'thought', 'afraid', 'fear', 'troubled', 'worry'],
  'forgive': ['forgive', 'forgiven', 'forgiveness', 'pardon', 'remission', 'sins', 'blot'],
  'forgiveness': ['forgive', 'forgiven', 'forgiveness', 'pardon', 'remission', 'sins', 'blot'],
  'forgiving': ['forgive', 'forgiven', 'forgiveness', 'pardon', 'remission', 'sins', 'blot'],
  'sin': ['sin', 'sins', 'iniquity', 'transgression', 'trespass', 'wickedness', 'sinned'],
  'sins': ['sin', 'sins', 'iniquity', 'transgression', 'trespass', 'wickedness', 'sinned'],
  'sinning': ['sin', 'sins', 'iniquity', 'transgression', 'trespass', 'wickedness', 'sinned'],
  'faith': ['faith', 'believe', 'believeth', 'trust', 'assurance', 'believed'],
  'believe': ['faith', 'believe', 'believeth', 'trust', 'assurance', 'believed'],
  'believing': ['faith', 'believe', 'believeth', 'trust', 'assurance', 'believed'],
  'peace': ['peace', 'quietness', 'rest', 'still', 'quiet'],
  'peaceful': ['peace', 'quietness', 'rest', 'still', 'quiet'],
  'spirit': ['spirit', 'ghost', 'comforter'],
  'saved': ['saved', 'salvation', 'deliverance', 'redeem', 'redemption', 'save'],
  'salvation': ['saved', 'salvation', 'deliverance', 'redeem', 'redemption', 'save'],
  'love': ['love', 'loved', 'loveth', 'charity'],
  'loved': ['love', 'loved', 'loveth', 'charity'],
  'loving': ['love', 'loved', 'loveth', 'charity'],
  'heaven': ['heaven', 'heavens', 'paradise', 'glory'],
  'hell': ['hell', 'hades', 'sheol', 'grave', 'pit', 'damnation'],
  'pray': ['pray', 'prayer', 'supplication', 'ask', 'call', 'prayed'],
  'prayer': ['pray', 'prayer', 'supplication', 'ask', 'call', 'prayed'],
  'jesus': ['jesus', 'christ', 'savior', 'saviour', 'lord'],
  'christ': ['jesus', 'christ', 'savior', 'saviour', 'lord'],
  'god': ['god', 'lord', 'jehovah', 'father']
};

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSnippet(cleanText: string, words: string[] = [], maxLen = 170): string {
  const validWords = words.map((w) => w.trim()).filter((w) => w.length >= 2);
  let start = 0;
  if (cleanText.length > maxLen && validWords.length > 0) {
    const lower = cleanText.toLowerCase();
    let firstHit = -1;
    for (const w of validWords) {
      const idx = lower.indexOf(w.toLowerCase());
      if (idx !== -1 && (firstHit === -1 || idx < firstHit)) firstHit = idx;
    }
    if (firstHit > maxLen - 40) {
      start = Math.max(0, firstHit - 50);
      const nextSpace = cleanText.indexOf(' ', start);
      if (nextSpace !== -1 && nextSpace < firstHit) start = nextSpace + 1;
    }
  }
  const sliced = cleanText.slice(start);
  let windowText = sliced;
  let suffix = '';
  if (sliced.length > maxLen) {
    const cut = sliced.slice(0, maxLen);
    const lastSpace = cut.lastIndexOf(' ');
    windowText = (lastSpace > 80 ? cut.slice(0, lastSpace) : cut).trimEnd();
    suffix = '…';
  }
  const prefix = start > 0 ? '…' : '';
  let out = `${prefix}${windowText}${suffix}`;
  if (validWords.length > 0) {
    const sorted = [...new Set(validWords)].sort((a, b) => b.length - a.length);
    const pattern = new RegExp(`\\b(${sorted.map(escapeRegex).join('|')})`, 'gi');
    out = out.replace(pattern, '<b>$1</b>');
  }
  return out;
}

function toSearchResult(r: any, fallbackVersion: string, words: string[] = []): SearchResult {
  const cleanText = cleanVerseText(r.text);
  const resVer = (r.version_id || fallbackVersion || 'kjv').toLowerCase();
  return {
    verse: {
      id: r.id,
      versionId: r.version_id,
      bookNumber: r.book_number,
      chapter: r.chapter,
      verseNumber: r.verse_number,
      text: cleanText,
    },
    bookName: getBookName(r.book_number, resVer) || BOOK_NAMES[r.book_number] || `Book ${r.book_number}`,
    score: Math.abs(r.rank || 0),
    snippet: buildSnippet(cleanText, words),
    source: 'fts' as const,
  };
}

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, '\\$&');
}

async function searchAllDownloadedFts(
  words: string[],
  limit: number,
  offset: number
): Promise<{ results: SearchResult[]; hasMore: boolean }> {
  const db = await initSearchDatabase();
  const quoted = words.map((w) => `"${w}"`);
  const ftsQuery = words.length > 1 ? quoted.join(' AND ') : quoted[0];
  let rows = await db.getAllAsync<any>(
    `SELECT v.id, v.version_id, v.book_number, v.chapter, v.verse_number, v.text, f.rank
     FROM verses_fts f
     JOIN verses v ON v.id = f.rowid
     WHERE f.verses_fts MATCH ?
       AND v.book_number <= 66
       AND (LOWER(v.version_id) = 'kjv' OR LOWER(v.version_id) IN (SELECT LOWER(id) FROM bible_versions WHERE is_downloaded = 1))
     ORDER BY f.rank, v.id
     LIMIT ? OFFSET ?`,
    [ftsQuery, limit + 1, offset]
  );

  // Use OR fallback consistently across pages (SELECT 1 LIMIT 1 avoids full COUNT(*) scan)
  if (rows.length === 0 && words.length > 1) {
    const hasAndMatch = offset > 0
      ? await db.getFirstAsync<{ ok: number }>(
          `SELECT 1 AS ok
           FROM verses_fts f
           JOIN verses v ON v.id = f.rowid
           WHERE f.verses_fts MATCH ?
             AND v.book_number <= 66
             AND (LOWER(v.version_id) = 'kjv' OR LOWER(v.version_id) IN (SELECT LOWER(id) FROM bible_versions WHERE is_downloaded = 1))
           LIMIT 1`,
          [ftsQuery]
        )
      : null;
    if (!hasAndMatch) {
      rows = await db.getAllAsync<any>(
        `SELECT v.id, v.version_id, v.book_number, v.chapter, v.verse_number, v.text, f.rank
         FROM verses_fts f
         JOIN verses v ON v.id = f.rowid
         WHERE f.verses_fts MATCH ?
           AND v.book_number <= 66
           AND (LOWER(v.version_id) = 'kjv' OR LOWER(v.version_id) IN (SELECT LOWER(id) FROM bible_versions WHERE is_downloaded = 1))
         ORDER BY f.rank, v.id
         LIMIT ? OFFSET ?`,
        [quoted.join(' OR '), limit + 1, offset]
      );
    }
  }

  const page = toPage(rows, limit);
  return { results: page.rows.map((r) => toSearchResult(r, r.version_id, words)), hasMore: page.hasMore };
}

async function searchLikeFallback(
  words: string[],
  normVersion: string,
  limit: number,
  offset: number
): Promise<{ results: SearchResult[]; hasMore: boolean }> {
  const db = await initSearchDatabase();
  const terms = words.slice(0, 4);
  const likeClauses = terms.map(() => `LOWER(v.text) LIKE ? ESCAPE '\\'`).join(' AND ');
  const likeParams = terms.map((w) => `%${escapeLike(w)}%`);

  const versionClause =
    normVersion === 'all'
      ? `(LOWER(v.version_id) = 'kjv' OR LOWER(v.version_id) IN (SELECT LOWER(id) FROM bible_versions WHERE is_downloaded = 1))`
      : `LOWER(v.version_id) = ?`;

  const params: (string | number)[] = [
    ...(normVersion === 'all' ? [] : [normVersion]),
    ...likeParams,
    limit + 1,
    offset,
  ];

  const rows = await db.getAllAsync<any>(
    `SELECT v.id, v.version_id, v.book_number, v.chapter, v.verse_number, v.text, 0 AS rank
     FROM verses v
     WHERE ${versionClause}
       AND v.book_number <= 66
       AND ${likeClauses}
     ORDER BY v.book_number, v.chapter, v.verse_number, v.id
     LIMIT ? OFFSET ?`,
    params
  );
  const page = toPage(rows, limit);
  return {
    results: page.rows.map((r) => toSearchResult(r, normVersion === 'all' ? r.version_id : normVersion, terms)),
    hasMore: page.hasMore,
  };
}

/**
 * Fast FTS5 prefix search (e.g. `"forgiv"*`) so partial Latin/English/Romanized
 * typing hits the FTS5 index in milliseconds instead of falling back to a full
 * `LIKE '%...%'` table scan across tens of thousands of verse rows.
 */
async function searchFtsPrefix(
  words: string[],
  normVersion: string,
  limit: number,
  offset: number
): Promise<{ results: SearchResult[]; hasMore: boolean }> {
  const longWords = words.filter((w) => w.length >= 2);
  if (longWords.length === 0) return { results: [], hasMore: false };

  const db = await initSearchDatabase();
  const prefixExpr = longWords.map((w) => `"${w}"*`).join(' AND ');
  const versionClause =
    normVersion === 'all'
      ? `(LOWER(v.version_id) = 'kjv' OR LOWER(v.version_id) IN (SELECT LOWER(id) FROM bible_versions WHERE is_downloaded = 1))`
      : `LOWER(v.version_id) = ?`;
  const params: (string | number)[] = [
    prefixExpr,
    ...(normVersion === 'all' ? [] : [normVersion]),
    limit + 1,
    offset,
  ];

  const rows = await db.getAllAsync<any>(
    `SELECT v.id, v.version_id, v.book_number, v.chapter, v.verse_number, v.text, f.rank
     FROM verses_fts f
     JOIN verses v ON v.id = f.rowid
     WHERE f.verses_fts MATCH ?
       AND v.book_number <= 66
       AND ${versionClause}
     ORDER BY f.rank, v.id
     LIMIT ? OFFSET ?`,
    params
  );
  const page = toPage(rows, limit);
  return {
    results: page.rows.map((r) => toSearchResult(r, normVersion === 'all' ? r.version_id : normVersion, longWords)),
    hasMore: page.hasMore,
  };
}

/**
 * One page of the Search screen: phrase, then all-words, then any-word matches,
 * as a single ranked query (see searchQuery.ts), with FTS prefix matching and
 * LIKE fallback for CJK/non-space scripts. Supports `versionId === 'all'`.
 */
export async function searchVersesPage(
  query: string,
  versionId: string,
  limit: number = 20,
  offset: number = 0
): Promise<{ results: SearchResult[]; hasMore: boolean }> {
  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const { words } = tokenizeQuery(query);
  if (words.length === 0) return { results: [], hasMore: false };

  const hasNonSpaceCjk = /[\u3040-\u30ff\u4e00-\u9fff\u0e00-\u0e7f]/.test(query);

  if (hasNonSpaceCjk) {
    return searchLikeFallback(words, normVersion, limit, offset);
  }

  if (normVersion === 'all') {
    try {
      const ftsPage = await searchAllDownloadedFts(words, limit, offset);
      if (ftsPage.results.length > 0) return ftsPage;
    } catch (e) {
      console.warn('[Search] All-versions FTS failed, trying prefix/LIKE fallback:', e);
    }
    try {
      const prefixPage = await searchFtsPrefix(words, 'all', limit, offset);
      if (prefixPage.results.length > 0) return prefixPage;
    } catch (e) {
      console.warn('[Search] Prefix search failed:', e);
    }
    return words.some((w) => w.length >= 3) ? searchLikeFallback(words, 'all', limit, offset) : { results: [], hasMore: false };
  }

  const built = buildRankedSearch(words, normVersion, limit, offset);
  if (!built) return { results: [], hasMore: false };

  const db = await initSearchDatabase();
  try {
    const rows = await db.getAllAsync<any>(built.sql, built.params);
    if (rows.length > 0) {
      const page = toPage(rows, limit);
      return { results: page.rows.map((r) => toSearchResult(r, normVersion, words)), hasMore: page.hasMore };
    }
  } catch (e) {
    console.warn('[Search] Ranked FTS search failed, falling back:', e);
  }

  try {
    const prefixPage = await searchFtsPrefix(words, normVersion, limit, offset);
    if (prefixPage.results.length > 0) return prefixPage;
  } catch (e) {
    console.warn('[Search] Version prefix search failed:', e);
  }

  // Fallback to substring LIKE search for non-Latin scripts or substrings >= 3 chars
  const hasNonAscii = /[^\x00-\x7F]/.test(query);
  if (hasNonAscii || words.some((w) => w.length >= 3)) {
    return searchLikeFallback(words, normVersion, limit, offset);
  }
  return { results: [], hasMore: false };
}

export async function searchFTS(
  query: string,
  versionId: string,
  limit: number = 20,
  isRag: boolean = false,
  offset: number = 0
): Promise<SearchResult[]> {
  if (!isRag) {
    return (await searchVersesPage(query, versionId, limit, offset)).results;
  }

  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const db = await initSearchDatabase();

  const { cleanQuery, words: tokens } = tokenizeQuery(query);
  if (!cleanQuery || tokens.length === 0) return [];
  let words = tokens;

  // RAG Logic: Filter stop words and expand synonyms
  const filtered = words.filter(w => !STOP_WORDS.has(w));
  if (filtered.length > 0) words = filtered;

  const queryParts = words.map(w => {
    if (SYNONYMS[w]) {
      return '(' + SYNONYMS[w].map(syn => `"${syn}"`).join(' OR ') + ')';
    }
    return `"${w}"`;
  });

  let ftsQuery = queryParts.length > 0 ? queryParts.join(' AND ') : `"${cleanQuery}"`;
  let rows = await db.getAllAsync<any>(
    `SELECT v.id, v.version_id, v.book_number, v.chapter, v.verse_number, v.text, f.rank
     FROM verses_fts f
     JOIN verses v ON v.id = f.rowid
     WHERE f.verses_fts MATCH ? AND LOWER(v.version_id) = ? AND v.book_number <= 66
     ORDER BY f.rank
     LIMIT ? OFFSET ?`,
    [ftsQuery, normVersion, Number(limit), Number(offset)]
  );

  // Fallback to OR for RAG
  if (rows.length < 3 && words.length > 1) {
    ftsQuery = queryParts.join(' OR ');
    rows = await db.getAllAsync<any>(
      `SELECT v.id, v.version_id, v.book_number, v.chapter, v.verse_number, v.text, f.rank
       FROM verses_fts f
       JOIN verses v ON v.id = f.rowid
       WHERE f.verses_fts MATCH ? AND LOWER(v.version_id) = ? AND v.book_number <= 66
       ORDER BY f.rank
       LIMIT ? OFFSET ?`,
      [ftsQuery, normVersion, Number(limit), Number(offset)]
    );
  }

  return rows.map((r: any) => toSearchResult(r, normVersion));
}

/**
 * Hybrid search: combines FTS5 + vector similarity using RRF.
 * Used by the AI RAG pipeline for best retrieval quality.
 */
export async function hybridSearch(
  query: string,
  queryEmbedding: number[],
  versionId: string,
  topK: number = 10
): Promise<SearchResult[]> {
  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  // Step 1: FTS5 results
  const ftsResults = await searchFTS(query, normVersion, 20, true);

  // Step 2: Vector similarity results (sqlite-vec)
  let vectorResults: SearchResult[] = [];
  if (queryEmbedding && queryEmbedding.length > 0) {
    try {
      const db = await initSearchDatabase();
      const vectorRows = await db.getAllAsync<any>(
        `SELECT v.id, v.version_id, v.book_number, v.chapter, v.verse_number, v.text,
                ve.distance
         FROM verse_embeddings ve
         JOIN verses v ON LOWER(v.version_id) = LOWER(ve.version_id)
           AND v.book_number = ve.book_number
           AND v.chapter = ve.chapter
           AND v.verse_number = ve.verse_number
         WHERE LOWER(ve.version_id) = ?
           AND ve.embedding MATCH ?
         ORDER BY ve.distance
         LIMIT 20`,
        [normVersion, JSON.stringify(queryEmbedding)]
      );

      vectorResults = vectorRows.map((r: any) => {
        const cleanText = cleanVerseText(r.text);
        return {
          verse: {
            id: r.id,
            versionId: r.version_id,
            bookNumber: r.book_number,
            chapter: r.chapter,
            verseNumber: r.verse_number,
            text: cleanText,
          },
          bookName: getBookName(r.book_number, normVersion) || BOOK_NAMES[r.book_number] || `Book ${r.book_number}`,
          score: 1 - r.distance, // Convert distance to similarity
          snippet: cleanText.substring(0, 100),
          source: 'vector' as const,
        };
      });
    } catch (e) {
      // Gracefully catch cases where sqlite-vec/verse_embeddings is not yet initialized
      console.warn('[Search] Vector search failed or table not available. Falling back to FTS only.', e);
    }
  }

  // Step 3: RRF merge
  const merged = rrfMerge(ftsResults, vectorResults, topK);
  return merged;
}
