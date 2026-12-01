// お気に入りの純粋関数のテスト（`bun run test`）
import assert from 'node:assert/strict';
import {
  defaultTitle,
  fromSyncItems,
  moveInList,
  normalizeUrl,
  PART_BUDGET,
  splitString,
  toSyncItems,
  type FavData,
} from '../src/lib/favPure.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

test('normalizeUrl：scheme が無ければ https:// を補う', () => {
  assert.equal(normalizeUrl('example.com'), 'https://example.com/');
  assert.equal(normalizeUrl('  www.example.com/a?b=1 '), 'https://www.example.com/a?b=1');
  assert.equal(normalizeUrl('http://example.com'), 'http://example.com/');
  assert.equal(normalizeUrl('localhost:8080/x'), 'https://localhost:8080/x');
  assert.equal(normalizeUrl('chrome://settings'), 'chrome://settings');
  assert.equal(normalizeUrl(''), null);
  assert.equal(normalizeUrl('ht tp://a b'), null);
  assert.equal(normalizeUrl('ht tp://bad url'), null);
  assert.equal(normalizeUrl('https://'), null);
});

test('defaultTitle：ホスト名（www. を除く）', () => {
  assert.equal(defaultTitle('https://www.example.com/path'), 'example.com');
  assert.equal(defaultTitle('https://sub.example.org'), 'sub.example.org');
});

const L = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
const ids = (l: { id: string }[]) => l.map((x) => x.id).join('');

test('moveInList：前方・後方・末尾・変化なし', () => {
  assert.equal(ids(moveInList(L, 'd', 1)), 'adbce');
  assert.equal(ids(moveInList(L, 'b', 4)), 'acdbe');
  assert.equal(ids(moveInList(L, 'b', 5)), 'acdeb');
  assert.equal(ids(moveInList(L, 'c', 2)), 'abcde');
  assert.equal(ids(moveInList(L, 'c', 3)), 'abcde');
  assert.equal(ids(moveInList(L, 'x', 0)), 'abcde');
});

test('splitString：断片は予算以内で、つなぐと元に戻る（日本語・絵文字・エスケープ）', () => {
  const s = 'あいう"\\\n😀abc'.repeat(800);
  const parts = splitString(s, 1000);
  assert.ok(parts.length > 1);
  assert.equal(parts.join(''), s);
  for (const p of parts) assert.ok(new TextEncoder().encode(JSON.stringify(p)).length <= 1000);
  assert.deepEqual(splitString('', 1000), ['']);
});

test('toSyncItems / fromSyncItems：分割して戻す、古い断片は消す', () => {
  const data: FavData = {
    items: Array.from({ length: 300 }, (_, i) => ({ id: `id${i}`, title: `サイト ${i} の名前`, url: `https://example${i}.com/path/to/page` })),
    hidden: ['https://hidden.example/'],
  };
  const { items, remove } = toSyncItems(data, ['favorites', 'favorites_0', 'favorites_99']);
  const n = (items.favorites as { n: number }).n;
  assert.ok(n > 1);
  for (const [k, v] of Object.entries(items)) {
    assert.ok(new TextEncoder().encode(k + JSON.stringify(v)).length <= 8192, `${k} is too large`);
  }
  assert.deepEqual(remove, ['favorites_99']);
  assert.deepEqual(fromSyncItems(items), data);
  assert.equal(PART_BUDGET < 8192, true);
});

test('fromSyncItems：断片が欠けていれば null', () => {
  const { items } = toSyncItems({ items: [{ id: '1', title: 't', url: 'https://a/' }], hidden: [] }, [], 20);
  delete items.favorites_1;
  assert.equal(fromSyncItems(items), null);
  assert.equal(fromSyncItems({}), null);
});

console.log(`\n${passed} tests passed`);
