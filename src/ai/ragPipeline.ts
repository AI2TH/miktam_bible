import { generateResponse, isModelLoaded } from './llamaEngine';
import { searchFTS } from '../services/searchService';
import { getStrongsEntry, getCrossReferences } from '../services/concordanceService';
import { initSearchDatabase } from '../services/database';
import { buildRAGPrompt, BIBLE_SYSTEM_PROMPT } from './prompts';
import {
  buildGroundedContext,
  formatVerifiedFallback,
  parseExplicitVerseRefs,
  parseStrongsNumbers,
  verifyGroundedAnswer,
  type StrongsContextEntry,
} from './grounding';
import type { RAGStreamChunk } from '../types/ai';
import type { SearchResult } from '../types/bible';
import { BOOK_NAMES } from '../utils/constants';
import { getBookName } from '../utils/bookTranslations';
import { buildModelMissingReply } from './modelMissingReply';

/** Keep legacy SmolLM2 disabled; enable only once verified v2 Bible-only GGUF is integrated. */
const ENABLE_LOCAL_SLM = false;

async function fetchExplicitVerses(
  query: string,
  versionId: string
): Promise<{ results: SearchResult[]; hadExplicitRef: boolean }> {
  const explicitRefs = parseExplicitVerseRefs(query, BOOK_NAMES);
  if (explicitRefs.length === 0) return { results: [], hadExplicitRef: false };

  const normVersion = (versionId || 'kjv').toLowerCase().trim();
  const db = await initSearchDatabase();
  const results: SearchResult[] = [];

  for (const er of explicitRefs) {
    let row = await db.getFirstAsync<any>(
      `SELECT id, version_id, book_number, chapter, verse_number, text
       FROM verses
       WHERE book_number = ? AND chapter = ? AND verse_number = ? AND LOWER(version_id) = ?
       LIMIT 1`,
      [er.bookNumber, er.chapter, er.verseNumber, normVersion]
    );
    if (!row && normVersion !== 'kjv') {
      row = await db.getFirstAsync<any>(
        `SELECT id, version_id, book_number, chapter, verse_number, text
         FROM verses
         WHERE book_number = ? AND chapter = ? AND verse_number = ? AND LOWER(version_id) = 'kjv'
         LIMIT 1`,
        [er.bookNumber, er.chapter, er.verseNumber]
      );
    }
    if (row) {
      const bookName = getBookName(row.book_number, normVersion) || BOOK_NAMES[row.book_number];
      results.push({
        verse: {
          id: row.id,
          versionId: row.version_id,
          bookNumber: row.book_number,
          chapter: row.chapter,
          verseNumber: row.verse_number,
          text: row.text,
        },
        bookName,
        score: 100,
        snippet: String(row.text || '').slice(0, 150),
        source: 'fts',
      });
    }
  }
  return { results, hadExplicitRef: true };
}

async function fetchStrongsAndCrossRefs(
  query: string,
  verses: SearchResult[],
  versionId: string
): Promise<{ strongs: StrongsContextEntry[]; combinedVerses: SearchResult[] }> {
  const strongsCodes = parseStrongsNumbers(query);
  const strongs: StrongsContextEntry[] = [];
  for (const code of strongsCodes.slice(0, 3)) {
    const entry = await getStrongsEntry(code);
    if (entry) {
      strongs.push({
        strongsNumber: entry.strongsNumber,
        language: entry.language,
        originalWord: entry.originalWord,
        transliteration: entry.transliteration,
        definition: entry.definition || entry.shortDefinition,
      });
    }
  }

  const combined = [...verses];
  const seen = new Set(combined.map((r) => `${r.verse.bookNumber}:${r.verse.chapter}:${r.verse.verseNumber}`));

  // Enrich top verse with up to 2 high-confidence SQLite cross-references
  if (combined.length > 0 && combined.length < 6) {
    const top = combined[0].verse;
    try {
      const xrefs = await getCrossReferences(top.bookNumber, top.chapter, top.verseNumber, versionId);
      for (const xr of xrefs.slice(0, 2)) {
        const key = `${xr.targetBook}:${xr.targetChapter}:${xr.targetVerseStart}`;
        if (seen.has(key) || !xr.targetText) continue;
        seen.add(key);
        combined.push({
          verse: {
            id: 0,
            versionId,
            bookNumber: xr.targetBook,
            chapter: xr.targetChapter,
            verseNumber: xr.targetVerseStart,
            text: xr.targetText,
          },
          bookName: getBookName(xr.targetBook, versionId) || BOOK_NAMES[xr.targetBook] || '',
          score: 0.5,
          snippet: xr.targetText.slice(0, 150),
          source: 'fts',
        });
      }
    } catch {
      // Cross-reference table optional in minimal DB states
    }
  }

  return { strongs, combinedVerses: combined };
}

