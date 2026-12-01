// お気に入り（タイル）の store。自分のリストと非表示リストは storage.sync（分割保存）、
// 「よく使うサイト」は chrome.topSites。変更は history に記録して取り消せる。
import { createStore, reconcile, unwrap } from 'solid-js/store';
import {
  defaultTitle,
  fromSyncItems,
  isFavKey,
  moveInList,
  normalizeUrl,
  sanitizeFav,
  toSyncItems,
  type FavData,
  type FavItem,
} from './favPure';
import { discardHistoryOf, record, registerExtraState } from './history';
import { toast } from './ui';
import { t, type MessageKey } from '../i18n';

export type { FavItem } from './favPure';

export interface TopSite {
  url: string;
  title: string;
}

interface FavState extends FavData {
  top: TopSite[];
  loaded: boolean;
}

const [state, setState] = createStore<FavState>({ items: [], hidden: [], top: [], loaded: false });
export const favState = state;

const LOCAL_FALLBACK = 'favorites_local';
const data = (): FavData => JSON.parse(JSON.stringify({ items: unwrap(state.items), hidden: unwrap(state.hidden) })) as FavData;

let lastSaved = '';
let saveTimer: number | undefined;

function applyData(d: FavData) {
  setState('items', reconcile(d.items, { key: 'id' }));
  setState('hidden', reconcile(d.hidden));
}

async function load(): Promise<FavData> {
  const all = (await chrome.storage.sync.get(null)) as Record<string, unknown>;
  const fromSync = fromSyncItems(all);
  if (fromSync) return fromSync;
  const l = (await chrome.storage.local.get(LOCAL_FALLBACK)) as Record<string, unknown>;
  return sanitizeFav(l[LOCAL_FALLBACK]);
}

function scheduleSave() {
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void save(), 200);
}

async function save() {
  const d = data();
  const json = JSON.stringify(d);
  if (json === lastSaved) return;
  lastSaved = json;
  try {
    const existing = Object.keys((await chrome.storage.sync.get(null)) as Record<string, unknown>);
    const { items, remove } = toSyncItems(d, existing);
    await chrome.storage.sync.set(items);
    if (remove.length) await chrome.storage.sync.remove(remove);
    await chrome.storage.local.remove(LOCAL_FALLBACK);
  } catch (e) {
    // 同期の容量（合計 100KB など）を超えた場合は、この端末だけに保存する
    await chrome.storage.local.set({ [LOCAL_FALLBACK]: d });
    toast(t('fav.syncFailed', { msg: e instanceof Error ? e.message : String(e) }));
  }
}

export async function loadTopSites() {
  if (!chrome.topSites?.get) return;
  try {
    const list = await chrome.topSites.get();
    setState('top', reconcile(list.map((x) => ({ url: x.url, title: x.title || defaultTitle(x.url) }))));
  } catch (e) {
    console.warn('topSites', e);
  }
}

export async function initFavorites() {
  const d = await load();
  lastSaved = JSON.stringify(d);
  applyData(d);
  setState('loaded', true);
  void loadTopSites();

  // 履歴（元に戻す / やり直す）の対象にする
  registerExtraState('favorites', {
    snapshot: () => data(),
    apply: (v) => {
      applyData(sanitizeFav(v));
      scheduleSave();
    },
  });

  // 他の端末（storage.sync）からの変更を反映する
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !Object.keys(changes).some(isFavKey)) return;
    void (async () => {
      const all = (await chrome.storage.sync.get(null)) as Record<string, unknown>;
      const d = fromSyncItems(all);
      if (!d) return; // 断片の書き込み途中
      const json = JSON.stringify(d);
      if (json === lastSaved || json === JSON.stringify(data())) return;
      lastSaved = json;
      applyData(d);
      discardHistoryOf('favorites'); // 整合が取れなくなるので、お気に入りの履歴は捨てる
    })();
  });
}

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function mutate(label: MessageKey, fn: (d: FavData) => FavData) {
  record(label, () => {
    applyData(fn(data()));
  });
  scheduleSave();
}

/** 自分のリストに追加（url は入力のまま。不正なら false） */
export function addFav(title: string, urlInput: string, index?: number): boolean {
  const url = normalizeUrl(urlInput);
  if (!url) return false;
  const item: FavItem = { id: newId(), title: title.trim() || defaultTitle(url), url };
  mutate('label.favAdd', (d) => {
    const items = [...d.items];
    items.splice(index ?? items.length, 0, item);
    return { ...d, items };
  });
  return true;
}

export function updateFav(id: string, title: string, urlInput: string): boolean {
  const url = normalizeUrl(urlInput);
  if (!url) return false;
  mutate('label.favEdit', (d) => ({
    ...d,
    items: d.items.map((x) => (x.id === id ? { ...x, title: title.trim() || defaultTitle(url), url } : x)),
  }));
  return true;
}

export function removeFav(id: string) {
  mutate('label.favRemove', (d) => ({ ...d, items: d.items.filter((x) => x.id !== id) }));
}

/** 並べ替え（index は移動前の並びでの挿入位置） */
export function moveFav(id: string, index: number) {
  const next = moveInList(state.items, id, index);
  if (next.every((x, i) => x.id === state.items[i]?.id)) return;
  mutate('label.favMove', (d) => ({ ...d, items: moveInList(d.items, id, index) }));
}

/** よく使うサイトを非表示にする */
export function hideSite(url: string) {
  mutate('label.siteHide', (d) => ({ ...d, hidden: [...new Set([...d.hidden, url])] }));
}

export function unhideAll() {
  mutate('label.unhide', (d) => ({ ...d, hidden: [] }));
}

/**
 * 「よく使うサイト」で表示されるもの（非表示を除き、最大 max 件）を自分のリストの末尾にコピーする。
 * すでにリストにある URL は除く。追加した件数を返す（Undo は 1 件）。
 */
export async function copyFromTopSites(max: number): Promise<number> {
  await loadTopSites();
  const have = new Set(state.items.map((x) => x.url));
  const add: FavItem[] = [];
  for (const s of visibleTopSites(max)) {
    const url = normalizeUrl(s.url);
    if (!url || have.has(url)) continue;
    have.add(url);
    add.push({ id: newId(), title: s.title.trim() || defaultTitle(url), url });
  }
  if (add.length) mutate('label.copyTop', (d) => ({ ...d, items: [...d.items, ...add] }));
  return add.length;
}

/** 表示するタイル（よく使うサイトは非表示を除く） */
/** 書き出し用 */
export const favoritesForBackup = (): FavData => data();

/** 読み込み：置き換えてすぐ保存する */
export async function replaceFavorites(d: FavData) {
  applyData(d);
  lastSaved = '';
  window.clearTimeout(saveTimer);
  await save();
}

export function visibleTopSites(max: number): TopSite[] {
  const hidden = new Set(state.hidden);
  return state.top.filter((s) => !hidden.has(s.url)).slice(0, max);
}
