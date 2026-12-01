// 右上のリンク置き場（Chrome の NTP の「Gmail 画像 ⋮⋮⋮」の位置）のデータと操作（純粋関数）

export const CORNER_DISPLAYS = ['text', 'icon', 'both'] as const;
export type CornerDisplay = (typeof CORNER_DISPLAYS)[number];

export interface CornerLink {
  id: string;
  kind: 'link';
  title: string;
  url: string;
  display: CornerDisplay;
}

export interface CornerGroup {
  id: string;
  kind: 'group';
  title: string;
  items: CornerLink[];
}

export type CornerItem = CornerLink | CornerGroup;

/** 置き場の中の位置。group が null なら右上の並び、そうでなければそのグループの中 */
export interface CornerLoc {
  group: string | null;
  index: number;
}

export const CORNER_SYNC_KEY = 'corner';

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function sanitizeLink(v: unknown, seen: Set<string>): CornerLink | null {
  if (!isObj(v) || v.kind !== 'link' || typeof v.id !== 'string' || typeof v.url !== 'string' || seen.has(v.id)) return null;
  try {
    const u = new URL(v.url);
    if (!/^(https?|chrome|chrome-extension|file|ftp):$/.test(u.protocol)) return null;
  } catch {
    return null;
  }
  seen.add(v.id);
  return {
    id: v.id,
    kind: 'link',
    title: typeof v.title === 'string' ? v.title : '',
    url: v.url,
    display: (CORNER_DISPLAYS as readonly unknown[]).includes(v.display) ? (v.display as CornerDisplay) : 'text',
  };
}

/** 読み込んだ値を検証する。不正な項目は捨て、グループの中のグループ（入れ子）は中身ごと捨てる */
export function sanitizeCorner(v: unknown): CornerItem[] {
  if (!Array.isArray(v)) return [];
  const seen = new Set<string>();
  const out: CornerItem[] = [];
  for (const it of v) {
    if (isObj(it) && it.kind === 'group') {
      if (typeof it.id !== 'string' || seen.has(it.id)) continue;
      seen.add(it.id);
      const items = Array.isArray(it.items)
        ? it.items.map((x) => sanitizeLink(x, seen)).filter((x): x is CornerLink => x !== null)
        : [];
      out.push({ id: it.id, kind: 'group', title: typeof it.title === 'string' ? it.title : '', items });
    } else {
      const l = sanitizeLink(it, seen);
      if (l) out.push(l);
    }
  }
  return out;
}

/** id の項目と、その場所 */
export function findCorner(list: readonly CornerItem[], id: string): { item: CornerItem; loc: CornerLoc } | null {
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    if (it.id === id) return { item: it, loc: { group: null, index: i } };
    if (it.kind === 'group') {
      const j = it.items.findIndex((x) => x.id === id);
      if (j >= 0) return { item: it.items[j], loc: { group: it.id, index: j } };
    }
  }
  return null;
}

const clone = (list: readonly CornerItem[]): CornerItem[] =>
  list.map((it) => (it.kind === 'group' ? { ...it, items: it.items.map((x) => ({ ...x })) } : { ...it }));

/** loc の位置に項目を入れる（グループの中にグループは入れない）。入れられなければ元のまま */
export function insertCorner(list: readonly CornerItem[], item: CornerItem, loc: CornerLoc): CornerItem[] {
  const next = clone(list);
  if (loc.group === null) {
    next.splice(Math.max(0, Math.min(loc.index, next.length)), 0, item);
    return next;
  }
  if (item.kind === 'group') return next;
  const g = next.find((x): x is CornerGroup => x.kind === 'group' && x.id === loc.group);
  if (!g) return next;
  g.items.splice(Math.max(0, Math.min(loc.index, g.items.length)), 0, item);
  return next;
}

export function removeCorner(list: readonly CornerItem[], id: string): CornerItem[] {
  return clone(list)
    .filter((x) => x.id !== id)
    .map((x) => (x.kind === 'group' ? { ...x, items: x.items.filter((y) => y.id !== id) } : x));
}

