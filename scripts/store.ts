// Chrome ウェブストアのデベロッパー ダッシュボードで、更新の下書きを作る
// （bun run store [--dry-run] [--submit] [--skip-build] [--only package|listing] [--lang ja,en] [--global-lang en]）
//
// - ログイン済みの Chrome（--remote-debugging-port=9222）に CDP でつなぐ。ポートが開いていなければ同じ引数で Chrome を起動して待つ
//   （初回はその Chrome でダッシュボードにログインしておく。browser.close() は CDP 接続を切るだけでブラウザは閉じない）
// - 画像と説明の割り当ては scripts/store-config.ts（bun run screenshots と共通）
// - 手順:
//   0. bun run package で zip を作る（--skip-build ならビルドを省く。--dry-run では作らない）
//   1. パッケージ: store/ideal-bookmark-bar-<public/manifest.json の version>.zip をアップロード（下書きが既にその version ならスキップ）
//   2. 掲載情報: ダッシュボードに登録済みの各言語について
//      - docs/store/<lang>.txt があれば説明欄を置き換える（同じならスキップ。無い言語は触らない）
//      - ローカライズ版スクリーンショットを全部消して、IMAGE_SET の画像（demo: store/screenshots/<lang>/、mine: store/screenshots-mine/<lang>/）の 5 枚に置き換える
//        （未登録なら追加する）
//   3. 全言語向けスクリーンショットを --global-lang（既定は store-config.ts の GLOBAL_LANG）のデモの画像に置き換える
//      （ローカライズ版の無い言語の利用者はこれを見る）。プロモーション タイル（小）・マーキーは登録されていれば置き換え、未登録なら触らない
//   4. 「下書きとして保存する」を押す
//   5. --submit のときだけ: 変更の要約を出し、ターミナルで y/N を聞き、y なら「審査のため送信」を押して確認のダイアログも進め、送信後のステータスを出す
// - --submit が無ければ「審査のため送信」は押さない。公開設定・販売地域・プライバシーなどには触らない
// - 各段階の画面を tmp/store/ に残し、最後に変更点の要約を出す。冪等: 説明が同じ・画像が画素まで同じ欄はスキップする
// - --dry-run: ダッシュボードを読むだけで、何をするかを表示する（言語の切り替えはするが、入力・アップロード・保存はしない）
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { chromium, type Locator, type Page } from 'playwright';
import { descriptionFile, GLOBAL_LANG as DEFAULT_GLOBAL_LANG, IMAGE_SET, screenshotDir, type Lang } from './store-config.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = join(ROOT, 'tmp', 'store');
const CDP = 'http://127.0.0.1:9222';
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PROFILE = 'C:\\Users\\R\\.chrome-store-profile';
const PUBLISHER = '719b0534-59f4-4cd7-a2ef-f6a9cab8d7d4';
const ITEM = 'cknankliclmdfhemgldjmkcapgffodhc';
const BASE = `https://chrome.google.com/webstore/devconsole/${PUBLISHER}/${ITEM}/edit`;

/** store の lang ⇔ ダッシュボードの言語（option の data-value とラベル） */
const LANGS: readonly { lang: Lang; value: string; label: string }[] = [
  { lang: 'en', value: 'en', label: '英語 – en' },
  { lang: 'ja', value: 'ja', label: '日本語 – ja' },
  { lang: 'zh_CN', value: 'zh-CN', label: '中国語 (中国) – zh-CN' },
  { lang: 'zh_TW', value: 'zh-TW', label: '中国語 (台湾) – zh-TW' },
  { lang: 'ko', value: 'ko', label: '韓国語 – ko' },
];
const SCREENSHOT_NAMES = ['1-panel', '2-context-menu', '3-range-drag', '4-corner-drag', '5-settings'];
const PROMO_SMALL = 'promo-small-440x280.png';
const PROMO_MARQUEE = 'promo-marquee-1400x560.png';

/** 掲載情報の画像欄（見出しの文言）。ショップ アイコンは manifest のアイコンなので触らない */
const SECTION = {
  localized: 'ローカライズ版スクリーンショット',
  global: '全言語向けスクリーンショット',
  promoSmall: 'プロモーション タイル（小）',
  marquee: 'マーキー プロモーション タイル',
} as const;
type SectionKey = keyof typeof SECTION;

