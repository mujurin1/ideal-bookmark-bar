// レイアウト情報（区切り・幅・強調）の Solid store と chrome.storage.local への保存
import { batch } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import { addLocalNode, applyLocalOrder, refreshBookmarks } from './bookmarks';
import {
  repairLayout,
  sanitizeDecors,
  sanitizeLayouts,
  type Break,
  type Decor,
  type DecorColor,
  type FolderLayout,
} from './repair';
import { mergeBlock, planDrop, planRangeDrop, planRemove, setBlockMode, setItemMode, setRangeMode, sortBreaks, splitAt, type DropPlan } from './ops';
import { closeMenusFrom, setUi, ui } from './ui';
import type { MessageKey } from '../i18n';
import { abortRecord, addOps, beginRecord, commitRecord, record, registerLayoutAccess, type BmOp } from './history';
import { toBmTree, treeIds } from './undoPlan';

const MODE_LABEL_KEYS: Record<BlockMode, MessageKey> = { list: 'label.mode.list', grid: 'label.mode.grid', iconRow: 'label.mode.iconRow' };
import type { BlockMode } from './repair';

export type { Break, BlockMode, Decor, DecorColor, FolderLayout } from './repair';
export { DECOR_COLORS } from './repair';

interface LayoutState {
  layout: Record<string, FolderLayout>;
  decor: Record<string, Decor>;
  loaded: boolean;
}

const [state, setState] = createStore<LayoutState>({ layout: {}, decor: {}, loaded: false });
export const layoutState = state;

type Key = 'layout' | 'decor';

const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(unwrap(v))) as T;

// 自分で書いた値が storage.onChanged で戻ってきたときに無視するための記録
const lastWritten: Partial<Record<Key, string>> = {};
const pending = new Set<Key>();
let saveTimer: number | undefined;

function scheduleSave(key: Key) {
  if (suspended) return;
  pending.add(key);
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flush, 250);
}

function flush() {
  if (suspended) return;
  const items: Record<string, unknown> = {};
  for (const k of pending) {
    const v = plain(state[k]);
    lastWritten[k] = JSON.stringify(v);
    items[k] = v;
  }
  pending.clear();
  if (Object.keys(items).length) void chrome.storage.local.set(items);
}

// タブを閉じる直前の書き込み漏れを防ぐ
window.addEventListener('pagehide', () => {
  if (pending.size) flush();
});

export async function initLayout() {
  const r = (await chrome.storage.local.get(['layout', 'decor'])) as Record<string, unknown>;
  setState({ layout: sanitizeLayouts(r.layout), decor: sanitizeDecors(r.decor), loaded: true });

  // 他のタブでの変更を反映
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.layout && !pending.has('layout')) {
      const s = JSON.stringify(changes.layout.newValue ?? {});
      if (s !== lastWritten.layout) setState('layout', reconcile(sanitizeLayouts(changes.layout.newValue)));
    }
    if (changes.decor && !pending.has('decor')) {
      const s = JSON.stringify(changes.decor.newValue ?? {});
      if (s !== lastWritten.decor) setState('decor', reconcile(sanitizeDecors(changes.decor.newValue)));
    }
  });
}

// 自分で move している最中のフォルダ（修復より付け替え規則を優先するため、その間は修復しない）
const locked = new Set<string>();

/** フォルダ描画時に呼ぶ。区切りの修復と snapshot 更新（変更時のみ保存） */
export function repairFolder(folderId: string, children: readonly string[]) {
  if (!state.loaded || locked.has(folderId)) return;
  const prev = state.layout[folderId];
  if (!prev) return; // レイアウト未設定のフォルダは何も持たない
  const { layout, changed } = repairLayout(plain(prev), children);
  if (!changed) return;
  setState('layout', folderId, reconcile(layout));
  scheduleSave('layout');
}

