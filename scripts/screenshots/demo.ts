// デモデータで撮る（言語ごと）
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { toSyncItems, toSyncItemsFor } from '../../src/lib/favPure.ts';
import { ensureLogo, launch, settle, shoot } from './browser.ts';
import { OUT, shotOptions, type Lang } from './config.ts';
import { GOOGLE_DEMO, NAMES, S } from './demoData.ts';
import { cornerDragScene, rangeDragScene } from './scenes.ts';

export interface Backdrop {
  /** 自作の背景画像 */
  image: string;
  /** Chrome テーマのフォルダ（--theme / IBB_THEME）。指定があればこちらを使う */
  themeDir?: string;
}

export async function setupDemo(page: Page, lang: Lang, bg: Backdrop) {
  const n = NAMES[lang];
  // 前の言語のデータを消す
  await page.evaluate(async () => {
    for (const root of ['1', '2']) for (const c of await chrome.bookmarks.getChildren(root)) await chrome.bookmarks.removeTree(c.id);
    await chrome.storage.local.clear();
    await chrome.storage.sync.clear();
  });
  const ids = await page.evaluate(
    async ({ n, S }) => {
      const mk = async (parentId: string, title: string, url?: string) =>
        (await chrome.bookmarks.create(url ? { parentId, title, url } : { parentId, title })).id;
      const folder = async (parentId: string, title: string, sites: [string, string][]) => {
        const id = await mk(parentId, title);
        for (const [t, u] of sites) await mk(id, t, u);
        return id;
      };
      const out: Record<string, string> = {};
      out.work = await folder('1', n.work, [S.gmail, S.calendar, S.drive, S.slack, S.notion, S.zoom, S.figma]);
      // ショーケースのフォルダ：アイコン列（見出し）→ グリッド（見出し）→ 2 列のリスト（見出し）→ サブフォルダ
      const dev = await mk('1', n.dev);
      out.dev = dev;
      for (const k of ['github', 'stackoverflow', 'mdn', 'gitlab', 'nodejs', 'deno'] as const) out[k] = await mk(dev, S[k][0], S[k][1]);
      for (const k of ['aws', 'gcloud', 'azure', 'cloudflare', 'vercel', 'netlify'] as const) out[k] = await mk(dev, S[k][0], S[k][1]);
      for (const k of ['ts', 'react', 'vue', 'python', 'rust', 'go', 'docker', 'k8s'] as const) out[k] = await mk(dev, S[k][0], S[k][1]);
      out.archive = await folder(dev, n.archive, [S.hn, S.reddit, S.wikipedia, S.mdn]);
      out.videos = await folder('1', n.videos, [S.youtube, S.netflix, S.twitch, S.vimeo, S.spotify]);
      out.news = await folder('1', n.news, [S.bbc, S.reuters, S.hn, S.reddit]);
      out.shopping = await folder('1', n.shopping, [S.amazon, S.ebay, S.etsy]);
      out.travel = await folder('1', n.other, [S.maps, S.booking, S.airbnb]);
      await mk('1', S.wikipedia[0], S.wikipedia[1]);
      await mk('1', S.youtube[0], S.youtube[1]);
      await mk('2', n.readLater, S.hn[1]);
      await mk('2', S.reddit[0], S.reddit[1]);
      return out;
    },
    { n, S },
  );

  const favorites = toSyncItems({
    items: [S.youtube, S.gmail, S.github, S.wikipedia, S.amazon, S.netflix, S.reddit, S.spotify, S.maps, S.notion].map(([title, url], i) => ({
      id: `demo${i}`,
      title,
      url,
    })),
    hidden: [],
  }).items;

  // 右上のリンク：文字 2 つ（Gmail・画像）＋アイコン 1 つ（GitHub）＋ Google アプリのグループ
  const corner = toSyncItemsFor('corner', [
    { id: 'c-gmail', kind: 'link', title: 'Gmail', url: 'https://mail.google.com/mail/', display: 'text' },
    { id: 'c-images', kind: 'link', title: n.images, url: 'https://www.google.com/imghp', display: 'text' },
    { id: 'c-github', kind: 'link', title: 'GitHub', url: S.github[1], display: 'icon' },
    {
      id: 'c-apps',
      kind: 'group',
      title: n.apps,
      items: GOOGLE_DEMO.map((url, i) => ({ id: `c-app${i}`, kind: 'link', title: n.appNames[i], url, display: 'both' })),
    },
  ]).items;

  await page.evaluate(
    async ({ ids, n, favorites, corner, showDoodle }) => {
      // 言語は「自動」のまま（Chrome の --lang で切り替わる）
      await chrome.storage.local.set({
        layout: {
          [ids.dev]: {
            width: 560,
            snapshot: [],
            breaks: [
              { anchor: ids.github, mode: 'iconRow', title: n.pinned },
              { anchor: ids.aws, mode: 'grid', title: n.cloud },
              { anchor: ids.ts, mode: 'list', columns: 2, title: n.docs },
            ],
          },
        },
        decor: { [ids.python]: { bg: 'blue' }, [ids.docker]: { bg: 'green' }, [ids.aws]: { bg: 'orange' }, [ids.k8s]: { bg: 'purple' } },
        ntp: {
          search: { show: true, position: 'center' },
          fav: { show: true, source: 'mine', max: 10, cols: 5 },
          // 今日のロゴ（--no-doodle なら出さない）
          logo: { show: showDoodle, fallback: 'google' },
          settingsTab: 'look',
        },
      });
      await chrome.storage.sync.set(favorites);
      await chrome.storage.sync.set(corner);
    },
    { ids, n, favorites, corner, showDoodle: shotOptions.showDoodle },
  );

  // 背景：テーマのフォルダが指定されていれば、拡張の「テーマから取り込む」と同じ入力から読み込む（読むだけ）。
  // 無ければ自作の背景画像を設定する
  await page.reload();
  await page.waitForSelector('.bar-item');
  await page.click('.fab-btn');
  if (bg.themeDir) await page.setInputFiles('.settings input[type=file]:not([accept])', bg.themeDir);
  else await page.setInputFiles('.settings input[type=file][accept="image/*"]', bg.image);
  await page.waitForTimeout(800);
  // お知らせを消すため読み込み直す
  await page.reload();
  await page.waitForSelector('.bar-item');
  await page.waitForTimeout(800);
  return ids;
}


