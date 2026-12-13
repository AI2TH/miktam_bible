import { test } from 'node:test';
import assert from 'node:assert/strict';
import { romanizeText, hasNonLatinScript } from '../romanizer.ts';

test('Tamil Genesis 1:1 converts into readable Tanglish', () => {
  const tamil = 'ஆதியிலே தேவன் வானத்தையும் பூமியையும் சிருஷ்டித்தார்.';
  const res = romanizeText(tamil);
  assert.match(res, /^Aadhiyilae/i);
  assert.match(res, /Thaevan|Dhaevan/i);
  assert.match(res, /Vaanaththaiyum/i);
  assert.match(res, /Poomiyaiyum/i);
  assert.equal(hasNonLatinScript(tamil), true);
  assert.equal(hasNonLatinScript(res), false);
});

test('Hindi Genesis 1:1 converts into readable Hinglish with final schwa deletion', () => {
  const hindi = 'आदि में परमेश्वर ने आकाश और पृथ्वी की सृष्टि की।';
  const res = romanizeText(hindi);
  assert.match(res, /^Aadi/i);
  assert.match(res, /Parameshwar|Paramashwar/i);
  assert.match(res, /Aakaash/i);
  assert.equal(hasNonLatinScript(res), false);
});

test('Korean Hangul converts via Revised Romanization', () => {
  const korean = '태초에 하나님이 천지를 창조하시니라';
  const res = romanizeText(korean);
  assert.match(res, /taechoe/i);
  assert.match(res, /hananimi/i);
  assert.equal(hasNonLatinScript(res), false);
});

test('Greek and Hebrew convert into readable Latin transliteration', () => {
  assert.match(romanizeText('Ἐν ἀρχῇ ἦν ὁ λόγος'), /en arche en ho logos/i);
  assert.match(romanizeText('בְּרֵאשִׁית בָּרָא אֱלֹהִים'), /bereshit bara elohim/i);
});

test('Japanese Hiragana and Katakana convert to Hepburn Romaji', () => {
  assert.equal(romanizeText('イエス・キリスト'), 'Iesu kirisuto');
  assert.equal(romanizeText('かみはあいなり'), 'Kamihaainari');
});

test('Cyrillic converts to readable Russian Romanization', () => {
  const res = romanizeText('В начале сотворил Бог небо и землю.');
  assert.match(res, /V nachale sotvoril Bog nebo i zemlyu/i);
});

test('Plain English text passes through unchanged', () => {
  const kjv = 'In the beginning God created the heaven and the earth.';
  assert.equal(hasNonLatinScript(kjv), false);
  assert.equal(romanizeText(kjv), kjv);
});
