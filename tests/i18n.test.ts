// 多言語の辞書と補間のテスト（`bun run test`）
import assert from 'node:assert/strict';
import { DICTS, interpolate, LANGS, resolveLang, translate } from '../src/i18n/core.ts';
import { en } from '../src/i18n/en.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('全言語の辞書が同じキーを持つ（多すぎ・足りないが無い）', () => {
  const keys = Object.keys(en).sort();
  for (const l of LANGS) assert.deepEqual(Object.keys(DICTS[l]).sort(), keys, `${l} のキーが en と違います`);
});

test('全言語で空の訳が無く、補間の名前が en と同じ', () => {
  for (const l of LANGS) {
    for (const [k, v] of Object.entries(DICTS[l])) {
      assert.ok(v.trim().length > 0, `${l} ${k} が空です`);
      assert.deepEqual(placeholders(v), placeholders(en[k as keyof typeof en]), `${l} ${k} の {…} が en と違います`);
    }
  }
});

test('interpolate / translate', () => {
  assert.equal(interpolate('{n} selected', { n: 3 }), '3 selected');
  assert.equal(interpolate('A {x} B {y}', { x: 1 }), 'A 1 B {y}');
  assert.equal(translate('ja', 'ctx.selected', { n: 2 }), '2 件を選択中');
  assert.equal(translate('en', 'undo.done', { label: 'Move' }), 'Undone: Move');
  assert.equal(translate('ko', 'drag.count', { n: 5 }), '5개');
});

test('resolveLang：Chrome の UI 言語から辞書を選ぶ', () => {
  assert.equal(resolveLang('ja'), 'ja');
  assert.equal(resolveLang('ja-JP'), 'ja');
  assert.equal(resolveLang('zh-CN'), 'zh_CN');
  assert.equal(resolveLang('zh'), 'zh_CN');
  assert.equal(resolveLang('zh-SG'), 'zh_CN');
  assert.equal(resolveLang('zh-TW'), 'zh_TW');
  assert.equal(resolveLang('zh-HK'), 'zh_TW');
  assert.equal(resolveLang('zh_TW'), 'zh_TW');
  assert.equal(resolveLang('ko-KR'), 'ko');
  assert.equal(resolveLang('en-GB'), 'en');
  assert.equal(resolveLang('fr'), 'en');
  assert.equal(resolveLang(''), 'en');
  assert.equal(resolveLang(undefined), 'en');
});

console.log(`\n${passed} tests passed`);
