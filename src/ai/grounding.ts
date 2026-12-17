/**
 * Pure Bible RAG grounding, explicit-reference extraction, and post-generation
 * citation verification helpers (zero runtime/Expo imports -> unit-testable).
 */
import type { SearchResult, VerseRef } from '../types/bible';

export interface ExplicitVerseRef extends VerseRef {
  bookName: string;
}

export interface StrongsContextEntry {
  strongsNumber: string;
  language: string;
  originalWord: string;
  transliteration: string;
  definition: string;
}

export interface VerificationResult {
  verified: boolean;
  reason?: 'empty' | 'repetition_loop' | 'unverified_citation' | 'unverified_strongs';
  reasoning: string;
  answer: string;
  citedVerses: VerseRef[];
}

const BOOK_ALIASES: Record<string, number> = {
  gen: 1, genesis: 1,
  exo: 2, exod: 2, exodus: 2,
  lev: 3, leviticus: 3,
  num: 4, numbers: 4,
  deu: 5, deut: 5, deuteronomy: 5,
  jos: 6, josh: 6, joshua: 6,
  jdg: 7, judg: 7, judges: 7,
  rut: 8, ruth: 8,
  ps: 19, psa: 19, psalm: 19, psalms: 19,
  pro: 20, prov: 20, proverbs: 20,
  isa: 23, isaiah: 23,
  jer: 24, jeremiah: 24,
  dan: 27, daniel: 27,
  mat: 40, matt: 40, matthew: 40,
  mrk: 41, mk: 41, mark: 41,
  luk: 42, lk: 42, luke: 42,
  jhn: 43, jn: 43, john: 43,
  act: 44, acts: 44,
  rom: 45, romans: 45,
  gal: 48, galatians: 48,
  eph: 49, ephesians: 49,
  php: 50, phil: 50, philippians: 50,
  col: 51, colossians: 51,
  heb: 58, hebrews: 58,
  jas: 59, jam: 59, james: 59,
  jud: 65, jude: 65,
  rev: 66, revelation: 66,
};

function cleanInlineText(text: string): string {
  return text.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

function buildBookPattern(bookNames: Record<number, string>): {
  nameToBook: Map<string, number>;
  regex: RegExp;
} {
  const nameToBook = new Map<string, number>();
  for (const [k, name] of Object.entries(bookNames)) {
    nameToBook.set(name.toLowerCase(), Number(k));
  }
  for (const [alias, num] of Object.entries(BOOK_ALIASES)) {
    if (!nameToBook.has(alias)) nameToBook.set(alias, num);
  }
  const alternation = Array.from(nameToBook.keys())
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  return {
    nameToBook,
    regex: new RegExp(`\\b(${alternation})\\s+(\\d+):(\\d+)\\b`, 'gi'),
  };
}

/** Extract explicit `Book Chapter:Verse` references without overlapping numbered books. */
export function parseExplicitVerseRefs(
  text: string,
  bookNames: Record<number, string>
): ExplicitVerseRef[] {
  if (!text) return [];
  const { nameToBook, regex } = buildBookPattern(bookNames);
  const refs: ExplicitVerseRef[] = [];
  const seen = new Set<string>();

  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const bookNumber = nameToBook.get(match[1].toLowerCase());
    if (!bookNumber) continue;
    const chapter = parseInt(match[2], 10);
    const verseNumber = parseInt(match[3], 10);
    const key = `${bookNumber}:${chapter}:${verseNumber}`;
    if (!seen.has(key)) {
      seen.add(key);
      refs.push({
        bookNumber,
        bookName: bookNames[bookNumber] || match[1],
        chapter,
        verseNumber,
      });
    }
  }
  return refs;
}

/** Extract uppercase Strong's codes such as G26 or H430. */
export function parseStrongsNumbers(text: string): string[] {
  if (!text) return [];
  const matches = text.toUpperCase().match(/\b[GH]\d{1,5}\b/g);
  return matches ? Array.from(new Set(matches)) : [];
}

/** Format retrieved verses & Strong's entries to match the v2 trained `Context:` format. */
export function buildGroundedContext(
  verses: SearchResult[],
  strongsEntries: StrongsContextEntry[],
  bookName: (bookNumber: number) => string
): string {
  const lines: string[] = [];
  const seenRefs = new Set<string>();

  for (const r of verses) {
    const key = `${r.verse.bookNumber}:${r.verse.chapter}:${r.verse.verseNumber}`;
    if (seenRefs.has(key)) continue;
    seenRefs.add(key);
    lines.push(`${bookName(r.verse.bookNumber)} ${r.verse.chapter}:${r.verse.verseNumber}: ${cleanInlineText(r.verse.text)}`);
  }

  for (const s of strongsEntries) {
    lines.push(
      `Strong's ${s.strongsNumber} | Language: ${s.language} | Word: ${s.originalWord} (${s.transliteration})\nDefinition: ${cleanInlineText(s.definition)}`
    );
  }

  return lines.join('\n');
}

