// Chrome ウェブストア用の画像を自動で撮る（bun run screenshots [ja en zh_CN zh_TW ko] [--skip-build]）
//
// - 公式の規格（https://developer.chrome.com/docs/webstore/images）:
//   スクリーンショット 1280×800（または 640×400。最大 5 枚、角は四角でフチなし）、
//   小さいプロモーションタイル 440×280、マーキープロモーションタイル 1400×560、
//   ストアのアイコン 128×128（絵は 96×96 ＋各辺 16px の透明な余白）
// - dist を --load-extension した Chromium（毎回新しい一時プロファイル）で、デモデータを入れて撮る
// - 背景画像はこのスクリプトで SVG から自作する（外部の画像やテーマは使わない）
// - 出力: store/screenshots/<lang>/{1-panel,2-context-menu,3-range-drag,4-corner-drag,5-settings}.png,
//         promo-small-440x280.png, promo-marquee-1400x560.png
//   アイコン: public/icons/icon{16,32,48,128}.png（manifest の icons）
// - --mine：本人のブックマーク（Chrome の Bookmarks）と拡張の全データの書き出しで撮る（store/screenshots-mine/<lang>/）。
//   --bookmarks / --data / --theme / --open で個別に指定できる。名前や URL はログに出さない
// - 今日のロゴ（Doodle）は拡張の通常の取得で表示して撮る（取得できなければ Google のロゴ）。--no-doodle で非表示
// - --theme <Chrome テーマのフォルダ>（または環境変数 IBB_THEME）で、そのテーマの背景と色で撮る。
//   テーマのファイルは読むだけで、リポジトリにはコピーしない
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContext, type Page } from 'playwright';
import { toSyncItems, toSyncItemsFor } from '../src/lib/favPure.ts';
import { makeBackupFile, parseBackup, remapBackupIds } from '../src/lib/backupPure.ts';
import {
  defaultProfileDir,
  findInstalledTheme,
  findLatestExport,
  readChromeBookmarks,
  resolvePath,
  urlsToWarm,
  type ChromeBookmarkNode,
  type ChromeBookmarks,
} from './mineLib.ts';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const DIST = join(ROOT, 'dist');
const OUT = join(ROOT, 'store', 'screenshots');
const WORK = join(ROOT, 'store', '.tmp');
const OUT_MINE = join(ROOT, 'store', 'screenshots-mine');
/** 今日のロゴを写すか（--no-doodle で非表示） */
let SHOW_DOODLE = true;

const ALL_LANGS = ['ja', 'en', 'zh_CN', 'zh_TW', 'ko'] as const;
type Lang = (typeof ALL_LANGS)[number];
const BCP: Record<Lang, string> = { ja: 'ja', en: 'en-US', zh_CN: 'zh-CN', zh_TW: 'zh-TW', ko: 'ko' };
const CJK_FONT: Record<Lang, string> = {
  ja: "'Yu Gothic UI'",
  en: 'system-ui',
  zh_CN: "'Microsoft YaHei UI'",
  zh_TW: "'Microsoft JhengHei UI'",
  ko: "'Malgun Gothic'",
};

// ---------------------------------------------------------------------------------------------
// デモデータ（サイト名はブランド名のまま、フォルダ名と見出しを言語ごとに）
// ---------------------------------------------------------------------------------------------

interface Names {
  work: string;
  dev: string;
  videos: string;
  news: string;
  shopping: string;
  archive: string;
  other: string;
  pinned: string;
  cloud: string;
  docs: string;
  readLater: string;
  copy: string;
  images: string;
  apps: string;
  /** Google アプリのグループの中身の名前（GOOGLE_DEMO と同じ順） */
  appNames: string[];
}

