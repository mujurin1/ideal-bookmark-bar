// 設定パネル（背景画像・テーマ取り込み・レイアウトデータのエクスポート/インポート）
import { createSignal, For, Show } from 'solid-js';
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
import { FONT_PRESETS, FONT_SIZES, fontState, resetFont, updateFont } from '../lib/font';
import { exportJson, importJson } from '../lib/layout';
import { setUi, toast } from '../lib/ui';

const CUSTOM = '__custom__';

const POSITION_LABELS: Record<string, string> = {
  center: '中央',
  top: '上',
  bottom: '下',
  left: '左',
  right: '右',
  'top left': '左上',
  'top right': '右上',
  'bottom left': '左下',
  'bottom right': '右下',
};
const SIZE_LABELS: Record<BgSize, string> = { cover: '画面を覆う (cover)', contain: '全体を表示 (contain)', auto: '原寸 (auto)' };
const REPEAT_LABELS: Record<BgRepeat, string> = {
  'no-repeat': '繰り返さない',
  repeat: '縦横に繰り返す',
  'repeat-x': '横に繰り返す',
  'repeat-y': '縦に繰り返す',
};

function errMsg(e: unknown): string {
  if (e instanceof DOMException && e.name === 'AbortError') return '';
  return e instanceof Error ? e.message : String(e);
}