/** Split `### Reasoning:` trace from user-visible `### Answer:`. */
export function extractReasoningAndAnswer(rawOutput: string): { reasoning: string; answer: string } {
  const text = (rawOutput || '').trim();
  if (!text) return { reasoning: '', answer: '' };

  const marker = /###\s*Answer\s*:\s*/i;
  const idx = text.search(marker);
  if (idx === -1) {
    // Strip stray leading reasoning markers if model truncated before ### Answer:
    const cleaned = text.replace(/^###\s*Reasoning\s*:\s*/i, '').trim();
    return { reasoning: '', answer: cleaned };
  }

  const m = text.match(marker);
  const matchLen = m ? m[0].length : 0;
  const reasoning = text.slice(0, idx).replace(/^###\s*Reasoning\s*:\s*/i, '').trim();
  const answer = text.slice(idx + matchLen).trim();
  return { reasoning, answer };
}

/** Detect degenerate single-word or bigram SLM repetition loops. */
export function hasRepetitionLoop(text: string): boolean {
  const normalized = text.trim();
  if (!normalized) return false;
  if (/\b([a-zA-Z']{1,20})(?:[\s,;.]+\1\b){4,}/i.test(normalized)) return true;
  if (/\b([a-zA-Z']+\s+[a-zA-Z']+)(?:[\s,;.]+\1\b){3,}/i.test(normalized)) return true;
  return false;
}

/**
 * Deterministically verify that every citation and Strong's number in the generated
 * `### Answer:` was actually present in the retrieved SQLite context.
 */
export function verifyGroundedAnswer(params: {
  rawOutput: string;
  retrievedVerses: SearchResult[];
  bookNames: Record<number, string>;
  strongsNumbers?: string[];
}): VerificationResult {
  const { reasoning, answer } = extractReasoningAndAnswer(params.rawOutput);
  if (!answer) {
    return { verified: false, reason: 'empty', reasoning, answer: '', citedVerses: [] };
  }
  if (hasRepetitionLoop(answer)) {
    return { verified: false, reason: 'repetition_loop', reasoning, answer, citedVerses: [] };
  }

  const allowedVerseKeys = new Set(
    params.retrievedVerses.map((r) => `${r.verse.bookNumber}:${r.verse.chapter}:${r.verse.verseNumber}`)
  );
  const allowedStrongs = new Set((params.strongsNumbers || []).map((s) => s.toUpperCase()));

  const cited = parseExplicitVerseRefs(answer, params.bookNames);
  for (const c of cited) {
    if (!allowedVerseKeys.has(`${c.bookNumber}:${c.chapter}:${c.verseNumber}`)) {
      return {
        verified: false,
        reason: 'unverified_citation',
        reasoning,
        answer,
        citedVerses: cited.map(({ bookNumber, chapter, verseNumber }) => ({ bookNumber, chapter, verseNumber })),
      };
    }
  }

  const citedStrongs = parseStrongsNumbers(answer);
  for (const s of citedStrongs) {
    if (!allowedStrongs.has(s)) {
      return {
        verified: false,
        reason: 'unverified_strongs',
        reasoning,
        answer,
        citedVerses: cited.map(({ bookNumber, chapter, verseNumber }) => ({ bookNumber, chapter, verseNumber })),
      };
    }
  }

  return {
    verified: true,
    reasoning,
    answer,
    citedVerses: cited.map(({ bookNumber, chapter, verseNumber }) => ({ bookNumber, chapter, verseNumber })),
  };
}

/** Deterministic verified SQLite reply shown when no SLM is loaded or if verification fails. */
export function formatVerifiedFallback(
  verses: SearchResult[],
  strongsEntries: StrongsContextEntry[],
  bookName: (bookNumber: number) => string,
  header: string
): { content: string; citedVerses: VerseRef[] } {
  const citedVerses: VerseRef[] = [];
  const seen = new Set<string>();
  const blocks: string[] = [];

  for (const r of verses) {
    const key = `${r.verse.bookNumber}:${r.verse.chapter}:${r.verse.verseNumber}`;
    if (seen.has(key)) continue;
    seen.add(key);
    citedVerses.push({ bookNumber: r.verse.bookNumber, chapter: r.verse.chapter, verseNumber: r.verse.verseNumber });
    blocks.push(`${bookName(r.verse.bookNumber)} ${r.verse.chapter}:${r.verse.verseNumber} — ${cleanInlineText(r.verse.text)}`);
  }

  for (const s of strongsEntries) {
    blocks.push(`Strong's ${s.strongsNumber} (${s.language}) ${s.originalWord} (${s.transliteration}): ${cleanInlineText(s.definition)}`);
  }

  return {
    content: blocks.length > 0 ? `${header}\n\n${blocks.join('\n\n')}` : header,
    citedVerses,
  };
}
