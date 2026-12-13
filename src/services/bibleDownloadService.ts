/**
 * Bible Download Service
 * 
 * Provides ultra-fast background downloading of Scripture text directly from:
 * 1. AI2TH/bible_db pre-compiled SQLite databases (instant ATTACH DATABASE import in < 500ms)
 * 2. Scrollmapper JSON public-domain database repository (chunked fallback)
 * 
 * Sourced for 4,170 languages and 800+ complete Bible editions.
 */

import { getDatabase, runWriteTransaction } from './database';
import { clearChapterCache } from './bibleService';
import * as FileSystem from 'expo-file-system/legacy';
import { assertVerseCount, countDistinctVerses } from './importCheck';
import { GLOBAL_BIBLE_VERSIONS } from '../database/globalBibleCatalog';
import { REMOTE_DB_VERSIONS, FILE_TO_REPO_MAP } from '../database/remoteBibleCatalog';
import { ROMANIZED_SPEC_MAP, type RomanizedSpec } from '../database/catalogNormalization';
import { romanizeText } from '../utils/romanizer';

// Serialize ATTACH/DETACH of temp_src so concurrent downloads never collide on the shared schema alias.
let tempAttachQueue: Promise<unknown> = Promise.resolve();
function withTempAttachLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = tempAttachQueue.then(fn);
  tempAttachQueue = run.catch(() => {});
  return run;
}

export interface DownloadProgress {
  versionId: string;
  stage: 'downloading' | 'parsing' | 'importing' | 'indexing' | 'completed' | 'error';
  percent: number; // 0 to 100
  message: string;
}

export type ProgressCallback = (progress: DownloadProgress) => void;

export interface CanonicalBook {
  bookNumber: number;
  name: string;
  abbreviation: string;
  testament: 'OT' | 'NT';
  totalChapters: number;
}

