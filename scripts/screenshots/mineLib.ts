// --mine（本人のブックマークと拡張のデータで撮る）用の補助。本人のプロファイルは読むだけで、書き換えない。
// ブックマークの名前や URL はログに出さない（件数だけ）。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { BackupData } from '../../src/lib/backupPure.ts';

/** Chrome の Bookmarks ファイルの節 */
export interface ChromeBookmarkNode {
  id: string;
  type: 'folder' | 'url';
  name: string;
  url?: string;
  children?: ChromeBookmarkNode[];
}

export interface ChromeBookmarks {
  bar: ChromeBookmarkNode;
  other: ChromeBookmarkNode;
  synced?: ChromeBookmarkNode;
}

export const defaultProfileDir = () => join(process.env.LOCALAPPDATA ?? '', 'Google', 'Chrome', 'User Data', 'Default');

/** Bookmarks（JSON）を読む（コピーせずに読むだけ。Chrome が起動中でもよい） */
export function readChromeBookmarks(file: string): ChromeBookmarks {
  const json = JSON.parse(readFileSync(file, 'utf-8')) as { roots?: Record<string, ChromeBookmarkNode> };
  const r = json.roots;
  if (!r?.bookmark_bar || !r.other) throw new Error(`Bookmarks の形式が想定と違います: ${file}`);
  return { bar: r.bookmark_bar, other: r.other, synced: r.synced };
}

/** ダウンロードフォルダの中で、更新日時が一番新しい ideal-bookmark-bar-*.json */
export function findLatestExport(dir = join(process.env.USERPROFILE ?? '', 'Downloads')): string | null {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir)
    .filter((f) => /^ideal-bookmark-bar-.*\.json$/i.test(f))
    .map((f) => ({ f: join(dir, f), t: statSync(join(dir, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return files[0]?.f ?? null;
}

/** インストール済みのテーマのフォルダ（Preferences の extensions.theme.pack）。無ければ null */
export function findInstalledTheme(profileDir = defaultProfileDir()): string | null {
  try {
    const prefs = JSON.parse(readFileSync(join(profileDir, 'Preferences'), 'utf-8')) as {
      extensions?: { theme?: { id?: string; pack?: string } };
    };
    const pack = prefs.extensions?.theme?.pack;
    if (pack && existsSync(join(pack, 'manifest.json'))) return pack;
    const id = prefs.extensions?.theme?.id;
    if (!id) return null;
    const base = join(profileDir, 'Extensions', id);
    if (!existsSync(base)) return null;
    const ver = readdirSync(base).sort().pop();
    return ver && existsSync(join(base, ver, 'manifest.json')) ? join(base, ver) : null;
  } catch {
    return null;
  }
}

/** バーのフォルダ名 / サブフォルダ名のパスをたどる。見つからなければ、その階層の候補（フォルダ名）を返す */
export function resolvePath(bm: ChromeBookmarks, path: string[]): { ok: true; folders: ChromeBookmarkNode[] } | { ok: false; at: number; candidates: string[] } {
  const folders: ChromeBookmarkNode[] = [];
  let cur: ChromeBookmarkNode = bm.bar;
  for (let i = 0; i < path.length; i++) {
    const next = (cur.children ?? []).find((c) => c.type === 'folder' && c.name === path[i]);
    if (!next) return { ok: false, at: i, candidates: (cur.children ?? []).filter((c) => c.type === 'folder').map((c) => c.name) };
    folders.push(next);
    cur = next;
  }
  return { ok: true, folders };
}

const isWeb = (u: string | undefined): u is string => !!u && /^https?:\/\//i.test(u);

/**
 * 写る可能性のある URL（ファビコンを事前に取るため）：
 * パスのフォルダの中身、バー直下の項目、お気に入り（自分で登録）、右上のリンク
 */
export function urlsToWarm(bm: ChromeBookmarks, folders: ChromeBookmarkNode[], data: BackupData): string[] {
  const out = new Set<string>();
  for (const f of folders) for (const c of f.children ?? []) if (c.type === 'url' && isWeb(c.url)) out.add(c.url);
  for (const c of bm.bar.children ?? []) if (c.type === 'url' && isWeb(c.url)) out.add(c.url);
  for (const it of data.favorites?.items ?? []) if (isWeb(it.url)) out.add(it.url);
  for (const it of data.corner ?? []) {
    if (it.kind === 'link' && isWeb(it.url)) out.add(it.url);
    if (it.kind === 'group') for (const x of it.items) if (isWeb(x.url)) out.add(x.url);
  }
  return [...out];
}