// ---- 引数 ----
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const DRY = args.includes('--dry-run');
const SUBMIT = args.includes('--submit');
if (DRY && SUBMIT) throw new Error('--dry-run と --submit は一緒に使えません');
const ONLY = opt('--only');
if (ONLY && ONLY !== 'package' && ONLY !== 'listing') throw new Error('--only は package か listing');
const LANG_FILTER = opt('--lang')?.split(',').map((s) => s.trim()) as Lang[] | undefined;
for (const l of LANG_FILTER ?? []) if (!LANGS.some((x) => x.lang === l)) throw new Error(`--lang に知らない言語: ${l}`);
const GLOBAL_LANG = (opt('--global-lang') as Lang | undefined) ?? DEFAULT_GLOBAL_LANG;
if (!LANGS.some((x) => x.lang === GLOBAL_LANG)) throw new Error(`--global-lang に知らない言語: ${GLOBAL_LANG}`);

const summary: string[] = [];
const log = (s: string) => console.log(s);
const done = (s: string) => {
  summary.push(s);
  log(`  ✔ ${s}`);
};
let shotNo = 0;
// 前回の画面は消す（番号が混ざらないように）
if (existsSync(SHOTS)) for (const f of readdirSync(SHOTS)) if (/^run-\d+-.+\.png$/.test(f)) rmSync(join(SHOTS, f));
async function shot(page: Page | Locator, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  const file = join(SHOTS, `run-${String(++shotNo).padStart(2, '0')}-${name}.png`);
  await page.screenshot({ path: file }).catch((e) => log(`  （画面の保存に失敗: ${String(e).split('\n')[0]}）`));
}

// ---- 入力ファイル ----
const version = (JSON.parse(readFileSync(join(ROOT, 'public', 'manifest.json'), 'utf8')) as { version: string }).version;
const zipPath = join(ROOT, 'store', `ideal-bookmark-bar-${version}.zip`);

/** docs/store/<lang>.txt の詳しい説明（ファイルがある言語だけ） */
function readDescriptions(): Partial<Record<Lang, string>> {
  const out: Partial<Record<Lang, string>> = {};
  for (const { lang } of LANGS) {
    const f = descriptionFile(lang);
    if (existsSync(f)) out[lang] = norm(readFileSync(f, 'utf8'));
  }
  return out;
}

/** 画像セットのスクリーンショット 5 枚（1-〜5- で始まる png。名前が想定と違えば警告） */
function screenshotFiles(dir: string): string[] {
  if (!existsSync(dir)) throw new Error(`${relative(ROOT, dir)} がありません（bun run screenshots）`);
  const files = readdirSync(dir)
    .filter((f) => /^[1-5]-.+\.png$/.test(f))
    .sort();
  if (files.length !== 5 || new Set(files.map((f) => f[0])).size !== 5) throw new Error(`${relative(ROOT, dir)} に 1-〜5- の png が 5 枚そろっていません: ${files.join(', ')}`);
  const odd = files.filter((f) => !SCREENSHOT_NAMES.includes(f.replace(/\.png$/, '')));
  if (odd.length) log(`  ⚠ ${relative(ROOT, dir)}: 想定と違う名前の画像があります（古い撮影の残りかもしれません）: ${odd.join(', ')}`);
  return files.map((f) => join(dir, f));
}

function promoFile(lang: Lang, name: string): string {
  const p = join(screenshotDir(lang, 'demo'), name);
  if (!existsSync(p)) throw new Error(`${relative(ROOT, p)} がありません`);
  return p;
}

// ---- Chrome への接続 ----
async function cdpReady(): Promise<boolean> {
  try {
    return (await fetch(`${CDP}/json/version`)).ok;
  } catch {
    return false;
  }
}
async function ensureChrome() {
  if (await cdpReady()) return;
  log(`• ポート 9222 が開いていないので Chrome を起動（${PROFILE}）`);
  const child = spawn(CHROME, ['--remote-debugging-port=9222', `--user-data-dir=${PROFILE}`, `${BASE}/listing`], { detached: true, stdio: 'ignore' });
  child.unref();
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await cdpReady()) return;
  }
  throw new Error('Chrome のデバッグ用ポート 9222 につながりません');
}

// ---- ダッシュボードの操作 ----
async function open(page: Page, path: 'package' | 'listing') {
  if (!page.url().startsWith(`${BASE}/${path}`)) {
    await page.goto(`${BASE}/${path}`);
  }
  await page.waitForLoadState('domcontentloaded');
  if (page.url().includes('accounts.google.com')) throw new Error('ログインが必要です。開いた Chrome でダッシュボードにログインしてから、もう一度実行してください');
  // 対象のアイテムか確かめる（他のアイテムには触らない）
  await page.getByText(`ID: ${ITEM}`).first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
}

