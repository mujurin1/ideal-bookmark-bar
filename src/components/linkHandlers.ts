// リンク（<a href>）のクリック処理。通常の URL はブラウザ標準の挙動に任せる
import type { BNode } from '../lib/bookmarks';
import { t } from '../i18n';
import { isBookmarklet, isSpecialUrl, openSpecialUrl } from '../lib/chromeApi';
import { toast } from '../lib/ui';

export function linkTooltip(n: BNode): string {
  return n.title ? `${n.title}\n${n.url ?? ''}` : (n.url ?? '');
}

export function handleLinkClick(e: MouseEvent, url: string) {
  if (isBookmarklet(url)) {
    e.preventDefault();
    toast(t('link.bookmarklet'));
    return;
  }
  if (isSpecialUrl(url)) {
    // chrome:// などは拡張ページからのリンク遷移がブロックされるので tabs API で開く
    e.preventDefault();
    openSpecialUrl(url, e.ctrlKey || e.metaKey || e.shiftKey);
  }
}

export function handleLinkAuxClick(e: MouseEvent, url: string) {
  if (e.button !== 1) return;
  if (isBookmarklet(url)) {
    e.preventDefault();
    return;
  }
  if (isSpecialUrl(url)) {
    e.preventDefault();
    openSpecialUrl(url, true);
  }
}
