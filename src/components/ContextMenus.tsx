// 右クリックメニュー、ブロックの設定ポップオーバー、強調（色・太字・バッジ）ポップオーバー
import { For, Show } from 'solid-js';
import { bm, isFolder } from '../lib/bookmarks';
import { isBookmarklet, isExtension, isSpecialUrl, openBookmarkManager, openSpecialUrl } from '../lib/chromeApi';
import { layoutState, removeBreak, setDecor, setItemModeIn, splitHere, updateBlock } from '../lib/layout';
import { blockOf, effectiveColumns } from '../lib/ops';
import { BLOCK_MODES } from '../lib/repair';
import { closePopovers, setUi, ui, type CtxMenu } from '../lib/ui';
import { MODE_LABELS } from './Block';
import { Floating } from './Floating';

export function ContextMenus() {
  return (
    <>
      <Show when={ui.ctxMenu} keyed>
        {(c) => <ItemMenu menu={c} />}
      </Show>
      <Show when={ui.blockEditor && !ui.blockEditor.titleOnly ? ui.blockEditor : null} keyed>
        {(b) => <BlockEditor x={b.x} y={b.y} folderId={b.folderId} first={b.first} />}
      </Show>
      <Show when={ui.decorEditor} keyed>
        {(d) => <DecorEditor x={d.x} y={d.y} id={d.id} />}
      </Show>
    </>
  );
}

const MENU_MODES = BLOCK_MODES;

function openInNewTab(url: string) {
  if (isSpecialUrl(url) || !isExtension()) openSpecialUrl(url, true);
  else void chrome.tabs.create({ url, active: false });
}

function ItemMenu(props: { menu: CtxMenu }) {
  const m = props.menu;
  const node = () => bm.nodes[m.id];
  const children = () => bm.nodes[m.folderId]?.children ?? [];
  const breaks = () => layoutState.layout[m.folderId]?.breaks ?? [];
  const info = () => (m.kind === 'item' ? blockOf(children(), breaks(), m.id) : null);
  const run = (fn: () => void) => () => {
    fn();
    closePopovers();
  };

  return (
    <Floating x={m.x} y={m.y} class="ctx-menu">
      <Show when={info()}>
        {(b) => (
          <>
            <For each={MENU_MODES}>
              {(mode) => (
                <button
                  class="ctx-item"
                  classList={{ checked: b().mode === mode }}
                  onClick={run(() => setItemModeIn(m.folderId, children(), m.id, mode))}
                >
                  <span class="check">{b().mode === mode ? '✓' : ''}</span>
                  {MODE_LABELS[mode]}にする
                </button>
              )}
            </For>
            <button
              class="ctx-item"
              disabled={b().first}
              onClick={run(() => splitHere(m.folderId, children(), m.id))}
            >
              <span class="check" />
              ここで区切る
            </button>
            <button
              class="ctx-item"
              onClick={() =>
                setUi({
                  ctxMenu: null,
                  blockEditor: { x: m.x, y: m.y, folderId: m.folderId, first: b().items[0], titleOnly: true },
                })
              }
            >
              <span class="check" />
              {b().brk?.title ? '見出しを変更…' : 'このまとまりに見出しを付ける…'}
            </button>
            <button
              class="ctx-item"
              onClick={() => setUi({ ctxMenu: null, decorEditor: { x: m.x, y: m.y, id: m.id } })}
            >
              <span class="check" />
              強調…
            </button>
            <div class="ctx-sep" />
          </>
        )}
      </Show>
      <Show when={m.kind !== 'folder' && node()?.url}>
        {(url) => (
          <button class="ctx-item" disabled={isBookmarklet(url())} onClick={run(() => openInNewTab(url()))}>
            <span class="check" />
            新しいタブで開く
          </button>
        )}
      </Show>
      <button
        class="ctx-item"
        onClick={run(() => openBookmarkManager(m.kind !== 'folder' && isFolder(node()) ? m.id : m.folderId))}
      >
        <span class="check" />
        ブックマークマネージャで開く
      </button>
    </Floating>
  );
}

