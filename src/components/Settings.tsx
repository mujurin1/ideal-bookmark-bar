// 設定パネル（外観：言語・テーマ・背景画像・文字 / 表示：ロゴ・検索バー・お気に入り / データ：全データの書き出し・読み込み）
import { createSignal, For, Show } from 'solid-js';
import { currentLang, LANG_NAMES, LANGS, langSetting, setLangSetting, t, type LangSetting, type MessageKey } from '../i18n';
import {
  BG_POSITIONS,
  BG_REPEATS,
  BG_SIZES,
  bgState,
  clearBgImage,
  clearTheme,
  importThemeFromFiles,
  setBgImageBlob,
  setBgImageUrl,
  updateBgSettings,
  type BgRepeat,
  type BgSize,
} from '../lib/background';
import { downloadBackup, importBackupFile } from '../lib/backup';
import { resetCorner } from '../lib/corner';
import { handleLinkAuxClick, handleLinkClick } from './linkHandlers';
import { isExtension } from '../lib/chromeApi';
import { copyFromTopSites, favState, loadTopSites, unhideAll } from '../lib/favorites';
import { FONT_PRESETS, FONT_SIZES, fontState, resetFont, updateFont } from '../lib/font';
import { ntpState, setSettingsTab, SETTINGS_TABS, updateCornerSettings, updateFavSettings, updateLogo, updateSearch, type SettingsTab } from '../lib/ntp';
import { setUi, toast } from '../lib/ui';

const CUSTOM = '__custom__';

const POSITION_KEYS: Record<string, MessageKey> = {
  center: 'pos.center',
  top: 'pos.top',
  bottom: 'pos.bottom',
  left: 'pos.left',
  right: 'pos.right',
  'top left': 'pos.topLeft',
  'top right': 'pos.topRight',
  'bottom left': 'pos.bottomLeft',
  'bottom right': 'pos.bottomRight',
};
const SIZE_KEYS: Record<BgSize, MessageKey> = { cover: 'size.cover', contain: 'size.contain', auto: 'size.auto' };
const REPEAT_KEYS: Record<BgRepeat, MessageKey> = {
  'no-repeat': 'repeat.none',
  repeat: 'repeat.both',
  'repeat-x': 'repeat.x',
  'repeat-y': 'repeat.y',
};
const TAB_KEYS: Record<SettingsTab, MessageKey> = { look: 'settings.tab.look', view: 'settings.tab.view', data: 'settings.tab.data', help: 'settings.tab.help', about: 'settings.tab.about' };

function errMsg(e: unknown): string {
  if (e instanceof DOMException && e.name === 'AbortError') return '';
  return e instanceof Error ? e.message : String(e);
}

export function Settings() {
  const tab = () => ntpState.settingsTab;
  return (
    <aside class="settings">
      <div class="settings-head">
        <header>
          <h2>{t('common.settings')}</h2>
          {/* 設定ではなく別ページへの移動なので、タブの外（見出しの横）に置く。chrome:// はリンク遷移できないので linkHandlers で開く */}
          <a
            class="head-link"
            href={CHROME_NTP}
            onClick={(e) => handleLinkClick(e, CHROME_NTP)}
            onAuxClick={(e) => handleLinkAuxClick(e, CHROME_NTP)}
          >
            {t('settings.chromeNtpOpen')} ↗
          </a>
          <button class="icon-btn" title={t('common.close')} onClick={() => setUi('settingsOpen', false)}>
            ✕
          </button>
        </header>
        <nav class="settings-tabs" role="tablist">
          <For each={SETTINGS_TABS}>
            {(k) => (
              <button role="tab" classList={{ on: tab() === k }} aria-selected={tab() === k} onClick={() => setSettingsTab(k)}>
                {t(TAB_KEYS[k])}
              </button>
            )}
          </For>
        </nav>
      </div>
      <Show when={tab() === 'look'}>
        <LookSettings />
      </Show>
      <Show when={tab() === 'view'}>
        <ViewSettings />
      </Show>
      <Show when={tab() === 'data'}>
        <DataSettings />
      </Show>
      <Show when={tab() === 'help'}>
        <HelpSettings />
      </Show>
      <Show when={tab() === 'about'}>
        <AboutSettings />
      </Show>
    </aside>
  );
}

