// お気に入り（タイル）へのドロップ先の判定（DOM）と、ドラッグ中の表示（挿入線・ドラッグ元）
import { createSignal } from 'solid-js';
import { favState } from './favorites';
import { ntpState } from './ntp';

export interface FavLine {
  left: number;
  top: number;
  height: number;
}

export interface FavTarget {
  /** 移動前の並びでの挿入位置 */
  index: number;
  line: FavLine;
}

/** ドラッグ中の表示。id = 並べ替え中のタイル（外からのリンクなら null） */
export const [favDrag, setFavDrag] = createSignal<{ id: string | null; line: FavLine | null } | null>(null);

const lineOf = (r: DOMRect, before: boolean): FavLine => ({
  left: Math.round((before ? r.left : r.right) - 1),
  top: Math.round(r.top + 6),
  height: Math.round(r.height - 12),
});

/** (x, y) に一番近い自分のタイルの前後（タイルが無ければ「追加」ボタンの前） */
export function favTileTarget(x: number, y: number): FavTarget | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.fav-tile[data-fav-index]');
  const tiles = Array.from(document.querySelectorAll<HTMLElement>('.fav-tile[data-fav-index]'));
  const center = (t: HTMLElement) => {
    const r = t.getBoundingClientRect();
    return Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
  };
  const tile = el ?? tiles.reduce<HTMLElement | null>((best, t) => (!best || center(t) < center(best) ? t : best), null);
  if (!tile) {
    const add = document.querySelector<HTMLElement>('.fav-add');
    return add ? { index: 0, line: lineOf(add.getBoundingClientRect(), true) } : null;
  }
  const r = tile.getBoundingClientRect();
  const before = x < r.left + r.width / 2;
  return { index: Number(tile.dataset.favIndex) + (before ? 0 : 1), line: lineOf(r, before) };
}

/**
 * リンク（外からのリンク・ブックマークなど）をお気に入りへ追加できる位置か。
 * お気に入りが「カスタム」で、まだ追加できるときだけ。お気に入りの上でなければ undefined
 */
export function favLinkTargetAt(x: number, y: number): FavTarget | undefined {
  const f = ntpState.fav;
  if (!f.show || f.source !== 'mine' || favState.items.length >= f.max) return undefined;
  if (!document.elementFromPoint(x, y)?.closest('.favorites')) return undefined;
  return favTileTarget(x, y) ?? undefined;
}

export function favHover(line: FavLine | null, id: string | null = null) {
  setFavDrag({ id, line });
}

export function favHoverEnd() {
  if (favDrag()) setFavDrag(null);
}
