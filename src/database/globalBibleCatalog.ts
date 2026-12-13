/**
 * Global Bible Catalog for Miktam Bible
 * 
 * Sourced from AI2TH database repositories and normalized so split ISO codes
 * (e.g. `jap`/`jpn`, `fre`/`fra`, `ger`/`deu`) share canonical language buckets,
 * full OT+NT editions surface first, and downloadable English Romanized editions
 * are included alongside native-script Bibles.
 */

import {
  REMOTE_BIBLE_LANGUAGES,
  REMOTE_BIBLE_VERSIONS,
} from './remoteBibleCatalog';
import { buildNormalizedCatalog } from './catalogNormalization';

export interface GlobalLanguage {
  code: string;
  name: string;
  localName: string;
  versionCount: number;
}

export interface GlobalVersionCatalogItem {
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

const normalizedCatalog = buildNormalizedCatalog(
  REMOTE_BIBLE_VERSIONS,
  REMOTE_BIBLE_LANGUAGES
);

export const GLOBAL_LANGUAGES: GlobalLanguage[] = normalizedCatalog.languages;

export const GLOBAL_BIBLE_VERSIONS: GlobalVersionCatalogItem[] = normalizedCatalog.versions;
