// お気に入りのタイルの右クリックメニューと、追加 / 編集ポップオーバー
import { createSignal, Show } from 'solid-js';
import { t } from '../i18n';
import { isExtension, isSpecialUrl, openSpecialUrl } from '../lib/chromeApi';
import { addFav, favState, hideSite, removeFav, updateFav } from '../lib/favorites';
import { closePopovers, setUi, type CtxMenu } from '../lib/ui';
import {
  addCornerGroup,
  addCornerLink,
  cornerState,
  editCornerLink,
  moveCornerOutOfGroup,
  removeCornerItem,
  setCornerDisplay,
  ungroupCornerGroup,
  type CornerLoc,
} from '../lib/corner';
import { CORNER_DISPLAYS, findCorner, type CornerDisplay } from '../lib/cornerPure';
import { For } from 'solid-js';
import type { MessageKey } from '../i18n';
import { Floating } from './Floating';

function openInNewTab(url: string) {
  if (isSpecialUrl(url) || !isExtension()) openSpecialUrl(url, true);
  else void chrome.tabs.create({ url, active: false });
}

export function FavMenu(props: { menu: CtxMenu }) {
  const m = props.menu;
  const url = m.url ?? '';
  const run = (fn: () => void) => () => {
    fn();
    closePopovers();
  };
  return (
    <Floating x={m.x} y={m.y} class="ctx-menu">
      <Show
        when={m.kind === 'fav'}
        fallback={
          <>
            <button class="ctx-item" onClick={run(() => hideSite(url))}>
              <span class="check" />
              {t('fav.hide')}
            </button>
            <button
              class="ctx-item"
              onClick={run(() => addFav(favState.top.find((s) => s.url === url)?.title ?? '', url))}
            >
              <span class="check" />
              {t('fav.addToMine')}
            </button>
          </>
        }
      >
        <button class="ctx-item" onClick={() => setUi({ ctxMenu: null, favEditor: { x: m.x, y: m.y, id: m.id } })}>
          <span class="check" />
          {t('fav.edit')}
        </button>
        <button class="ctx-item" onClick={run(() => removeFav(m.id))}>
          <span class="check" />
          {t('fav.remove')}
        </button>
      </Show>
      <div class="ctx-sep" />
      <button class="ctx-item" onClick={run(() => openInNewTab(url))}>
        <span class="check" />
        {t('ctx.openNewTab')}
      </button>
    </Floating>
  );
}

