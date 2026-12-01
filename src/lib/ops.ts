// 右クリックの「〜にする」「ここで区切る」と、ドラッグ＆ドロップ時の区切りの扱い（純粋関数）
import { computeBlocks, type BlockMode, type Break } from './repair';

interface Seg {
  items: string[];
  /** null は先頭のデフォルトブロック（list 1 列） */
  brk: Break | null;
}

export const modeOf = (b: Break | null | undefined): BlockMode => b?.mode ?? 'list';

/** 実際に効いている列数（list は既定 1、grid は既定 0 = 自動、iconRow は列数なし） */
export function effectiveColumns(b: Break | null | undefined): number {
  const m = modeOf(b);
  if (m === 'iconRow') return 0;
  return b?.columns ?? (m === 'list' ? 1 : 0);
}

function toSegments(children: readonly string[], breaks: readonly Break[]): Seg[] {
  return computeBlocks(children, breaks).map((b) => ({ items: [...b.items], brk: b.brk ? { ...b.brk } : null }));
}

function cleanBreak(b: Break): Break {
  const out: Break = { anchor: b.anchor, mode: b.mode };
  if (b.columns !== undefined) out.columns = b.columns;
  if (b.title) out.title = b.title;
  return out;
}

function toBreaks(segs: Seg[]): Break[] {
  const out: Break[] = [];
  segs
    .filter((s) => s.items.length > 0)
    .forEach((s, i) => {
      if (!s.brk) {
        // デフォルトブロックが先頭以外に来たら明示的な list の区切りにする
        if (i > 0) out.push({ anchor: s.items[0], mode: 'list' });
        return;
      }
      out.push(cleanBreak({ ...s.brk, anchor: s.items[0] }));
    });
  return out;
}

/** 下のブロックを上に合流させてよいか（同じ mode・列数で、下に見出しが無い） */
const canMerge = (upper: Seg, lower: Seg) =>
  modeOf(upper.brk) === modeOf(lower.brk) &&
  effectiveColumns(upper.brk) === effectiveColumns(lower.brk) &&
  !lower.brk?.title;

/** x を含むブロックの上下の境目だけ正規化する（ユーザーが意図して作った他の区切りは触らない） */
function normalizeAround(segs: Seg[], x: string) {
  const xi = segs.findIndex((s) => s.items.includes(x));
  if (xi < 0) return;
  if (xi + 1 < segs.length && canMerge(segs[xi], segs[xi + 1])) {
    segs[xi].items.push(...segs[xi + 1].items);
    segs.splice(xi + 1, 1);
  }
  if (xi > 0 && canMerge(segs[xi - 1], segs[xi])) {
    segs[xi - 1].items.push(...segs[xi].items);
    segs.splice(xi, 1);
  }
}

/** ブックマーク x が属するブロックの情報 */
export function blockOf(children: readonly string[], breaks: readonly Break[], x: string) {
  const blocks = computeBlocks(children, breaks);
  const b = blocks.find((bl) => bl.items.includes(x));
  if (!b) return null;
  return { brk: b.brk, mode: modeOf(b.brk), items: b.items, first: b.items[0] === x };
}

/**
 * 右クリック「リストにする / アイコンにする / グリッドにする」。
 * x の位置に mode の区切りを作り、x の次の項目には元のブロックの mode/columns（見出しなし）の区切りを作る。
 * 直前のブロックが同じ mode なら合流、直後のブロックが同じ mode ならその区切りを x に付け替えて合流。
 * 最後に x の周りで「同じ mode・列数で下に見出しが無い」区切りを削除して正規化する。
 */
export function setItemMode(children: readonly string[], breaks: readonly Break[], x: string, mode: BlockMode): Break[] {
  const segs = toSegments(children, breaks);
  const si = segs.findIndex((s) => s.items.includes(x));
  if (si < 0) return [...breaks];
  const S = segs[si];
  if (modeOf(S.brk) === mode) return [...breaks];

  const k = S.items.indexOf(x);
  const last = S.items.length - 1;
  const P = k === 0 ? segs[si - 1] : undefined;
  const N = k === last ? segs[si + 1] : undefined;
  const prevSame = !!P && modeOf(P.brk) === mode;
  const nextSame = !!N && modeOf(N.brk) === mode;

  if (S.items.length === 1) {
    if (prevSame && nextSame) {
      // 上下のブロックと x を 1 つにまとめる（下のブロックの区切りは削除）
      P!.items.push(x, ...N!.items);
      segs.splice(si, 2);
    } else {
      // 唯一の項目なら、そのブロックの mode を変えるだけ（見出しは残す）
      const b: Break = { ...(S.brk ?? { anchor: x, mode }), anchor: x, mode };
      delete b.columns;
      S.brk = b;
    }
  } else {
    const before = S.items.slice(0, k);
    const after = S.items.slice(k + 1);
    const parts: Seg[] = [];
    if (before.length) parts.push({ items: before, brk: S.brk });
    if (prevSame) P!.items.push(x);
    else if (nextSame) N!.items.unshift(x); // N の区切りが x に付け替わる
    else parts.push({ items: [x], brk: { anchor: x, mode } });
    if (after.length) {
      // x がブロックの先頭（＝見出しの持ち主）だったなら、区切り（見出し含む）は残りの項目に引き継ぐ
      const rest: Break | null = before.length
        ? cleanBreak({ anchor: '', mode: modeOf(S.brk), columns: S.brk?.columns })
        : S.brk;
      parts.push({ items: after, brk: rest });
    }
    segs.splice(si, 1, ...parts);
  }

  normalizeAround(segs, x);
  return toBreaks(segs);
}

