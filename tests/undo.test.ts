// 元に戻す / やり直すの計画のテスト（`bun run test`）
import assert from 'node:assert/strict';
import { rangeMoveCalls, simulateMove } from '../src/lib/ops.ts';
import { planReplay, remapKeys, remapLayout, remapOps, type BmOp, type ReplayStep } from '../src/lib/undoPlan.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok - ${name}`);
}

type Tree = Record<string, string[]>;
const clone = (t: Tree): Tree => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, [...v]]));
const parentOf = (t: Tree, id: string) => Object.keys(t).find((k) => t[k].includes(id))!;

/** Chrome の chrome.bookmarks.move と同じ動き（同じ親では取り除く前の位置で数える） */
function chromeMove(t: Tree, id: string, dest: { parentId?: string; index?: number }) {
  const p = parentOf(t, id);
  const np = dest.parentId ?? p;
  if (np === p) {
    t[p] = simulateMove(t[p], id, dest.index);
    return;
  }
  t[p] = t[p].filter((x) => x !== id);
  t[np].splice(dest.index ?? t[np].length, 0, id);
}

/** 操作を実行しながら、Chrome で確定した位置を記録する（実装の記録と同じ方法） */
function runAndRecord(t: Tree, calls: { id: string; parentId?: string; index?: number }[]): BmOp[] {
  return calls.map((c) => {
    const fp = parentOf(t, c.id);
    const from = { parentId: fp, index: t[fp].indexOf(c.id) };
    chromeMove(t, c.id, c);
    const tp = parentOf(t, c.id);
    return { kind: 'move', id: c.id, from, to: { parentId: tp, index: t[tp].indexOf(c.id) } };
  });
}

function execute(t: Tree, steps: ReplayStep[]) {
  for (const s of steps) if (s.kind === 'move') chromeMove(t, s.id, { parentId: s.parentId, index: s.index });
}

