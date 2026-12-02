// 削除（区切りの引き継ぎ・元に戻す / やり直すの計画・ID の付け替え）のテスト（`bun run test`）
import assert from 'node:assert/strict';
import { computeBlocks, type Break } from '../src/lib/repair.ts';
import { planRemove } from '../src/lib/ops.ts';
import { involvedParents, planReplay, remapOps, sameTree, toBmTree, treeIds, type BmOp, type BmTree } from '../src/lib/undoPlan.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

const C = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const show = (children: readonly string[], breaks: Break[]): string[] =>
  computeBlocks(children, breaks).map((b) => `${b.brk ? b.brk.mode : 'default'}${b.brk?.title ? `(${b.brk.title})` : ''}:${b.items.join('')}`);

// default:ab / grid(G):cde / iconRow:fgh
const B: Break[] = [
  { anchor: 'c', mode: 'grid', title: 'G' },
  { anchor: 'f', mode: 'iconRow' },
];

test('ブロックの先頭を削除すると、区切りは次の項目へ引き継ぐ', () => {
  const r = planRemove(C, B, ['c']);
  assert.deepEqual(r.children, ['a', 'b', 'd', 'e', 'f', 'g', 'h']);
  assert.deepEqual(show(r.children, r.breaks), ['default:ab', 'grid(G):de', 'iconRow:fgh']);
});

test('ブロックの途中を削除しても区切りは変わらない', () => {
  const r = planRemove(C, B, ['d']);
  assert.deepEqual(show(r.children, r.breaks), ['default:ab', 'grid(G):ce', 'iconRow:fgh']);
});

test('ブロック全体を削除すると区切りも消える', () => {
  const r = planRemove(C, B, ['c', 'd', 'e']);
  assert.deepEqual(show(r.children, r.breaks), ['default:ab', 'iconRow:fgh']);
});

test('範囲が区切りをまたぐと、最後の区切りを範囲の直後へ引き継ぐ', () => {
  const r = planRemove(C, B, ['b', 'c', 'd', 'e', 'f']);
  assert.deepEqual(show(r.children, r.breaks), ['default:a', 'iconRow:gh']);
  const r2 = planRemove(C, B, ['b', 'c']);
  assert.deepEqual(show(r2.children, r2.breaks), ['default:a', 'grid(G):de', 'iconRow:fgh']);
});

test('末尾のブロックの項目をすべて削除', () => {
  const r = planRemove(C, B, ['f', 'g', 'h']);
  assert.deepEqual(show(r.children, r.breaks), ['default:ab', 'grid(G):cde']);
});

// ---- 元に戻す / やり直す ----

const folderTree: BmTree = {
  id: 'c',
  title: 'C',
  children: [
    { id: 'c1', title: 'C1', url: 'https://c1.example/' },
    { id: 'c2', title: 'C2', children: [{ id: 'c21', title: 'C21', url: 'https://c21.example/' }] },
  ],
};
const bTree: BmTree = { id: 'b', title: 'B', url: 'https://b.example/' };

test('範囲の削除を元に戻す（中身ごと作り直す）→ やり直す', () => {
  // b, c を順に削除（どちらも index 1 で削除）
  const ops: BmOp[] = [
    { kind: 'remove', id: 'b', parentId: 'f', index: 1, tree: bTree },
    { kind: 'remove', id: 'c', parentId: 'f', index: 1, tree: folderTree },
  ];
  const u = planReplay(ops, 'undo', { f: ['a', 'd'] }, {});
  assert.ok(u.ok);
  assert.deepEqual(u.steps, [
    { kind: 'restore', parentId: 'f', index: 1, tree: folderTree },
    { kind: 'restore', parentId: 'f', index: 1, tree: bTree },
  ]);
  assert.deepEqual(u.children.f, ['a', 'b', 'c', 'd']);
  const r = planReplay(ops, 'redo', { f: ['a', 'b', 'c', 'd'] }, {}, { trees: { b: bTree, c: folderTree } });
  assert.ok(r.ok);
  assert.deepEqual(r.steps, [
    { kind: 'remove', id: 'b' },
    { kind: 'remove', id: 'c', folder: true },
  ]);
  assert.deepEqual(r.children.f, ['a', 'd']);
  assert.deepEqual(involvedParents(ops), ['f']);
});

