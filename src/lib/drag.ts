// ドラッグ＆ドロップ（pointer events）。パネル・フライアウト・» メニュー・ブックマークバーの間で動かせる。
// 5px 以上動いたらドラッグ、それ未満ならクリック。ドラッグ中の状態は ID だけで持つので、
// ドラッグ元の要素がパネルごと閉じても続けられる。
import { BAR_ID, bm, OTHER_ID } from './bookmarks';
import { moveBookmark, moveRange } from './layout';
import { addCornerLink } from './corner';
import { cornerHover, cornerHoverEnd, cornerTargetAt, type CornerTarget } from './cornerDrop';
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

const THRESHOLD = 5;
const DWELL_MS = 650;

type Line = { left: number; top: number; width: number; height: number };

type DropTarget =
  | { kind: 'insert'; folderId: string; index: number; blockAnchor: string | null; line: Line }
  /** フォルダの中（末尾）へ。重ねたまま待つと open でそのフォルダを開く */
  | { kind: 'into'; folderId: string; open: () => void }
  /** 落とせないが、重ねたまま待つと開くもの（» ボタン） */
  | { kind: 'hover'; key: string; open: () => void }
  /** 右上のリンク置き場（ブックマークはコピーするだけで移動しない） */
  | { kind: 'corner'; ct: CornerTarget };

interface Pending {
  /** つかんだ項目 */
  id: string;
  /** ドラッグする項目（選択中の項目をつかんだら選択全体） */
  ids: string[];
  fromSelection: boolean;
  folderId: string;
  startX: number;
  startY: number;
  pointerId: number;
}

let pending: Pending | null = null;
let dragging = false;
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

function update(x: number, y: number, dragIds: readonly string[]) {
  // 右上のリンク置き場：URL のある 1 件のブックマークだけ受け付ける（フォルダや範囲選択は線を出さない）
  const ct = cornerTargetAt(x, y, 'link');
  if (ct !== undefined) {
    const id = dragIds[0];
    const ok = dragIds.length === 1 && !pending?.fromSelection && !!bm.nodes[id]?.url && !!ct;
    cornerHover(ok ? ct : null);
    target = ok ? { kind: 'corner', ct: ct! } : null;
    setUi('drag', { x, y, line: null, intoFolder: null });
    clearDwell();
    return;
  }
  cornerHoverEnd();
  target = computeTarget(x, y, dragIds);
  setUi('drag', {
    x,
    y,
    line: target?.kind === 'insert' ? target.line : null,
    intoFolder: target?.kind === 'into' ? target.folderId : null,
  });
  // フォルダや » に重ねたまま待つと開く
  if (target && target.kind !== 'insert' && target.kind !== 'corner') {
    const key = target.kind === 'into' ? target.folderId : target.key;
    if (dwell?.key !== key) {
      clearDwell();
      const open = target.open;
      dwell = {
        key,
        timer: window.setTimeout(() => {
          if (ui.drag) open();
        }, DWELL_MS),
      };
    }
  } else clearDwell();
}

function onMove(e: PointerEvent) {
  if (!pending || e.pointerId !== pending.pointerId) return;
  if (!dragging) {
    if (Math.hypot(e.clientX - pending.startX, e.clientY - pending.startY) < THRESHOLD) return;
    dragging = true;
    cancelHover();
    closePopovers();
    window.getSelection()?.removeAllRanges();
    document.documentElement.classList.add('dragging');
    setUi('drag', { id: pending.ids[0], ids: pending.ids, x: e.clientX, y: e.clientY, line: null, intoFolder: null });
  }
  e.preventDefault();
  update(e.clientX, e.clientY, pending.ids);
}

function suppressNextClick() {
  const stop = (ev: Event) => {
    ev.preventDefault();
    ev.stopPropagation();
  };
  window.addEventListener('click', stop, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
}

function onUp(e: PointerEvent) {
  if (!pending || e.pointerId !== pending.pointerId) return;
  const p = pending;
  const wasDragging = dragging;
  const t = target;
  end();
  if (!wasDragging) {
    // 選択中の項目を普通にクリック → 選択を解除して、通常どおり開く
    if (isSelected(p.id)) clearSelection();
    return;
  }
  suppressNextClick();
  if (t && t.kind !== 'hover') void drop(p, t);
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && dragging) {
    e.preventDefault();
    e.stopImmediatePropagation();
    end();
    // 取り消した後、ボタンを離したときのクリックでリンクが開かないようにする
    const stop = (ev: Event) => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    const up = () => window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
    window.addEventListener('click', stop, { capture: true, once: true });
    window.addEventListener('pointerup', up, { capture: true, once: true });
  }
}

function end() {
  cornerHoverEnd();
  pending = null;
  dragging = false;
  target = null;
  clearDwell();
  document.documentElement.classList.remove('dragging');
  if (ui.drag) setUi('drag', null);
  window.removeEventListener('pointermove', onMove, true);
  window.removeEventListener('pointerup', onUp, true);
  window.removeEventListener('pointercancel', end, true);
  document.removeEventListener('keydown', onKey, true);
}

/** パネル内の項目で pointerdown されたときに呼ぶ */
export function startItemPointer(e: PointerEvent, id: string, folderId: string) {
  if (e.button !== 0 || pending) return;
  const sel = ui.selection;
  const fromSelection = !!sel && sel.folderId === folderId && sel.ids.includes(id);
  pending = {
    id,
    ids: fromSelection ? [...sel!.ids] : [id],
    fromSelection,
    folderId,
    startX: e.clientX,
    startY: e.clientY,
    pointerId: e.pointerId,
  };
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('pointercancel', end, true);
  document.addEventListener('keydown', onKey, true);
}

async function drop(p: Pending, t: Exclude<DropTarget, { kind: 'hover' }>) {
  const node = bm.nodes[p.id];
  if (t.kind === 'corner') {
    if (node?.url) addCornerLink(node.title, node.url, t.ct.loc, 'icon');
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
