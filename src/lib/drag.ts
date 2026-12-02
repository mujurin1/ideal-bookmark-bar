// ドラッグ＆ドロップ（HTML5 Drag and Drop、共通部分は dnd.ts）。パネル・フライアウト・» メニュー・ブックマークバーの間で動かせる。
// URL のある項目はリンクとしてもドラッグされるので、タブバー・アドレスバー・他のアプリへも落とせる。
// ドラッグ中の状態は ID だけで持つので、ドラッグ元の要素がパネルごと閉じても続けられる。
// 外からのリンク（や右上のリンク・お気に入りのタイル）をバー・パネルに落としたときの追加もここで扱う。
import { BAR_ID, bm, OTHER_ID } from './bookmarks';
import { createBookmarkAt, moveBookmark, moveRange } from './layout';
import { addCornerLink } from './corner';
import { cornerHover, cornerHoverEnd, cornerTargetAt, type CornerTarget } from './cornerDrop';
import { addFav } from './favorites';
import { favHover, favHoverEnd, favLinkTargetAt } from './favDrop';
import { startInternalDrag, type DropEffect, type Link } from './dnd';
import { defaultTitle, normalizeUrl } from './favPure';
import { t as tr } from '../i18n';
import { insertIndex } from './ops';
import {
  cancelHover,
  clearSelection,
  closePopovers,
  isSelected,
  openMenu,
  OVERFLOW_ID,
  rectOf,
  setUi,
  submenuRectOf,
  toast,
  ui,
} from './ui';

const DWELL_MS = 650;

type Line = { left: number; top: number; width: number; height: number };

type DropTarget =
  | { kind: 'insert'; folderId: string; index: number; blockAnchor: string | null; line: Line }
  /** フォルダの中（末尾）へ。重ねたまま待つと open でそのフォルダを開く */
  | { kind: 'into'; folderId: string; open: () => void }
  /** 落とせないが、重ねたまま待つと開くもの（» ボタン） */
  | { kind: 'hover'; key: string; open: () => void }
  /** 右上のリンク置き場（ブックマークはコピーするだけで移動しない） */
  | { kind: 'corner'; ct: CornerTarget }
  /** お気に入り（カスタムのとき。コピーするだけ） */
  | { kind: 'fav'; index: number };

interface Pending {
  /** つかんだ項目 */
  id: string;
  /** ドラッグする項目（選択中の項目をつかんだら選択全体） */
  ids: string[];
  fromSelection: boolean;
  folderId: string;
}

let pending: Pending | null = null;
let target: DropTarget | null = null;
let dwell: { key: string; timer: number } | null = null;

/** a が b 自身か、b の祖先か（フォルダを自分の中へ落とさないため） */
function isSelfOrAncestor(a: string, b: string): boolean {
  for (let cur: string | undefined = b; cur; cur = bm.nodes[cur]?.parentId) if (cur === a) return true;
  return false;
}

/** ドラッグ中のどれかが b 自身か b の祖先か */
const blockedBy = (ids: readonly string[], b: string) => ids.some((a) => isSelfOrAncestor(a, b));

function lineFor(r: DOMRect, horizontal: boolean, before: boolean): Line {
  return horizontal
    ? { left: Math.round((before ? r.left : r.right) - 1), top: Math.round(r.top + 2), width: 2, height: Math.round(r.height - 4) }
    : { left: Math.round(r.left + 4), top: Math.round((before ? r.top : r.bottom) - 1), width: Math.round(r.width - 8), height: 2 };
}

/** パネル内の項目の前後どちらに入れるか（data-index は » メニューでもバーとしての位置） */
function insertAt(wrap: HTMLElement, x: number, y: number, folderId: string): DropTarget {
  const r = wrap.getBoundingClientRect();
  const horizontal = wrap.dataset.mode !== 'list';
  const before = horizontal ? x < r.left + r.width / 2 : y < r.top + r.height / 2;
  const index = insertIndex(Number(wrap.dataset.index), before);
  // 区切りのあるブロックの先頭の前 → そのブロックに入る（anchor を付け替える）
  const blockAnchor = before && wrap.dataset.first && wrap.dataset.anchored ? wrap.dataset.id! : null;
  return { kind: 'insert', folderId, index, blockAnchor, line: lineFor(r, horizontal, before) };
}