export const CANONICAL_BOOKS: CanonicalBook[] = [
  { bookNumber: 1, name: 'Genesis', abbreviation: 'Gen', testament: 'OT', totalChapters: 50 },
  { bookNumber: 2, name: 'Exodus', abbreviation: 'Exod', testament: 'OT', totalChapters: 40 },
  { bookNumber: 3, name: 'Leviticus', abbreviation: 'Lev', testament: 'OT', totalChapters: 27 },
  { bookNumber: 4, name: 'Numbers', abbreviation: 'Num', testament: 'OT', totalChapters: 36 },
  { bookNumber: 5, name: 'Deuteronomy', abbreviation: 'Deut', testament: 'OT', totalChapters: 34 },
  { bookNumber: 6, name: 'Joshua', abbreviation: 'Josh', testament: 'OT', totalChapters: 24 },
  { bookNumber: 7, name: 'Judges', abbreviation: 'Judg', testament: 'OT', totalChapters: 21 },
  { bookNumber: 8, name: 'Ruth', abbreviation: 'Ruth', testament: 'OT', totalChapters: 4 },
  { bookNumber: 9, name: '1 Samuel', abbreviation: '1Sam', testament: 'OT', totalChapters: 31 },
  { bookNumber: 10, name: '2 Samuel', abbreviation: '2Sam', testament: 'OT', totalChapters: 24 },
  { bookNumber: 11, name: '1 Kings', abbreviation: '1Kgs', testament: 'OT', totalChapters: 22 },
  { bookNumber: 12, name: '2 Kings', abbreviation: '2Kgs', testament: 'OT', totalChapters: 25 },
  { bookNumber: 13, name: '1 Chronicles', abbreviation: '1Chr', testament: 'OT', totalChapters: 29 },
  { bookNumber: 14, name: '2 Chronicles', abbreviation: '2Chr', testament: 'OT', totalChapters: 36 },
  { bookNumber: 15, name: 'Ezra', abbreviation: 'Ezra', testament: 'OT', totalChapters: 10 },
  { bookNumber: 16, name: 'Nehemiah', abbreviation: 'Neh', testament: 'OT', totalChapters: 13 },
  { bookNumber: 17, name: 'Esther', abbreviation: 'Esth', testament: 'OT', totalChapters: 10 },
  { bookNumber: 18, name: 'Job', abbreviation: 'Job', testament: 'OT', totalChapters: 42 },
  { bookNumber: 19, name: 'Psalms', abbreviation: 'Ps', testament: 'OT', totalChapters: 150 },
  { bookNumber: 20, name: 'Proverbs', abbreviation: 'Prov', testament: 'OT', totalChapters: 31 },
  { bookNumber: 21, name: 'Ecclesiastes', abbreviation: 'Eccl', testament: 'OT', totalChapters: 12 },
  { bookNumber: 22, name: 'Song of Solomon', abbreviation: 'Song', testament: 'OT', totalChapters: 8 },
  { bookNumber: 23, name: 'Isaiah', abbreviation: 'Isa', testament: 'OT', totalChapters: 66 },
  { bookNumber: 24, name: 'Jeremiah', abbreviation: 'Jer', testament: 'OT', totalChapters: 52 },
  { bookNumber: 25, name: 'Lamentations', abbreviation: 'Lam', testament: 'OT', totalChapters: 5 },
  { bookNumber: 26, name: 'Ezekiel', abbreviation: 'Ezek', testament: 'OT', totalChapters: 48 },
  { bookNumber: 27, name: 'Daniel', abbreviation: 'Dan', testament: 'OT', totalChapters: 12 },
  { bookNumber: 28, name: 'Hosea', abbreviation: 'Hos', testament: 'OT', totalChapters: 14 },
  { bookNumber: 29, name: 'Joel', abbreviation: 'Joel', testament: 'OT', totalChapters: 3 },
  { bookNumber: 30, name: 'Amos', abbreviation: 'Amos', testament: 'OT', totalChapters: 9 },
  { bookNumber: 31, name: 'Obadiah', abbreviation: 'Obad', testament: 'OT', totalChapters: 1 },
  { bookNumber: 32, name: 'Jonah', abbreviation: 'Jonah', testament: 'OT', totalChapters: 4 },
  { bookNumber: 33, name: 'Micah', abbreviation: 'Mic', testament: 'OT', totalChapters: 7 },
  { bookNumber: 34, name: 'Nahum', abbreviation: 'Nah', testament: 'OT', totalChapters: 3 },
  { bookNumber: 35, name: 'Habakkuk', abbreviation: 'Hab', testament: 'OT', totalChapters: 3 },
  { bookNumber: 36, name: 'Zephaniah', abbreviation: 'Zeph', testament: 'OT', totalChapters: 3 },
  { bookNumber: 37, name: 'Haggai', abbreviation: 'Hag', testament: 'OT', totalChapters: 2 },
  { bookNumber: 38, name: 'Zechariah', abbreviation: 'Zech', testament: 'OT', totalChapters: 14 },
  { bookNumber: 39, name: 'Malachi', abbreviation: 'Mal', testament: 'OT', totalChapters: 4 },
  { bookNumber: 40, name: 'Matthew', abbreviation: 'Matt', testament: 'NT', totalChapters: 28 },
  { bookNumber: 41, name: 'Mark', abbreviation: 'Mark', testament: 'NT', totalChapters: 16 },
  { bookNumber: 42, name: 'Luke', abbreviation: 'Luke', testament: 'NT', totalChapters: 24 },
  { bookNumber: 43, name: 'John', abbreviation: 'John', testament: 'NT', totalChapters: 21 },
  { bookNumber: 44, name: 'Acts', abbreviation: 'Acts', testament: 'NT', totalChapters: 28 },
  { bookNumber: 45, name: 'Romans', abbreviation: 'Rom', testament: 'NT', totalChapters: 16 },
  { bookNumber: 46, name: '1 Corinthians', abbreviation: '1Cor', testament: 'NT', totalChapters: 16 },
  { bookNumber: 47, name: '2 Corinthians', abbreviation: '2Cor', testament: 'NT', totalChapters: 13 },
  { bookNumber: 48, name: 'Galatians', abbreviation: 'Gal', testament: 'NT', totalChapters: 6 },
  { bookNumber: 49, name: 'Ephesians', abbreviation: 'Eph', testament: 'NT', totalChapters: 6 },
  { bookNumber: 50, name: 'Philippians', abbreviation: 'Phil', testament: 'NT', totalChapters: 4 },
  { bookNumber: 51, name: 'Colossians', abbreviation: 'Col', testament: 'NT', totalChapters: 4 },
  { bookNumber: 52, name: '1 Thessalonians', abbreviation: '1Thess', testament: 'NT', totalChapters: 5 },
  { bookNumber: 53, name: '2 Thessalonians', abbreviation: '2Thess', testament: 'NT', totalChapters: 3 },
  { bookNumber: 54, name: '1 Timothy', abbreviation: '1Tim', testament: 'NT', totalChapters: 6 },
  { bookNumber: 55, name: '2 Timothy', abbreviation: '2Tim', testament: 'NT', totalChapters: 4 },
  { bookNumber: 56, name: 'Titus', abbreviation: 'Titus', testament: 'NT', totalChapters: 3 },
  { bookNumber: 57, name: 'Philemon', abbreviation: 'Phlm', testament: 'NT', totalChapters: 1 },
  { bookNumber: 58, name: 'Hebrews', abbreviation: 'Heb', testament: 'NT', totalChapters: 13 },
  { bookNumber: 59, name: 'James', abbreviation: 'Jas', testament: 'NT', totalChapters: 5 },
  { bookNumber: 60, name: '1 Peter', abbreviation: '1Pet', testament: 'NT', totalChapters: 5 },
  { bookNumber: 61, name: '2 Peter', abbreviation: '2Pet', testament: 'NT', totalChapters: 3 },
  { bookNumber: 62, name: '1 John', abbreviation: '1John', testament: 'NT', totalChapters: 5 },
  { bookNumber: 63, name: '2 John', abbreviation: '2John', testament: 'NT', totalChapters: 1 },
  { bookNumber: 64, name: '3 John', abbreviation: '3John', testament: 'NT', totalChapters: 1 },
  { bookNumber: 65, name: 'Jude', abbreviation: 'Jude', testament: 'NT', totalChapters: 1 },
  { bookNumber: 66, name: 'Revelation', abbreviation: 'Rev', testament: 'NT', totalChapters: 22 },
];

const BOOK_NORM_MAP = new Map<string, CanonicalBook>();
for (const b of CANONICAL_BOOKS) {
  BOOK_NORM_MAP.set(b.name.toLowerCase().replace(/[^a-z0-9]/g, ''), b);
  BOOK_NORM_MAP.set(b.abbreviation.toLowerCase().replace(/[^a-z0-9]/g, ''), b);
  if (b.name === 'Psalms') BOOK_NORM_MAP.set('psalm', b);
  if (b.name === 'Song of Solomon') {
    BOOK_NORM_MAP.set('songofsongs', b);
    BOOK_NORM_MAP.set('canticles', b);
  }
}

/**
 * 140 pre-compiled SQLite databases hosted on AI2TH/bible_db
 */
