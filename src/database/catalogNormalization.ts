/**
 * Normalizes the raw AI2TH catalog so split ISO codes (e.g. `jap` vs `jpn`,
 * `fre` vs `fra`, `ger` vs `deu`, `chi` vs `cmn`) appear under their real language
 * names with full OT+NT editions first, and adds downloadable English Romanized
 * editions for major non-Latin Bible translations.
 *
 * Pure TypeScript (no Expo/SQLite imports) so it can be unit tested.
 */

export interface CatalogLanguage {
  code: string;
  name: string;
  localName: string;
  versionCount: number;
}

export interface CatalogVersionItem {
  id: string;
  abbreviation: string;
  name: string;
  language: string;
  languageName: string;
  isDownloaded: boolean;
  totalSizeMb: number;
  hasAudio: boolean;
  source?: string;
}

export interface RomanizedSpec {
  id: string;
  abbreviation: string;
  name: string;
  baseVersionId: string;
  sourceLanguageName: string;
  searchKeywords: string;
  estimatedSizeMb: number;
}

/**
 * Downloadable English-letter (Romanized / Phonetic) editions generated cleanly
 * from verified full OT+NT source databases.
 */
export const ROMANIZED_EDITIONS: RomanizedSpec[] = [
  {
    id: 'tam-rom',
    abbreviation: 'TAM-ROM',
    name: 'Tamil Bible — English Romanized (Tanglish · Full OT+NT)',
    baseVersionId: 'tam2017',
    sourceLanguageName: 'Tamil',
    searchKeywords: 'tamil romanized tanglish english',
    estimatedSizeMb: 10.5,
  },
  {
    id: 'hin-rom',
    abbreviation: 'HIN-ROM',
    name: 'Hindi Bible — English Romanized (Hinglish · Full OT+NT)',
    baseVersionId: 'hin2017',
    sourceLanguageName: 'Hindi',
    searchKeywords: 'hindi romanized hinglish english',
    estimatedSizeMb: 9.2,
  },
  {
    id: 'tel-rom',
    abbreviation: 'TEL-ROM',
    name: 'Telugu Bible — English Romanized (Full OT+NT)',
    baseVersionId: 'tel2017',
    sourceLanguageName: 'Telugu',
    searchKeywords: 'telugu romanized english',
    estimatedSizeMb: 9.5,
  },
  {
    id: 'mal-rom',
    abbreviation: 'MAL-ROM',
    name: 'Malayalam Bible — English Romanized (Manglish · Full OT+NT)',
    baseVersionId: 'mal',
    sourceLanguageName: 'Malayalam',
    searchKeywords: 'malayalam romanized manglish english',
    estimatedSizeMb: 10.0,
  },
  {
    id: 'kan-rom',
    abbreviation: 'KAN-ROM',
    name: 'Kannada Bible — English Romanized (Kanglish · Full OT+NT)',
    baseVersionId: 'kan2017',
    sourceLanguageName: 'Kannada',
    searchKeywords: 'kannada romanized kanglish english',
    estimatedSizeMb: 9.5,
  },
  {
    id: 'ben-rom',
    abbreviation: 'BEN-ROM',
    name: 'Bengali Bible — English Romanized (Full OT+NT)',
    baseVersionId: 'benirv',
    sourceLanguageName: 'Bengali',
    searchKeywords: 'bengali bangla romanized english',
    estimatedSizeMb: 9.5,
  },
  {
    id: 'mar-rom',
    abbreviation: 'MAR-ROM',
    name: 'Marathi Bible — English Romanized (Full OT+NT)',
    baseVersionId: 'marc',
    sourceLanguageName: 'Marathi',
    searchKeywords: 'marathi romanized english',
    estimatedSizeMb: 9.8,
  },
  {
    id: 'guj-rom',
    abbreviation: 'GUJ-ROM',
    name: 'Gujarati Bible — English Romanized (Full OT+NT)',
    baseVersionId: 'guj2017',
    sourceLanguageName: 'Gujarati',
    searchKeywords: 'gujarati romanized english',
    estimatedSizeMb: 9.5,
  },
  {
    id: 'pan-rom',
    abbreviation: 'PAN-ROM',
    name: 'Punjabi Bible — English Romanized (Full OT+NT)',
    baseVersionId: 'pan',
    sourceLanguageName: 'Punjabi',
    searchKeywords: 'punjabi panjabi romanized english',
    estimatedSizeMb: 9.5,
  },
  {
    id: 'kor-rom',
    abbreviation: 'KOR-ROM',
    name: 'Korean Bible (KRV) — English Romanized (Full OT+NT)',
    baseVersionId: 'KorRV',
    sourceLanguageName: 'Korean',
    searchKeywords: 'korean romanized hangul english',
    estimatedSizeMb: 8.5,
  },
  {
    id: 'rus-rom',
    abbreviation: 'RUS-ROM',
    name: 'Russian Synodal — English Romanized (Full OT+NT)',
    baseVersionId: 'RusSynodal',
    sourceLanguageName: 'Russian',
    searchKeywords: 'russian romanized cyrillic english',
    estimatedSizeMb: 9.5,
  },
  {
    id: 'arb-rom',
    abbreviation: 'ARB-ROM',
    name: 'Arabic Van Dyck — English Romanized (Full OT+NT)',
    baseVersionId: 'arb-vd',
    sourceLanguageName: 'Arabic',
    searchKeywords: 'arabic romanized arabizi english',
    estimatedSizeMb: 7.5,
  },
  {
    id: 'gre-rom',
    abbreviation: 'GRE-ROM',
    name: 'Greek Vamvas — English Romanized (Full OT+NT)',
    baseVersionId: 'GreVamvas',
    sourceLanguageName: 'Greek',
    searchKeywords: 'greek romanized english',
    estimatedSizeMb: 10.0,
  },
  {
    id: 'heb-rom',
    abbreviation: 'HEB-ROM',
    name: 'Hebrew Modern — English Romanized (Full OT+NT)',
    baseVersionId: 'HebModern',
    sourceLanguageName: 'Hebrew',
    searchKeywords: 'hebrew romanized english',
    estimatedSizeMb: 7.0,
  },
];

