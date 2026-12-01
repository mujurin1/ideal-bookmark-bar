// 文字（フォント・サイズ）の設定。chrome.storage.local の "font" に保存し、:root の CSS 変数に反映する
import { createEffect, createRoot } from 'solid-js';
import { createStore } from 'solid-js/store';
import { currentLang, type MessageKey } from '../i18n';
import { DEFAULT_FONT_BY_LANG } from '../i18n/core';

const OLD_DEFAULT = "'Segoe UI', 'Yu Gothic UI', sans-serif";

export const FONT_PRESETS = [
  { key: 'font.segoeYu', value: "'Segoe UI', 'Yu Gothic UI', sans-serif" },
  { key: 'font.segoeMeiryo', value: "'Segoe UI', 'Meiryo UI', sans-serif" },
  { key: 'font.segoeYaHei', value: "'Segoe UI', 'Microsoft YaHei UI', sans-serif" },
  { key: 'font.segoeJhengHei', value: "'Segoe UI', 'Microsoft JhengHei UI', sans-serif" },
  { key: 'font.segoeMalgun', value: "'Segoe UI', 'Malgun Gothic', sans-serif" },
  { key: 'font.systemUi', value: 'system-ui, sans-serif' },
] as const satisfies readonly { key: MessageKey; value: string }[];

export const FONT_SIZES = [11, 11.5, 12, 12.5, 13, 13.5, 14, 14.5, 15] as const;

export interface FontSettings {
  /** '' = 自動（言語ごとの既定） */
  family: string;
  panelSize: number;
  barSize: number;
}

const DEFAULT_FONT: FontSettings = {
  family: '',
  panelSize: 12,
  barSize: 12,
};

const [state, setState] = createStore<FontSettings>({ ...DEFAULT_FONT });
export const fontState = state;

/** 実際に使うフォント（自動なら言語ごとの既定。zh / ko で漢字・ハングルが変なフォントにならないように） */
export const effectiveFamily = (s: FontSettings = state) => s.family || DEFAULT_FONT_BY_LANG[currentLang()];

function apply(s: FontSettings) {
  const root = document.documentElement.style;
  root.setProperty('--font-family', effectiveFamily(s));
  root.setProperty('--panel-font-size', `${s.panelSize}px`);
  root.setProperty('--bar-font-size', `${s.barSize}px`);
}

export async function initFont() {
  const r = (await chrome.storage.local.get('font')) as { font?: Partial<FontSettings> };
  const s = { ...DEFAULT_FONT, ...(r.font ?? {}) };
  // 以前の既定（日本語向け）が保存されていたら「自動」として扱う
  if (s.family === OLD_DEFAULT) s.family = '';
  setState(s);
  apply(s);
  // 言語を切り替えたら、自動のフォントも切り替える
  createRoot(() => createEffect(() => apply({ ...state })));
}

export async function updateFont(patch: Partial<FontSettings>) {
  const s = { ...state, ...patch };
  setState(s);
  apply(s);
  await chrome.storage.local.set({ font: s });
}

export async function resetFont() {
  setState({ ...DEFAULT_FONT });
  apply(DEFAULT_FONT);
  await chrome.storage.local.remove('font');
}
