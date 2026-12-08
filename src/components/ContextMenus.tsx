// 右クリックメニュー（表示の切り替え・背景色・区切り・名前 / URL の変更・削除・ページ / フォルダの追加など）と、
// ブロックの設定・URL の変更・ページの追加のポップオーバー
import { createSignal, For, Show } from 'solid-js';
import { t, type MessageKey } from '../i18n';
import { BAR_ID, bm, isFolder } from '../lib/bookmarks';
import { canOpenIncognito, openBookmarkManager, openIncognito } from '../lib/chromeApi';
import {
  createBookmarkAt,
  DECOR_COLORS,
  layoutState,
  mergeBlockIn,
  removeBookmarks,
  setBlockModeIn,
  setDecor,
  setRangeModeIn,
  splitHere,
  updateBlock,
  type BlockMode,
  type DecorColor,
} from '../lib/layout';
import { addPosition, blockOf, effectiveColumns, mergeTargets, rangeBlockMode } from '../lib/ops';
import { BLOCK_MODES } from '../lib/repair';
import { closePopovers, openMenu, OVERFLOW_ID, rectOf, setUi, toast, ui, type CtxMenu } from '../lib/ui';
import { modeLabel } from './Block';
import { Floating } from './Floating';
import { CornerMenu, FavEditor, FavMenu } from './FavMenus';
import { addOps, record } from '../lib/history';
import { bookmarkUrl, newPageInput } from '../lib/favPure';
import { barOverflowIds } from './BookmarkBar';

export function ContextMenus() {
  return (
    <>
      <Show when={ui.ctxMenu} keyed>
        {(c) =>
          c.kind === 'fav' || c.kind === 'top' ? (
            <FavMenu menu={c} />
          ) : c.kind === 'corner' || c.kind === 'cornerBlank' ? (
            <CornerMenu menu={c} />
          ) : (
            <ItemMenu menu={c} />
          )
        }
      </Show>
      <Show when={ui.favEditor} keyed>
        {(f) => <FavEditor x={f.x} y={f.y} id={f.id} target={f.target} loc={f.loc} />}
      </Show>
      <Show when={ui.blockEditor && !ui.blockEditor.titleOnly ? ui.blockEditor : null} keyed>
        {(b) => <BlockEditor x={b.x} y={b.y} folderId={b.folderId} first={b.first} />}
      </Show>
      <Show when={ui.urlEditor} keyed>
        {(u) => <UrlEditor x={u.x} y={u.y} id={u.id} />}
      </Show>
      <Show when={ui.pageEditor} keyed>
        {(p) => <PageEditor x={p.x} y={p.y} folderId={p.folderId} after={p.after} />}
      </Show>
    </>
  );
}

const MENU_MODES = BLOCK_MODES;

const colorLabel = (c: DecorColor) => t(`color.${c}` as MessageKey);

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** 項目（範囲なら範囲内の全項目）を削除する。範囲の選択中に Delete キーでも呼ぶ */
export function deleteItems(folderId: string, ids: readonly string[]) {
  closePopovers();
  removeBookmarks(folderId, ids).catch((e: unknown) => toast(t('delete.failed', { msg: errMsg(e) })));
}

/** 最上位のフォルダ（バー・その他のブックマークなど）の親 */
const ROOT_ID = '0';

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/**
 * 作った項目を見える状態にする。バーの末尾に作って » メニューに入ったら » メニューを開き、
 * パネルの中ならスクロールして見せる
 */
