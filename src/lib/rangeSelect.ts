// 右ボタンでの操作：動かさなければ通常の右クリックメニュー、5px 以上動かしたら範囲選択。
// contextmenu イベントは Windows では mouseup 時、他の OS では mousedown 時に来るので、
// pointerdown / pointerup（右ボタン）だけで判定し、その間と直後の contextmenu は常に抑止する。
import { bm } from './bookmarks';
import { cancelHover, closePopovers, setUi, ui } from './ui';

const THRESHOLD = 5;

interface Pending {
  folderId: string;
  index: number;
  startX: number;
  startY: number;
  pointerId: number;
  selecting: boolean;
  cancelled: boolean;
  /** 動かさなかったときに通常の右クリックメニューを開く */
  openSingle: (x: number, y: number) => void;
}

let pending: Pending | null = null;
let suppressUntil = 0;

window.addEventListener(
  'contextmenu',
  (e) => {
    if (pending || performance.now() < suppressUntil) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  },
  true,
);

function onMove(e: PointerEvent) {
  const p = pending;
  if (!p || e.pointerId !== p.pointerId || p.cancelled) return;
  if (!p.selecting) {
    if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < THRESHOLD) return;
    p.selecting = true;
    cancelHover();
    closePopovers();
    setUi('selection', null);
    setUi('rangeSel', { folderId: p.folderId, start: p.index, current: p.index });
  }
  // 同じフォルダの項目に乗っているときだけ範囲を更新する
  const el = document.elementFromPoint(e.clientX, e.clientY);
  const wrap = el?.closest<HTMLElement>('.item-wrap');
  if (wrap && wrap.dataset.folder === p.folderId && !wrap.closest('.popup[data-virtual]')) {
    const i = Number(wrap.dataset.index);
    if (Number.isFinite(i) && ui.rangeSel && ui.rangeSel.current !== i) setUi('rangeSel', 'current', i);
  }
}

function onUp(e: PointerEvent) {
  const p = pending;
  if (!p || e.pointerId !== p.pointerId || e.button !== 2) return;
  end();
  suppressUntil = performance.now() + 600; // Windows ではこの後に contextmenu が来る
  if (p.cancelled) return;
  if (!p.selecting) {
    p.openSingle(e.clientX, e.clientY);
    return;
  }
  const r = ui.rangeSel;
  setUi('rangeSel', null);
  if (!r) return;
  const from = Math.min(r.start, r.current);
  const to = Math.max(r.start, r.current);
  const first = bm.nodes[p.folderId]?.children?.[from];
  if (!first) return;
  // 1 件だけなら範囲にせず、普通の右クリックと同じメニュー（少しずれて離しても名前の変更などが押せる）
  if (from === to) {
    p.openSingle(e.clientX, e.clientY);
    return;
  }
  // 選択はメニューを閉じても残す
  const ids = bm.nodes[p.folderId]!.children!.slice(from, to + 1);
  setUi({
    selection: { folderId: p.folderId, ids },
    ctxMenu: { x: e.clientX, y: e.clientY, kind: 'item', id: first, folderId: p.folderId, range: { from, to } },
    blockEditor: null,
  });
}

function cancel() {
  if (!pending) return;
  pending.cancelled = true;
  if (ui.rangeSel) setUi('rangeSel', null);
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && pending?.selecting && !pending.cancelled) {
    e.preventDefault();
    e.stopImmediatePropagation();
    cancel();
  }
}

function onBlur() {
  cancel();
  end();
}

function end() {
  pending = null;
  window.removeEventListener('pointermove', onMove, true);
  window.removeEventListener('pointerup', onUp, true);
  window.removeEventListener('blur', onBlur);
  document.removeEventListener('keydown', onKey, true);
}

/** パネル内の項目で右ボタンが押されたときに呼ぶ */
export function startRightPointer(
  e: PointerEvent,
  folderId: string,
  index: number,
  openSingle: (x: number, y: number) => void,
) {
  if (e.button !== 2 || pending) return;
  pending = {
    folderId,
    index,
    startX: e.clientX,
    startY: e.clientY,
    pointerId: e.pointerId,
    selecting: false,
    cancelled: false,
    openSingle,
  };
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onUp, true);
  window.addEventListener('blur', onBlur);
  document.addEventListener('keydown', onKey, true);
}