const BASE_AI2TH_DB_VERSIONS: Record<string, string> = {
  acv: 'ACV',
  akjv: 'AKJV',
  alb: 'Alb',
  albanian: 'Alb',
  anderson: 'Anderson',
  armeastern: 'ArmEastern',
  asv: 'ASV',
  bbe: 'BBE',
  beamrk: 'BeaMRK',
  bsb: 'BSB',
  burjudson: 'BurJudson',
  byz: 'Byz',
  cebpinadayag: 'CebPinadayag',
  che1860: 'Che1860',
  chisb: 'ChiSB',
  chiun: 'ChiUn',
  chiunl: 'ChiUnL',
  copsahbible2: 'CopSahBible2',
  cpdv: 'CPDV',
  crosaric: 'CroSaric',
  cslelizabeth: 'CSlElizabeth',
  czebkr: 'CzeBKR',
  czecsp: 'CzeCSP',
  daot1871nt1907: 'DaOT1871NT1907',
  darby: 'Darby',
  drc: 'DRC',
  dutsvv: 'DutSVV',
  dutch: 'DutSVV',
  dutsvva: 'DutSVVA',
  esperanto: 'Esperanto',
  est: 'Est',
  finbiblia: 'FinBiblia',
  finpr: 'FinPR',
  finstlk2017: 'FinSTLK2017',
  frebbb: 'FreBBB',
  fresegond: 'FreBBB',
  frebdm1744: 'FreBDM1744',
  frecrampon: 'FreCrampon',
  fregeneve1669: 'FreGeneve1669',
  fregeneve: 'FreGeneve1669',
  frejnd: 'FreJND',
  frelxx: 'FreLXX',
  frelxxgiguet: 'FreLXXGiguet',
  freoltramare1874: 'FreOltramare1874',
  frepgr: 'FrePGR',
  frestapfer1889: 'FreStapfer1889',
  fresynodale1921: 'FreSynodale1921',
  geneva: 'Geneva1599',
  geneva1599: 'Geneva1599',
  geralbrecht: 'GerAlbrecht',
  gerbolut: 'GerBoLut',
  gerluther: 'GerBoLut',
  gerelberfelder: 'GerElb1871',
  gerelb1871: 'GerElb1871',
  gerelb1905: 'GerElb1905',
  gergruenewald: 'GerGruenewald',
  gerleona28: 'GerLeoNA28',
  germenge: 'GerMenge',
  geroffbist: 'GerOffBiSt',
  gersch: 'GerSch',
  gertafel: 'GerTafel',
  gertextbibel: 'GerTextbibel',
  gerzurcher: 'GerZurcher',
  grevamvas: 'GreVamvas',
  haitian: 'Haitian',
  haweis: 'Haweis',
  hebmodern: 'HebModern',
  hunkar: 'HunKar',
  ja1955: 'JapKougo',
  japbungo: 'JapBungo',
  japdenmo: 'JapDenmo',
  japkougo: 'JapKougo',
  jc: 'JapKougo',
  jcv: 'JapKougo',
  jps: 'JPS',
  jubilee2000: 'Jubilee2000',
  kjv: 'KJV',
  kjva: 'KJVA',
  kjvpce: 'KJVPCE',
  klv: 'KLV',
  korhkjv: 'KorHKJV',
  korean: 'KorHKJV',
  korrv: 'KorRV',
  leb: 'LEB',
  litv: 'LITV',
  lvgluck8: 'LvGluck8',
  mal1910: 'Mal1910',
  manxgaelic: 'ManxGaelic',
  maori: 'Maori',
  mapm: 'MapM',
  mg1865: 'Mg1865',
  mkjv: 'MKJV',
  nheb: 'NHEB',
  nhebje: 'NHEBJE',
  nhebme: 'NHEBME',
  nlcanisius1939: 'NlCanisius1939',
  norsk: 'Norsk',
  norsmb: 'NorSMB',
  noyes: 'Noyes',
  oeb: 'OEB',
  oebcth: 'OEBcth',
  peshitta: 'Peshitta',
  pohnold: 'PohnOld',
  polgdanska: 'PolGdanska',
  polugdanska: 'PolUGdanska',
  porblivre: 'PorBLivre',
  porblivretr: 'PorBLivreTR',
  pornva: 'PorNVA',
  rlt: 'RLT',
  rnkjv: 'RNKJV',
  rotherham: 'Rotherham',
  rusmakarij: 'RusMakarij',
  russynodal: 'RusSynodal',
  rwebster: 'RWebster',
  slochraska: 'SloChraska',
  slokjv: 'SloKJV',
  sloojacano: 'SloOjacano',
  slostritar: 'SloStritar',
  smlbl2008: 'sml_BL_2008',
  sp: 'SP',
  spaplatense: 'SpaPlatense',
  sparv: 'SpaRV',
  rvr: 'SpaRV',
  sparv1865: 'SpaRV1865',
  sparvg: 'SpaRVG',
  srkdekavski: 'SrKDEkavski',
  srkdijekav: 'SrKDIjekav',
  statresgnt: 'StatResGNT',
  swe1917: 'Swe1917',
  swekarlxii: 'SweKarlXII',
  swekarlxii1873: 'SweKarlXII1873',
  tagangbiblia: 'TagAngBiblia',
  tausug: 'Tausug',
  thaikjv: 'ThaiKJV',
  tpikjpb: 'TpiKJPB',
  tr: 'TR',
  twenty: 'Twenty',
  tyndale: 'Tyndale',
  ukjv: 'UKJV',
  ukrogienko: 'UkrOgienko',
  viet: 'Viet',
  vlsjont: 'vlsJoNT',
  vulgate: 'Vulgate',
  vulgclementine: 'VulgClementine',
  vulgconte: 'VulgConte',
  vulghetzenauer: 'VulgHetzenauer',
  vulgsistine: 'VulgSistine',
  webster: 'Webster',
  wlc: 'WLC',
  wulfila: 'Wulfila',
  wycliffe: 'Wycliffe',
};

export const AI2TH_DB_VERSIONS: Record<string, string> = {
  ...BASE_AI2TH_DB_VERSIONS,
  ...REMOTE_DB_VERSIONS,
};