const run = async (fn: () => Promise<unknown>, ok?: () => string, onErr: (m: string) => void = toast) => {
  try {
    await fn();
    if (ok) toast(ok());
  } catch (e) {
    const m = errMsg(e);
    if (m) onErr(m);
  }
};

/** 外観タブ：言語・テーマ・背景画像・文字 */
function LookSettings() {
  const s = () => bgState.settings;
  const [url, setUrl] = createSignal(bgState.settings.source === 'url' ? (bgState.settings.url ?? '') : '');
  const [themeMsg, setThemeMsg] = createSignal('');
  const isPreset = () => fontState.family === '' || FONT_PRESETS.some((p) => p.value === fontState.family);
  const [customOpen, setCustomOpen] = createSignal(false);
  const [customFamily, setCustomFamily] = createSignal(isPreset() ? '' : fontState.family);
  let fileInput!: HTMLInputElement;
  let dirInput!: HTMLInputElement;

  const positionOptions = () =>
    (BG_POSITIONS as readonly string[]).includes(s().position) ? [...BG_POSITIONS] : [...BG_POSITIONS, s().position];

  return (
    <>
      {/* ---- 言語 ---- */}
      <section>
        <div class="sec-head">
          <h3>{t('settings.language')}</h3>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.languageLabel')}</span>
          <select value={langSetting()} onChange={(e) => void setLangSetting(e.currentTarget.value as LangSetting)}>
            <option value="auto">{t('settings.langAuto')}</option>
            <For each={LANGS}>{(l) => <option value={l}>{LANG_NAMES[l]}</option>}</For>
          </select>
        </div>
      </section>

      {/* ---- テーマ ---- */}
      <section>
        <div class="sec-head">
          <h3>{t('settings.theme')}</h3>
          <Show when={bgState.theme}>
            <button class="link-btn" onClick={() => run(clearTheme, () => t('settings.themeCleared'))}>
              {t('settings.themeClear')}
            </button>
          </Show>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.themeCurrent')}</span>
          <span class="svalue">{bgState.theme ? bgState.theme.name : t('common.none')}</span>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.themeImport')}</span>
          <div class="sctrl">
            <button onClick={() => dirInput.click()}>{t('settings.themeChoose')}</button>
          </div>
        </div>
        <input
          ref={(el) => {
            dirInput = el;
            el.webkitdirectory = true;
          }}
          type="file"
          hidden
          onChange={(e) => {
            const files = e.currentTarget.files;
            if (!files?.length) return;
            const list = Array.from(files);
            e.currentTarget.value = '';
            void run(
              async () => {
                setThemeMsg('');
                const name = await importThemeFromFiles(list);
                toast(t('settings.themeImported', { name }));
              },
              undefined,
              (m) => setThemeMsg(m),
            );
          }}
        />
        <Show when={themeMsg()}>
          <p class="error">{themeMsg()}</p>
        </Show>
        <details class="help">
          <summary>{t('settings.themeWhere')}</summary>
          <p>{t('settings.themeWhere1')}</p>
          <code>
            %LOCALAPPDATA%\Google\Chrome\User Data\Default\Extensions\&lt;ID&gt;\&lt;{t('settings.themeWhereVersion')}&gt;
          </code>
          <p>{t('settings.themeWhere2')}</p>
        </details>
      </section>

      {/* ---- 背景画像 ---- */}
      <section>
        <div class="sec-head">
          <h3>{t('settings.bg')}</h3>
          <Show when={s().source !== 'none'}>
            <button class="link-btn" onClick={() => run(clearBgImage, () => t('settings.bgRemoved'))}>
              {t('settings.bgRemove')}
            </button>
          </Show>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.bgImage')}</span>
          <div class="sctrl">
            <button onClick={() => fileInput.click()}>{t('settings.bgChoose')}</button>
          </div>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) void run(() => setBgImageBlob(f), () => t('app.bgSet'));
          }}
        />
        <form
          class="srow"
          onSubmit={(e) => {
            e.preventDefault();
            if (url().trim()) void run(() => setBgImageUrl(url().trim()), () => t('app.bgSet'));
          }}
        >
          <span class="slabel">URL</span>
          <div class="sctrl">
            <input type="url" placeholder="https://…" value={url()} onInput={(e) => setUrl(e.currentTarget.value)} />
            <button type="submit">{t('settings.bgSetUrl')}</button>
          </div>
        </form>
        <div class="srow">
          <span class="slabel">{t('settings.bgPosition')}</span>
          <select value={s().position} onChange={(e) => void updateBgSettings({ position: e.currentTarget.value })}>
            <For each={positionOptions()}>{(p) => <option value={p}>{POSITION_KEYS[p] ? t(POSITION_KEYS[p]) : p}</option>}</For>
          </select>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.bgSize')}</span>
          <select value={s().size} onChange={(e) => void updateBgSettings({ size: e.currentTarget.value as BgSize })}>
            <For each={BG_SIZES}>{(v) => <option value={v}>{t(SIZE_KEYS[v])}</option>}</For>
          </select>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.bgRepeat')}</span>
          <select value={s().repeat} onChange={(e) => void updateBgSettings({ repeat: e.currentTarget.value as BgRepeat })}>
            <For each={BG_REPEATS}>{(v) => <option value={v}>{t(REPEAT_KEYS[v])}</option>}</For>
          </select>
        </div>
        <p class="hint">{t('settings.bgHint')}</p>
      </section>

      {/* ---- 文字 ---- */}
      <section>
        <div class="sec-head">
          <h3>{t('settings.text')}</h3>
          <button class="link-btn" onClick={() => void resetFont().then(() => setCustomOpen(false))}>
            {t('settings.textReset')}
          </button>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.font')}</span>
          <select
            value={isPreset() ? fontState.family : CUSTOM}
            onChange={(e) => {
              const v = e.currentTarget.value;
              if (v === CUSTOM) setCustomOpen(true);
              else {
                setCustomOpen(false);
                void updateFont({ family: v });
              }
            }}
          >
            <option value="">{t('settings.fontAuto')}</option>
            <For each={FONT_PRESETS}>{(p) => <option value={p.value}>{t(p.key)}</option>}</For>
            <option value={CUSTOM}>{t('settings.fontCustom')}</option>
          </select>
        </div>
        <Show when={customOpen() || !isPreset()}>
          <form
            class="srow"
            onSubmit={(e) => {
              e.preventDefault();
              const v = customFamily().trim();
              if (v) void updateFont({ family: v });
            }}
          >
            <span class="slabel" />
            <div class="sctrl">
              <input
                type="text"
                placeholder="'Segoe UI', sans-serif"
                value={customFamily()}
                onInput={(e) => setCustomFamily(e.currentTarget.value)}
              />
              <button type="submit">{t('common.apply')}</button>
            </div>
          </form>
        </Show>
        <div class="srow">
          <span class="slabel">{t('settings.textSize')}</span>
          <div class="sctrl">
            <label class="inline">
              {t('settings.sizePanel')}
              <select value={fontState.panelSize} onChange={(e) => void updateFont({ panelSize: Number(e.currentTarget.value) })}>
                <For each={FONT_SIZES}>{(v) => <option value={v}>{v}px</option>}</For>
              </select>
            </label>
            <label class="inline">
              {t('settings.sizeBar')}
              <select value={fontState.barSize} onChange={(e) => void updateFont({ barSize: Number(e.currentTarget.value) })}>
                <For each={FONT_SIZES}>{(v) => <option value={v}>{v}px</option>}</For>
              </select>
            </label>
          </div>
        </div>
      </section>
    </>
  );
}

