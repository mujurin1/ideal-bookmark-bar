// 右上のリンク置き場（Chrome の NTP の「Gmail 画像 ⋮⋮⋮」の位置）。リンク（文字 / アイコン / 両方）とグループ
import { createSignal, For, onMount, Show } from 'solid-js';
import { t } from '../i18n';
import { cornerState, moveCornerItem, renameCorner, type CornerGroup, type CornerItem, type CornerLink } from '../lib/corner';
import { cornerHover, cornerHoverEnd, cornerTargetAt, type CornerTarget } from '../lib/cornerDrop';
import { startInternalDrag, type Link } from '../lib/dnd';
import { linkDrop, linkLeave, linkOver } from '../lib/linkDrop';
import { ntpState } from '../lib/ntp';
import { clearSelection, closePopovers, setUi, ui } from '../lib/ui';
import { Favicon } from './Favicon';
import { handleLinkAuxClick, handleLinkClick } from './linkHandlers';

/** 9 点のアイコン（Google アプリのランチャーのボタン） */
const DotsIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
    {[6, 12, 18].flatMap((y) => [6, 12, 18].map((x) => <circle cx={x} cy={y} r="2" />))}
  </svg>
);

// ---- 置き場の中のドラッグ（並べ替え、グループへの出し入れ） ----
const [dragId, setDragId] = createSignal<string | null>(null);

/** 置き場の項目の dragstart。リンクはリンクとしてもドラッグされ（外へ・バーやパネル・お気に入りへコピーできる）、
 *  置き場の中では並べ替え・グループへの出し入れ */
function startCornerDrag(e: DragEvent & { currentTarget: Element }, item: CornerItem) {
  if (ui.cornerRenaming) {
    // 名前の入力欄の文字のドラッグはそのまま
    if (!(e.target as Element).closest('input')) e.preventDefault();
    return;
  }
  const link: Link | null = item.kind === 'link' ? { url: item.url, title: item.title } : null;
  const scope = { corner: false, fav: true };
  let target: CornerTarget | null | undefined;
  let mode: 'own' | 'link' | null = null;
  closePopovers();
  startInternalDrag(
    e,
    {
      over(x, y) {
        target = cornerTargetAt(x, y, item.kind, item.id);
        if (target !== undefined) {
          linkLeave(scope);
          cornerHover(target);
          mode = 'own';
          return target ? 'move' : null;
        }
        cornerHoverEnd();
        const eff = link ? linkOver(x, y, scope) : undefined;
        mode = eff !== undefined ? 'link' : null;
        return eff ?? null;
      },
      drop() {
        if (mode === 'own' && target) {
          cornerHoverEnd();
          moveCornerItem(item.id, target.loc);
        } else if (mode === 'link' && link) linkDrop(link, scope);
      },
      leave() {
        cornerHoverEnd();
        linkLeave(scope);
      },
      end() {
        cornerHoverEnd();
        linkLeave(scope);
        setDragId(null);
      },
    },
    link ? [link] : [],
    { icon: e.currentTarget.querySelector('img.favicon, svg'), title: item.title || (link?.url ?? '') },
  );
  setDragId(item.id);
}

function openMenu(e: MouseEvent, item: CornerItem) {
  e.preventDefault();
  e.stopPropagation();
  clearSelection();
  setUi({
    ctxMenu: { x: e.clientX, y: e.clientY, kind: 'corner', id: item.id, folderId: '', url: item.kind === 'link' ? item.url : undefined },
    blockEditor: null,
    favEditor: null,
  });
}

/** 名前のその場の入力（Enter / フォーカス外れで確定、Esc で取り消し） */
function CornerRename(props: { item: CornerItem }) {
  let input!: HTMLInputElement;
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    setUi('cornerRenaming', null);
    if (v || props.item.kind === 'link') renameCorner(props.item.id, v);
  };
  onMount(() => {
    input.focus();
    input.select();
  });
  return (
    <input
      ref={input}
      class="title-input corner-rename"
      type="text"
      value={props.item.title}
      spellcheck={false}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          done = true;
          setUi('cornerRenaming', null);
        }
      }}
      onBlur={commit}
    />
  );
}

