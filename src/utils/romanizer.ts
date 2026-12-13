/**
 * Phonetic Script Romanizer — converts non-Latin Bible scripts into readable
 * English-letter (Romanized) text for both catalog generation and inline reader pronunciation.
 *
 * Pure TypeScript with zero native/Expo dependencies so it is fast and unit-testable.
 */

// ─── INDIC ABUGIDA ENGINE (Devanagari, Bengali, Gurmukhi, Gujarati, Telugu, Kannada, Malayalam) ───

interface BrahmicScriptConfig {
  base: number;
  hasWordFinalSchwa: boolean; // Dravidian languages keep final 'a' (except Malayalam virama/chillu)
  vowels: Record<number, string>; // offset from base
  matras: Record<number, string>;
  consonants: Record<number, string>;
  extras?: Record<number, string>;
}

const COMMON_INDIC_VOWELS: Record<number, string> = {
  0x05: 'a', 0x06: 'aa', 0x07: 'i', 0x08: 'ee',
  0x09: 'u', 0x0a: 'oo', 0x0b: 'ri', 0x0c: 'li',
  0x0e: 'e', 0x0f: 'e', 0x10: 'ai',
  0x12: 'o', 0x13: 'o', 0x14: 'au',
};

const COMMON_INDIC_MATRAS: Record<number, string> = {
  0x3e: 'aa', 0x3f: 'i', 0x40: 'ee',
  0x41: 'u', 0x42: 'oo', 0x43: 'ri', 0x44: 'ree',
  0x46: 'e', 0x47: 'e', 0x48: 'ai',
  0x4a: 'o', 0x4b: 'o', 0x4c: 'au',
};

const COMMON_INDIC_CONSONANTS: Record<number, string> = {
  0x15: 'k', 0x16: 'kh', 0x17: 'g', 0x18: 'gh', 0x19: 'ng',
  0x1a: 'ch', 0x1b: 'chh', 0x1c: 'j', 0x1d: 'jh', 0x1e: 'ny',
  0x1f: 't', 0x20: 'th', 0x21: 'd', 0x22: 'dh', 0x23: 'n',
  0x24: 't', 0x25: 'th', 0x26: 'd', 0x27: 'dh', 0x28: 'n', 0x29: 'n',
  0x2a: 'p', 0x2b: 'ph', 0x2c: 'b', 0x2d: 'bh', 0x2e: 'm',
  0x2f: 'y', 0x30: 'r', 0x31: 'r', 0x32: 'l', 0x33: 'l', 0x34: 'zh',
  0x35: 'v', 0x36: 'sh', 0x37: 'sh', 0x38: 's', 0x39: 'h',
};