function BlockEditor(props: { x: number; y: number; folderId: string; first: string }) {
  const children = () => bm.nodes[props.folderId]?.children ?? [];
  const brk = () => layoutState.layout[props.folderId]?.breaks.find((b) => b.anchor === props.first);
  const mode = () => brk()?.mode ?? 'list';
  const update = (patch: Parameters<typeof updateBlock>[3]) => updateBlock(props.folderId, children(), props.first, patch);
  return (
    <Floating x={props.x + 8} y={props.y + 8} class="popover">
      <div class="pop-title">まとまりの設定</div>
      <label class="field">
        <span>見出し</span>
        <input
          type="text"
          placeholder="（なし）"
          value={brk()?.title ?? ''}
          onInput={(e) => {
            const v = e.currentTarget.value;
            if (!v && !brk()) return;
            update({ title: v || undefined });
          }}
        />
      </label>
      <div class="field">
        <span>表示</span>
        <div class="seg">
          <For each={BLOCK_MODES}>
            {(m) => (
              <button classList={{ on: mode() === m }} onClick={() => update({ mode: m, columns: undefined })}>
                {MODE_LABELS[m]}
              </button>
            )}
          </For>
        </div>
      </div>
      <Show when={mode() !== 'iconRow'}>
        <label class="field">
          <span>列数</span>
          <input
            type="number"
            min={mode() === 'grid' ? 0 : 1}
            max={12}
            value={effectiveColumns(brk())}
            onInput={(e) => {
              const v = e.currentTarget.valueAsNumber;
              if (Number.isFinite(v)) update({ columns: Math.max(0, Math.min(12, Math.round(v))) });
            }}
          />
          <Show when={mode() === 'grid'}>
            <small>0 = 幅に合わせて自動</small>
          </Show>
        </label>
      </Show>
      <div class="pop-actions">
        <button
          class="danger"
          disabled={!brk()}
          title="区切りを削除して上のまとまりに合流します"
          onClick={() => {
            removeBreak(props.folderId, props.first);
            closePopovers();
          }}
        >
          まとまりを解除
        </button>
        <button onClick={closePopovers}>閉じる</button>
      </div>
    </Floating>
  );
}

const SWATCHES = ['#d93025', '#e8710a', '#f9ab00', '#188038', '#1a73e8', '#9334e6', '#d01884', '#5f6368'];

function DecorEditor(props: { x: number; y: number; id: string }) {
  const d = () => layoutState.decor[props.id] ?? {};
  const node = () => bm.nodes[props.id];
  return (
    <Floating x={props.x + 4} y={props.y + 4} class="popover">
      <div class="pop-title">強調</div>
      <div class="pop-sub" title={node()?.title}>
        {node()?.title || node()?.url || ''}
      </div>
      <div class="field">
        <span>色</span>
        <div class="swatches">
          <button
            class="swatch none"
            classList={{ on: !d().color }}
            title="なし"
            onClick={() => setDecor(props.id, { color: undefined })}
          />
          <For each={SWATCHES}>
            {(c) => (
              <button
                class="swatch"
                classList={{ on: d().color === c }}
                style={{ background: c }}
                title={c}
                onClick={() => setDecor(props.id, { color: c })}
              />
            )}
          </For>
          <input
            type="color"
            title="任意の色"
            value={d().color && /^#[0-9a-f]{6}$/i.test(d().color!) ? d().color : '#1a73e8'}
            onInput={(e) => setDecor(props.id, { color: e.currentTarget.value })}
          />
        </div>
      </div>
      <label class="field inline">
        <input type="checkbox" checked={!!d().bold} onChange={(e) => setDecor(props.id, { bold: e.currentTarget.checked })} />
        <span>太字</span>
      </label>
      <label class="field">
        <span>バッジ</span>
        <input
          type="text"
          maxLength={12}
          placeholder="例: NEW / 本番"
          value={d().badge ?? ''}
          onInput={(e) => setDecor(props.id, { badge: e.currentTarget.value })}
        />
      </label>
      <div class="pop-actions">
        <button class="danger" onClick={() => setDecor(props.id, null)}>
          強調をクリア
        </button>
        <button onClick={() => setUi('decorEditor', null)}>閉じる</button>
      </div>
    </Floating>
  );
}