/** 表示タブ：今日のロゴ・検索バー・お気に入り */
function ViewSettings() {
  const sr = () => ntpState.search;
  const fv = () => ntpState.fav;
  const nums = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  return (
    <>
      <section>
        <div class="sec-head">
          <h3>{t('settings.logo')}</h3>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.show')}</span>
          <label class="inline">
            <input type="checkbox" checked={ntpState.logo.show} onChange={(e) => updateLogo({ show: e.currentTarget.checked })} />
            {t('settings.logoShow')}
          </label>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.logoFallback')}</span>
          <select
            value={ntpState.logo.fallback}
            onChange={(e) => updateLogo({ fallback: e.currentTarget.value as 'google' | 'none' })}
          >
            <option value="google">{t('settings.logoGoogle')}</option>
            <option value="none">{t('settings.logoNone')}</option>
          </select>
        </div>
      </section>
      <section>
        <div class="sec-head">
          <h3>{t('settings.corner')}</h3>
          <button
            class="link-btn"
            onClick={() => {
              if (confirm(t('settings.cornerResetConfirm'))) resetCorner();
            }}
          >
            {t('settings.cornerReset')}
          </button>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.show')}</span>
          <label class="inline">
            <input type="checkbox" checked={ntpState.corner.show} onChange={(e) => updateCornerSettings({ show: e.currentTarget.checked })} />
            {t('settings.cornerShow')}
          </label>
        </div>
      </section>
      <section>
        <div class="sec-head">
          <h3>{t('settings.search')}</h3>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.show')}</span>
          <label class="inline">
            <input type="checkbox" checked={sr().show} onChange={(e) => updateSearch({ show: e.currentTarget.checked })} />
            {t('settings.searchShow')}
          </label>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.position')}</span>
          <select value={sr().position} onChange={(e) => updateSearch({ position: e.currentTarget.value as 'center' | 'top' })}>
            <option value="top">{t('settings.posTop')}</option>
            <option value="center">{t('settings.posCenter')}</option>
          </select>
        </div>
      </section>
      <section>
        <div class="sec-head">
          <h3>{t('settings.fav')}</h3>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.show')}</span>
          <label class="inline">
            <input type="checkbox" checked={fv().show} onChange={(e) => updateFavSettings({ show: e.currentTarget.checked })} />
            {t('settings.favShow')}
          </label>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.favSource')}</span>
          <select
            value={fv().source}
            onChange={(e) => {
              const v = e.currentTarget.value as 'top' | 'mine';
              updateFavSettings({ source: v });
              if (v === 'top') void loadTopSites();
            }}
          >
            <option value="top">{t('settings.favTop')}</option>
            <option value="mine">{t('settings.favMine')}</option>
          </select>
        </div>
        <div class="srow">
          <span class="slabel">{t('settings.favCount')}</span>
          <div class="sctrl">
            <label class="inline">
              {t('settings.favMax')}
              <select value={fv().max} onChange={(e) => updateFavSettings({ max: Number(e.currentTarget.value) })}>
                <For each={nums(1, 30)}>{(n) => <option value={n}>{n}</option>}</For>
              </select>
            </label>
            <label class="inline">
              {t('settings.favCols')}
              <select value={fv().cols} onChange={(e) => updateFavSettings({ cols: Number(e.currentTarget.value) })}>
                <For each={nums(1, 10)}>{(n) => <option value={n}>{n}</option>}</For>
              </select>
            </label>
          </div>
        </div>
        <Show when={fv().source === 'mine'}>
          <div class="srow">
            <span class="slabel" />
            <div class="sctrl">
              <button
                title={t('settings.favCopyTip', { max: fv().max })}
                onClick={() =>
                  void copyFromTopSites(fv().max).then((n) => toast(n ? t('settings.favCopied', { n }) : t('settings.favCopyNone')))
                }
              >
                {t('settings.favCopy')}
              </button>
            </div>
          </div>
        </Show>
        <Show when={fv().source === 'top'}>
          <div class="srow">
            <span class="slabel" />
            <div class="sctrl">
              <button disabled={favState.hidden.length === 0} onClick={unhideAll}>
                {t('settings.favUnhide', { n: favState.hidden.length })}
              </button>
            </div>
          </div>
        </Show>
        <p class="hint">{t('settings.favSyncHint')}</p>
      </section>
    </>
  );
}