const BRAHMIC_SCRIPTS: BrahmicScriptConfig[] = [
  // Devanagari (Hindi / Marathi / Nepali)
  {
    base: 0x0900,
    hasWordFinalSchwa: false,
    vowels: { ...COMMON_INDIC_VOWELS, 0x04: 'a', 0x0d: 'e', 0x0f: 'e', 0x11: 'o', 0x13: 'o' },
    matras: { ...COMMON_INDIC_MATRAS, 0x45: 'e', 0x47: 'e', 0x49: 'o', 0x4b: 'o' },
    consonants: {
      ...COMMON_INDIC_CONSONANTS,
      0x35: 'w',
      0x58: 'q', 0x59: 'kh', 0x5a: 'gh', 0x5b: 'z', 0x5c: 'r', 0x5d: 'rh', 0x5e: 'f', 0x5f: 'y',
    },
    extras: { 0x01: 'n', 0x02: 'n', 0x03: 'h', 0x3d: "'", 0x64: '.', 0x65: '.' },
  },
  // Bengali
  {
    base: 0x0980,
    hasWordFinalSchwa: false,
    vowels: { ...COMMON_INDIC_VOWELS, 0x05: 'o', 0x0f: 'e', 0x13: 'o' },
    matras: { ...COMMON_INDIC_MATRAS, 0x47: 'e', 0x4b: 'o' },
    consonants: {
      ...COMMON_INDIC_CONSONANTS,
      0x2c: 'b', 0x2f: 'j', 0x35: 'b', 0x36: 'sh', 0x37: 'sh', 0x38: 's',
      0x5c: 'r', 0x5d: 'rh', 0x5f: 'y',
    },
    extras: { 0x01: 'n', 0x02: 'ng', 0x03: 'h', 0x4e: 't' },
  },
  // Gurmukhi (Punjabi)
  {
    base: 0x0a00,
    hasWordFinalSchwa: false,
    vowels: { ...COMMON_INDIC_VOWELS, 0x0f: 'e', 0x13: 'o' },
    matras: { ...COMMON_INDIC_MATRAS, 0x47: 'e', 0x4b: 'o' },
    consonants: {
      ...COMMON_INDIC_CONSONANTS,
      0x59: 'kh', 0x5a: 'gh', 0x5b: 'z', 0x5c: 'r', 0x5e: 'f',
    },
    extras: { 0x01: 'n', 0x02: 'n', 0x03: 'h', 0x70: 'n', 0x71: '' }, // tippi & addak
  },
  // Gujarati
  {
    base: 0x0a80,
    hasWordFinalSchwa: false,
    vowels: { ...COMMON_INDIC_VOWELS, 0x0d: 'e', 0x0f: 'e', 0x11: 'o', 0x13: 'o' },
    matras: { ...COMMON_INDIC_MATRAS, 0x45: 'e', 0x47: 'e', 0x49: 'o', 0x4b: 'o' },
    consonants: { ...COMMON_INDIC_CONSONANTS },
    extras: { 0x01: 'n', 0x02: 'n', 0x03: 'h' },
  },
  // Telugu
  {
    base: 0x0c00,
    hasWordFinalSchwa: true,
    vowels: { ...COMMON_INDIC_VOWELS, 0x0e: 'e', 0x0f: 'ae', 0x12: 'o', 0x13: 'oo' },
    matras: { ...COMMON_INDIC_MATRAS, 0x46: 'e', 0x47: 'ae', 0x4a: 'o', 0x4b: 'oo' },
    consonants: { ...COMMON_INDIC_CONSONANTS, 0x33: 'l', 0x35: 'v' },
    extras: { 0x01: 'n', 0x02: 'm', 0x03: 'h' },
  },
  // Kannada
  {
    base: 0x0c80,
    hasWordFinalSchwa: true,
    vowels: { ...COMMON_INDIC_VOWELS, 0x0e: 'e', 0x0f: 'ae', 0x12: 'o', 0x13: 'oo' },
    matras: { ...COMMON_INDIC_MATRAS, 0x46: 'e', 0x47: 'ae', 0x4a: 'o', 0x4b: 'oo' },
    consonants: { ...COMMON_INDIC_CONSONANTS, 0x33: 'l', 0x35: 'v' },
    extras: { 0x02: 'm', 0x03: 'h' },
  },
  // Malayalam
  {
    base: 0x0d00,
    hasWordFinalSchwa: true,
    vowels: { ...COMMON_INDIC_VOWELS, 0x0e: 'e', 0x0f: 'ae', 0x12: 'o', 0x13: 'oo' },
    matras: { ...COMMON_INDIC_MATRAS, 0x46: 'e', 0x47: 'ae', 0x4a: 'o', 0x4b: 'oo' },
    consonants: { ...COMMON_INDIC_CONSONANTS, 0x33: 'l', 0x34: 'zh', 0x35: 'v', 0x31: 'r' },
    extras: {
      0x02: 'm', 0x03: 'h',
      0x7a: 'n', 0x7b: 'n', 0x7c: 'r', 0x7d: 'l', 0x7e: 'l', 0x7f: 'k', // chillu letters
    },
  },
];

const INDIC_DIGITS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

function getBrahmicConfig(code: number): BrahmicScriptConfig | null {
  for (const cfg of BRAHMIC_SCRIPTS) {
    if (code >= cfg.base && code <= cfg.base + 0x7f) return cfg;
  }
  return null;
}

