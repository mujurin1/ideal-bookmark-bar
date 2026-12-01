// フォルダの中身（ブロック分けして描画）。パネルとフライアウトの両方で使う
import { createEffect, createMemo, For, Show, untrack } from 'solid-js';
import { t } from '../i18n';
import { bm } from '../lib/bookmarks';
import { layoutState, repairFolder } from '../lib/layout';
import { computeBlocks, type BlockSpec } from '../lib/repair';
import { Block } from './Block';

export function FolderContent(props: {
  folderId: string;
  level: number;
  /** » メニューのように、フォルダの一部だけを表示する場合 */
  virtualChildren?: string[];
  /** virtualChildren の先頭がフォルダ内の何番目か（ドロップ位置の換算用） */
  indexOffset?: number;
}) {
  const isVirtual = () => props.virtualChildren !== undefined;
  // store の配列は reconcile でその場更新されるので、コピーして要素ごとに追跡する
  const children = createMemo((): readonly string[] => [...(props.virtualChildren ?? bm.nodes[props.folderId]?.children ?? [])]);

  // 描画のたびに区切りを修復（子の並びが変わったとき・初回）
  createEffect(() => {
    if (isVirtual() || !bm.loaded || !layoutState.loaded) return;
    const ids = children();
    untrack(() => repairFolder(props.folderId, ids));
  });

  const blocks = createMemo((): BlockSpec[] =>
    isVirtual()
      ? [{ items: [...children()] }]
      : computeBlocks(children(), layoutState.layout[props.folderId]?.breaks ?? []),
  );

  // 各ブロック先頭のフォルダ内位置
  const starts = createMemo(() => {
    let n = props.indexOffset ?? 0;
    return blocks().map((b) => {
      const s = n;
      n += b.items.length;
      return s;
    });
  });

  return (
    <Show when={children().length > 0} fallback={<div class="empty">{t('common.empty')}</div>}>
      <For each={blocks()}>
        {(b, i) => (
          <Block
            folderId={props.folderId}
            level={props.level}
            block={b}
            start={starts()[i()]}
            editable={!isVirtual()}
            siblings={children()}
          />
        )}
      </For>
    </Show>
  );
}
