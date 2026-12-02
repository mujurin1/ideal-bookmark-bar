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

/** 区切りの mode を変えた後の Break（見出しは残し、列数は既定に戻す） */
function withMode(brk: Break | null, anchor: string, mode: BlockMode): Break {
  const b: Break = { anchor, mode };
  if (brk?.title) b.title = brk.title;
  return b;
}

/**
 * 右クリック 1 回の「表示」：x が属するブロック全体の mode を変える。
 * デフォルトブロック（区切りなし）なら先頭項目に区切りを作る。上下と同じ表示になっても合流しない。
 */
export function setBlockMode(children: readonly string[], breaks: readonly Break[], x: string, mode: BlockMode): Break[] {
  const segs = toSegments(children, breaks);
  const S = segs.find((s) => s.items.includes(x));
  if (!S || modeOf(S.brk) === mode) return [...breaks];
  S.brk = withMode(S.brk, S.items[0], mode);
  // 上下と同じ表示になっても合流しない（区切りはユーザーが「ブロックを解除」するまで残す）
  return toBreaks(segs);
}

/**
 * 範囲 children[from..to] だけを 1 つのブロックにして mode にする。
 * - 範囲の先頭に区切り（mode、列数は既定、見出しなし）。ただし範囲の先頭が既存ブロックの先頭で
 *   見出しがあれば、その見出しを残す。
 * - 範囲の直後の項目には、その項目が元々属していたブロックの mode / columns の区切り（見出しなし）。
 * - 範囲内の他の区切りは削除。
 * - 範囲がブロックとちょうど一致するなら、そのブロックの mode を変えるだけ。
 * - normalize = true なら、範囲の上下の境目だけ正規化する。既定は false（区切りは勝手に消さない）。
 */
export function setRangeMode(
  children: readonly string[],
  breaks: readonly Break[],
  fromIndex: number,
  toIndex: number,
  mode: BlockMode,
  normalize = false,
): Break[] {
  const from = Math.max(0, Math.min(fromIndex, toIndex));
  const to = Math.min(children.length - 1, Math.max(fromIndex, toIndex));
  if (from > to) return [...breaks];
  const range = children.slice(from, to + 1);
  const first = range[0];
  const last = range[range.length - 1];
  const segs = toSegments(children, breaks);

  const exact = segs.findIndex((s) => s.items.length === range.length && s.items[0] === first && s.items[s.items.length - 1] === last);
  if (exact >= 0) {
    const S = segs[exact];
    if (modeOf(S.brk) !== mode) S.brk = withMode(S.brk, first, mode);
  } else {
    const si = segs.findIndex((s) => s.items.includes(first));
    const li = segs.findIndex((s) => s.items.includes(last));
    const F = segs[si];
    const L = segs[li];
    const k = F.items.indexOf(first);
    const parts: Seg[] = [];
    if (k > 0) parts.push({ items: F.items.slice(0, k), brk: F.brk });
    const rangeBrk: Break = { anchor: first, mode };
    if (k === 0 && F.brk?.title) rangeBrk.title = F.brk.title;
    parts.push({ items: range, brk: rangeBrk });
    const after = L.items.slice(L.items.indexOf(last) + 1);
    if (after.length) parts.push({ items: after, brk: cleanBreak({ anchor: after[0], mode: modeOf(L.brk), columns: L.brk?.columns }) });
    segs.splice(si, li - si + 1, ...parts);
  }

  if (normalize) normalizeAround(segs, first);
  return toBreaks(segs);
}

