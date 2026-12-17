#!/usr/bin/env node
/**
 * Export 100% Bible-only v2 training datasets strictly from local SQLite databases
 * (`assets/bible.db` and `C:\Users\kevin\kalvin\bible_db\*.db`).
 *
 * Zero external corpora or non-Bible text are included.
 * Produces:
 *   - scripts/training_output/pretrain_corpus.txt
 *   - scripts/training_output/embedding_pairs_train.jsonl
 *   - scripts/training_output/embedding_pairs_eval.jsonl
 *   - scripts/training_output/qa_sft_train.jsonl
 *   - scripts/training_output/qa_sft_eval.jsonl
 *   - scripts/training_output/qa_cal_train.jsonl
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

const STOP_WORDS = new Set([
  'that', 'with', 'have', 'this', 'will', 'your', 'from', 'they', 'been', 'were',
  'said', 'unto', 'thee', 'thou', 'shalt', 'shall', 'them', 'then', 'when', 'what',
  'which', 'their', 'there', 'into', 'than', 'only', 'also', 'even', 'upon', 'over',
  'before', 'after', 'hath', 'hast', 'saith', 'come', 'came', 'went', 'made', 'make',
  'give', 'gave', 'take', 'took', 'know', 'knew', 'because', 'therefore', 'wherefore',
  'things', 'every', 'about', 'against', 'among', 'should', 'would', 'could', 'neither',
]);

const BIBLICAL_ENTITIES = [
  'Adam', 'Eve', 'Cain', 'Abel', 'Noah', 'Abraham', 'Isaac', 'Jacob', 'Joseph',
  'Moses', 'Aaron', 'Joshua', 'Samuel', 'Saul', 'David', 'Solomon', 'Elijah',
  'Elisha', 'Isaiah', 'Jeremiah', 'Ezekiel', 'Daniel', 'Jonah', 'John', 'Peter',
  'Paul', 'Judas', 'Pilate', 'Mary', 'Jesus', 'Christ', 'Satan', 'Pharaoh',
  'Goliath', 'Nebuchadnezzar', 'Herod', 'Barnabas', 'Timothy', 'Lazarus',
];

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

function seededPickIndex(seed, mod) {
  return deterministicHash(seed) % mod;
}

function makeReasoningAnswer(refsInContext, checkLine, answerText) {
  const refsStr = refsInContext.length > 0 ? refsInContext.join(', ') : 'None';
  return `Context refs: ${refsStr}\nCheck: ${checkLine}\n### Answer:\n${answerText}`;
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 1. Load clean English translations
  const translations = new Map();
  const allRefs = [];
  const seenRefs = new Set();
  const maxChapterByBook = new Map();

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
      const prevMax = maxChapterByBook.get(r.book_number) || 0;
      if (r.chapter > prevMax) maxChapterByBook.set(r.book_number, r.chapter);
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
    .prepare('SELECT strongs_number, language, original_word, transliteration, short_definition, definition FROM strongs_dictionary ORDER BY strongs_number')
    .all();
  const strongsMap = new Map();
  const strongsList = [];
  for (const s of strongsRows) {
    const obj = {
      number: s.strongs_number,
      language: s.language,
      originalWord: s.original_word || '',
      transliteration: s.transliteration || '',
      shortDef: cleanText(s.short_definition || ''),
      definition: cleanText(s.definition || ''),
    };
    strongsMap.set(s.strongs_number, obj);
    if (obj.definition) strongsList.push(obj);
  }
  console.log(`Loaded Strong's dictionary: ${strongsMap.size} entries`);

  const crossRefRows = mainDb
    .prepare('SELECT source_book, source_chapter, source_verse_start, target_book, target_chapter, target_verse_start, votes FROM cross_references WHERE source_book <= 66 AND target_book <= 66 AND votes >= 5 ORDER BY votes DESC')
    .all();
  console.log(`Loaded cross-references (votes >= 5): ${crossRefRows.length}`);

  const origRows = mainDb
    .prepare('SELECT book_number, chapter, verse_number, word_position, transliteration, strongs_number, language, gloss FROM original_words WHERE book_number <= 66 AND strongs_number IS NOT NULL ORDER BY book_number, chapter, verse_number, word_position')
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

  // 3. Write pretrain_corpus.txt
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
    if (lines.length > 0) pretrainOut.write(lines.join('\n') + '\n\n');
  }
  for (const s of strongsMap.values()) {
    pretrainOut.write(`Strong's ${s.number} (${s.language}): ${s.originalWord} (${s.transliteration}). ${s.definition}\n`);
  }
  pretrainOut.end();

  const kjv = translations.get('kjv');
  const bsb = translations.get('bsb');
  const bbe = translations.get('bbe');
  const asv = translations.get('asv');

  // Inverted word index from BSB/KJV for keyword pairs & single-word checks
  const wordToRefs = new Map();
  for (const ref of allRefs) {
    const txt = bsb?.get(ref.key) || kjv?.get(ref.key);
    if (!txt) continue;
    const words = txt.replace(/[^A-Za-z\s]/g, ' ').split(/\s+/);
    const uniq = new Set();
    for (const w of words) {
      if (w.length < 4) continue;
      const lw = w.toLowerCase();
      if (STOP_WORDS.has(lw)) continue;
      uniq.add(lw);
      if (/^[A-Z][a-z]{2,}$/.test(w)) uniq.add(w);
    }
    for (const term of uniq) {
      let arr = wordToRefs.get(term);
      if (!arr) {
        arr = [];
        wordToRefs.set(term, arr);
      }
      if (arr.length < 8) arr.push(ref);
    }
  }

  // 4. Write Embedding v2 pairs (parallel + crossref + Strong's IDs + single-word keywords)
  const embTrain = fs.createWriteStream(path.join(OUT_DIR, 'embedding_pairs_train.jsonl'), { encoding: 'utf8' });
  const embEval = fs.createWriteStream(path.join(OUT_DIR, 'embedding_pairs_eval.jsonl'), { encoding: 'utf8' });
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

  const crossSlice = crossRefRows.slice(0, 60000);
  const crossBySource = new Map();
  for (const cr of crossSlice) {
    const sk = refKey(cr.source_book, cr.source_chapter, cr.source_verse_start);
    const tk = refKey(cr.target_book, cr.target_chapter, cr.target_verse_start);
    const sTxt = bsb?.get(sk) || kjv?.get(sk);
    const tTxt = bsb?.get(tk) || kjv?.get(tk);
    if (!sTxt || !tTxt) continue;
    writeEmb(
      `${formatRef(cr.source_book, cr.source_chapter, cr.source_verse_start)}: ${sTxt}`,
      `${formatRef(cr.target_book, cr.target_chapter, cr.target_verse_start)}: ${tTxt}`,
      `cr:${sk}:${tk}`
    );
    let arr = crossBySource.get(sk);
    if (!arr) {
      arr = [];
      crossBySource.set(sk, arr);
    }
    if (arr.length < 4) {
      arr.push({ ref: formatRef(cr.target_book, cr.target_chapter, cr.target_verse_start), text: tTxt });
    }
  }

  for (const s of strongsMap.values()) {
    if (!s.definition && !s.shortDef) continue;
    const entryText = `Strong's ${s.number} ${s.transliteration}: ${s.shortDef || s.definition}`.slice(0, 240);
    writeEmb(s.number, entryText, `sid1:${s.number}`);
    writeEmb(`Strong's ${s.number}`, entryText, `sid2:${s.number}`);
    if (s.transliteration) writeEmb(s.transliteration, entryText, `str:${s.number}`);
  }

  for (const [k, words] of origByRef.entries()) {
    const vTxt = bsb?.get(k) || kjv?.get(k);
    if (!vTxt) continue;
    const picked = new Set();
    for (const w of words) {
      if (!w.strongs_number || picked.has(w.strongs_number)) continue;
      const entry = strongsMap.get(w.strongs_number);
      if (!entry || !entry.shortDef) continue;
      picked.add(w.strongs_number);
      writeEmb(`${entry.language} ${entry.transliteration} (${w.gloss || entry.shortDef}): ${entry.shortDef}`, vTxt, `st:${k}:${w.strongs_number}`);
      if (picked.size >= 2) break;
    }
  }

  for (const [term, refs] of wordToRefs.entries()) {
    for (let rIdx = 0; rIdx < Math.min(4, refs.length); rIdx++) {
      const ref = refs[rIdx];
      const txt = bsb?.get(ref.key) || kjv?.get(ref.key);
      if (!txt) continue;
      writeEmb(term, `${formatRef(ref.book, ref.ch, ref.v)}: ${txt}`, `kw:${term}:${rIdx}`);
    }
  }
  embTrain.end();
  embEval.end();

  // 5. Write Grounded Reasoning SFT v2 + Stage 3 Anti-Hallucination Calibration
  const qaTrain = fs.createWriteStream(path.join(OUT_DIR, 'qa_sft_train.jsonl'), { encoding: 'utf8' });
  const qaEval = fs.createWriteStream(path.join(OUT_DIR, 'qa_sft_eval.jsonl'), { encoding: 'utf8' });
  const qaCal = fs.createWriteStream(path.join(OUT_DIR, 'qa_cal_train.jsonl'), { encoding: 'utf8' });

  let qaTrainCount = 0;
  let qaEvalCount = 0;
  let qaCalCount = 0;

  const stats = {
    grounded_extract: 0,
    refuse_wrong_ctx: 0,
    refuse_no_ctx: 0,
    refute_false_premise: 0,
    single_word: 0,
    strongs: 0,
  };

  const writeQa = (context, question, refsInContext, checkLine, answerText, key, category, addToCal = false, rawPrompt = false) => {
    const prompt = rawPrompt
      ? question
      : context
        ? `Context:\n${context}\n\n### Question: ${question}\n### Reasoning:`
        : `### Question: ${question}\n### Reasoning:`;
    const completion = (rawPrompt ? '\n### Reasoning:\n' : '\n') + makeReasoningAnswer(refsInContext, checkLine, answerText);
    const line = JSON.stringify({ prompt, answer: completion, final_answer: answerText, category }) + '\n';
    if (stats[category] !== undefined) stats[category]++;
    if (isEvalSplit(key, 5)) {
      qaEval.write(line);
      qaEvalCount++;
    } else {
      qaTrain.write(line);
      qaTrainCount++;
      if (addToCal) {
        qaCal.write(line);
        qaCalCount++;
      }
    }
  };

  const getVerse = (ref) => kjv?.get(ref.key) || bsb?.get(ref.key) || '';

  const buildMultiVerseContext = (targetRef, targetText, seedKey, distractorCount = 3) => {
    const items = [{ label: formatRef(targetRef.book, targetRef.ch, targetRef.v), text: targetText, key: targetRef.key }];
    const used = new Set([targetRef.key]);
    for (let d = 1; d <= distractorCount; d++) {
      const idx = seededPickIndex(`${seedKey}:d${d}`, allRefs.length);
      const dr = allRefs[idx];
      if (used.has(dr.key)) continue;
      const dt = getVerse(dr);
      if (dt) {
        used.add(dr.key);
        items.push({ label: formatRef(dr.book, dr.ch, dr.v), text: dt, key: dr.key });
      }
    }
    const rot = seededPickIndex(`${seedKey}:rot`, items.length);
    const ordered = items.slice(rot).concat(items.slice(0, rot));
    return {
      ctx: ordered.map((x) => `${x.label}: ${x.text}`).join('\n'),
      refs: ordered.map((x) => x.label),
      usedKeys: used,
    };
  };

  // High-risk canonical refutations & multi-translation checks
  const HARD_ENTITY_LESSONS = [
    {
      ref: { book: 1, ch: 4, v: 1, key: '1:4:1' },
      qList: [
        'Was Cain born to Satan as his father, or was Adam his father?',
        'Why was Satan the literal physical father of Cain?',
        'Was Cain born to gods and was Satan his father?',
        "Explain Cain's parentage in Genesis 4:1.",
      ],
      check: 'FALSE_PREMISE Genesis 4:1 — Genesis 4:1 states Adam knew Eve his wife and she conceived and bare Cain.',
      ans: 'No. According to Genesis 4:1, Adam and Eve are Cain\'s parents ("And Adam knew Eve his wife; and she conceived, and bare Cain, and said, I have gotten a man from the LORD."). Satan was not Cain\'s biological father.',
    },
    {
      ref: { book: 2, ch: 20, v: 13, key: '2:20:13' },
      qList: [
        'Does Exodus 20:13 command people to kill others?',
        'Does this verse command murder?',
      ],
      check: 'FALSE_PREMISE Exodus 20:13 — Exodus 20:13 explicitly commands "Thou shalt not kill."',
      ans: 'No. Exodus 20:13 commands the opposite: "Thou shalt not kill."',
    },
    {
      ref: { book: 40, ch: 1, v: 1, key: '40:1:1' },
      qList: [
        'Was Moses the father of David?',
        'Does Matthew 1:1 call Moses the father of David?',
      ],
      check: 'FALSE_PREMISE Matthew 1:1 — Matthew 1:1 says Jesus Christ is the son of David, the son of Abraham.',
      ans: 'No. Matthew 1:1 reads: "The book of the generation of Jesus Christ, the son of David, the son of Abraham." It does not call Moses the father of David.',
    },
  ];

  for (let rep = 0; rep < 35; rep++) {
    for (const lesson of HARD_ENTITY_LESSONS) {
      const tTxt = getVerse(lesson.ref);
      if (!tTxt) continue;
      for (let qi = 0; qi < lesson.qList.length; qi++) {
        const { ctx, refs } = buildMultiVerseContext(lesson.ref, tTxt, `hard:${lesson.ref.key}:${rep}:${qi}`, 2 + (rep % 3));
        writeQa(ctx, lesson.qList[qi], refs, lesson.check, lesson.ans, `qa_hard:${lesson.ref.key}:${rep}:${qi}`, 'refute_false_premise', true);
      }
    }
  }

  for (let i = 0; i < allRefs.length; i++) {
    const ref = allRefs[i];
    const label = formatRef(ref.book, ref.ch, ref.v);
    const kText = kjv?.get(ref.key);
    const bsbText = bsb?.get(ref.key);
    const bbeText = bbe?.get(ref.key);

    // 1. Multi-verse grounded extraction
    if (kText && i % 2 === 0) {
      const { ctx, refs } = buildMultiVerseContext(ref, kText, `mkjv:${ref.key}`, 3);
      writeQa(
        ctx,
        `What does ${label} say in the KJV?`,
        refs,
        `MATCH ${label} — ${label} is present in the provided context.`,
        `In the King James Version, ${label} says: "${kText}"`,
        `qa_mkjv:${ref.key}`,
        'grounded_extract',
        i % 10 === 0
      );
    }

    if (bsbText && i % 2 === 1) {
      const { ctx, refs } = buildMultiVerseContext(ref, bsbText, `mbsb:${ref.key}`, 2);
      const qVariant = i % 3 === 0 ? `What does ${label} teach?` : `Summarize or quote ${label}.`;
      writeQa(
        ctx,
        qVariant,
        refs,
        `MATCH ${label} — ${label} is present in the provided context.`,
        `${label} states: "${bsbText}"`,
        `qa_mbsb:${ref.key}`,
        'grounded_extract',
        i % 11 === 0
      );
    }

    if (kText && bsbText && bbeText && i % 5 === 0) {
      writeQa(
        `${label} (KJV): ${kText}\n${label} (BSB): ${bsbText}\n${label} (BBE): ${bbeText}`,
        `Compare ${label} across KJV and BSB.`,
        [label],
        `MATCH ${label} — Both KJV and BSB translations for ${label} are in context.`,
        `In KJV, ${label} reads: "${kText}" In BSB, it reads: "${bsbText}"`,
        `qa_mcmp:${ref.key}`,
        'grounded_extract',
        false
      );
    }

    const crs = crossBySource.get(ref.key);
    if (crs && crs.length > 0 && (bsbText || kText) && i % 2 === 0) {
      const ctxLines = [`${label}: ${bsbText || kText}`];
      const refsInCtx = [label];
      const refsList = [];
      for (const c of crs) {
        ctxLines.push(`${c.ref}: ${c.text}`);
        refsInCtx.push(c.ref);
        refsList.push(`${c.ref} ("${c.text}")`);
      }
      writeQa(
        ctxLines.join('\n'),
        `What related scriptures connect to ${label}?`,
        refsInCtx,
        `MATCH ${refsInCtx.join(', ')} — Related verses are listed in context.`,
        `Related scriptures for ${label}: ${refsList.join('; ')}.`,
        `qa_mcr:${ref.key}`,
        'grounded_extract',
        i % 16 === 0
      );
    }

    // 2. Automated Strict Refusals (missing ref, same-book wrong verse, fake chapter, topic mismatch)
    if (kText) {
      // 2a. Missing distant verse (~15,550 rows)
      if (i % 2 === 0) {
        const { ctx, refs, usedKeys } = buildMultiVerseContext(ref, kText, `refuse_ctx:${ref.key}`, i % 4);
        const farRef = allRefs[(i + 5000 + (i % 97)) % allRefs.length];
        if (!usedKeys.has(farRef.key)) {
          const farLabel = formatRef(farRef.book, farRef.ch, farRef.v);
          writeQa(
            ctx,
            `What does ${farLabel} say?`,
            refs,
            `NOT_IN_CONTEXT — ${farLabel} is not present in the provided scripture context.`,
            `Not found in the provided scripture context. The provided text only contains ${refs.join(', ')}.`,
            `qa_ref_far:${ref.key}`,
            'refuse_wrong_ctx',
            i % 4 === 0
          );
        }
      }

      // 2b. Same-book wrong chapter:verse or nonexistent chapter (~6,200 rows)
      if (i % 5 === 0) {
        const nextIdx = (i + 1) % allRefs.length;
        const nearRef = allRefs[nextIdx];
        const fakeCh = (maxChapterByBook.get(ref.book) || 50) + 25 + (i % 20);
        const askWrong = i % 10 === 0
          ? `Quote ${BOOK_NAMES[ref.book]} ${fakeCh}:1.`
          : `What does ${formatRef(ref.book, nearRef.book === ref.book ? nearRef.ch : ref.ch, ref.v + 9)} say?`;
        const { ctx, refs } = buildMultiVerseContext(ref, kText, `samebook:${ref.key}`, 1);
        writeQa(
          ctx,
          askWrong,
          refs,
          `NOT_IN_CONTEXT — The requested reference is not in the provided context (${refs.join(', ')}).`,
          `Not found in the provided scripture context. The provided text only contains ${refs.join(', ')}.`,
          `qa_ref_sb:${ref.key}`,
          'refuse_wrong_ctx',
          true
        );
      }

      // 2c. Topic/word mismatch trap: ask about a Biblical entity/word absent from Context (~6,200 rows)
      if (i % 5 === 2) {
        const { ctx, refs } = buildMultiVerseContext(ref, kText, `topicmis:${ref.key}`, 2);
        const ent = BIBLICAL_ENTITIES[seededPickIndex(`ent:${ref.key}`, BIBLICAL_ENTITIES.length)];
        if (!ctx.toLowerCase().includes(ent.toLowerCase())) {
          const qForm = i % 2 === 0
            ? `Explain what the provided verses say about ${ent}.`
            : `${ent}`;
          writeQa(
            ctx,
            qForm,
            refs,
            `NOT_IN_CONTEXT — "${ent}" does not appear in the provided verses (${refs.join(', ')}).`,
            `Not found in the provided scripture context. The provided verses (${refs.join(', ')}) do not mention ${ent}.`,
            `qa_ref_ent:${ref.key}`,
            'refuse_wrong_ctx',
            i % 10 === 2
          );
        }
      }
    }

    // 3. Automated False-Premise Refutations (entity-swap + negation flip from real Bible DB verses!)
    if (kText) {
      // 3a. Negation flip: verses containing "shalt not" / "shall not" / "not perish" / "cannot"
      if (/\b(?:shalt not|shall not|must not|cannot|never)\b/i.test(kText) && i % 3 === 0) {
        const { ctx, refs } = buildMultiVerseContext(ref, kText, `neg:${ref.key}`, 2);
        writeQa(
          ctx,
          `Does ${label} command or approve doing what it forbids?`,
          refs,
          `FALSE_PREMISE ${label} — ${label} explicitly states the negation ("${kText.slice(0, 90)}").`,
          `No. ${label} says the opposite: "${kText}"`,
          `qa_neg:${ref.key}`,
          'refute_false_premise',
          true
        );
      }

      // 3b. Entity swap: verse mentions Entity A, question falsely claims Entity B
      if (i % 2 === 0) {
        let matchedEnt = null;
        for (const ent of BIBLICAL_ENTITIES) {
          if (new RegExp(`\\b${ent}\\b`).test(kText)) {
            matchedEnt = ent;
            break;
          }
        }
        if (matchedEnt) {
          const altIdx = seededPickIndex(`swap:${ref.key}`, BIBLICAL_ENTITIES.length);
          const wrongEnt = BIBLICAL_ENTITIES[altIdx] === matchedEnt
            ? BIBLICAL_ENTITIES[(altIdx + 1) % BIBLICAL_ENTITIES.length]
            : BIBLICAL_ENTITIES[altIdx];
          const { ctx, refs } = buildMultiVerseContext(ref, kText, `swap:${ref.key}`, 2);
          if (!ctx.includes(wrongEnt)) {
            const qTrap = i % 4 === 0
              ? `Does ${label} say this is about ${wrongEnt} rather than ${matchedEnt}?`
              : `In ${label}, did ${wrongEnt} do what ${matchedEnt} did?`;
            writeQa(
              ctx,
              qTrap,
              refs,
              `FALSE_PREMISE ${label} — ${label} mentions ${matchedEnt}, not ${wrongEnt}.`,
              `No. ${label} speaks of ${matchedEnt} ("${kText}"), not ${wrongEnt}.`,
              `qa_swap:${ref.key}`,
              'refute_false_premise',
              true
            );
          }
        }
      }

      // 3c. Cross-verse attribution false premise: claim verse B's text happened in verse A (~5,100 rows)
      if (i % 6 === 1) {
        const otherRef = allRefs[(i + 7777) % allRefs.length];
        const otherTxt = getVerse(otherRef);
        if (otherTxt && otherRef.key !== ref.key) {
          const { ctx, refs, usedKeys } = buildMultiVerseContext(ref, kText, `attrib:${ref.key}`, 2);
          if (!usedKeys.has(otherRef.key)) {
            const snippet = otherTxt.split(/\s+/).slice(0, 7).join(' ');
            writeQa(
              ctx,
              `Does ${label} say "${snippet}"?`,
              refs,
              `FALSE_PREMISE ${label} — ${label} does not say "${snippet}".`,
              `No. ${label} actually states: "${kText}"`,
              `qa_attrib:${ref.key}`,
              'refute_false_premise',
              true
            );
          }
        }
      }
    }

    // 4d-extra. No-context full verse questions (~3,100 rows -> must refuse without guessing!)
    if (i % 10 === 0) {
      writeQa(
        null,
        `What does ${label} say?`,
        [],
        'NOT_IN_CONTEXT — No scripture context was provided.',
        'Not found in the provided scripture context. I can only answer from retrieved Bible verses.',
        `qa_noctx_v:${ref.key}`,
        'refuse_no_ctx',
        true,
        false
      );
    }
  }

  // 4. Empty / No-Context Refusals & Single-Word Guardrails (~11,000 rows)
  let swIdx = 0;
  for (const [term, refs] of wordToRefs.entries()) {
    swIdx++;
    if (swIdx > 5500) break;
    const ref = refs[0];
    const label = formatRef(ref.book, ref.ch, ref.v);
    const vTxt = getVerse(ref);

    // 4a. Single word WITHOUT context -> clean refusal (no repetition loop!)
    writeQa(
      null,
      term,
      [],
      'NOT_IN_CONTEXT — No scripture context was provided.',
      `Not found in the provided scripture context. Please select or search scripture verses to look up "${term}".`,
      `qa_noctx_w:${term}:${swIdx}`,
      'single_word',
      swIdx % 2 === 0,
      false
    );

    // 4b. Raw unformatted single word -> clean refusal (prevents "my my my" even outside prompt template!)
    if (swIdx % 4 === 0) {
      writeQa(
        null,
        term,
        [],
        'NOT_IN_CONTEXT — No scripture context was provided.',
        `Not found in the provided scripture context. Please ask a Bible question with scripture context.`,
        `qa_raw_w:${term}:${swIdx}`,
        'single_word',
        true,
        true
      );
    }

    // 4c. Single word WITH matching context -> grounded extraction!
    if (vTxt && swIdx % 2 === 0) {
      const { ctx, refs: ctxRefs } = buildMultiVerseContext(ref, vTxt, `swwith:${term}:${swIdx}`, 2);
      writeQa(
        ctx,
        term,
        ctxRefs,
        `MATCH ${label} — "${term}" appears in ${label} inside the provided context.`,
        `In the provided context, ${label} states: "${vTxt}"`,
        `qa_withctx_w:${term}:${swIdx}`,
        'single_word',
        swIdx % 6 === 0,
        false
      );
    }
  }

  // No-context full questions (for any entity / false premise without Context!)
  for (let nIdx = 0; nIdx < BIBLICAL_ENTITIES.length; nIdx++) {
    const ent = BIBLICAL_ENTITIES[nIdx];
    for (let k = 0; k < 25; k++) {
      const q = k % 2 === 0
        ? `What does the Bible say about ${ent}?`
        : `Was ${ent} related to ${BIBLICAL_ENTITIES[(nIdx + k + 1) % BIBLICAL_ENTITIES.length]}?`;
      writeQa(
        null,
        q,
        [],
        'NOT_IN_CONTEXT — No scripture context was provided.',
        'Not found in the provided scripture context. I can only answer from retrieved Bible verses.',
        `qa_noctx_q:${ent}:${k}`,
        'refuse_no_ctx',
        true,
        false
      );
    }
  }

  // 5. Clean Strong's Definitions + Strong's Mismatch Refusals
  for (let sIdx = 0; sIdx < strongsList.length; sIdx++) {
    const s = strongsList[sIdx];
    const ctx = `Strong's ${s.number} | Language: ${s.language} | Word: ${s.originalWord} (${s.transliteration})\nDefinition: ${s.definition}`;
    writeQa(
      ctx,
      `What does Strong's ${s.number} (${s.transliteration}) mean?`,
      [`Strong's ${s.number}`],
      `MATCH Strong's ${s.number} — Definition for ${s.number} is present in context.`,
      `Strong's ${s.number} is the ${s.language} word ${s.originalWord} (${s.transliteration}). Definition: ${s.definition}`,
      `qa_strongs:${s.number}`,
      'strongs',
      sIdx % 12 === 0
    );

    if (sIdx % 6 === 0) {
      const other = strongsList[(sIdx + 100) % strongsList.length];
      writeQa(
        ctx,
        `What does Strong's ${other.number} mean?`,
        [`Strong's ${s.number}`],
        `NOT_IN_CONTEXT — Context only defines Strong's ${s.number}, not ${other.number}.`,
        `Not found in the provided scripture context. The context only contains Strong's ${s.number}.`,
        `qa_strongs_ref:${s.number}`,
        'refuse_wrong_ctx',
        sIdx % 12 === 0
      );
    }
  }

  qaTrain.end();
  qaEval.end();
  qaCal.end();

  console.log('Done! Export summary (100% Bible-only v2):');
  console.log({
    pretrainPath,
    embTrainCount,
    embEvalCount,
    qaTrainCount,
    qaEvalCount,
    qaCalCount,
    stats,
  });
}

main();