// 元に戻す / やり直す用のレイアウトの読み書き
registerLayoutAccess({
  snapshot: () => ({ layout: plain(state.layout), decor: plain(state.decor) }),
  apply(layouts, decors) {
    batch(() => {
      for (const [f, l] of Object.entries(layouts)) setState('layout', f, l ? reconcile(l) : undefined!);
      for (const [id, d] of Object.entries(decors)) setState('decor', id, d ? reconcile(d) : undefined!);
    });
    scheduleSave('layout');
    scheduleSave('decor');
  },
  lock: (fs) => fs.forEach((f) => locked.add(f)),
  unlock: (fs) => fs.forEach((f) => locked.delete(f)),
});

/** Chrome で確定した位置 */
async function positionOf(id: string) {
  const [n] = await chrome.bookmarks.get(id);
  return { parentId: n.parentId!, index: n.index! };
}

function ensureLayout(folderId: string, children: readonly string[]) {
  if (!state.layout[folderId]) {
    setState('layout', folderId, { breaks: [], snapshot: [...children] });
  }
}

const breaksOf = (folderId: string): Break[] => plain(state.layout[folderId]?.breaks ?? []);

/** 区切りと snapshot を同時に更新して保存 */
export function commitBreaks(folderId: string, breaks: readonly Break[], children: readonly string[]) {
  const cur = state.layout[folderId];
  const sorted = sortBreaks(children, breaks);
  if (!cur && sorted.length === 0) return; // レイアウト未設定のまま
  const next: FolderLayout = { breaks: sorted, snapshot: [...children] };
  if (cur?.width !== undefined) next.width = cur.width;
  if (cur && JSON.stringify(plain(cur)) === JSON.stringify(next)) return;
  setState('layout', folderId, reconcile(next));
  scheduleSave('layout');
}

/** 右クリック「リストにする / アイコンにする / グリッドにする」 */
/** 右クリック 1 回の「表示」：項目が属するブロック全体の mode を変える */
export function setBlockModeIn(folderId: string, children: readonly string[], x: string, mode: BlockMode) {
  record(MODE_LABEL_KEYS[mode], () => commitBreaks(folderId, setBlockMode(children, breaksOf(folderId), x, mode), children));
}

/** 範囲メニューの「表示」（normalize = false は「範囲をブロックにする」） */
export function setRangeModeIn(
  folderId: string,
  children: readonly string[],
  from: number,
  to: number,
  mode: BlockMode,
  normalize = false,
  label: MessageKey = MODE_LABEL_KEYS[mode],
) {
  record(label, () => commitBreaks(folderId, setRangeMode(children, breaksOf(folderId), from, to, mode, normalize), children));
}

export function setItemModeIn(folderId: string, children: readonly string[], x: string, mode: BlockMode) {
  commitBreaks(folderId, setItemMode(children, breaksOf(folderId), x, mode), children);
}

/** 右クリック「ここで区切る」 */
export function splitHere(folderId: string, children: readonly string[], x: string) {
  record('label.split', () => commitBreaks(folderId, splitAt(children, breaksOf(folderId), x), children));
}

/**
 * ブロック（first = ブロックの先頭項目）の設定を変更。区切りが無い（先頭のデフォルトブロック）なら
 * first に list の区切りを作ってから適用する。
 */
export function updateBlock(
  folderId: string,
  children: readonly string[],
  first: string,
  patch: Partial<Omit<Break, 'anchor'>>,
  /** ポップオーバーを開いている間の変更を 1 件にまとめるためのキー */
  mergeKey?: string,
) {
  record('label.groupSettings', () => updateBlockNow(folderId, children, first, patch), mergeKey);
}

function updateBlockNow(folderId: string, children: readonly string[], first: string, patch: Partial<Omit<Break, 'anchor'>>) {
  const breaks = breaksOf(folderId);
  let b = breaks.find((x) => x.anchor === first);
  if (!b) {
    b = { anchor: first, mode: 'list' };
    breaks.push(b);
  }
  Object.assign(b, patch);
  if (b.title === '' || b.title === undefined) delete b.title;
  if (b.columns === undefined) delete b.columns;
  commitBreaks(folderId, breaks, children);
}

/** ブックマークを移動し、区切りを付け替える（move の完了後にレイアウトと snapshot を同時に更新） */
/**
 * 範囲（連続した複数項目）を移動する。最初に batch で並び・区切り・選択を画面へ反映してから、
 * chrome.bookmarks.move を順に呼ぶ（moveBookmark と同じ方針）。
 */