export function getAi2thDbFileName(versionId: string): string | null {
  const norm = versionId.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (AI2TH_DB_VERSIONS[norm]) {
    return AI2TH_DB_VERSIONS[norm];
  }
  if (AI2TH_DB_VERSIONS[versionId.toLowerCase()]) {
    return AI2TH_DB_VERSIONS[versionId.toLowerCase()];
  }
  return null;
}

const SCROLLMAPPER_BASE_URL = 'https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/';

export const SCROLLMAPPER_VERSIONS: Record<string, string> = {
  kjv: 'KJV',
  akjv: 'AKJV',
  asv: 'ASV',
  bbe: 'BBE',
  bsb: 'BSB',
  cpdv: 'CPDV',
  darby: 'Darby',
  geneva: 'Geneva1599',
  geneva1599: 'Geneva1599',
  ylt: 'YLT',
  web: 'AKJV',
  leb: 'LEB',
  litv: 'LITV',
  oeb: 'OEB',
  tyndale: 'Tyndale',
  wycliffe: 'Wycliffe',
  webster: 'Webster',
  rotherham: 'Rotherham',
  ukjv: 'UKJV',
  sparv: 'SpaRV',
  sparv1865: 'SpaRV1865',
  sparvg: 'SpaRVG',
  spaplatense: 'SpaPlatense',
  rvr: 'SpaRV',
  frebbb: 'FreBBB',
  fresegond: 'FreBBB',
  fregeneve: 'FreGeneve1669',
  frecrampon: 'FreCrampon',
  gerbolut: 'GerBoLut',
  gerluther: 'GerBoLut',
  gerelberfelder: 'GerElb1871',
  germenge: 'GerMenge',
  gerzurcher: 'GerZurcher',
  chiun: 'ChiUn',
  chiunl: 'ChiUnL',
  chisb: 'ChiSB',
  russynodal: 'RusSynodal',
  rusmakarij: 'RusMakarij',
  porblivre: 'PorBLivre',
  pornva: 'PorNVA',
  grevamvas: 'GreVamvas',
  byz: 'Byz',
  tr: 'TR',
  hebmodern: 'HebModern',
  wlc: 'WLC',
  vulgate: 'Vulgate',
  vulgclementine: 'VulgClementine',
  tagangbiblia: 'TagAngBiblia',
  viet: 'Viet',
  thaikjv: 'ThaiKJV',
  ukrogienko: 'UkrOgienko',
  swe1917: 'Swe1917',
  dutch: 'DutSVV',
  polgdanska: 'PolGdanska',
  esperanto: 'Esperanto',
  haitian: 'Haitian',
  korean: 'KorHKJV',
  korhkjv: 'KorHKJV',
  korrv: 'KorRV',
  ja1955: 'JapKougo',
  japbungo: 'JapBungo',
  japkougo: 'JapKougo',
  jc: 'JapKougo',
  jcv: 'JapKougo',
  albanian: 'Alb',
  hunkar: 'HunKar',
  peshitta: 'Peshitta',
};

const listeners = new Set<ProgressCallback>();

export function subscribeDownloadProgress(callback: ProgressCallback): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

function notifyProgress(progress: DownloadProgress) {
  for (const listener of listeners) {
    try {
      listener(progress);
    } catch (e) {
      console.warn('[BibleDownloadService] Listener error:', e);
    }
  }
}

export function isVersionDownloadable(versionId: string): boolean {
  return true;
}

function resolveDownloadUrl(versionId: string): { url: string; filename: string } | null {
  const norm = versionId.toLowerCase().replace(/[^a-z0-9]/g, '');
  const mapped = SCROLLMAPPER_VERSIONS[norm] || SCROLLMAPPER_VERSIONS[versionId.toLowerCase()];
  if (!mapped) return null;
  return {
    url: `${SCROLLMAPPER_BASE_URL}${mapped}.json`,
    filename: `${mapped}.json`,
  };
}

function getOrderedRepos(candidateName: string): string[] {
  const norm = candidateName.trim().toLowerCase();
  const directRepo = FILE_TO_REPO_MAP[candidateName] || FILE_TO_REPO_MAP[norm];

  const firstChar = norm[0] || 'a';
  let targetPartition = directRepo || 'bible_db_languages_a_f';
  if (!directRepo) {
    if (firstChar >= 'g' && firstChar <= 'm') targetPartition = 'bible_db_languages_g_m';
    else if (firstChar >= 'n' && firstChar <= 's') targetPartition = 'bible_db_languages_n_s';
    else if (firstChar >= 't' && firstChar <= 'z') targetPartition = 'bible_db_languages_t_z';
  }

  const ordered = [
    `https://raw.githubusercontent.com/AI2TH/${targetPartition}/main`,
    'https://raw.githubusercontent.com/AI2TH/bible_db/main',
    'https://cdn.jsdelivr.net/gh/AI2TH/bible_db@main',
    'https://raw.githubusercontent.com/AI2TH/bible_db_languages_a_f/main',
    'https://raw.githubusercontent.com/AI2TH/bible_db_languages_g_m/main',
    'https://raw.githubusercontent.com/AI2TH/bible_db_languages_n_s/main',
    'https://raw.githubusercontent.com/AI2TH/bible_db_languages_t_z/main',
  ];
  return Array.from(new Set(ordered));
}

