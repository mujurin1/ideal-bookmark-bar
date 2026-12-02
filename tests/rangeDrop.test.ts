// 範囲（複数項目）の移動のテスト（`bun run test`）
import assert from 'node:assert/strict';
import { computeBlocks, type Break } from '../src/lib/repair.ts';
import { planRangeDrop, rangeMoveCalls, simulateMove } from '../src/lib/ops.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const C = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const show = (children: readonly string[], breaks: Break[]): string[] =>
  computeBlocks(children, breaks).map((b) => {
    const m = b.brk ? b.brk.mode : 'default';
    const cols = b.brk?.columns !== undefined ? `[${b.brk.columns}]` : '';
    const t = b.brk?.title ? `(${b.brk.title})` : '';
    return `${m}${cols}${t}:${b.items.join('')}`;
  });

/** 同じフォルダ内で moves を順に chrome.bookmarks.move した結果 */
const applySame = (children: readonly string[], moves: { id: string; index?: number }[]) =>
  moves.reduce<string[]>((acc, m) => simulateMove(acc, m.id, m.index), [...children]);

/** 別フォルダへ moves を順に入れた結果 */
const applyOther = (children: readonly string[], moves: { id: string; index?: number }[]) =>
  moves.reduce<string[]>((acc, m) => {
    const next = [...acc];
    next.splice(m.index ?? next.length, 0, m.id);
    return next;
  }, [...children]);

// ---- 同じフォルダ ----

test('前方へ：範囲を b の前へ（move の index は index + k）', () => {
  const p = planRangeDrop({ ids: ['e', 'f'], src: { children: C, breaks: [] }, index: 1 });
  assert.deepEqual(p.srcChildren, ['a', 'e', 'f', 'b', 'c', 'd', 'g', 'h']);
  assert.deepEqual(p.moves, [{ id: 'e', index: 1 }, { id: 'f', index: 2 }]);
  assert.deepEqual(applySame(C, p.moves), p.srcChildren);
});

test('後方へ：範囲を g の前へ（move の index は毎回同じ）', () => {
  const p = planRangeDrop({ ids: ['b', 'c'], src: { children: C, breaks: [] }, index: 6 });
  assert.deepEqual(p.srcChildren, ['a', 'd', 'e', 'f', 'b', 'c', 'g', 'h']);
  assert.deepEqual(p.moves, [{ id: 'b', index: 6 }, { id: 'c', index: 6 }]);
  assert.deepEqual(applySame(C, p.moves), p.srcChildren);
});

test('後方へ：末尾へ', () => {
  const p = planRangeDrop({ ids: ['a', 'b', 'c'], src: { children: C, breaks: [] }, index: 8 });
  assert.deepEqual(p.srcChildren, ['d', 'e', 'f', 'g', 'h', 'a', 'b', 'c']);
  assert.deepEqual(applySame(C, p.moves), p.srcChildren);
});

test('ids の順序に関係なく並び順で移動する', () => {
  const p = planRangeDrop({ ids: ['f', 'e'], src: { children: C, breaks: [] }, index: 0 });
  assert.deepEqual(p.srcChildren.slice(0, 2), ['e', 'f']);
});

test('ブロック全体の移動：見出しと mode が付いてきて、直後に元の表示に戻す区切り', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid', title: 'G' }, { anchor: 'e', mode: 'list', columns: 2 }];
  const p = planRangeDrop({ ids: ['c', 'd'], src: { children: C, breaks: br }, index: 7 });
  assert.deepEqual(p.srcChildren, ['a', 'b', 'e', 'f', 'g', 'c', 'd', 'h']);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'list[2]:efg', 'grid(G):cd', 'list[2]:h']);
  assert.deepEqual(applySame(C, p.moves), p.srcChildren);
});

test('ブロック全体の移動：末尾へ（直後の区切りは不要）', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid', title: 'G' }, { anchor: 'e', mode: 'list' }];
  const p = planRangeDrop({ ids: ['c', 'd'], src: { children: C, breaks: br }, index: 8 });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'list:efgh', 'grid(G):cd']);
});

test('ブロック全体の並べ替え：下のブロックの先頭（境目）に落とす', () => {
  // default:ab | grid(G):cd | iconRow:ef | list:gh。grid を list の先頭（g の前）へ
  const br: Break[] = [
    { anchor: 'c', mode: 'grid', title: 'G' },
    { anchor: 'e', mode: 'iconRow' },
    { anchor: 'g', mode: 'list' },
  ];
  const p = planRangeDrop({ ids: ['c', 'd'], src: { children: C, breaks: br }, index: 6, blockAnchor: 'g' });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'iconRow:ef', 'grid(G):cd', 'list:gh']);
});