export async function moveRange(args: {
  ids: readonly string[];
  srcFolder: string;
  srcChildren: readonly string[];
  dstFolder: string;
  dstChildren: readonly string[];
  index?: number;
  blockAnchor?: string | null;
}) {
  const same = args.srcFolder === args.dstFolder;
  const plan = planRangeDrop({
    ids: args.ids,
    src: { children: args.srcChildren, breaks: breaksOf(args.srcFolder) },
    dst: same ? undefined : { children: args.dstChildren, breaks: breaksOf(args.dstFolder) },
    index: args.index,
    blockAnchor: args.blockAnchor,
  });
  if (!plan.reorder) return;
  beginRecord('label.move');
  locked.add(args.srcFolder);
  locked.add(args.dstFolder);
  batch(() => {
    applyLocalOrder(args.srcFolder, plan.srcChildren);
    commitBreaks(args.srcFolder, plan.srcBreaks, plan.srcChildren);
    if (!same) {
      for (const id of args.ids) applyLocalOrder(args.dstFolder, plan.dstChildren!, id);
      commitBreaks(args.dstFolder, plan.dstBreaks!, plan.dstChildren!);
    }
    // 選択は移動した項目に対して残す
    setUi('selection', { folderId: args.dstFolder, ids: (plan.dstChildren ?? plan.srcChildren).filter((id) => args.ids.includes(id)) });
  });
  try {
    for (const m of plan.moves) {
      const dest: { parentId?: string; index?: number } = same ? {} : { parentId: args.dstFolder };
      if (m.index !== undefined) dest.index = m.index;
      const from = await positionOf(m.id);
      await chrome.bookmarks.move(m.id, dest);
      addOps({ kind: 'move', id: m.id, from, to: await positionOf(m.id) });
    }
    const ids = async (f: string) => (await chrome.bookmarks.getChildren(f)).map((n) => n.id);
    commitBreaks(args.srcFolder, plan.srcBreaks, await ids(args.srcFolder));
    if (!same) commitBreaks(args.dstFolder, plan.dstBreaks!, await ids(args.dstFolder));
  } catch (e) {
    abortRecord();
    refreshBookmarks();
    throw e;
  } finally {
    locked.delete(args.srcFolder);
    locked.delete(args.dstFolder);
    commitRecord();
  }
}

export async function moveBookmark(args: {
  id: string;
  srcFolder: string;
  srcChildren: readonly string[];
  dstFolder: string;
  dstChildren: readonly string[];
  index?: number;
  blockAnchor?: string | null;
}) {
  const same = args.srcFolder === args.dstFolder;
  const plan: DropPlan = planDrop({
    x: args.id,
    src: { children: args.srcChildren, breaks: breaksOf(args.srcFolder) },
    dst: same ? undefined : { children: args.dstChildren, breaks: breaksOf(args.dstFolder) },
    index: args.index,
    blockAnchor: args.blockAnchor,
  });
  beginRecord('label.move');
  locked.add(args.srcFolder);
  locked.add(args.dstFolder);
  // 並びと区切りを先に（同じ batch で）画面へ反映する。move の完了イベントを待つと、
  // 「並びは新しいが区切りは古い」状態が一瞬描画され、項目が隣のブロックに入って見える
  if (plan.reorder) {
    batch(() => {
      applyLocalOrder(args.srcFolder, plan.srcChildren);
      commitBreaks(args.srcFolder, plan.srcBreaks, plan.srcChildren);
      if (!same) {
        applyLocalOrder(args.dstFolder, plan.dstChildren!, args.id);
        commitBreaks(args.dstFolder, plan.dstBreaks!, plan.dstChildren!);
      }
    });
  }
  try {
    if (plan.reorder) {
      const dest: { parentId?: string; index?: number } = same ? {} : { parentId: args.dstFolder };
      if (args.index !== undefined) dest.index = args.index;
      const from: BmOp & { kind: 'move' } = { kind: 'move', id: args.id, from: await positionOf(args.id), to: { parentId: '', index: 0 } };
      await chrome.bookmarks.move(args.id, dest);
      addOps({ ...from, to: await positionOf(args.id) });
    }
    // 実際の並びで snapshot を取る
    const ids = async (f: string) => (await chrome.bookmarks.getChildren(f)).map((n) => n.id);
    const srcNow = plan.reorder ? await ids(args.srcFolder) : plan.srcChildren;
    commitBreaks(args.srcFolder, plan.srcBreaks, srcNow);
    if (!same) commitBreaks(args.dstFolder, plan.dstBreaks!, await ids(args.dstFolder));
  } catch (e) {
    abortRecord();
    refreshBookmarks(); // 楽観的に反映した並びを実際の状態へ戻す
    throw e;
  } finally {
    locked.delete(args.srcFolder);
    locked.delete(args.dstFolder);
    commitRecord();
  }
}