const saveButton = (page: Page) => page.getByRole('button', { name: '下書きとして保存する', exact: true });

async function saveDraft(page: Page, what: string) {
  const btn = saveButton(page);
  await btn.waitFor({ timeout: 10000 });
  // 画像の追加・削除はその場で下書きに入り、保存ボタンは無効のままのことがある（読み直しで確認する）
  for (let i = 0; i < 20 && !(await btn.isEnabled()); i++) await page.waitForTimeout(500);
  if (!(await btn.isEnabled())) {
    log(`  （${what}: 「下書きとして保存する」が無効。画像の変更はその場で下書きに入っているので、押さずに進む）`);
    await shot(page, `save-disabled-${what}`);
    return;
  }
  await btn.click();
  // 保存の完了を待つ（通知が出るか、ボタンが一度無効になって戻る）
  await page.waitForTimeout(1500);
  await page
    .getByText(/保存しました|下書きを保存|変更を保存/)
    .first()
    .waitFor({ timeout: 15000 })
    .catch(() => {});
  await page.waitForTimeout(1500);
  const err = await page
    .getByRole('alertdialog')
    .or(page.getByRole('dialog').filter({ hasText: /エラー|できません/ }))
    .first()
    .innerText({ timeout: 500 })
    .catch(() => '');
  await shot(page, `saved-${what}`);
  if (err) throw new Error(`保存でエラー: ${err.slice(0, 300)}`);
  done(`下書きとして保存（${what}）`);
}

// ---- 1. パッケージ ----
async function draftVersion(page: Page): Promise<{ draft?: string; published?: string }> {
  const text = await page.locator('body').innerText();
  const pick = (head: string) => {
    const i = text.indexOf(`\n${head}\n`);
    if (i < 0) return undefined;
    return /バージョン\s+([\d.]+)/.exec(text.slice(i, i + 300))?.[1];
  };
  return { draft: pick('ドラフト'), published: pick('公開済み') };
}

async function stepPackage(page: Page) {
  log(`\n■ パッケージ（${relative(ROOT, zipPath)}）`);
  if (!existsSync(zipPath)) throw new Error(`${relative(ROOT, zipPath)} がありません。先に bun run package`);
  await open(page, 'package');
  const before = await draftVersion(page);
  log(`  下書き: ${before.draft ?? '（なし）'} / 公開済み: ${before.published ?? '（なし）'}`);
  await shot(page, 'package-before');
  if (before.draft === version) {
    log(`  下書きは既に ${version} なのでスキップ`);
    return;
  }
  if (DRY) {
    log(`  [dry-run] ${version} の zip をアップロードする`);
    return;
  }
  await page.getByRole('button', { name: '新しいパッケージをアップロード' }).click();
  const dlg = page.getByRole('dialog').filter({ hasText: '新しいパッケージをアップロード' });
  await dlg.locator('input[type=file]').setInputFiles(zipPath);
  // 下書きのバージョンが変わるか、エラーが出るまで待つ（成功するとダッシュボードは掲載情報（…/edit）へ移るので、パッケージのページを開き直して確かめる）
  for (let i = 0; i < 120; i++) {
    await page.waitForTimeout(1000);
    if (!page.url().endsWith('/package')) {
      await shot(page, 'package-uploaded');
      await page.waitForTimeout(2000);
      await open(page, 'package');
    }
    const v = await draftVersion(page);
    if (v.draft === version) break;
    const errText = await page
      .getByRole('dialog')
      .filter({ hasText: /エラー|失敗|できません|無効/ })
      .first()
      .innerText({ timeout: 200 })
      .catch(() => '');
    if (errText) {
      await shot(page, 'package-error');
      throw new Error(`アップロードでエラー: ${errText.slice(0, 400)}`);
    }
    if (i === 119) {
      await shot(page, 'package-timeout');
      throw new Error('アップロード後、下書きのバージョンが変わりません（画面を確認してください）');
    }
  }
  await shot(page, 'package-after');
  done(`パッケージ: ${before.draft ?? '?'} → ${version} をアップロード`);
}