const NAMES: Record<Lang, Names> = {
  ja: { work: '仕事', dev: '開発ツール', videos: '動画', news: 'ニュース', shopping: '買い物', archive: 'アーカイブ', other: '旅行', pinned: 'よく使う', cloud: 'クラウド', docs: 'ドキュメント', readLater: 'あとで読む', copy: 'ブックマークバーを、思いどおりのレイアウトに', images: '画像', apps: 'Google アプリ', appNames: ['マップ', 'YouTube', 'Gmail', 'ドライブ', 'カレンダー', '翻訳', 'フォト', 'ニュース', 'Keep'] },
  en: { work: 'Work', dev: 'Dev tools', videos: 'Videos', news: 'News', shopping: 'Shopping', archive: 'Archive', other: 'Travel', pinned: 'Daily', cloud: 'Cloud', docs: 'Docs', readLater: 'Read later', copy: 'Lay out your bookmarks bar the way you want', images: 'Images', apps: 'Google apps', appNames: ['Maps', 'YouTube', 'Gmail', 'Drive', 'Calendar', 'Translate', 'Photos', 'News', 'Keep'] },
  zh_CN: { work: '工作', dev: '开发工具', videos: '视频', news: '新闻', shopping: '购物', archive: '归档', other: '旅行', pinned: '常用', cloud: '云服务', docs: '文档', readLater: '稍后阅读', copy: '随心布局你的书签栏', images: '图片', apps: 'Google 应用', appNames: ['地图', 'YouTube', 'Gmail', '云端硬盘', '日历', '翻译', '相册', '新闻', 'Keep'] },
  zh_TW: { work: '工作', dev: '開發工具', videos: '影片', news: '新聞', shopping: '購物', archive: '封存', other: '旅遊', pinned: '常用', cloud: '雲端', docs: '文件', readLater: '稍後閱讀', copy: '隨心排列你的書籤列', images: '圖片', apps: 'Google 應用程式', appNames: ['地圖', 'YouTube', 'Gmail', '雲端硬碟', '日曆', '翻譯', '相簿', '新聞', 'Keep'] },
  ko: { work: '업무', dev: '개발 도구', videos: '동영상', news: '뉴스', shopping: '쇼핑', archive: '보관함', other: '여행', pinned: '자주 씀', cloud: '클라우드', docs: '문서', readLater: '나중에 읽기', copy: '북마크바를 원하는 대로 배치하세요', images: '이미지', apps: 'Google 앱', appNames: ['지도', 'YouTube', 'Gmail', '드라이브', '캘린더', '번역', '포토', '뉴스', 'Keep'] },
};

type Site = [title: string, url: string];
const S = {
  github: ['GitHub', 'https://github.com/'],
  stackoverflow: ['Stack Overflow', 'https://stackoverflow.com/'],
  mdn: ['MDN Web Docs', 'https://developer.mozilla.org/'],
  gitlab: ['GitLab', 'https://gitlab.com/'],
  aws: ['AWS', 'https://aws.amazon.com/'],
  gcloud: ['Google Cloud', 'https://cloud.google.com/'],
  azure: ['Azure', 'https://azure.microsoft.com/'],
  cloudflare: ['Cloudflare', 'https://www.cloudflare.com/'],
  vercel: ['Vercel', 'https://vercel.com/'],
  netlify: ['Netlify', 'https://www.netlify.com/'],
  ts: ['TypeScript', 'https://www.typescriptlang.org/'],
  react: ['React', 'https://react.dev/'],
  vue: ['Vue.js', 'https://vuejs.org/'],
  python: ['Python', 'https://www.python.org/'],
  rust: ['Rust', 'https://www.rust-lang.org/'],
  go: ['Go', 'https://go.dev/'],
  docker: ['Docker', 'https://www.docker.com/'],
  k8s: ['Kubernetes', 'https://kubernetes.io/'],
  nodejs: ['Node.js', 'https://nodejs.org/'],
  deno: ['Deno', 'https://deno.com/'],
  gmail: ['Gmail', 'https://mail.google.com/'],
  calendar: ['Google Calendar', 'https://calendar.google.com/'],
  drive: ['Google Drive', 'https://drive.google.com/'],
  slack: ['Slack', 'https://slack.com/'],
  notion: ['Notion', 'https://www.notion.so/'],
  zoom: ['Zoom', 'https://zoom.us/'],
  youtube: ['YouTube', 'https://www.youtube.com/'],
  netflix: ['Netflix', 'https://www.netflix.com/'],
  twitch: ['Twitch', 'https://www.twitch.tv/'],
  vimeo: ['Vimeo', 'https://vimeo.com/'],
  bbc: ['BBC News', 'https://www.bbc.com/news'],
  reuters: ['Reuters', 'https://www.reuters.com/'],
  hn: ['Hacker News', 'https://news.ycombinator.com/'],
  amazon: ['Amazon', 'https://www.amazon.com/'],
  ebay: ['eBay', 'https://www.ebay.com/'],
  etsy: ['Etsy', 'https://www.etsy.com/'],
  wikipedia: ['Wikipedia', 'https://www.wikipedia.org/'],
  maps: ['Google Maps', 'https://www.google.com/maps'],
  reddit: ['Reddit', 'https://www.reddit.com/'],
  spotify: ['Spotify', 'https://open.spotify.com/'],
  booking: ['Booking.com', 'https://www.booking.com/'],
  airbnb: ['Airbnb', 'https://www.airbnb.com/'],
  figma: ['Figma', 'https://www.figma.com/'],
} satisfies Record<string, Site>;

