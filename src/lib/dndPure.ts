// ドラッグ＆ドロップで受け渡すデータ（純粋関数）

export interface Link {
  url: string;
  title: string;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * リンクとしてドラッグするときに DataTransfer へ入れる値。
 * text/uri-list は 1 行 1 URL（CRLF 区切り）、text/plain は URL を改行区切り、text/html は <a> の並び。
 */
export function linkDragData(links: readonly Link[]): Record<string, string> {
  if (!links.length) return {};
  return {
    'text/uri-list': links.map((l) => l.url).join('\r\n'),
    'text/plain': links.map((l) => l.url).join('\n'),
    'text/html': links.map((l) => `<a href="${esc(l.url)}">${esc(l.title || l.url)}</a>`).join('<br>'),
  };
}

/** ドロップされた URL（text/uri-list の最初の URL。無ければ text/plain が 1 語のときだけ）。無ければ null */
export function pickDroppedUrl(uriList: string, plain: string): string | null {
  const uri =
    uriList
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l && !l.startsWith('#')) ?? plain.trim();
  if (!uri || /\s/.test(uri)) return null;
  return uri;
}