async function reveal(id: string, folderId: string) {
  await frame();
  await frame(); // バーの入りきる個数の計算（requestAnimationFrame）を待つ
  if (folderId === BAR_ID && barOverflowIds().includes(id) && ui.menus[0]?.id !== OVERFLOW_ID) {
    const chevron = document.querySelector('.bar-chevron');
    if (chevron) openMenu(0, OVERFLOW_ID, rectOf(chevron));
    await frame();
  }
  document.querySelector(`.popup .item-wrap[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
}

/**
 * ページ（url あり）/ フォルダを作る。after を右クリックしたならそのすぐ後ろ（同じブロック）、無ければ folderId の末尾。
 * 作った ID を返す（失敗したら通知して null）
 */
async function addBookmark(target: { folderId: string; after?: string }, title: string, url?: string): Promise<string | null> {
  const pos = addPosition({
    folderId: target.folderId,
    children: bm.nodes[target.folderId]?.children ?? [],
    after: target.after,
    rootId: ROOT_ID,
    fallbackFolderId: BAR_ID,
  });
  try {
    const id = await createBookmarkAt({
      folderId: pos.folderId,
      children: [...(bm.nodes[pos.folderId]?.children ?? [])],
      index: pos.index,
      blockAnchor: null,
      title,
      url,
      label: url === undefined ? 'label.folderAdd' : 'label.pageAdd',
    });
    await reveal(id, pos.folderId);
    return id;
  } catch (e) {
    toast(t('add.failed', { msg: errMsg(e) }));
    return null;
  }
}

/** 「新しいフォルダ」を作り、すぐに名前の変更を始める（Esc でもフォルダはその名前で残る） */
async function addFolder(target: { folderId: string; after?: string }) {
  closePopovers();
  const id = await addBookmark(target, t('bookmark.newFolder'));
  if (id) setUi('renaming', id);
}

function ItemMenu(props: { menu: CtxMenu }) {
  const m = props.menu;
  const node = () => bm.nodes[m.id];
  const children = () => bm.nodes[m.folderId]?.children ?? [];
  const breaks = () => layoutState.layout[m.folderId]?.breaks ?? [];
  const range = m.range;
  /** 対象の項目（範囲なら範囲内の全項目） */
  const targets = () => (range ? children().slice(range.from, range.to + 1) : [m.id]);
  const info = () => (m.kind === 'item' ? blockOf(children(), breaks(), m.id) : null);
  /** 選択表示する mode：単体はそのブロックの mode、範囲は全項目が同じブロックのときだけ */
  const currentMode = () => (range ? rangeBlockMode(children(), breaks(), range.from, range.to) : info()?.mode ?? null);
  /** 選択表示する背景色：全項目が同じ色のときだけ（undefined = なし で揃っている） */
  const currentBg = (): DecorColor | undefined | false => {
    const bgs = targets().map((id) => layoutState.decor[id]?.bg);
    return bgs.every((b) => b === bgs[0]) ? bgs[0] : false;
  };
  const setMode = (mode: BlockMode) => {
    if (range) setRangeModeIn(m.folderId, children(), range.from, range.to, mode);
    else setBlockModeIn(m.folderId, children(), m.id, mode);
  };
  const setBg = (bg: DecorColor | null) => record('label.bgColor', () => targets().forEach((id) => setDecor(id, bg)));
  const run = (fn: () => void) => () => {
    fn();
    closePopovers();
  };
  /** 追加する位置の基準（余白の右クリックなら無し = 末尾） */
  const addAfter = () => (m.kind === 'folder' ? undefined : m.id);

  return (
    <Floating x={m.x} y={m.y} class="ctx-menu">
      <Show when={range}>
        <div class="ctx-caption">{t('ctx.selected', { n: targets().length })}</div>
      </Show>
      <Show when={info()}>
        {(b) => (
          <>
            {/* 表示の切り替えは 1 行に横並び。単体はブロック全体、範囲は範囲だけを切り替える */}
            <div class="ctx-modes" role="group" aria-label={t('ctx.view')}>
              <For each={MENU_MODES}>
                {(mode) => (
                  <button classList={{ on: currentMode() === mode }} onClick={() => setMode(mode)}>
                    {modeLabel(mode)}
                  </button>
                )}
              </For>
            </div>
            <div class="ctx-sep" />
            {/* 背景色（押すと即反映、メニューは開いたまま）。左端は「なし」 */}
            <div class="ctx-swatches" role="group" aria-label={t('ctx.bgColor')}>
              <button
                class="ctx-swatch none"
                classList={{ on: currentBg() === undefined }}
                title={t('ctx.noBg')}
                onClick={() => setBg(null)}
              />
              <For each={DECOR_COLORS}>
                {(c) => (
                  <button
                    class="ctx-swatch"
                    classList={{ on: currentBg() === c }}
                    style={{ background: `var(--bg-${c})` }}
                    title={colorLabel(c)}
                    onClick={() => setBg(c)}
                  />
                )}
              </For>
            </div>
            <div class="ctx-sep" />
            <Show
              when={range}
              fallback={
                <button
                  class="ctx-item"
                  disabled={b().first}
                  onClick={run(() => splitHere(m.folderId, children(), m.id))}
                >
                  <span class="check" />
                  {t('ctx.splitHere')}
                </button>
              }
            >
              {(r) => (
                <button
                  class="ctx-item"
                  onClick={run(() => setRangeModeIn(m.folderId, children(), r().from, r().to, b().mode, false, 'label.makeGroup'))}
                >
                  <span class="check" />
                  {t('ctx.makeGroup')}
                </button>
              )}
            </Show>
            <button
              class="ctx-item"
              onClick={() =>
                setUi({
                  ctxMenu: null,
                  blockEditor: { x: m.x, y: m.y, folderId: m.folderId, first: b().items[0] },
                })
              }
            >
              <span class="check" />
              {t('ctx.editGroup')}
            </button>
            <div class="ctx-sep" />
          </>
        )}
      </Show>
      {/* シークレット ウィンドウで開く：ブックマークだけ。範囲・特殊 URL・ブックマークレットでは押せない */}
      <Show when={m.kind !== 'folder' && (range || node()?.url !== undefined)}>
        <button
          class="ctx-item"
          disabled={!!range || !canOpenIncognito(node()?.url)}
          onClick={run(() => {
            const url = node()?.url;
            if (canOpenIncognito(url)) openIncognito(url).catch((e: unknown) => toast(t('ctx.incognitoFailed', { msg: errMsg(e) })));
          })}
        >
          <span class="check" />
          {t('ctx.openIncognito')}
        </button>
        <div class="ctx-sep" />
      </Show>
      <Show when={m.kind !== 'folder' && node()}>
        <button class="ctx-item" disabled={!!range} onClick={() => setUi({ ctxMenu: null, renaming: m.id })}>
          <span class="check" />
          {t('ctx.rename')}
        </button>
      </Show>
      {/* URL の変更はブックマークだけ（範囲では選べない）。最上位のフォルダ（その他のブックマークなど）は削除できない */}
      <Show when={m.kind !== 'folder' && (range || node()?.url !== undefined)}>
        <button class="ctx-item" disabled={!!range} onClick={() => setUi({ ctxMenu: null, urlEditor: { x: m.x, y: m.y, id: m.id } })}>
          <span class="check" />
          {t('ctx.changeUrl')}
        </button>
      </Show>
      <Show when={m.kind !== 'folder' && node() && node()!.parentId !== '0'}>
        <button class="ctx-item" onClick={() => deleteItems(m.folderId, targets())}>
          <span class="check" />
          {t('ctx.delete')}
        </button>
      </Show>
      <Show when={m.kind !== 'folder'}>
        <div class="ctx-sep" />
      </Show>
      {/* 項目なら後ろ（同じブロック）、余白ならそのフォルダの末尾に作る。範囲メニューには出さない */}
      <Show when={!range}>
        <button
          class="ctx-item"
          onClick={() => setUi({ ctxMenu: null, pageEditor: { x: m.x, y: m.y, folderId: m.folderId, after: addAfter() } })}
        >
          <span class="check" />
          {t('ctx.addPage')}
        </button>
        <button class="ctx-item" onClick={() => void addFolder({ folderId: m.folderId, after: addAfter() })}>
          <span class="check" />
          {t('ctx.addFolder')}
        </button>
        <div class="ctx-sep" />
      </Show>
      <button
        class="ctx-item"
        onClick={run(() => openBookmarkManager(!range && m.kind !== 'folder' && isFolder(node()) ? m.id : m.folderId))}
      >
        <span class="check" />
        {t('ctx.openManager')}
      </button>
    </Floating>
  );
}

/** ブックマークの URL を変更するポップオーバー（Enter で確定、Esc で取り消し） */
function UrlEditor(props: { x: number; y: number; id: string }) {
  const initial = bm.nodes[props.id]?.url ?? '';
  const [url, setUrl] = createSignal(initial);
  const [error, setError] = createSignal('');
  const submit = (e: Event) => {
    e.preventDefault();
    // ブックマークレットは空白を含むことがあるので、そのまま使う
    const next = bookmarkUrl(url());
    if (!next) {
      setError(t('fav.badUrl'));
      return;
    }
    closePopovers();
    if (next === initial) return;
    const id = props.id;
    chrome.bookmarks
      .update(id, { url: next })
      .then((n) => record('label.changeUrl', () => addOps({ kind: 'url', id, from: initial, to: n.url ?? next })))
      .catch((err: unknown) => toast(t('changeUrl.failed', { msg: errMsg(err) })));
  };
  return (
    <Floating x={props.x + 8} y={props.y + 8} class="popover url-editor">
      <form onSubmit={submit}>
        <div class="pop-title">{t('changeUrl.title')}</div>
        <Show when={bm.nodes[props.id]?.title}>
          <div class="pop-sub">{bm.nodes[props.id]!.title}</div>
        </Show>
        <label class="field">
          <span>{t('fav.url')}</span>
          <input
            type="text"
            value={url()}
            spellcheck={false}
            ref={(el) => queueMicrotask(() => el.select())}
            onInput={(e) => {
              setUrl(e.currentTarget.value);
              setError('');
            }}
          />
        </label>
        <Show when={error()}>
          <p class="error">{error()}</p>
        </Show>
        <div class="pop-actions">
          <button type="button" onClick={closePopovers}>
            {t('common.cancel')}
          </button>
          <button type="submit" class="primary">
            {t('common.save')}
          </button>
        </div>
      </form>
    </Floating>
  );
}

/** 「ページを追加」のポップオーバー（名前と URL。Enter で作成、Esc で取り消し。名前が空ならホスト名） */
function PageEditor(props: { x: number; y: number; folderId: string; after?: string }) {
  const [title, setTitle] = createSignal('');
  const [url, setUrl] = createSignal('');
  const [error, setError] = createSignal('');
  const submit = (e: Event) => {
    e.preventDefault();
    const page = newPageInput(title(), url());
    if (!page) {
      setError(t('fav.badUrl'));
      return;
    }
    closePopovers();
    void addBookmark({ folderId: props.folderId, after: props.after }, page.title, page.url);
  };
  return (
    <Floating x={props.x + 8} y={props.y + 8} class="popover url-editor">
      <form onSubmit={submit}>
        <div class="pop-title">{t('addPage.title')}</div>
        <label class="field">
          <span>{t('fav.name')}</span>
          <input
            type="text"
            placeholder={t('fav.namePlaceholder')}
            value={title()}
            ref={(el) => queueMicrotask(() => el.focus())}
            onInput={(e) => setTitle(e.currentTarget.value)}
          />
        </label>
        <label class="field">
          <span>{t('fav.url')}</span>
          <input
            type="text"
            placeholder="example.com"
            value={url()}
            spellcheck={false}
            onInput={(e) => {
              setUrl(e.currentTarget.value);
              setError('');
            }}
          />
        </label>
        <Show when={error()}>
          <p class="error">{error()}</p>
        </Show>
        <div class="pop-actions">
          <button type="button" onClick={closePopovers}>
            {t('common.cancel')}
          </button>
          <button type="submit" class="primary">
            {t('common.add')}
          </button>
        </div>
      </form>
    </Floating>
  );
}

let editorSession = 0;

function BlockEditor(props: { x: number; y: number; folderId: string; first: string }) {
  const children = () => bm.nodes[props.folderId]?.children ?? [];
  const brk = () => layoutState.layout[props.folderId]?.breaks.find((b) => b.anchor === props.first);
  const mode = () => brk()?.mode ?? 'list';
  // ポップオーバーを開いてから閉じるまでの変更は、履歴 1 件にまとめる
  const session = `block-editor:${props.folderId}:${props.first}:${++editorSession}`;
  const update = (patch: Parameters<typeof updateBlock>[3]) => updateBlock(props.folderId, children(), props.first, patch, session);
  const targets = () => mergeTargets(children(), layoutState.layout[props.folderId]?.breaks ?? [], props.first);
  const merge = (dir: 'up' | 'down') => {
    mergeBlockIn(props.folderId, children(), props.first, dir);
    closePopovers(); // 結合するとこのブロックは無くなる
  };
  return (
    <Floating x={props.x + 8} y={props.y + 8} class="popover">
      <div class="pop-title">{t('group.title')}</div>
      <label class="field">
        <span>{t('group.heading')}</span>
        <input
          type="text"
          placeholder={t('common.none')}
          value={brk()?.title ?? ''}
          onInput={(e) => {
            const v = e.currentTarget.value;
            if (!v && !brk()) return;
            update({ title: v || undefined });
          }}
        />
      </label>
      <div class="field">
        <span>{t('group.view')}</span>
        <div class="seg">
          <For each={BLOCK_MODES}>
            {(m) => (
              <button classList={{ on: mode() === m }} onClick={() => update({ mode: m, columns: undefined })}>
                {modeLabel(m)}
              </button>
            )}
          </For>
        </div>
      </div>
      <Show when={mode() !== 'iconRow'}>
        <label class="field">
          <span>{t('group.columns')}</span>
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
            <small>{t('group.columnsAuto')}</small>
          </Show>
        </label>
      </Show>
      {/* 結合は「閉じる」の左に小さく置く */}
      <div class="pop-actions end">
        <div class="merge-btns">
          <button
            disabled={!targets().up}
            title={targets().up ? t('group.mergeUpTip', { mode: modeLabel(targets().up!) }) : t('group.noneAbove')}
            onClick={() => merge('up')}
          >
            {t('group.mergeUp')}
          </button>
          <button
            disabled={!targets().down}
            title={
              targets().down ? t('group.mergeDownTip', { mode: modeLabel(targets().down!) }) : t('group.noneBelow')
            }
            onClick={() => merge('down')}
          >
            {t('group.mergeDown')}
          </button>
        </div>
        <button onClick={closePopovers}>{t('common.close')}</button>
      </div>
    </Floating>
  );
}

