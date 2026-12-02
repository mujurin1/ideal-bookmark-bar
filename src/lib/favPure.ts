// お気に入り（タイル）の純粋関数：URL の補完、並べ替え、storage.sync への分割保存

export interface FavItem {
  id: string;
  title: string;
  url: string;
}

export interface FavData {
  items: FavItem[];
  /** 「よく使うサイト」で非表示にした URL */
  hidden: string[];
}

export const EMPTY_FAV: FavData = { items: [], hidden: [] };

/** 入力された URL を整える。scheme が無ければ https:// を補う。不正なら null */
export function normalizeUrl(input: string): string | null {
  const s = input.trim();
  if (!s || /\s/.test(s)) return null; // 空白を含む URL は受け付けない（ブラウザごとに解釈が違う）
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[^/:]+:\d+(\/|$)/.test(s) ? s : `https://${s}`;
  try {
    const u = new URL(withScheme);
    if (/^https?:$/.test(u.protocol) && (!u.hostname || /[%\s]/.test(u.hostname))) return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** 名前が空のときの既定（URL のホスト名） */
export function defaultTitle(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./, '') || url;
  } catch {
    return url;
  }
}

/** ブックマークの URL の入力を整える。ブックマークレット（javascript:）は空白を含むことがあるので、そのまま使う（不正なら null） */
export function bookmarkUrl(input: string): string | null {
  const s = input.trim();
  if (/^javascript:/i.test(s)) return s.length > 'javascript:'.length ? s : null;
  return normalizeUrl(s);
}

/** 「ページを追加」の入力を、作るブックマークの名前と URL にする（不正な URL は null）。名前が空ならホスト名（ブックマークレットは空のまま） */
export function newPageInput(title: string, url: string): { title: string; url: string } | null {
  const u = bookmarkUrl(url);
  if (!u) return null;
  return { title: title.trim() || (/^javascript:/i.test(u) ? '' : defaultTitle(u)), url: u };
}

/**
 * id の項目を、移動前の並びで index の位置の前へ移す（index は取り除く前の位置で数える。
 * ブックマークの move と同じ数え方）。並びが変わらなければ同じ配列の内容を返す。
 */
export function moveInList<T extends { id: string }>(list: readonly T[], id: string, index: number): T[] {
  const old = list.findIndex((x) => x.id === id);
  if (old < 0) return [...list];
  const rest = list.filter((x) => x.id !== id);
  let pos = Math.max(0, Math.min(index, list.length));
  if (pos > old) pos--;
  rest.splice(pos, 0, list[old]);
  return rest;
}

/** 読み込んだ値を検証する */
export function sanitizeFav(v: unknown): FavData {
  if (typeof v !== 'object' || v === null) return { items: [], hidden: [] };
  const o = v as Record<string, unknown>;
  const items = Array.isArray(o.items)
    ? o.items.filter(
        (x): x is FavItem =>
          typeof x === 'object' &&
          x !== null &&
          typeof (x as FavItem).id === 'string' &&
          typeof (x as FavItem).url === 'string' &&
          typeof (x as FavItem).title === 'string',
      )
    : [];
  const hidden = Array.isArray(o.hidden) ? o.hidden.filter((x): x is string => typeof x === 'string') : [];
  return { items: items.map((x) => ({ id: x.id, title: x.title, url: x.url })), hidden: [...new Set(hidden)] };
}

// ---- storage.sync への分割保存 ----
// 1 キーあたり 8KB（キー名＋JSON にした値のバイト数）の上限があるので、JSON 文字列を分割して
// favorites（{ v, n }）と favorites_0 .. favorites_{n-1}（文字列の断片）に保存する。

export const SYNC_KEY = 'favorites';
/** 1 断片の上限（キー名や JSON のエスケープを見込んで 8192 より小さめ） */
export const PART_BUDGET = 7000;

const utf8Bytes = (s: string) => new TextEncoder().encode(s).length;

/** 文字列を、JSON にしたときのバイト数が budget 以下になる断片に分ける（サロゲートペアは割らない） */
export function splitString(s: string, budget = PART_BUDGET): string[] {
  const parts: string[] = [];
  let cur = '';
  let curBytes = 2; // 両端の引用符
  for (const ch of s) {
    const b = utf8Bytes(JSON.stringify(ch)) - 2;
    if (cur && curBytes + b > budget) {
      parts.push(cur);
      cur = '';
      curBytes = 2;
    }
    cur += ch;
    curBytes += b;
  }
  if (cur || parts.length === 0) parts.push(cur);
  return parts;
}

/**
 * key（{ v, n }）と key_0 .. key_{n-1}（JSON 文字列の断片）に分けて保存するアイテムと、消すべき古い断片のキー。
 * お気に入り（favorites）と右上のリンク（corner）で共通。
 */
export function toSyncItemsFor(key: string, value: unknown, existingKeys: readonly string[] = [], budget = PART_BUDGET) {
  const prefix = `${key}_`;
  const parts = splitString(JSON.stringify(value), budget);
  const items: Record<string, unknown> = { [key]: { v: 1, n: parts.length } };
  parts.forEach((p, i) => (items[`${prefix}${i}`] = p));
  const remove = existingKeys.filter((k) => k.startsWith(prefix) && !(k in items));
  return { items, remove };
}

/** toSyncItemsFor で保存した値を戻す（JSON をパースしただけの値）。無い・壊れていれば null */
export function fromSyncItemsFor(key: string, all: Record<string, unknown>): unknown {
  const meta = all[key] as { v?: number; n?: number } | undefined;
  if (!meta || typeof meta.n !== 'number') return null;
  let json = '';
  for (let i = 0; i < meta.n; i++) {
    const p = all[`${key}_${i}`];
    if (typeof p !== 'string') return null;
    json += p;
  }
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

export const isSyncKeyOf = (key: string, k: string) => k === key || k.startsWith(`${key}_`);

/** 保存するアイテム（set に渡す）と、消すべき古い断片のキー */
export function toSyncItems(data: FavData, existingKeys: readonly string[] = [], budget = PART_BUDGET) {
  return toSyncItemsFor(SYNC_KEY, data, existingKeys, budget);
}

/** storage.sync から読んだアイテムを戻す。壊れていれば null */
export function fromSyncItems(all: Record<string, unknown>): FavData | null {
  const v = fromSyncItemsFor(SYNC_KEY, all);
  return v === null ? null : sanitizeFav(v);
}

export const isFavKey = (k: string) => isSyncKeyOf(SYNC_KEY, k);
