// 拡張を読み込んだ Chromium の起動、ファビコンのキャッシュ、撮影の共通処理
import { writeFileSync } from 'node:fs';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { BCP, DIST, shotOptions, type Lang } from './config.ts';
import { ALL_URLS } from './demoData.ts';

export async function launch(profile: string, lang: Lang): Promise<BrowserContext> {
  const ctx = await chromium.launchPersistentContext(profile, {
    headless: true,
    channel: 'chromium',
    locale: BCP[lang],
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, `--lang=${BCP[lang]}`],
  });
  // ドラッグ中の札は OS のドラッグの絵（setDragImage）なので写らない。ページ内に出させる（DragLayer.tsx）
  await ctx.addInitScript(() => {
    (window as { __IBB_IN_PAGE_GHOST__?: boolean }).__IBB_IN_PAGE_GHOST__ = true;
  });
  return ctx;
}

/** ファビコンを出すため、一度ページを開いて Chrome のファビコンのキャッシュに入れる */
export async function warmFavicons(profile: string, urls: readonly string[] = ALL_URLS) {
  const ctx = await launch(profile, 'en');
  const queue = [...urls];
  const worker = async () => {
    const page = await ctx.newPage();
    for (let url = queue.shift(); url; url = queue.shift()) {
      await page.goto(url, { waitUntil: 'load', timeout: 25000 }).catch(() => {});
      await page.waitForTimeout(1500);
    }
    await page.close();
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  await ctx.close();
}


/** ファビコンの画像がすべて読み込まれるのを待つ（グローブのままのものは報告する） */
export async function waitImages(page: Page) {
  await page
    .waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 10000 })
    .catch(() => {});
  await page.waitForTimeout(400);
}

export const settle = (page: Page) => page.waitForTimeout(450); // メニューの表示・ホバーの反映を待つ

export async function shoot(page: Page, file: string) {
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 5000 }).catch(() => {});
  await waitImages(page);
  writeFileSync(file, await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 800 } }));
}


/**
 * 今日のロゴ（拡張の通常の取得）の画像の読み込みを待つ。取得できなければ「ロゴが無い日」と同じ扱い
 * （Google のロゴ）にして撮る
 */
export async function ensureLogo(page: Page) {
  if (!shotOptions.showDoodle) return;
  const loaded = () =>
    page
      .waitForFunction(
        () => {
          const img = document.querySelector<HTMLImageElement>('.ntp-logo img');
          return !!img && img.complete && img.naturalWidth > 0;
        },
        null,
        { timeout: 15000 },
      )
      .then(() => true)
      .catch(() => false);
  if (await loaded()) return;
  console.log('  今日のロゴを取得できなかったため、Google のロゴで撮ります');
  await page.evaluate(async () => {
    const d = new Date();
    const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    await chrome.storage.local.set({ doodle: { date, fetchedAt: Date.now(), doodle: null } });
  });
  await page.reload();
  await page.waitForSelector('.bar-item');
  if (!(await loaded())) console.warn('  Google のロゴも読み込めませんでした（ロゴなしで撮ります）');
}


export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
