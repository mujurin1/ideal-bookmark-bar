// Chrome ウェブストア用の画像を自動で撮る（bun run screenshots [ja en zh_CN zh_TW ko] [--mine] [--theme <dir>] [--skip-build] [--no-doodle]）
//
// - 引数なし（言語・--mine・--theme が無い）: ストアに出す画像を 1 回で全部撮る。割り当ては scripts/store-config.ts
//   - 全言語のデモ → store/screenshots/<lang>/（THEMED_DEMO の言語はインストール済みのテーマ、ほかは自作の背景）
//   - IMAGE_SET が mine の言語（ja）を --mine で → store/screenshots-mine/<lang>/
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
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { promoTiles, renderSvgs } from './screenshots/assets.ts';
import { warmFavicons } from './screenshots/browser.ts';
import { ALL_LANGS, OUT, OUT_MINE, ROOT, shotOptions, WORK, type Lang } from './screenshots/config.ts';
import { shootLanguage } from './screenshots/demo.ts';
import { shootMine, type MineOptions } from './screenshots/mine.ts';
import { defaultProfileDir, findInstalledTheme, findLatestExport } from './screenshots/mineLib.ts';
import { MINE_LANGS, THEMED_DEMO } from './store-config.ts';

const args = process.argv.slice(2);
const VALUE_OPTS = ['--theme', '--bookmarks', '--data', '--open', '--corner-folder'];
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

/** 一時プロファイルを作って fn を実行し、後で消す */
async function withProfile<T>(prefix: string, fn: (profile: string) => Promise<T>): Promise<T> {
  const profile = mkdtempSync(join(tmpdir(), prefix));
  try {
    return await fn(profile);
  } finally {
    try {
      rmSync(profile, { recursive: true, force: true });
    } catch {
      // Chromium が閉じきる前だと消せないことがある（一時フォルダなので残っても害はない）
    }
  }
}

/** --mine の設定（書き出しのファイルが無ければ止まる） */
function mineOptions(themeDir: string | undefined): MineOptions {
  const dataFile = opt('--data') ?? findLatestExport();
  if (!dataFile) {
    throw new Error(
      'ダウンロードフォルダに ideal-bookmark-bar-*.json が見つかりません。拡張の設定の「データ」タブで「書き出し」をしてから実行してください（--data でファイルを指定することもできます）。',
    );
  }
  return {
    bookmarksFile: opt('--bookmarks') ?? join(defaultProfileDir(), 'Bookmarks'),
    dataFile,
    themeDir,
    openPath: (opt('--open') ?? 'ゲーム/ゲームサイト').split('/').filter(Boolean),
    cornerFolder: opt('--corner-folder'),
  };
}

/** 本人のデータで撮る（言語ごとに新しいプロファイル） */
async function shootMineLangs(langs: Lang[], options: MineOptions) {
  console.log(`• --mine（データ: ${basename(options.dataFile)}、テーマ: ${options.themeDir ? 'あり' : 'なし'}）`);
  for (const lang of langs) {
    await withProfile('ibb-mine-', async (profile) => {
      console.log(`• ${lang}: スクリーンショット（本人のデータ）`);
      await shootMine(profile, lang, options, join(WORK, 'background.png'));
    });
  }
  console.log(`done → ${OUT_MINE}`);
}

/** デモデータで撮る。themeFor(lang) がテーマのフォルダ（無ければ自作の背景） */
async function shootDemo(langs: Lang[], themeFor: (lang: Lang) => string | undefined) {
  await withProfile('ibb-shots-', async (profile) => {
    console.log('• ファビコンのキャッシュ（サイトを開く）');
    await warmFavicons(profile);
    const bgFile = join(WORK, 'background.png');
    for (const lang of langs) {
      const themeDir = themeFor(lang);
      console.log(`• ${lang}: スクリーンショット${themeDir ? `（テーマ: ${themeDir}）` : ''}`);
      await shootLanguage(profile, lang, { image: bgFile, themeDir });
    }
    console.log('• プロモーションタイル');
    await promoTiles(langs, bgFile);
  });
  console.log(`done → ${OUT}`);
}

async function main() {
  const langs = (args.filter((a, i) => !a.startsWith('--') && !VALUE_OPTS.includes(args[i - 1] ?? '')) as Lang[]).filter((l) => ALL_LANGS.includes(l));
  const mine = args.includes('--mine');
  const explicitTheme = opt('--theme') ?? process.env.IBB_THEME;
  /** 言語・--mine・--theme が無い：ストアに出す画像を全部（store-config.ts の割り当て） */
  const all = !langs.length && !mine && !explicitTheme;
  shotOptions.showDoodle = !args.includes('--no-doodle');
  const installedTheme = () => explicitTheme ?? findInstalledTheme() ?? undefined;
  // 書き出しが無いと --mine は撮れないので、撮り始める前に確かめる
  const mineOpts = all || mine ? mineOptions(installedTheme()) : undefined;
  mkdirSync(WORK, { recursive: true });
  mkdirSync(OUT, { recursive: true });

  console.log('• icons と背景画像を生成');
  await renderSvgs();
  if (!args.includes('--skip-build')) {
    console.log('• bun run build');
    const r = spawnSync('bun', ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: true });
    if (r.status !== 0) throw new Error('build failed');
  }

  if (all) {
    console.log(`• 全部撮る: デモ ${ALL_LANGS.join(' ')}（テーマ付き: ${THEMED_DEMO.join(' ') || 'なし'}）＋ 本人のデータ ${MINE_LANGS.join(' ') || 'なし'}`);
    const theme = THEMED_DEMO.length ? installedTheme() : undefined;
    if (THEMED_DEMO.length && !theme) console.warn('  ⚠ インストール済みの Chrome テーマが見つからないので、自作の背景で撮ります');
    await shootDemo([...ALL_LANGS], (l) => (THEMED_DEMO.includes(l) ? theme : undefined));
    if (MINE_LANGS.length) await shootMineLangs(MINE_LANGS, mineOpts!);
    return;
  }
  if (mine) {
    await shootMineLangs(langs.length ? langs : MINE_LANGS, mineOpts!);
    return;
  }
  await shootDemo(langs.length ? langs : [...ALL_LANGS], () => explicitTheme);
}

await main();
