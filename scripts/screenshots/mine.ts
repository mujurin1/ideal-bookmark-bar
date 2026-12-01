// --mine：本人のブックマークと拡張のデータで撮る（名前や URL はログに出さない）
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright';
import { makeBackupFile, parseBackup, remapBackupIds } from '../../src/lib/backupPure.ts';
import { ensureLogo, escapeRe, launch, settle, shoot, warmFavicons } from './browser.ts';
import { OUT_MINE, shotOptions, WORK, type Lang } from './config.ts';
import { readChromeBookmarks, resolvePath, urlsToWarm, type ChromeBookmarkNode, type ChromeBookmarks } from './mineLib.ts';
import { cornerDragScene, rangeDragScene } from './scenes.ts';

export interface MineOptions {
  bookmarksFile: string;
  dataFile: string;
  themeDir?: string;
  openPath: string[];
  /** 4 枚目で開くバーのフォルダ（無ければ左から自動で選ぶ） */
  cornerFolder?: string;
}

/** 一時プロファイルに同じブックマークの木を作り、「元の ID → 新しい ID」の対応表を返す */
export async function recreateBookmarks(page: Page, bm: ChromeBookmarks): Promise<{ map: Record<string, string>; failed: number }> {
  const strip = (n: ChromeBookmarkNode): ChromeBookmarkNode => ({
    id: n.id,
    type: n.type,
    name: n.name,
    url: n.url,
    children: n.children?.map(strip),
  });
  return page.evaluate(
    async ({ roots }) => {
      const map: Record<string, string> = {};
      let failed = 0;
      const walk = async (nodes: typeof roots.bar.children, parentId: string) => {
        for (const n of nodes ?? []) {
          try {
            if (n.type === 'url') map[n.id] = (await chrome.bookmarks.create({ parentId, title: n.name, url: n.url })).id;
            else {
              const id = (await chrome.bookmarks.create({ parentId, title: n.name })).id;
              map[n.id] = id;
              await walk(n.children, id);
            }
          } catch {
            failed++;
          }
        }
      };
      map[roots.bar.id] = '1';
      map[roots.other.id] = '2';
      await walk(roots.bar.children, '1');
      await walk(roots.other.children, '2');
      if (roots.synced) {
        map[roots.synced.id] = '3';
        await walk(roots.synced.children, '3');
      }
      return { map, failed };
    },
    { roots: { bar: strip(bm.bar), other: strip(bm.other), synced: bm.synced ? strip(bm.synced) : undefined } },
  );
}

/** 拡張の _favicon が既定のアイコン（取れていない）かを数える */
export async function countMissingFavicons(page: Page, urls: string[]): Promise<number> {
  return page.evaluate(async (urls) => {
    const bytes = async (pageUrl: string) => {
      const u = new URL(chrome.runtime.getURL('/_favicon/'));
      u.searchParams.set('pageUrl', pageUrl);
      u.searchParams.set('size', '32');
      return new Uint8Array(await (await fetch(u)).arrayBuffer()).join(',');
    };
    const fallback = await bytes('https://no-favicon.invalid/');
    let missing = 0;
    for (const url of urls) if ((await bytes(url)) === fallback) missing++;
    return missing;
  }, urls);
}