function transliterateBrahmicWord(word: string, cfg: BrahmicScriptConfig): string {
  const base = cfg.base;
  const nuktaCode = base + 0x3c;
  const viramaCode = base + 0x4d;
  const chars = Array.from(word);
  let out = '';

  const NUKTA_MAP: Record<number, string> = {
    0x15: 'q', 0x16: 'kh', 0x17: 'gh', 0x1c: 'z', 0x21: 'r', 0x22: 'rh', 0x2b: 'f', 0x2f: 'y',
  };

  for (let i = 0; i < chars.length; i++) {
    const code = chars[i].codePointAt(0)!;
    const off = code - base;

    // Script digits (0x66..0x6F)
    if (off >= 0x66 && off <= 0x6f) {
      out += INDIC_DIGITS[off - 0x66];
      continue;
    }

    if (cfg.vowels[off]) {
      out += cfg.vowels[off];
      continue;
    }

    if (cfg.extras?.[off] !== undefined) {
      // Gurmukhi addak (0x71) doubles the following consonant
      if (base === 0x0a00 && off === 0x71 && i + 1 < chars.length) {
        const nextOff = chars[i + 1].codePointAt(0)! - base;
        const nextCons = cfg.consonants[nextOff];
        if (nextCons) out += nextCons[0];
      } else {
        out += cfg.extras[off];
      }
      continue;
    }

    if (cfg.consonants[off]) {
      let cons = cfg.consonants[off];
      // Check nukta immediately following consonant
      if (i + 1 < chars.length && chars[i + 1].codePointAt(0) === nuktaCode) {
        cons = NUKTA_MAP[off] || cons;
        i++;
      }

      const nextCode = i + 1 < chars.length ? chars[i + 1].codePointAt(0)! : -1;
      const nextOff = nextCode - base;

      if (nextCode === viramaCode) {
        // Explicit virama/halant: no inherent vowel
        out += cons;
        i++;
      } else if (nextCode >= base && cfg.matras[nextOff]) {
        // Explicit vowel sign
        out += cons + cfg.matras[nextOff];
        i++;
      } else {
        // Inherent vowel 'a' — apply schwa deletion at word end for Indo-Aryan scripts
        const isAtWordEnd = i === chars.length - 1;
        if (!cfg.hasWordFinalSchwa && isAtWordEnd && out.length > 0) {
          out += cons;
        } else {
          out += cons + 'a';
        }
      }
      continue;
    }

    if (cfg.matras[off]) {
      out += cfg.matras[off];
      continue;
    }

    // Fallback for punctuation or mixed characters
    if (code < 0x80) out += chars[i];
  }

  return out;
}

// ─── TAMIL -> TANGLISH / PHONETIC ENGLISH ROMANIZATION ───────────────────────

const TAMIL_VOWELS: Record<number, string> = {
  0x0b85: 'a',
  0x0b86: 'aa',
  0x0b87: 'i',
  0x0b88: 'ee',
  0x0b89: 'u',
  0x0b8a: 'oo',
  0x0b8e: 'e',
  0x0b8f: 'ae',
  0x0b90: 'ai',
  0x0b92: 'o',
  0x0b93: 'oa',
  0x0b94: 'au',
};

const TAMIL_MATRAS: Record<number, string> = {
  0x0bbe: 'aa',
  0x0bbf: 'i',
  0x0bc0: 'ee',
  0x0bc1: 'u',
  0x0bc2: 'oo',
  0x0bc6: 'e',
  0x0bc7: 'ae',
  0x0bc8: 'ai',
  0x0bca: 'o',
  0x0bcb: 'oa',
  0x0bcc: 'au',
};

const TAMIL_PULLI = 0x0bcd;

const TAMIL_BASE_CONSONANTS: Record<number, string> = {
  0x0b95: 'k',
  0x0b99: 'ng',
  0x0b9a: 's',
  0x0b9c: 'j',
  0x0b9e: 'nj',
  0x0b9f: 't',
  0x0ba3: 'n',
  0x0ba4: 'th',
  0x0ba8: 'n',
  0x0ba9: 'n',
  0x0baa: 'p',
  0x0bae: 'm',
  0x0baf: 'y',
  0x0bb0: 'r',
  0x0bb1: 'r',
  0x0bb2: 'l',
  0x0bb3: 'l',
  0x0bb4: 'zh',
  0x0bb5: 'v',
  0x0bb6: 'sh',
  0x0bb7: 'sh',
  0x0bb8: 's',
  0x0bb9: 'h',
};

const TAMIL_NASALS = new Set([0x0b99, 0x0b9e, 0x0ba3, 0x0ba8, 0x0ba9, 0x0bae]);