async function downloadRemoteDbToTemp(
  versionKey: string,
  candidateFileNames: string[],
  report: (stage: DownloadProgress['stage'], percent: number, message: string) => void
): Promise<{ tempFileUri: string; downloadedFileName: string }> {
  const primaryName = candidateFileNames[0] || versionKey;
  report('downloading', 10, `Downloading ${primaryName} database...`);

  const candidateUrls: { url: string; fileName: string }[] = [];
  const seenUrls = new Set<string>();

  for (const fn of candidateFileNames) {
    if (!fn) continue;
    const repos = getOrderedRepos(fn);
    for (const repo of repos) {
      const u = `${repo}/${encodeURIComponent(fn)}.db`;
      if (!seenUrls.has(u)) {
        seenUrls.add(u);
        candidateUrls.push({ url: u, fileName: fn });
      }
    }
  }

  const tempFileUri = `${FileSystem.cacheDirectory || FileSystem.documentDirectory}dl_${versionKey}_${Date.now()}.db`;

  for (const item of candidateUrls) {
    try {
      console.log(`[BibleDownloadService] Attempting DB download from ${item.url}`);
      const downloadResumable = FileSystem.createDownloadResumable(
        item.url,
        tempFileUri,
        {},
        (downloadProgress) => {
          const total = downloadProgress.totalBytesExpectedToWrite;
          const written = downloadProgress.totalBytesWritten;
          if (total > 0) {
            const pct = Math.min(50, Math.round(10 + (written / total) * 40));
            const mbWritten = (written / (1024 * 1024)).toFixed(1);
            const mbTotal = (total / (1024 * 1024)).toFixed(1);
            report('downloading', pct, `Downloading ${item.fileName} (${mbWritten}MB / ${mbTotal}MB)...`);
          }
        }
      );
      const res = await downloadResumable.downloadAsync();
      if (res && (res.status === 200 || res.status === 0)) {
        const info = await FileSystem.getInfoAsync(tempFileUri);
        if (info.exists && 'size' in info && (info.size || 0) > 30000) {
          return { tempFileUri, downloadedFileName: item.fileName };
        }
        console.warn(`[BibleDownloadService] Downloaded candidate from ${item.url} was too small:`, info);
      }
    } catch (dlErr) {
      console.warn(`[BibleDownloadService] Download from ${item.url} failed:`, dlErr);
    }
  }

  await FileSystem.deleteAsync(tempFileUri, { idempotent: true }).catch(() => {});
  throw new Error(`Failed to download database for ${candidateFileNames.join(', ')}`);
}

async function ensureVersionRecord(
  versionId: string,
  name: string,
  language: string
): Promise<void> {
  const db = getDatabase();
  const normVersion = versionId.toLowerCase().trim();
  const existing = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM bible_versions WHERE LOWER(id) = ?',
    [normVersion]
  );
  if (!existing) {
    await db.runAsync(
      `INSERT INTO bible_versions (id, name, language, is_downloaded, download_date, total_size_mb) VALUES (?, ?, ?, 0, datetime('now'), 0)`,
      [normVersion, name, language]
    );
  }
}

/**
 * Installs an English Romanized edition by transliterating either the already-downloaded
 * local base translation or a freshly downloaded base SQLite database.
 */