export function FavEditor(props: {
  x: number;
  y: number;
  id?: string;
  /** corner = 右上のリンク置き場のリンク */
  target?: 'fav' | 'corner';
  loc?: CornerLoc;
}) {
  const isCorner = props.target === 'corner';
  const found = isCorner && props.id ? findCorner(cornerState.items, props.id)?.item : undefined;
  const cur = isCorner ? (found?.kind === 'link' ? found : undefined) : props.id ? favState.items.find((x) => x.id === props.id) : undefined;
  const [title, setTitle] = createSignal(cur?.title ?? '');
  const [url, setUrl] = createSignal(cur?.url ?? '');
  const [error, setError] = createSignal('');
  const submit = (e: Event) => {
    e.preventDefault();
    const ok = isCorner
      ? props.id
        ? editCornerLink(props.id, title(), url())
        : addCornerLink(title(), url(), props.loc ?? { group: null, index: Number.MAX_SAFE_INTEGER })
      : props.id
        ? updateFav(props.id, title(), url())
        : addFav(title(), url());
    if (!ok) {
      setError(t('fav.badUrl'));
      return;
    }
    closePopovers();
  };
  return (
    <Floating x={props.x + 8} y={props.y + 8} class="popover fav-editor">
      <form onSubmit={submit}>
        <div class="pop-title">
          {isCorner ? (props.id ? t('corner.editTitle') : t('corner.addTitle')) : props.id ? t('fav.editTitle') : t('fav.addTitle')}
        </div>
        <label class="field">
          <span>{t('fav.name')}</span>
          <input type="text" placeholder={t('fav.namePlaceholder')} value={title()} onInput={(e) => setTitle(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>{t('fav.url')}</span>
          <input
            type="text"
            placeholder="example.com"
            value={url()}
            ref={(el) => queueMicrotask(() => (props.id ? el.select() : el.focus()))}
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
            {props.id ? t('common.save') : t('common.add')}
          </button>
        </div>
      </form>
    </Floating>
  );
}

const DISPLAY_KEYS: Record<CornerDisplay, MessageKey> = { text: 'corner.display.text', icon: 'corner.display.icon', both: 'corner.display.both' };

/** 右上のリンク置き場の右クリックメニュー */
export function CornerMenu(props: { menu: CtxMenu }) {
  const m = props.menu;
  const found = () => (m.kind === 'corner' ? findCorner(cornerState.items, m.id) : null);
  const run = (fn: () => void) => () => {
    fn();
    closePopovers();
  };
  return (
    <Floating x={m.x} y={m.y} class="ctx-menu">
      <Show
        when={found()}
        fallback={
          <>
            <button
              class="ctx-item"
              onClick={() => setUi({ ctxMenu: null, favEditor: { x: m.x, y: m.y, target: 'corner', loc: m.cornerLoc } })}
            >
              <span class="check" />
              {t('corner.addLink')}
            </button>
            <Show when={!m.cornerLoc?.group}>
              <button class="ctx-item" onClick={run(() => addCornerGroup(m.cornerLoc))}>
                <span class="check" />
                {t('corner.addGroup')}
              </button>
            </Show>
          </>
        }
      >
        {(f) => (
          <>
          <Show
            when={f().item.kind === 'link' ? f().item : null}
            fallback={
              <>
                <button class="ctx-item" onClick={() => setUi({ ctxMenu: null, cornerRenaming: m.id })}>
                  <span class="check" />
                  {t('ctx.rename')}
                </button>
                <button class="ctx-item" onClick={run(() => ungroupCornerGroup(m.id))}>
                  <span class="check" />
                  {t('corner.ungroup')}
                </button>
                <button class="ctx-item" onClick={run(() => removeCornerItem(m.id))}>
                  <span class="check" />
                  {t('corner.deleteGroup')}
                </button>
              </>
            }
          >
            {(link) => (
              <>
                <Show when={f().loc.group === null}>
                  {/* 表示の切り替え（押してもメニューは閉じない） */}
                  <div class="ctx-modes" role="group">
                    <For each={CORNER_DISPLAYS}>
                      {(d) => (
                        <button
                          classList={{ on: (link() as { display: CornerDisplay }).display === d }}
                          onClick={() => setCornerDisplay(m.id, d)}
                        >
                          {t(DISPLAY_KEYS[d])}
                        </button>
                      )}
                    </For>
                  </div>
                  <div class="ctx-sep" />
                </Show>
                <button class="ctx-item" onClick={() => setUi({ ctxMenu: null, cornerRenaming: m.id })}>
                  <span class="check" />
                  {t('ctx.rename')}
                </button>
                <button
                  class="ctx-item"
                  onClick={() => setUi({ ctxMenu: null, favEditor: { x: m.x, y: m.y, id: m.id, target: 'corner' } })}
                >
                  <span class="check" />
                  {t('corner.editUrl')}
                </button>
                <Show when={f().loc.group !== null}>
                  <button class="ctx-item" onClick={run(() => moveCornerOutOfGroup(m.id))}>
                    <span class="check" />
                    {t('corner.outOfGroup')}
                  </button>
                </Show>
                <button class="ctx-item" onClick={run(() => removeCornerItem(m.id))}>
                  <span class="check" />
                  {t('common.remove')}
                </button>
                <div class="ctx-sep" />
                <button class="ctx-item" onClick={run(() => openInNewTab(m.url ?? ''))}>
                  <span class="check" />
                  {t('ctx.openNewTab')}
                </button>
              </>
            )}
          </Show>
          {/* 余白を狙わなくても追加できるよう、項目のメニューにも「追加」を出す（この項目のすぐ後ろに入る） */}
          <div class="ctx-sep" />
          <button
            class="ctx-item"
            onClick={() =>
              setUi({
                ctxMenu: null,
                favEditor: { x: m.x, y: m.y, target: 'corner', loc: { group: f().loc.group, index: f().loc.index + 1 } },
              })
            }
          >
            <span class="check" />
            {t('corner.addLink')}
          </button>
          <Show when={f().loc.group === null}>
            <button class="ctx-item" onClick={run(() => addCornerGroup({ group: null, index: f().loc.index + 1 }))}>
              <span class="check" />
              {t('corner.addGroup')}
            </button>
          </Show>
          </>
        )}
      </Show>
    </Floating>
  );
}
