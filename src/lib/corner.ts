// 右上のリンク置き場の store。storage.sync の "corner" 系（お気に入りと同じ分割保存）に保存し、
// 他の端末からの変更の反映と Undo（history の registerExtraState）もお気に入りと同じ方針にする
import { createStore, reconcile, unwrap } from 'solid-js/store';
import { t, type MessageKey } from '../i18n';
import {
  CORNER_SYNC_KEY,
  defaultCorner,
  findCorner,
  GOOGLE_APPS,
  insertCorner,
  moveCorner,
  moveOutOfGroup,
  removeCorner,
  sanitizeCorner,
  ungroupCorner,
  updateCornerItem,
  type CornerDisplay,
  type CornerItem,
  type CornerLoc,
} from './cornerPure';
import { defaultTitle, fromSyncItemsFor, isSyncKeyOf, normalizeUrl, toSyncItemsFor } from './favPure';
import { discardHistoryOf, record, registerExtraState } from './history';
import { toast } from './ui';

export type { CornerDisplay, CornerGroup, CornerItem, CornerLink, CornerLoc } from './cornerPure';

const [state, setState] = createStore<{ items: CornerItem[]; loaded: boolean }>({ items: [], loaded: false });
export const cornerState = state;

const LOCAL_FALLBACK = 'corner_local';
const data = (): CornerItem[] => JSON.parse(JSON.stringify(unwrap(state.items))) as CornerItem[];
let lastSaved = '';
let saveTimer: number | undefined;

const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function apply(list: CornerItem[]) {
  setState('items', reconcile(list, { key: 'id' }));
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
    const { items, remove } = toSyncItemsFor(CORNER_SYNC_KEY, d, existing);
    await chrome.storage.sync.set(items);
    if (remove.length) await chrome.storage.sync.remove(remove);
    await chrome.storage.local.remove(LOCAL_FALLBACK);
  } catch (e) {
    await chrome.storage.local.set({ [LOCAL_FALLBACK]: d });
    toast(t('fav.syncFailed', { msg: e instanceof Error ? e.message : String(e) }));
  }
}

/** 既定値（初回のみ。その時点の言語で名前を入れる） */
function makeDefaults(): CornerItem[] {
  return defaultCorner(
    {
      gmail: t('corner.gmail'),
      calendar: t('corner.app.calendar'),
      images: t('corner.images'),
      apps: t('corner.apps'),
      apps_items: GOOGLE_APPS.map(([key, url]) => [t(key as MessageKey), url] as [string, string]),
    },
    newId,
  );
}

export async function initCorner() {
  const all = (await chrome.storage.sync.get(null)) as Record<string, unknown>;
  let list: CornerItem[];
  const synced = fromSyncItemsFor(CORNER_SYNC_KEY, all);
  if (synced !== null) list = sanitizeCorner(synced);
  else {
    const l = (await chrome.storage.local.get(LOCAL_FALLBACK)) as Record<string, unknown>;
    if (l[LOCAL_FALLBACK] !== undefined) list = sanitizeCorner(l[LOCAL_FALLBACK]);
    else {
      list = makeDefaults();
      apply(list);
      void save();
    }
  }
  lastSaved = JSON.stringify(list);
  apply(list);
  setState('loaded', true);

  registerExtraState('corner', {
    snapshot: () => data(),
    apply: (v) => {
      apply(sanitizeCorner(v));
      scheduleSave();
    },
  });

  // 他の端末からの変更
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !Object.keys(changes).some((k) => isSyncKeyOf(CORNER_SYNC_KEY, k))) return;
    void (async () => {
      const v = fromSyncItemsFor(CORNER_SYNC_KEY, (await chrome.storage.sync.get(null)) as Record<string, unknown>);
      if (v === null) return;
      const list = sanitizeCorner(v);
      const json = JSON.stringify(list);
      if (json === lastSaved || json === JSON.stringify(data())) return;
      lastSaved = json;
      apply(list);
      discardHistoryOf('corner');
    })();
  });
}

function mutate(label: MessageKey, fn: (list: CornerItem[]) => CornerItem[]) {
  record(label, () => apply(fn(data())));
  scheduleSave();
}

// ---- 操作 ----

export function addCornerLink(title: string, urlInput: string, loc: CornerLoc, display: CornerDisplay = 'icon'): boolean {
  const url = normalizeUrl(urlInput);
  if (!url) return false;
  const item: CornerItem = { id: newId(), kind: 'link', title: title.trim() || defaultTitle(url), url, display };
  mutate('label.cornerAdd', (l) => insertCorner(l, item, loc));
  return true;
}

export function editCornerLink(id: string, title: string, urlInput: string): boolean {
  const url = normalizeUrl(urlInput);
  if (!url) return false;
  mutate('label.cornerEdit', (l) => updateCornerItem(l, id, { title: title.trim() || defaultTitle(url), url }));
  return true;
}

export function renameCorner(id: string, title: string) {
  const found = findCorner(state.items, id);
  if (!found || found.item.title === title) return;
  mutate('label.cornerRename', (l) => updateCornerItem(l, id, { title }));
}

export function setCornerDisplay(id: string, display: CornerDisplay) {
  mutate('label.cornerDisplay', (l) => updateCornerItem(l, id, { display }));
}

export function removeCornerItem(id: string) {
  const found = findCorner(state.items, id);
  mutate(found?.item.kind === 'group' ? 'label.cornerRemoveGroup' : 'label.cornerRemove', (l) => removeCorner(l, id));
}

export function moveCornerItem(id: string, loc: CornerLoc) {
  const next = moveCorner(data(), id, loc);
  if (JSON.stringify(next) === JSON.stringify(data())) return;
  mutate('label.cornerMove', () => next);
}

export function addCornerGroup(loc: CornerLoc = { group: null, index: Number.MAX_SAFE_INTEGER }) {
  const id = newId();
  mutate('label.cornerAddGroup', (l) => insertCorner(l, { id, kind: 'group', title: t('corner.newGroup'), items: [] }, { ...loc, group: null }));
  return id;
}

export function ungroupCornerGroup(id: string) {
  mutate('label.cornerUngroup', (l) => ungroupCorner(l, id));
}

export function moveCornerOutOfGroup(id: string) {
  mutate('label.cornerOutOfGroup', (l) => moveOutOfGroup(l, id));
}

// ---- 書き出し / 読み込み ----

/** 最初の状態（Gmail・画像・Google アプリ。名前は今の言語）に戻す。Undo で戻せる */
export function resetCorner() {
  mutate('label.cornerReset', () => makeDefaults());
}

export const cornerForBackup = (): CornerItem[] => data();

export async function replaceCorner(list: CornerItem[]) {
  apply(sanitizeCorner(list));
  lastSaved = '';
  window.clearTimeout(saveTimer);
  await save();
}
