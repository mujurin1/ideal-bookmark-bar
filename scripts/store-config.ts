// ストア用の画像と説明の割り当て（bun run screenshots と bun run store で共通）
// - どの言語にどの画像セット（demo：デモデータ / mine：本人のブックマーク）を使うか
// - デモをテーマ付きで撮る言語、全言語向けの画像に使う言語
// - 詳しい説明は docs/store/<lang>.txt（ファイルがある言語だけ、ストアの説明を更新する）
import { join } from 'node:path';
import { ALL_LANGS, OUT, OUT_MINE, ROOT, type Lang } from './screenshots/config.ts';

export { ALL_LANGS, type Lang };

export type ImageSet = 'demo' | 'mine';

/** ストアのローカライズ版スクリーンショットに使う画像セット */
export const IMAGE_SET: Record<Lang, ImageSet> = {
  ja: 'mine',
  en: 'demo',
  zh_CN: 'demo',
  zh_TW: 'demo',
  ko: 'demo',
};

/** デモをインストール済みの Chrome テーマ（--theme が無ければ findInstalledTheme()）で撮る言語。ほかは自作の背景 */
export const THEMED_DEMO: readonly Lang[] = ['ja'];

/** 全言語向けスクリーンショット・プロモーション タイルに使う言語（画像はデモ） */
export const GLOBAL_LANG: Lang = 'en';

/** 画像セットの出力先 */
export const screenshotDir = (lang: Lang, set: ImageSet = IMAGE_SET[lang]) => join(set === 'mine' ? OUT_MINE : OUT, lang);

/** 詳しい説明（そのまま貼れるプレーンテキスト） */
export const descriptionFile = (lang: Lang) => join(ROOT, 'docs', 'store', `${lang}.txt`);

/** --mine で撮る言語（IMAGE_SET が mine の言語） */
export const MINE_LANGS: Lang[] = ALL_LANGS.filter((l) => IMAGE_SET[l] === 'mine');
