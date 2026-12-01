// 右クリック操作とドロップ時の区切りの扱いのテスト（`bun run test`）
import assert from 'node:assert/strict';
import { computeBlocks, type Break } from '../src/lib/repair.ts';
import { detachAnchor, insertIndex, planDrop, setItemMode, simulateMove, splitAt } from '../src/lib/ops.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const C = ['a', 'b', 'c', 'd', 'e', 'f'];

/** ブロックを "mode[cols](title):items" の文字列にして比較しやすくする */
function show(children: string[], breaks: Break[]): string[] {
  return computeBlocks(children, breaks).map((b) => {
    const m = b.brk ? b.brk.mode : 'default';
    const cols = b.brk?.columns !== undefined ? `[${b.brk.columns}]` : '';
    const t = b.brk?.title ? `(${b.brk.title})` : '';
    return `${m}${cols}${t}:${b.items.join('')}`;
  });
}

// ---- setItemMode ----

test('中央の項目をアイコンに：前後に分割', () => {
  const r = setItemMode(C, [], 'c', 'iconRow');
  assert.deepEqual(show(C, r), ['default:ab', 'iconRow:c', 'list:def']);
});

test('先頭の項目（デフォルトブロック）をアイコンに', () => {
  const r = setItemMode(C, [], 'a', 'iconRow');
  assert.deepEqual(show(C, r), ['iconRow:a', 'list:bcdef']);
});

test('末尾の項目をアイコンに', () => {
  const r = setItemMode(C, [], 'f', 'iconRow');
  assert.deepEqual(show(C, r), ['default:abcde', 'iconRow:f']);
});

test('直前が同じ mode → 合流', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'iconRow' }, { anchor: 'd', mode: 'list', columns: 2 }];
  const r = setItemMode(C, br, 'd', 'iconRow');
  assert.deepEqual(show(C, r), ['default:ab', 'iconRow:cd', 'list[2]:ef']);
});

test('直後が同じ mode のブロック先頭 → その区切りを付け替えて合流（見出しも維持）', () => {
  const br: Break[] = [{ anchor: 'd', mode: 'grid', title: 'G' }];
  const r = setItemMode(C, br, 'c', 'grid');
  assert.deepEqual(show(C, r), ['default:ab', 'grid(G):cdef']);
});

test('唯一の項目：上下とも同じ mode → 3 つを 1 つに（下の区切りは削除）', () => {
  const br: Break[] = [
    { anchor: 'b', mode: 'iconRow', title: 'I' },
    { anchor: 'c', mode: 'list' },
    { anchor: 'd', mode: 'iconRow', title: 'J' },
  ];
  const r = setItemMode(C, br, 'c', 'iconRow');
  assert.deepEqual(show(C, r), ['default:a', 'iconRow(I):bcdef']);
});

test('唯一の項目：mode を変えるだけ（見出しは残る）', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'list', title: 'T', columns: 2 }, { anchor: 'd', mode: 'grid' }];
  const r = setItemMode(C, br, 'c', 'iconRow');
  assert.deepEqual(show(C, r), ['default:ab', 'iconRow(T):c', 'grid:def']);
});

test('唯一の項目：下と同じ mode で下に見出しが無ければ正規化で合流', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'list', columns: 2 }, { anchor: 'd', mode: 'grid' }, { anchor: 'f', mode: 'list' }];
  const r = setItemMode(C, br, 'c', 'grid');
  assert.deepEqual(show(C, r), ['default:ab', 'grid:cde', 'list:f']);
});

test('唯一の項目：下と同じ mode でも下に見出しがあれば合流しない', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'list', columns: 2 }, { anchor: 'd', mode: 'grid', title: 'G' }];
  const r = setItemMode(C, br, 'c', 'grid');
  assert.deepEqual(show(C, r), ['default:ab', 'grid:c', 'grid(G):def']);
});

test('見出し付きブロックの先頭項目を変える → 見出しは残りの項目へ', () => {
  const br: Break[] = [{ anchor: 'b', mode: 'list', columns: 2, title: 'T' }];
  const r = setItemMode(C, br, 'b', 'iconRow');
  assert.deepEqual(show(C, r), ['default:a', 'iconRow:b', 'list[2](T):cdef']);
});

test('見出し付きブロックの途中 → 後半は見出しなしで mode/columns を引き継ぐ', () => {
  const br: Break[] = [{ anchor: 'b', mode: 'list', columns: 2, title: 'T' }];
  const r = setItemMode(C, br, 'd', 'grid');
  assert.deepEqual(show(C, r), ['default:a', 'list[2](T):bc', 'grid:d', 'list[2]:ef']);
});

test('同じ mode を選んだら変化なし', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  assert.deepEqual(setItemMode(C, br, 'd', 'grid'), br);
  assert.deepEqual(setItemMode(C, [], 'a', 'list'), []);
});

