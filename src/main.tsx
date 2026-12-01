import { render } from 'solid-js/web';
import { App } from './App';
import { initBackground } from './lib/background';
import { initBookmarks } from './lib/bookmarks';
import { initFont } from './lib/font';
import { initFavorites } from './lib/favorites';
import { initLayout } from './lib/layout';
import { initNtp } from './lib/ntp';
import { initDoodle } from './lib/doodle';
import './styles.css';

async function boot() {
  // `vite` の dev サーバ（chrome.* が無い通常のページ）ではモックを入れる。本番ビルドには含まれない
  if (import.meta.env.DEV && !(globalThis as { chrome?: { bookmarks?: unknown } }).chrome?.bookmarks) {
    const { installMockChrome } = await import('./dev/mockChrome');
    installMockChrome();
  }

  const results = await Promise.allSettled([initBookmarks(), initLayout(), initFont(), initNtp(), initFavorites()]);
  results.forEach((r) => r.status === 'rejected' && console.error(r.reason));
  // 背景は描画をブロックしない
  initBackground().catch(console.error);
  // 今日のロゴはキャッシュから出し、古ければ後ろで取得する
  initDoodle().catch(console.error);

  render(() => <App />, document.getElementById('root')!);
}

void boot();
