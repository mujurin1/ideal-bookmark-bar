// 文字（フォント・サイズ）の設定。chrome.storage.local の "font" に保存し、:root の CSS 変数に反映する
import { createStore } from 'solid-js/store';

export const FONT_PRESETS = [
  { label: "Segoe UI + Yu Gothic UI（Windows UI 標準）", value: "'Segoe UI', 'Yu Gothic UI', sans-serif" },
  { label: 'Segoe UI + Meiryo UI', value: "'Segoe UI', 'Meiryo UI', sans-serif" },
  { label: 'Yu Gothic UI のみ', value: "'Yu Gothic UI', sans-serif" },
  { label: 'Meiryo UI のみ', value: "'Meiryo UI', sans-serif" },
  { label: 'system-ui', value: 'system-ui, sans-serif' },
] as const;

export const FONT_SIZES = [11, 11.5, 12, 12.5, 13, 13.5, 14, 14.5, 15] as const;

export interface FontSettings {
  family: string;
  panelSize: number;
  barSize: number;
}

const DEFAULT_FONT: FontSettings = {
  family: FONT_PRESETS[0].value,
  panelSize: 12,
  barSize: 12,
};

const [state, setState] = createStore<FontSettings>({ ...DEFAULT_FONT });
export const fontState = state;

function apply(s: FontSettings) {
  const root = document.documentElement.style;
  root.setProperty('--font-family', s.family);
  root.setProperty('--panel-font-size', `${s.panelSize}px`);
  root.setProperty('--bar-font-size', `${s.barSize}px`);
}

export async function initFont() {
  const r = (await chrome.storage.local.get('font')) as { font?: Partial<FontSettings> };
  const s = { ...DEFAULT_FONT, ...(r.font ?? {}) };
  setState(s);
  apply(s);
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
