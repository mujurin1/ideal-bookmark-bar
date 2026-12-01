// 背景画像（IndexedDB）と Chrome テーマの取り込み
import { createStore } from 'solid-js/store';
import { t } from '../i18n';

export const BG_SIZES = ['cover', 'contain', 'auto'] as const;
export type BgSize = (typeof BG_SIZES)[number];
export const BG_REPEATS = ['no-repeat', 'repeat', 'repeat-x', 'repeat-y'] as const;
export type BgRepeat = (typeof BG_REPEATS)[number];
export const BG_POSITIONS = [
  'center',
  'top',
  'bottom',
  'left',
  'right',
  'top left',
  'top right',
  'bottom left',
  'bottom right',
] as const;

export interface BgSettings {
  source: 'none' | 'idb' | 'url';
  url?: string;
  position: string;
  size: BgSize;
  repeat: BgRepeat;
  /** テーマから取り込んだ背景か（テーマ解除時に一緒に消す） */
  fromTheme?: boolean;
  /** 他タブに画像の差し替えを知らせるためのリビジョン */
  rev: number;
}

export interface ThemeSettings {
  name: string;
  /** theme.colors のキー → CSS 色 */
  colors: Record<string, string>;
  hasAttribution: boolean;
  rev: number;
}

const DEFAULT_BG: BgSettings = { source: 'none', position: 'center', size: 'cover', repeat: 'no-repeat', rev: 0 };

interface BgState {
  settings: BgSettings;
  theme: ThemeSettings | null;
  /** 表示用 URL（blob: または http(s):） */
  imageUrl: string;
  attribUrl: string;
}

const [state, setState] = createStore<BgState>({ settings: DEFAULT_BG, theme: null, imageUrl: '', attribUrl: '' });
export const bgState = state;

// ---- IndexedDB ----
const DB_NAME = 'bookmarker';
const STORE = 'images';
type ImageKey = 'bg' | 'attrib';

let dbPromise: Promise<IDBDatabase> | undefined;
function db(): Promise<IDBDatabase> {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const d = await db();
  return new Promise<T>((resolve, reject) => {
    const tx = d.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req.result as T);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
const idbGet = (k: ImageKey) => idb<Blob | undefined>('readonly', (s) => s.get(k));
const idbPut = (k: ImageKey, v: Blob) => idb<IDBValidKey>('readwrite', (s) => s.put(v, k));
const idbDelete = (k: ImageKey) => idb<undefined>('readwrite', (s) => s.delete(k));

// ---- 全データの書き出し / 読み込み ----

export async function imagesForBackup(): Promise<{ bg?: Blob; attrib?: Blob }> {
  const [bg, attrib] = await Promise.all([idbGet('bg'), idbGet('attrib')]);
  return { bg, attrib };
}

export async function restoreImages(imgs: { bg?: Blob; attrib?: Blob }) {
  if (imgs.bg) await idbPut('bg', imgs.bg);
  if (imgs.attrib) await idbPut('attrib', imgs.attrib);
}

// ---- 読み込み ----

let objectUrls: string[] = [];
function revokeAll() {
  objectUrls.forEach((u) => URL.revokeObjectURL(u));
  objectUrls = [];
}
function toObjectUrl(b: Blob | undefined): string {
  if (!b) return '';
  const u = URL.createObjectURL(b);
  objectUrls.push(u);
  return u;
}

async function loadAll() {
  const r = (await chrome.storage.local.get(['bg', 'theme'])) as Record<string, unknown>;
  const settings = { ...DEFAULT_BG, ...((r.bg as Partial<BgSettings> | undefined) ?? {}) };
  const theme = (r.theme as ThemeSettings | undefined) ?? null;
  const [bgBlob, attribBlob] = await Promise.all([
    settings.source === 'idb' ? idbGet('bg') : Promise.resolve(undefined),
    theme?.hasAttribution ? idbGet('attrib') : Promise.resolve(undefined),
  ]);
  revokeAll();
  setState({
    settings,
    theme,
    imageUrl: settings.source === 'url' ? (settings.url ?? '') : toObjectUrl(bgBlob),
    attribUrl: toObjectUrl(attribBlob),
  });
}

let lastWritten = '';
export async function initBackground() {
  await loadAll();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || (!changes.bg && !changes.theme)) return;
    const sig = JSON.stringify([changes.bg?.newValue, changes.theme?.newValue]);
    if (sig === lastWritten) return;
    void loadAll();
  });
}

