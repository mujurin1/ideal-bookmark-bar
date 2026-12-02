// ドラッグ中の挿入位置の線。ドラッグ中の札は setDragImage（dnd.ts）で出すので、ページ内には出さない。
// ただしストア用のスクリーンショット（scripts/screenshots）は OS のドラッグの絵が写らないので、
// window.__IBB_IN_PAGE_GHOST__ が true のときだけ、今までどおりページ内に札を出す
import { Show } from 'solid-js';
import { t } from '../i18n';
import { bm, isFolder } from '../lib/bookmarks';
import { ui } from '../lib/ui';
import { Favicon } from './Favicon';
import { FolderIcon } from './Icons';

const inPageGhost = () => !!(window as { __IBB_IN_PAGE_GHOST__?: boolean }).__IBB_IN_PAGE_GHOST__;

export function DragLayer() {
  return (
    <Show when={ui.drag}>
      {(d) => {
        const node = () => bm.nodes[d().id];
        return (
          <>
            <Show when={d().line}>
              {(l) => (
                <div
                  class="drop-line"
                  style={{ left: `${l().left}px`, top: `${l().top}px`, width: `${l().width}px`, height: `${l().height}px` }}
                />
              )}
            </Show>
            <Show when={inPageGhost() && d().id}>
              <div class="drag-ghost" style={{ left: `${d().x + 14}px`, top: `${d().y + 10}px` }}>
                <Show when={!isFolder(node())} fallback={<FolderIcon />}>
                  <Favicon url={node()?.url ?? ''} size={16} />
                </Show>
                <span>{node()?.title || node()?.url}</span>
                <Show when={d().ids.length > 1}>
                  <span class="drag-count">{t('drag.count', { n: d().ids.length })}</span>
                </Show>
              </div>
            </Show>
          </>
        );
      }}
    </Show>
  );
}