/** 範囲がすべて同じブロックに入っていれば、その mode（違えば null）。メニューの選択表示用 */
export function rangeBlockMode(children: readonly string[], breaks: readonly Break[], fromIndex: number, toIndex: number): BlockMode | null {
  const from = Math.min(fromIndex, toIndex);
  const to = Math.max(fromIndex, toIndex);
  const blocks = computeBlocks(children, breaks);
  const b = blocks.find((bl) => bl.items.includes(children[from]));
  if (!b || !b.items.includes(children[to])) return null;
  return modeOf(b.brk);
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
    // 元の位置に落としただけなら区切りも変えない（detach すると、x が先頭だったブロックから x が抜けて上のブロックに入ってしまう）。
    // - blockAnchor === x：自分自身の上半分（自分のブロックの先頭）
    // - blockAnchor なし & index が x の直後：自分の下半分 / 次の項目の上半分（自分のブロックの中）
    // index === x の位置（上のブロックの末尾の線）は「上のブロックへ移す」意味があるので続行する
    const xi = src.children.indexOf(x);
    if (!reorder && (args.blockAnchor === x || (!args.blockAnchor && args.index !== xi))) {
      return { reorder: false, srcChildren: [...src.children], srcBreaks: [...src.breaks] };
    }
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

// ---- 範囲（複数項目）の移動 ----

export interface RangeDropPlan {
  /** 並びが変わるか（false なら何もしない） */
  reorder: boolean;
  srcChildren: string[];
  srcBreaks: Break[];
  /** 別フォルダへの移動時のみ */
  dstChildren?: string[];
  dstBreaks?: Break[];
  /** chrome.bookmarks.move を順に呼ぶ引数 */
  moves: { id: string; index?: number }[];
}

/**
 * 連続した範囲 ids を、移動先の「移動前の」並びで index の位置の前へ連続して入れる計画。
 * - 移動元：範囲内に目印があった区切りは、範囲の直後の（範囲外の）項目へ引き継ぐ。そこにすでに目印があるか、
 *   ブロック内に項目が残らなければ削除。
 * - 範囲がちょうど 1 つのブロック全体（デフォルトブロックは list 扱い）なら、そのブロックの設定を持っていく：
 *   範囲の先頭にその区切り、範囲の直後の項目には落とした位置のブロックの mode/columns の区切り（見出しなし）。
 * - それ以外は項目だけが移動し、落とした位置のブロックに入る。blockAnchor（下のブロックの先頭へ）なら
 *   そのブロックの目印を範囲の先頭に付け替える。
 * - 同じフォルダで範囲の内側・両端に落とした場合は planRangeEdge（並びは変えず、区切りだけ）。
 */
export function planRangeDrop(args: {
  ids: readonly string[];
  src: { children: readonly string[]; breaks: readonly Break[] };
  /** 別フォルダの場合のみ */
  dst?: { children: readonly string[]; breaks: readonly Break[] };
  index?: number;
  blockAnchor?: string | null;
}): RangeDropPlan {
  const { src, dst } = args;
  const R = src.children.filter((id) => args.ids.includes(id)); // 並び順に揃える
  const inR = new Set(R);
  const noop: RangeDropPlan = { reorder: false, srcChildren: [...src.children], srcBreaks: [...src.breaks], moves: [] };
  if (R.length === 0) return noop;
  const from = src.children.indexOf(R[0]);
  const to = src.children.indexOf(R[R.length - 1]);

  // 同じフォルダで範囲の内側・両端：並びは変わらないが、線の位置によってはブロックが変わる
  if (!dst) {
    const index = args.index ?? src.children.length;
    if (index >= from && index <= to + 1) return planRangeEdge(R, src, index === from ? 'before' : index === to + 1 ? 'after' : 'inside', args.blockAnchor ?? null) ?? noop;
  }

  // 範囲がちょうど 1 つのブロック全体か
  const whole = computeBlocks(src.children, src.breaks).find(
    (b) => b.items.length === R.length && b.items[0] === R[0] && b.items[b.items.length - 1] === R[R.length - 1],
  );
  const carried: Break | null = whole ? cleanBreak({ ...(whole.brk ?? { anchor: R[0], mode: 'list' }), anchor: R[0] }) : null;

  // 新しい並び
  let srcChildren: string[];
  let dstChildren: string[];
  let pos: number; // 新しい並びでの範囲の先頭位置
  const rest = src.children.filter((id) => !inR.has(id));
  if (!dst) {
    const index = args.index ?? src.children.length;
    pos = index > to ? index - R.length : index;
    srcChildren = [...rest];
    srcChildren.splice(pos, 0, ...R);
    dstChildren = srcChildren;
  } else {
    srcChildren = rest;
    pos = Math.min(args.index ?? dst.children.length, dst.children.length);
    dstChildren = [...dst.children];
    dstChildren.splice(pos, 0, ...R);
  }

  const detached = detachRange(src.children, src.breaks, inR, !carried);

  // 移動先の区切り
  const base = dst ? [...dst.breaks] : detached;
  let placed: Break[];
  if (carried) {
    placed = [...base, carried];
    const after = dstChildren[pos + R.length];
    const baseAnchors = new Set(base.map((b) => b.anchor));
    if (after !== undefined && !baseAnchors.has(after)) {
      // 落とした位置のブロック（＝ after が元々属していたブロック）の表示に戻す
      const host = blockOf(dst ? dst.children : rest, base, after);
      placed.push(cleanBreak({ anchor: after, mode: modeOf(host?.brk), columns: host?.brk?.columns }));
    }
  } else if (args.blockAnchor && !inR.has(args.blockAnchor)) {
    placed = base.map((b) => (b.anchor === args.blockAnchor ? { ...b, anchor: R[0] } : b));
  } else {
    placed = base;
  }

  const moves = rangeMoveCalls(R, dst ? undefined : from, args.index);
  if (!dst) return { reorder: true, srcChildren, srcBreaks: sortBreaks(srcChildren, placed), moves };
  return {
    reorder: true,
    srcChildren,
    srcBreaks: sortBreaks(srcChildren, detached),
    dstChildren,
    dstBreaks: sortBreaks(dstChildren, placed),
    moves,
  };
}

/**
 * 範囲 inR（連続した項目）を取り除くときの区切り：範囲内に目印があった区切りは、範囲の直後の（範囲外の）項目へ
 * 引き継ぐ（最後の 1 つだけ。それ以外のブロックは範囲内で完結しているので削除）。直後の項目にすでに目印があるか、
 * 直後に項目が無ければ削除。carry = false なら引き継がない。返す区切りは並び替えていない。
 */
function detachRange(children: readonly string[], breaks: readonly Break[], inR: ReadonlySet<string>, carry = true): Break[] {
  const R = children.filter((id) => inR.has(id));
  if (!R.length) return [...breaks];
  const to = children.indexOf(R[R.length - 1]);
  const anchors = new Set(breaks.map((b) => b.anchor));
  const next = children.slice(to + 1).find((id) => !inR.has(id));
  const lastInRange = breaks
    .filter((b) => inR.has(b.anchor))
    .reduce<Break | null>((acc, b) => (!acc || children.indexOf(b.anchor) > children.indexOf(acc.anchor) ? b : acc), null);
  return breaks
    .filter((b) => !inR.has(b.anchor))
    .concat(lastInRange && carry && next !== undefined && !anchors.has(next) ? [{ ...lastInRange, anchor: next }] : []);
}

/**
 * 項目（連続した範囲）の削除後の並びと区切り。削除した項目がブロックの先頭なら、区切りは次の項目へ引き継ぐ
 * （範囲の移動の移動元と同じ規則）。
 */
export function planRemove(
  children: readonly string[],
  breaks: readonly Break[],
  ids: readonly string[],
): { children: string[]; breaks: Break[] } {
  const inR = new Set(ids);
  const rest = children.filter((id) => !inR.has(id));
  return { children: rest, breaks: sortBreaks(rest, detachRange(children, breaks, inR)) };
}

/**
 * 同じフォルダで範囲の内側・両端に落としたとき（並びは変わらない）。線の位置のブロックに範囲全体を入れる。
 * ブロック全体でも設定は持っていかない。区切りが変わらなければ null（何もしない）。
 * - before + blockAnchor なし：上のブロックの末尾の線 → 上のブロックへ
 * - before + blockAnchor = 範囲の先頭：範囲の先頭のブロックの先頭の線 → そのブロックへ
 * - after + blockAnchor あり：下のブロックの先頭の線 → 下のブロックへ（その目印を範囲の先頭へ）
 * - after + blockAnchor なし：範囲の直後の項目の上 → その項目のブロック（＝範囲の末尾のブロック）へ
 * - inside：範囲の内側は何もしない
 * 範囲内の他の目印は削除し、入れなかったブロックの残り（範囲の直後の項目から）はそのブロックの設定のまま残す。
 */
function planRangeEdge(
  R: readonly string[],
  src: { children: readonly string[]; breaks: readonly Break[] },
  where: 'before' | 'after' | 'inside',
  blockAnchor: string | null,
): RangeDropPlan | null {
  if (where === 'inside') return null;
  const inR = new Set(R);
  const idx = (id: string) => src.children.indexOf(id);
  const to = idx(R[R.length - 1]);
  const next = src.children[to + 1] as string | undefined;
  const anchors = new Set(src.breaks.map((b) => b.anchor));
  const outside = src.breaks.filter((b) => !inR.has(b.anchor));
  const inRange = src.breaks.filter((b) => inR.has(b.anchor)).sort((a, b) => idx(a.anchor) - idx(b.anchor));
  const last = inRange[inRange.length - 1] as Break | undefined;
  // 範囲の末尾のブロックの残り（範囲の直後の項目から）に、そのブロックの設定を引き継ぐ
  const keepRest = (b: Break | undefined) => (b && next !== undefined && !anchors.has(next) ? [{ ...b, anchor: next }] : []);

  let breaks: Break[];
  if (where === 'before' && !blockAnchor) {
    breaks = [...outside, ...keepRest(last)];
  } else if (where === 'before' && blockAnchor === R[0]) {
    const head = inRange[0];
    breaks = [...outside, head, ...(last !== head ? keepRest(last) : [])];
  } else if (where === 'after' && blockAnchor && !inR.has(blockAnchor)) {
    breaks = outside.map((b) => (b.anchor === blockAnchor ? { ...b, anchor: R[0] } : b));
  } else if (where === 'after' && !blockAnchor) {
    breaks = [...outside, ...(last ? [{ ...last, anchor: R[0] }] : [])];
  } else {
    return null;
  }
  const srcBreaks = sortBreaks(src.children, breaks);
  if (JSON.stringify(srcBreaks) === JSON.stringify(sortBreaks(src.children, src.breaks))) return null;
  return { reorder: true, srcChildren: [...src.children], srcBreaks, moves: [] };
}

/**
 * 範囲を順に chrome.bookmarks.move するときの index。
 * - 別フォルダ（srcFrom undefined）：index + k（index 未指定なら末尾へ順に追加）
 * - 同じフォルダで前方へ（index < 範囲の先頭）：index + k
 * - 同じフォルダで後方へ：毎回 index（取り除く前の位置で数えるので、元々 index にあった項目の直前に順に入る）
 */
export function rangeMoveCalls(ids: readonly string[], srcFrom: number | undefined, index: number | undefined) {
  return ids.map((id, k) => {
    if (index === undefined) return { id };
    if (srcFrom !== undefined && index > srcFrom) return { id, index };
    return { id, index: index + k };
  });
}


/**
 * ブロックの「結合」。first を先頭とするブロックを、上（dir = 'up'）または下（'down'）のブロックに入れる。
 * 入れた先のブロックの設定（表示・列数・見出し）が残る。
 * - up：このブロックの区切りを消す（中身は上のブロックの続きになる）
 * - down：このブロックの区切りを消し、下のブロックの区切りをこのブロックの先頭に付け替える
 * 該当するブロックが無ければ変更しない。
 */
export function mergeBlock(children: readonly string[], breaks: readonly Break[], first: string, dir: 'up' | 'down'): Break[] {
  const segs = toSegments(children, breaks);
  const i = segs.findIndex((s) => s.items[0] === first);
  if (i < 0) return [...breaks];
  const j = dir === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= segs.length) return [...breaks];
  if (dir === 'up') {
    segs[j].items.push(...segs[i].items);
  } else {
    segs[j].items.unshift(...segs[i].items);
  }
  segs.splice(i, 1);
  return toBreaks(segs);
}

