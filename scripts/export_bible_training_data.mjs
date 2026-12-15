#!/usr/bin/env node
/**
 * Export 100% Bible-only training datasets strictly from local SQLite databases
 * (`assets/bible.db` and `C:\Users\kevin\kalvin\bible_db\*.db`).
 *
 * Zero external corpora or internet text are included.
 * Produces:
 *   - scripts/training_output/pretrain_corpus.txt
 *   - scripts/training_output/embedding_pairs_train.jsonl
 *   - scripts/training_output/embedding_pairs_eval.jsonl
 *   - scripts/training_output/qa_sft_train.jsonl
 *   - scripts/training_output/qa_sft_eval.jsonl
 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = process.cwd();
const MAIN_DB_PATH = path.join(ROOT, 'assets', 'bible.db');
const BIBLE_DB_DIR = 'C:\\Users\\kevin\\kalvin\\bible_db';
const OUT_DIR = path.join(ROOT, 'scripts', 'training_output');

const ENGLISH_DBS = [
  { id: 'kjv', file: 'KJV.db', label: 'KJV' },
  { id: 'bsb', file: 'BSB.db', label: 'BSB' },
  { id: 'bbe', file: 'BBE.db', label: 'BBE' },
  { id: 'asv', file: 'ASV.db', label: 'ASV' },
  { id: 'akjv', file: 'AKJV.db', label: 'AKJV' },
  { id: 'mkjv', file: 'MKJV.db', label: 'MKJV' },
  { id: 'ukjv', file: 'UKJV.db', label: 'UKJV' },
  { id: 'webster', file: 'Webster.db', label: 'Webster' },
  { id: 'rwebster', file: 'RWebster.db', label: 'RWebster' },
  { id: 'ylt', file: 'YLT.db', label: 'YLT' },
  { id: 'darby', file: 'Darby.db', label: 'Darby' },
];

const BOOK_NAMES = {
  1: 'Genesis', 2: 'Exodus', 3: 'Leviticus', 4: 'Numbers', 5: 'Deuteronomy',
  6: 'Joshua', 7: 'Judges', 8: 'Ruth', 9: '1 Samuel', 10: '2 Samuel',
  11: '1 Kings', 12: '2 Kings', 13: '1 Chronicles', 14: '2 Chronicles', 15: 'Ezra',
  16: 'Nehemiah', 17: 'Esther', 18: 'Job', 19: 'Psalms', 20: 'Proverbs',
  21: 'Ecclesiastes', 22: 'Song of Solomon', 23: 'Isaiah', 24: 'Jeremiah', 25: 'Lamentations',
  26: 'Ezekiel', 27: 'Daniel', 28: 'Hosea', 29: 'Joel', 30: 'Amos',
  31: 'Obadiah', 32: 'Jonah', 33: 'Micah', 34: 'Nahum', 35: 'Habakkuk',
  36: 'Zephaniah', 37: 'Haggai', 38: 'Zechariah', 39: 'Malachi',
  40: 'Matthew', 41: 'Mark', 42: 'Luke', 43: 'John', 44: 'Acts',
  45: 'Romans', 46: '1 Corinthians', 47: '2 Corinthians', 48: 'Galatians', 49: 'Ephesians',
  50: 'Philippians', 51: 'Colossians', 52: '1 Thessalonians', 53: '2 Thessalonians',
  54: '1 Timothy', 55: '2 Timothy', 56: 'Titus', 57: 'Philemon', 58: 'Hebrews',
  59: 'James', 60: '1 Peter', 61: '2 Peter', 62: '1 John', 63: '2 John',
  64: '3 John', 65: 'Jude', 66: 'Revelation',
};

function cleanText(text) {
  if (!text) return '';
  return String(text)
    .replace(/<sup[^>]*>.*?<\/sup>/gi, '')
    .replace(/<f[^>]*>.*?<\/f>/gi, '')
    .replace(/<S>\d+<\/S>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function refKey(book, ch, v) {
  return `${book}:${ch}:${v}`;
}

function formatRef(book, ch, v) {
  return `${BOOK_NAMES[book] || `Book ${book}`} ${ch}:${v}`;
}

function deterministicHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function isEvalSplit(key, pct = 5) {
  return deterministicHash(key) % 100 < pct;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Load clean English translations
  const translations = new Map(); // id -> Map<'b:c:v', text>
  const allRefs = [];
  const seenRefs = new Set();

  for (const spec of ENGLISH_DBS) {
    const dbPath = path.join(BIBLE_DB_DIR, spec.file);
    if (!fs.existsSync(dbPath)) {
      console.warn(`[WARN] Skipping missing ${dbPath}`);
      continue;
    }
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db
      .prepare('SELECT book_number, chapter, verse_number, text FROM verses WHERE book_number <= 66 ORDER BY book_number, chapter, verse_number')
      .all();
    const map = new Map();
    for (const r of rows) {
      const txt = cleanText(r.text);
      if (!txt) continue;
      const k = refKey(r.book_number, r.chapter, r.verse_number);
      map.set(k, txt);
      if (!seenRefs.has(k)) {
        seenRefs.add(k);
        allRefs.push({ book: r.book_number, ch: r.chapter, v: r.verse_number, key: k });
      }
    }
    db.close();
    translations.set(spec.id, map);
    console.log(`Loaded ${spec.label}: ${map.size} verses`);
  }

  // 2. Open assets/bible.db for Strong's, cross_references, original_words
  const mainDb = new DatabaseSync(MAIN_DB_PATH, { readOnly: true });
  const strongsRows = mainDb
    .prepare('SELECT strongs_number, language, original_word, transliteration, short_definition, definition, kjv_translations FROM strongs_dictionary ORDER BY strongs_number')
    .all();
  const strongsMap = new Map();
  for (const s of strongsRows) {
    strongsMap.set(s.strongs_number, {
      number: s.strongs_number,
      language: s.language,
      originalWord: s.original_word || '',
      transliteration: s.transliteration || '',
      shortDef: cleanText(s.short_definition || ''),
      definition: cleanText(s.definition || ''),
    });
  }
  console.log(`Loaded Strong's dictionary: ${strongsMap.size} entries`);

  const crossRefRows = mainDb
    .prepare('SELECT source_book, source_chapter, source_verse_start, target_book, target_chapter, target_verse_start, relationship_type, votes FROM cross_references WHERE source_book <= 66 AND target_book <= 66 AND votes >= 5 ORDER BY votes DESC')
    .all();
  console.log(`Loaded cross-references (votes >= 5): ${crossRefRows.length}`);

  const origRows = mainDb
    .prepare('SELECT book_number, chapter, verse_number, word_position, original_text, transliteration, strongs_number, language, gloss FROM original_words WHERE book_number <= 66 AND strongs_number IS NOT NULL ORDER BY book_number, chapter, verse_number, word_position')
    .all();
  const origByRef = new Map();
  for (const o of origRows) {
    const k = refKey(o.book_number, o.chapter, o.verse_number);
    let arr = origByRef.get(k);
    if (!arr) {
      arr = [];
      origByRef.set(k, arr);
    }
    arr.push(o);
  }
  console.log(`Loaded interlinear verse groups: ${origByRef.size}`);
  mainDb.close();

  // 3. Write pretrain_corpus.txt (chapter blocks across translations + Strong's lexicon)
  const pretrainPath = path.join(OUT_DIR, 'pretrain_corpus.txt');
  const pretrainOut = fs.createWriteStream(pretrainPath, { encoding: 'utf8' });

  for (const spec of ENGLISH_DBS) {
    const map = translations.get(spec.id);
    if (!map) continue;
    let curBook = -1;
    let curCh = -1;
    let lines = [];
    for (const ref of allRefs) {
      const txt = map.get(ref.key);
      if (!txt) continue;
      if (ref.book !== curBook || ref.ch !== curCh) {
        if (lines.length > 0) {
          pretrainOut.write(lines.join('\n') + '\n\n');
          lines = [];
        }
        curBook = ref.book;
        curCh = ref.ch;
        lines.push(`[${spec.label}] ${BOOK_NAMES[curBook]} ${curCh}`);
      }
      lines.push(`${ref.v} ${txt}`);
    }
    if (lines.length > 0) {
      pretrainOut.write(lines.join('\n') + '\n\n');
    }
  }

  for (const s of strongsMap.values()) {
    pretrainOut.write(
      `Strong's ${s.number} (${s.language}): ${s.originalWord} (${s.transliteration}). ${s.definition}\n`
    );
  }
  pretrainOut.end();

  // 4. Write embedding_pairs (train & eval) strictly from DB links
  const embTrainPath = path.join(OUT_DIR, 'embedding_pairs_train.jsonl');
  const embEvalPath = path.join(OUT_DIR, 'embedding_pairs_eval.jsonl');
  const embTrain = fs.createWriteStream(embTrainPath, { encoding: 'utf8' });
  const embEval = fs.createWriteStream(embEvalPath, { encoding: 'utf8' });

  let embTrainCount = 0;
  let embEvalCount = 0;
  const writeEmb = (anchor, positive, key) => {
    const line = JSON.stringify({ anchor, positive }) + '\n';
    if (isEvalSplit(key, 5)) {
      embEval.write(line);
      embEvalCount++;
    } else {
      embTrain.write(line);
      embTrainCount++;
    }
  };

  const kjv = translations.get('kjv');
  const bsb = translations.get('bsb');
  const bbe = translations.get('bbe');
  const asv = translations.get('asv');

  // 4a. Parallel translation pairs + ref->verse pairs
  for (const ref of allRefs) {
    const label = formatRef(ref.book, ref.ch, ref.v);
    const kText = kjv?.get(ref.key);
    const bsbText = bsb?.get(ref.key);
    const bbeText = bbe?.get(ref.key);
    const asvText = asv?.get(ref.key);

    if (bsbText && kText) writeEmb(`${label}: ${bsbText}`, kText, `par1:${ref.key}`);
    if (bsbText && bbeText) writeEmb(bsbText, bbeText, `par2:${ref.key}`);
    if (kText && asvText) writeEmb(kText, asvText, `par3:${ref.key}`);
    if (bsbText) writeEmb(`Scripture verse ${label}`, `${label}: ${bsbText}`, `ref:${ref.key}`);
  }

  // 4b. Cross-reference semantic pairs (top 60,000 by votes)
  const crossSlice = crossRefRows.slice(0, 60000);
  const crossBySource = new Map();
  for (const cr of crossSlice) {
    const sk = refKey(cr.source_book, cr.source_chapter, cr.source_verse_start);
    const tk = refKey(cr.target_book, cr.target_chapter, cr.target_verse_start);
    const sTxt = bsb?.get(sk) || kjv?.get(sk);
    const tTxt = bsb?.get(tk) || kjv?.get(tk);
    if (!sTxt || !tTxt) continue;
    writeEmb(`${formatRef(cr.source_book, cr.source_chapter, cr.source_verse_start)}: ${sTxt}`, `${formatRef(cr.target_book, cr.target_chapter, cr.target_verse_start)}: ${tTxt}`, `cr:${sk}:${tk}`);

    let arr = crossBySource.get(sk);
    if (!arr) {
      arr = [];
      crossBySource.set(sk, arr);
    }
    if (arr.length < 4) {
      arr.push({ ref: formatRef(cr.target_book, cr.target_chapter, cr.target_verse_start), text: tTxt });
    }
  }

  // 4c. Strong's definition <-> verse pairs
  for (const [k, words] of origByRef.entries()) {
    const vTxt = bsb?.get(k) || kjv?.get(k);
    if (!vTxt) continue;
    const picked = new Set();
    for (const w of words) {
      if (!w.strongs_number || picked.has(w.strongs_number)) continue;
      const entry = strongsMap.get(w.strongs_number);
      if (!entry || !entry.shortDef) continue;
      picked.add(w.strongs_number);
      writeEmb(
        `${entry.language} ${entry.transliteration} (${w.gloss || entry.shortDef}): ${entry.shortDef}`,
        vTxt,
        `st:${k}:${w.strongs_number}`
      );
      if (picked.size >= 2) break;
    }
  }

  embTrain.end();
  embEval.end();

  // 5. Write qa_sft (train & eval) aligned with src/ai/prompts.ts template
  const qaTrainPath = path.join(OUT_DIR, 'qa_sft_train.jsonl');
  const qaEvalPath = path.join(OUT_DIR, 'qa_sft_eval.jsonl');
  const qaTrain = fs.createWriteStream(qaTrainPath, { encoding: 'utf8' });
  const qaEval = fs.createWriteStream(qaEvalPath, { encoding: 'utf8' });

  let qaTrainCount = 0;
  let qaEvalCount = 0;
  const writeQa = (context, question, answer, key) => {
    const prompt = context
      ? `Context:\n${context}\n\n### Question: ${question}\n### Answer:`
      : `### Question: ${question}\n### Answer:`;
    const line = JSON.stringify({ prompt, answer, full_text: `${prompt} ${answer}` }) + '\n';
    if (isEvalSplit(key, 5)) {
      qaEval.write(line);
      qaEvalCount++;
    } else {
      qaTrain.write(line);
      qaTrainCount++;
    }
  };

  for (let i = 0; i < allRefs.length; i++) {
    const ref = allRefs[i];
    const label = formatRef(ref.book, ref.ch, ref.v);
    const kText = kjv?.get(ref.key);
    const bsbText = bsb?.get(ref.key);
    const bbeText = bbe?.get(ref.key);
    const nextRef = allRefs[(i + 1) % allRefs.length];
    const prevRef = allRefs[(i + allRefs.length - 1) % allRefs.length];

    // Verse lookup + RAG grounded answer
    if (kText) {
      const ctx = [
        `${formatRef(prevRef.book, prevRef.ch, prevRef.v)}: ${kjv?.get(prevRef.key) || ''}`,
        `${label}: ${kText}`,
        `${formatRef(nextRef.book, nextRef.ch, nextRef.v)}: ${kjv?.get(nextRef.key) || ''}`,
      ].join('\n');
      writeQa(
        ctx,
        `What does ${label} say in the KJV?`,
        `In the King James Version, ${label} says: "${kText}"`,
        `qa_kjv:${ref.key}`
      );
    }

    if (bsbText) {
      const ctx = `${label} (BSB): ${bsbText}` + (kText ? `\n${label} (KJV): ${kText}` : '');
      writeQa(
        ctx,
        `Summarize or quote ${label}.`,
        `${label} states: "${bsbText}"`,
        `qa_bsb:${ref.key}`
      );
      if (kText && bbeText) {
        writeQa(
          `${label} (KJV): ${kText}\n${label} (BSB): ${bsbText}\n${label} (BBE): ${bbeText}`,
          `Compare ${label} across KJV and BSB.`,
          `In KJV, ${label} reads: "${kText}" In BSB, it reads: "${bsbText}"`,
          `qa_cmp:${ref.key}`
        );
      }
    }

    // Cross-reference Q&A
    const crs = crossBySource.get(ref.key);
    if (crs && crs.length > 0 && (bsbText || kText)) {
      const ctxLines = [`${label}: ${bsbText || kText}`];
      const refsList = [];
      for (const c of crs) {
        ctxLines.push(`${c.ref}: ${c.text}`);
        refsList.push(`${c.ref} ("${c.text}")`);
      }
      writeQa(
        ctxLines.join('\n'),
        `What related scriptures connect to ${label}?`,
        `Related cross-references for ${label} include ${refsList.join('; ')}.`,
        `qa_cr:${ref.key}`
      );
    }

    // Out-of-context refusal training (every 20th verse)
    if (i % 20 === 0 && kText) {
      const farRef = allRefs[(i + 5000) % allRefs.length];
      const farLabel = formatRef(farRef.book, farRef.ch, farRef.v);
      writeQa(
        `${label}: ${kText}`,
        `What does ${farLabel} say?`,
        `The provided scripture context only contains ${label} and does not include ${farLabel}.`,
        `qa_refuse:${ref.key}`
      );
    }
  }

  // Strong's Word Study Q&A
  for (const s of strongsMap.values()) {
    if (!s.definition) continue;
    const ctx = `Strong's ${s.number} | Language: ${s.language} | Word: ${s.originalWord} (${s.transliteration})\nDefinition: ${s.definition}`;
    writeQa(
      ctx,
      `What does Strong's ${s.number} (${s.transliteration}) mean?`,
      `Strong's ${s.number} is the ${s.language} word ${s.originalWord} (${s.transliteration}). Definition: ${s.definition}`,
      `qa_strongs:${s.number}`
    );
  }

  qaTrain.end();
  qaEval.end();

  console.log('Done! Export summary:');
  console.log({
    pretrainPath,
    embTrainCount,
    embEvalCount,
    qaTrainCount,
    qaEvalCount,
  });
}

main();
