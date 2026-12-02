// 元に戻す / やり直す（Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y）。履歴は新しいタブを開いている間だけ（メモリ上）。
// 1 件 = ユーザーの操作 1 回。レイアウト（影響したフォルダの layout と decor）の変更前後と、
// ブックマークの操作（move / 名前・URL の変更 / 作成 / 削除。Chrome で確定した位置）を記録する。
import { batch } from 'solid-js';
import { applyLocalOrder, bm, loadNodes, refreshBookmarks, setAllNodes } from './bookmarks';
import type { Decor, FolderLayout } from './repair';
import { clearSelection, toast } from './ui';
import { t, type MessageKey } from '../i18n';
import {
  involvedParents,
  planReplay,
  remapKeys,
  remapLayout,
  remapOps,
  removedIds,
  renamedIds,
  toBmTree,
  urlChangedIds,
  type BmOp,
  type BmTree,
} from './undoPlan';

export type { BmOp } from './undoPlan';

/** layout.ts から登録してもらう、レイアウトの読み書き（循環 import を避けるため） */
export interface LayoutAccess {
  snapshot(): { layout: Record<string, FolderLayout>; decor: Record<string, Decor> };
  apply(layouts: Record<string, FolderLayout | null>, decors: Record<string, Decor | null>): void;
  lock(folders: readonly string[]): void;
  unlock(folders: readonly string[]): void;
}

let access: LayoutAccess | null = null;
export function registerLayoutAccess(a: LayoutAccess) {
  access = a;
}

/** レイアウト以外で履歴に含める状態（お気に入りなど）。丸ごとのスナップショットを比べる */
export interface ExtraAccess {
  snapshot(): unknown;
  apply(v: unknown): void;
}
const extras: Record<string, ExtraAccess> = {};
export function registerExtraState(name: string, a: ExtraAccess) {
  extras[name] = a;
}

type Snap = ReturnType<LayoutAccess['snapshot']> & { extras: Record<string, unknown> };
const takeSnapshot = (): Snap => ({
  ...access!.snapshot(),
  extras: Object.fromEntries(Object.entries(extras).map(([k, a]) => [k, a.snapshot()])),
});

/** name の状態を含む履歴を捨てる（他の端末からの変更などで整合が取れなくなったとき） */
export function discardHistoryOf(name: string) {
  const keep = (e: Entry) => !(name in e.extras);
  const u = undoStack.filter(keep);
  const r = redoStack.filter(keep);
  undoStack.splice(0, undoStack.length, ...u);
  redoStack.splice(0, redoStack.length, ...r);
}

interface Change<T> {
  before: T | null;
  after: T | null;
}

interface Entry {
  label: MessageKey;
  layouts: Record<string, Change<FolderLayout>>;
  decors: Record<string, Change<Decor>>;
  extras: Record<string, Change<unknown>>;
  ops: BmOp[];
  /** 同じキーの連続した記録は 1 件にまとめる（ポップオーバーでの見出しの入力など） */
  mergeKey?: string;
}

const LIMIT = 100;
const undoStack: Entry[] = [];
const redoStack: Entry[] = [];

let tx: {
  depth: number;
  label: MessageKey;
  mergeKey?: string;
  before: Snap;
  ops: BmOp[];
  aborted: boolean;
} | null = null;
/** 取り消し / やり直しの実行中（この間の変更は記録しない） */
let replaying = false;
let busy = false;

// ---- 記録 ----

/** 記録を始める。入れ子になったら外側の 1 件にまとめる */
export function beginRecord(label: MessageKey, mergeKey?: string) {
  if (replaying || !access) return;
  if (tx) {
    tx.depth++;
    return;
  }
  tx = { depth: 1, label, mergeKey, before: takeSnapshot(), ops: [], aborted: false };
}

/** ブックマークの操作を今の記録に加える */
export function addOps(...ops: BmOp[]) {
  if (tx) tx.ops.push(...ops);
}

/** 失敗した操作の記録を捨てる */
export function abortRecord() {
  if (tx) tx.aborted = true;
}

export function commitRecord() {
  if (!tx) return;
  if (--tx.depth > 0) return;
  const t = tx;
  tx = null;
  if (t.aborted || !access) return;
  finalize(t.label, t.mergeKey, t.before, takeSnapshot(), t.ops);
}

/** 同期の操作を 1 件として記録する */
export function record<T>(label: MessageKey, fn: () => T, mergeKey?: string): T {
  beginRecord(label, mergeKey);
  try {
    return fn();
  } finally {
    commitRecord();
  }
}

