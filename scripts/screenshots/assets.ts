// 画像の生成（自作の背景・アイコン）とプロモーションタイル
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { BCP, CJK_FONT, OUT, ROOT, WORK, type Lang } from './config.ts';
import { NAMES } from './demoData.ts';

/** 明るく落ち着いたトーンの背景（グラデーション＋ぼかした円と波）。権利の問題が無い自作画像 */
export function backgroundSvg(w: number, h: number): string {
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
export function iconSvg(size: number, pad: number): string {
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

export async function renderSvgs() {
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


export async function promoTiles(langs: Lang[], bgFile: string) {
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

