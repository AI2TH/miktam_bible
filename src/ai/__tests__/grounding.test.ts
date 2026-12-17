import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGroundedContext,
  extractReasoningAndAnswer,
  formatVerifiedFallback,
  hasRepetitionLoop,
  parseExplicitVerseRefs,
  parseStrongsNumbers,
  verifyGroundedAnswer,
} from '../grounding.ts';
import type { SearchResult } from '../../types/bible';

const BOOK_NAMES: Record<number, string> = {
  1: 'Genesis',
  2: 'Exodus',
  19: 'Psalms',
  40: 'Matthew',
  43: 'John',
  62: '1 John',
  66: 'Revelation',
};

function makeVerse(bookNumber: number, chapter: number, verseNumber: number, text: string): SearchResult {
  return {
    verse: { id: 0, versionId: 'kjv', bookNumber, chapter, verseNumber, text },
    bookName: BOOK_NAMES[bookNumber] || `Book ${bookNumber}`,
    score: 1,
    snippet: text,
    source: 'fts',
  };
}

test('parseExplicitVerseRefs extracts full book names, numbered books, and aliases', () => {
  const refs = parseExplicitVerseRefs('Compare Genesis 4:1, 1 John 3:12, Ps 23:1, and Matt 99:1', BOOK_NAMES);
  assert.deepEqual(
    refs.map((r) => `${r.bookNumber}:${r.chapter}:${r.verseNumber}`),
    ['1:4:1', '62:3:12', '19:23:1', '40:99:1']
  );
});

test('parseStrongsNumbers normalizes Greek and Hebrew codes cleanly', () => {
  assert.deepEqual(parseStrongsNumbers("Compare Strong's g26 and h430"), ['G26', 'H430']);
});

test('extractReasoningAndAnswer isolates final Answer from ### Reasoning trace', () => {
  const raw = `Context refs: Genesis 4:1\nCheck: FALSE_PREMISE Genesis 4:1\n### Answer:\nNo. Adam and Eve are Cain's parents.`;
  const parsed = extractReasoningAndAnswer(raw);
  assert.match(parsed.reasoning, /FALSE_PREMISE Genesis 4:1/);
  assert.equal(parsed.answer, "No. Adam and Eve are Cain's parents.");
});

test('verifyGroundedAnswer blocks unverified verse citations (e.g. Genesis 1:21 when only Genesis 1:1 was retrieved)', () => {
  const res = verifyGroundedAnswer({
    rawOutput: `Context refs: Genesis 1:1\nCheck: MATCH\n### Answer:\nGenesis 1:21 says: "In the beginning..."`,
    retrievedVerses: [makeVerse(1, 1, 1, 'In the beginning God created the heaven and the earth.')],
    bookNames: BOOK_NAMES,
  });
  assert.equal(res.verified, false);
  assert.equal(res.reason, 'unverified_citation');
});

test('verifyGroundedAnswer blocks unverified Strong\'s codes (e.g. H111 hallucination)', () => {
  const res = verifyGroundedAnswer({
    rawOutput: `Context refs: Genesis 1:1\n### Answer:\nStrong's H111 is the hebrew word...`,
    retrievedVerses: [makeVerse(1, 1, 1, 'In the beginning...')],
    bookNames: BOOK_NAMES,
    strongsNumbers: [],
  });
  assert.equal(res.verified, false);
  assert.equal(res.reason, 'unverified_strongs');
});

test('verifyGroundedAnswer blocks single-word repetition loops like my my my', () => {
  assert.equal(hasRepetitionLoop('my my my my my my'), true);
  const res = verifyGroundedAnswer({
    rawOutput: 'and and and and and and',
    retrievedVerses: [],
    bookNames: BOOK_NAMES,
  });
  assert.equal(res.verified, false);
  assert.equal(res.reason, 'repetition_loop');
});

test('verifyGroundedAnswer accepts strictly grounded answer citing retrieved verse + Strong\'s', () => {
  const ctx = buildGroundedContext(
    [makeVerse(1, 4, 1, 'And Adam knew Eve his wife; and she conceived, and bare Cain.')],
    [{ strongsNumber: 'G26', language: 'greek', originalWord: 'agape', transliteration: 'agápē', definition: 'love' }],
    (n) => BOOK_NAMES[n]
  );
  assert.match(ctx, /^Genesis 4:1:/m);
  assert.match(ctx, /Strong's G26 \|/);

  const res = verifyGroundedAnswer({
    rawOutput: `Context refs: Genesis 4:1\nCheck: FALSE_PREMISE Genesis 4:1\n### Answer:\nNo. Genesis 4:1 states Adam and Eve conceived Cain (and Strong's G26 means love).`,
    retrievedVerses: [makeVerse(1, 4, 1, 'And Adam knew Eve his wife; and she conceived, and bare Cain.')],
    bookNames: BOOK_NAMES,
    strongsNumbers: ['G26'],
  });
  assert.equal(res.verified, true);
  assert.deepEqual(res.citedVerses, [{ bookNumber: 1, chapter: 4, verseNumber: 1 }]);
});

test('formatVerifiedFallback renders clean unique verses + Strong\'s entries', () => {
  const fb = formatVerifiedFallback(
    [makeVerse(43, 3, 16, 'For God so <b>loved</b> the world.')],
    [],
    (n) => BOOK_NAMES[n],
    'Verified scripture results:'
  );
  assert.equal(fb.content, 'Verified scripture results:\n\nJohn 3:16 — For God so loved the world.');
  assert.deepEqual(fb.citedVerses, [{ bookNumber: 43, chapter: 3, verseNumber: 16 }]);
});
