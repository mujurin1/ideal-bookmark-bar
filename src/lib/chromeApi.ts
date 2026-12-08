// chrome.* まわりの小さなヘルパー

/** 実際に拡張機能として動いているか（dev サーバのモックでは false） */
export const isExtension = (): boolean => typeof chrome !== 'undefined' && !!chrome.runtime?.id;

/** Chrome の _favicon API の URL。拡張でない環境では頭文字アイコン */
export function faviconUrl(pageUrl: string, size = 32): string {
  if (!isExtension()) return letterIcon(pageUrl);
  const u = new URL(chrome.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', pageUrl);
  u.searchParams.set('size', String(size));
  return u.toString();
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** 頭文字＋ハッシュ色の SVG data URL（フォールバック用） */
export function letterIcon(pageUrl: string): string {
  const host = hostOf(pageUrl);
  const ch = (host.match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();
  let h = 0;
  for (const c of host) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">` +
    `<rect width="32" height="32" rx="7" fill="hsl(${hue},45%,52%)"/>` +
    `<text x="16" y="22" font-family="Segoe UI,Arial,sans-serif" font-size="18" font-weight="600" fill="#fff" text-anchor="middle">${escapeXml(ch)}</text>` +
    `</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(s: string) {
  return s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** <a href> では開けないスキーム（拡張ページからのリンク遷移がブロックされるもの） */
const SPECIAL = /^(chrome|chrome-extension|chrome-untrusted|edge|about|file|view-source|devtools):/i;
export const isSpecialUrl = (url: string) => SPECIAL.test(url);
export const isBookmarklet = (url: string) => /^javascript:/i.test(url);

/** 開く場所：今のタブ / 新しいタブ（裏で） / 新しいウィンドウ */
export type OpenTarget = 'current' | 'tab' | 'window';

/** クリックの修飾キーから開く場所を決める（Chrome と同じく Shift は新しいウィンドウ、Ctrl / ⌘ は新しいタブ） */
export const clickTarget = (e: MouseEvent | KeyboardEvent): OpenTarget =>
  e.shiftKey ? 'window' : e.ctrlKey || e.metaKey ? 'tab' : 'current';

/** 特殊 URL を tabs / windows API で開く（どちらも権限は不要） */
export function openSpecialUrl(url: string, target: OpenTarget) {
  if (!isExtension()) {
    window.open(url, target === 'current' ? '_self' : '_blank');
    return;
  }
  if (target === 'window') void chrome.windows.create({ url });
  else if (target === 'tab') void chrome.tabs.create({ url, active: false });
  else void chrome.tabs.update({ url });
}

/** シークレット ウィンドウで開けるか（特殊 URL・ブックマークレットはシークレットで開けない） */
export const canOpenIncognito = (url: string | undefined): url is string =>
  !!url && !isSpecialUrl(url) && !isBookmarklet(url);

/** シークレット ウィンドウで開く（権限は不要。管理ポリシーでシークレットが禁止されていると失敗する） */
export async function openIncognito(url: string): Promise<void> {
  if (!isExtension()) {
    console.info('[mock] open in incognito:', url);
    window.open(url, '_blank');
    return;
  }
  await chrome.windows.create({ url, incognito: true });
}

export function openBookmarkManager(folderId: string) {
  const url = `chrome://bookmarks/?id=${encodeURIComponent(folderId)}`;
  if (!isExtension()) {
    console.info('[mock] open bookmark manager:', url);
    return;
  }
  void chrome.tabs.create({ url });
}
