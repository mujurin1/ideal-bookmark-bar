import { render } from 'solid-js/web';
import { App } from './App';
import { initBackground } from './lib/background';
import { initBookmarks } from './lib/bookmarks';
import { initFont } from './lib/font';
import { initFavorites } from './lib/favorites';
import { initLayout } from './lib/layout';
import { initNtp } from './lib/ntp';
import { initCorner } from './lib/corner';
import { initDoodle } from './lib/doodle';
import { initI18n, t } from './i18n';
import { takeImportedFlag } from './lib/backup';
import { toast } from './lib/ui';
import './styles.css';

async function boot() {
  // `vite` の dev サーバ（chrome.* が無い通常のページ）ではモックを入れる。本番ビルドには含まれない
  if (import.meta.env.DEV && !(globalThis as { chrome?: { bookmarks?: unknown } }).chrome?.bookmarks) {
    const { installMockChrome } = await import('./dev/mockChrome');
    installMockChrome();
  }

  // 言語を先に決める（フォントの既定や、各 store のお知らせの文言に使う）
  await initI18n().catch(console.error);
  // 今日のロゴはキャッシュを読んでから描く（ロゴの有無で検索バーの位置が変わるので、後から出ると跳ねる）。古ければ後ろで取得する
  const results = await Promise.allSettled([initBookmarks(), initLayout(), initFont(), initNtp(), initFavorites(), initCorner(), initDoodle()]);
  results.forEach((r) => r.status === 'rejected' && console.error(r.reason));
  // 背景は描画をブロックしない
  initBackground().catch(console.error);

  render(() => <App />, document.getElementById('root')!);
  // 全データの読み込み後の再読み込みなら、お知らせを出す
  if (takeImportedFlag()) toast(t('import.done'));
}

void boot();
