// お気に入りのタイルの右クリックメニューと、追加 / 編集ポップオーバー
import { createSignal, Show } from 'solid-js';
import { isExtension, isSpecialUrl, openSpecialUrl } from '../lib/chromeApi';
import { addFav, favState, hideSite, removeFav, updateFav } from '../lib/favorites';
import { closePopovers, setUi, type CtxMenu } from '../lib/ui';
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
              表示しない
            </button>
            <button
              class="ctx-item"
              onClick={run(() => addFav(favState.top.find((s) => s.url === url)?.title ?? '', url))}
            >
              <span class="check" />
              自分のお気に入りに追加
            </button>
          </>
        }
      >
        <button class="ctx-item" onClick={() => setUi({ ctxMenu: null, favEditor: { x: m.x, y: m.y, id: m.id } })}>
          <span class="check" />
          編集…
        </button>
        <button class="ctx-item" onClick={run(() => removeFav(m.id))}>
          <span class="check" />
          削除
        </button>
      </Show>
      <div class="ctx-sep" />
      <button class="ctx-item" onClick={run(() => openInNewTab(url))}>
        <span class="check" />
        新しいタブで開く
      </button>
    </Floating>
  );
}

export function FavEditor(props: { x: number; y: number; id?: string }) {
  const cur = props.id ? favState.items.find((x) => x.id === props.id) : undefined;
  const [title, setTitle] = createSignal(cur?.title ?? '');
  const [url, setUrl] = createSignal(cur?.url ?? '');
  const [error, setError] = createSignal('');
  const submit = (e: Event) => {
    e.preventDefault();
    const ok = props.id ? updateFav(props.id, title(), url()) : addFav(title(), url());
    if (!ok) {
      setError('URL を正しく入力してください');
      return;
    }
    closePopovers();
  };
  return (
    <Floating x={props.x + 8} y={props.y + 8} class="popover fav-editor">
      <form onSubmit={submit}>
        <div class="pop-title">{props.id ? 'お気に入りを編集' : 'お気に入りを追加'}</div>
        <label class="field">
          <span>名前</span>
          <input type="text" placeholder="（空なら URL のホスト名）" value={title()} onInput={(e) => setTitle(e.currentTarget.value)} />
        </label>
        <label class="field">
          <span>URL</span>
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
            キャンセル
          </button>
          <button type="submit" class="primary">
            {props.id ? '保存' : '追加'}
          </button>
        </div>
      </form>
    </Floating>
  );
}