function transliterateTamilWord(word: string): string {
  const chars = Array.from(word);
  let out = '';

  interface Token {
    type: 'vowel' | 'cons' | 'other';
    code: number;
    hasPulli: boolean;
    matra: string;
    raw: string;
  }

  const tokens: Token[] = [];
  for (let i = 0; i < chars.length; i++) {
    const code = chars[i].codePointAt(0)!;
    if (code >= 0x0be6 && code <= 0x0bef) {
      tokens.push({ type: 'other', code, hasPulli: false, matra: '', raw: INDIC_DIGITS[code - 0x0be6] });
      continue;
    }
    if (TAMIL_VOWELS[code]) {
      tokens.push({ type: 'vowel', code, hasPulli: false, matra: TAMIL_VOWELS[code], raw: chars[i] });
      continue;
    }
    if (TAMIL_BASE_CONSONANTS[code]) {
      let hasPulli = false;
      let matra = 'a';
      if (i + 1 < chars.length) {
        const nextCode = chars[i + 1].codePointAt(0)!;
        if (nextCode === TAMIL_PULLI) {
          hasPulli = true;
          matra = '';
          i++;
        } else if (TAMIL_MATRAS[nextCode]) {
          matra = TAMIL_MATRAS[nextCode];
          i++;
        }
      }
      tokens.push({ type: 'cons', code, hasPulli, matra, raw: chars[i] });
      continue;
    }
    if (code === 0x0b83) {
      // Aytham (ஃ) before ப -> 'f'
      if (i + 1 < chars.length && chars[i + 1].codePointAt(0) === 0x0baa) {
        // skip aytham, let ப handle 'f' if needed, or emit 'f'
        tokens.push({ type: 'other', code, hasPulli: false, matra: '', raw: '' });
      }
      continue;
    }
    if (code === 0x0b82) {
      tokens.push({ type: 'other', code, hasPulli: false, matra: '', raw: 'm' });
      continue;
    }
    tokens.push({ type: 'other', code, hasPulli: false, matra: '', raw: chars[i] });
  }

  for (let idx = 0; idx < tokens.length; idx++) {
    const tok = tokens[idx];
    if (tok.type === 'vowel') {
      out += tok.matra;
      continue;
    }
    if (tok.type === 'other') {
      out += tok.raw;
      continue;
    }

    const prev = idx > 0 ? tokens[idx - 1] : null;
    const next = idx + 1 < tokens.length ? tokens[idx + 1] : null;
    let sound = TAMIL_BASE_CONSONANTS[tok.code] || '';

    // Context-sensitive Tamil phonology (makes Tanglish sound natural & accurate)
    if (tok.code === 0x0b95) {
      // க: word-initial or geminated -> k; after ங் -> g; intervocalic -> g/h (use g for clarity)
      if (prev && prev.type === 'cons' && prev.hasPulli && prev.code === 0x0b99) sound = 'g';
      else if (prev && prev.type === 'cons' && !prev.hasPulli && !tok.hasPulli) sound = 'g';
      else sound = 'k';
    } else if (tok.code === 0x0b9a) {
      // ச: word-initial -> s; after ச் or ட் or ற் -> ch; after ஞ் -> j
      if (prev && prev.type === 'cons' && prev.hasPulli) {
        if (prev.code === 0x0b9e) sound = 'j';
        else if (prev.code === 0x0b9a || prev.code === 0x0b9f || prev.code === 0x0bb1) sound = 'ch';
      }
    } else if (tok.code === 0x0b9f) {
      // ட: after ண் or vowel -> d; geminated ட்ட -> tt
      if (prev && prev.type === 'cons' && prev.hasPulli && prev.code === 0x0b9f) sound = 't';
      else if (next && next.type === 'cons' && next.code === 0x0b9f && tok.hasPulli) sound = 't';
      else if (prev && ((prev.type === 'cons' && prev.hasPulli && prev.code === 0x0ba3) || (prev.type !== 'cons' || !prev.hasPulli))) {
        if (!tok.hasPulli) sound = 'd';
      }
    } else if (tok.code === 0x0ba4) {
      // த: initial or geminated -> th; after ந் -> dh; intervocalic -> dh
      if (prev && prev.type === 'cons' && prev.hasPulli && prev.code === 0x0ba8) sound = 'dh';
      else if (prev && !tok.hasPulli && !(prev.type === 'cons' && prev.hasPulli)) sound = 'dh';
      else sound = 'th';
    } else if (tok.code === 0x0baa) {
      // ப: initial or geminated -> p; after ம் -> b
      if (prev && prev.type === 'cons' && prev.hasPulli && prev.code === 0x0bae) sound = 'b';
      else sound = 'p';
    } else if (tok.code === 0x0bb1) {
      // ற: ற்ற -> ttr; ன்ற -> ndr; else r
      if (tok.hasPulli && next && next.code === 0x0bb1) sound = 't';
      else if (prev && prev.type === 'cons' && prev.hasPulli && prev.code === 0x0bb1) sound = 'tr';
      else if (prev && prev.type === 'cons' && prev.hasPulli && prev.code === 0x0ba9) sound = 'dr';
      else sound = 'r';
    } else if (tok.code === 0x0b99 && tok.hasPulli && next?.code === 0x0b95) {
      sound = 'n'; // ங்க -> ng instead of ngg
    } else if (tok.code === 0x0b9e && tok.hasPulli && next?.code === 0x0b9a) {
      sound = 'n'; // ஞ்ச -> nj instead of njj
    }

    // Avoid triple letters when pulli consonant precedes same sound
    if (tok.hasPulli && TAMIL_NASALS.has(tok.code) && next?.type === 'cons' && sound.length > 1) {
      out += sound[0] + tok.matra;
    } else {
      out += sound + tok.matra;
    }
  }

  return out;
}

