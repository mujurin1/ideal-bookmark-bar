// Chrome のブックマークバーの再現
import { createEffect, createSignal, For, on, onCleanup, onMount, Show } from 'solid-js';
import { t } from '../i18n';
import { BAR_ID, bm, isFolder, OTHER_ID } from '../lib/bookmarks';
import { startItemDrag, startItemPointer } from '../lib/drag';
import { closeAllMenus, OVERFLOW_ID, openMenu, rectOf, setUi, ui } from '../lib/ui';
import { Favicon } from './Favicon';
import { RenameInput } from './RenameInput';
import { ChevronDouble, FolderIcon } from './Icons';
import { handleLinkAuxClick, handleLinkClick, linkTooltip } from './linkHandlers';

const CHEVRON_W = 32;

// » メニューの中身（バーに入りきらなかった項目）。Flyout 側から参照する
const [overflowIds, setOverflowIds] = createSignal<string[]>([]);
export const barOverflowIds = overflowIds;
// バーに表示している項目数（» メニューの先頭がバーの何番目かの換算に使う）
const [visibleCount, setVisibleCount] = createSignal(0);
export const barVisibleCount = visibleCount;

// ホバーで切り替えた直後のクリックで閉じてしまわないようにするための時刻
let hoverOpenedAt = 0;

/** バーのフォルダをクリック：開閉 */
function toggleBarMenu(id: string, el: Element) {
  if (ui.menus[0]?.id === id) {
    if (performance.now() - hoverOpenedAt > 400) closeAllMenus();
  } else openMenu(0, id, rectOf(el));
}

/** メニューが開いている間は、他のバーフォルダにホバーで切り替え */
function hoverBarMenu(id: string, el: Element) {
  if (ui.drag) return; // ドラッグ中は「重ねて待つ」で開く
  if (ui.menus.length > 0 && ui.menus[0].id !== id) {
    openMenu(0, id, rectOf(el));
    hoverOpenedAt = performance.now();
  }
}

function BarItem(props: { id: string; measure?: boolean; index?: number }) {
  const n = () => bm.nodes[props.id];
  // バー直下の項目はドラッグで並べ替えられる（「その他のブックマーク」は位置固定）
  const movable = () => !props.measure && props.index !== undefined;
  const onPointerDown = (e: PointerEvent) => {
    if (movable()) startItemPointer(e, props.id);
  };
  const onDragStart = (e: DragEvent & { currentTarget: Element }) => {
    if (movable()) startItemDrag(e, props.id, BAR_ID);
    else e.preventDefault();
  };
  const dragClasses = () => ({
    'drop-into': !props.measure && ui.drag?.intoFolder === props.id,
    'drag-source': !props.measure && !!ui.drag?.ids.includes(props.id),
  });
  return (
    <Show when={n()}>
      {(node) => (
        <span
          class="bar-slot"
          data-bar-id={props.measure ? undefined : props.id}
          data-index={props.measure ? undefined : props.index}
          data-is-folder={isFolder(node()) ? '1' : undefined}
        >
        <Show
          when={props.measure || ui.renaming !== props.id}
          fallback={
            <span class="bar-item renaming">
              <Show when={isFolder(node())} fallback={<Favicon url={node().url!} size={16} />}>
                <FolderIcon />
              </Show>
              <RenameInput id={props.id} />
            </span>
          }
        >
        <Show
          when={isFolder(node())}
          fallback={
            <a
              class="bar-item"
              classList={dragClasses()}
              href={node().url}
              title={props.measure ? undefined : linkTooltip(node())}
              draggable={movable() ? undefined : false}
              onDragStart={onDragStart}
              tabIndex={props.measure ? -1 : undefined}
              onClick={(e) => {
                closeAllMenus();
                handleLinkClick(e, node().url!);
              }}
              onAuxClick={(e) => handleLinkAuxClick(e, node().url!)}
              onPointerDown={onPointerDown}
              onContextMenu={(e) => {
                e.preventDefault();
                setUi('ctxMenu', { x: e.clientX, y: e.clientY, kind: 'bar', id: props.id, folderId: node().parentId ?? BAR_ID });
              }}
            >
              <Favicon url={node().url!} size={16} />
              <Show when={node().title}>
                <span class="bar-label">{node().title}</span>
              </Show>
            </a>
          }
        >
          <button
            class="bar-item bar-folder"
            classList={{ open: !props.measure && ui.menus[0]?.id === props.id, ...dragClasses() }}
            tabIndex={props.measure ? -1 : undefined}
            draggable={movable()}
            onDragStart={onDragStart}
            onClick={(e) => toggleBarMenu(props.id, e.currentTarget)}
            onPointerDown={onPointerDown}
            onPointerEnter={(e) => hoverBarMenu(props.id, e.currentTarget)}
            onContextMenu={(e) => {
              e.preventDefault();
              setUi('ctxMenu', { x: e.clientX, y: e.clientY, kind: 'bar', id: props.id, folderId: node().parentId ?? BAR_ID });
            }}
          >
            <FolderIcon />
            <Show when={node().title}>
              <span class="bar-label">{node().title}</span>
            </Show>
          </button>
        </Show>
        </Show>
        </span>
      )}
    </Show>
  );
}