async function installRomanizedEdition(
  spec: RomanizedSpec,
  report: (stage: DownloadProgress['stage'], percent: number, message: string) => void
): Promise<boolean> {
  const normVersion = spec.id.toLowerCase().trim();
  const baseNorm = spec.baseVersionId.toLowerCase().trim();
  const db = getDatabase();

  let tempFileUri: string | null = null;
  let attached = false;

  try {
    const localCountRow = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM verses WHERE LOWER(version_id) = ?',
      [baseNorm]
    );
    const hasLocalBase = (localCountRow?.count ?? 0) > 0;

    let srcBooks: Array<{
      book_number: number;
      name: string;
      abbreviation: string;
      testament: string;
      total_chapters: number;
    }> = [];
    let srcVerses: Array<{
      book_number: number;
      chapter: number;
      verse_number: number;
      text: string;
    }> = [];

    if (hasLocalBase) {
      report('parsing', 25, `Reading offline ${spec.sourceLanguageName} source text...`);
      srcBooks = await db.getAllAsync<any>(
        'SELECT book_number, name, abbreviation, testament, total_chapters FROM books WHERE LOWER(version_id) = ? ORDER BY book_number',
        [baseNorm]
      );
      srcVerses = await db.getAllAsync<any>(
        'SELECT book_number, chapter, verse_number, text FROM verses WHERE LOWER(version_id) = ? ORDER BY book_number, chapter, verse_number',
        [baseNorm]
      );
    } else {
      const candidates = [spec.baseVersionId, getAi2thDbFileName(baseNorm), baseNorm].filter(
        (v, i, arr): v is string => !!v && arr.indexOf(v) === i
      );
      const dl = await downloadRemoteDbToTemp(normVersion, candidates, report);
      tempFileUri = dl.tempFileUri;
      report('parsing', 52, `Preparing ${spec.sourceLanguageName} text for Romanization...`);
      await withTempAttachLock(async () => {
        const cleanPath = decodeURI(tempFileUri!).replace(/^file:\/\//, '');
        await db.runAsync('ATTACH DATABASE ? AS temp_src', [cleanPath]);
        attached = true;
        try {
          srcBooks = await db.getAllAsync<any>(
            'SELECT book_number, name, abbreviation, testament, total_chapters FROM temp_src.books ORDER BY book_number'
          );
          srcVerses = await db.getAllAsync<any>(
            'SELECT book_number, chapter, verse_number, text FROM temp_src.verses ORDER BY book_number, chapter, verse_number'
          );
        } finally {
          attached = false;
          await db.runAsync('DETACH DATABASE temp_src').catch(() => {});
        }
      });
    }

    if (srcVerses.length === 0) {
      throw new Error(`No source verses found in ${spec.baseVersionId} to Romanize.`);
    }

    await ensureVersionRecord(normVersion, spec.name, 'rom');
    report('parsing', 60, `Transliterating ${srcVerses.length.toLocaleString()} verses to English letters...`);

    const canonicalByNum = new Map(CANONICAL_BOOKS.map((b) => [b.bookNumber, b]));
    const romanBooks = srcBooks.map((b) => {
      const canonical = canonicalByNum.get(b.book_number);
      const romName = romanizeText(b.name);
      return {
        bookNumber: b.book_number,
        name: romName || canonical?.name || `Book ${b.book_number}`,
        abbreviation: canonical?.abbreviation || romanizeText(b.abbreviation) || `Bk${b.book_number}`,
        testament: b.testament === 'NT' || b.book_number >= 40 ? 'NT' : 'OT',
        totalChapters: b.total_chapters || canonical?.totalChapters || 1,
      };
    });

    const romanVerses: Array<{ bookNumber: number; chapter: number; verseNumber: number; text: string }> = [];
    for (let i = 0; i < srcVerses.length; i++) {
      const v = srcVerses[i];
      romanVerses.push({
        bookNumber: v.book_number,
        chapter: v.chapter,
        verseNumber: v.verse_number,
        text: romanizeText(v.text),
      });
      // Yield periodically so animations and user taps stay responsive while transliterating ~31k verses
      if (i > 0 && i % 1500 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    const expectedDistinct = countDistinctVerses(romanVerses);
    report('importing', 72, 'Saving Romanized Bible & search index...');

    const BATCH_SIZE = 150; // 150 * 5 = 750 params (< SQLite 999 limit on older Android)
    const totalBatches = Math.ceil(romanVerses.length / BATCH_SIZE);

    await runWriteTransaction(async (txDb) => {
      await txDb.runAsync('DELETE FROM verses WHERE LOWER(version_id) = ?', [normVersion]);
      await txDb.runAsync('DELETE FROM books WHERE LOWER(version_id) = ?', [normVersion]);

      for (const b of romanBooks) {
        await txDb.runAsync(
          'INSERT OR REPLACE INTO books (version_id, book_number, name, abbreviation, testament, total_chapters) VALUES (?, ?, ?, ?, ?, ?)',
          [normVersion, b.bookNumber, b.name, b.abbreviation, b.testament, b.totalChapters]
        );
      }

      for (let i = 0; i < totalBatches; i++) {
        const chunk = romanVerses.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
        const placeholders = chunk.map(() => '(?, ?, ?, ?, ?)').join(', ');
        const params: (string | number)[] = [];
        for (const v of chunk) {
          params.push(normVersion, v.bookNumber, v.chapter, v.verseNumber, v.text);
        }
        await txDb.runAsync(
          `INSERT OR REPLACE INTO verses (version_id, book_number, chapter, verse_number, text) VALUES ${placeholders}`,
          params
        );
        if (i % 20 === 0 || i === totalBatches - 1) {
          const pct = Math.min(94, Math.round(72 + (i / totalBatches) * 22));
          report('importing', pct, `Indexed ${Math.min((i + 1) * BATCH_SIZE, romanVerses.length)} of ${romanVerses.length} verses...`);
        }
      }

      const importedRow = await db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) as count FROM verses WHERE LOWER(version_id) = ?',
        [normVersion]
      );
      assertVerseCount(normVersion, expectedDistinct, importedRow?.count ?? 0);
    });

    report('indexing', 96, 'Finalizing offline availability...');
    const approxSizeMb = parseFloat((expectedDistinct * 0.00018).toFixed(1)) || spec.estimatedSizeMb;
    await db.runAsync(
      `UPDATE bible_versions SET is_downloaded = 1, language = 'rom', download_date = datetime('now'), total_size_mb = ? WHERE LOWER(id) = ?`,
      [approxSizeMb, normVersion]
    );

    report('completed', 100, `${spec.name} is ready offline!`);
    return true;
  } finally {
    if (attached) {
      await db.execAsync('DETACH DATABASE temp_src;').catch(() => {});
    }
    if (tempFileUri) {
      await FileSystem.deleteAsync(tempFileUri, { idempotent: true }).catch(() => {});
    }
  }
}

/**
 * Ultra-fast SQLite database download and ATTACH import.
 * Supports multi-repo endpoints under AI2TH for 4,170+ language portions and 800+ complete Bibles.
 * Transfers all ~31,000 verses directly in SQLite engine in under 500ms.
 */