// ---- 2〜3. 掲載情報 ----
const langCombo = (page: Page) => page.locator('div[role=combobox]').filter({ hasText: '言語' }).first();

async function dashboardLangs(page: Page): Promise<{ value: string; label: string; isDefault: boolean }[]> {
  return page.locator('ul[aria-label="言語"] [role=option]').evaluateAll((els) =>
    els.map((e) => {
      const label = (e as HTMLElement).innerText.trim();
      return { value: e.getAttribute('data-value') ?? '', label, isDefault: label.includes('デフォルト') };
    }),
  );
}

async function selectLang(page: Page, value: string, label: string) {
  const combo = langCombo(page);
  if ((await combo.innerText()).includes(label)) return;
  // クリックは他の要素に遮られるので、フォーカスしてキーボードで開き、選択肢をクリックする
  await combo.focus();
  await combo.press('Enter');
  await page.locator(`ul[aria-label="言語"] [role=option][data-value="${value}"]`).click({ timeout: 10000 });
  await page.waitForFunction((l) => document.querySelector('div[role=combobox]')?.textContent?.includes(l), label, { timeout: 10000 });
  await page.waitForTimeout(1500);
}

/** 画像欄（[data-image-upload-type] の枠）を見出しで探す */
async function section(page: Page, key: SectionKey): Promise<Locator> {
  const heads = await page.locator('[data-image-upload-type]').evaluateAll((els) => els.map((e) => ((e.closest('.TVM7Wc') as HTMLElement | null)?.innerText ?? '').split('\n')[0]!.trim()));
  const idx = heads.findIndex((h) => h.startsWith(SECTION[key]));
  if (idx < 0) throw new Error(`画像欄「${SECTION[key]}」が見つかりません（見出し: ${heads.join(' / ')}）`);
  return page.locator('[data-image-upload-type]').nth(idx);
}

const imageCount = (sec: Locator) => sec.locator('[data-image-key] img[src*="googleusercontent"]').count();

async function waitCount(sec: Locator, n: number, what: string) {
  for (let i = 0; i < 120; i++) {
    if ((await imageCount(sec)) === n) return;
    const err = await sec
      .locator('xpath=ancestor::*[contains(@class,"TVM7Wc")][1]')
      .getByText(/エラー|サイズ|形式|できません/)
      .first()
      .innerText({ timeout: 200 })
      .catch(() => '');
    if (err) throw new Error(`${what}: ${err}`);
    await sec.page().waitForTimeout(500);
  }
  throw new Error(`${what}: 画像が ${n} 枚になりません（今 ${await imageCount(sec)} 枚）`);
}

/** 再圧縮の誤差を超えて違う画素（どれかのチャンネルが 48 より違う）がこれより多ければ別の絵とみなす（平均だけだと、メニューの文言 1 つの違いなどを見逃す） */
const MAX_STRONG_DIFF = 30;

/**
 * 欄の画像が files と同じ並びで同じ絵か（ストアは PNG を再圧縮するのでバイトは変わる。ページ内の canvas で画素を比べる）
 * 画像は data URL で読むので、キャンバスは汚染されない
 */
async function sameImages(page: Page, sec: Locator, files: string[]): Promise<boolean> {
  const keys = await sec.locator('[data-image-key]').evaluateAll((els) => els.map((e) => e.getAttribute('data-image-key') ?? '').filter(Boolean));
  if (keys.length !== files.length) return false;
  for (const [i, f] of files.entries()) {
    const remote = await (await page.request.get(`${keys[i]}=s0`)).body();
    const diff = await page.evaluate(
      async ([a, b]) => {
        const pixels = async (b64: string) => {
          const im = new Image();
          im.src = `data:image/png;base64,${b64}`;
          await im.decode();
          const c = new OffscreenCanvas(im.width, im.height);
          const x = c.getContext('2d')!;
          x.drawImage(im, 0, 0);
          return x.getImageData(0, 0, im.width, im.height).data;
        };
        const [p, q] = [await pixels(a), await pixels(b)];
        if (p.length !== q.length) return { mean: Infinity, strong: Infinity };
        let sum = 0;
        let strong = 0;
        for (let k = 0; k < p.length; k += 4) {
          let m = 0;
          for (let c = 0; c < 4; c++) {
            const d = Math.abs(p[k + c]! - q[k + c]!);
            sum += d;
            if (d > m) m = d;
          }
          if (m > 48) strong++;
        }
        return { mean: sum / p.length, strong };
      },
      [remote.toString('base64'), readFileSync(f).toString('base64')] as const,
    );
    if (process.env.IBB_STORE_DEBUG) log(`    （比較 ${relative(ROOT, f)}: 平均の差 ${diff.mean.toFixed(3)}、大きく違う画素 ${diff.strong}）`);
    if (diff.mean > 0.5 || diff.strong > MAX_STRONG_DIFF) return false;
  }
  return true;
}