function distance(r: DOMRect, x: number, y: number) {
  const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
  const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
  return Math.hypot(dx, dy);
}

function nearest(els: HTMLElement[], x: number, y: number, rectEl: (e: HTMLElement) => Element = (e) => e) {
  let best = els[0];
  let bestD = Infinity;
  for (const e of els) {
    const d = distance(rectEl(e).getBoundingClientRect(), x, y);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/** バーのフォルダ / 「その他のブックマーク」：中へ落とす。待つと level 0 のパネルとして開き直す */
function intoBarFolder(id: string, item: Element): DropTarget {
  return { kind: 'into', folderId: id, open: () => openMenu(0, id, rectOf(item)) };
}

/** ブックマークバー上の判定（バーの外なら undefined） */
function barTarget(el: HTMLElement, x: number, dragIds: readonly string[]): DropTarget | null | undefined {
  const bar = el.closest<HTMLElement>('.bar');
  if (!bar) return undefined;
  const chevron = el.closest<HTMLElement>('.bar-chevron');
  if (chevron) return { kind: 'hover', key: OVERFLOW_ID, open: () => openMenu(0, OVERFLOW_ID, rectOf(chevron)) };

  let slot = el.closest<HTMLElement>('[data-bar-id]');
  if (!slot) {
    // 余白：表示中のバー項目で一番近いもの
    const slots = Array.from(bar.querySelectorAll<HTMLElement>('.bar-main [data-bar-id]'));
    const main = bar.querySelector('.bar-main')!.getBoundingClientRect();
    if (!slots.length) {
      return {
        kind: 'insert',
        folderId: BAR_ID,
        index: 0,
        blockAnchor: null,
        line: { left: Math.round(main.left + 4), top: Math.round(main.top + 5), width: 2, height: Math.round(main.height - 10) },
      };
    }
    slot = nearest(slots, x, main.top + main.height / 2, (s) => s.querySelector('.bar-item')!);
  }
  const id = slot.dataset.barId!;
  const item = slot.querySelector<HTMLElement>('.bar-item')!;
  if (id === OTHER_ID) return blockedBy(dragIds, id) ? null : intoBarFolder(id, item); // 位置は固定
  if (dragIds.includes(id)) return null;
  const r = item.getBoundingClientRect();
  if (slot.dataset.isFolder && !blockedBy(dragIds, id)) {
    const t = (x - r.left) / r.width;
    if (t > 0.25 && t < 0.75) return intoBarFolder(id, item);
  }
  const before = x < r.left + r.width / 2;
  return {
    kind: 'insert',
    folderId: BAR_ID,
    index: insertIndex(Number(slot.dataset.index), before),
    blockAnchor: null,
    line: lineFor(r, true, before),
  };
}

function computeTarget(x: number, y: number, dragIds: readonly string[]): DropTarget | null {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!el) return null;
  const onBar = barTarget(el, x, dragIds);
  if (onBar !== undefined) return onBar;

  const popup = el.closest<HTMLElement>('.popup');
  if (!popup?.dataset.folder) return null;
  const folderId = popup.dataset.folder; // » メニューはバー（"1"）として扱う
  const level = Number(popup.dataset.level);
  if (blockedBy(dragIds, folderId)) return null;

  const wrap = el.closest<HTMLElement>('.item-wrap');
  if (wrap) {
    const id = wrap.dataset.id!;
    if (dragIds.includes(id)) return null;
    if (wrap.dataset.isFolder && !blockedBy(dragIds, id)) {
      // サブフォルダの中央部分に重ねたら、そのフォルダの中へ
      const r = wrap.getBoundingClientRect();
      const t = wrap.dataset.mode !== 'list' ? (x - r.left) / r.width : (y - r.top) / r.height;
      if (t > 0.25 && t < 0.75)
        return {
          kind: 'into',
          folderId: id,
          open: () => {
            if (wrap.isConnected) openMenu(level + 1, id, submenuRectOf(wrap));
          },
        };
    }
    return insertAt(wrap, x, y, folderId);
  }

  // 余白：同じブロック（無ければパネル全体）で一番近い項目を基準にする
  const scope = el.closest<HTMLElement>('.block') ?? popup;
  const wraps = Array.from(scope.querySelectorAll<HTMLElement>('.item-wrap'));
  if (wraps.length === 0) {
    const empty = popup.querySelector<HTMLElement>('.empty');
    if (!empty) return null;
    return { kind: 'insert', folderId, index: 0, blockAnchor: null, line: lineFor(empty.getBoundingClientRect(), false, true) };
  }
  const best = nearest(wraps, x, y);
  if (dragIds.includes(best.dataset.id!)) return null;
  return insertAt(best, x, y, folderId);
}

function clearDwell() {
  if (dwell) window.clearTimeout(dwell.timer);
  dwell = null;
}

/** 挿入線・フォルダの強調・重ねて待つと開く処理（t が null なら線を消す） */
function showTarget(t: DropTarget | null, x: number, y: number, ids: string[], id = ids[0] ?? '') {
  setUi('drag', {
    id,
    ids,
    x,
    y,
    line: t?.kind === 'insert' ? t.line : null,
    intoFolder: t?.kind === 'into' ? t.folderId : null,
  });
  // フォルダや » に重ねたまま待つと開く
  if (t && (t.kind === 'into' || t.kind === 'hover')) {
    const key = t.kind === 'into' ? t.folderId : t.key;
    if (dwell?.key !== key) {
      clearDwell();
      const open = t.open;
      dwell = {
        key,
        timer: window.setTimeout(() => {
          if (ui.drag) open();
        }, DWELL_MS),
      };
    }
  } else clearDwell();
}

/** 線・強調を消す（ドラッグの状態 ui.drag は残す） */
function hideTarget() {
  clearDwell();
  if (ui.drag && (ui.drag.line || ui.drag.intoFolder)) setUi('drag', { line: null, intoFolder: null });
}

function over(x: number, y: number): DropEffect | null {
  const p = pending;
  if (!p) return null;
  // 右上の置き場・お気に入りへは、URL のある 1 件のブックマークだけ（フォルダや範囲選択は線を出さない）
  const node = bm.nodes[p.id];
  const single = p.ids.length === 1 && !p.fromSelection && !!node?.url;
  const ct = cornerTargetAt(x, y, 'link');
  if (ct !== undefined) {
    favHoverEnd();
    cornerHover(single ? ct : null);
    target = single && ct ? { kind: 'corner', ct } : null;
    showTarget(null, x, y, p.ids);
    return target ? 'copy' : null;
  }
  cornerHoverEnd();
  const ft = single ? favLinkTargetAt(x, y) : undefined;
  if (ft) {
    favHover(ft.line);
    target = { kind: 'fav', index: ft.index };
    showTarget(null, x, y, p.ids);
    return 'copy';
  }
  favHoverEnd();
  target = computeTarget(x, y, p.ids);
  showTarget(target, x, y, p.ids);
  return target && target.kind !== 'hover' ? 'move' : null;
}

function endVisuals() {
  cornerHoverEnd();
  favHoverEnd();
  clearDwell();
  if (ui.drag) setUi('drag', null);
}

function end() {
  pending = null;
  target = null;
  endVisuals();
}

/** パネル・バーの項目で pointerdown されたとき：選択中の項目を（ドラッグせずに）クリックしたら選択を解除する */
export function startItemPointer(e: PointerEvent, id: string) {
  if (e.button !== 0 || !isSelected(id)) return;
  const done = () => {
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', done, true);
    window.removeEventListener('dragstart', done, true);
  };
  const up = () => {
    done();
    // 選択中の項目を普通にクリック → 選択を解除して、通常どおり開く
    if (isSelected(id)) clearSelection();
  };
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', done, true);
  window.addEventListener('dragstart', done, true);
}

/** パネル・バーの項目の dragstart */
export function startItemDrag(e: DragEvent & { currentTarget: Element }, id: string, folderId: string) {
  const sel = ui.selection;
  const fromSelection = !!sel && sel.folderId === folderId && sel.ids.includes(id);
  const ids = fromSelection ? [...sel!.ids] : [id];
  cancelHover();
  closePopovers();
  const links: Link[] = ids.flatMap((x) => {
    const n = bm.nodes[x];
    return n?.url ? [{ url: n.url, title: n.title }] : [];
  });
  const node = bm.nodes[id];
  startInternalDrag(
    e,
    {
      over,
      drop() {
        const p = pending;
        const t = target;
        endVisuals();
        if (p && t && t.kind !== 'hover') void drop(p, t);
      },
      leave() {
        cornerHoverEnd();
        favHoverEnd();
        hideTarget();
      },
      end,
    },
    links,
    { icon: e.currentTarget.querySelector('img.favicon, svg'), title: node?.title || node?.url || '', count: ids.length },
  );
  pending = { id, ids, fromSelection, folderId };
  target = null;
  setUi('drag', { id, ids, x: e.clientX, y: e.clientY, line: null, intoFolder: null });
}

async function drop(p: Pending, t: Exclude<DropTarget, { kind: 'hover' }>) {
  const node = bm.nodes[p.id];
  if (t.kind === 'corner') {
    if (node?.url) addCornerLink(node.title, node.url, t.ct.loc, 'icon');
    return;
  }
  if (t.kind === 'fav') {
    if (node?.url) addFav(node.title, node.url, t.index);
    return;
  }
  const srcFolder = node?.parentId;
  if (!node || !srcFolder) return;
  const dstFolder = t.folderId;
  if (blockedBy(p.ids, dstFolder)) return;
  try {
    if (p.fromSelection) {
      await moveRange({
        ids: p.ids,
        srcFolder,
        srcChildren: [...(bm.nodes[srcFolder]?.children ?? [])],
        dstFolder,
        dstChildren: [...(bm.nodes[dstFolder]?.children ?? [])],
        index: t.kind === 'insert' ? t.index : undefined,
        blockAnchor: t.kind === 'insert' ? t.blockAnchor : null,
      });
      return;
    }
    await moveBookmark({
      id: p.id,
      srcFolder,
      srcChildren: [...(bm.nodes[srcFolder]?.children ?? [])],
      dstFolder,
      dstChildren: [...(bm.nodes[dstFolder]?.children ?? [])],
      index: t.kind === 'insert' ? t.index : undefined,
      blockAnchor: t.kind === 'insert' ? t.blockAnchor : null,
    });
  } catch (err) {
    toast(tr('move.failed', { msg: err instanceof Error ? err.message : String(err) }));
  }
}

// ---- リンク（外から・右上のリンク・お気に入りのタイル）をバー・パネルへ落として追加する ----

let linkTarget: DropTarget | null = null;

/**
 * リンクのドラッグの dragover。バー・パネルの上なら挿入線を出して 'copy'（落とせない位置なら null）、
 * バー・パネルの外なら undefined（線は消す）
 */
export function linkOverBookmarks(x: number, y: number): DropEffect | null | undefined {
  const el = document.elementFromPoint(x, y);
  if (!el?.closest('.bar, .popup')) {
    linkLeaveBookmarks();
    return undefined;
  }
  linkTarget = computeTarget(x, y, []);
  showTarget(linkTarget, x, y, [], '');
  return linkTarget && linkTarget.kind !== 'hover' ? 'copy' : null;
}

/** バー・パネルの外へ出た / ドラッグが終わった */
export function linkLeaveBookmarks() {
  linkTarget = null;
  clearDwell();
  if (ui.drag && !pending) setUi('drag', null);
}

/** 最後の linkOverBookmarks の位置にブックマークを作る（元に戻せる） */
export function linkDropOnBookmarks(link: Link) {
  const t = linkTarget;
  linkLeaveBookmarks();
  if (!t || (t.kind !== 'insert' && t.kind !== 'into')) return;
  const url = normalizeUrl(link.url);
  if (!url) {
    toast(tr('drop.notLink'));
    return;
  }
  createBookmarkAt({
    folderId: t.folderId,
    children: [...(bm.nodes[t.folderId]?.children ?? [])],
    index: t.kind === 'insert' ? t.index : undefined,
    blockAnchor: t.kind === 'insert' ? t.blockAnchor : null,
    title: link.title.trim() || defaultTitle(url),
    url,
  }).catch((err: unknown) => toast(tr('add.failed', { msg: err instanceof Error ? err.message : String(err) })));
}