async function downloadViaDatabaseAttach(
  versionId: string,
  candidateFileNames: string[],
  report: (stage: DownloadProgress['stage'], percent: number, message: string) => void,
  catalogLang: string = 'en'
): Promise<boolean> {
  const normVersion = versionId.toLowerCase().trim();
  const db = getDatabase();

  const { tempFileUri, downloadedFileName } = await downloadRemoteDbToTemp(normVersion, candidateFileNames, report);

  report('importing', 60, `Attaching ${downloadedFileName} database and importing verses...`);

  const cleanPath = decodeURI(tempFileUri).replace(/^file:\/\//, '');

  try {
    await withTempAttachLock(async () => {
      // Bind the path instead of interpolating it into SQL (it contains the version id)
      await db.runAsync('ATTACH DATABASE ? AS temp_src', [cleanPath]);
      try {
        // Verify source database actually contains verses before importing
        const srcVerseCheck = await db.getFirstAsync<{ count: number }>(
          'SELECT COUNT(*) as count FROM temp_src.verses;'
        ).catch(() => null);

        if (!srcVerseCheck || srcVerseCheck.count === 0) {
          throw new Error(`The remote translation file for ${normVersion} contains 0 scripture verses.`);
        }

        // Ensure version record exists before inserting books and verses to satisfy foreign keys
        await ensureVersionRecord(normVersion, downloadedFileName, catalogLang);

        await runWriteTransaction(async (txDb) => {
          // Remove any previous partial data
          await txDb.runAsync('DELETE FROM verses WHERE LOWER(version_id) = ?', [normVersion]);
          await txDb.runAsync('DELETE FROM books WHERE LOWER(version_id) = ?', [normVersion]);

          // Copy books
          await txDb.runAsync(
            `INSERT OR REPLACE INTO books (version_id, book_number, name, abbreviation, testament, total_chapters)
             SELECT ?, book_number, name, abbreviation, testament, total_chapters FROM temp_src.books`,
            [normVersion]
          );

          // Copy verses
          await txDb.runAsync(
            `INSERT OR REPLACE INTO verses (version_id, book_number, chapter, verse_number, text)
             SELECT ?, book_number, chapter, verse_number, text FROM temp_src.verses`,
            [normVersion]
          );

          // Every distinct source verse must have arrived; throwing rolls back
          const expectedRow = await txDb.getFirstAsync<{ count: number }>(
            `SELECT COUNT(*) as count FROM (SELECT DISTINCT book_number, chapter, verse_number FROM temp_src.verses)`
          );
          const importedRow = await txDb.getFirstAsync<{ count: number }>(
            'SELECT COUNT(*) as count FROM verses WHERE LOWER(version_id) = ?',
            [normVersion]
          );
          assertVerseCount(normVersion, expectedRow?.count ?? 0, importedRow?.count ?? 0);
        });
      } finally {
        await db.runAsync('DETACH DATABASE temp_src').catch(() => {});
      }
    });

    report('indexing', 90, 'Finalizing search index and offline status...');

    const verseCountRow = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM verses WHERE LOWER(version_id) = ?',
      [normVersion]
    );
    const totalVerses = verseCountRow?.count ?? 0;
    const approxSizeMb = parseFloat((totalVerses * 0.00015).toFixed(1)) || 4.5;

    await db.runAsync(
      `UPDATE bible_versions SET is_downloaded = 1, download_date = datetime('now'), total_size_mb = ? WHERE LOWER(id) = ?`,
      [approxSizeMb, normVersion]
    );

    report('completed', 100, `${downloadedFileName} is ready for offline reading!`);
    return true;
  } finally {
    try {
      await db.execAsync('DETACH DATABASE temp_src;');
    } catch (e) {
      console.warn('[BibleDownloadService] Detach error:', e);
    }
    try {
      await FileSystem.deleteAsync(tempFileUri, { idempotent: true });
    } catch (e) {
      console.warn('[BibleDownloadService] Temp file delete error:', e);
    }
  }
}

/**
 * Fallback JSON dataset parser and batch chunk importer.
 */
