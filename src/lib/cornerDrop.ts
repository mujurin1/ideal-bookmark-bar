// 右上のリンク置き場へのドロップ先の判定（DOM）。ブックマーク・お気に入りのタイル・置き場の中・外部からの
// ドラッグで共通に使う。挿入線（ui.cornerLine）と、グループに重ねて待つとパネルが開く処理もここで行う
import type { CornerLoc } from './cornerPure';
import { setUi, ui } from './ui';

export interface CornerTarget {
  loc: CornerLoc;
  line: { left: number; top: number; width: number; height: number } | null;
  /** グループのボタンに重ねている（中へ入れる。待つとパネルが開く） */
  intoGroup?: string;
}

const DWELL_MS = 650;

function distance(r: DOMRect, x: number, y: number) {
  const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
  const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
  return Math.hypot(dx, dy);
}

function nearest(els: HTMLElement[], x: number, y: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestD = Infinity;
  for (const e of els) {
    const d = distance(e.getBoundingClientRect(), x, y);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

const vline = (r: DOMRect, before: boolean) => ({
  left: Math.round((before ? r.left : r.right) - 1),
  top: Math.round(r.top + 4),
  width: 2,
  height: Math.round(r.height - 8),
});

/**
 * (x, y) が右上の置き場（またはグループのパネル）の上なら、その位置を返す。
 * - undefined: 置き場の外
 * - null: 置き場の上だが落とせない（グループをグループの中へ、など）
 * dragKind: 動かすものの種類（グループはグループのパネルの中・グループのボタンには落とせない）
 * selfId: 置き場の中の項目を動かしている場合、その ID（自分の上は落とせない）
 */
export function cornerTargetAt(x: number, y: number, dragKind: 'link' | 'group', selfId?: string): CornerTarget | null | undefined {
  const el = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!el) return undefined;
  const panel = el.closest<HTMLElement>('.corner-panel');
  if (panel) {
    if (dragKind === 'group') return null;
    const group = panel.dataset.cornerGroup!;
    const tiles = Array.from(panel.querySelectorAll<HTMLElement>('.corner-tile[data-corner-id]'));
    const tile = el.closest<HTMLElement>('.corner-tile[data-corner-id]') ?? nearest(tiles, x, y);
    if (!tile) {
      const r = panel.getBoundingClientRect();
      return { loc: { group, index: 0 }, line: { left: Math.round(r.left + 16), top: Math.round(r.top + 16), width: 2, height: 64 } };
    }
    if (tile.dataset.cornerId === selfId) return null;
    const r = tile.getBoundingClientRect();
    const before = x < r.left + r.width / 2;
    return { loc: { group, index: Number(tile.dataset.cornerIndex) + (before ? 0 : 1) }, line: vline(r, before) };
  }

  const root = el.closest<HTMLElement>('.corner');
  if (!root) return undefined;
  const items = Array.from(root.querySelectorAll<HTMLElement>(':scope > .corner-item[data-corner-id]'));
  const item = el.closest<HTMLElement>('.corner-item[data-corner-id]') ?? nearest(items, x, y);
  if (!item) {
    const r = root.getBoundingClientRect();
    return { loc: { group: null, index: 0 }, line: { left: Math.round(r.right - 2), top: Math.round(r.top + 4), width: 2, height: 28 } };
  }
  const id = item.dataset.cornerId!;
  if (id === selfId) return null;
  const r = item.getBoundingClientRect();
  if (item.dataset.kind === 'group' && dragKind === 'link') {
    const tx = (x - r.left) / r.width;
    if (tx > 0.2 && tx < 0.8) return { loc: { group: id, index: Number(item.dataset.size ?? 0) }, line: null, intoGroup: id };
  }
  const before = x < r.left + r.width / 2;
  return { loc: { group: null, index: Number(item.dataset.cornerIndex) + (before ? 0 : 1) }, line: vline(r, before) };
}

let dwell: { group: string; timer: number } | null = null;

/** ドラッグ中の表示を更新する（挿入線、グループの強調、重ねて待つとパネルを開く） */
export function cornerHover(t: CornerTarget | null | undefined) {
  setUi({ cornerLine: t?.line ?? null, cornerInto: t?.intoGroup ?? null });
  const g = t?.intoGroup;
  if (g && dwell?.group !== g) {
    if (dwell) window.clearTimeout(dwell.timer);
    dwell = { group: g, timer: window.setTimeout(() => setUi('cornerOpen', g), DWELL_MS) };
  } else if (!g && dwell) {
    window.clearTimeout(dwell.timer);
    dwell = null;
  }
}

export function cornerHoverEnd() {
  if (dwell) window.clearTimeout(dwell.timer);
  dwell = null;
  if (ui.cornerLine || ui.cornerInto) setUi({ cornerLine: null, cornerInto: null });
}