/** 右上の「Google アプリ」のグループの中身（NAMES.appNames と同じ順） */
const GOOGLE_DEMO = [
  'https://www.google.com/maps',
  'https://www.youtube.com/',
  // Gmail・ドライブ・カレンダー・Keep は、ログインしていないプロファイルではファビコンが共通の G になる
  'https://mail.google.com/mail/',
  'https://drive.google.com/',
  'https://calendar.google.com/',
  'https://translate.google.com/',
  'https://photos.google.com/',
  'https://news.google.com/',
  'https://keep.google.com/',
];

const ALL_URLS = [...new Set([...Object.values(S).map((s) => s[1]), ...GOOGLE_DEMO, 'https://www.google.com/imghp'])];

// ---------------------------------------------------------------------------------------------
// 画像の生成（背景・アイコン）
// ---------------------------------------------------------------------------------------------

/** 明るく落ち着いたトーンの背景（グラデーション＋ぼかした円と波）。権利の問題が無い自作画像 */
function backgroundSvg(w: number, h: number): string {
  const blobs = [
    [0.12, 0.2, 0.22, '#9fd3ff', 0.55],
    [0.82, 0.18, 0.18, '#ffd6e7', 0.6],
    [0.7, 0.75, 0.28, '#c7f0e1', 0.6],
    [0.25, 0.85, 0.2, '#ffe8b8', 0.55],
    [0.5, 0.45, 0.14, '#e3d9ff', 0.45],
    [0.93, 0.55, 0.1, '#b8e6ff', 0.5],
  ] as const;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#eef5ff"/><stop offset="0.55" stop-color="#f7f3ff"/><stop offset="1" stop-color="#fff6ee"/>
    </linearGradient>
    <filter id="blur" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="${Math.round(w * 0.035)}"/></filter>
    <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${Math.round(w * 0.008)}"/></filter>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <g filter="url(#blur)">
    ${blobs.map(([x, y, r, c, o]) => `<circle cx="${x * w}" cy="${y * h}" r="${r * w}" fill="${c}" opacity="${o}"/>`).join('\n    ')}
  </g>
  <g filter="url(#soft)" opacity="0.5">
    <path d="M0 ${h * 0.78} C ${w * 0.2} ${h * 0.7}, ${w * 0.35} ${h * 0.9}, ${w * 0.55} ${h * 0.8} S ${w * 0.85} ${h * 0.68}, ${w} ${h * 0.76} L ${w} ${h} L 0 ${h} Z" fill="#dbeafe"/>
    <path d="M0 ${h * 0.88} C ${w * 0.25} ${h * 0.8}, ${w * 0.45} ${h * 0.98}, ${w * 0.7} ${h * 0.88} S ${w * 0.9} ${h * 0.84}, ${w} ${h * 0.9} L ${w} ${h} L 0 ${h} Z" fill="#fde7d6"/>
  </g>
  <g opacity="0.35">
    ${Array.from({ length: 14 }, (_, i) => {
      const x = ((i * 137) % 100) / 100;
      const y = ((i * 61) % 100) / 100;
      const r = 6 + ((i * 7) % 18);
      return `<circle cx="${x * w}" cy="${y * h * 0.7}" r="${r}" fill="#ffffff"/>`;
    }).join('')}
  </g>
</svg>`;
}

/** アイコン（ブックマークバー＋グリッド）。pad は透明な余白（px） */
function iconSvg(size: number, pad: number): string {
  // 絵は 96×96 の座標（x,y = 16..112）で描き、viewBox で余白を調整する
  const p = (pad * 96) / (size - pad * 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${16 - p} ${16 - p} ${96 + p * 2} ${96 + p * 2}">
  <rect x="16" y="16" width="96" height="96" rx="22" fill="#1a73e8"/>
  <rect x="28" y="29" width="72" height="13" rx="6.5" fill="#ffffff"/>
  <rect x="28" y="51" width="33" height="22" rx="6" fill="#d2e3fc"/>
  <rect x="67" y="51" width="33" height="22" rx="6" fill="#fbbc04"/>
  <rect x="28" y="79" width="33" height="22" rx="6" fill="#d2e3fc"/>
  <rect x="67" y="79" width="33" height="22" rx="6" fill="#d2e3fc"/>
</svg>`;
}

async function renderSvgs() {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const render = async (svg: string, w: number, h: number, file: string, transparent: boolean) => {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
    writeFileSync(file, await page.screenshot({ clip: { x: 0, y: 0, width: w, height: h }, omitBackground: transparent }));
  };
  mkdirSync(join(ROOT, 'public', 'icons'), { recursive: true });
  for (const [size, pad] of [[16, 1], [32, 2], [48, 3], [128, 16]] as const) {
    await render(iconSvg(size, pad), size, size, join(ROOT, 'public', 'icons', `icon${size}.png`), true);
  }
  await render(backgroundSvg(1920, 1080), 1920, 1080, join(WORK, 'background.png'), false);
  await browser.close();
}

// ---------------------------------------------------------------------------------------------
// 拡張を読み込んだ Chromium
// ---------------------------------------------------------------------------------------------

async function launch(profile: string, lang: Lang): Promise<BrowserContext> {
  return chromium.launchPersistentContext(profile, {
    headless: true,
    channel: 'chromium',
    locale: BCP[lang],
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${DIST}`, `--load-extension=${DIST}`, `--lang=${BCP[lang]}`],
  });
}

/** ファビコンを出すため、一度ページを開いて Chrome のファビコンのキャッシュに入れる */
async function warmFavicons(profile: string, urls: readonly string[] = ALL_URLS) {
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

interface Backdrop {
  /** 自作の背景画像 */
  image: string;
  /** Chrome テーマのフォルダ（--theme / IBB_THEME）。指定があればこちらを使う */
  themeDir?: string;
}

async function setupDemo(page: Page, lang: Lang, bg: Backdrop) {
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
    { ids, n, favorites, corner, showDoodle: SHOW_DOODLE },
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

/** ファビコンの画像がすべて読み込まれるのを待つ（グローブのままのものは報告する） */
async function waitImages(page: Page) {
  await page
    .waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 10000 })
    .catch(() => {});
  await page.waitForTimeout(400);
}

const settle = (page: Page) => page.waitForTimeout(450); // メニューの表示・ホバーの反映を待つ

async function shoot(page: Page, file: string) {
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 5000 }).catch(() => {});
  await waitImages(page);
  writeFileSync(file, await page.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 800 } }));
}

/**
 * 3 枚目：一番深いパネル（フライアウト）の上の方の連続 3 件を右ドラッグで範囲選択し、
 * 親のパネルのアイコン列（無ければグリッド、どちらも無ければリストの末尾）へ向けて左ドラッグしている途中。
 * 挿入線・プレビュー・選択の枠が互いに重ならない位置をカーソルの候補から探す（bounding box で確認）。
 */
async function rangeDragScene(page: Page, deep: number, file: string) {
  const parent = Math.max(0, deep - 1);
  const fly = page.locator(`.popup[data-level="${deep}"] .item-wrap`);
  const n = await fly.count();
  if (n >= 2) {
    const count = Math.min(3, n);
    const box = async (i: number) => (await fly.nth(i).boundingBox())!;
    const a = await box(0);
    const b = await box(count - 1);
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 6 });
    await page.mouse.up({ button: 'right' });
    await page.waitForSelector('.ctx-menu');
    await page.keyboard.press('Escape'); // メニューを閉じても選択は残る
    await settle(page);

    // 移動先：親のパネルのアイコン列 → グリッド → リストの末尾の項目
    const sel = (cls: string) => page.locator(`.popup[data-level="${parent}"] .${cls} .item-wrap`);
    let target = sel('block-iconRow');
    let horizontal = true;
    if (!(await target.count())) target = sel('block-grid');
    if (!(await target.count())) {
      target = page.locator(`.popup[data-level="${parent}"] .item-wrap`);
      horizontal = false;
    }
    const t = (await target.last().boundingBox())!;
    // 候補：アイコン列・グリッドは項目の右端の少し右（同じブロックの余白でも「後ろ」になる）、リストは項目の下半分の左寄り
    const cands: [number, number][] = horizontal
      ? [
          [t.x + t.width + 3, t.y + t.height * 0.6],
          [t.x + t.width + 8, t.y + t.height * 0.9],
          [t.x + t.width - 3, t.y + t.height * 0.8],
          [t.x + t.width + 20, t.y + t.height * 0.4],
          [t.x + t.width + 36, t.y + t.height * 0.95],
          [t.x + t.width + 3, t.y + 3],
        ]
      : [
          [t.x + 40, t.y + t.height - 4],
          [t.x + 80, t.y + t.height - 3],
          [t.x + 24, t.y + t.height * 0.6],
        ];
    const first = await box(0);
    await page.mouse.move(first.x + first.width / 2, first.y + first.height / 2);
    await page.mouse.down();
    let ok = false;
    for (const [x, y] of cands) {
      await page.mouse.move(Math.round(x), Math.round(y), { steps: 10 });
      await page.waitForTimeout(250);
      ok = await page.evaluate(
        ({ horizontal, edge }) => {
          const r = (el: Element | null) => el?.getBoundingClientRect() ?? null;
          const line = r(document.querySelector('.drop-line'));
          const ghost = r(document.querySelector('.drag-ghost'));
          const sels = [...document.querySelectorAll('.item.drag-source')].map((e) => e.getBoundingClientRect());
          if (!line || !ghost || !sels.length) return false;
          // 線が狙った項目の端に出ているか
          if (horizontal ? Math.abs(line.left - edge) > 6 : line.width < 20) return false;
          const hit = (p: DOMRect, q: DOMRect) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
          return !hit(line, ghost) && !sels.some((s) => hit(s, ghost) || hit(s, line));
        },
        { horizontal, edge: t.x + t.width },
      );
      if (ok) break;
    }
    if (!ok) console.warn('  3 枚目：線・プレビュー・選択が重ならない位置が見つかりませんでした（最後の候補で撮ります）');
    await settle(page);
  }
  await shoot(page, file);
  await page.keyboard.press('Escape'); // 落とさずに取り消す
  await page.mouse.move(1270, 640);
  await page.mouse.up();
}

/**
 * 今日のロゴ（拡張の通常の取得）の画像の読み込みを待つ。取得できなければ「ロゴが無い日」と同じ扱い
 * （Google のロゴ）にして撮る
 */
async function ensureLogo(page: Page) {
  if (!SHOW_DOODLE) return;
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

/**
 * 4 枚目：バーのフォルダのパネル（左）からブックマークを 1 件ドラッグし、右上のグループに重ねて待って
 * パネル（右）を開き、先頭のタイルの前に縦の挿入線を出している途中。背景にロゴ・検索バー・お気に入りが見える。
 * フォルダは、開いたパネルの右端が右上のパネルの左端より 16px 以上左にあるものを、preferred → 左から順に選ぶ。
 * 返り値は選んだフォルダ名（ログ用。中のブックマーク名は出さない）
 */
async function cornerDragScene(page: Page, file: string, preferred?: string): Promise<string | null> {
  const blank = async () => {
    for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
    await page.mouse.move(1270, 640);
  };
  const hasGroup = (await page.locator('.corner-group-btn').count()) > 0;
  // 右上のパネルの左端を測る（グループが無ければ右上の置き場の左端）
  let cornerLeft: number;
  if (hasGroup) {
    await page.locator('.corner-group-btn').first().click();
    await page.waitForSelector('.corner-panel');
    cornerLeft = (await page.locator('.corner-panel').boundingBox())!.x;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(150);
  } else cornerLeft = (await page.locator('.corner').boundingBox())?.x ?? 1280;

  const labels = await page.$$eval('.bar-main .bar-folder .bar-label', (els) => els.map((e) => e.textContent ?? ''));
  const order = preferred && labels.includes(preferred) ? [preferred, ...labels.filter((l) => l !== preferred)] : labels;
  let chosen: string | null = null;
  for (const name of order) {
    await blank();
    await page
      .locator('.bar-main .bar-folder')
      .filter({ has: page.locator('.bar-label', { hasText: new RegExp(`^${escapeRe(name)}$`) }) })
      .first()
      .click();
    await page.waitForSelector('.popup[data-level="0"]');
    await settle(page);
    const panel = (await page.locator('.popup[data-level="0"]').boundingBox())!;
    const links = page.locator('.popup[data-level="0"] .item-wrap:not([data-is-folder])');
    if (panel.x + panel.width <= cornerLeft - 16 && (await links.count())) {
      chosen = name;
      break;
    }
  }
  if (!chosen) {
    console.warn('  4 枚目：右上のパネルと重ならないフォルダが見つかりませんでした');
    await blank();
    await shoot(page, file);
    return null;
  }

  // ドラッグを始めて、右上のグループに重ねて待つ（dwell でパネルが開く）
  const src = (await page.locator('.popup[data-level="0"] .item-wrap:not([data-is-folder])').first().boundingBox())!;
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
  await page.mouse.down();
  await page.mouse.move(src.x + src.width / 2 + 12, src.y + src.height / 2 + 4, { steps: 4 });
  if (hasGroup) {
    const g = (await page.locator('.corner-group-btn').first().boundingBox())!;
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2, { steps: 14 });
    await page.waitForSelector('.corner-panel', { timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(300);
  }
  // 先頭のタイル（グループが無ければ右上の先頭の項目）の左半分へ
  const first = hasGroup ? page.locator('.corner-panel .corner-tile').first() : page.locator('.corner > .corner-item').first();
  const t = (await first.boundingBox())!;
  const cands: [number, number][] = [
    [t.x + 5, t.y + 8],
    [t.x + 5, t.y + 16],
    [t.x + 8, t.y + 4],
    [t.x + 5, t.y + t.height - 6],
    [t.x + 12, t.y + 24],
  ];
  let ok = false;
  for (const [x, y] of cands) {
    await page.mouse.move(Math.round(x), Math.round(y), { steps: 8 });
    await page.waitForTimeout(250);
    ok = await page.evaluate(() => {
      const r = (el: Element | null) => el?.getBoundingClientRect() ?? null;
      const line = r(document.querySelector('.drop-line'));
      const ghost = r(document.querySelector('.drag-ghost'));
      const left = r(document.querySelector('.popup[data-level="0"]'));
      const right = r(document.querySelector('.corner-panel'));
      if (!line || !ghost || !left) return false;
      const hit = (p: DOMRect, q: DOMRect) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
      const titles = [...document.querySelectorAll('.corner-tile-title, .corner-link span')].map((e) => e.getBoundingClientRect());
      if (titles.some((tt) => hit(tt, ghost))) return false;
      if (hit(left, ghost) || hit(left, line)) return false;
      if (right && hit(left, right)) return false;
      return !hit(line, ghost);
    });
    if (ok) break;
  }
  if (!ok) console.warn('  4 枚目：線・プレビュー・パネルが重ならない位置が見つかりませんでした（最後の候補で撮ります）');
  await settle(page);
  await shoot(page, file);
  await page.keyboard.press('Escape'); // 右上には追加しない
  await page.mouse.move(1270, 640);
  await page.mouse.up();
  return chosen;
}

const item = (page: Page, title: string) =>
  page.locator('.popup .item-wrap').filter({ has: page.locator(`.item[title^="${title}"], .item:has(.item-label:text-is("${title}"))`) }).first();

async function center(page: Page, title: string) {
  const b = (await item(page, title).boundingBox())!;
  return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), b };
}

async function shootLanguage(profile: string, lang: Lang, bg: Backdrop) {
  const dir = join(OUT, lang);
  mkdirSync(dir, { recursive: true });
  const ctx = await launch(profile, lang);
  try {
    return await shootScenes(ctx, lang, bg, dir);
  } finally {
    await ctx.close();
  }
}

async function shootScenes(ctx: BrowserContext, lang: Lang, bg: Backdrop, dir: string) {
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
  await cornerDragScene(page, join(dir, '4-corner-drag.png'), n.work);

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

// ---------------------------------------------------------------------------------------------
// プロモーションタイル
// ---------------------------------------------------------------------------------------------

async function promoTiles(langs: Lang[], bgFile: string) {
  // タイルの背景は自作の背景画像（テーマの画像はスクリーンショットの中にだけ写す）
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const bg = `data:image/png;base64,${readFileSync(bgFile).toString('base64')}`;
  for (const lang of langs) {
    const dir = join(OUT, lang);
    const appName = (JSON.parse(readFileSync(join(ROOT, 'public', '_locales', lang, 'messages.json'), 'utf-8')) as {
      appName: { message: string };
    }).appName.message;
    const shot = `data:image/png;base64,${readFileSync(join(dir, '1-panel.png')).toString('base64')}`;
    const icon = `data:image/png;base64,${readFileSync(join(ROOT, 'public', 'icons', 'icon128.png')).toString('base64')}`;
    const font = `'Segoe UI', ${CJK_FONT[lang]}, sans-serif`;
    const copy = NAMES[lang].copy;
    const tile = (w: number, h: number, body: string) =>
      `<html lang="${BCP[lang]}"><body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;font-family:${font};
        background:url(${bg}) center/cover;color:#1f2937">${body}</body></html>`;
    const shotFrame = (style: string, crop: string) =>
      `<div style="position:absolute;${style};border-radius:14px;overflow:hidden;box-shadow:0 12px 40px rgba(30,41,59,.22),0 2px 6px rgba(30,41,59,.12);
        background:url(${shot}) ${crop};"></div>`;

    // 小さいプロモーションタイル 440×280：アイコン＋名前＋コピー、下にパネルの一部
    await page.setViewportSize({ width: 440, height: 280 });
    await page.setContent(
      tile(
        440,
        280,
        `<div style="position:absolute;left:24px;top:22px;right:24px;display:flex;align-items:center;gap:12px">
          <img src="${icon}" width="52" height="52" style="margin:-6px">
          <div style="font-size:${appName.length > 14 ? 22 : 26}px;font-weight:700;line-height:1.15">${appName}</div>
        </div>
        <div style="position:absolute;left:26px;right:24px;top:82px;font-size:15px;line-height:1.35;color:#374151">${copy}</div>
        ${shotFrame('left:26px;right:-60px;top:120px;height:200px', '0 0 / 760px 475px no-repeat')}`,
      ),
    );
    await page.waitForTimeout(200);
    writeFileSync(join(dir, 'promo-small-440x280.png'), await page.screenshot({ clip: { x: 0, y: 0, width: 440, height: 280 } }));

    // マーキープロモーションタイル 1400×560：左に名前とコピー、右に画面
    await page.setViewportSize({ width: 1400, height: 560 });
    await page.setContent(
      tile(
        1400,
        560,
        `<div style="position:absolute;left:72px;top:0;bottom:0;width:470px;display:flex;flex-direction:column;justify-content:center;gap:22px">
          <img src="${icon}" width="112" height="112" style="margin:-16px">
          <div style="font-size:${appName.length > 14 ? 44 : 52}px;font-weight:700;line-height:1.1">${appName}</div>
          <div style="font-size:23px;line-height:1.4;color:#374151">${copy}</div>
        </div>
        ${shotFrame('left:590px;top:56px;width:760px;height:475px', '0 0 / 760px 475px no-repeat')}`,
      ),
    );
    await page.waitForTimeout(200);
    writeFileSync(join(dir, 'promo-marquee-1400x560.png'), await page.screenshot({ clip: { x: 0, y: 0, width: 1400, height: 560 } }));
  }
  await browser.close();
}

// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------
// --mine：本人のブックマークと拡張のデータで撮る（名前や URL はログに出さない）
// ---------------------------------------------------------------------------------------------

interface MineOptions {
  bookmarksFile: string;
  dataFile: string;
  themeDir?: string;
  openPath: string[];
  /** 4 枚目で開くバーのフォルダ（無ければ左から自動で選ぶ） */
  cornerFolder?: string;
}

/** 一時プロファイルに同じブックマークの木を作り、「元の ID → 新しい ID」の対応表を返す */
async function recreateBookmarks(page: Page, bm: ChromeBookmarks): Promise<{ map: Record<string, string>; failed: number }> {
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
async function countMissingFavicons(page: Page, urls: string[]): Promise<number> {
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

async function shootMine(profile: string, lang: Lang, opts: MineOptions, bgFile: string) {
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
    data.ntp = { ...(data.ntp ?? {}), logo: { show: SHOW_DOODLE, fallback: 'google' }, settingsTab: 'look' };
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
    const used = await cornerDragScene(page, join(dir, '4-corner-drag.png'), opts.cornerFolder);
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

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function main() {
  const args = process.argv.slice(2);
  const VALUE_OPTS = ['--theme', '--bookmarks', '--data', '--open', '--corner-folder'];
  const opt = (name: string) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const langs = (args.filter((a, i) => !a.startsWith('--') && !VALUE_OPTS.includes(args[i - 1])) as Lang[]).filter((l) => ALL_LANGS.includes(l));
  const mine = args.includes('--mine');
  SHOW_DOODLE = !args.includes('--no-doodle');
  const targets: Lang[] = langs.length ? langs : mine ? ['ja'] : [...ALL_LANGS];
  const themeDir = opt('--theme') ?? process.env.IBB_THEME ?? (mine ? (findInstalledTheme() ?? undefined) : undefined);
  mkdirSync(WORK, { recursive: true });
  mkdirSync(OUT, { recursive: true });

  console.log('• icons と背景画像を生成');
  await renderSvgs();
  if (!args.includes('--skip-build')) {
    console.log('• bun run build');
    const r = spawnSync('bun', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: true });
    if (r.status !== 0) throw new Error('build failed');
  }

  if (mine) {
    const dataFile = opt('--data') ?? findLatestExport();
    if (!dataFile) {
      throw new Error(
        'ダウンロードフォルダに ideal-bookmark-bar-*.json が見つかりません。拡張の設定の「データ」タブで「書き出し」をしてから実行してください（--data でファイルを指定することもできます）。',
      );
    }
    const options: MineOptions = {
      bookmarksFile: opt('--bookmarks') ?? join(defaultProfileDir(), 'Bookmarks'),
      dataFile,
      themeDir,
      openPath: (opt('--open') ?? 'ゲーム/ゲームサイト').split('/').filter(Boolean),
      cornerFolder: opt('--corner-folder'),
    };
    console.log(`• --mine（データ: ${basename(dataFile)}、テーマ: ${themeDir ? 'あり' : 'なし'}）`);
    for (const lang of targets) {
      const profile = mkdtempSync(join(tmpdir(), 'ibb-mine-'));
      try {
        console.log(`• ${lang}: スクリーンショット（本人のデータ）`);
        await shootMine(profile, lang, options, join(WORK, 'background.png'));
      } finally {
        try {
          rmSync(profile, { recursive: true, force: true });
        } catch {
          // 閉じきる前だと消せないことがある
        }
      }
    }
    console.log(`done → ${OUT_MINE}`);
    return;
  }

  const profile = mkdtempSync(join(tmpdir(), 'ibb-shots-'));
  try {
    console.log('• ファビコンのキャッシュ（サイトを開く）');
    await warmFavicons(profile);
    const bgFile = join(WORK, 'background.png');
    if (themeDir) console.log(`• テーマ: ${themeDir}`);
    for (const lang of targets) {
      console.log(`• ${lang}: スクリーンショット`);
      await shootLanguage(profile, lang, { image: bgFile, themeDir });
    }
    console.log('• プロモーションタイル');
    await promoTiles(targets, bgFile);
  } finally {
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      // Chromium が閉じきる前だと消せないことがある（一時フォルダなので残っても害はない）
    }
  }
  console.log(`done → ${OUT}`);
}

await main();