test('デフォルトブロック全体の移動（list として持っていく）', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  const p1 = planRangeDrop({ ids: ['a', 'b'], src: { children: C, breaks: br }, index: 8 });
  assert.deepEqual(show(p1.srcChildren, p1.srcBreaks), ['grid:cdefgh', 'list:ab']);
  const p2 = planRangeDrop({ ids: ['a', 'b'], src: { children: C, breaks: br }, index: 4 });
  assert.deepEqual(show(p2.srcChildren, p2.srcBreaks), ['grid:cd', 'list:ab', 'grid:efgh']);
});

test('ブロックの一部の移動：項目だけが移り、落とした位置のブロックに入る', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'list' }];
  const p = planRangeDrop({ ids: ['f', 'g'], src: { children: C, breaks: br }, index: 0 });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:fgab', 'grid:cd', 'list:eh']);
});

test('範囲内に目印 → 範囲の直後の項目へ引き継ぐ', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'iconRow', title: 'I' }];
  const p = planRangeDrop({ ids: ['d', 'e'], src: { children: C, breaks: br }, index: 0 });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:deab', 'grid:c', 'iconRow(I):fgh']);
});

test('範囲内に目印 → 直後がすでに目印なら削除', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'iconRow' }, { anchor: 'f', mode: 'list' }];
  const p = planRangeDrop({ ids: ['d', 'e'], src: { children: C, breaks: br }, index: 0 });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:deab', 'grid:c', 'list:fgh']);
});

test('下のブロックの先頭へ（ブロックの一部）→ 目印を範囲の先頭に付け替える', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'list' }];
  const p = planRangeDrop({ ids: ['g', 'h'], src: { children: C, breaks: br }, index: 2, blockAnchor: 'c' });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'grid:ghcd', 'list:ef']);
});

test('元の位置（範囲の内側・両端）に落としても何も起きない', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  for (const index of [2, 3, 4]) {
    const p = planRangeDrop({ ids: ['c', 'd'], src: { children: C, breaks: br }, index, blockAnchor: index === 2 ? 'c' : null });
    assert.equal(p.reorder, false);
    assert.deepEqual(p.srcBreaks, br);
    assert.deepEqual(p.moves, []);
  }
});

test('範囲の直前（上のブロックの末尾の線）→ 上のブロックへ入る（ブロックの一部）', () => {
  // default:ab | grid:cdef。c, d を b の下へ
  const br: Break[] = [{ anchor: 'c', mode: 'grid', title: 'G' }];
  const p = planRangeDrop({ ids: ['c', 'd'], src: { children: C, breaks: br }, index: 2 });
  assert.equal(p.reorder, true);
  assert.deepEqual(p.srcChildren, C);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:abcd', 'grid(G):efgh']);
  assert.deepEqual(p.moves, []);
});

test('範囲の直前 → ブロック全体でも設定は持っていかず、上のブロックに合流する', () => {
  // list:ab | grid:cd | list:efgh。c, d を b の下へ（画像 2 の状況）
  const br: Break[] = [{ anchor: 'a', mode: 'list' }, { anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'list' }];
  const p = planRangeDrop({ ids: ['c', 'd'], src: { children: C, breaks: br }, index: 2 });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['list:abcd', 'list:efgh']);
  assert.deepEqual(p.moves, []);
});

test('範囲の直後（下のブロックの先頭の線）→ 下のブロックへ入る', () => {
  // grid:abcd | list:efgh。c, d を e の上へ（画像 1 の状況）
  const br: Break[] = [{ anchor: 'a', mode: 'grid' }, { anchor: 'e', mode: 'list', title: 'L' }];
  const p = planRangeDrop({ ids: ['c', 'd'], src: { children: C, breaks: br }, index: 4, blockAnchor: 'e' });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['grid:ab', 'list(L):cdefgh']);
  assert.deepEqual(p.moves, []);
  // ブロック全体でも合流する
  const p2 = planRangeDrop({ ids: ['a', 'b', 'c', 'd'], src: { children: C, breaks: br }, index: 4, blockAnchor: 'e' });
  assert.deepEqual(show(p2.srcChildren, p2.srcBreaks), ['list(L):abcdefgh']);
});

test('ブロックをまたぐ範囲：直後の項目の上 → 範囲の末尾のブロックへ', () => {
  // grid:abcd | list:efgh。c, d, e を f の上へ（画像 3 の状況）
  const br: Break[] = [{ anchor: 'a', mode: 'grid' }, { anchor: 'e', mode: 'list', title: 'L' }];
  const p = planRangeDrop({ ids: ['c', 'd', 'e'], src: { children: C, breaks: br }, index: 5 });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['grid:ab', 'list(L):cdefgh']);
  assert.deepEqual(p.moves, []);
});

