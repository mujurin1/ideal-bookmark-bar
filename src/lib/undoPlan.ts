// 元に戻す / やり直すときの、ブックマーク操作の確認と逆操作の計画（純粋関数）
import type { FolderLayout } from './repair';

/** 削除したブックマーク / フォルダ（フォルダは中身も入れ子で持つ） */
export interface BmTree {
  id: string;
  title: string;
  /** フォルダは undefined */
  url?: string;
  /** フォルダの子（並び順） */
  children?: BmTree[];
}

/** 記録するブックマークの操作。index は Chrome で確定した位置（その操作の直前 / 直後） */
export type BmOp =
  | { kind: 'move'; id: string; from: { parentId: string; index: number }; to: { parentId: string; index: number } }
  | { kind: 'rename'; id: string; from: string; to: string }
  | { kind: 'url'; id: string; from: string; to: string }
  /** 作成（外からのリンクのドロップ・ページ / フォルダの追加。url が無ければフォルダ）。元に戻すと削除、やり直すと作り直す（ID は変わる） */
  | { kind: 'create'; id: string; parentId: string; index: number; title: string; url?: string }
  /** 削除（index は削除の直前の位置）。元に戻すと中身ごと作り直し（ID は変わる）、やり直すと削除 */
  | { kind: 'remove'; id: string; parentId: string; index: number; tree: BmTree };

/** 実行する手順（move の index は chrome.bookmarks.move にそのまま渡す値） */
export type ReplayStep =
  | { kind: 'move'; id: string; parentId: string; index: number }
  | { kind: 'rename'; id: string; title: string }
  | { kind: 'setUrl'; id: string; url: string }
  /** folder = true は chrome.bookmarks.removeTree（中身ごと） */
  | { kind: 'remove'; id: string; folder?: boolean }
  /** url が無ければフォルダ */
  | { kind: 'create'; id: string; parentId: string; index: number; title: string; url?: string }
  /** 削除した項目を中身ごと作り直す */
  | { kind: 'restore'; parentId: string; index: number; tree: BmTree };

/** planReplay に渡す、今の状態の確認用の情報 */
export interface ReplayState {
  /** URL の変更に関わる項目の今の URL */
  urls?: Record<string, string>;
  /** やり直しで削除する項目の今の中身（記録と同じでなければやり直さない） */
  trees?: Record<string, BmTree>;
}

export type ReplayPlan =
  | {
      ok: true;
      steps: ReplayStep[];
      /** 実行後の各フォルダの並び（楽観的更新用） */
      children: Record<string, string[]>;
    }
  | { ok: false; reason: string };

/** ops に関わるフォルダ */
export function involvedParents(ops: readonly BmOp[]): string[] {
  const s = new Set<string>();
  for (const op of ops) {
    if (op.kind === 'move') {
      s.add(op.from.parentId);
      s.add(op.to.parentId);
    } else if (op.kind === 'create' || op.kind === 'remove') s.add(op.parentId);
  }
  return [...s];
}

/** 名前の変更に関わる ID */
export const renamedIds = (ops: readonly BmOp[]) => ops.filter((o) => o.kind === 'rename').map((o) => o.id);
/** URL の変更に関わる ID */
export const urlChangedIds = (ops: readonly BmOp[]) => ops.filter((o) => o.kind === 'url').map((o) => o.id);
/** 削除に関わる ID */
export const removedIds = (ops: readonly BmOp[]) => ops.filter((o) => o.kind === 'remove').map((o) => o.id);

/** 木に含まれる全 ID（自身と中身すべて） */
export function treeIds(tree: BmTree): string[] {
  return [tree.id, ...(tree.children ?? []).flatMap(treeIds)];
}

/** chrome.bookmarks の木（getSubTree の結果）を BmTree に */
export function toBmTree(n: { id: string; title?: string; url?: string; children?: readonly unknown[] }): BmTree {
  const t: BmTree = { id: n.id, title: n.title ?? '' };
  if (n.url !== undefined) t.url = n.url;
  else t.children = ((n.children ?? []) as (typeof n)[]).map(toBmTree);
  return t;
}

/** 2 つの木が同じか（ID・名前・URL・並び） */
export function sameTree(a: BmTree | undefined, b: BmTree | undefined): boolean {
  if (!a || !b) return false;
  if (a.id !== b.id || a.title !== b.title || a.url !== b.url) return false;
  const ac = a.children ?? [];
  const bc = b.children ?? [];
  return (a.children === undefined) === (b.children === undefined) && ac.length === bc.length && ac.every((c, i) => sameTree(c, bc[i]));
}

/**
 * 元に戻す（undo：新しい順に to → from）/ やり直す（redo：古い順に from → to）の計画。
 * 各操作の前に、今の状態（シミュレーション上）が期待どおり（undo は to、redo は from）かを確かめ、
 * 1 つでも違えば ok: false。
 * move の index は Chrome の数え方（同じ親の中では取り除く前の位置で数える）に換算する。
 */