test('デフォルトブロックの最後をリスト以外に → 直後の list 区切りは正規化で消えない（列数違い）', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'list', columns: 3 }];
  const r = setItemMode(C, br, 'b', 'iconRow');
  assert.deepEqual(show(C, r), ['default:a', 'iconRow:b', 'list[3]:cdef']);
});

test('アイコン化を元に戻すと 1 つのリストに戻る', () => {
  const r1 = setItemMode(C, [], 'c', 'iconRow');
  const r2 = setItemMode(C, r1, 'c', 'list');
  assert.deepEqual(show(C, r2), ['default:abcdef']);
});

// ---- splitAt ----

test('ここで区切る：同じ mode/columns の区切りを作る（見出しなし）', () => {
  const br: Break[] = [{ anchor: 'b', mode: 'grid', columns: 3, title: 'G' }];
  const r = splitAt(C, br, 'd');
  assert.deepEqual(show(C, r), ['default:a', 'grid[3](G):bc', 'grid[3]:def']);
});

test('ここで区切る：ブロック先頭やフォルダ先頭では何もしない', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  assert.deepEqual(splitAt(C, br, 'c'), br);
  assert.deepEqual(splitAt(C, br, 'a'), br);
});

// ---- detachAnchor / planDrop ----

test('detachAnchor：anchor は次の項目へ。ブロックが 1 項目なら削除', () => {
  const br: Break[] = [{ anchor: 'b', mode: 'grid' }, { anchor: 'd', mode: 'iconRow' }];
  assert.deepEqual(detachAnchor(C, br, 'b'), [{ anchor: 'c', mode: 'grid' }, { anchor: 'd', mode: 'iconRow' }]);
  const br2: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'd', mode: 'iconRow' }];
  assert.deepEqual(detachAnchor(C, br2, 'c'), [{ anchor: 'd', mode: 'iconRow' }]);
  assert.deepEqual(detachAnchor(C, br2, 'f'), br2);
});

test('同じフォルダ：下のブロックの先頭へ入れる → anchor が付け替わる', () => {
  // default:ab | grid:cd | iconRow:ef。a を e の前（iconRow の先頭）へ
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'iconRow' }];
  const p = planDrop({ x: 'a', src: { children: C, breaks: br }, index: 4, blockAnchor: 'e' });
  assert.equal(p.reorder, true);
  assert.deepEqual(p.srcChildren, ['b', 'c', 'd', 'a', 'e', 'f']);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:b', 'grid:cd', 'iconRow:aef']);
});

test('同じフォルダ：上のブロックの末尾へ入れる → anchor はそのまま', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'e', mode: 'iconRow' }];
  const p = planDrop({ x: 'f', src: { children: C, breaks: br }, index: 4, blockAnchor: null });
  assert.deepEqual(p.srcChildren, ['a', 'b', 'c', 'd', 'f', 'e']);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'grid:cdf', 'iconRow:e']);
});

test('同じフォルダ：anchor 自身を別ブロックへ → 元ブロックの anchor は次の項目へ', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid', title: 'G' }, { anchor: 'e', mode: 'iconRow' }];
  const p = planDrop({ x: 'c', src: { children: C, breaks: br }, index: 6 });
  assert.deepEqual(p.srcChildren, ['a', 'b', 'd', 'e', 'f', 'c']);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'grid(G):d', 'iconRow:efc']);
});

test('同じフォルダ：並びは変えずにブロックだけ移る（末尾→下のブロック先頭）', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  const p = planDrop({ x: 'b', src: { children: C, breaks: br }, index: 2, blockAnchor: 'c' });
  assert.equal(p.reorder, false);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:a', 'grid:bcdef']);
});

test('同じフォルダ：並びは変えずにブロックだけ移る（anchor → 上のブロック末尾）', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  const p = planDrop({ x: 'c', src: { children: C, breaks: br }, index: 2, blockAnchor: null });
  assert.equal(p.reorder, false);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:abc', 'grid:def']);
});

test('同じフォルダ：anchor を元の位置（自分の下 / 次の項目の上）に落とす → 何も変わらない', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  const p = planDrop({ x: 'c', src: { children: C, breaks: br }, index: 3, blockAnchor: null });
  assert.equal(p.reorder, false);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'grid:cdef']);
});

test('同じフォルダ：anchor を自分自身の上（自分のブロックの先頭）に落とす → 何も変わらない', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }];
  const p = planDrop({ x: 'c', src: { children: C, breaks: br }, index: 2, blockAnchor: 'c' });
  assert.equal(p.reorder, false);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'grid:cdef']);
});

