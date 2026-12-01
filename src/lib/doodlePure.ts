// 今日の Google ロゴ（Doodle）の応答のパースとキャッシュ判定（純粋関数）
//
// 応答の形（2026-12 時点の https://www.google.com/async/ddljson?async=ntp:2）:
//   )]}'
//   {"ddljson":{ "alt_text", "doodle_type": "SIMPLE" | "ANIMATED" | "INTERACTIVE" ...,
//     "large_image": { "url": "/logos/doodles/...-l.png", "width": 500, "height": 200, "is_animated_gif": false, ... },
//     "dark_large_image": {...}, "small_image", "super_g_image", "mural_image",
//     "search_url": "/search?q=...", "target_url"?, "data_uri" / "dark_data_uri"（base64。キャッシュしない）, "time_to_live_ms" }}
// Doodle が無い日は {"ddljson":{}}。

export const DOODLE_ENDPOINT = 'https://www.google.com/async/ddljson?async=ntp:2';
const BASE = 'https://www.google.com/';

/** Google の公式ロゴ（Doodle が無い日用。調査で 200 を確認した URL） */
export const GOOGLE_LOGO = {
  image: 'https://www.google.com/images/branding/googlelogo/2x/googlelogo_color_272x92dp.png',
  width: 272,
  height: 92,
  alt: 'Google',
  href: 'https://www.google.com/',
};

export interface Doodle {
  image: string;
  darkImage?: string;
  width: number;
  height: number;
  alt: string;
  href: string;
  animated: boolean;
  id?: number;
}

export interface DoodleCache {
  /** 取得した日（ローカル日付 YYYY-MM-DD） */
  date: string;
  fetchedAt: number;
  /** null = 今日は Doodle が無い */
  doodle: Doodle | null;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** 相対 URL（//host/..., /path）を絶対 URL に。http(s) 以外は捨てる */
export function absoluteUrl(u: unknown): string | null {
  if (typeof u !== 'string' || !u) return null;
  try {
    const url = new URL(u, BASE);
    return /^https?:$/.test(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

const num = (v: unknown, def: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : def);

/**
 * 応答の本文をパースする。
 * - 壊れている（JSON でない、ddljson が無い）→ null
 * - Doodle が無い日 → { doodle: null }
 */
export function parseDdl(text: string): { doodle: Doodle | null } | null {
  let body = text.trimStart();
  if (body.startsWith(")]}'")) body = body.slice(4);
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isObj(json) || !isObj(json.ddljson)) return null;
  const d = json.ddljson;
  const large = isObj(d.large_image) ? d.large_image : null;
  const image = absoluteUrl(large?.url);
  if (!large || !image) return { doodle: null };

  const href =
    absoluteUrl(d.target_url) ??
    absoluteUrl(d.search_url) ??
    `https://www.google.com/search?q=${encodeURIComponent(typeof d.alt_text === 'string' ? d.alt_text : 'Google Doodle')}`;
  const dark = isObj(d.dark_large_image) ? absoluteUrl(d.dark_large_image.url) : null;
  const doodle: Doodle = {
    image,
    width: num(large.width, 500),
    height: num(large.height, 200),
    alt: typeof d.alt_text === 'string' ? d.alt_text : '',
    href,
    animated: large.is_animated_gif === true,
  };
  if (dark && dark !== image) doodle.darkImage = dark;
  if (typeof d.id === 'number') doodle.id = d.id;
  return { doodle };
}

/** 表示サイズ（縦横比を保って maxW × maxH に収める。整数 px） */
export function fitSize(w: number, h: number, maxW = 500, maxH = 200) {
  const s = Math.min(1, maxW / w, maxH / h);
  return { width: Math.round(w * s), height: Math.round(h * s) };
}

export const localDate = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const SIX_HOURS = 6 * 60 * 60 * 1000;

/** キャッシュを更新すべきか（日付が変わった、または 6 時間以上前） */
export function isStale(cache: DoodleCache | null, now: number): boolean {
  if (!cache) return true;
  return cache.date !== localDate(now) || now - cache.fetchedAt >= SIX_HOURS || cache.fetchedAt > now;
}

export function sanitizeCache(v: unknown): DoodleCache | null {
  if (!isObj(v) || typeof v.date !== 'string' || typeof v.fetchedAt !== 'number') return null;
  const d = v.doodle;
  if (d === null) return { date: v.date, fetchedAt: v.fetchedAt, doodle: null };
  if (!isObj(d) || typeof d.image !== 'string' || typeof d.href !== 'string') return null;
  const image = absoluteUrl(d.image);
  const href = absoluteUrl(d.href);
  if (!image || !href) return null;
  const doodle: Doodle = {
    image,
    href,
    width: num(d.width, 500),
    height: num(d.height, 200),
    alt: typeof d.alt === 'string' ? d.alt : '',
    animated: d.animated === true,
  };
  const dark = absoluteUrl(d.darkImage);
  if (dark) doodle.darkImage = dark;
  if (typeof d.id === 'number') doodle.id = d.id;
  return { date: v.date, fetchedAt: v.fetchedAt, doodle };
}