// ─── KOREAN HANGUL -> REVISED ROMANIZATION ───────────────────────────────────

const HANGUL_INITIALS = [
  'g', 'kk', 'n', 'd', 'tt', 'r', 'm', 'b', 'pp', 's',
  'ss', '', 'j', 'jj', 'ch', 'k', 't', 'p', 'h',
];
const HANGUL_MEDIALS = [
  'a', 'ae', 'ya', 'yae', 'eo', 'e', 'yeo', 'ye', 'o', 'wa',
  'wae', 'oe', 'yo', 'u', 'wo', 'we', 'wi', 'yu', 'eu', 'ui', 'i',
];
const HANGUL_FINALS = [
  '', 'k', 'k', 'k', 'n', 'n', 'n', 't', 'l', 'k',
  'm', 'l', 'l', 'l', 'p', 'l', 'm', 'p', 'p', 't',
  't', 'ng', 't', 't', 'k', 't', 'p', 't',
];

function romanizeHangulChar(code: number): string {
  const s = code - 0xac00;
  const init = Math.floor(s / 588);
  const med = Math.floor((s % 588) / 28);
  const fin = s % 28;
  return `${HANGUL_INITIALS[init] || ''}${HANGUL_MEDIALS[med] || ''}${HANGUL_FINALS[fin] || ''}`;
}

// ─── JAPANESE KANA -> HEPBURN ROMAJI ─────────────────────────────────────────

const KANA_DIGRAPHS: Record<string, string> = {
  きゃ: 'kya', きゅ: 'kyu', きょ: 'kyo', しゃ: 'sha', しゅ: 'shu', しょ: 'sho',
  ちゃ: 'cha', ちゅ: 'chu', ちょ: 'cho', にゃ: 'nya', にゅ: 'nyu', にょ: 'nyo',
  ひゃ: 'hya', ひゅ: 'hyu', ひょ: 'hyo', みゃ: 'mya', みゅ: 'myu', みょ: 'myo',
  りゃ: 'rya', りゅ: 'ryu', りょ: 'ryo', ぎゃ: 'gya', ぎゅ: 'gyu', ぎょ: 'gyo',
  じゃ: 'ja', じゅ: 'ju', じょ: 'jo', びゃ: 'bya', びゅ: 'byu', びょ: 'byo',
  ぴゃ: 'pya', ぴゅ: 'pyu', ぴょ: 'pyo',
  キャ: 'kya', キュ: 'kyu', キョ: 'kyo', シャ: 'sha', シュ: 'shu', ショ: 'sho',
  チャ: 'cha', チュ: 'chu', チョ: 'cho', ニャ: 'nya', ニュ: 'nyu', ニョ: 'nyo',
  ヒャ: 'hya', ヒュ: 'hyu', ヒョ: 'hyo', ミャ: 'mya', ミュ: 'myu', ミョ: 'myo',
  リャ: 'rya', リュ: 'ryu', リョ: 'ryo', ギャ: 'gya', ギュ: 'gyu', ギョ: 'gyo',
  ジャ: 'ja', ジュ: 'ju', ジョ: 'jo', ビャ: 'bya', ビュ: 'byu', ビョ: 'byo',
  ピャ: 'pya', ピュ: 'pyu', ピョ: 'pyo', ティ: 'ti', ディ: 'di', ファ: 'fa',
  フィ: 'fi', フェ: 'fe', フォ: 'fo', ヴァ: 'va', ヴィ: 'vi', ヴ: 'vu', ヴェ: 've', ヴォ: 'vo',
};