test('ブロックをまたぐ範囲：範囲の先頭のブロックの先頭の線 → そのブロックへ', () => {
  // default:ab | grid:cd | list:efgh。c, d, e を c の上（grid の先頭）へ
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'list', title: 'L' }];
  const p = planRangeDrop({ ids: ['c', 'd', 'e'], src: { children: C, breaks: br }, index: 2, blockAnchor: 'c' });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'grid:cde', 'list(L):fgh']);
  // 上のブロックの末尾の線 → 上のブロックへ
  const p2 = planRangeDrop({ ids: ['c', 'd', 'e'], src: { children: C, breaks: br }, index: 2 });
  assert.deepEqual(show(p2.srcChildren, p2.srcBreaks), ['default:abcde', 'list(L):fgh']);
});

test('範囲の直前でも、もともと同じブロック / 上にブロックが無いなら何もしない', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  const p1 = planRangeDrop({ ids: ['d', 'e'], src: { children: C, breaks: br }, index: 3 });
  assert.equal(p1.reorder, false);
  const p2 = planRangeDrop({ ids: ['a', 'b'], src: { children: C, breaks: br }, index: 0 });
  assert.equal(p2.reorder, false);
});

// ---- 別フォルダ ----

const D = ['x', 'y', 'z'];

test('別フォルダ：一部を下のブロックの先頭へ（目印の付け替え）と、移動元の修復', () => {
  const src = { children: C, breaks: [{ anchor: 'c', mode: 'grid', title: 'G' } as Break] };
  const dst = { children: D, breaks: [{ anchor: 'y', mode: 'iconRow' } as Break] };
  const p = planRangeDrop({ ids: ['c', 'd'], src, dst, index: 1, blockAnchor: 'y' });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'grid(G):efgh']);
  assert.deepEqual(show(p.dstChildren!, p.dstBreaks!), ['default:x', 'iconRow:cdyz']);
  assert.deepEqual(p.moves, [{ id: 'c', index: 1 }, { id: 'd', index: 2 }]);
  assert.deepEqual(applyOther(D, p.moves), p.dstChildren);
});

test('別フォルダ：ブロック全体（設定が付いてきて、直後に元の表示）', () => {
  const src = { children: C, breaks: [{ anchor: 'c', mode: 'grid', title: 'G' }, { anchor: 'e', mode: 'list' }] as Break[] };
  const dst = { children: D, breaks: [{ anchor: 'y', mode: 'iconRow' } as Break] };
  const p = planRangeDrop({ ids: ['c', 'd'], src, dst, index: 2 });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'list:efgh']);
  assert.deepEqual(show(p.dstChildren!, p.dstBreaks!), ['default:x', 'iconRow:y', 'grid(G):cd', 'iconRow:z']);
});

test('別フォルダ：フォルダの中へ（末尾に追加。index なし）', () => {
  const src = { children: C, breaks: [] as Break[] };
  const p = planRangeDrop({ ids: ['b', 'c'], src, dst: { children: D, breaks: [] } });
  assert.deepEqual(p.dstChildren, ['x', 'y', 'z', 'b', 'c']);
  assert.deepEqual(p.moves, [{ id: 'b' }, { id: 'c' }]);
  assert.deepEqual(applyOther(D, p.moves), p.dstChildren);
});

// ---- index の換算 ----

test('rangeMoveCalls：前方・後方・別フォルダ', () => {
  assert.deepEqual(rangeMoveCalls(['e', 'f', 'g'], 4, 1), [{ id: 'e', index: 1 }, { id: 'f', index: 2 }, { id: 'g', index: 3 }]);
  assert.deepEqual(rangeMoveCalls(['b', 'c'], 1, 7), [{ id: 'b', index: 7 }, { id: 'c', index: 7 }]);
  assert.deepEqual(rangeMoveCalls(['b', 'c'], undefined, 0), [{ id: 'b', index: 0 }, { id: 'c', index: 1 }]);
  // 実際の並びで確認（前方・後方とも、範囲の順序が保たれる）
  assert.deepEqual(applySame(C, rangeMoveCalls(['e', 'f', 'g'], 4, 1)), ['a', 'e', 'f', 'g', 'b', 'c', 'd', 'h']);
  assert.deepEqual(applySame(C, rangeMoveCalls(['b', 'c'], 1, 7)), ['a', 'd', 'e', 'f', 'g', 'b', 'c', 'h']);
});

console.log(`\n${passed} tests passed`);