export const ROMANIZED_SPEC_MAP = new Map<string, RomanizedSpec>(
  ROMANIZED_EDITIONS.map((item) => [item.id.toLowerCase(), item])
);

const SPLIT_LANG_REMAP: Record<string, { code: string; name: string }> = {
  jap: { code: 'jpn', name: 'Japanese' },
  jpn: { code: 'jpn', name: 'Japanese' },
  fre: { code: 'fra', name: 'French' },
  fra: { code: 'fra', name: 'French' },
  ger: { code: 'deu', name: 'German' },
  deu: { code: 'deu', name: 'German' },
  chi: { code: 'cmn', name: 'Chinese (Mandarin)' },
  dut: { code: 'nld', name: 'Dutch' },
  nld: { code: 'nld', name: 'Dutch' },
  cze: { code: 'ces', name: 'Czech' },
  ces: { code: 'ces', name: 'Czech' },
  bur: { code: 'mya', name: 'Burmese' },
  mya: { code: 'mya', name: 'Burmese' },
  alb: { code: 'sqi', name: 'Albanian' },
  arm: { code: 'hye', name: 'Armenian' },
  gre: { code: 'ell', name: 'Greek' },
  byz: { code: 'ell', name: 'Greek' },
  tr: { code: 'ell', name: 'Greek' },
  slo: { code: 'slv', name: 'Slovenian' },
  tag: { code: 'tgl', name: 'Tagalog' },
  tgl: { code: 'tgl', name: 'Tagalog' },
  kor: { code: 'kor', name: 'Korean' },
  mal: { code: 'mal', name: 'Malayalam' },
  heb: { code: 'heb', name: 'Hebrew' },
  wlc: { code: 'heb', name: 'Hebrew' },
  rus: { code: 'rus', name: 'Russian' },
  por: { code: 'por', name: 'Portuguese' },
  spa: { code: 'spa', name: 'Spanish' },
  pol: { code: 'pol', name: 'Polish' },
  ukr: { code: 'ukr', name: 'Ukrainian' },
  vie: { code: 'vie', name: 'Vietnamese' },
  swe: { code: 'swe', name: 'Swedish' },
  fin: { code: 'fin', name: 'Finnish' },
  nor: { code: 'nob', name: 'Norwegian' },
  hun: { code: 'hun', name: 'Hungarian' },
  esp: { code: 'epo', name: 'Esperanto' },
  cro: { code: 'hrv', name: 'Croatian' },
  srk: { code: 'srp', name: 'Serbian' },
  csl: { code: 'chu', name: 'Church Slavonic' },
  vul: { code: 'lat', name: 'Latin' },
  lat: { code: 'lat', name: 'Latin' },
  urd_rom: { code: 'rom', name: 'English Romanized' },
};

