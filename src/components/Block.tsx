// パネル内のブロック（iconRow / list / grid）と項目
import { createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { t, type MessageKey } from '../i18n';
import { bm, isFolder } from '../lib/bookmarks';
import { startItemDrag, startItemPointer } from '../lib/drag';
import { startRightPointer } from '../lib/rangeSelect';
import { layoutState, updateBlock, type BlockMode } from '../lib/layout';
import type { BlockSpec } from '../lib/repair';
import {
  cancelHover,
  closeMenusFrom,
  closePopovers,
  inSelectedRange,
  isSelected,
  openMenu,
  openSelectionMenu,
  scheduleHover,
  setUi,
  submenuRectOf,
  ui,
} from '../lib/ui';
import { Favicon } from './Favicon';
import { RenameInput } from './RenameInput';
import { ChevronRight, FolderIcon } from './Icons';
import { handleLinkAuxClick, handleLinkClick, linkTooltip } from './linkHandlers';

const MODE_KEYS: Record<BlockMode, MessageKey> = { iconRow: 'mode.iconRow', list: 'mode.list', grid: 'mode.grid' };
export const modeLabel = (m: BlockMode) => t(MODE_KEYS[m]);

interface BlockProps {
  folderId: string;
  /** このブロックを含むメニューの階層（0 = バーから開いたパネル） */
  level: number;
  block: BlockSpec;
  /** フォルダ内でのこのブロック先頭の位置 */
  start: number;
  /** 並べ替え・区切り編集が可能か（» メニューでは不可） */
  editable: boolean;
  /** フォルダ直下の子の並び */
  siblings: readonly string[];
}

export function Block(props: BlockProps) {
  const brk = () => props.block.brk;
  const first = () => props.block.items[0];
  const mode = (): BlockMode => brk()?.mode ?? 'list';
  const cols = () => brk()?.columns ?? (mode() === 'list' ? 1 : 0);
  const editingTitle = () =>
    ui.blockEditor?.titleOnly && ui.blockEditor.folderId === props.folderId && ui.blockEditor.first === first();
  const targeted = () =>
    !ui.blockEditor?.titleOnly && ui.blockEditor?.folderId === props.folderId && ui.blockEditor.first === first();

  // 見出しクリックで折りたたむ。保存はしない（パネルを開き直すと展開に戻る）
  const [collapsed, setCollapsed] = createSignal(false);

  const bodyStyle = (): JSX.CSSProperties => {
    if (mode() === 'list') return cols() > 1 ? { 'column-count': cols() } : {};
    if (mode() === 'grid' && cols() > 0) return { 'grid-template-columns': `repeat(${cols()}, minmax(0, 1fr))` };
    return {};
  };

  const openEditor = (e: MouseEvent) => {
    if (!props.editable) return;
    e.preventDefault();
    e.stopPropagation();
    setUi({
      ctxMenu: null,
      blockEditor: { x: e.clientX, y: e.clientY, folderId: props.folderId, first: first() },
    });
  };

  return (
    <section
      class={`block block-${mode()}`}
      classList={{ 'ctx-target': targeted() }}
      data-first={first()}
      onContextMenu={openEditor}
    >
      <Show
        when={editingTitle()}
        fallback={
          <Show when={brk()?.title}>
            <div
              class="block-header"
              title={collapsed() ? t('block.expand') : t('block.collapse')}
              onClick={(e) => {
                e.stopPropagation();
                // このパネルより右に開いているフライアウトは閉じる
                cancelHover();
                closeMenusFrom(props.level + 1);
                setCollapsed((v) => !v);
              }}
            >
              <span class="block-title">{brk()!.title}</span>
              {/* 展開中は何も出さない。折りたたみ中だけ ▸ と件数を出す */}
              <Show when={collapsed()}>
                <span class="block-caret">
                  <ChevronRight size={14} />
                </span>
                <span class="block-count">{props.block.items.length}</span>
              </Show>
            </div>
          </Show>
        }
      >
        <div class="block-header">
          <TitleInput folderId={props.folderId} first={first()} siblings={props.siblings} initial={brk()?.title ?? ''} />
        </div>
      </Show>
      <div class="block-body" classList={{ collapsed: collapsed() && !editingTitle() }} style={bodyStyle()}>
        <For each={props.block.items}>
          {(id, i) => (
            <Item
              id={id}
              mode={mode()}
              level={props.level}
              folderId={props.folderId}
              index={props.start + i()}
              first={i() === 0}
              anchored={!!brk()}
              editable={props.editable}
            />
          )}
        </For>
      </div>
    </section>
  );
}

/** 見出しのインライン入力。Enter / フォーカス外れで確定、Esc で取り消し。空文字で見出しを削除 */
function TitleInput(props: { folderId: string; first: string; siblings: readonly string[]; initial: string }) {
  let input!: HTMLInputElement;
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const title = input.value.trim();
    const hasBreak = !!layoutState.layout[props.folderId]?.breaks.some((b) => b.anchor === props.first);
    if (title === props.initial) return;
    if (!title && !hasBreak) return; // デフォルトブロックに空の見出し → 何もしない
    updateBlock(props.folderId, props.siblings, props.first, { title: title || undefined });
  };
  onMount(() => {
    input.focus();
    input.select();
  });
  onCleanup(commit);
  return (
    <input
      ref={input}
      class="title-input"
      type="text"
      placeholder={t('block.titlePlaceholder')}
      value={props.initial}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
          closePopovers();
        } else if (e.key === 'Escape') {
          done = true; // 取り消し（App 側の Esc 処理で閉じる）
        }
      }}
      onBlur={() => {
        commit();
        if (ui.blockEditor?.titleOnly) closePopovers();
      }}
    />
  );
}