async function save(bg: BgSettings, theme: ThemeSettings | null | undefined) {
  const items: Record<string, unknown> = { bg };
  lastWritten = JSON.stringify([bg, theme === undefined ? undefined : theme]);
  if (theme === null) {
    await chrome.storage.local.remove('theme');
    lastWritten = '';
  } else if (theme !== undefined) items.theme = theme;
  await chrome.storage.local.set(items);
}

// ---- 背景画像の操作 ----

export async function setBgImageBlob(blob: Blob) {
  if (!blob.type.startsWith('image/')) throw new Error(t('bg.notImage'));
  await idbPut('bg', blob);
  const settings: BgSettings = { ...state.settings, source: 'idb', url: undefined, fromTheme: false, rev: Date.now() };
  await save(settings, undefined);
  await loadAll();
}

export async function setBgImageUrl(url: string) {
  const u = new URL(url); // 不正ならここで例外
  if (!/^(https?|data):$/.test(u.protocol)) throw new Error(t('bg.httpOnly'));
  await idbDelete('bg');
  await save({ ...state.settings, source: 'url', url: u.toString(), fromTheme: false, rev: Date.now() }, undefined);
  await loadAll();
}

export async function clearBgImage() {
  await idbDelete('bg');
  await save({ ...state.settings, source: 'none', url: undefined, fromTheme: false, rev: Date.now() }, undefined);
  await loadAll();
}

export async function updateBgSettings(patch: Partial<Pick<BgSettings, 'position' | 'size' | 'repeat'>>) {
  const settings = { ...state.settings, ...patch };
  setState('settings', settings);
  await save(settings, undefined);
}

// ---- テーマの取り込み ----

/** テーマフォルダ内のファイルを相対パスで取り出す関数 */
type FileGetter = (path: string) => Promise<Blob | null>;