/** 欄の画像を全部消して files を順に入れる（既に同じ画像なら何もしないで false） */
async function replaceImages(page: Page, key: SectionKey, files: string[], what: string): Promise<boolean> {
  let sec = await section(page, key);
  await sec.scrollIntoViewIfNeeded();
  if (await sameImages(page, sec, files)) {
    log(`  ${what}: 既に同じ画像なのでスキップ`);
    return false;
  }
  if (DRY) return true;
  await shot(sec, `${what}-before`);
  for (let n = await imageCount(sec); n > 0; n--) {
    const del = sec.locator('[role=button][aria-label^="画像を削除"]').first();
    await del.scrollIntoViewIfNeeded();
    await del.hover().catch(() => {});
    await del.click({ force: true });
    // 確認のダイアログ「この画像を削除してもよろしいですか？」で「削除」
    await page
      .getByRole('dialog')
      .filter({ hasText: 'この画像を削除してもよろしいですか' })
      .getByRole('button', { name: '削除', exact: true })
      .click({ timeout: 10000 });
    await waitCount(sec, n - 1, `${what} の削除`);
  }
  for (const [i, f] of files.entries()) {
    sec = await section(page, key);
    await sec.locator('input[type=file]').setInputFiles(f);
    await waitCount(sec, i + 1, `${what} に ${relative(ROOT, f)} を追加`);
  }
  await page.waitForTimeout(800);
  await shot(sec, `${what}-after`);
  return true;
}

const norm = (s: string) => s.replace(/\r\n/g, '\n').trim();

/** 言語ごとのローカライズ版スクリーンショット（IMAGE_SET の画像セット） */
const localizedDir = (lang: Lang) => screenshotDir(lang);
const rel = (f: string) => relative(ROOT, f).replace(/\\/g, '/');

async function stepListing(page: Page) {
  log('\n■ ストアの掲載情報');
  const descriptions = readDescriptions();
  await open(page, 'listing');
  const langs = await dashboardLangs(page);
  log(`  ダッシュボードの言語: ${langs.map((l) => l.label).join(' / ')}`);
  const targets: { lang: Lang; value: string; label: string }[] = [];
  for (const l of langs) {
    const m = LANGS.find((x) => x.value === l.value);
    if (!m) {
      log(`  ⚠ 対応表に無い言語なので触らない: ${l.label}`);
      continue;
    }
    if (LANG_FILTER && !LANG_FILTER.includes(m.lang)) continue;
    targets.push({ lang: m.lang, value: l.value, label: m.label });
  }

  let dirty = false;
  for (const t of targets) {
    const dir = localizedDir(t.lang);
    log(`\n  ● ${t.label}（説明: ${t.lang in descriptions ? rel(descriptionFile(t.lang)) : 'なし'} / 画像: ${IMAGE_SET[t.lang]} = ${rel(dir)}）`);
    await selectLang(page, t.value, t.label);
    await shot(page, `listing-${t.lang}`);

    // 説明
    const ta = page.locator('textarea').first();
    const cur = await ta.inputValue();
    const want = descriptions[t.lang];
    if (want === undefined) {
      log(`  説明: docs/store/${t.lang}.txt が無いので触らない（今 ${cur.length} 文字）`);
    } else if (norm(cur) === norm(want)) {
      log(`  説明: docs/store/${t.lang}.txt と同じなのでスキップ`);
    } else if (DRY) {
      log(`  [dry-run] 説明を置き換える（${cur.length} → ${want.length} 文字）`);
    } else {
      await ta.fill(want);
      await ta.blur();
      if (norm(await ta.inputValue()) !== norm(want)) throw new Error(`${t.lang}: 説明の入力が反映されません`);
      done(`${t.label}: 説明を docs/store/${t.lang}.txt に置き換え（${cur.length} → ${want.length} 文字）`);
      dirty = true;
    }

    // ローカライズ版スクリーンショット（未登録なら追加する）
    const loc = await imageCount(await section(page, 'localized'));
    const files = screenshotFiles(dir);
    if (await replaceImages(page, 'localized', files, `localized-${t.lang}`)) {
      const what = loc ? `${loc} 枚 → ${rel(dir)}/ の 5 枚` : `未登録 → ${rel(dir)}/ の 5 枚を追加`;
      if (DRY) log(`  [dry-run] ローカライズ版スクリーンショット: ${what}`);
      else {
        done(`${t.label}: ローカライズ版スクリーンショット ${what}`);
        dirty = true;
      }
    }
    if (dirty && !DRY) {
      await saveDraft(page, t.lang);
      dirty = false;
    }
  }

  // 全言語向け（今の言語のまま操作する。--lang で絞っていても、全言語向けは対象にする）
  const gdir = screenshotDir(GLOBAL_LANG, 'demo');
  log(`\n  ● 全言語向け（${rel(gdir)}）`);
  const globalJobs: [SectionKey, string, () => string[]][] = [
    ['global', '全言語向けスクリーンショット', () => screenshotFiles(gdir)],
    ['promoSmall', 'プロモーション タイル（小）', () => [promoFile(GLOBAL_LANG, PROMO_SMALL)]],
    ['marquee', 'マーキー プロモーション タイル', () => [promoFile(GLOBAL_LANG, PROMO_MARQUEE)]],
  ];
  for (const [key, name, files] of globalJobs) {
    const n = await imageCount(await section(page, key));
    if (n === 0 && key !== 'global') {
      log(`  ${name}: 未登録なので触らない`);
      continue;
    }
    const fs = files();
    if (!(await replaceImages(page, key, fs, `${key}-${GLOBAL_LANG}`))) continue;
    if (DRY) {
      log(`  [dry-run] ${name} ${n} 枚を消して ${fs.map(rel).join(', ')} を入れる`);
      continue;
    }
    done(`${name}: ${n} 枚 → ${rel(gdir)}/ の ${fs.length} 枚`);
    dirty = true;
  }
  if (dirty && !DRY) await saveDraft(page, 'global');
}