export function BookmarkBar() {
  const barIds = () => bm.nodes[BAR_ID]?.children ?? [];
  const otherVisible = () => (bm.nodes[OTHER_ID]?.children?.length ?? 0) > 0;
  const [count, setCount] = createSignal(Number.MAX_SAFE_INTEGER);
  let main!: HTMLDivElement;
  let measure!: HTMLDivElement;

  // 非表示の計測用行で各項目の幅を測り、入りきる個数を決める
  const recompute = () => {
    const avail = main.clientWidth;
    const widths = Array.from(measure.querySelectorAll('.bar-item')).map((c) => c.getBoundingClientRect().width);
    const total = widths.reduce((a, b) => a + b, 0);
    if (total <= avail) {
      setCount(widths.length);
      return;
    }
    let acc = 0;
    let n = 0;
    for (const w of widths) {
      if (acc + w > avail - CHEVRON_W) break;
      acc += w;
      n++;
    }
    setCount(n);
  };

  onMount(() => {
    const ro = new ResizeObserver(() => recompute());
    ro.observe(main);
    ro.observe(measure);
    onCleanup(() => ro.disconnect());
    recompute();
  });
  createEffect(on(() => barIds().join(','), () => requestAnimationFrame(recompute)));

  createEffect(() => {
    setOverflowIds(barIds().slice(count()));
    setVisibleCount(Math.min(count(), barIds().length));
  });
  const hasOverflow = () => count() < barIds().length;

  return (
    <nav
      class="bar"
      // 余白（項目以外）の右クリック：バーの末尾にページ / フォルダを追加するメニュー。項目は各自で処理済み
      onContextMenu={(e) => {
        if (e.defaultPrevented || (e.target as Element).closest('.bar-slot, .title-input')) return;
        e.preventDefault();
        setUi({ ctxMenu: { x: e.clientX, y: e.clientY, kind: 'folder', id: BAR_ID, folderId: BAR_ID }, blockEditor: null });
      }}
    >
      <div class="bar-main" ref={main}>
        <For each={barIds().slice(0, count())}>{(id, i) => <BarItem id={id} index={i()} />}</For>
        <Show when={bm.loaded && barIds().length === 0}>
          <span class="bar-empty">{t('bar.empty')}</span>
        </Show>
      </div>
      <Show when={hasOverflow()}>
        <button
          class="bar-item bar-chevron"
          classList={{ open: ui.menus[0]?.id === OVERFLOW_ID }}
          data-chevron="1"
          title={t('bar.overflow')}
          onClick={(e) => toggleBarMenu(OVERFLOW_ID, e.currentTarget)}
          onPointerEnter={(e) => hoverBarMenu(OVERFLOW_ID, e.currentTarget)}
        >
          <ChevronDouble />
        </button>
      </Show>
      <Show when={otherVisible()}>
        <div class="bar-sep" />
        <BarItem id={OTHER_ID} />
      </Show>
      <div class="bar-measure" ref={measure} aria-hidden="true">
        <For each={barIds()}>{(id) => <BarItem id={id} measure />}</For>
      </div>
    </nav>
  );
}

