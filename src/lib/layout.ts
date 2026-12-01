// レイアウト情報（区切り・幅・強調）の Solid store と chrome.storage.local への保存
import { batch } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import { applyLocalOrder, refreshBookmarks } from './bookmarks';
import {
  repairLayout,
  sanitizeDecors,
  sanitizeLayouts,
  type Break,
  type Decor,
  type DecorColor,
  type FolderLayout,
} from './repair';
import { mergeBlock, planDrop, planRangeDrop, setBlockMode, setItemMode, setRangeMode, sortBreaks, splitAt, type DropPlan } from './ops';
import { setUi } from './ui';
import { abortRecord, addOps, beginRecord, commitRecord, record, registerLayoutAccess, type BmOp } from './history';

const MODE_NAMES: Record<BlockMode, string> = { list: 'リスト', grid: 'グリッド', iconRow: 'アイコン' };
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
  pending.add(key);
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flush, 250);
}

function flush() {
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
/** 右クリック 1 回の「表示」：項目が属するまとまり全体の mode を変える */
export function setBlockModeIn(folderId: string, children: readonly string[], x: string, mode: BlockMode) {
  record(`${MODE_NAMES[mode]}にする`, () => commitBreaks(folderId, setBlockMode(children, breaksOf(folderId), x, mode), children));
}

/** 範囲メニューの「表示」（normalize = false は「範囲をまとまりにする」） */
export function setRangeModeIn(
  folderId: string,
  children: readonly string[],
  from: number,
  to: number,
  mode: BlockMode,
  normalize = false,
  label = `${MODE_NAMES[mode]}にする`,
) {
  record(label, () => commitBreaks(folderId, setRangeMode(children, breaksOf(folderId), from, to, mode, normalize), children));
}

export function setItemModeIn(folderId: string, children: readonly string[], x: string, mode: BlockMode) {
  commitBreaks(folderId, setItemMode(children, breaksOf(folderId), x, mode), children);
}

/** 右クリック「ここで区切る」 */
export function splitHere(folderId: string, children: readonly string[], x: string) {
  record('ここで区切る', () => commitBreaks(folderId, splitAt(children, breaksOf(folderId), x), children));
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
  record('まとまりの設定', () => updateBlockNow(folderId, children, first, patch), mergeKey);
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
  beginRecord('移動');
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
  beginRecord('移動');
  locked.add(args.srcFolder);
  locked.add(args.dstFolder);
  // 並びと区切りを先に（同じ batch で）画面へ反映する。move の完了イベントを待つと、
  // 「並びは新しいが区切りは古い」状態が一瞬描画され、項目が隣のまとまりに入って見える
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

/** まとまりの結合（上 / 下のまとまりに入れる。入れた先の設定が残る） */
export function mergeBlockIn(folderId: string, children: readonly string[], first: string, dir: 'up' | 'down') {
  record('結合', () => commitBreaks(folderId, mergeBlock(children, breaksOf(folderId), first, dir), children));
}

/** パネル幅。persist=false はドラッグ中の一時反映 */
export function setFolderWidth(folderId: string, width: number | undefined, children: readonly string[], persist: boolean) {
  // ドラッグ中（persist=false）は Flyout 側の beginRecord / commitRecord で 1 件にまとめる
  record('パネル幅', () => setFolderWidthNow(folderId, width, children, persist));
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
  record('背景色', () => setDecorNow(id, bg));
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

export function exportJson(): string {
  return JSON.stringify(
    {
      app: 'bookmarker',
      version: 1,
      exportedAt: new Date().toISOString(),
      layout: plain(state.layout),
      decor: plain(state.decor),
    },
    null,
    2,
  );
}

export function importJson(text: string): { folders: number; decors: number } {
  const data = JSON.parse(text) as unknown;
  if (typeof data !== 'object' || data === null) throw new Error('JSON の形式が不正です');
  const d = data as Record<string, unknown>;
  if (!('layout' in d) && !('decor' in d)) throw new Error('layout / decor が含まれていません');
  const layout = sanitizeLayouts(d.layout);
  const decor = sanitizeDecors(d.decor);
  setState('layout', reconcile(layout));
  setState('decor', reconcile(decor));
  scheduleSave('layout');
  scheduleSave('decor');
  return { folders: Object.keys(layout).length, decors: Object.keys(decor).length };
}