const KANA_MONOGRAPHS: Record<string, string> = {
  あ: 'a', い: 'i', う: 'u', え: 'e', お: 'o',
  か: 'ka', き: 'ki', く: 'ku', け: 'ke', こ: 'ko',
  さ: 'sa', し: 'shi', す: 'su', せ: 'se', そ: 'so',
  た: 'ta', ち: 'chi', つ: 'tsu', て: 'te', と: 'to',
  な: 'na', に: 'ni', ぬ: 'nu', ね: 'ne', の: 'no',
  は: 'ha', ひ: 'hi', ふ: 'fu', へ: 'he', ほ: 'ho',
  ま: 'ma', み: 'mi', む: 'mu', め: 'me', も: 'mo',
  や: 'ya', ゆ: 'yu', よ: 'yo',
  ら: 'ra', り: 'ri', る: 'ru', れ: 're', ろ: 'ro',
  わ: 'wa', を: 'o', ん: 'n',
  が: 'ga', ぎ: 'gi', ぐ: 'gu', げ: 'ge', ご: 'go',
  ざ: 'za', じ: 'ji', ず: 'zu', ぜ: 'ze', ぞ: 'zo',
  だ: 'da', ぢ: 'ji', づ: 'zu', で: 'de', ど: 'do',
  ば: 'ba', び: 'bi', ぶ: 'bu', べ: 'be', ぼ: 'bo',
  ぱ: 'pa', ぴ: 'pi', ぷ: 'pu', ぺ: 'pe', ぽ: 'po',
  ぁ: 'a', ぃ: 'i', ぅ: 'u', ぇ: 'e', ぉ: 'o',
  ア: 'a', イ: 'i', ウ: 'u', エ: 'e', オ: 'o',
  カ: 'ka', キ: 'ki', ク: 'ku', ケ: 'ke', コ: 'ko',
  サ: 'sa', シ: 'shi', ス: 'su', セ: 'se', ソ: 'so',
  タ: 'ta', チ: 'chi', ツ: 'tsu', テ: 'te', ト: 'to',
  ナ: 'na', ニ: 'ni', ヌ: 'nu', ネ: 'ne', ノ: 'no',
  ハ: 'ha', ヒ: 'hi', フ: 'fu', ヘ: 'he', ホ: 'ho',
  マ: 'ma', ミ: 'mi', ム: 'mu', メ: 'me', モ: 'mo',
  ヤ: 'ya', ユ: 'yu', ヨ: 'yo',
  ラ: 'ra', リ: 'ri', ル: 'ru', レ: 're', ロ: 'ro',
  ワ: 'wa', ヲ: 'o', ン: 'n',
  ガ: 'ga', ギ: 'gi', グ: 'gu', ゲ: 'ge', ゴ: 'go',
  ザ: 'za', ジ: 'ji', ズ: 'zu', ゼ: 'ze', ゾ: 'zo',
  ダ: 'da', ヂ: 'ji', ヅ: 'zu', デ: 'de', ド: 'do',
  バ: 'ba', ビ: 'bi', ブ: 'bu', ベ: 'be', ボ: 'bo',
  パ: 'pa', ピ: 'pi', プ: 'pu', ペ: 'pe', ポ: 'po',
  ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o',
  '、': ', ', '。': '. ', '・': ' ', '「': '"', '」': '"', '『': '"', '』': '"',
};

// ─── CYRILLIC, GREEK, HEBREW, ARABIC ─────────────────────────────────────────

const CYRILLIC_MAP: Record<string, string> = {
  А: 'A', Б: 'B', В: 'V', Г: 'G', Д: 'D', Е: 'E', Ё: 'Yo', Ж: 'Zh', З: 'Z',
  И: 'I', Й: 'Y', К: 'K', Л: 'L', М: 'M', Н: 'N', О: 'O', П: 'P', Р: 'R',
  С: 'S', Т: 'T', У: 'U', Ф: 'F', Х: 'Kh', Ц: 'Ts', Ч: 'Ch', Ш: 'Sh', Щ: 'Shch',
  Ъ: '', Ы: 'Y', Ь: '', Э: 'E', Ю: 'Yu', Я: 'Ya',
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  І: 'I', і: 'i', Ї: 'Yi', ї: 'yi', Є: 'Ye', є: 'ye', Ґ: 'G', ґ: 'g',
};