export async function shootMine(profile: string, lang: Lang, opts: MineOptions, bgFile: string) {
  const bm = readChromeBookmarks(opts.bookmarksFile);
  const path = resolvePath(bm, opts.openPath);
  if (!path.ok) {
    throw new Error(
      `--open のパスが見つかりません（${opts.openPath.slice(0, path.at + 1).join('/')}）。この階層のフォルダ: ${path.candidates.join(' / ') || '（なし）'}`,
    );
  }
  const parsed = parseBackup(readFileSync(opts.dataFile, 'utf-8'));
  if (!parsed) throw new Error('--data のファイルが拡張の全データの書き出しではありません');

  // ファビコン：写る可能性のある URL だけ一度開く
  const urls = urlsToWarm(bm, path.folders, parsed);
  console.log(`• ファビコンのキャッシュ: ${urls.length} 件の URL を開く`);
  await warmFavicons(profile, urls);

  const dir = join(OUT_MINE, lang);
  mkdirSync(dir, { recursive: true });
  const ctx = await launch(profile, lang);
  const tmpData = join(WORK, `mine-${lang}.json`);
  try {
    const page = await ctx.newPage();
    let errors = 0;
    page.on('pageerror', () => errors++);
    page.on('console', (m) => m.type() === 'error' && errors++);
    page.on('dialog', (d) => void d.accept());
    await page.goto('chrome://newtab/');
    await page.waitForSelector('#root');
    await page.waitForTimeout(800);

    console.log('• ブックマークを作り直す');
    const { map, failed } = await recreateBookmarks(page, bm);
    console.log(`  ${Object.keys(map).length} 件（作れなかった: ${failed} 件）`);
    const missing = await countMissingFavicons(page, urls);
    console.log(`  ファビコンが取れなかった URL: ${missing} / ${urls.length} 件`);

    // 拡張のデータ：ID を付け替え、言語は自動、今日のロゴは表示（--no-doodle なら非表示）。拡張の「読み込み」と同じ経路で入れる
    const data = remapBackupIds(parsed, map);
    delete data.lang; // 言語は「自動」のまま（Chrome の --lang で切り替わる）
    data.ntp = { ...(data.ntp ?? {}), logo: { show: shotOptions.showDoodle, fallback: 'google' }, settingsTab: 'look' };
    writeFileSync(tmpData, JSON.stringify(makeBackupFile(data, new Date())));
    await page.reload();
    await page.waitForSelector('.bar-item');
    await page.click('.fab-btn');
    await page.locator('.settings-tabs button').nth(2).click();
    await Promise.all([
      page.waitForEvent('load', { timeout: 20000 }),
      page.setInputFiles('.settings input[accept="application/json,.json"]', tmpData),
    ]);
    await page.waitForSelector('.bar-item');
    // 書き出しにテーマも背景も無ければ、インストール済みのテーマ（または自作の背景）
    if (!data.theme && !data.bgImage) {
      await page.click('.fab-btn');
      if (opts.themeDir) await page.setInputFiles('.settings input[type=file]:not([accept])', opts.themeDir);
      else await page.setInputFiles('.settings input[type=file][accept="image/*"]', bgFile);
      await page.waitForTimeout(800);
    }
    await page.reload(); // お知らせを消す
    await page.waitForSelector('.bar-item');
    await page.waitForTimeout(1000);
    await ensureLogo(page);

    /** 何も無いところ（リンクやボタンの無い場所）を探して押す。本人のデータでは配置が分からないため */
    const clickBlank = async () => {
      const pt = await page.evaluate(() => {
        for (let y = 760; y > 60; y -= 40)
          for (let x = 30; x < 1250; x += 60) {
            const el = document.elementFromPoint(x, y);
            if (el && !el.closest('a, button, input, select, .popup, .corner, .settings, .fab, .favorites, .search-box, .ntp-logo, .bar'))
              return { x, y };
          }
        return null;
      });
      if (pt) await page.mouse.click(pt.x, pt.y);
    };
    const closeAll = async () => {
      for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
      await clickBlank();
      await page.mouse.move(1270, 640);
      await settle(page);
    };
    /** --open のパスを開き、一番深いパネルの level を返す */
    const openPath = async (): Promise<number> => {
      const [first, ...rest] = opts.openPath;
      const onBar = page.locator('.bar-main .bar-folder').filter({ has: page.locator(`.bar-label`, { hasText: new RegExp(`^${escapeRe(first)}$`) }) });
      let level = 0;
      if (await onBar.count()) {
        await onBar.first().click();
      } else {
        // バーに入りきらないときは » から
        await page.click('.bar-chevron');
        await page.waitForSelector('.popup.panel');
        await folderItem(0, first).hover();
        level = 1;
      }
      await page.waitForSelector(`.popup[data-level="${level}"]`);
      for (const name of rest) {
        await folderItem(level, name).hover();
        level++;
        await page.waitForSelector(`.popup[data-level="${level}"]`);
      }
      await settle(page);
      return level;
    };
    const folderItem = (level: number, name: string) =>
      page
        .locator(`.popup[data-level="${level}"] .item-wrap[data-is-folder]`)
        .filter({ has: page.locator('.item-label', { hasText: new RegExp(`^${escapeRe(name)}$`) }) })
        .first();
    const linkItems = (level: number) => page.locator(`.popup[data-level="${level}"] .item-wrap:not([data-is-folder])`);
    const centerOf = async (loc: ReturnType<Page['locator']>) => {
      await loc.scrollIntoViewIfNeeded();
      const b = (await loc.boundingBox())!;
      return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), b };
    };

    // 1. パスを開いた状態
    await openPath();
    await shoot(page, join(dir, '1-panel.png'));

    // 2. 一番深いパネルの、URL のある最初の項目の右クリックメニュー
    await closeAll();
    let deep = await openPath();
    if (await linkItems(deep).count()) {
      const c = await centerOf(linkItems(deep).first());
      await page.mouse.move(c.x, c.y);
      await page.mouse.down({ button: 'right' });
      await page.mouse.up({ button: 'right' });
      await page.waitForSelector('.ctx-menu');
      await settle(page);
    }
    await shoot(page, join(dir, '2-context-menu.png'));

    // 3. 一番深いパネルの上の方の 3 件を範囲選択し、親のパネルのアイコン列（グリッド / リスト）の末尾へドラッグしている途中
    await closeAll();
    deep = await openPath();
    await rangeDragScene(page, deep, join(dir, '3-range-drag.png'));

    // 4. バーのフォルダのパネルから、右上のグループのパネルへブックマークをドラッグしている途中
    await closeAll();
    const used = await cornerDragScene(page, join(dir, '4-corner-drag.png'), opts.cornerFolder ?? 'ゲーム');
    if (used) console.log(`  4 枚目のフォルダ: ${used}`);

    // 5. 設定（外観タブ）
    await closeAll();
    await page.click('.fab-btn');
    await page.waitForSelector('.settings');
    await settle(page);
    await shoot(page, join(dir, '5-settings.png'));
    if (errors) console.warn(`[${lang}] コンソールのエラー: ${errors} 件`);
  } finally {
    await ctx.close();
    rmSync(tmpData, { force: true }); // 本人のデータを含むので消す
  }
}

