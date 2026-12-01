// ドラッグ中のプレビューと挿入位置の線
import { Show } from 'solid-js';
import { t } from '../i18n';
import { bm, isFolder } from '../lib/bookmarks';
import { ui } from '../lib/ui';
import { Favicon } from './Favicon';
import { FolderIcon } from './Icons';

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
            <div class="drag-ghost" style={{ left: `${d().x + 14}px`, top: `${d().y + 10}px` }}>
              <Show when={!isFolder(node())} fallback={<FolderIcon />}>
                <Favicon url={node()?.url ?? ''} size={16} />
              </Show>
              <span>{node()?.title || node()?.url}</span>
              <Show when={d().ids.length > 1}>
                <span class="drag-count">{t('drag.count', { n: d().ids.length })}</span>
              </Show>
            </div>
          </>
        );
      }}
    </Show>
  );
}