async function downloadViaJson(
  versionId: string,
  report: (stage: DownloadProgress['stage'], percent: number, message: string) => void
): Promise<boolean> {
  const normVersion = versionId.toLowerCase().trim();
  const db = getDatabase();

  report('downloading', 5, 'Connecting to Scripture repository...');

  const resolved = resolveDownloadUrl(normVersion);
  if (!resolved) {
    throw new Error(`Translation "${versionId}" is not available in the public domain JSON dataset.`);
  }
  const { url } = resolved;
  console.log(`[BibleDownloadService] Downloading ${normVersion} JSON from ${url}`);

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to download Bible dataset (HTTP ${response.status})`);
  }

  report('downloading', 35, 'Downloaded Scripture data, reading payload...');
  const data = await response.json();

  if (!data || !Array.isArray(data.books)) {
    throw new Error('Invalid Bible JSON format: books array missing');
  }

  report('parsing', 45, `Found ${data.books.length} books. Validating chapters and verses...`);

  const existingVersion = await db.getFirstAsync<{ id: string }>(
    'SELECT id FROM bible_versions WHERE LOWER(id) = ?',
    [normVersion]
  );

  const versionName = data.translation || normVersion.toUpperCase();
  if (!existingVersion) {
    await db.runAsync(
      'INSERT INTO bible_versions (id, name, language, is_downloaded, download_date, total_size_mb) VALUES (?, ?, ?, ?, datetime("now"), ?)',
      [normVersion, versionName, 'en', 0, 5.0]
    );
  }

  const verseBatch: Array<{ bookNumber: number; chapter: number; verseNumber: number; text: string }> = [];

  let bookIndex = 0;
  for (const rawBook of data.books) {
    bookIndex++;
    const normBookName = (rawBook.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const matchedCanonical = BOOK_NORM_MAP.get(normBookName) || CANONICAL_BOOKS[bookIndex - 1];

    if (!matchedCanonical) continue;
    const bNum = matchedCanonical.bookNumber;

    if (Array.isArray(rawBook.chapters)) {
      for (const rawChapter of rawBook.chapters) {
        const chapNum = Number(rawChapter.chapter) || 1;
        if (Array.isArray(rawChapter.verses)) {
          for (const rawVerse of rawChapter.verses) {
            const vNum = Number(rawVerse.verse) || 1;
            const text = (rawVerse.text || '').trim();
            if (text) {
              verseBatch.push({
                bookNumber: bNum,
                chapter: chapNum,
                verseNumber: vNum,
                text,
              });
            }
          }
        }
      }
    }
  }

  const totalVerses = verseBatch.length;
  console.log(`[BibleDownloadService] Parsed ${totalVerses} verses for ${versionId}. Writing in chunks...`);

  const expectedVerses = countDistinctVerses(verseBatch);
  if (expectedVerses === 0) {
    throw new Error(`The ${versionId} dataset contains no verses.`);
  }

  // One serialized transaction + 150-row multi-value inserts (avoids 31k roundtrips)
  const CHUNK_SIZE = 150;
  const totalChunks = Math.ceil(totalVerses / CHUNK_SIZE);

  report('importing', 65, 'Importing verses into SQLite database...');
  await runWriteTransaction(async (txDb) => {
    await txDb.runAsync('DELETE FROM verses WHERE LOWER(version_id) = ?', [normVersion]);
    await txDb.runAsync('DELETE FROM books WHERE LOWER(version_id) = ?', [normVersion]);

    for (const cb of CANONICAL_BOOKS) {
      await txDb.runAsync(
        'INSERT OR REPLACE INTO books (version_id, book_number, name, abbreviation, testament, total_chapters) VALUES (?, ?, ?, ?, ?, ?)',
        [normVersion, cb.bookNumber, cb.name, cb.abbreviation, cb.testament, cb.totalChapters]
      );
    }

    for (let c = 0; c < totalChunks; c++) {
      const chunk = verseBatch.slice(c * CHUNK_SIZE, (c + 1) * CHUNK_SIZE);
      const placeholders = chunk.map(() => '(?, ?, ?, ?, ?)').join(', ');
      const params: (string | number)[] = [];
      for (const v of chunk) {
        params.push(normVersion, v.bookNumber, v.chapter, v.verseNumber, v.text);
      }
      await txDb.runAsync(
        `INSERT OR REPLACE INTO verses (version_id, book_number, chapter, verse_number, text) VALUES ${placeholders}`,
        params
      );

      if (c % 20 === 0 || c === totalChunks - 1) {
        const currentPercent = Math.round(65 + (c / totalChunks) * 30);
        report(
          'importing',
          currentPercent,
          `Imported ${Math.min((c + 1) * CHUNK_SIZE, totalVerses)} of ${totalVerses} verses (${currentPercent}%)...`
        );
      }
    }

    // Throwing here rolls the whole import back
    const importedRow = await txDb.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) as count FROM verses WHERE LOWER(version_id) = ?',
      [normVersion]
    );
    assertVerseCount(normVersion, expectedVerses, importedRow?.count ?? 0);
  });

  report('indexing', 97, 'Finalizing search index and offline status...');
  const approxSizeMb = parseFloat((expectedVerses * 0.00015).toFixed(1)) || 4.5;

  await db.runAsync(
    'UPDATE bible_versions SET is_downloaded = 1, download_date = datetime("now"), total_size_mb = ? WHERE LOWER(id) = ?',
    [approxSizeMb, normVersion]
  );

  report('completed', 100, `${versionName} is ready for offline reading!`);
  return true;
}

export async function downloadBibleVersion(
  versionId: string,
  onProgress?: ProgressCallback
): Promise<{ success: boolean; error?: string }> {
  const normVersion = (versionId || '').toLowerCase().trim();

  const report = (stage: DownloadProgress['stage'], percent: number, message: string) => {
    const item: DownloadProgress = { versionId: normVersion, stage, percent, message };
    notifyProgress(item);
    onProgress?.(item);
  };

  try {
    // Handle virtual English Romanized editions directly
    const romSpec = ROMANIZED_SPEC_MAP.get(normVersion);
    if (romSpec) {
      await installRomanizedEdition(romSpec, report);
      clearChapterCache();
      return { success: true };
    }

    const catalogItem = GLOBAL_BIBLE_VERSIONS.find(
      (v) => v.id.toLowerCase() === normVersion || v.abbreviation.toLowerCase() === normVersion
    );

    const candidates: string[] = [];
    const addCandidate = (c?: string | null) => {
      if (c && !candidates.includes(c)) candidates.push(c);
    };

    // Prioritize explicit BASE_AI2TH_DB_VERSIONS overrides (e.g. ja1955 -> JapKougo Full OT+NT)
    addCandidate(BASE_AI2TH_DB_VERSIONS[normVersion]);

    if (catalogItem) {
      addCandidate(catalogItem.id);
      addCandidate(getAi2thDbFileName(catalogItem.id));
      addCandidate(getAi2thDbFileName(catalogItem.id.toLowerCase()));
      addCandidate(catalogItem.abbreviation);
      addCandidate(getAi2thDbFileName(catalogItem.abbreviation));
      addCandidate(getAi2thDbFileName(catalogItem.abbreviation.toLowerCase()));
      if (catalogItem.language && catalogItem.language !== 'rom') {
        addCandidate(catalogItem.language);
        addCandidate(catalogItem.language.toLowerCase());
      }
    }
    const ai2thMapped = getAi2thDbFileName(normVersion);
    addCandidate(ai2thMapped);
    addCandidate(versionId);
    addCandidate(normVersion);
    addCandidate(normVersion.toLowerCase());
    addCandidate(normVersion.toUpperCase());

    if (candidates.length > 0) {
      try {
        console.log(`[BibleDownloadService] Attempting ultra-fast SQLite ATTACH path for candidates:`, candidates);
        await downloadViaDatabaseAttach(normVersion, candidates, report, catalogItem?.language || 'en');
        clearChapterCache();
        return { success: true };
      } catch (attachErr) {
        console.warn(`[BibleDownloadService] Fast ATTACH failed for candidates, falling back to JSON:`, attachErr);
      }
    }

    // Fallback: JSON parser
    await downloadViaJson(normVersion, report);
    clearChapterCache();
    return { success: true };
  } catch (error: any) {
    console.error(`[BibleDownloadService] Failed to download version ${normVersion}:`, error);
    report('error', 0, error.message || 'Download failed');
    return { success: false, error: error.message || 'Unknown error' };
  }
}

export async function deleteBibleVersion(versionId: string): Promise<boolean> {
  const normVersion = (versionId || '').toLowerCase().trim();
  if (normVersion === 'kjv') {
    return false;
  }

  try {
    await runWriteTransaction(async (txDb) => {
      await txDb.runAsync('DELETE FROM verses WHERE LOWER(version_id) = ?', [normVersion]);
      await txDb.runAsync('DELETE FROM books WHERE LOWER(version_id) = ?', [normVersion]);
      await txDb.runAsync(
        'UPDATE bible_versions SET is_downloaded = 0, download_date = NULL WHERE LOWER(id) = ?',
        [normVersion]
      );
    });
    clearChapterCache();
    return true;
  } catch (e) {
    console.error(`[BibleDownloadService] Failed to delete version ${normVersion}:`, e);
    return false;
  }
}