interface ItemProps {
  id: string;
  mode: BlockMode;
  level: number;
  folderId: string;
  index: number;
  /** ブロックの先頭か */
  first: boolean;
  /** このブロックに区切りがあるか（先頭のデフォルトブロックでないか） */
  anchored: boolean;
  editable: boolean;
}

function Item(props: ItemProps) {
  const n = () => bm.nodes[props.id];
  const decor = () => layoutState.decor[props.id];
  const folder = () => isFolder(n());
  const active = () => ui.menus[props.level + 1]?.id === props.id;
  const showLabel = () => props.mode !== 'iconRow';
  const label = () => n()?.title || n()?.url || '';
  const iconSize = () => (props.mode === 'grid' ? 24 : props.mode === 'iconRow' ? 20 : 16);

  const style = (): JSX.CSSProperties => {
    const d = decor();
    return d?.bg ? { '--item-bg': `var(--bg-${d.bg})` } : {};
  };

  const onEnter = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    if (ui.drag || ui.rangeSel) return;
    const el = e.currentTarget;
    if (folder()) scheduleHover(() => openMenu(props.level + 1, props.id, submenuRectOf(el)), 220);
    else scheduleHover(() => closeMenusFrom(props.level + 1), 300);
  };

  const openSingle = (x: number, y: number) =>
    setUi({
      ctxMenu: {
        x,
        y,
        kind: props.editable ? 'item' : 'bar',
        id: props.id,
        folderId: n()?.parentId ?? props.folderId,
      },
      blockEditor: null,
    });

  // マウスの右ボタンは rangeSelect 側で処理（その contextmenu はそちらで抑止される）。
  // ここに来るのはキーボードのメニューキーや、バー（» メニュー）の項目
  const onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openSingle(e.clientX, e.clientY);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button === 2) {
      // パネル内の項目だけ範囲選択できる（バー / » メニューの項目は対象外）
      // 選択中の項目なら、動かさずに離したとき選択全体の範囲メニューを開く
      if (props.editable)
        startRightPointer(e, props.folderId, props.index, (x, y) =>
          isSelected(props.id) ? openSelectionMenu(x, y, bm.nodes[props.folderId]?.children ?? []) : openSingle(x, y),
        );
      return;
    }
    startItemPointer(e, props.id);
  };

  const onDragStart = (e: DragEvent & { currentTarget: Element }) => startItemDrag(e, props.id, props.folderId);

  const classes = () => ({
    item: true,
    'item-folder': folder(),
    active: active(),
    'has-bg': !!decor()?.bg,
    'ctx-target':
      (ui.ctxMenu?.kind !== 'folder' && !ui.ctxMenu?.range && ui.ctxMenu?.id === props.id) ||
      (props.editable && inSelectedRange(props.folderId, props.index, props.id)),
    'drop-into': ui.drag?.intoFolder === props.id,
    'drag-source': !!ui.drag?.ids.includes(props.id),
  });

  return (
    <Show when={n()}>
      {(node) => (
        <div
          class="item-wrap"
          data-id={props.id}
          data-folder={props.folderId}
          data-index={props.index}
          data-mode={props.mode}
          data-first={props.first ? '1' : undefined}
          data-anchored={props.anchored ? '1' : undefined}
          data-is-folder={folder() ? '1' : undefined}
        >
          <Show
            when={ui.renaming !== props.id}
            fallback={
              <div classList={{ ...classes(), renaming: true }} style={style()}>
                <Show when={folder()} fallback={<Favicon url={node().url!} size={iconSize()} />}>
                  <FolderIcon size={iconSize()} />
                </Show>
                <RenameInput id={props.id} />
              </div>
            }
          >
          <Show
            when={folder()}
            fallback={
              <a
                classList={classes()}
                style={style()}
                href={node().url}
                title={linkTooltip(node())}
                onDragStart={onDragStart}
                onClick={(e) => handleLinkClick(e, node().url!)}
                onAuxClick={(e) => handleLinkAuxClick(e, node().url!)}
                onPointerDown={onPointerDown}
                onPointerEnter={onEnter}
                onPointerLeave={cancelHover}
                onContextMenu={onContextMenu}
              >
                <Favicon url={node().url!} size={iconSize()} />
                <Show when={showLabel()}>
                  <span class="item-label">{label()}</span>
                </Show>
              </a>
            }
          >
            <button
              classList={classes()}
              style={style()}
              title={props.mode === 'iconRow' ? node().title : undefined}
              draggable={true}
              onDragStart={onDragStart}
              onClick={(e) => {
                cancelHover();
                // 開いているサブフォルダをクリックしても閉じない（開くだけ）
                if (!active()) openMenu(props.level + 1, props.id, submenuRectOf(e.currentTarget));
              }}
              onPointerDown={onPointerDown}
              onPointerEnter={onEnter}
              onPointerLeave={cancelHover}
              onContextMenu={onContextMenu}
            >
              <FolderIcon size={iconSize()} />
              <Show when={showLabel()}>
                <span class="item-label">{node().title}</span>
              </Show>
              <Show when={props.mode === 'list'}>
                <ChevronRight />
              </Show>
            </button>
          </Show>
          </Show>
        </div>
      )}
    </Show>
  );
}
