// 修復ロジックの簡易テスト（node / bun で直接実行: `bun run test`）
import assert from 'node:assert/strict';
import { computeBlocks, repairLayout, type FolderLayout } from '../src/lib/repair.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const base = (breaks: FolderLayout['breaks'], snapshot: string[]): FolderLayout => ({ breaks, snapshot });

test('変更なしなら changed=false', () => {
  const l = base([{ anchor: 'c', mode: 'grid' }], ['a', 'b', 'c', 'd']);
  const r = repairLayout(l, ['a', 'b', 'c', 'd']);
  assert.equal(r.changed, false);
});

test('項目追加だけなら snapshot のみ更新', () => {
  const l = base([{ anchor: 'c', mode: 'grid' }], ['a', 'b', 'c']);
  const r = repairLayout(l, ['a', 'b', 'c', 'x']);
  assert.equal(r.changed, true);
  assert.deepEqual(r.layout.breaks, [{ anchor: 'c', mode: 'grid' }]);
  assert.deepEqual(r.layout.snapshot, ['a', 'b', 'c', 'x']);
});

test('anchor 削除 → 次の存在する項目へ移る', () => {
  const l = base([{ anchor: 'c', mode: 'grid', title: 'T' }], ['a', 'b', 'c', 'd', 'e']);
  const r = repairLayout(l, ['a', 'b', 'd', 'e']);
  assert.deepEqual(r.layout.breaks, [{ anchor: 'd', mode: 'grid', title: 'T' }]);
});

test('anchor とその次も削除 → さらに次へ', () => {
  const l = base([{ anchor: 'c', mode: 'list' }], ['a', 'b', 'c', 'd', 'e']);
  const r = repairLayout(l, ['a', 'b', 'e']);
  assert.deepEqual(r.layout.breaks.map((b) => b.anchor), ['e']);
});

test('次の区切りに達したら削除', () => {
  const l = base(
    [
      { anchor: 'b', mode: 'iconRow' },
      { anchor: 'd', mode: 'grid' },
    ],
    ['a', 'b', 'c', 'd', 'e'],
  );
  const r = repairLayout(l, ['a', 'd', 'e']);
  assert.deepEqual(r.layout.breaks.map((b) => [b.anchor, b.mode]), [['d', 'grid']]);
});

test('ブロック内容が全消滅 → 末尾でも削除', () => {
  const l = base([{ anchor: 'd', mode: 'grid' }], ['a', 'b', 'd', 'e']);
  const r = repairLayout(l, ['a', 'b']);
  assert.deepEqual(r.layout.breaks, []);
});

test('snapshot に無い anchor は削除', () => {
  const l = base([{ anchor: 'zz', mode: 'grid' }], ['a']);
  const r = repairLayout(l, ['a']);
  assert.deepEqual(r.layout.breaks, []);
});

test('重複 anchor は後勝ち', () => {
  const l = base(
    [
      { anchor: 'b', mode: 'iconRow' },
      { anchor: 'b', mode: 'grid' },
    ],
    ['a', 'b'],
  );
  const r = repairLayout(l, ['a', 'b']);
  assert.deepEqual(r.layout.breaks, [{ anchor: 'b', mode: 'grid' }]);
});

test('並べ替え後は現在順で整列', () => {
  const l = base(
    [
      { anchor: 'b', mode: 'iconRow' },
      { anchor: 'd', mode: 'grid' },
    ],
    ['a', 'b', 'c', 'd'],
  );
  const r = repairLayout(l, ['d', 'a', 'b', 'c']);
  assert.deepEqual(r.layout.breaks.map((b) => b.anchor), ['d', 'b']);
});

test('width は保持', () => {
  const l: FolderLayout = { width: 700, breaks: [], snapshot: ['a'] };
  const r = repairLayout(l, ['a', 'b']);
  assert.equal(r.layout.width, 700);
});

test('computeBlocks: 先頭デフォルトブロック + 区切り', () => {
  const blocks = computeBlocks(['a', 'b', 'c', 'd', 'e'], [
    { anchor: 'd', mode: 'grid' },
    { anchor: 'b', mode: 'iconRow' },
  ]);
  assert.deepEqual(
    blocks.map((b) => [b.brk?.mode ?? 'default', b.items]),
    [
      ['default', ['a']],
      ['iconRow', ['b', 'c']],
      ['grid', ['d', 'e']],
    ],
  );
});

test('computeBlocks: 先頭項目が anchor ならデフォルトブロック無し、無効 anchor は無視', () => {
  const blocks = computeBlocks(['a', 'b'], [
    { anchor: 'a', mode: 'grid' },
    { anchor: 'gone', mode: 'list' },
  ]);
  assert.deepEqual(blocks.map((b) => b.items), [['a', 'b']]);
});

console.log(`\n${passed} tests passed`);
