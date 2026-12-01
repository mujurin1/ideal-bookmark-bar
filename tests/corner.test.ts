// 右上のリンク置き場の純粋関数のテスト（`bun run test`）
import assert from 'node:assert/strict';
import {
  defaultCorner,
  findCorner,
  insertCorner,
  moveCorner,
  moveOutOfGroup,
  removeCorner,
  sanitizeCorner,
  ungroupCorner,
  updateCornerItem,
  type CornerItem,
  type CornerLink,
} from '../src/lib/cornerPure.ts';
import { fromSyncItemsFor, toSyncItemsFor } from '../src/lib/favPure.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const L = (id: string): CornerLink => ({ id, kind: 'link', title: id.toUpperCase(), url: `https://${id}.example/`, display: 'text' });
const BASE: CornerItem[] = [L('a'), L('b'), { id: 'g', kind: 'group', title: 'G', items: [L('x'), L('y'), L('z')] }, L('c')];

/** 並びを "a b g[x y z] c" の形にする */
const show = (list: CornerItem[]) =>
  list.map((it) => (it.kind === 'group' ? `${it.id}[${it.items.map((x) => x.id).join(' ')}]` : it.id)).join(' ');

test('moveCorner：右上の中で前方・後方（取り除く前の位置で数える）', () => {
  assert.equal(show(moveCorner(BASE, 'c', { group: null, index: 0 })), 'c a b g[x y z]');
  assert.equal(show(moveCorner(BASE, 'a', { group: null, index: 3 })), 'b g[x y z] a c');
  assert.equal(show(moveCorner(BASE, 'a', { group: null, index: 4 })), 'b g[x y z] c a');
  assert.equal(show(moveCorner(BASE, 'b', { group: null, index: 1 })), show(BASE));
  assert.equal(show(moveCorner(BASE, 'b', { group: null, index: 2 })), show(BASE));
});

test('moveCorner：グループの中で並べ替え', () => {
  assert.equal(show(moveCorner(BASE, 'z', { group: 'g', index: 0 })), 'a b g[z x y] c');
  assert.equal(show(moveCorner(BASE, 'x', { group: 'g', index: 3 })), 'a b g[y z x] c');
});

test('moveCorner：グループに入れる・出す', () => {
  assert.equal(show(moveCorner(BASE, 'a', { group: 'g', index: 1 })), 'b g[x a y z] c');
  assert.equal(show(moveCorner(BASE, 'y', { group: null, index: 0 })), 'y a b g[x z] c');
  assert.equal(show(moveCorner(BASE, 'y', { group: null, index: 4 })), 'a b g[x z] c y');
});

test('moveCorner：グループはグループの中に入れない / 存在しないグループには入れない', () => {
  const two: CornerItem[] = [...BASE, { id: 'h', kind: 'group', title: 'H', items: [] }];
  assert.equal(show(moveCorner(two, 'h', { group: 'g', index: 0 })), show(two));
  assert.equal(show(moveCorner(BASE, 'a', { group: 'nope', index: 0 })), show(BASE));
  assert.equal(show(moveCorner(BASE, 'g', { group: null, index: 0 })), 'g[x y z] a b c');
});

test('insertCorner：追加位置（右上・グループの中・範囲外は端に）', () => {
  assert.equal(show(insertCorner(BASE, L('n'), { group: null, index: 2 })), 'a b n g[x y z] c');
  assert.equal(show(insertCorner(BASE, L('n'), { group: null, index: 99 })), 'a b g[x y z] c n');
  assert.equal(show(insertCorner(BASE, L('n'), { group: 'g', index: 0 })), 'a b g[n x y z] c');
  assert.equal(show(insertCorner(BASE, { id: 'h', kind: 'group', title: '', items: [] }, { group: 'g', index: 0 })), show(BASE));
});

test('remove / update / ungroup / moveOutOfGroup / find', () => {
  assert.equal(show(removeCorner(BASE, 'y')), 'a b g[x z] c');
  assert.equal(show(removeCorner(BASE, 'g')), 'a b c');
  const u = updateCornerItem(BASE, 'y', { display: 'icon', title: 'Y2' });
  assert.deepEqual(findCorner(u, 'y'), { item: { ...L('y'), display: 'icon', title: 'Y2' }, loc: { group: 'g', index: 1 } });
  assert.equal((updateCornerItem(BASE, 'g', { title: 'G2', url: 'x' }).find((x) => x.id === 'g') as { title: string }).title, 'G2');
  assert.equal(show(ungroupCorner(BASE, 'g')), 'a b x y z c');
  assert.equal(show(moveOutOfGroup(BASE, 'x')), 'a b g[y z] x c');
  assert.equal(BASE.length, 4); // 元の配列は変えない
});

test('sanitizeCorner：不正な項目を捨て、入れ子のグループは中のリンクを捨てずにグループだけ捨てる', () => {
  const raw = [
    L('a'),
    { id: 'bad', kind: 'link', title: 'x', url: 'javascript:alert(1)' },
    { id: 'nourl', kind: 'link', title: 'x' },
    { id: 'a', kind: 'link', title: 'dup', url: 'https://dup/' },
    { kind: 'group', title: 'noid' },
    {
      id: 'g',
      kind: 'group',
      title: 'G',
      items: [L('x'), { id: 'inner', kind: 'group', title: 'I', items: [L('q')] }, { ...L('d'), display: 'weird' }],
    },
    'string',
  ];
  assert.equal(show(sanitizeCorner(raw)), 'a g[x d]');
  assert.equal((sanitizeCorner(raw)[1] as { items: CornerLink[] }).items[1].display, 'text');
  assert.deepEqual(sanitizeCorner({}), []);
});

test('sync の分割保存（corner）', () => {
  const big: CornerItem[] = Array.from({ length: 120 }, (_, i) => ({ ...L(`l${i}`), title: `リンク ${i} の名前` }));
  const { items, remove } = toSyncItemsFor('corner', big, ['corner_7', 'favorites_0']);
  assert.ok((items.corner as { n: number }).n > 1);
  for (const [k, v] of Object.entries(items)) assert.ok(new TextEncoder().encode(k + JSON.stringify(v)).length <= 8192);
  assert.deepEqual(remove, ['corner_7']);
  assert.deepEqual(sanitizeCorner(fromSyncItemsFor('corner', items)), big);
  assert.equal(fromSyncItemsFor('corner', {}), null);
});

test('defaultCorner：Gmail・カレンダー・画像（文字）と Google アプリのグループ', () => {
  let n = 0;
  const d = defaultCorner({ gmail: 'Gmail', calendar: 'カレンダー', images: '画像', apps: 'Google アプリ', apps_items: [['翻訳', 'https://translate.google.com/']] }, () => `id${n++}`);
  assert.equal(show(d), 'id0 id1 id2 id3[id4]');
  assert.equal((d[1] as CornerLink).url, 'https://calendar.google.com/');
  assert.equal((d[0] as CornerLink).display, 'text');
  assert.equal((d[3] as { items: CornerLink[] }).items[0].display, 'both');
});

console.log(`\n${passed} tests passed`);
