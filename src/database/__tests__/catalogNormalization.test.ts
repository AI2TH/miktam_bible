import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildNormalizedCatalog, ROMANIZED_EDITIONS } from '../catalogNormalization.ts';
import { REMOTE_BIBLE_LANGUAGES, REMOTE_BIBLE_VERSIONS } from '../remoteBibleCatalog.ts';

test('Japanese full OT+NT editions JapKougo and JapBungo unify under jpn (Japanese) ahead of NT-only clones', () => {
  const { versions, languages } = buildNormalizedCatalog(REMOTE_BIBLE_VERSIONS, REMOTE_BIBLE_LANGUAGES);
  const jpnVersions = versions.filter((v) => v.language === 'jpn');
  assert.ok(jpnVersions.some((v) => v.id === 'JapKougo' && v.languageName === 'Japanese'));
  assert.ok(jpnVersions.some((v) => v.id === 'JapBungo' && v.languageName === 'Japanese'));
  assert.equal(versions.some((v) => v.language === 'jap'), false, 'split jap bucket should be merged into jpn');

  const kougoIdx = jpnVersions.findIndex((v) => v.id === 'JapKougo');
  const ntIdx = jpnVersions.findIndex((v) => v.id === 'jpn1965');
  assert.ok(kougoIdx !== -1 && ntIdx !== -1 && kougoIdx < ntIdx, 'Full OT+NT JapKougo should appear before NT-only jpn1965');

  const jpnLang = languages.find((l) => l.code === 'jpn');
  assert.ok(jpnLang && jpnLang.versionCount === jpnVersions.length);
});

test('Romanized catalog editions are included and searchable under rom', () => {
  const { versions } = buildNormalizedCatalog(REMOTE_BIBLE_VERSIONS, REMOTE_BIBLE_LANGUAGES);
  const romVersions = versions.filter((v) => v.language === 'rom');
  assert.ok(romVersions.length >= ROMANIZED_EDITIONS.length + 1); // +1 for urdgvr
  assert.ok(romVersions.some((v) => v.id === 'tam-rom' && /Tanglish/i.test(v.name)));
  assert.ok(romVersions.some((v) => v.id === 'hin-rom' && /Hinglish/i.test(v.name)));
  assert.ok(romVersions.some((v) => v.id === 'urdgvr'));
});
