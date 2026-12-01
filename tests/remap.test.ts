// ブックマークの ID の付け替えのテスト（`bun run test`）
import assert from 'node:assert/strict';
import { parseBackup, remapBackupIds, type BackupData } from '../src/lib/backupPure.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const data: BackupData = {
  layout: {
    '10': { width: 500, breaks: [{ anchor: '11', mode: 'grid', title: 'G' }, { anchor: '99', mode: 'iconRow' }], snapshot: ['11', '12', '99'] },
    '50': { breaks: [{ anchor: '51', mode: 'list' }], snapshot: ['51'] },
  },
  decor: { '11': { bg: 'red' }, '98': { bg: 'blue' } },
  lang: 'ja',
  ntp: { search: { show: true } },
};
const map = { '10': '200', '11': '201', '12': '202', '50': '300' };

test('layout のキー・anchor・snapshot と decor のキーを付け替え、対応しない ID は捨てる', () => {
  const r = remapBackupIds(data, map);
  assert.deepEqual(r.layout, {
    '200': { width: 500, breaks: [{ anchor: '201', mode: 'grid', title: 'G' }], snapshot: ['201', '202'] },
    '300': { breaks: [], snapshot: [] },
  });
  assert.deepEqual(r.decor, { '201': { bg: 'red' } });
});

test('それ以外の項目はそのまま、元のデータは変えない', () => {
  const r = remapBackupIds(data, map);
  assert.equal(r.lang, 'ja');
  assert.deepEqual(r.ntp, data.ntp);
  assert.ok(data.layout!['10']);
  assert.deepEqual(remapBackupIds({ lang: 'en' }, map), { lang: 'en' });
});

test('書き出しのファイルを読み込んでから付け替えても同じ', () => {
  const text = JSON.stringify({ format: 'ideal-bookmark-bar', version: 1, exportedAt: 'x', data });
  const r = remapBackupIds(parseBackup(text)!, map);
  assert.deepEqual(Object.keys(r.layout!), ['200', '300']);
});

console.log(`\n${passed} tests passed`);