/**
 * id の項目を loc へ移す。loc.index は移動先の「取り除く前の」並びでの位置（ブックマークの move と同じ数え方）。
 * グループをグループの中へは移せない。並びが変わらなければ同じ内容を返す。
 */
export function moveCorner(list: readonly CornerItem[], id: string, loc: CornerLoc): CornerItem[] {
  const found = findCorner(list, id);
  if (!found) return clone(list);
  if (found.item.kind === 'group' && loc.group !== null) return clone(list);
  if (loc.group !== null && !list.some((x) => x.kind === 'group' && x.id === loc.group)) return clone(list);
  let index = loc.index;
  if (found.loc.group === loc.group && index > found.loc.index) index--;
  return insertCorner(removeCorner(list, id), found.item, { group: loc.group, index });
}

export function updateCornerItem(list: readonly CornerItem[], id: string, patch: Partial<Pick<CornerLink, 'title' | 'url' | 'display'>>): CornerItem[] {
  return clone(list).map((x) => {
    if (x.id === id) return x.kind === 'group' ? { ...x, ...(patch.title !== undefined ? { title: patch.title } : {}) } : { ...x, ...patch };
    if (x.kind === 'group') return { ...x, items: x.items.map((y) => (y.id === id ? { ...y, ...patch } : y)) };
    return x;
  });
}

/** グループを解除して、中身をグループのあった位置に出す */
export function ungroupCorner(list: readonly CornerItem[], groupId: string): CornerItem[] {
  const next = clone(list);
  const i = next.findIndex((x) => x.kind === 'group' && x.id === groupId);
  if (i < 0) return next;
  const g = next[i] as CornerGroup;
  next.splice(i, 1, ...g.items);
  return next;
}

/** グループから出す（グループのすぐ後ろへ） */
export function moveOutOfGroup(list: readonly CornerItem[], id: string): CornerItem[] {
  const found = findCorner(list, id);
  if (!found || found.loc.group === null) return clone(list);
  const gi = list.findIndex((x) => x.id === found.loc.group);
  return moveCorner(list, id, { group: null, index: gi + 1 });
}

/** 既定値（初回のみ）。名前は呼び出し側で翻訳して渡す */
export function defaultCorner(names: {
  gmail: string;
  calendar: string;
  images: string;
  apps: string;
  apps_items: [title: string, url: string][];
}, newId: () => string): CornerItem[] {
  return [
    { id: newId(), kind: 'link', title: names.gmail, url: 'https://mail.google.com/mail/', display: 'text' },
    { id: newId(), kind: 'link', title: names.calendar, url: 'https://calendar.google.com/', display: 'text' },
    { id: newId(), kind: 'link', title: names.images, url: 'https://www.google.com/imghp', display: 'text' },
    {
      id: newId(),
      kind: 'group',
      title: names.apps,
      items: names.apps_items.map(([title, url]) => ({ id: newId(), kind: 'link', title, url, display: 'both' })),
    },
  ];
}

/** 既定の「Google アプリ」の中身（翻訳キーと公開 URL）。右上に直接出す Gmail・カレンダーは重複するので入れない */
export const GOOGLE_APPS = [
  ['corner.app.account', 'https://myaccount.google.com/'],
  ['corner.app.search', 'https://www.google.com/'],
  ['corner.app.maps', 'https://www.google.com/maps'],
  ['corner.app.youtube', 'https://www.youtube.com/'],
  ['corner.app.news', 'https://news.google.com/'],
  ['corner.app.drive', 'https://drive.google.com/'],
  ['corner.app.translate', 'https://translate.google.com/'],
  ['corner.app.photos', 'https://photos.google.com/'],
  ['corner.app.sheets', 'https://docs.google.com/spreadsheets/'],
  ['corner.app.keep', 'https://keep.google.com/'],
] as const;
