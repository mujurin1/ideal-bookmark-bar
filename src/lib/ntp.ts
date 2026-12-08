// 新しいタブの表示設定（検索バー・お気に入り・設定パネルのタブ）。storage.local の "ntp"
import { createStore } from 'solid-js/store';

export const SETTINGS_TABS = ['look', 'view', 'data', 'help', 'about'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

export interface NtpSettings {
  search: { show: boolean; position: 'center' | 'top' };
  fav: { show: boolean; source: 'top' | 'mine'; max: number; cols: number };
  /** 今日の Google ロゴ。fallback = Doodle が無い日の表示 */
  logo: { show: boolean; fallback: 'google' | 'none' };
  /** 右上のリンク置き場 */
  corner: { show: boolean };
  /** 設定パネルで最後に開いていたタブ */
  settingsTab: SettingsTab;
}

const DEFAULT_NTP: NtpSettings = {
  search: { show: true, position: 'center' },
  fav: { show: true, source: 'top', max: 10, cols: 5 },
  logo: { show: true, fallback: 'google' },
  corner: { show: true },
  settingsTab: 'look',
};

const [state, setState] = createStore<NtpSettings>(structuredClone(DEFAULT_NTP));
export const ntpState = state;

const clampInt = (v: unknown, min: number, max: number, def: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : def;

export function sanitizeNtp(v: unknown): NtpSettings {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Partial<Record<string, Record<string, unknown>>> & {
    settingsTab?: unknown;
  };
  const s = o.search ?? {};
  const f = o.fav ?? {};
  const l = o.logo ?? {};
  const c = o.corner ?? {};
  return {
    search: {
      show: typeof s.show === 'boolean' ? s.show : DEFAULT_NTP.search.show,
      position: s.position === 'top' ? 'top' : 'center',
    },
    fav: {
      show: typeof f.show === 'boolean' ? f.show : DEFAULT_NTP.fav.show,
      source: f.source === 'mine' ? 'mine' : 'top',
      max: clampInt(f.max, 1, 40, DEFAULT_NTP.fav.max),
      cols: clampInt(f.cols, 1, 12, DEFAULT_NTP.fav.cols),
    },
    logo: {
      show: typeof l.show === 'boolean' ? l.show : DEFAULT_NTP.logo.show,
      fallback: l.fallback === 'none' ? 'none' : 'google',
    },
    corner: { show: typeof c.show === 'boolean' ? c.show : DEFAULT_NTP.corner.show },
    settingsTab: (SETTINGS_TABS as readonly unknown[]).includes(o.settingsTab) ? (o.settingsTab as SettingsTab) : 'look',
  };
}

export async function initNtp() {
  const r = (await chrome.storage.local.get('ntp')) as { ntp?: unknown };
  setState(sanitizeNtp(r.ntp));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.ntp) setState(sanitizeNtp(changes.ntp.newValue));
  });
}

function save() {
  void chrome.storage.local.set({ ntp: JSON.parse(JSON.stringify(state)) });
}

export function updateSearch(patch: Partial<NtpSettings['search']>) {
  setState('search', patch);
  save();
}

export function updateFavSettings(patch: Partial<NtpSettings['fav']>) {
  setState('fav', patch);
  save();
}

export function updateLogo(patch: Partial<NtpSettings['logo']>) {
  setState('logo', patch);
  save();
}

export function updateCornerSettings(patch: Partial<NtpSettings['corner']>) {
  setState('corner', patch);
  save();
}

export function setSettingsTab(tab: SettingsTab) {
  setState('settingsTab', tab);
  save();
}
