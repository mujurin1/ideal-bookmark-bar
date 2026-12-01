// 検索バーとお気に入り（タイル）
import { createSignal, For, onCleanup, Show } from 'solid-js';
import { t } from '../i18n';
import { favState, moveFav, visibleTopSites, type FavItem } from '../lib/favorites';
import { doodleCache } from '../lib/doodle';
import { fitSize, GOOGLE_LOGO } from '../lib/doodlePure';
import { ntpState } from '../lib/ntp';
import { addCornerLink, type CornerLoc } from '../lib/corner';
import { cornerHover, cornerHoverEnd, cornerTargetAt } from '../lib/cornerDrop';
import { clearSelection, closePopovers, setUi, toast, ui } from '../lib/ui';
import { Favicon } from './Favicon';
import { handleLinkAuxClick, handleLinkClick } from './linkHandlers';

const THRESHOLD = 5;

/** Chrome の既定の検索エンジンで検索する（dev のモックでは Google を開く） */
function search(text: string, newTab: boolean) {
  const q = text.trim();
  if (!q) return;
  if (typeof chrome !== 'undefined' && chrome.search?.query) {
    chrome.search
      .query({ text: q, disposition: newTab ? 'NEW_TAB' : 'CURRENT_TAB' })
      .catch((err: unknown) => toast(t('search.failed', { msg: err instanceof Error ? err.message : String(err) })));
    return;
  }
  if (import.meta.env.DEV) {
    const url = `https://www.google.com/search?q=${encodeURIComponent(q)}`;
    window.open(url, newTab ? '_blank' : '_self');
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
        search(input.value, false);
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
          // Alt+Enter / Ctrl+Enter は新しいタブ
          if (e.key === 'Enter' && (e.altKey || e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            search(input.value, true);
          }
        }}
      />
    </form>
  );
}

// ---- タイルの並べ替え（自分で登録したリストだけ） ----
const [dragState, setDragState] = createSignal<{ id: string; line: { left: number; top: number; height: number } | null } | null>(null);

/** タイルのドラッグ。自分で登録したタイル（id あり）は並べ替え、どのタイルも右上の置き場にはコピーできる */
function startTileDrag(e: PointerEvent, tile: { id?: string; title: string; url: string }) {
  if (e.button !== 0) return;
  const id = tile.id ?? tile.url;
  const sx = e.clientX;
  const sy = e.clientY;
  let dragging = false;
  let index: number | null = null;
  let cornerLoc: CornerLoc | null = null;

  const target = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.fav-tile[data-fav-index]');
    const tiles = Array.from(document.querySelectorAll<HTMLElement>('.fav-tile[data-fav-index]'));
    const tile =
      el ??
      tiles.reduce<HTMLElement | null>((best, t) => {
        const r = t.getBoundingClientRect();
        const d = Math.hypot(r.left + r.width / 2 - x, r.top + r.height / 2 - y);
        const br = best?.getBoundingClientRect();
        return !best || d < Math.hypot(br!.left + br!.width / 2 - x, br!.top + br!.height / 2 - y) ? t : best;
      }, null);
    if (!tile) return null;
    const r = tile.getBoundingClientRect();
    const before = x < r.left + r.width / 2;
    return {
      index: Number(tile.dataset.favIndex) + (before ? 0 : 1),
      line: { left: Math.round((before ? r.left : r.right) - 1), top: Math.round(r.top + 6), height: Math.round(r.height - 12) },
    };
  };

  const move = (ev: PointerEvent) => {
    if (!dragging) {
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < THRESHOLD) return;
      dragging = true;
      closePopovers();
      document.documentElement.classList.add('dragging');
    }
    const ct = cornerTargetAt(ev.clientX, ev.clientY, 'link');
    if (ct !== undefined) {
      cornerHover(ct);
      cornerLoc = ct?.loc ?? null;
      index = null;
      setDragState({ id, line: null });
      return;
    }
    cornerHoverEnd();
    cornerLoc = null;
    const t = tile.id ? target(ev.clientX, ev.clientY) : null;
    index = t?.index ?? null;
    setDragState({ id, line: t?.line ?? null });
  };
  const finish = (commit: boolean) => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    window.removeEventListener('pointercancel', cancel, true);
    document.removeEventListener('keydown', key, true);
    document.documentElement.classList.remove('dragging');
    setDragState(null);
    cornerHoverEnd();
    if (commit && dragging && cornerLoc) addCornerLink(tile.title, tile.url, cornerLoc, 'icon');
    else if (commit && dragging && index !== null && tile.id) moveFav(tile.id, index);
  };
  const up = () => {
    if (dragging) {
      // ドラッグ後のクリック（リンクを開く）を無効にする
      const stop = (ev: Event) => {
        ev.preventDefault();
        ev.stopPropagation();
      };
      window.addEventListener('click', stop, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0);
    }
    finish(true);
  };
  const cancel = () => finish(false);
  const key = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && dragging) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
      finish(false);
    }
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', cancel, true);
  document.addEventListener('keydown', key, true);
}

function Tile(props: { url: string; title: string; kind: 'fav' | 'top'; id?: string; index?: number }) {
  const targeted = () =>
    (ui.ctxMenu?.kind === props.kind && ui.ctxMenu.url === props.url && ui.ctxMenu.id === (props.id ?? props.url)) ||
    (!!props.id && ui.favEditor?.id === props.id);
  return (
    <a
      class="fav-tile"
      classList={{ 'ctx-target': targeted(), 'drag-source': !!props.id && dragState()?.id === props.id }}
      href={props.url}
      title={`${props.title}\n${props.url}`}
      draggable={false}
      data-fav-index={props.index}
      onClick={(e) => handleLinkClick(e, props.url)}
      onAuxClick={(e) => handleLinkAuxClick(e, props.url)}
      onPointerDown={(e) => {
        startTileDrag(e, { id: props.id, title: props.title, url: props.url });
      }}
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
    <div class="favorites" style={{ 'grid-template-columns': `repeat(${f().cols}, var(--fav-tile-w))` }}>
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
        return (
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
        );
      }}
    </Show>
  );
}

export function NtpMain() {
  // ドラッグ中の線（不透明の単色。ClearType の条件の例外として許される線）
  onCleanup(() => setDragState(null));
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
        <Show when={dragState()?.line}>
          {(l) => <div class="drop-line" style={{ left: `${l().left}px`, top: `${l().top}px`, width: '2px', height: `${l().height}px` }} />}
        </Show>
      </main>
    </Show>
  );
}