/** Chrome 本来の新しいタブ（拡張で上書きしていても、直接開けば表示される） */
const CHROME_NTP = 'chrome://new-tab-page/';

/** データタブ：全データの書き出し / 読み込み */
function DataSettings() {
  let importInput!: HTMLInputElement;
  const [dropping, setDropping] = createSignal(false);
  const doImport = (f: File) => void run(() => importBackupFile(f), undefined, (m) => toast(t('import.failed', { msg: m })));
  const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  // 書き出したファイルをこのセクションに落としても読み込める（ページ全体のドロップ処理には渡さない）
  return (
    <section
      onDragOver={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
        setDropping(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        setDropping(false);
        const f = e.dataTransfer?.files[0];
        if (f) doImport(f);
      }}
    >
      <div class="sec-head">
        <h3>{t('settings.data')}</h3>
      </div>
      <div class="srow">
        <span class="slabel">{t('settings.backup')}</span>
        <div class="sctrl">
          <button onClick={() => void run(downloadBackup)}>{t('settings.export')}</button>
          <button onClick={() => importInput.click()}>{t('settings.import')}</button>
        </div>
      </div>
      <p class="hint">{t('settings.dataHint')}</p>
      {/* セクションのどこに落としてもよいが、落とし先として目に見える枠を出す（クリックでもファイルを選べる） */}
      <button type="button" class="drop-zone" classList={{ on: dropping() }} onClick={() => importInput.click()}>
        {t('settings.importDrop')}
      </button>
      <input
        ref={importInput}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (f) doImport(f);
        }}
      />
    </section>
  );
}

