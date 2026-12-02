// ページ / フォルダの追加（作る位置・入力の整え方・区切り・元に戻す / やり直すの計画）のテスト（`bun run test`）
import assert from 'node:assert/strict';
import { computeBlocks, type Break } from '../src/lib/repair.ts';
import { addPosition, planDrop } from '../src/lib/ops.ts';
import { bookmarkUrl, newPageInput } from '../src/lib/favPure.ts';
import { planReplay, remapOps, type BmOp } from '../src/lib/undoPlan.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const C = ['a', 'b', 'c', 'd', 'e'];
// default:ab / grid:cde
const B: Break[] = [{ anchor: 'c', mode: 'grid' }];
const at = (after?: string, folderId = 'f') => addPosition({ folderId, children: C, after, rootId: '0', fallbackFolderId: '1' });
const show = (children: readonly string[], breaks: readonly Break[]): string[] =>
  computeBlocks(children, breaks).map((b) => `${b.brk ? b.brk.mode : 'default'}:${b.items.join('')}`);

/** createBookmarkAt と同じく、作った項目を別フォルダから持ってきたものとして区切りを決める */
const insert = (index: number | undefined) => {
  const p = planDrop({ x: 'n', src: { children: ['n'], breaks: [] }, dst: { children: C, breaks: B }, index, blockAnchor: null });
  return show(p.dstChildren!, p.dstBreaks!);
};

test('項目を右クリック：そのすぐ後ろ', () => {
  assert.deepEqual(at('a'), { folderId: 'f', index: 1 });
  assert.deepEqual(at('c'), { folderId: 'f', index: 3 });
});

test('最後の項目・余白・見つからない項目：末尾', () => {
  assert.deepEqual(at('e'), { folderId: 'f' });
  assert.deepEqual(at(), { folderId: 'f' });
  assert.deepEqual(at('zz'), { folderId: 'f' });
});

test('最上位のフォルダ（その他のブックマーク）の後ろ：バーの末尾', () => {
  assert.deepEqual(at('2', '0'), { folderId: '1' });
});

test('ブロックの末尾の項目の後ろに作ると、同じブロックに入る（区切りは動かさない）', () => {
  // b の後ろ（= 次のブロックの先頭 c の手前）
  assert.deepEqual(insert(at('b').index), ['default:abn', 'grid:cde']);
  assert.deepEqual(insert(at('c').index), ['default:ab', 'grid:cnde']);
  assert.deepEqual(insert(at('e').index), ['default:ab', 'grid:cden']);
});

test('URL の入力：整える・ブックマークレットはそのまま・不正なら null', () => {
  assert.equal(bookmarkUrl(' example.com '), 'https://example.com/');
  assert.equal(bookmarkUrl('javascript:alert(1 + 2)'), 'javascript:alert(1 + 2)');
  assert.equal(bookmarkUrl('javascript:'), null);
  assert.equal(bookmarkUrl(''), null);
  assert.equal(bookmarkUrl('not a url'), null);
});

test('ページの追加：名前が空ならホスト名（ブックマークレットは空のまま）', () => {
  assert.deepEqual(newPageInput('', 'www.example.com/x'), { title: 'example.com', url: 'https://www.example.com/x' });
  assert.deepEqual(newPageInput('  Ex  ', 'example.com'), { title: 'Ex', url: 'https://example.com/' });
  assert.deepEqual(newPageInput('', 'javascript:void 0'), { title: '', url: 'javascript:void 0' });
  assert.equal(newPageInput('Ex', 'a b'), null);
});

test('フォルダの作成を元に戻す（削除）→ やり直す（url なしで作り直す）→ 続く名前の変更も付け替える', () => {
  const ops: BmOp[] = [{ kind: 'create', id: 'n', parentId: 'f', index: 2, title: 'New folder' }];
  const u = planReplay(ops, 'undo', { f: ['a', 'b', 'n', 'c'] }, {});
  assert.ok(u.ok);
  assert.deepEqual(u.steps, [{ kind: 'remove', id: 'n' }]);
  assert.deepEqual(u.children.f, ['a', 'b', 'c']);
  const r = planReplay(ops, 'redo', { f: ['a', 'b', 'c'] }, {});
  assert.ok(r.ok);
  assert.deepEqual(r.steps, [{ kind: 'create', id: 'n', parentId: 'f', index: 2, title: 'New folder' }]);
  assert.ok(!('url' in r.steps[0]));
  const rename: BmOp[] = [{ kind: 'rename', id: 'n', from: 'New folder', to: 'Work' }];
  assert.deepEqual(remapOps(rename, { n: 'n2' }), [{ kind: 'rename', id: 'n2', from: 'New folder', to: 'Work' }]);
});

console.log(`\n${passed} tests passed`);