function LinkButton(props: { link: CornerLink; index: number }) {
  const l = () => props.link;
  const targeted = () => ui.ctxMenu?.kind === 'corner' && ui.ctxMenu.id === l().id;
  return (
    <div class="corner-item" data-corner-id={l().id} data-corner-index={props.index} data-kind="link">
      <Show
        when={ui.cornerRenaming !== l().id}
        fallback={<CornerRename item={l()} />}
      >
        <a
          class={`corner-link ${l().display}`}
          classList={{ 'ctx-target': targeted(), 'drag-source': dragId() === l().id }}
          href={l().url}
          title={l().display === 'text' ? l().url : `${l().title}\n${l().url}`}
          onClick={(e) => handleLinkClick(e, l().url)}
          onAuxClick={(e) => handleLinkAuxClick(e, l().url)}
          onDragStart={(e) => startCornerDrag(e, l())}
          onContextMenu={(e) => openMenu(e, l())}
        >
          <Show when={l().display !== 'text'}>
            <Favicon url={l().url} size={l().display === 'icon' ? 20 : 16} />
          </Show>
          <Show when={l().display !== 'icon'}>
            <span>{l().title}</span>
          </Show>
        </a>
      </Show>
    </div>
  );
}

function GroupButton(props: { group: CornerGroup; index: number }) {
  const g = () => props.group;
  const open = () => ui.cornerOpen === g().id;
  return (
    <div class="corner-item" data-corner-id={g().id} data-corner-index={props.index} data-kind="group" data-size={g().items.length}>
      <Show when={ui.cornerRenaming !== g().id} fallback={<CornerRename item={g()} />}>
        <button
          class="corner-group-btn"
          classList={{
            open: open(),
            'ctx-target': ui.ctxMenu?.kind === 'corner' && ui.ctxMenu.id === g().id,
            'drop-into': ui.cornerInto === g().id,
          }}
          title={g().title}
          aria-label={g().title}
          aria-expanded={open()}
          onClick={() => setUi('cornerOpen', open() ? null : g().id)}
          draggable={true}
          onDragStart={(e) => startCornerDrag(e, g())}
          onContextMenu={(e) => openMenu(e, g())}
        >
          <DotsIcon />
        </button>
      </Show>
      <Show when={open()}>
        <div class="corner-panel" data-corner-group={g().id} onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setUi({ ctxMenu: { x: e.clientX, y: e.clientY, kind: 'cornerBlank', id: '', folderId: '', cornerLoc: { group: g().id, index: g().items.length } } });
        }}>
          <Show when={g().items.length > 0} fallback={<div class="corner-empty">{t('common.empty')}</div>}>
            <For each={g().items}>
              {(it, i) => (
                <div class="corner-tile" data-corner-id={it.id} data-corner-index={i()}>
                  <a
                    class="corner-tile-link"
                    classList={{ 'ctx-target': ui.ctxMenu?.kind === 'corner' && ui.ctxMenu.id === it.id }}
                    href={it.url}
                    title={`${it.title}\n${it.url}`}
                    onClick={(e) => {
                      if (ui.cornerRenaming === it.id) e.preventDefault();
                      else handleLinkClick(e, it.url);
                    }}
                    onAuxClick={(e) => handleLinkAuxClick(e, it.url)}
                    onDragStart={(e) => startCornerDrag(e, it)}
                    onContextMenu={(e) => openMenu(e, it)}
                  >
                    <span class="corner-tile-icon">
                      <Favicon url={it.url} size={32} />
                    </span>
                    <Show when={ui.cornerRenaming !== it.id} fallback={<CornerRename item={it} />}>
                      <span class="corner-tile-title">{it.title}</span>
                    </Show>
                  </a>
                </div>
              )}
            </For>
          </Show>
        </div>
      </Show>
    </div>
  );
}

export function Corner() {
  return (
    <Show when={ntpState.corner.show && cornerState.loaded}>
      <div
        class="corner"
        onContextMenu={(e) => {
          e.preventDefault();
          clearSelection();
          setUi({
            ctxMenu: { x: e.clientX, y: e.clientY, kind: 'cornerBlank', id: '', folderId: '', cornerLoc: { group: null, index: cornerState.items.length } },
            blockEditor: null,
            favEditor: null,
          });
        }}
      >
        <For each={cornerState.items}>
          {(it, i) => (it.kind === 'group' ? <GroupButton group={it} index={i()} /> : <LinkButton link={it} index={i()} />)}
        </For>
      </div>
      <Show when={ui.cornerLine}>
        {(l) => (
          <div class="drop-line" style={{ left: `${l().left}px`, top: `${l().top}px`, width: `${l().width}px`, height: `${l().height}px` }} />
        )}
      </Show>
    </Show>
  );
}
