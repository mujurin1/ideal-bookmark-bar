// 今日の Google ロゴ（Doodle）。storage.local の "doodle" にキャッシュし、1 日 1 回程度だけ取得する
import { createSignal } from 'solid-js';
import { DOODLE_ENDPOINT, isStale, localDate, parseDdl, sanitizeCache, type DoodleCache } from './doodlePure';

const [cache, setCache] = createSignal<DoodleCache | null>(null);
/** 表示するキャッシュ（null = まだ分からない / 取得できない） */
export const doodleCache = cache;

let fetching = false;

async function refresh() {
  if (fetching) return;
  fetching = true;
  try {
    // Cookie などは送らない。User-Agent はブラウザの既定のまま
    const res = await fetch(DOODLE_ENDPOINT, { credentials: 'omit', cache: 'no-store' });
    if (!res.ok) return;
    const parsed = parseDdl(await res.text());
    if (!parsed) return; // 形式が変わった・壊れている → 今のキャッシュを使い続ける
    const now = Date.now();
    const next: DoodleCache = { date: localDate(now), fetchedAt: now, doodle: parsed.doodle };
    setCache(next);
    await chrome.storage.local.set({ doodle: next });
  } catch {
    // オフラインなど。キャッシュを使い続ける
  } finally {
    fetching = false;
  }
}

/** キャッシュを先に表示し、古ければ後ろで更新する */
export async function initDoodle() {
  const r = (await chrome.storage.local.get('doodle')) as { doodle?: unknown };
  const c = sanitizeCache(r.doodle);
  setCache(c);
  if (isStale(c, Date.now())) void refresh();
}