/** first を先頭とするブロックの上下に、ブロックがあるか（結合ボタンの有効 / 無効） */
export function mergeTargets(children: readonly string[], breaks: readonly Break[], first: string): { up: BlockMode | null; down: BlockMode | null } {
  const segs = toSegments(children, breaks);
  const i = segs.findIndex((s) => s.items[0] === first);
  if (i < 0) return { up: null, down: null };
  return {
    up: i > 0 ? modeOf(segs[i - 1].brk) : null,
    down: i + 1 < segs.length ? modeOf(segs[i + 1].brk) : null,
  };
}

/**
 * 「ページを追加」「フォルダを追加」で作る位置（index が undefined なら末尾）。
 * - 項目（after）を右クリック：その項目のすぐ後ろ。区切りは動かさないので、その項目と同じブロックに入る
 *   （次のブロックの先頭の手前に入るため）
 * - 余白を右クリック（after なし）：そのフォルダの末尾
 * - 最上位のフォルダ（バーの「その他のブックマーク」など。親が root）の後ろには置けないので、fallbackFolderId（バー）の末尾
 */
export function addPosition(args: {
  folderId: string;
  /** folderId の子の並び */
  children: readonly string[];
  after?: string;
  rootId: string;
  fallbackFolderId: string;
}): { folderId: string; index?: number } {
  if (args.folderId === args.rootId) return { folderId: args.fallbackFolderId };
  const i = args.after === undefined ? -1 : args.children.indexOf(args.after);
  if (i < 0 || i + 1 >= args.children.length) return { folderId: args.folderId };
  return { folderId: args.folderId, index: i + 1 };
}