/** 最後に読み直して、各言語の状態を表示する（表示した行を返す） */
async function verify(page: Page): Promise<string[]> {
  log('\n■ 確認（読み直し）');
  const lines: string[] = [];
  const add = (s: string) => {
    lines.push(s);
    log(`  ${s}`);
  };
  const descriptions = readDescriptions();
  add(`パッケージの下書き: ${(await draftVersionOf(page)) ?? '?'}`);
  await page.reload();
  await open(page, 'listing');
  add(await itemStatus(page));
  for (const l of await dashboardLangs(page)) {
    const m = LANGS.find((x) => x.value === l.value);
    if (!m) continue;
    await selectLang(page, l.value, m.label);
    const desc = await page.locator('textarea').first().inputValue();
    const want = descriptions[m.lang];
    const same = want === undefined ? '（docs/store に無し）' : norm(desc) === norm(want) ? '= docs/store' : '≠ docs/store';
    const sec = await section(page, 'localized');
    const n = await imageCount(sec);
    const dir = localizedDir(m.lang);
    const imgs = n === 0 ? '' : existsSync(dir) && (await sameImages(page, sec, screenshotFiles(dir))) ? ` = ${rel(dir)}` : ' ≠ 手元の画像';
    add(`${l.label}: 説明 ${desc.length} 文字 ${same} / ローカライズ版スクリーンショット ${n} 枚${imgs}`);
  }
  const gsec = await section(page, 'global');
  const gdir = screenshotDir(GLOBAL_LANG, 'demo');
  const gsame = (await sameImages(page, gsec, screenshotFiles(gdir))) ? ` = ${rel(gdir)}` : ' ≠ 手元の画像';
  add(
    `全言語向けスクリーンショット ${await imageCount(gsec)} 枚${gsame} / プロモーション タイル（小） ${await imageCount(await section(page, 'promoSmall'))} 枚 / マーキー ${await imageCount(await section(page, 'marquee'))} 枚`,
  );
  await shot(page, 'verify');
  return lines;
}

// ---- 5. 審査のため送信（--submit のときだけ） ----
const submitButton = (page: Page) => page.getByRole('button', { name: '審査のため送信', exact: true });

/** ページ上部の「ステータス: …」 */
async function itemStatus(page: Page): Promise<string> {
  const text = await page.locator('body').innerText();
  return /ステータス:[^\n]*/.exec(text)?.[0] ?? 'ステータス: ?';
}