/** 区切り・幅だけを比べる（snapshot の違いは修復の範囲なので記録しない） */
const layoutKey = (l: FolderLayout | undefined) => (l ? JSON.stringify({ w: l.width ?? null, b: l.breaks }) : 'null');

function finalize(
  label: MessageKey,
  mergeKey: string | undefined,
  before: Snap,
  after: Snap,
  ops: BmOp[],
) {
  const layouts: Entry['layouts'] = {};
  for (const f of new Set([...Object.keys(before.layout), ...Object.keys(after.layout)])) {
    if (layoutKey(before.layout[f]) !== layoutKey(after.layout[f]))
      layouts[f] = { before: before.layout[f] ?? null, after: after.layout[f] ?? null };
  }
  const decors: Entry['decors'] = {};
  for (const id of new Set([...Object.keys(before.decor), ...Object.keys(after.decor)])) {
    if (JSON.stringify(before.decor[id] ?? null) !== JSON.stringify(after.decor[id] ?? null))
      decors[id] = { before: before.decor[id] ?? null, after: after.decor[id] ?? null };
  }
  const ex: Entry['extras'] = {};
  for (const k of Object.keys(extras)) {
    if (JSON.stringify(before.extras[k] ?? null) !== JSON.stringify(after.extras[k] ?? null))
      ex[k] = { before: before.extras[k] ?? null, after: after.extras[k] ?? null };
  }
  if (!Object.keys(layouts).length && !Object.keys(decors).length && !Object.keys(ex).length && !ops.length) return;

  const top = undoStack[undoStack.length - 1];
  redoStack.length = 0;
  if (mergeKey && top?.mergeKey === mergeKey && !ops.length && !top.ops.length) {
    for (const [f, c] of Object.entries(layouts)) top.layouts[f] = { before: top.layouts[f]?.before ?? c.before, after: c.after };
    for (const [id, c] of Object.entries(decors))
      top.decors[id] = { before: top.decors[id] ? top.decors[id].before : c.before, after: c.after };
    for (const [k, c] of Object.entries(ex)) top.extras[k] = { before: top.extras[k] ? top.extras[k].before : c.before, after: c.after };
    return;
  }
  undoStack.push({ label, layouts, decors, extras: ex, ops, mergeKey });
  if (undoStack.length > LIMIT) undoStack.shift();
}

export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;

function clearHistory() {
  undoStack.length = 0;
  redoStack.length = 0;
}

// ---- 取り消し / やり直し ----

export async function undo() {
  await run('undo');
}

export async function redo() {
  await run('redo');
}

async function run(dir: 'undo' | 'redo') {
  if (busy || !access || tx) return;
  const from = dir === 'undo' ? undoStack : redoStack;
  const to = dir === 'undo' ? redoStack : undoStack;
  const e = from[from.length - 1];
  if (!e) return;
  busy = true;
  try {
    const ok = await replay(e, dir);
    if (!ok) return;
    from.pop();
    to.push(e);
    toast(t(dir === 'undo' ? 'undo.done' : 'redo.done', { label: t(e.label) }));
  } finally {
    busy = false;
  }
}

/** 作り直したブックマークの ID を、履歴全体で付け替える */
function remapHistory(map: Record<string, string>) {
  const remapChange = (c: Change<FolderLayout>): Change<FolderLayout> => ({
    before: c.before && remapLayout(c.before, map),
    after: c.after && remapLayout(c.after, map),
  });
  for (const e of [...undoStack, ...redoStack]) {
    e.ops = remapOps(e.ops, map);
    e.layouts = Object.fromEntries(Object.entries(remapKeys(e.layouts, map)).map(([f, c]) => [f, remapChange(c)]));
    e.decors = remapKeys(e.decors, map);
  }
}

/** 削除した項目を中身ごと作り直す（作り直した ID を idMap に入れる） */
async function createTree(parentId: string, index: number, tree: BmTree, idMap: Record<string, string>) {
  const n = await chrome.bookmarks.create({ parentId, index, title: tree.title, url: tree.url });
  if (n.id !== tree.id) idMap[tree.id] = n.id;
  for (const [k, c] of (tree.children ?? []).entries()) await createTree(n.id, k, c, idMap);
}