const VERSION_METADATA_OVERRIDES: Record<
  string,
  Partial<Pick<CatalogVersionItem, 'name' | 'language' | 'languageName' | 'totalSizeMb'>>
> = {
  japkougo: {
    name: 'Japanese Colloquial 1955 (Kougo-yaku · Full OT+NT)',
    language: 'jpn',
    languageName: 'Japanese',
    totalSizeMb: 10.9,
  },
  japbungo: {
    name: 'Japanese Literary (Bungo-yaku · Full OT+NT)',
    language: 'jpn',
    languageName: 'Japanese',
    totalSizeMb: 10.4,
  },
  japdenmo: {
    name: 'Japanese New Testament (Denmo · NT Only)',
    language: 'jpn',
    languageName: 'Japanese',
    totalSizeMb: 1.9,
  },
  ja1955: {
    name: 'Colloquial Japanese (1955 · Full OT+NT)',
    language: 'jpn',
    languageName: 'Japanese',
    totalSizeMb: 10.9,
  },
  jcv: {
    name: 'Japanese Colloquial Version (Full OT+NT)',
    language: 'jpn',
    languageName: 'Japanese',
    totalSizeMb: 10.9,
  },
  jc: {
    name: 'The Bible, Colloquial Japanese (Full OT+NT)',
    language: 'jpn',
    languageName: 'Japanese',
    totalSizeMb: 10.9,
  },
  jpn1965: {
    name: '日本語 新改訳 1965 (New Testament Only)',
    language: 'jpn',
    languageName: 'Japanese',
  },
  jpn: {
    name: '日本語 (New Testament Only)',
    language: 'jpn',
    languageName: 'Japanese',
  },
  korrv: {
    name: 'Korean Revised Version (KRV · Full OT+NT)',
    language: 'kor',
    languageName: 'Korean',
    totalSizeMb: 8.7,
  },
  korhkjv: {
    name: 'Korean KJV (Full OT+NT)',
    language: 'kor',
    languageName: 'Korean',
    totalSizeMb: 10.2,
  },
  polgdanska: {
    name: 'Biblia Gdańska (Polish · Full OT+NT)',
    language: 'pol',
    languageName: 'Polish',
    totalSizeMb: 8.5,
  },
  polugdanska: {
    name: 'Uwspółcześniona Biblia Gdańska (Polish · Full OT+NT)',
    language: 'pol',
    languageName: 'Polish',
    totalSizeMb: 8.5,
  },
  porblivre: {
    name: 'Bíblia Livre (Portuguese · Full OT+NT)',
    language: 'por',
    languageName: 'Portuguese',
    totalSizeMb: 8.5,
  },
  porblivretr: {
    name: 'Bíblia Livre TR (Portuguese · Full OT+NT)',
    language: 'por',
    languageName: 'Portuguese',
    totalSizeMb: 8.5,
  },
  pornva: {
    name: 'Portuguese NVA (Full OT+NT)',
    language: 'por',
    languageName: 'Portuguese',
    totalSizeMb: 8.5,
  },
  ukrogienko: {
    name: 'Ukrainian Ogienko Bible (Full OT+NT)',
    language: 'ukr',
    languageName: 'Ukrainian',
    totalSizeMb: 10.0,
  },
  urdgvr: {
    name: 'Urdu Geo Version — English Romanized (Urdu Roman · Full OT+NT)',
    language: 'rom',
    languageName: 'English Romanized',
    totalSizeMb: 6.1,
  },
};

