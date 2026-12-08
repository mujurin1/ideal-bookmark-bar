// 各場面の操作（重なりを避ける位置探しを含む）。デモと --mine で共通
import type { Page } from 'playwright';
import { escapeRe, settle, shoot } from './browser.ts';

/**
 * HTML5 のドラッグ中にカーソルを (x, y) へ動かし、その位置の dragover を確実に出す。
 * Playwright（Chromium）は要素の境目をまたいだ移動では dragenter / dragleave だけを送り、dragover を送らないことがある。
 * 拡張は dragover で挿入線・プレビュー・重ねて待つと開く処理を更新するので、最後に 1px 動かして戻す。
 * 実際のブラウザと違い、止まっている間は dragover が繰り返し来ないので、待つ場合も先にこれで位置を確定させる
 */
export async function dragMove(page: Page, x: number, y: number, steps = 1) {
  await page.mouse.move(x, y, { steps });
  await page.mouse.move(x + 1, y);
  await page.mouse.move(x, y);
}

/**
 * 3 枚目：一番深いパネル（フライアウト）の上の方の連続 3 件を右ドラッグで範囲選択し、
 * 親のパネルのアイコン列（無ければグリッド、どちらも無ければリストの末尾）へ向けて左ドラッグしている途中。
 * 挿入線・プレビュー・選択の枠が互いに重ならない位置をカーソルの候補から探す（bounding box で確認）。
 */
export async function rangeDragScene(page: Page, deep: number, file: string) {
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
      await dragMove(page, Math.round(x), Math.round(y), 10);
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
 * 4 枚目：バーのフォルダのパネル（左）からブックマークを 1 件ドラッグし、右上のグループに重ねて待って
 * パネル（右）を開き、先頭のタイルの前に縦の挿入線を出している途中。背景にロゴ・検索バー・お気に入りが見える。
 * フォルダは、開いたパネルの右端が右上のパネルの左端より 16px 以上左にあるものを、preferred → 左から順に選ぶ。
 * 返り値は選んだフォルダ名（ログ用。中のブックマーク名は出さない）
 */
/** preferred：先に試すフォルダ名。link：ドラッグするリンクの名前（無い・見つからなければフォルダの先頭のリンク） */
export async function cornerDragScene(page: Page, file: string, preferred?: string, link?: string): Promise<string | null> {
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
  const links = page.locator('.popup[data-level="0"] .item-wrap:not([data-is-folder])');
  const named = link ? links.filter({ hasText: new RegExp(`^${escapeRe(link)}$`) }) : null;
  const src = (await (named && (await named.count()) ? named.first() : links.first()).boundingBox())!;
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
  await page.mouse.down();
  await dragMove(page, src.x + src.width / 2 + 12, src.y + src.height / 2 + 4, 4);
  if (hasGroup) {
    const g = (await page.locator('.corner-group-btn').first().boundingBox())!;
    await dragMove(page, Math.round(g.x + g.width / 2), Math.round(g.y + g.height / 2), 14);
    const opened = await page
      .waitForSelector('.corner-panel', { timeout: 3000 })
      .then(() => true)
      .catch(() => false);
    if (!opened) {
      await page.keyboard.press('Escape');
      await page.mouse.up();
      throw new Error('4 枚目：ドラッグ中に右上のグループのパネルが開きません');
    }
    await page.waitForTimeout(300);
  }
  // 先頭のタイル（グループが無ければ右上の先頭の項目）の左半分へ
  const first = hasGroup ? page.locator('.corner-panel .corner-tile').first() : page.locator('.corner > .corner-item').first();
  const t = (await first.boundingBox())!;
  // プレビューがタイルのアイコンにかからないよう、タイルの左半分のできるだけ下に置く
  const cands: [number, number][] = [
    [t.x + 5, t.y + 68],
    [t.x + 5, t.y + t.height - 4],
    [t.x + 8, t.y + t.height - 8],
    [t.x + 5, t.y + t.height - 14],
    [t.x + 5, t.y + 8],
  ];
  let ok = false;
  for (const [x, y] of cands) {
    await dragMove(page, Math.round(x), Math.round(y), 8);
    await page.waitForTimeout(250);
    ok = await page.evaluate((tileLeft) => {
      const r = (el: Element | null) => el?.getBoundingClientRect() ?? null;
      const line = r(document.querySelector('.drop-line'));
      const ghost = r(document.querySelector('.drag-ghost'));
      const left = r(document.querySelector('.popup[data-level="0"]'));
      const right = r(document.querySelector('.corner-panel'));
      if (!line || !ghost || !left) return false;
      // 線が先頭のタイルの前（左端）に出ているか
      if (Math.abs(line.left + line.width / 2 - tileLeft) > 6) return false;
      const hit = (p: DOMRect, q: DOMRect) => p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom;
      const avoid = [...document.querySelectorAll('.corner-tile-title, .corner-tile-icon, .corner-link span, .corner-link img')].map((e) =>
        e.getBoundingClientRect(),
      );
      if (avoid.some((tt) => hit(tt, ghost))) return false;
      if (hit(left, ghost) || hit(left, line)) return false;
      if (right && hit(left, right)) return false;
      return !hit(line, ghost);
    }, t.x);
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

