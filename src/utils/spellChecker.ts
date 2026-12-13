import { initSearchDatabase } from '../services/database';

let dictionarySet: Set<string> | null = null;
let dictionaryByLength: Map<number, string[]> | null = null;
let initPromise: Promise<void> | null = null;

// Reusable scratch rows so Levenshtein checks never allocate per dictionary word
let prevRow = new Int32Array(64);
let currRow = new Int32Array(64);

function levenshteinBounded(a: string, b: string): number {
  const aLen = a.length;
  const bLen = b.length;
  if (aLen === 0) return bLen;
  if (bLen === 0) return aLen;

  if (bLen + 1 > prevRow.length) {
    prevRow = new Int32Array(bLen + 16);
    currRow = new Int32Array(bLen + 16);
  }

  for (let j = 0; j <= bLen; j++) {
    prevRow[j] = j;
  }

  for (let i = 1; i <= aLen; i++) {
    currRow[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= bLen; j++) {
      if (ca === b.charCodeAt(j - 1)) {
        currRow[j] = prevRow[j - 1];
      } else {
        const sub = prevRow[j - 1];
        const ins = currRow[j - 1];
        const del = prevRow[j];
        currRow[j] = 1 + (sub < ins ? (sub < del ? sub : del) : (ins < del ? ins : del));
      }
    }
    for (let j = 0; j <= bLen; j++) {
      prevRow[j] = currRow[j];
    }
  }

  return prevRow[bLen];
}

export async function initDictionary(): Promise<void> {
  if (dictionarySet !== null && dictionaryByLength !== null) return;
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const db = await initSearchDatabase();
        const rows = await db.getAllAsync<{ word: string }>(
          "SELECT DISTINCT LOWER(word) AS word FROM concordance_index WHERE lang = 'en' AND LENGTH(word) >= 2"
        );
        const set = new Set<string>();
        const byLen = new Map<number, string[]>();
        for (const r of rows) {
          const w = r.word;
          if (!w || set.has(w)) continue;
          set.add(w);
          const list = byLen.get(w.length);
          if (list) {
            list.push(w);
          } else {
            byLen.set(w.length, [w]);
          }
        }
        dictionarySet = set;
        dictionaryByLength = byLen;
      } catch (e) {
        console.warn('[SpellChecker] Could not load dictionary:', e);
        dictionarySet = new Set();
        dictionaryByLength = new Map();
      } finally {
        initPromise = null;
      }
    })();
  }
  return initPromise;
}

export async function correctWord(word: string): Promise<string> {
  if (!dictionarySet || !dictionaryByLength) await initDictionary();
  const lowerWord = word.toLowerCase();

  // Skip tiny/huge words or exact matches in O(1)
  if (lowerWord.length < 3 || lowerWord.length > 24 || dictionarySet!.has(lowerWord)) {
    return word;
  }

  const maxDistance = lowerWord.length <= 4 ? 1 : 2;
  let minDistance = maxDistance + 1;
  let closestWord = word;

  const minLen = Math.max(2, lowerWord.length - maxDistance);
  const maxLen = lowerWord.length + maxDistance;

  outer: for (let len = minLen; len <= maxLen; len++) {
    const bucket = dictionaryByLength!.get(len);
    if (!bucket) continue;
    for (let i = 0; i < bucket.length; i++) {
      const dictWord = bucket[i];
      const dist = levenshteinBounded(lowerWord, dictWord);
      if (dist < minDistance) {
        minDistance = dist;
        closestWord = dictWord;
        if (dist === 1 && maxDistance === 1) break outer;
      }
    }
  }

  if (minDistance <= maxDistance) {
    // Preserve original capitalization if it was fully capitalized or title case
    if (word === word.toUpperCase()) return closestWord.toUpperCase();
    if (word[0] === word[0].toUpperCase()) return closestWord.charAt(0).toUpperCase() + closestWord.slice(1);
    return closestWord;
  }

  return word;
}

export async function correctQuery(query: string): Promise<{ corrected: string, hasChanges: boolean }> {
  // Split query into words and non-words
  const tokens = query.split(/([a-zA-Z]+)/);
  let hasChanges = false;
  
  const correctedTokens = await Promise.all(tokens.map(async (token) => {
    // Only correct alphabetic words longer than 2 characters
    if (/^[a-zA-Z]{3,}$/.test(token)) {
      const corrected = await correctWord(token);
      if (corrected.toLowerCase() !== token.toLowerCase()) {
        hasChanges = true;
      }
      return corrected;
    }
    return token;
  }));

  return {
    corrected: correctedTokens.join(''),
    hasChanges
  };
}