const BASE: Tree = { f: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'], g: ['x', 'y', 'z'] };

test('単体の move（後方へ）を元に戻す → やり直す', () => {
  const t = clone(BASE);
  const ops = runAndRecord(t, [{ id: 'b', index: 6 }]);
  assert.deepEqual(t.f, ['a', 'c', 'd', 'e', 'f', 'b', 'g', 'h']);
  const u = planReplay(ops, 'undo', t, {});
  assert.ok(u.ok);
  execute(t, u.steps);
  assert.deepEqual(t, BASE);
  assert.deepEqual(u.children.f, BASE.f);
  const r = planReplay(ops, 'redo', t, {});
  assert.ok(r.ok);
  execute(t, r.steps);
  assert.deepEqual(t.f, ['a', 'c', 'd', 'e', 'f', 'b', 'g', 'h']);
});

test('単体の move（前方へ）を元に戻す', () => {
  const t = clone(BASE);
  const ops = runAndRecord(t, [{ id: 'g', index: 1 }]);
  const u = planReplay(ops, 'undo', t, {});
  assert.ok(u.ok);
  execute(t, u.steps);
  assert.deepEqual(t, BASE);
});

test('範囲の move（前方へ）を元に戻す → やり直す', () => {
  const t = clone(BASE);
  const calls = rangeMoveCalls(['e', 'f', 'g'], 4, 1);
  const ops = runAndRecord(t, calls);
  assert.deepEqual(t.f, ['a', 'e', 'f', 'g', 'b', 'c', 'd', 'h']);
  const after = clone(t);
  const u = planReplay(ops, 'undo', t, {});
  assert.ok(u.ok);
  execute(t, u.steps);
  assert.deepEqual(t, BASE);
  const r = planReplay(ops, 'redo', t, {});
  assert.ok(r.ok);
  execute(t, r.steps);
  assert.deepEqual(t, after);
});

test('範囲の move（後方へ）を元に戻す', () => {
  const t = clone(BASE);
  const ops = runAndRecord(t, rangeMoveCalls(['b', 'c'], 1, 7));
  assert.deepEqual(t.f, ['a', 'd', 'e', 'f', 'g', 'b', 'c', 'h']);
  const u = planReplay(ops, 'undo', t, {});
  assert.ok(u.ok);
  execute(t, u.steps);
  assert.deepEqual(t, BASE);
});

test('範囲の move（別フォルダへ）を元に戻す → やり直す', () => {
  const t = clone(BASE);
  const ops = runAndRecord(
    t,
    rangeMoveCalls(['c', 'd'], undefined, 1).map((c) => ({ ...c, parentId: 'g' })),
  );
  assert.deepEqual(t.g, ['x', 'c', 'd', 'y', 'z']);
  const after = clone(t);
  const u = planReplay(ops, 'undo', t, {});
  assert.ok(u.ok);
  execute(t, u.steps);
  assert.deepEqual(t, BASE);
  const r = planReplay(ops, 'redo', t, {});
  assert.ok(r.ok);
  execute(t, r.steps);
  assert.deepEqual(t, after);
});

test('名前の変更を元に戻す → やり直す', () => {
  const ops: BmOp[] = [{ kind: 'rename', id: 'a', from: '旧', to: '新' }];
  const u = planReplay(ops, 'undo', {}, { a: '新' });
  assert.ok(u.ok);
  assert.deepEqual(u.steps, [{ kind: 'rename', id: 'a', title: '旧' }]);
  const r = planReplay(ops, 'redo', {}, { a: '旧' });
  assert.ok(r.ok);
  assert.deepEqual(r.steps, [{ kind: 'rename', id: 'a', title: '新' }]);
});

test('確認の失敗：外で位置が変わった / 名前が変わった', () => {
  const t = clone(BASE);
  const ops = runAndRecord(t, [{ id: 'b', index: 6 }]);
  chromeMove(t, 'a', { index: 8 }); // 外で並びが変わる
  assert.equal(planReplay(ops, 'undo', t, {}).ok, false);
  const t2 = clone(BASE);
  const ops2 = runAndRecord(t2, [{ id: 'b', parentId: 'g', index: 0 }]);
  chromeMove(t2, 'b', { parentId: 'f', index: 0 }); // 外で別フォルダへ
  assert.equal(planReplay(ops2, 'undo', t2, {}).ok, false);
  const rn: BmOp[] = [{ kind: 'rename', id: 'a', from: '旧', to: '新' }];
  assert.equal(planReplay(rn, 'undo', {}, { a: '別の名前' }).ok, false);
});

test('やり直しの確認の失敗（元に戻した後に外で変わった）', () => {
  const t = clone(BASE);
  const ops = runAndRecord(t, [{ id: 'b', index: 6 }]);
  const u = planReplay(ops, 'undo', t, {});
  assert.ok(u.ok);
  execute(t, u.steps);
  chromeMove(t, 'b', { index: 0 });
  assert.equal(planReplay(ops, 'redo', t, {}).ok, false);
});

test('移動と名前の変更が混ざった履歴', () => {
  const t = clone(BASE);
  const ops: BmOp[] = [...runAndRecord(t, [{ id: 'h', index: 0 }]), { kind: 'rename', id: 'h', from: 'H', to: 'H2' }];
  const u = planReplay(ops, 'undo', t, { h: 'H2' });
  assert.ok(u.ok);
  assert.equal(u.steps[0].kind, 'rename');
  execute(t, u.steps);
  assert.deepEqual(t, BASE);
});

test('作成を元に戻す（削除）→ やり直す（作り直し）', () => {
  const t = clone(BASE);
  t.g.splice(1, 0, 'n');
  const ops: BmOp[] = [{ kind: 'create', id: 'n', parentId: 'g', index: 1, title: 'N', url: 'https://n.example/' }];
  const u = planReplay(ops, 'undo', t, {});
  assert.ok(u.ok);
  assert.deepEqual(u.steps, [{ kind: 'remove', id: 'n' }]);
  assert.deepEqual(u.children.g, BASE.g);
  t.g = t.g.filter((x) => x !== 'n');
  const r = planReplay(ops, 'redo', t, {});
  assert.ok(r.ok);
  assert.deepEqual(r.steps, [{ kind: 'create', id: 'n', parentId: 'g', index: 1, title: 'N', url: 'https://n.example/' }]);
  assert.deepEqual(r.children.g, ['x', 'n', 'y', 'z']);
});

test('作成した項目の位置が変わっていたら元に戻さない', () => {
  const t = clone(BASE);
  t.g.splice(1, 0, 'n');
  const ops: BmOp[] = [{ kind: 'create', id: 'n', parentId: 'g', index: 1, title: 'N', url: 'https://n.example/' }];
  chromeMove(t, 'n', { index: 0 });
  assert.equal(planReplay(ops, 'undo', t, {}).ok, false);
});

test('作り直した項目の ID を、操作・レイアウト・キーで付け替える', () => {
  const map = { n: 'n2' };
  const ops: BmOp[] = [
    { kind: 'create', id: 'n', parentId: 'g', index: 1, title: 'N', url: 'u' },
    { kind: 'rename', id: 'n', from: 'N', to: 'M' },
    { kind: 'rename', id: 'x', from: 'X', to: 'Y' },
  ];
  assert.deepEqual(
    remapOps(ops, map).map((o) => o.id),
    ['n2', 'n2', 'x'],
  );
  assert.deepEqual(remapLayout({ width: 300, breaks: [{ anchor: 'n', mode: 'grid' }], snapshot: ['x', 'n'] }, map), {
    width: 300,
    breaks: [{ anchor: 'n2', mode: 'grid' }],
    snapshot: ['x', 'n2'],
  });
  assert.deepEqual(remapKeys({ n: 1, x: 2 }, map), { n2: 1, x: 2 });
});

console.log(`\n${passed} tests passed`);
