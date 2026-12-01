// スクリーンショットのスクリプトの共通の設定（パス・言語・オプション）
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const DIST = join(ROOT, 'dist');
export const OUT = join(ROOT, 'store', 'screenshots');
export const WORK = join(ROOT, 'store', '.tmp');
export const OUT_MINE = join(ROOT, 'store', 'screenshots-mine');
/** 実行時のオプション（--no-doodle など） */
export const shotOptions = {
  /** 今日のロゴを写すか（--no-doodle で非表示） */
  showDoodle: true,
};

export const ALL_LANGS = ['ja', 'en', 'zh_CN', 'zh_TW', 'ko'] as const;
export type Lang = (typeof ALL_LANGS)[number];
export const BCP: Record<Lang, string> = { ja: 'ja', en: 'en-US', zh_CN: 'zh-CN', zh_TW: 'zh-TW', ko: 'ko' };
export const CJK_FONT: Record<Lang, string> = {
  ja: "'Yu Gothic UI'",
  en: 'system-ui',
  zh_CN: "'Microsoft YaHei UI'",
  zh_TW: "'Microsoft JhengHei UI'",
  ko: "'Malgun Gothic'",
};