async function draftVersionOf(page: Page): Promise<string | undefined> {
  await open(page, 'package');
  return (await draftVersion(page)).draft;
}

async function ask(q: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(q)).trim());
  } finally {
    rl.close();
  }
}

const oneLine = (s: string, max: number) => s.replace(/\s*\n\s*/g, ' / ').slice(0, max);

async function submit(page: Page, state: string[]) {
  log('\n■ 審査のため送信（--submit）');
  log('  今回の変更:');
  log(summary.length ? summary.map((s) => `    - ${s}`).join('\n') : '    （変更なし）');
  log('  ダッシュボードの状態:');
  log(state.map((s) => `    - ${s}`).join('\n'));
  await open(page, 'listing');
  const btn = submitButton(page);
  await btn.waitFor({ timeout: 10000 });
  if (!(await btn.isEnabled())) {
    await shot(page, 'submit-disabled');
    throw new Error('「審査のため送信」が押せません（ダッシュボードの「送信できない理由」を確認してください）');
  }
  if (!(await ask('\n  この内容で「審査のため送信」を押しますか？ [y/N] '))) {
    log('  送信しませんでした（下書きは保存済み）');
    return;
  }
  const before = await itemStatus(page);
  await btn.click();
  // 確認のダイアログ（自動公開のチェックなどはそのまま。内容を表示してから送信を押す）
  const dlg = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('button', { name: /送信/ }) })
    .last();
  await dlg.waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
  await shot(page, 'submit-dialog');
  log(`  確認のダイアログ: ${oneLine(await dlg.innerText(), 400)}`);
  const checks = await dlg
    .locator('input[type=checkbox], [role=checkbox]')
    .evaluateAll((els) =>
      els.map(
        (e) =>
          `${(e.closest('label') as HTMLElement | null)?.innerText.trim() || e.getAttribute('aria-label') || '?'}: ${e instanceof HTMLInputElement ? e.checked : e.getAttribute('aria-checked')}`,
      ),
    );
  if (checks.length) log(`  チェック（変えない）: ${checks.join(' / ')}`);
  await dlg.getByRole('button', { name: /送信/ }).last().click();
  // 送信後のお知らせ（OK / 閉じる）があれば閉じて、ステータスが変わるのを待つ
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(1000);
    const notice = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: /^(OK|閉じる|完了)$/ }) });
    if (await notice.count()) {
      await shot(page, 'submit-notice');
      log(`  お知らせ: ${oneLine(await notice.last().innerText(), 300)}`);
      await notice.last().getByRole('button', { name: /^(OK|閉じる|完了)$/ }).first().click();
    }
    if ((await itemStatus(page)) !== before) break;
  }
  await page.reload();
  await open(page, 'listing');
  await shot(page, 'submit-after');
  done(`審査のため送信（${before} → ${await itemStatus(page)}）`);
}

// ---- main ----
if (!DRY && ONLY !== 'listing') {
  log('• bun run package');
  const r = spawnSync('bun', ['scripts/package.ts', ...(args.includes('--skip-build') ? ['--skip-build'] : [])], {
    cwd: ROOT,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) throw new Error('bun run package が失敗しました');
}
await ensureChrome();
const browser = await chromium.connectOverCDP(CDP);
try {
  const ctx = browser.contexts()[0]!;
  const page = ctx.pages().find((p) => p.url().startsWith(BASE)) ?? (await ctx.newPage());
  await page.bringToFront();
  log(`${DRY ? '[dry-run] ' : ''}対象: ${ITEM}（version ${version}）`);
  if (ONLY !== 'listing') await stepPackage(page);
  if (ONLY !== 'package') await stepListing(page);
  const state = !DRY && (summary.length || SUBMIT) ? await verify(page) : [];
  if (SUBMIT) await submit(page, state);
  log('\n■ 変更点');
  log(summary.length ? summary.map((s) => `  - ${s}`).join('\n') : DRY ? '  （dry-run のため変更なし）' : '  （変更なし）');
  log(`  画面: ${relative(ROOT, SHOTS)}/run-*.png`);
  if (!DRY && !SUBMIT) log('  「審査のため送信」は押していません。内容を確認してから、ダッシュボードで押すか bun run store --submit');
} finally {
  await browser.close().catch(() => {}); // CDP 接続を切るだけ（ブラウザは閉じない）
}
