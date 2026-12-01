// 範囲の表示切り替え・まとまり全体の表示切り替えのテスト（`bun run test`）
import assert from 'node:assert/strict';
import { computeBlocks, type Break } from '../src/lib/repair.ts';
import { mergeBlock, mergeTargets, rangeBlockMode, setBlockMode, setRangeMode } from '../src/lib/ops.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const C = ['a', 'b', 'c', 'd', 'e', 'f'];
const show = (breaks: Break[], children: string[] = C): string[] =>
  computeBlocks(children, breaks).map((b) => {
    const m = b.brk ? b.brk.mode : 'default';
    const cols = b.brk?.columns !== undefined ? `[${b.brk.columns}]` : '';
    const t = b.brk?.title ? `(${b.brk.title})` : '';
    return `${m}${cols}${t}:${b.items.join('')}`;
  });

// ---- setRangeMode ----

test('ブロックの途中の範囲', () => {
  assert.deepEqual(show(setRangeMode(C, [], 1, 2, 'grid')), ['default:a', 'grid:bc', 'list:def']);
});

test('逆向き（to < from）でも同じ', () => {
  assert.deepEqual(show(setRangeMode(C, [], 2, 1, 'grid')), ['default:a', 'grid:bc', 'list:def']);
});

test('見出し付きブロックの先頭から → 見出しは範囲に残り、直後は見出しなしで元の mode/columns', () => {
  const br: Break[] = [{ anchor: 'b', mode: 'list', columns: 2, title: 'T' }];
  assert.deepEqual(show(setRangeMode(C, br, 1, 2, 'grid')), ['default:a', 'grid(T):bc', 'list[2]:def']);
});

test('ブロックの末尾の範囲', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  assert.deepEqual(show(setRangeMode(C, br, 4, 5, 'iconRow')), ['default:ab', 'grid:cd', 'iconRow:ef']);
});

test('複数のブロックにまたがる → 範囲内の区切りは削除、直後は最後のブロックの mode', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'iconRow', title: 'X' }];
  assert.deepEqual(show(setRangeMode(C, br, 1, 4, 'grid')), ['default:a', 'grid:bcde', 'iconRow:f']);
});

test('ブロックとちょうど一致 → mode を変えるだけ（見出しは残る）', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid', columns: 3, title: 'G' }, { anchor: 'e', mode: 'list' }];
  assert.deepEqual(show(setRangeMode(C, br, 2, 3, 'iconRow')), ['default:ab', 'iconRow(G):cd', 'list:ef']);
});

test('フォルダ全体', () => {
  assert.deepEqual(show(setRangeMode(C, [], 0, 5, 'grid')), ['grid:abcdef']);
  const br: Break[] = [{ anchor: 'c', mode: 'iconRow' }];
  assert.deepEqual(show(setRangeMode(C, br, 0, 5, 'grid')), ['grid:abcdef']);
});

test('1 件だけ', () => {
  assert.deepEqual(show(setRangeMode(C, [], 2, 2, 'grid')), ['default:ab', 'grid:c', 'list:def']);
});

test('normalize=true なら上下と合流', () => {
  const br: Break[] = [{ anchor: 'b', mode: 'grid' }, { anchor: 'd', mode: 'list' }, { anchor: 'e', mode: 'grid' }];
  assert.deepEqual(show(setRangeMode(C, br, 3, 3, 'grid', true)), ['default:a', 'grid:bcdef']);
  // 既定（normalize=false）では区切りを残す
  assert.deepEqual(show(setRangeMode(C, br, 3, 3, 'grid')), ['default:a', 'grid:bc', 'grid:d', 'grid:ef']);
});

test('正規化：下に見出しがあれば合流しない', () => {
  const br: Break[] = [{ anchor: 'd', mode: 'grid', title: 'G' }];
  assert.deepEqual(show(setRangeMode(C, br, 1, 2, 'grid', true)), ['default:a', 'grid:bc', 'grid(G):def']);
});

test('同じ mode の範囲：正規化ありなら変化なし、既定（なし）なら独立したまとまりになる', () => {
  assert.deepEqual(show(setRangeMode(C, [], 1, 2, 'list', true)), ['default:abcdef']);
  assert.deepEqual(show(setRangeMode(C, [], 1, 2, 'list')), ['default:a', 'list:bc', 'list:def']);
});

// ---- setBlockMode ----

test('まとまり全体：デフォルトブロックは先頭項目に区切りを作る', () => {
  assert.deepEqual(show(setBlockMode(C, [], 'c', 'grid')), ['grid:abcdef']);
  const br: Break[] = [{ anchor: 'd', mode: 'iconRow' }];
  assert.deepEqual(show(setBlockMode(C, br, 'b', 'grid')), ['grid:abc', 'iconRow:def']);
});

test('まとまり全体：見出しは残り、列数は既定に戻る', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'list', columns: 3, title: 'T' }];
  assert.deepEqual(show(setBlockMode(C, br, 'e', 'grid')), ['default:ab', 'grid(T):cdef']);
});

test('まとまり全体：上下と同じ表示になっても合流しない（区切りを残す）', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'list' }];
  assert.deepEqual(show(setBlockMode(C, br, 'f', 'grid')), ['default:ab', 'grid:cd', 'grid:ef']);
});

test('まとまり全体：同じ mode なら変化なし', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  assert.deepEqual(setBlockMode(C, br, 'd', 'grid'), br);
});

// ---- rangeBlockMode ----

test('rangeBlockMode：同じまとまりならその mode、またがれば null', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  assert.equal(rangeBlockMode(C, br, 2, 4), 'grid');
  assert.equal(rangeBlockMode(C, br, 0, 1), 'list');
  assert.equal(rangeBlockMode(C, br, 1, 2), null);
});

// ---- mergeBlock（まとまりの結合） ----

test('結合 ↑：中身が上のまとまりに入り、上の設定が残る', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid', title: 'G' }, { anchor: 'e', mode: 'iconRow' }];
  assert.deepEqual(show(mergeBlock(C, br, 'e', 'up')), ['default:ab', 'grid(G):cdef']);
});

test('結合 ↓：中身が下のまとまりの先頭に入り、下の設定が残る', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid', title: 'G' }, { anchor: 'e', mode: 'iconRow' }];
  assert.deepEqual(show(mergeBlock(C, br, 'c', 'down')), ['default:ab', 'iconRow:cdef']);
});

test('結合 ↓：先頭のデフォルトブロックを下に入れる', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid', title: 'G' }];
  assert.deepEqual(show(mergeBlock(C, br, 'a', 'down')), ['grid(G):abcdef']);
});

test('結合：上下にまとまりが無ければ変化なし', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  assert.deepEqual(mergeBlock(C, br, 'a', 'up'), br);
  assert.deepEqual(mergeBlock(C, br, 'c', 'down'), br);
});

test('mergeTargets：上下のまとまりの表示', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'iconRow' }];
  assert.deepEqual(mergeTargets(C, br, 'a'), { up: null, down: 'grid' });
  assert.deepEqual(mergeTargets(C, br, 'c'), { up: 'list', down: 'iconRow' });
  assert.deepEqual(mergeTargets(C, br, 'e'), { up: 'grid', down: null });
});

console.log(`\n${passed} tests passed`);
