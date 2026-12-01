// レイアウトのデータモデルと、純粋関数（修復・ブロック分割・サニタイズ）。
// chrome.* や Solid に依存しないので node から直接テストできる。

export const BLOCK_MODES = ['list', 'grid', 'iconRow'] as const;
export type BlockMode = (typeof BLOCK_MODES)[number];

export interface Break {
  /** この区切りが始まる項目（ブックマーク ID） */
  anchor: string;
  mode: BlockMode;
  columns?: number;
  title?: string;
}

export interface FolderLayout {
  width?: number;
  breaks: Break[];
  /** 前回描画時の直下の子 ID 並び */
  snapshot: string[];
}

/** 強調（背景色）。色はキーで持ち、実際の色は CSS の --bg-<key> で決める */
export const DECOR_COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'gray'] as const;
export type DecorColor = (typeof DECOR_COLORS)[number];

export interface Decor {
  bg?: DecorColor;
}

export interface BlockSpec {
  /** undefined のときは先頭のデフォルトブロック（list 1 列） */
  brk?: Break;
  items: string[];
}

/** 後勝ちで anchor の重複を除く（順序は最後に出現した位置） */
function dedupeLastWins(breaks: Break[]): Break[] {
  const map = new Map<string, Break>();
  for (const b of breaks) {
    map.delete(b.anchor);
    map.set(b.anchor, b);
  }
  return [...map.values()];
}

/**
 * フォルダ描画時の修復。
 * - anchor が現在の子に無い区切りは、snapshot 上で anchor より後ろを順にたどり、
 *   次の区切りの anchor に達する前に「現在も存在する最初の項目」を新 anchor にする。
 *   見つからなければ削除。
 * - anchor 重複は後勝ち。
 * - snapshot を現在の並びで更新。
 */
export function repairLayout(prev: FolderLayout, current: readonly string[]): { layout: FolderLayout; changed: boolean } {
  const cur = new Set(current);
  const snap = prev.snapshot ?? [];
  const anchors = new Set(prev.breaks.map((b) => b.anchor));
  const repaired: Break[] = [];

  for (const b of prev.breaks) {
    if (cur.has(b.anchor)) {
      repaired.push(b);
      continue;
    }
    const p = snap.indexOf(b.anchor);
    if (p < 0) continue;
    let found: string | undefined;
    for (let i = p + 1; i < snap.length; i++) {
      const id = snap[i];
      if (anchors.has(id)) break; // 次の区切りに到達
      if (cur.has(id)) {
        found = id;
        break;
      }
    }
    if (found !== undefined) repaired.push({ ...b, anchor: found });
  }

  const index = new Map(current.map((id, i) => [id, i] as const));
  const breaks = dedupeLastWins(repaired).sort((a, b) => index.get(a.anchor)! - index.get(b.anchor)!);

  const layout: FolderLayout = { breaks, snapshot: [...current] };
  if (prev.width !== undefined) layout.width = prev.width;

  const changed = JSON.stringify(canonical(prev)) !== JSON.stringify(canonical(layout));
  return { layout, changed };
}

function canonical(l: FolderLayout) {
  return {
    width: l.width ?? null,
    breaks: l.breaks.map((b) => [b.anchor, b.mode, b.columns ?? null, b.title ?? null]),
    snapshot: l.snapshot ?? [],
  };
}

/** 子の並びと区切りからブロック列を作る（描画用。修復前でも破綻しないよう無効な anchor は無視） */
export function computeBlocks(children: readonly string[], breaks: readonly Break[]): BlockSpec[] {
  const index = new Map(children.map((id, i) => [id, i] as const));
  const valid = dedupeLastWins(breaks.filter((b) => index.has(b.anchor))).sort(
    (a, b) => index.get(a.anchor)! - index.get(b.anchor)!,
  );
  if (valid.length === 0) return [{ items: [...children] }];

  const blocks: BlockSpec[] = [];
  const first = index.get(valid[0].anchor)!;
  if (first > 0) blocks.push({ items: children.slice(0, first) });
  valid.forEach((b, k) => {
    const s = index.get(b.anchor)!;
    const e = k + 1 < valid.length ? index.get(valid[k + 1].anchor)! : children.length;
    blocks.push({ brk: b, items: children.slice(s, e) });
  });
  return blocks;
}

// ---- サニタイズ（storage / インポートから読み込んだ値の検証） ----

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function sanitizeBreak(v: unknown): Break | null {
  if (!isObj(v) || typeof v.anchor !== 'string') return null;
  const mode = (BLOCK_MODES as readonly unknown[]).includes(v.mode) ? (v.mode as BlockMode) : 'list';
  const b: Break = { anchor: v.anchor, mode };
  if (typeof v.columns === 'number' && Number.isFinite(v.columns)) {
    b.columns = Math.max(0, Math.min(12, Math.round(v.columns)));
  }
  if (typeof v.title === 'string' && v.title !== '') b.title = v.title;
  return b;
}

export function sanitizeLayouts(v: unknown): Record<string, FolderLayout> {
  const out: Record<string, FolderLayout> = {};
  if (!isObj(v)) return out;
  for (const [id, raw] of Object.entries(v)) {
    if (!isObj(raw)) continue;
    const l: FolderLayout = {
      breaks: Array.isArray(raw.breaks) ? raw.breaks.map(sanitizeBreak).filter((b): b is Break => b !== null) : [],
      snapshot: Array.isArray(raw.snapshot) ? raw.snapshot.filter((s): s is string => typeof s === 'string') : [],
    };
    if (typeof raw.width === 'number' && Number.isFinite(raw.width)) {
      l.width = Math.max(160, Math.min(4000, Math.round(raw.width)));
    }
    out[id] = l;
  }
  return out;
}

/** 旧形式（color: '#rrggbb'）を色相で一番近い背景色キーに寄せる */
export function nearestDecorColor(hex: string): DecorColor | undefined {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return undefined;
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => parseInt(h, 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (d < 0.12) return 'gray';
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 330) return 'red';
  if (h < 45) return 'orange';
  if (h < 70) return 'yellow';
  if (h < 170) return 'green';
  if (h < 260) return 'blue';
  return 'purple';
}

export function sanitizeDecors(v: unknown): Record<string, Decor> {
  const out: Record<string, Decor> = {};
  if (!isObj(v)) return out;
  for (const [id, raw] of Object.entries(v)) {
    if (!isObj(raw)) continue;
    let bg: DecorColor | undefined;
    if ((DECOR_COLORS as readonly unknown[]).includes(raw.bg)) bg = raw.bg as DecorColor;
    else if (typeof raw.color === 'string') bg = nearestDecorColor(raw.color); // 旧形式からの移行（太字・バッジは捨てる）
    if (bg) out[id] = { bg };
  }
  return out;
}
