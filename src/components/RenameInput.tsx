// ブックマーク / フォルダの名前をその場で変更する入力欄。
// Enter / フォーカス外れで確定、Esc で取り消し（Esc は App の keydown で renaming を解除する）
import { onCleanup, onMount } from 'solid-js';
import { t } from '../i18n';
import { bm } from '../lib/bookmarks';
import { addOps, record } from '../lib/history';
import { setUi, toast, ui } from '../lib/ui';

export function RenameInput(props: { id: string; class?: string }) {
  let input!: HTMLInputElement;
  let done = false;
  const initial = bm.nodes[props.id]?.title ?? '';

  const commit = () => {
    if (done) return;
    done = true;
    const title = input.value.trim();
    if (ui.renaming === props.id) setUi('renaming', null);
    if (title === initial) return;
    // ブックマークは空の名前も許されるが、フォルダは空にしない
    if (!title && !bm.nodes[props.id]?.url) return;
    if (!chrome.bookmarks?.update) return; // dev のモックに update が無い場合
    const id = props.id;
    chrome.bookmarks
      .update(id, { title })
      .then((n) => record('label.rename', () => addOps({ kind: 'rename', id, from: initial, to: n.title })))
      .catch((e: unknown) => toast(t('rename.failed', { msg: String(e) })));
  };

  onMount(() => {
    input.focus();
    input.select();
  });
  // 外側クリックやメニューが閉じて消えたときも確定する（Esc で取り消した場合を除く）
  onCleanup(commit);

  return (
    <input
      ref={input}
      class={`title-input rename-input ${props.class ?? ''}`}
      type="text"
      value={initial}
      spellcheck={false}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onContextMenu={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          done = true; // 取り消し
        }
      }}
      onBlur={commit}
    />
  );
}
