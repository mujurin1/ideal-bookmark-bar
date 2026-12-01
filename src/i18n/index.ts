// 多言語対応。t('key', { n }) で今の言語の文字列を返す（Solid の signal なので、切り替えると即座に反映される）
import { createSignal } from 'solid-js';
import { HTML_LANG, isLangSetting, resolveLang, translate, type Lang, type LangSetting, type MessageKey } from './core';

export { LANG_NAMES, LANGS, type Lang, type LangSetting, type MessageKey } from './core';

const uiLang = (): string => {
  try {
    if (typeof chrome !== 'undefined' && chrome.i18n?.getUILanguage) return chrome.i18n.getUILanguage();
  } catch {
    // dev のモックなど
  }
  return navigator.language;
};

const [setting, setSetting] = createSignal<LangSetting>('auto');
const [lang, setLang] = createSignal<Lang>(resolveLang(uiLang()));

/** 設定値（auto / 各言語） */
export const langSetting = setting;
/** 実際に使う言語 */
export const currentLang = lang;

export function t(key: MessageKey, params?: Record<string, string | number>): string {
  return translate(lang(), key, params);
}

function apply(s: LangSetting) {
  const l = s === 'auto' ? resolveLang(uiLang()) : s;
  setSetting(s);
  setLang(l);
  document.documentElement.lang = HTML_LANG[l];
  document.title = translate(l, 'common.newTab');
}

export async function initI18n() {
  let s: LangSetting = 'auto';
  try {
    const r = (await chrome.storage.local.get('lang')) as { lang?: unknown };
    if (isLangSetting(r.lang)) s = r.lang;
  } catch {
    // 読めなければ自動
  }
  apply(s);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.lang && isLangSetting(changes.lang.newValue ?? 'auto')) apply((changes.lang.newValue ?? 'auto') as LangSetting);
  });
}

export async function setLangSetting(s: LangSetting) {
  apply(s);
  if (s === 'auto') await chrome.storage.local.remove('lang');
  else await chrome.storage.local.set({ lang: s });
}