function priorityScore(v: CatalogVersionItem): number {
  const idLower = v.id.toLowerCase();
  if (idLower === 'kjv') return 0;
  if (idLower === 'japkougo' || idLower === 'japbungo') return 1;
  if (v.language === 'rom') return 2;
  if (v.totalSizeMb >= 6) return 3;
  return 4;
}

export function buildNormalizedCatalog(
  rawVersions: CatalogVersionItem[],
  rawLanguages: CatalogLanguage[]
): { versions: CatalogVersionItem[]; languages: CatalogLanguage[] } {
  const rawLangNameByCode = new Map<string, string>();
  const rawLangLocalByCode = new Map<string, string>();
  for (const l of rawLanguages) {
    rawLangNameByCode.set(l.code.toLowerCase(), l.name);
    if (l.localName) rawLangLocalByCode.set(l.code.toLowerCase(), l.localName);
  }

  const normalizedVersions: CatalogVersionItem[] = rawVersions.map((item) => {
    const idLower = item.id.toLowerCase();
    const override = VERSION_METADATA_OVERRIDES[idLower];
    const remap = SPLIT_LANG_REMAP[(override?.language ?? item.language).toLowerCase()];

    const language = override?.language ?? remap?.code ?? item.language.toLowerCase();
    const fallbackLangName = rawLangNameByCode.get(language) || item.languageName;
    const isCrypticUpper =
      !fallbackLangName ||
      (fallbackLangName === fallbackLangName.toUpperCase() && fallbackLangName.length <= 4);
    const languageName =
      override?.languageName ??
      remap?.name ??
      (isCrypticUpper ? language.toUpperCase() : fallbackLangName);

    return {
      ...item,
      ...(override ?? {}),
      language,
      languageName,
    };
  });

  // Append virtual English Romanized editions if not already present
  const existingIds = new Set(normalizedVersions.map((v) => v.id.toLowerCase()));
  for (const rom of ROMANIZED_EDITIONS) {
    if (existingIds.has(rom.id.toLowerCase())) continue;
    normalizedVersions.push({
      id: rom.id,
      abbreviation: rom.abbreviation,
      name: rom.name,
      language: 'rom',
      languageName: 'English Romanized',
      isDownloaded: false,
      totalSizeMb: rom.estimatedSizeMb,
      hasAudio: false,
      source: `romanized:${rom.baseVersionId}`,
    });
  }

  // Put KJV and full OT+NT versions ahead of NT-only clones
  normalizedVersions.sort((a, b) => {
    const pa = priorityScore(a);
    const pb = priorityScore(b);
    if (pa !== pb) return pa - pb;
    return a.name.localeCompare(b.name);
  });

  // Rebuild language directory & accurate counts
  const langMap = new Map<string, CatalogLanguage>();
  for (const v of normalizedVersions) {
    const key = v.language.toLowerCase();
    const existing = langMap.get(key);
    if (existing) {
      existing.versionCount++;
    } else {
      langMap.set(key, {
        code: key,
        name: v.languageName,
        localName: rawLangLocalByCode.get(key) || v.languageName,
        versionCount: 1,
      });
    }
  }

  const normalizedLanguages = Array.from(langMap.values()).sort((a, b) =>
    a.name.localeCompare(b.name)
  );

  return { versions: normalizedVersions, languages: normalizedLanguages };
}