export function planReplay(
  ops: readonly BmOp[],
  dir: 'undo' | 'redo',
  children: Record<string, readonly string[]>,
  titles: Record<string, string>,
  extra: ReplayState = {},
): ReplayPlan {
  const state: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(children)) state[k] = [...v];
  const t = { ...titles };
  const u = { ...extra.urls };
  const steps: ReplayStep[] = [];
  const seq = dir === 'undo' ? [...ops].reverse() : [...ops];

  for (const op of seq) {
    if (op.kind === 'rename') {
      const expect = dir === 'undo' ? op.to : op.from;
      const next = dir === 'undo' ? op.from : op.to;
      if (t[op.id] !== expect) return { ok: false, reason: `title changed: ${op.id}` };
      t[op.id] = next;
      steps.push({ kind: 'rename', id: op.id, title: next });
      continue;
    }
    if (op.kind === 'url') {
      const expect = dir === 'undo' ? op.to : op.from;
      const next = dir === 'undo' ? op.from : op.to;
      if (u[op.id] !== expect) return { ok: false, reason: `url changed: ${op.id}` };
      u[op.id] = next;
      steps.push({ kind: 'setUrl', id: op.id, url: next });
      continue;
    }
    if (op.kind === 'remove') {
      const arr = state[op.parentId];
      if (!arr) return { ok: false, reason: `folder not found: ${op.parentId}` };
      if (dir === 'undo') {
        if (op.index > arr.length) return { ok: false, reason: `index out of range: ${op.id}` };
        arr.splice(op.index, 0, op.id);
        steps.push({ kind: 'restore', parentId: op.parentId, index: op.index, tree: op.tree });
      } else {
        if (arr[op.index] !== op.id) return { ok: false, reason: `position changed: ${op.id}` };
        // 中身が外で変わっていたら、消すと元に戻せなくなるのでやめる
        if (extra.trees && !sameTree(extra.trees[op.id], op.tree)) return { ok: false, reason: `contents changed: ${op.id}` };
        arr.splice(op.index, 1);
        steps.push(op.tree.url === undefined ? { kind: 'remove', id: op.id, folder: true } : { kind: 'remove', id: op.id });
      }
      continue;
    }
    if (op.kind === 'create') {
      const arr = state[op.parentId];
      if (!arr) return { ok: false, reason: `folder not found: ${op.parentId}` };
      if (dir === 'undo') {
        if (arr[op.index] !== op.id) return { ok: false, reason: `position changed: ${op.id}` };
        arr.splice(op.index, 1);
        steps.push({ kind: 'remove', id: op.id });
      } else {
        if (op.index > arr.length) return { ok: false, reason: `index out of range: ${op.id}` };
        arr.splice(op.index, 0, op.id);
        const { id, parentId, index, title, url } = op;
        steps.push(url === undefined ? { kind: 'create', id, parentId, index, title } : { kind: 'create', id, parentId, index, title, url });
      }
      continue;
    }
    const cur = dir === 'undo' ? op.to : op.from;
    const target = dir === 'undo' ? op.from : op.to;
    const arr = state[cur.parentId];
    if (!arr || arr[cur.index] !== op.id) return { ok: false, reason: `position changed: ${op.id}` };
    const dst = state[target.parentId];
    if (!dst) return { ok: false, reason: `folder not found: ${target.parentId}` };
    arr.splice(cur.index, 1);
    if (target.index > dst.length) return { ok: false, reason: `index out of range: ${op.id}` };
    dst.splice(target.index, 0, op.id);
    // 同じ親で後ろへ動かすときは、取り除く前の位置で数えるので +1
    const index = cur.parentId === target.parentId && target.index > cur.index ? target.index + 1 : target.index;
    steps.push({ kind: 'move', id: op.id, parentId: target.parentId, index });
  }
  return { ok: true, steps, children: state };
}

// ---- 作り直したブックマークの ID の付け替え（やり直しで作成をやり直すと ID が変わるため） ----

const re = (map: Readonly<Record<string, string>>, id: string) => map[id] ?? id;

function remapTree(t: BmTree, map: Readonly<Record<string, string>>): BmTree {
  const out: BmTree = { ...t, id: re(map, t.id) };
  if (t.children) out.children = t.children.map((c) => remapTree(c, map));
  return out;
}

/** 操作の ID を付け替える（親フォルダの ID・削除した木の中身も。フォルダを作り直すと中身の親も変わるため） */
export function remapOps(ops: readonly BmOp[], map: Readonly<Record<string, string>>): BmOp[] {
  return ops.map((o): BmOp => {
    switch (o.kind) {
      case 'move':
        return {
          ...o,
          id: re(map, o.id),
          from: { ...o.from, parentId: re(map, o.from.parentId) },
          to: { ...o.to, parentId: re(map, o.to.parentId) },
        };
      case 'create':
        return { ...o, id: re(map, o.id), parentId: re(map, o.parentId) };
      case 'remove':
        return { ...o, id: re(map, o.id), parentId: re(map, o.parentId), tree: remapTree(o.tree, map) };
      default:
        return { ...o, id: re(map, o.id) };
    }
  });
}

export function remapLayout(l: FolderLayout, map: Readonly<Record<string, string>>): FolderLayout {
  return { ...l, breaks: l.breaks.map((b) => ({ ...b, anchor: re(map, b.anchor) })), snapshot: l.snapshot.map((id) => re(map, id)) };
}

/** キーが ID のもの（layout のフォルダ ID、decor のブックマーク ID）のキーを付け替える */
export function remapKeys<T>(rec: Readonly<Record<string, T>>, map: Readonly<Record<string, string>>): Record<string, T> {
  return Object.fromEntries(Object.entries(rec).map(([k, v]) => [re(map, k), v]));
}