test('同じフォルダ：唯一の項目のブロックから出す → 区切りは削除', () => {
  const br: Break[] = [{ anchor: 'c', mode: 'grid' }, { anchor: 'd', mode: 'iconRow' }];
  const p = planDrop({ x: 'c', src: { children: C, breaks: br }, index: 0 });
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:cab', 'iconRow:def']);
});

test('別フォルダ：先頭ブロックへ / 下のブロックの先頭へ / 末尾へ', () => {
  const src = { children: C, breaks: [{ anchor: 'c', mode: 'grid' } as Break] };
  const D = ['x', 'y', 'z'];
  const dst = { children: D, breaks: [{ anchor: 'y', mode: 'iconRow' } as Break] };
  const p1 = planDrop({ x: 'c', src, dst, index: 1, blockAnchor: 'y' });
  assert.deepEqual(show(p1.srcChildren, p1.srcBreaks), ['default:ab', 'grid:def']);
  assert.deepEqual(show(p1.dstChildren!, p1.dstBreaks!), ['default:x', 'iconRow:cyz']);
  const p2 = planDrop({ x: 'c', src, dst, index: 1, blockAnchor: null });
  assert.deepEqual(show(p2.dstChildren!, p2.dstBreaks!), ['default:xc', 'iconRow:yz']);
  const p3 = planDrop({ x: 'c', src, dst });
  assert.deepEqual(show(p3.dstChildren!, p3.dstBreaks!), ['default:x', 'iconRow:yzc']);
});

// ---- index の換算（バー / » メニュー / 同じ親の前方・後方） ----

const BAR = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

test('insertIndex：前半なら項目の位置、後半なら次の位置', () => {
  assert.equal(insertIndex(2, true), 2);
  assert.equal(insertIndex(2, false), 3);
});

test('insertIndex：» メニューの index はバーとしての index に換算（表示中が 4 件）', () => {
  assert.equal(insertIndex(0, true, 4), 4);
  assert.equal(insertIndex(1, false, 4), 6);
});

test('simulateMove：前方へ（後ろの項目を前へ）', () => {
  assert.deepEqual(simulateMove(BAR, 'f', insertIndex(1, true)), ['a', 'f', 'b', 'c', 'd', 'e', 'g']);
});

test('simulateMove：後方へ（前の項目を後ろへ）。取り除く前の位置で数える', () => {
  assert.deepEqual(simulateMove(BAR, 'b', insertIndex(4, false)), ['a', 'c', 'd', 'e', 'b', 'f', 'g']);
  assert.deepEqual(simulateMove(BAR, 'b', insertIndex(6, false)), ['a', 'c', 'd', 'e', 'f', 'g', 'b']);
  assert.deepEqual(simulateMove(BAR, 'b'), ['a', 'c', 'd', 'e', 'f', 'g', 'b']);
});

test('simulateMove：自分の直前・直後に落とすと並びは変わらない', () => {
  assert.deepEqual(simulateMove(BAR, 'c', insertIndex(2, true)), BAR);
  assert.deepEqual(simulateMove(BAR, 'c', insertIndex(2, false)), BAR);
  assert.deepEqual(simulateMove(BAR, 'c', insertIndex(1, false)), BAR);
});

test('planDrop：» メニュー内での並べ替え（バーとして換算）', () => {
  // 表示中 4 件（a..d）、» に e,f,g。» 内で g を e の前へ
  const p = planDrop({ x: 'g', src: { children: BAR, breaks: [] }, index: insertIndex(0, true, 4) });
  assert.equal(p.reorder, true);
  assert.deepEqual(p.srcChildren, ['a', 'b', 'c', 'd', 'g', 'e', 'f']);
  assert.deepEqual(p.srcBreaks, []);
});

test('planDrop：パネルからバーへ → 移動元フォルダの目印は次の項目へ', () => {
  const src = { children: C, breaks: [{ anchor: 'c', mode: 'grid', title: 'G' } as Break] };
  const p = planDrop({ x: 'c', src, dst: { children: ['p', 'q', 'r'], breaks: [] }, index: 2 });
  assert.deepEqual(p.dstChildren, ['p', 'q', 'c', 'r']);
  assert.deepEqual(p.dstBreaks, []);
  assert.deepEqual(show(p.srcChildren, p.srcBreaks), ['default:ab', 'grid(G):def']);
});

test('planDrop：バーからパネルのブロック先頭へ → 目印を付け替える', () => {
  const dst = { children: C, breaks: [{ anchor: 'd', mode: 'iconRow' } as Break] };
  const p = planDrop({ x: 'q', src: { children: ['p', 'q', 'r'], breaks: [] }, dst, index: 3, blockAnchor: 'd' });
  assert.deepEqual(p.srcChildren, ['p', 'r']);
  assert.deepEqual(show(p.dstChildren!, p.dstBreaks!), ['default:abc', 'iconRow:qdef']);
});

console.log(`\n${passed} tests passed`);
