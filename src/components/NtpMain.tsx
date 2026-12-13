// 検索バーとお気に入り（タイル）
import { For, onCleanup, Show } from 'solid-js';
import { t } from '../i18n';
import { favState, moveFav, visibleTopSites, type FavItem } from '../lib/favorites';
import { doodleCache } from '../lib/doodle';
import { fitSize, GOOGLE_LOGO } from '../lib/doodlePure';
import { ntpState } from '../lib/ntp';
import type { OpenTarget } from '../lib/chromeApi';
import { startInternalDrag } from '../lib/dnd';
import { favDrag, favHover, favHoverEnd, favTileTarget, setFavDrag } from '../lib/favDrop';
import { linkDrop, linkLeave, linkOver } from '../lib/linkDrop';
import { clearSelection, closePopovers, setUi, toast, ui } from '../lib/ui';
import { Favicon } from './Favicon';
import { handleLinkAuxClick, handleLinkClick } from './linkHandlers';


/** Chrome の既定の検索エンジンで検索する（dev のモックでは Google を開く） */
function search(text: string, target: OpenTarget) {
  const q = text.trim();
  if (!q) return;
  if (typeof chrome !== 'undefined' && chrome.search?.query) {
    chrome.search
      .query({ text: q, disposition: target === 'window' ? 'NEW_WINDOW' : target === 'tab' ? 'NEW_TAB' : 'CURRENT_TAB' })
      .catch((err: unknown) => toast(t('search.failed', { msg: err instanceof Error ? err.message : String(err) })));
    return;
  }
  if (import.meta.env.DEV) {
    const url = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    window.open(url, target === 'current' ? '_self' : '_blank');
    return;
  }
  // 権限 "search" が有効になっていない（拡張の再読み込み前など）
  toast(t('search.unavailable'));
}

function SearchBox() {
  let input!: HTMLInputElement;
  return (
    <form
      class="search-box"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        search(input.value, 'current');
      }}
    >
      <svg class="search-icon" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="currentColor"
          d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"
        />
      </svg>
      <input
        ref={input}
        type="search"
        placeholder={t('search.placeholder')}
        aria-label={t('search.placeholder')}
        autocomplete="off"
        spellcheck={false}
        onKeyDown={(e) => {
          // Shift+Enter は新しいウィンドウ、Alt+Enter / Ctrl+Enter は新しいタブ（アドレスバーと同じ）
          if (e.key !== 'Enter' || e.isComposing) return;
          if (e.shiftKey) {
            e.preventDefault();
            search(input.value, 'window');
          } else if (e.altKey || e.ctrlKey || e.metaKey) {
            e.preventDefault();
            search(input.value, 'tab');
          }
        }}
      />
    </form>
  );
}

// ---- タイルのドラッグ ----

/**
 * タイルの dragstart。リンクとしてもドラッグされる（外へ・右上の置き場・バーやパネルへコピーできる）。
 * 自分で登録したタイル（id あり）は、それ以外の場所では一番近いタイルの前後へ並べ替える
 */
function startTileDrag(e: DragEvent & { currentTarget: Element }, tile: { id?: string; title: string; url: string }) {
  const link = { url: tile.url, title: tile.title };
  const scope = { corner: true, fav: false };
  let mode: 'link' | 'own' | null = null;
  let index: number | null = null;
  closePopovers();
  startInternalDrag(
    e,
    {
      over(x, y) {
        const eff = linkOver(x, y, scope);
        if (eff !== undefined) {
          mode = 'link';
          index = null;
          favHover(null, tile.id ?? null);
          return eff;
        }
        const t = tile.id ? favTileTarget(x, y) : null;
        mode = t ? 'own' : null;
        index = t?.index ?? null;
        favHover(t?.line ?? null, tile.id ?? null);
        return t ? 'move' : null;
      },
      drop() {
        if (mode === 'link') linkDrop(link, scope);
        else if (mode === 'own' && index !== null && tile.id) moveFav(tile.id, index);
      },
      leave() {
        linkLeave(scope);
        favHover(null, tile.id ?? null);
      },
      end() {
        linkLeave(scope);
        favHoverEnd();
      },
    },
    [link],
    { icon: e.currentTarget.querySelector('img.favicon'), title: tile.title || tile.url },
  );
  favHover(null, tile.id ?? null);
}