/** 操作タブ：気づきにくい操作の一覧（種類ごと） */
const HELP_SECTIONS = [
  { title: 'help.cat.general', items: ['undo', 'esc', 'dwell'] },
  { title: 'help.cat.panel', items: ['rangeSel', 'resize'] },
  { title: 'help.cat.search', items: ['searchWindow', 'search'] },
] as const;
const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

const REPO_URL = 'https://github.com/mujurin1/ideal-bookmark-bar';

/** 情報タブ：バージョンと、ソースの公開先（README の md を直接開く。日本語なら日本語版） */
function AboutSettings() {
  const version = isExtension() ? chrome.runtime.getManifest().version : 'dev';
  const readme = () => (`${REPO_URL}/blob/main/${currentLang() === 'ja' ? 'README.ja.md' : 'README.md'}`);
  return (
    <section>
      <div class="sec-head">
        <h3>{t('about.appName')}</h3>
      </div>
      <p class="about-text">{t('about.version', { v: version })}</p>
      <div class="sec-head">
        <h3>{t('about.forkTitle')}</h3>
      </div>
      <p class="about-text">{t('about.fork')}</p>
      <p class="about-text">
        <a href={readme()} target="_blank" rel="noopener">
          {t('about.github')} ↗
        </a>
      </p>
    </section>
  );
}

function HelpSettings() {
  return (
    <For each={HELP_SECTIONS}>
      {(sec) => (
        <section>
          <div class="sec-head">
            <h3>{t(sec.title)}</h3>
          </div>
          <dl class="help-list">
            <For each={sec.items}>
              {(k) => (
                <>
                  <dt>{t(`help.${k}.key`, { mod: MOD })}</dt>
                  <dd>{t(`help.${k}`, { mod: MOD })}</dd>
                </>
              )}
            </For>
          </dl>
        </section>
      )}
    </For>
  );
}
