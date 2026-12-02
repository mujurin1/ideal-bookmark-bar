// バーから開くパネル（level 0）と、サブフォルダのフライアウト（level 1..）
import { createSignal, For, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { t } from '../i18n';
import { BAR_ID, bm } from '../lib/bookmarks';
import { layoutState, setFolderWidth } from '../lib/layout';
import { closeMenusFrom, OVERFLOW_ID, scheduleHover, setUi, ui, type MenuEntry } from '../lib/ui';
import { barOverflowIds, barVisibleCount } from './BookmarkBar';
import { FolderContent } from './FolderPanel';
import { beginRecord, commitRecord } from '../lib/history';

const MARGIN = 6;
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(v, max));

export function MenuStack() {
  return <For each={ui.menus}>{(m, i) => <Popup entry={m} level={i()} />}</For>;
}

function Popup(props: { entry: MenuEntry; level: number }) {
  let el!: HTMLDivElement;
  const [pos, setPos] = createSignal({ left: -10000, top: -10000, maxH: 400 });
  const id = () => props.entry.id;
  const isOverflow = () => id() === OVERFLOW_ID;
  const layout = () => (isOverflow() ? undefined : layoutState.layout[id()]);
  const siblings = () => bm.nodes[id()]?.children ?? [];
  const virtualChildren = () => (isOverflow() ? barOverflowIds() : undefined);

  /** 幅：指定があればそれ。無ければ内容に合わせる（グリッドやアイコン列はその幅に収まる列数で並ぶ） */
  const widthStyle = (): JSX.CSSProperties => {
    const l = layout();
    return l?.width ? { width: `${l.width}px` } : {};
  };

  const place = () => {
    if (!el) return;
    const r = props.entry.rect;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = el.offsetWidth;
    // 位置は整数 px に丸める（小数位置だと ClearType が切れることがある）
    if (props.level === 0) {
      const top = Math.round(r.bottom + 2);
      const maxH = vh - top - MARGIN;
      setPos({ left: Math.round(clamp(r.left, MARGIN, vw - w - MARGIN)), top, maxH });
    } else {
      const maxH = vh - MARGIN * 2;
      const h = Math.min(el.offsetHeight, maxH);
      let left = r.right - 2;
      if (left + w > vw - MARGIN) left = r.left - w + 2; // 右に入らなければ左に出す
      const top = clamp(r.top - 6, MARGIN, vh - h - MARGIN);
      setPos({ left: Math.round(clamp(left, MARGIN, vw - w - MARGIN)), top: Math.round(top), maxH });
    }
  };

  onMount(() => {
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    window.addEventListener('resize', place);
    onCleanup(() => {
      ro.disconnect();
      window.removeEventListener('resize', place);
    });
  });

  // 右端ドラッグで幅変更（編集モードのみ）
  const startResize = (e: PointerEvent & { currentTarget: HTMLElement }) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = el.offsetWidth;
    let w = startW;
    beginRecord('label.width'); // ドラッグ 1 回で履歴 1 件
    const move = (ev: PointerEvent) => {
      w = clamp(startW + ev.clientX - startX, 180, window.innerWidth - MARGIN * 2);
      setFolderWidth(id(), w, siblings(), false);
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      setFolderWidth(id(), w, siblings(), true);
      commitRecord();
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  return (
    <div
      ref={el}
      class="popup"
      classList={{ panel: props.level === 0, flyout: props.level > 0, 'auto-width': !widthStyle().width }}
      style={{ left: `${pos().left}px`, top: `${pos().top}px`, 'z-index': 100 + props.level, ...widthStyle() }}
      data-folder={isOverflow() ? BAR_ID : id()}
      data-level={props.level}
      data-virtual={isOverflow() ? '1' : undefined}
      // 項目以外（見出し・余白・グリッドの隙間・区切り線など）にホバーし続けたら、右側のフライアウトを閉じる。
      // 項目の上は各項目の pointerenter が処理する。タイマーは 1 本なので、親パネルで予約された「このパネルを閉じる」も
      // ここで上書きされて取り消される（以前の onPointerEnter={cancelHover} の役割）
      onPointerOver={(e) => {
        if (ui.drag || ui.rangeSel || (e.target as Element).closest('.item')) return;
        scheduleHover(() => closeMenusFrom(props.level + 1), 300);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        // » メニューの余白はバーの余白と同じ（バーの末尾に追加する）
        const f = isOverflow() ? BAR_ID : id();
        setUi({
          ctxMenu: { x: e.clientX, y: e.clientY, kind: 'folder', id: f, folderId: f },
          blockEditor: null,
        });
      }}
    >
      <div class="popup-scroll" style={{ 'max-height': `${pos().maxH}px` }}>
        <FolderContent
          folderId={isOverflow() ? BAR_ID : id()}
          level={props.level}
          virtualChildren={virtualChildren()}
          indexOffset={isOverflow() ? barVisibleCount() : 0}
        />
      </div>
      <Show when={!isOverflow()}>
        <div
          class="resize-handle"
          title={t('panel.resize')}
          onPointerDown={startResize}
          onDblClick={() => setFolderWidth(id(), undefined, siblings(), true)}
        />
      </Show>
    </div>
  );
}
