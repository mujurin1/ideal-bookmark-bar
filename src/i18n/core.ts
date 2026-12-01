// 言語の決定と補間（純粋関数。Solid に依存しない）
import { en, type MessageKey, type Messages } from './en';
import { ja } from './ja';
import { ko } from './ko';
import { zh_CN } from './zh_CN';
import { zh_TW } from './zh_TW';

// 設定の言語の選択肢もこの順（日本語を先頭に）
export const LANGS = ['ja', 'en', 'zh_CN', 'zh_TW', 'ko'] as const;
export type Lang = (typeof LANGS)[number];
export type LangSetting = 'auto' | Lang;

export const DICTS: Record<Lang, Messages> = { en, ja, zh_CN, zh_TW, ko };

/** 言語の表示名（その言語自身の表記） */
export const LANG_NAMES: Record<Lang, string> = {
  en: 'English',
  ja: '日本語',
  zh_CN: '简体中文',
  zh_TW: '繁體中文',
  ko: '한국어',
};

/** <html lang> に入れる BCP 47 */
export const HTML_LANG: Record<Lang, string> = { en: 'en', ja: 'ja', zh_CN: 'zh-CN', zh_TW: 'zh-TW', ko: 'ko' };

/** chrome.i18n.getUILanguage() などの値から辞書の言語を決める */
export function resolveLang(uiLang: string | undefined | null): Lang {
  const l = (uiLang ?? '').replace('_', '-').toLowerCase();
  if (l.startsWith('ja')) return 'ja';
  if (l.startsWith('ko')) return 'ko';
  if (l.startsWith('zh')) {
    // 繁体字：zh-TW / zh-HK / zh-MO / zh-Hant
    if (/^zh-(tw|hk|mo|hant)/.test(l)) return 'zh_TW';
    return 'zh_CN';
  }
  return 'en';
}

export const isLangSetting = (v: unknown): v is LangSetting => v === 'auto' || (LANGS as readonly unknown[]).includes(v);

/** {name} を params で置き換える（無い名前はそのまま残す） */
export function interpolate(s: string, params?: Record<string, string | number>): string {
  if (!params) return s;
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m));
}

export function translate(lang: Lang, key: MessageKey, params?: Record<string, string | number>): string {
  return interpolate(DICTS[lang][key] ?? en[key] ?? key, params);
}

/** 言語ごとの既定フォント（ユーザーが選んでいなければこれを使う） */
export const DEFAULT_FONT_BY_LANG: Record<Lang, string> = {
  en: "'Segoe UI', system-ui, sans-serif",
  ja: "'Segoe UI', 'Yu Gothic UI', sans-serif",
  zh_CN: "'Segoe UI', 'Microsoft YaHei UI', sans-serif",
  zh_TW: "'Segoe UI', 'Microsoft JhengHei UI', sans-serif",
  ko: "'Segoe UI', 'Malgun Gothic', sans-serif",
};

export type { MessageKey, Messages } from './en';
