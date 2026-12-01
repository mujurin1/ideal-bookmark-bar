// 全データの書き出し / 読み込みの形式のテスト（`bun run test`）
import assert from 'node:assert/strict';
import {
  backupFileName,
  base64ToBytes,
  bytesToBase64,
  makeBackupFile,
  parseBackup,
  summarizeBackup,
  type BackupData,
} from '../src/lib/backupPure.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const sample: BackupData = {
  layout: { '10': { breaks: [{ anchor: '11', mode: 'grid', title: 'G' }], snapshot: ['11', '12'] } },
  decor: { '11': { bg: 'red' } },
  bg: { source: 'idb', position: 'bottom right', size: 'auto', repeat: 'no-repeat', rev: 1 },
  bgImage: { type: 'image/png', base64: bytesToBase64(new Uint8Array([137, 80, 78, 71, 0, 255])) },
  theme: { name: 'T', colors: { ntp_text: 'rgb(0, 0, 0)' }, hasAttribution: true, rev: 1 },
  attribImage: { type: 'image/png', base64: 'AAAA' },
  font: { family: '', panelSize: 13, barSize: 12 },
  ntp: { search: { show: true, position: 'top' } },
  lang: 'ko',
  favorites: { items: [{ id: 'a', title: 'A', url: 'https://a.example/' }], hidden: ['https://h.example/'] },
  corner: [
    { id: 'c1', kind: 'link', title: 'Gmail', url: 'https://mail.google.com/mail/', display: 'text' },
    { id: 'c2', kind: 'group', title: 'Apps', items: [{ id: 'c3', kind: 'link', title: 'Maps', url: 'https://www.google.com/maps', display: 'both' }] },
  ],
};

test('新形式：書き出したものをそのまま読み込める', () => {
  const file = makeBackupFile(sample, new Date('2026-12-01T00:00:00Z'));
  assert.equal(file.format, 'ideal-bookmark-bar');
  assert.equal(file.version, 1);
  assert.deepEqual(parseBackup(JSON.stringify(file)), sample);
});

test('新形式：一部の項目だけ / 不正な項目は捨てる', () => {
  const text = JSON.stringify({
    format: 'ideal-bookmark-bar',
    version: 1,
    exportedAt: 'x',
    data: {
      lang: 'xx',
      bgImage: { type: 'text/html', base64: 'AAAA' },
      attribImage: { type: 'image/png', base64: 'not base64!' },
      favorites: { items: [{ id: 1 }], hidden: 'x' },
      ntp: { search: { show: false } },
    },
  });
  assert.deepEqual(parseBackup(text), { favorites: { items: [], hidden: [] }, ntp: { search: { show: false } } });
});

test('新しすぎるバージョン・壊れた JSON・関係ない JSON は null', () => {
  assert.equal(parseBackup(JSON.stringify({ format: 'ideal-bookmark-bar', version: 99, data: {} })), null);
  assert.equal(parseBackup('{broken'), null);
  assert.equal(parseBackup('[1,2]'), null);
  assert.equal(parseBackup('{"foo":1}'), null);
});

test('旧形式（レイアウトだけ、app: bookmarker）を読み込める', () => {
  const old = { app: 'bookmarker', version: 1, exportedAt: 'x', layout: sample.layout, decor: { '11': { color: '#d93025', bold: true } } };
  const r = parseBackup(JSON.stringify(old));
  assert.deepEqual(r?.layout, sample.layout);
  assert.deepEqual(r?.decor, { '11': { bg: 'red' } }); // 旧 color は近い背景色へ
  assert.deepEqual(parseBackup(JSON.stringify({ layout: {} })), { layout: {} });
});

test('summarizeBackup：確認ダイアログの項目と件数', () => {
  assert.deepEqual(summarizeBackup(sample), [
    { key: 'import.layout', n: 1 },
    { key: 'import.decor', n: 1 },
    { key: 'import.bg' },
    { key: 'import.bgImage' },
    { key: 'import.theme' },
    { key: 'import.font' },
    { key: 'import.ntp' },
    { key: 'import.lang' },
    { key: 'import.favorites', n: 1 },
    { key: 'import.corner', n: 2 },
  ]);
  assert.deepEqual(summarizeBackup({}), []);
});

test('base64：バイト列の往復（大きいデータも）', () => {
  const big = new Uint8Array(200_000).map((_, i) => (i * 31) % 256);
  assert.deepEqual(base64ToBytes(bytesToBase64(big)), big);
  assert.equal(bytesToBase64(new Uint8Array([104, 105])), 'aGk=');
});

test('ファイル名', () => {
  assert.equal(backupFileName(new Date(2026, 0, 5)), 'ideal-bookmark-bar-20260105.json');
});

console.log(`\n${passed} tests passed`);