function Tile(props: { url: string; title: string; kind: 'fav' | 'top'; id?: string; index?: number }) {
  const targeted = () =>
    (ui.ctxMenu?.kind === props.kind && ui.ctxMenu.url === props.url && ui.ctxMenu.id === (props.id ?? props.url)) ||
    (!!props.id && ui.favEditor?.id === props.id);
  return (
    <a
      class="fav-tile"
      classList={{ 'ctx-target': targeted(), 'drag-source': !!props.id && favDrag()?.id === props.id }}
      href={props.url}
      title={`${props.title}\n${props.url}`}
      data-fav-index={props.index}
      onClick={(e) => handleLinkClick(e, props.url)}
      onAuxClick={(e) => handleLinkAuxClick(e, props.url)}
      onDragStart={(e) => startTileDrag(e, { id: props.id, title: props.title, url: props.url })}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        clearSelection();
        setUi({
          ctxMenu: { x: e.clientX, y: e.clientY, kind: props.kind, id: props.id ?? props.url, folderId: '', url: props.url },
          blockEditor: null,
          favEditor: null,
        });
      }}
    >
      <span class="fav-icon">
        <Favicon url={props.url} size={24} />
      </span>
      <span class="fav-title">{props.title}</span>
    </a>
  );
}

function Favorites() {
  const f = () => ntpState.fav;
  const mine = () => favState.items.slice(0, f().max);
  return (
    <div class="favorites" style={{ '--fav-cols': f().cols }}>
      <Show
        when={f().source === 'mine'}
        fallback={
          <Show when={visibleTopSites(f().max).length > 0} fallback={<p class="fav-empty">{t('fav.noTop')}</p>}>
            <For each={visibleTopSites(f().max)}>{(s) => <Tile url={s.url} title={s.title} kind="top" />}</For>
          </Show>
        }
      >
        <For each={mine()}>{(it: FavItem, i) => <Tile url={it.url} title={it.title} kind="fav" id={it.id} index={i()} />}</For>
        <Show when={favState.items.length < f().max}>
          <button
            class="fav-tile fav-add"
            title={t('fav.addTile')}
            onClick={(e) => setUi({ favEditor: { x: e.clientX, y: e.clientY }, ctxMenu: null, blockEditor: null })}
          >
            <span class="fav-icon">+</span>
            <span class="fav-title">{t('fav.addLabel')}</span>
          </button>
        </Show>
      </Show>
    </div>
  );
}

/** 今日の Google ロゴ（Doodle）。無い日は設定に従って Google のロゴか何も出さない */
function Logo() {
  const logo = () => {
    const c = doodleCache();
    if (!c) return null; // まだ取得できていない / オフラインでキャッシュも無い
    if (c.doodle) return { ...c.doodle, isDoodle: true };
    return ntpState.logo.fallback === 'google' ? { ...GOOGLE_LOGO, isDoodle: false } : null;
  };
  return (
    <Show when={logo()} keyed>
      {(l) => {
        // Chrome の NTP と同じく 390×156 に収め、16px の余白付きの枠に入れる（枠は 422×188）
        const size = fitSize(l.width, l.height, 390, 156);
        // 枠の高さ分の箱に入れて下端にそろえる（Chrome の NTP と同じく、Doodle の無い日も上に余白ができ、検索バーの位置が変わらない）
        return (
          <div class="ntp-logo-box">
            <a
              class="ntp-logo"
              classList={{ doodle: l.isDoodle }}
              href={l.href}
              title={l.alt}
              draggable={false}
              onClick={(e) => handleLinkClick(e, l.href)}
              onAuxClick={(e) => handleLinkAuxClick(e, l.href)}
            >
              <img src={l.image} alt={l.alt} width={size.width} height={size.height} draggable={false} />
            </a>
          </div>
        );
      }}
    </Show>
  );
}

export function NtpMain() {
  // ドラッグ中の線（不透明の単色。ClearType の条件の例外として許される線）
  onCleanup(() => setFavDrag(null));
  return (
    <Show when={ntpState.search.show || ntpState.fav.show || ntpState.logo.show}>
      <main class="ntp-main" classList={{ top: ntpState.search.position === 'top' }}>
        <Show when={ntpState.logo.show}>
          <Logo />
        </Show>
        <Show when={ntpState.search.show}>
          <SearchBox />
        </Show>
        <Show when={ntpState.fav.show}>
          <Favorites />
        </Show>
        <Show when={favDrag()?.line}>
          {(l) => <div class="drop-line" style={{ left: `${l().left}px`, top: `${l().top}px`, width: '2px', height: `${l().height}px` }} />}
        </Show>
      </main>
    </Show>
  );
}