const GREEK_MAP: Record<string, string> = {
  α: 'a', β: 'b', γ: 'g', δ: 'd', ε: 'e', ζ: 'z', η: 'e', θ: 'th',
  ι: 'i', κ: 'k', λ: 'l', μ: 'm', ν: 'n', ξ: 'x', ο: 'o', π: 'p',
  ρ: 'r', σ: 's', ς: 's', τ: 't', υ: 'y', φ: 'ph', χ: 'ch', ψ: 'ps', ω: 'o',
  Α: 'A', Β: 'B', Γ: 'G', Δ: 'D', Ε: 'E', Ζ: 'Z', Η: 'E', Θ: 'Th',
  Ι: 'I', Κ: 'K', Λ: 'L', Μ: 'M', Ν: 'N', Ξ: 'X', Ο: 'O', Π: 'P',
  Ρ: 'R', Σ: 'S', Τ: 'T', Υ: 'Y', Φ: 'Ph', Χ: 'Ch', Ψ: 'Ps', Ω: 'O',
};

const HEBREW_CONS: Record<string, string> = {
  א: '', ב: 'v', ג: 'g', ד: 'd', ה: 'h', ו: 'v', ז: 'z', ח: 'ch',
  ט: 't', י: 'y', כ: 'kh', ך: 'kh', ל: 'l', מ: 'm', ם: 'm', נ: 'n', ן: 'n',
  ס: 's', ע: "'", פ: 'f', ף: 'f', צ: 'ts', ץ: 'ts', ק: 'q', ר: 'r', ש: 'sh', ת: 't',
};

const HEBREW_VOWELS: Record<number, string> = {
  0x05b0: 'e', 0x05b1: 'e', 0x05b2: 'a', 0x05b3: 'o', 0x05b4: 'i',
  0x05b5: 'e', 0x05b6: 'e', 0x05b7: 'a', 0x05b8: 'a', 0x05b9: 'o',
  0x05bb: 'u',
};

const ARABIC_MAP: Record<string, string> = {
  ا: 'a', أ: 'a', إ: 'i', آ: 'aa', ء: "'", ؤ: 'u', ئ: 'y', ى: 'a',
  ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh', د: 'd', ذ: 'dh',
  ر: 'r', ز: 'z', س: 's', ش: 'sh', ص: 's', ض: 'd', ط: 't', ظ: 'z',
  ع: "'", غ: 'gh', ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n',
  ه: 'h', ة: 'a', و: 'w', ي: 'y',
  'َ': 'a', 'ُ': 'u', 'ِ': 'i', 'ً': 'an', 'ٌ': 'un', 'ٍ': 'in', 'ْ': '',
  '،': ',', '؛': ';', '؟': '?',
};

/**
 * Returns true when text contains non-Latin characters suitable for Romanization.
 */
export function hasNonLatinScript(text?: string | null): boolean {
  if (!text) return false;
  return /[\u0370-\u06FF\u0900-\u0D7F\u1F00-\u1FFF\u3040-\u30FF\uAC00-\uD7A3]/.test(text);
}