test('やり直しの確認の失敗：位置・中身が外で変わった', () => {
  const ops: BmOp[] = [{ kind: 'remove', id: 'c', parentId: 'f', index: 1, tree: folderTree }];
  assert.equal(planReplay(ops, 'redo', { f: ['c', 'a'] }, {}, { trees: { c: folderTree } }).ok, false);
  const changed: BmTree = { ...folderTree, children: folderTree.children!.slice(1) };
  assert.equal(planReplay(ops, 'redo', { f: ['a', 'c'] }, {}, { trees: { c: changed } }).ok, false);
  assert.equal(planReplay(ops, 'redo', { f: ['a', 'c'] }, {}, { trees: {} }).ok, false);
  // 元に戻す：親が無い / 位置が範囲外
  assert.equal(planReplay(ops, 'undo', {}, {}).ok, false);
  assert.equal(planReplay(ops, 'undo', { f: [] }, {}).ok, false);
});

test('URL の変更を元に戻す → やり直す、外で変わっていたら失敗', () => {
  const ops: BmOp[] = [{ kind: 'url', id: 'a', from: 'https://old/', to: 'https://new/' }];
  const u = planReplay(ops, 'undo', {}, {}, { urls: { a: 'https://new/' } });
  assert.ok(u.ok);
  assert.deepEqual(u.steps, [{ kind: 'setUrl', id: 'a', url: 'https://old/' }]);
  const r = planReplay(ops, 'redo', {}, {}, { urls: { a: 'https://old/' } });
  assert.ok(r.ok);
  assert.deepEqual(r.steps, [{ kind: 'setUrl', id: 'a', url: 'https://new/' }]);
  assert.equal(planReplay(ops, 'undo', {}, {}, { urls: { a: 'https://other/' } }).ok, false);
});

test('作り直したフォルダの ID を、木の中身・親フォルダの ID も含めて付け替える', () => {
  const map = { c: 'C', c2: 'C2', c21: 'C21' };
  const ops: BmOp[] = [
    { kind: 'move', id: 'c21', from: { parentId: 'c2', index: 0 }, to: { parentId: 'c', index: 0 } },
    { kind: 'create', id: 'n', parentId: 'c', index: 0, title: 'N', url: 'u' },
    { kind: 'remove', id: 'c', parentId: 'f', index: 1, tree: folderTree },
  ];
  const r = remapOps(ops, map);
  assert.deepEqual(r[0], { kind: 'move', id: 'C21', from: { parentId: 'C2', index: 0 }, to: { parentId: 'C', index: 0 } });
  assert.equal(r[1].kind === 'create' && r[1].parentId, 'C');
  assert.ok(r[2].kind === 'remove');
  if (r[2].kind === 'remove') {
    assert.equal(r[2].id, 'C');
    assert.equal(r[2].parentId, 'f');
    assert.deepEqual(treeIds(r[2].tree), ['C', 'c1', 'C2', 'C21']);
  }
  assert.deepEqual(treeIds(folderTree), ['c', 'c1', 'c2', 'c21']); // 元は変えない
});

test('toBmTree / sameTree', () => {
  const raw = {
    id: 'c',
    title: 'C',
    index: 1,
    children: [
      { id: 'c1', title: 'C1', url: 'https://c1.example/' },
      { id: 'c2', title: 'C2', children: [{ id: 'c21', title: 'C21', url: 'https://c21.example/' }] },
    ],
  };
  const t = toBmTree(raw);
  assert.deepEqual(t, folderTree);
  assert.ok(sameTree(t, folderTree));
  assert.equal(sameTree(t, { ...folderTree, title: 'X' }), false);
  assert.equal(sameTree({ id: 'e', title: '', children: [] }, { id: 'e', title: '', url: '' }), false);
});

console.log(`\n${passed} tests passed`);