/**
 * 3-Layer Grounded RAG Pipeline (installed SQLite Bible DBs -> Context-Locked SLM -> Citation Verifier).
 */
export async function askBible(
  query: string,
  versionId: string,
  onChunk: (chunk: RAGStreamChunk) => void
): Promise<void> {
  if (__DEV__) console.log('[RAG] askBible initiated. Query length:', query.length, 'Version:', versionId);
  try {
    const { results: explicitVerses, hadExplicitRef } = await fetchExplicitVerses(query, versionId);
    if (hadExplicitRef && explicitVerses.length === 0) {
      onChunk({
        type: 'model_missing',
        fullText: 'Not found in your installed Bible database: the requested verse reference does not exist.',
        citedVerses: [],
      });
      return;
    }

    const ftsResults: SearchResult[] = hadExplicitRef
      ? []
      : await searchFTS(query, versionId, 6, true);
    const mergedInitial = [...explicitVerses, ...ftsResults];
    const { strongs, combinedVerses } = await fetchStrongsAndCrossRefs(query, mergedInitial, versionId);

    if (!ENABLE_LOCAL_SLM || !isModelLoaded()) {
      const reply =
        strongs.length > 0 || hadExplicitRef
          ? formatVerifiedFallback(
              combinedVerses,
              strongs,
              (n) => getBookName(n, versionId) || BOOK_NAMES[n] || `Book ${n}`,
              "Verified passages from your installed Bible database:"
            )
          : buildModelMissingReply(combinedVerses, (n) => getBookName(n, versionId));
      onChunk({ type: 'model_missing', fullText: reply.content, citedVerses: reply.citedVerses });
      return;
    }

    // Layer 1 gate: never invoke the generator when zero Bible/Strong's matches exist
    if (combinedVerses.length === 0 && strongs.length === 0) {
      onChunk({
        type: 'done',
        fullText: 'No matching passages were found in your installed Bible databases.',
      });
      return;
    }

    const contextText = buildGroundedContext(
      combinedVerses,
      strongs,
      (n) => getBookName(n, versionId) || BOOK_NAMES[n] || `Book ${n}`
    );
    const prompt = buildRAGPrompt(BIBLE_SYSTEM_PROMPT, contextText, query);

    const rawOutput = await generateResponse(prompt, undefined, 320);
    const verification = verifyGroundedAnswer({
      rawOutput,
      retrievedVerses: combinedVerses,
      bookNames: BOOK_NAMES,
      strongsNumbers: strongs.map((s) => s.strongsNumber),
    });

    if (!verification.verified) {
      const safe = formatVerifiedFallback(
        combinedVerses,
        strongs,
        (n) => getBookName(n, versionId) || BOOK_NAMES[n] || `Book ${n}`,
        'Verified scripture passages from your installed Bible database:'
      );
      for (const c of safe.citedVerses) onChunk({ type: 'citation', citation: c });
      onChunk({ type: 'done', fullText: safe.content });
      return;
    }

    for (const c of verification.citedVerses) {
      onChunk({ type: 'citation', citation: c });
    }
    onChunk({ type: 'done', fullText: verification.answer });
  } catch (error) {
    console.error('[RAG] Error occurred in askBible:', error);
    onChunk({
      type: 'error',
      error: error instanceof Error ? error.message : 'Unknown error during AI generation',
    });
  }
}