function capitalizeWordIfSentenceStart(word: string, atSentenceStart: boolean): string {
  if (!atSentenceStart || word.length === 0) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Converts text from non-Latin scripts (Tamil, Hindi, Telugu, Malayalam, Kannada,
 * Bengali, Gujarati, Punjabi, Korean Hangul, Japanese Kana, Russian/Ukrainian Cyrillic,
 * Greek, Hebrew, Arabic) into phonetic English Romanized letters.
 */
export function romanizeText(input?: string | null): string {
  if (!input) return '';
  // Normalize Greek polytonic accents smoothly while preserving rough breathing
  let text = input;

  // Handle Tamil or Brahmic words token-by-token so word boundaries and schwa deletion stay clean
  const segments = text.split(/([^\s.,;:!?()"'—–\-\[\]]+)/);
  let out = '';
  let sentenceStart = true;

  for (const seg of segments) {
    if (!seg) continue;

    // Delimiter / whitespace
    if (/^[\s.,;:!?()"'—–\-\[\]]+$/.test(seg)) {
      out += seg;
      if (/[.!?]/.test(seg)) sentenceStart = true;
      continue;
    }

    const firstCode = seg.codePointAt(0)!;
    let converted = '';

    // 1. Tamil block
    if (/[\u0B80-\u0BFF]/.test(seg)) {
      converted = capitalizeWordIfSentenceStart(transliterateTamilWord(seg), sentenceStart);
      sentenceStart = false;
      out += converted;
      continue;
    }

    // 2. Other Indic Brahmic blocks
    const brahmicCfg = getBrahmicConfig(firstCode);
    if (brahmicCfg || /[\u0900-\u0D7F]/.test(seg)) {
      const matched = brahmicCfg || (() => {
        for (const ch of seg) {
          const c = getBrahmicConfig(ch.codePointAt(0)!);
          if (c) return c;
        }
        return null;
      })();
      if (matched) {
        converted = capitalizeWordIfSentenceStart(transliterateBrahmicWord(seg, matched), sentenceStart);
        sentenceStart = false;
        out += converted;
        continue;
      }
    }

    // 3. Character-level / digraph scripts (Hangul, Kana, Cyrillic, Greek, Hebrew, Arabic)
    const chars = Array.from(seg);
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const code = ch.codePointAt(0)!;

      // Korean Hangul Syllables
      if (code >= 0xac00 && code <= 0xd7a3) {
        converted += romanizeHangulChar(code);
        continue;
      }

      // Japanese Kana (with sokuon, chōonpu, and digraphs)
      if ((code >= 0x3040 && code <= 0x30ff)) {
        if ((ch === 'っ' || ch === 'ッ') && i + 1 < chars.length) {
          const nextPair = chars.slice(i + 1, i + 3).join('');
          const nextRom = KANA_DIGRAPHS[nextPair] || KANA_MONOGRAPHS[chars[i + 1]] || '';
          if (nextRom) {
            converted += nextRom[0] === 'c' && nextRom.startsWith('ch') ? 't' : nextRom[0];
            continue;
          }
        }
        if (ch === 'ー' && converted.length > 0) {
          const last = converted[converted.length - 1];
          if ('aeiou'.includes(last)) converted += last;
          continue;
        }
        if (i + 1 < chars.length) {
          const pair = ch + chars[i + 1];
          if (KANA_DIGRAPHS[pair]) {
            converted += KANA_DIGRAPHS[pair];
            i++;
            continue;
          }
        }
        converted += KANA_MONOGRAPHS[ch] ?? ch;
        continue;
      }

      // Cyrillic
      if (CYRILLIC_MAP[ch] !== undefined) {
        converted += CYRILLIC_MAP[ch];
        continue;
      }

      // Greek (decompose polytonic diacritics first)
      if ((code >= 0x0370 && code <= 0x03ff) || (code >= 0x1f00 && code <= 0x1fff)) {
        const nfd = ch.normalize('NFD');
        const hasRoughBreathing = nfd.includes('\u0314');
        const baseGreek = nfd[0];
        const mapped = GREEK_MAP[baseGreek] ?? baseGreek;
        if (hasRoughBreathing && /^[aeiouyAEIOUY]/.test(mapped)) {
          const isUpper = mapped[0] === mapped[0].toUpperCase();
          converted += (isUpper ? 'H' : 'h') + mapped.toLowerCase();
        } else {
          converted += mapped;
        }
        continue;
      }

      // Hebrew
      if (code >= 0x0590 && code <= 0x05ff) {
        if (HEBREW_VOWELS[code]) {
          converted += HEBREW_VOWELS[code];
        } else if (HEBREW_CONS[ch] !== undefined) {
          let cons = HEBREW_CONS[ch];
          // Check dagesh hardening within adjacent cantillation/vowel combining marks
          const hasDagesh =
            (i + 1 < chars.length && chars[i + 1].codePointAt(0) === 0x05bc) ||
            (i + 2 < chars.length &&
              chars[i + 1].codePointAt(0)! >= 0x0591 &&
              chars[i + 1].codePointAt(0)! <= 0x05c7 &&
              chars[i + 2].codePointAt(0) === 0x05bc);
          if (hasDagesh) {
            if (ch === 'ב') cons = 'b';
            else if (ch === 'כ' || ch === 'ך') cons = 'k';
            else if (ch === 'פ' || ch === 'ף') cons = 'p';
          }
          // Skip silent mater lectionis yod right after 'i' vowel (e.g. בְּרֵאשִׁית -> bereshit)
          if (ch === 'י' && converted.endsWith('i') && (i + 1 >= chars.length || !HEBREW_VOWELS[chars[i + 1].codePointAt(0)!])) {
            cons = '';
          }
          converted += cons;
        }
        continue;
      }

      // Arabic
      if (code >= 0x0600 && code <= 0x06ff) {
        if (ARABIC_MAP[ch] !== undefined) {
          // Shadda doubles previous consonant
          converted += ARABIC_MAP[ch];
        } else if (code === 0x0651 && converted.length > 0) {
          converted += converted[converted.length - 1];
        }
        continue;
      }

      converted += ch;
    }

    converted = capitalizeWordIfSentenceStart(converted, sentenceStart);
    sentenceStart = false;
    out += converted;
  }

  return out.replace(/\s+/g, ' ').trim();
}