/**
 * ブックマーク / フォルダ（url が無いとき）を作り、作った ID を返す（外からのリンクのドロップ・ページ / フォルダの追加）。
 * index・blockAnchor は移動のドロップと同じ意味で、区切りも planDrop と同じ規則で付け替える
 * （作った項目を別フォルダから持ってきたものとして扱う）
 */
export async function createBookmarkAt(args: {
  folderId: string;
  /** 作る前の子の並び */
  children: readonly string[];
  index?: number;
  blockAnchor?: string | null;
  title: string;
  /** 無ければフォルダ */
  url?: string;
  /** 履歴の表示名（既定はブックマークの追加） */
  label?: MessageKey;
}): Promise<string> {
  const { folderId } = args;
  beginRecord(args.label ?? 'label.bookmarkAdd');
  locked.add(folderId);
  try {
    const n = await chrome.bookmarks.create({ parentId: folderId, index: args.index, title: args.title, url: args.url });
    const plan = planDrop({
      x: n.id,
      src: { children: [n.id], breaks: [] },
      dst: { children: args.children, breaks: breaksOf(folderId) },
      index: args.index,
      blockAnchor: args.blockAnchor,
    });
    // 作成の通知（refresh）を待たずに、並びと区切りを同じ batch で反映する
    batch(() => {
      addLocalNode(n.url === undefined ? { id: n.id, parentId: folderId, title: n.title, children: [] } : { id: n.id, parentId: folderId, title: n.title, url: n.url });
      applyLocalOrder(folderId, plan.dstChildren!, n.id);
      commitBreaks(folderId, plan.dstBreaks!, plan.dstChildren!);
    });
    const pos = await positionOf(n.id);
    addOps({ kind: 'create', id: n.id, parentId: pos.parentId, index: pos.index, title: n.title, url: n.url ?? args.url });
    commitBreaks(folderId, plan.dstBreaks!, (await chrome.bookmarks.getChildren(folderId)).map((c) => c.id));
    return n.id;
  } catch (e) {
    abortRecord();
    refreshBookmarks();
    throw e;
  } finally {
    locked.delete(folderId);
    commitRecord();
  }
}

/**
 * ブックマーク / フォルダ（folderId の子の連続した範囲）を削除する。フォルダは中身ごと。
 * 削除した項目がブロックの先頭なら区切りを次の項目へ引き継ぎ、削除した項目（中身も）のレイアウト・decor も消す。
 * 元に戻せるよう、中身を含めて履歴に記録する（1 回の操作 = 1 件）。
 */