const splitPath = (p: string) => p.replace(/\\/g, '/').replace(/^\.?\//, '').split('/').filter(Boolean);

/** <input webkitdirectory> で選ばれたファイル群から */
function filesGetter(files: FileList | File[]): FileGetter {
  const map = new Map<string, File>();
  for (const f of Array.from(files)) {
    const rel = (f.webkitRelativePath || f.name).replace(/\\/g, '/');
    map.set(rel.split('/').slice(1).join('/') || rel, f);
  }
  let prefix = '';
  if (!map.has('manifest.json')) {
    const found = [...map.keys()]
      .filter((k) => k.endsWith('/manifest.json'))
      .sort((a, b) => a.split('/').length - b.split('/').length || b.localeCompare(a, undefined, { numeric: true }))[0];
    if (!found) throw new Error(t('theme.noManifest'));
    prefix = found.slice(0, -'manifest.json'.length);
  }
  return async (p) => map.get(prefix + splitPath(p).join('/')) ?? null;
}

/** [r,g,b] / [r,g,b,a] → CSS 色 */
export function themeColorToCss(v: unknown): string | null {
  if (!Array.isArray(v) || v.length < 3 || !v.every((n) => typeof n === 'number')) return null;
  const [r, g, b] = v.slice(0, 3).map((n: number) => Math.max(0, Math.min(255, Math.round(n))));
  if (v.length < 4) return `rgb(${r}, ${g}, ${b})`;
  let a = Number(v[3]);
  if (a > 1) a = a / 255;
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, a))})`;
}

/** Chrome の ntp_background_alignment を CSS background-position に */
export function normalizePosition(v: unknown): string {
  if (typeof v !== 'string') return 'center';
  const words = v.toLowerCase().split(/\s+/).filter((w) => ['top', 'bottom', 'left', 'right', 'center'].includes(w));
  const vert = words.find((w) => w === 'top' || w === 'bottom');
  const horiz = words.find((w) => w === 'left' || w === 'right');
  if (vert && horiz) return `${vert} ${horiz}`;
  return vert ?? horiz ?? 'center';
}

function normalizeRepeat(v: unknown): BgRepeat {
  return (BG_REPEATS as readonly unknown[]).includes(v) ? (v as BgRepeat) : 'no-repeat';
}

async function importTheme(get: FileGetter): Promise<string> {
  const mf = await get('manifest.json');
  if (!mf) throw new Error(t('theme.noManifest'));
  const json = JSON.parse(await mf.text()) as { name?: string; theme?: Record<string, Record<string, unknown> | undefined> };
  const theme = json.theme;
  if (!theme) throw new Error(t('theme.notTheme'));

  const images = theme.images ?? {};
  const props = theme.properties ?? {};
  const colors: Record<string, string> = {};
  for (const [k, v] of Object.entries(theme.colors ?? {})) {
    const c = themeColorToCss(v);
    if (c) colors[k] = c;
  }

  const bgPath = typeof images.theme_ntp_background === 'string' ? images.theme_ntp_background : null;
  const attribPath = typeof images.theme_ntp_attribution === 'string' ? images.theme_ntp_attribution : null;
  const [bgBlob, attribBlob] = await Promise.all([bgPath ? get(bgPath) : null, attribPath ? get(attribPath) : null]);

  let settings: BgSettings = state.settings;
  if (bgBlob) {
    await idbPut('bg', bgBlob);
    settings = {
      source: 'idb',
      position: normalizePosition(props.ntp_background_alignment),
      repeat: normalizeRepeat(props.ntp_background_repeat),
      // Chrome の NTP はテーマ画像を原寸で描くので auto
      size: 'auto',
      fromTheme: true,
      rev: Date.now(),
    };
  }
  if (attribBlob) await idbPut('attrib', attribBlob);
  else await idbDelete('attrib');

  const name = typeof json.name === 'string' && !json.name.startsWith('__MSG_') ? json.name : t('theme.defaultName');
  await save(settings, { name, colors, hasAttribution: !!attribBlob, rev: Date.now() });
  await loadAll();
  return name;
}

export async function importThemeFromFiles(files: FileList | File[]): Promise<string> {
  return importTheme(filesGetter(files));
}

export async function clearTheme() {
  await idbDelete('attrib');
  let settings = state.settings;
  if (settings.fromTheme) {
    await idbDelete('bg');
    settings = { ...DEFAULT_BG, rev: Date.now() };
  }
  await save(settings, null);
  await loadAll();
}

// ---- CSS 変数への反映 ----

let applied: string[] = [];
/** theme.colors を --theme-<key> 形式の CSS 変数として :root に設定 */
export function applyThemeVars(colors: Record<string, string>) {
  const root = document.documentElement;
  applied.forEach((k) => root.style.removeProperty(k));
  applied = [];
  for (const [k, v] of Object.entries(colors)) {
    const name = `--theme-${k.replace(/_/g, '-')}`;
    root.style.setProperty(name, v);
    applied.push(name);
  }
  // パネル背景用に ntp_section の色から alpha を除いた不透明色（CSS 側で白と混色する）
  const m = colors.ntp_section?.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (m) {
    const name = '--theme-ntp-section-rgb';
    root.style.setProperty(name, `rgb(${m[1]}, ${m[2]}, ${m[3]})`);
    applied.push(name);
  }
}
