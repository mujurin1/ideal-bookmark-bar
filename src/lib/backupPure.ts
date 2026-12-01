// 全データの書き出し / 読み込みの形式・検証・旧形式の変換（純粋関数）
import { isLangSetting, type LangSetting, type MessageKey } from '../i18n/core';
import { sanitizeFav, type FavData } from './favPure';
import { sanitizeCorner, type CornerItem } from './cornerPure';
import { sanitizeDecors, sanitizeLayouts, type Decor, type FolderLayout } from './repair';

export const BACKUP_FORMAT = 'ideal-bookmark-bar';
export const BACKUP_VERSION = 1;

export interface ImageData {
  type: string;
  base64: string;
}

/** 書き出すデータ。含まれている項目だけを読み込む */
export interface BackupData {
  layout?: Record<string, FolderLayout>;
  decor?: Record<string, Decor>;
  /** 背景の表示設定（storage.local の "bg"） */
  bg?: Record<string, unknown>;
  bgImage?: ImageData;
  /** テーマ（色など。storage.local の "theme"） */
  theme?: Record<string, unknown>;
  attribImage?: ImageData;
  font?: Record<string, unknown>;
  /** 表示設定（検索バー・お気に入り・ロゴ・設定タブ） */
  ntp?: Record<string, unknown>;
  lang?: LangSetting;
  favorites?: FavData;
  /** 右上のリンク置き場 */
  corner?: CornerItem[];
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  data: BackupData;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function sanitizeImage(v: unknown): ImageData | undefined {
  if (!isObj(v) || typeof v.type !== 'string' || typeof v.base64 !== 'string') return undefined;
  if (!/^image\/[\w.+-]+$/.test(v.type) || !/^[A-Za-z0-9+/]*={0,2}$/.test(v.base64) || v.base64.length === 0) return undefined;
  return { type: v.type, base64: v.base64 };
}

/** 各項目を検証して、正しいものだけを残す */
export function sanitizeBackupData(d: Record<string, unknown>): BackupData {
  const out: BackupData = {};
  if (isObj(d.layout)) out.layout = sanitizeLayouts(d.layout);
  if (isObj(d.decor)) out.decor = sanitizeDecors(d.decor);
  if (isObj(d.bg)) out.bg = d.bg;
  const bgImage = sanitizeImage(d.bgImage);
  if (bgImage) out.bgImage = bgImage;
  if (isObj(d.theme)) out.theme = d.theme;
  const attribImage = sanitizeImage(d.attribImage);
  if (attribImage) out.attribImage = attribImage;
  if (isObj(d.font)) out.font = d.font;
  if (isObj(d.ntp)) out.ntp = d.ntp;
  if (isLangSetting(d.lang)) out.lang = d.lang;
  if (isObj(d.favorites)) out.favorites = sanitizeFav(d.favorites);
  if (Array.isArray(d.corner)) out.corner = sanitizeCorner(d.corner);
  return out;
}

/**
 * 読み込んだファイルを解釈する。
 * - 新形式: { format: "ideal-bookmark-bar", version, exportedAt, data }
 * - 旧形式: { layout, decor }（app: "bookmarker" 付きのものも）
 * 解釈できなければ null。
 */
export function parseBackup(text: string): BackupData | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isObj(json)) return null;
  if (json.format === BACKUP_FORMAT) {
    if (typeof json.version !== 'number' || json.version > BACKUP_VERSION || !isObj(json.data)) return null;
    return sanitizeBackupData(json.data);
  }
  // 旧形式（レイアウトだけ）
  if ('layout' in json || 'decor' in json) {
    const out: BackupData = {};
    if (isObj(json.layout)) out.layout = sanitizeLayouts(json.layout);
    if (isObj(json.decor)) out.decor = sanitizeDecors(json.decor);
    return Object.keys(out).length ? out : null;
  }
  return null;
}

export function makeBackupFile(data: BackupData, now: Date): BackupFile {
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), data };
}

export function backupFileName(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `ideal-bookmark-bar-${y}${m}${d}.json`;
}

/** 確認ダイアログに出す内容（翻訳キーと件数） */
export function summarizeBackup(d: BackupData): { key: MessageKey; n?: number }[] {
  const out: { key: MessageKey; n?: number }[] = [];
  if (d.layout) out.push({ key: 'import.layout', n: Object.keys(d.layout).length });
  if (d.decor) out.push({ key: 'import.decor', n: Object.keys(d.decor).length });
  if (d.bg) out.push({ key: 'import.bg' });
  if (d.bgImage) out.push({ key: 'import.bgImage' });
  if (d.theme || d.attribImage) out.push({ key: 'import.theme' });
  if (d.font) out.push({ key: 'import.font' });
  if (d.ntp) out.push({ key: 'import.ntp' });
  if (d.lang) out.push({ key: 'import.lang' });
  if (d.favorites) out.push({ key: 'import.favorites', n: d.favorites.items.length });
  if (d.corner) out.push({ key: 'import.corner', n: d.corner.length });
  return out;
}

// ---- base64（Blob を JSON に入れるため） ----

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/**
 * ブックマークの ID を付け替える（別のプロファイルに同じブックマークを作り直したときなど）。
 * layout / decor のキー、区切りの anchor、snapshot を map で新しい ID にする。対応しない ID は捨てる。
 * それ以外の項目はそのまま。
 */
export function remapBackupIds(d: BackupData, map: Readonly<Record<string, string>>): BackupData {
  const out: BackupData = { ...d };
  if (d.layout) {
    const layout: NonNullable<BackupData['layout']> = {};
    for (const [folderId, l] of Object.entries(d.layout)) {
      const nf = map[folderId];
      if (!nf) continue;
      const next: (typeof layout)[string] = {
        breaks: l.breaks.filter((b) => map[b.anchor]).map((b) => ({ ...b, anchor: map[b.anchor] })),
        snapshot: l.snapshot.filter((id) => map[id]).map((id) => map[id]),
      };
      if (l.width !== undefined) next.width = l.width;
      layout[nf] = next;
    }
    out.layout = layout;
  }
  if (d.decor) {
    const decor: NonNullable<BackupData['decor']> = {};
    for (const [id, v] of Object.entries(d.decor)) if (map[id]) decor[map[id]] = v;
    out.decor = decor;
  }
  return out;
}