async function replay(e: Entry, dir: 'undo' | 'redo'): Promise<boolean> {
  const a = access!;
  const pick = <T,>(c: Change<T>) => (dir === 'undo' ? c.before : c.after);

  // ブックマークの操作があれば、今の状態が記録どおりかを確かめる
  let plan: ReturnType<typeof planReplay> | null = null;
  const parents = involvedParents(e.ops);
  if (e.ops.length) {
    try {
      const children: Record<string, string[]> = {};
      for (const p of parents) children[p] = (await chrome.bookmarks.getChildren(p)).map((n) => n.id);
      const titles: Record<string, string> = {};
      const rn = renamedIds(e.ops);
      if (rn.length) for (const n of await chrome.bookmarks.get(rn as [string, ...string[]])) titles[n.id] = n.title;
      const urls: Record<string, string> = {};
      const un = urlChangedIds(e.ops);
      if (un.length) for (const n of await chrome.bookmarks.get(un as [string, ...string[]])) urls[n.id] = n.url ?? '';
      // やり直しで削除する項目は、中身が記録と同じかを確かめる（元に戻した後に外で変わっていないか）
      const trees: Record<string, BmTree> = {};
      if (dir === 'redo') {
        for (const id of removedIds(e.ops)) {
          const [n] = await chrome.bookmarks.getSubTree(id).catch(() => []);
          if (n) trees[id] = toBmTree(n);
        }
      }
      plan = planReplay(e.ops, dir, children, titles, { urls, trees });
    } catch {
      plan = { ok: false, reason: 'not found' };
    }
    if (!plan.ok) {
      toast(t(dir === 'undo' ? 'undo.conflict' : 'redo.conflict'));
      clearHistory();
      return false;
    }
  }

  const layouts: Record<string, FolderLayout | null> = {};
  for (const [f, c] of Object.entries(e.layouts)) layouts[f] = pick(c);
  const decors: Record<string, Decor | null> = {};
  for (const [id, c] of Object.entries(e.decors)) decors[id] = pick(c);
  const lockSet = [...new Set([...parents, ...Object.keys(layouts)])];

  replaying = true;
  a.lock(lockSet);
  try {
    // 並び・レイアウトを同じ batch で先に反映する（途中の状態を描画させない）
    batch(() => {
      clearSelection();
      a.apply(layouts, decors);
      for (const [k, c] of Object.entries(e.extras)) extras[k]?.apply(pick(c));
      if (plan?.ok) {
        const moved = new Set(plan.steps.filter((s) => s.kind === 'move').map((s) => s.id));
        for (const [p, all] of Object.entries(plan.children)) {
          const ch = all.filter((id) => bm.nodes[id]); // 作り直す項目（まだ無い ID）は作成後の通知で入る
          applyLocalOrder(p, ch);
          for (const id of ch) if (moved.has(id)) applyLocalOrder(p, ch, id);
        }
      }
    });
    if (plan?.ok) {
      const idMap: Record<string, string> = {};
      const re = (id: string) => idMap[id] ?? id;
      for (const s of plan.steps) {
        if (s.kind === 'restore') {
          await createTree(re(s.parentId), s.index, s.tree, idMap);
          continue;
        }
        const id = re(s.id);
        if (s.kind === 'move') await chrome.bookmarks.move(id, { parentId: re(s.parentId), index: s.index });
        else if (s.kind === 'rename') await chrome.bookmarks.update(id, { title: s.title });
        else if (s.kind === 'setUrl') await chrome.bookmarks.update(id, { url: s.url });
        else if (s.kind === 'remove') await (s.folder ? chrome.bookmarks.removeTree(id) : chrome.bookmarks.remove(id));
        else {
          const n = await chrome.bookmarks.create({ parentId: re(s.parentId), index: s.index, title: s.title, url: s.url });
          if (n.id !== s.id) idMap[s.id] = n.id;
        }
      }
      if (Object.keys(idMap).length) {
        // 作り直した項目の ID で、履歴とこの記録のレイアウトを付け替えて反映し直す。
        // 先に反映した古い ID のキー（削除したフォルダのレイアウト・decor）は消す。
        // ブックマークの木も読み直して同じ batch で入れる（新しい ID の項目と区切りを同時に描画する）
        remapHistory(idMap);
        const ls: Record<string, FolderLayout | null> = {};
        for (const f of Object.keys(layouts)) if (idMap[f]) ls[f] = null;
        for (const [f, c] of Object.entries(e.layouts)) ls[f] = pick(c);
        const ds: Record<string, Decor | null> = {};
        for (const id of Object.keys(decors)) if (idMap[id]) ds[id] = null;
        for (const [id, c] of Object.entries(e.decors)) ds[id] = pick(c);
        const nodes = await loadNodes();
        batch(() => {
          setAllNodes(nodes);
          a.apply(ls, ds);
        });
      }
    }
    return true;
  } catch (err) {
    refreshBookmarks();
    toast(t(dir === 'undo' ? 'undo.failed' : 'redo.failed', { msg: err instanceof Error ? err.message : String(err) }));
    clearHistory();
    return false;
  } finally {
    a.unlock(lockSet);
    replaying = false;
  }
}