export const item = (page: Page, title: string) =>
  page.locator('.popup .item-wrap').filter({ has: page.locator(`.item[title^="${title}"], .item:has(.item-label:text-is("${title}"))`) }).first();

export async function center(page: Page, title: string) {
  const b = (await item(page, title).boundingBox())!;
  return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), b };
}

export async function shootLanguage(profile: string, lang: Lang, bg: Backdrop) {
  const dir = join(OUT, lang);
  mkdirSync(dir, { recursive: true });
  const ctx = await launch(profile, lang);
  try {
    return await shootScenes(ctx, lang, bg, dir);
  } finally {
    await ctx.close();
  }
}

export async function shootScenes(ctx: BrowserContext, lang: Lang, bg: Backdrop, dir: string) {
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('chrome://newtab/');
  await page.waitForSelector('#root');
  await page.waitForTimeout(800);
  await setupDemo(page, lang, bg);
  await ensureLogo(page);
  const n = NAMES[lang];
  const openDev = async () => {
    await page.locator('.bar-folder', { hasText: n.dev }).first().click();
    await page.waitForSelector('.popup.panel');
    await settle(page);
  };
  const closeAll = async () => {
    for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
    await page.mouse.click(40, 700); // 何も無いところ（右下は設定ボタンなので避ける）
    await page.mouse.move(1270, 640);
    await settle(page);
  };

  // 1. フォルダのパネル＋サブフォルダのフライアウト
  await openDev();
  await item(page, n.archive).hover();
  await page.waitForSelector('.popup.flyout');
  await settle(page);
  await shoot(page, join(dir, '1-panel.png'));

  // 2. 右クリックメニュー（表示の切り替えと色の丸）
  await closeAll();
  await openDev();
  {
    const c = await center(page, 'Vercel');
    await page.mouse.move(c.x, c.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.up({ button: 'right' });
    await page.waitForSelector('.ctx-menu');
    await page.locator('.ctx-menu .ctx-swatch').nth(5).hover();
    await settle(page);
  }
  await shoot(page, join(dir, '2-context-menu.png'));

  // 3. フライアウトの 3 件を範囲選択し、親のパネルのアイコン列の末尾へドラッグしている途中
  await closeAll();
  await openDev();
  await item(page, n.archive).hover();
  await page.waitForSelector('.popup.flyout');
  await settle(page);
  await rangeDragScene(page, 1, join(dir, '3-range-drag.png'));

  // 4. バーのフォルダのパネルから、右上のグループのパネルへブックマークをドラッグしている途中
  await closeAll();
  // TODO: HTML5 DnD 化（7049a7d）以降、右上のグループのパネルがドラッグ中に開かず失敗する。直すまでは前の画像を残して続ける
  await cornerDragScene(page, join(dir, '4-corner-drag.png'), n.work).catch((e: unknown) => {
    console.warn(`  4 枚目：撮れませんでした（前の画像を残します）: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
  });
  await page.keyboard.press('Escape');
  await page.mouse.up();

  // 5. 設定（外観タブ。言語の選択が見える）
  await closeAll();
  await page.mouse.click(40, 700); // 右上のグループのパネルを閉じる
  await page.click('.fab-btn');
  await page.waitForSelector('.settings');
  await settle(page);
  await shoot(page, join(dir, '5-settings.png'));

  if (errors.length) console.warn(`[${lang}] console errors:`, errors);
  return dir;
}