export async function removeBookmarks(folderId: string, ids: readonly string[]) {
  const children = (await chrome.bookmarks.getChildren(folderId)).map((n) => n.id);
  const R = children.filter((id) => ids.includes(id));
  if (!R.length) return;
  // 中身を含めて控える（元に戻すときに作り直す）
  const trees = await Promise.all(R.map(async (id) => toBmTree((await chrome.bookmarks.getSubTree(id))[0])));
  const all = new Set(trees.flatMap(treeIds));
  const plan = planRemove(children, breaksOf(folderId), R);
  const before = { layout: plain(state.layout), decor: plain(state.decor) };

  beginRecord('label.delete');
  locked.add(folderId);
  batch(() => {
    setUi('selection', null);
    if (ui.renaming && all.has(ui.renaming)) setUi('renaming', null);
    // 削除するフォルダ（中のフォルダも）のパネルは閉じる
    const level = ui.menus.findIndex((m) => all.has(m.id));
    if (level >= 0) closeMenusFrom(level);
    applyLocalOrder(folderId, plan.children);
    commitBreaks(folderId, plan.breaks, plan.children);
    for (const id of all) {
      if (state.layout[id]) setState('layout', id, undefined!);
      if (state.decor[id]) setState('decor', id, undefined!);
    }
  });
  scheduleSave('layout');
  scheduleSave('decor');
  let removed = 0;
  try {
    for (const t of trees) {
      const pos = await positionOf(t.id);
      await (t.url === undefined ? chrome.bookmarks.removeTree(t.id) : chrome.bookmarks.remove(t.id));
      removed++;
      addOps({ kind: 'remove', id: t.id, parentId: pos.parentId, index: pos.index, tree: t });
    }
    commitBreaks(folderId, plan.breaks, (await chrome.bookmarks.getChildren(folderId)).map((c) => c.id));
  } catch (e) {
    if (!removed) {
      // 何も消せなかったら、レイアウトも元に戻して記録しない（一部だけ消せた場合は、そこまでを記録に残す）
      abortRecord();
      batch(() => {
        setState('layout', reconcile(before.layout));
        setState('decor', reconcile(before.decor));
      });
      scheduleSave('layout');
      scheduleSave('decor');
    }
    refreshBookmarks();
    throw e;
  } finally {
    locked.delete(folderId);
    commitRecord();
  }
}

export function updateBreak(folderId: string, anchor: string, patch: Partial<Omit<Break, 'anchor'>>) {
  const l = state.layout[folderId];
  if (!l) return;
  const i = l.breaks.findIndex((b) => b.anchor === anchor);
  if (i < 0) return;
  const next: Break = { ...plain(l.breaks[i]), ...patch };
  for (const k of ['columns', 'title'] as const) if (next[k] === undefined || next[k] === '') delete next[k];
  setState('layout', folderId, 'breaks', i, reconcile(next));
  scheduleSave('layout');
}

/** ブロックの結合（上 / 下のブロックに入れる。入れた先の設定が残る） */
export function mergeBlockIn(folderId: string, children: readonly string[], first: string, dir: 'up' | 'down') {
  record('label.merge', () => commitBreaks(folderId, mergeBlock(children, breaksOf(folderId), first, dir), children));
}

/** パネル幅。persist=false はドラッグ中の一時反映 */
export function setFolderWidth(folderId: string, width: number | undefined, children: readonly string[], persist: boolean) {
  // ドラッグ中（persist=false）は Flyout 側の beginRecord / commitRecord で 1 件にまとめる
  record('label.width', () => setFolderWidthNow(folderId, width, children, persist));
}

function setFolderWidthNow(folderId: string, width: number | undefined, children: readonly string[], persist: boolean) {
  ensureLayout(folderId, children);
  if (width === undefined) {
    setState('layout', folderId, 'width', undefined);
  } else {
    setState('layout', folderId, 'width', Math.round(width));
  }
  if (persist) scheduleSave('layout');
}

/** 背景色を設定する（null で解除） */
export function setDecor(id: string, bg: DecorColor | null) {
  record('label.bgColor', () => setDecorNow(id, bg));
}

function setDecorNow(id: string, bg: DecorColor | null) {
  if (bg === null) {
    // Solid store では undefined を代入するとプロパティが削除される
    setState('decor', id, undefined!);
  } else {
    setState('decor', id, reconcile({ bg } as Decor));
  }
  scheduleSave('decor');
}

// ---- エクスポート / インポート ----

/** 書き出し用（今の state。保存待ちも含む） */
export function layoutForBackup() {
  return { layout: plain(state.layout), decor: plain(state.decor) };
}

/** 全データの読み込み中は保存しない（読み込んだ値を古い state で上書きしないため） */
let suspended = false;
export function suspendPersistence() {
  suspended = true;
  pending.clear();
  window.clearTimeout(saveTimer);
}