export function Settings() {
  const s = () => bgState.settings;
  const [url, setUrl] = createSignal(bgState.settings.source === 'url' ? (bgState.settings.url ?? '') : '');
  const [themeMsg, setThemeMsg] = createSignal('');
  const isPreset = () => FONT_PRESETS.some((p) => p.value === fontState.family);
  const [customOpen, setCustomOpen] = createSignal(false);
  const [customFamily, setCustomFamily] = createSignal(isPreset() ? '' : fontState.family);
  let fileInput!: HTMLInputElement;
  let dirInput!: HTMLInputElement;
  let importInput!: HTMLInputElement;

  const run = async (fn: () => Promise<unknown>, ok?: string, onErr: (m: string) => void = toast) => {
    try {
      await fn();
      if (ok) toast(ok);
    } catch (e) {
      const m = errMsg(e);
      if (m) onErr(m);
    }
  };

  const positionOptions = () =>
    (BG_POSITIONS as readonly string[]).includes(s().position) ? [...BG_POSITIONS] : [...BG_POSITIONS, s().position];

  const doExport = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const a = document.createElement('a');
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    a.href = URL.createObjectURL(blob);
    a.download = `bookmarker-layout-${stamp}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const doImport = async (file: File) => {
    if (!confirm('現在のレイアウト（区切り・幅・強調）を、ファイルの内容で置き換えます。よろしいですか？')) return;
    try {
      const r = importJson(await file.text());
      toast(`インポートしました（フォルダ ${r.folders} 件 / 強調 ${r.decors} 件）`);
    } catch (e) {
      toast(`インポートに失敗しました: ${errMsg(e)}`);
    }
  };

  return (
    <aside class="settings">
      <header>
        <h2>設定</h2>
        <button class="icon-btn" title="閉じる" onClick={() => setUi('settingsOpen', false)}>
          ✕
        </button>
      </header>

      {/* ---- テーマ ---- */}
      <section>
        <div class="sec-head">
          <h3>テーマ</h3>
          <Show when={bgState.theme}>
            <button class="link-btn" onClick={() => run(clearTheme, 'テーマを解除しました')}>
              解除
            </button>
          </Show>
        </div>
        <div class="srow">
          <span class="slabel">現在</span>
          <span class="svalue">{bgState.theme ? bgState.theme.name : '（なし）'}</span>
        </div>
        <div class="srow">
          <span class="slabel">取り込む</span>
          <div class="sctrl">
            <button onClick={() => dirInput.click()}>フォルダを選択…</button>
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
                toast(`テーマ「${name}」を取り込みました`);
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
          <summary>テーマのフォルダの場所</summary>
          <p>テーマ拡張機能のフォルダ（manifest.json があるフォルダ、またはその 1 つ上）を選びます。通常は次の場所です。</p>
          <code>%LOCALAPPDATA%\Google\Chrome\User Data\Default\Extensions\&lt;ID&gt;\&lt;バージョン&gt;</code>
          <p>選ぶと「ファイルをアップロードしますか？」と確認されますが、どこにも送信されず拡張の中で読むだけです。</p>
        </details>
      </section>

      {/* ---- 背景画像 ---- */}
      <section>
        <div class="sec-head">
          <h3>背景画像</h3>
          <Show when={s().source !== 'none'}>
            <button class="link-btn" onClick={() => run(clearBgImage, '背景画像を削除しました')}>
              削除
            </button>
          </Show>
        </div>
        <div class="srow">
          <span class="slabel">画像</span>
          <div class="sctrl">
            <button onClick={() => fileInput.click()}>ファイルを選択…</button>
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
            if (f) void run(() => setBgImageBlob(f), '背景画像を設定しました');
          }}
        />
        <form
          class="srow"
          onSubmit={(e) => {
            e.preventDefault();
            if (url().trim()) void run(() => setBgImageUrl(url().trim()), '背景画像を設定しました');
          }}
        >
          <span class="slabel">URL</span>
          <div class="sctrl">
            <input type="url" placeholder="https://…" value={url()} onInput={(e) => setUrl(e.currentTarget.value)} />
            <button type="submit">設定</button>
          </div>
        </form>
        <div class="srow">
          <span class="slabel">位置</span>
          <select value={s().position} onChange={(e) => void updateBgSettings({ position: e.currentTarget.value })}>
            <For each={positionOptions()}>{(p) => <option value={p}>{POSITION_LABELS[p] ?? p}</option>}</For>
          </select>
        </div>
        <div class="srow">
          <span class="slabel">サイズ</span>
          <select value={s().size} onChange={(e) => void updateBgSettings({ size: e.currentTarget.value as BgSize })}>
            <For each={BG_SIZES}>{(v) => <option value={v}>{SIZE_LABELS[v]}</option>}</For>
          </select>
        </div>
        <div class="srow">
          <span class="slabel">繰り返し</span>
          <select value={s().repeat} onChange={(e) => void updateBgSettings({ repeat: e.currentTarget.value as BgRepeat })}>
            <For each={BG_REPEATS}>{(v) => <option value={v}>{REPEAT_LABELS[v]}</option>}</For>
          </select>
        </div>
        <p class="hint">画像をページにドラッグ＆ドロップ、または Ctrl+V で貼り付けても設定できます。</p>
      </section>

      {/* ---- 文字 ---- */}
      <section>
        <div class="sec-head">
          <h3>文字</h3>
          <button class="link-btn" onClick={() => void resetFont().then(() => setCustomOpen(false))}>
            既定に戻す
          </button>
        </div>
        <div class="srow">
          <span class="slabel">フォント</span>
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
            <For each={FONT_PRESETS}>{(p) => <option value={p.value}>{p.label}</option>}</For>
            <option value={CUSTOM}>自由入力…</option>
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
                placeholder="'Segoe UI', 'Yu Gothic UI', sans-serif"
                value={customFamily()}
                onInput={(e) => setCustomFamily(e.currentTarget.value)}
              />
              <button type="submit">適用</button>
            </div>
          </form>
        </Show>
        <div class="srow">
          <span class="slabel">サイズ</span>
          <div class="sctrl">
            <label class="inline">
              パネル
              <select value={fontState.panelSize} onChange={(e) => void updateFont({ panelSize: Number(e.currentTarget.value) })}>
                <For each={FONT_SIZES}>{(v) => <option value={v}>{v}px</option>}</For>
              </select>
            </label>
            <label class="inline">
              バー
              <select value={fontState.barSize} onChange={(e) => void updateFont({ barSize: Number(e.currentTarget.value) })}>
                <For each={FONT_SIZES}>{(v) => <option value={v}>{v}px</option>}</For>
              </select>
            </label>
          </div>
        </div>
      </section>

      {/* ---- レイアウトデータ ---- */}
      <section>
        <div class="sec-head">
          <h3>レイアウトデータ</h3>
        </div>
        <div class="srow">
          <span class="slabel">バックアップ</span>
          <div class="sctrl">
            <button onClick={doExport}>書き出し</button>
            <button onClick={() => importInput.click()}>読み込み…</button>
          </div>
        </div>
        <p class="hint">区切り・見出し・パネル幅・強調の設定です（ブックマーク自体は含みません）。</p>
        <input
          ref={importInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f) void doImport(f);
          }}
        />
      </section>
    </aside>
  );
}