/** 右クリック「ここで区切る」：x に今のブロックと同じ mode/columns の区切りを作る。ブロック先頭では何もしない */
export function splitAt(children: readonly string[], breaks: readonly Break[], x: string): Break[] {
  const segs = toSegments(children, breaks);
  const si = segs.findIndex((s) => s.items.includes(x));
  if (si < 0) return [...breaks];
  const S = segs[si];
  const k = S.items.indexOf(x);
  if (k === 0) return [...breaks];
  const rest = cleanBreak({ anchor: x, mode: modeOf(S.brk), columns: S.brk?.columns });
  segs.splice(si, 1, { items: S.items.slice(0, k), brk: S.brk }, { items: S.items.slice(k), brk: rest });
  return toBreaks(segs);
}

/** 区切りを解除して上のブロックへ合流（anchor の区切りを削除） */
export function removeBreakAt(breaks: readonly Break[], anchor: string): Break[] {
  return breaks.filter((b) => b.anchor !== anchor);
}

/**
 * x をフォルダから取り出す前の処理：x が区切りの anchor なら、同じブロックの次の項目に付け替える。
 * ブロックが x だけなら区切りを削除。
 */
export function detachAnchor(children: readonly string[], breaks: readonly Break[], x: string): Break[] {
  if (!breaks.some((b) => b.anchor === x)) return [...breaks];
  const anchors = new Set(breaks.map((b) => b.anchor));
  const next = children[children.indexOf(x) + 1];
  if (next !== undefined && !anchors.has(next)) return breaks.map((b) => (b.anchor === x ? { ...b, anchor: next } : b));
  return breaks.filter((b) => b.anchor !== x);
}

export interface DropPlan {
  /** chrome.bookmarks.move が必要か（並びが変わらない場合 false） */
  reorder: boolean;
  srcChildren: string[];
  srcBreaks: Break[];
  /** 別フォルダへの移動時のみ */
  dstChildren?: string[];
  dstBreaks?: Break[];
}

/**
 * ドロップ時の並びと区切りの計画。
 * - index: 移動先フォルダの「移動前の」子の並びで、この位置の前に入れる（undefined は末尾）。
 *   同じフォルダ内では Chrome と同じく、取り除く前の位置で数える。
 * - blockAnchor: 下のブロックの先頭に入れる場合、そのブロックの anchor。移動後に anchor を x に付け替える。
 */
export function planDrop(args: {
  x: string;
  src: { children: readonly string[]; breaks: readonly Break[] };
  /** 別フォルダの場合のみ */
  dst?: { children: readonly string[]; breaks: readonly Break[] };
  index?: number;
  blockAnchor?: string | null;
}): DropPlan {
  const { x, src, dst } = args;
  const srcBreaksDetached = detachAnchor(src.children, src.breaks, x);
  const attach = (bs: Break[]) =>
    args.blockAnchor && args.blockAnchor !== x
      ? bs.filter((b) => b.anchor !== x).map((b) => (b.anchor === args.blockAnchor ? { ...b, anchor: x } : b))
      : bs;

  if (!dst) {
    const rest = simulateMove(src.children, x, args.index);
    const reorder = rest.some((id, i) => id !== src.children[i]);
    return { reorder, srcChildren: rest, srcBreaks: sortBreaks(rest, attach(srcBreaksDetached)) };
  }

  const srcChildren = src.children.filter((id) => id !== x);
  const dstChildren = [...dst.children];
  dstChildren.splice(args.index ?? dstChildren.length, 0, x);
  return {
    reorder: true,
    srcChildren,
    srcBreaks: sortBreaks(srcChildren, srcBreaksDetached),
    dstChildren,
    dstBreaks: sortBreaks(dstChildren, attach([...dst.breaks])),
  };
}

/**
 * 同じ親の中での chrome.bookmarks.move の結果の並び。
 * index は「取り除く前の」並びでの挿入位置（その位置にある項目の前に入る。undefined は末尾）。
 */
export function simulateMove(children: readonly string[], x: string, index?: number): string[] {
  const old = children.indexOf(x);
  const rest = children.filter((id) => id !== x);
  let pos = index ?? children.length;
  if (old >= 0 && pos > old) pos--;
  rest.splice(Math.max(0, Math.min(pos, rest.length)), 0, x);
  return rest;
}

/** 項目の前（before）/ 後ろに入れるときの、親の中での挿入位置。offset は » メニューのようにバーの途中から始まる表示の先頭位置 */
export function insertIndex(localIndex: number, before: boolean, offset = 0): number {
  return offset + localIndex + (before ? 0 : 1);
}

/** 現在の並びに存在する区切りだけを、並び順に整列（重複は後勝ち） */
export function sortBreaks(children: readonly string[], breaks: readonly Break[]): Break[] {
  return computeBlocks(children, breaks)
    .map((b) => b.brk)
    .filter((b): b is Break => !!b)
    .map(cleanBreak);
}
