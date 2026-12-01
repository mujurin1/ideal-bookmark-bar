import { createEffect, onCleanup, onMount, Show } from 'solid-js';
import { Background } from './components/Background';
import { t } from './i18n';
import { BookmarkBar } from './components/BookmarkBar';
import { ContextMenus } from './components/ContextMenus';
import { DragLayer } from './components/DragLayer';
import { MenuStack } from './components/Flyout';
import { Corner } from './components/Corner';
import { addCornerLink } from './lib/corner';
import { cornerHover, cornerHoverEnd, cornerTargetAt } from './lib/cornerDrop';
import { NtpMain } from './components/NtpMain';
import { GearIcon } from './components/Icons';
import { Settings } from './components/Settings';
import { applyThemeVars, bgState, setBgImageBlob, setBgImageUrl } from './lib/background';
import { bm } from './lib/bookmarks';
import { redo, undo } from './lib/history';
import { clearSelection, closeAllMenus, closeMenusFrom, closePopovers, hasPopover, setUi, toast, ui } from './lib/ui';

const isEditable = (t: EventTarget | null) =>
  t instanceof Element && !!t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');

/** 画像らしい URL か（拡張子で判定） */
const looksLikeImageUrl = (u: string) => /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i.test(new URL(u).pathname);

/** ドロップされたリンク（text/uri-list か text/plain の URL。名前は text/html のリンクの文字があれば使う） */
function droppedLink(dt: DataTransfer): { url: string; title: string } | null {
  const uri =
    dt
      .getData('text/uri-list')
      .split(/\r?\n/)
      .find((l) => l && !l.startsWith('#')) ?? dt.getData('text/plain').trim();
  if (!uri || /\s/.test(uri)) return null;
  let title = '';
  const html = dt.getData('text/html');
  if (html) title = new DOMParser().parseFromString(html, 'text/html').querySelector('a')?.textContent?.trim() ?? '';
  return { url: uri, title };
}

async function setBgFrom(fn: () => Promise<void>) {
  try {
    await fn();
    toast(t('app.bgSet'));
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  }
}

export function App() {
  createEffect(() => applyThemeVars({ ...(bgState.theme?.colors ?? {}) }));

  // 選択の自動解除：そのフォルダのパネル / フライアウトが閉じた、ID が消えた、並びが連続でなくなった
  createEffect(() => {
    const s = ui.selection;
    if (!s || ui.drag) return; // ドラッグ中（元のパネルが閉じても）は保持
    const open = ui.menus.some((m) => m.id === s.folderId);
    const children = bm.nodes[s.folderId]?.children ?? [];
    const first = children.indexOf(s.ids[0]);
    const contiguous = first >= 0 && s.ids.every((id, k) => children[first + k] === id);
    if (!open || !contiguous) clearSelection();
  });

  onMount(() => {
    // 外側クリックで閉じる
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest) return;
      if (t.closest('.popover, .ctx-menu, .title-input')) return;
      // 右上のグループのパネルは、外側をクリックしたら閉じる。
      // 押した瞬間に閉じると、パネルへ入れようとアイコンをドラッグし始めただけで閉じてしまうので、
      // 離したときにほとんど動いていなければ（＝クリック）閉じる。ドラッグなら開いたまま
      if (ui.cornerOpen && !t.closest('.corner-panel, .corner-group-btn')) {
        const sx = e.clientX;
        const sy = e.clientY;
        const up = (u: PointerEvent) => {
          window.removeEventListener('pointerup', up, true);
          if (Math.hypot(u.clientX - sx, u.clientY - sy) < 5) setUi('cornerOpen', null);
        };
        window.addEventListener('pointerup', up, true);
      }
      // 選択外を押したら選択を解除（選択中の項目なら、ドラッグや範囲メニューのために残す）
      if (ui.selection) {
        const id = t.closest<HTMLElement>('.item-wrap')?.dataset.id;
        if (!id || !ui.selection.ids.includes(id) || ui.selection.folderId !== t.closest<HTMLElement>('.item-wrap')?.dataset.folder)
          clearSelection();
      }
      if (hasPopover()) {
        closePopovers();
        if (t.closest('.popup')) return;
      }
      // バーの項目はドラッグの開始かもしれないので、ここでは閉じない（クリック時に閉じる）
      if (t.closest('.popup, .bar-slot, .bar-chevron, .fab, .settings')) return;
      closeAllMenus();
      if (ui.settingsOpen && !t.closest('.settings')) setUi('settingsOpen', false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // 元に戻す / やり直す。入力欄ではブラウザ標準の取り消しに任せる。ドラッグ・範囲選択中は何もしない
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y')) {
        if (isEditable(e.target) || isEditable(document.activeElement) || ui.drag || ui.rangeSel) return;
        e.preventDefault();
        if (e.key.toLowerCase() === 'y' || e.shiftKey) void redo();
        else void undo();
        return;
      }
      if (e.key !== 'Escape') return;
      if (ui.renaming) setUi('renaming', null); // 名前の変更を取り消し（入力欄側で確定しないよう印を付け済み）
      else if (hasPopover()) closePopovers();
      else if (ui.cornerOpen) setUi('cornerOpen', null);
      else if (ui.selection) clearSelection();
      else if (ui.menus.length) closeMenusFrom(ui.menus.length - 1);
      else if (ui.settingsOpen) setUi('settingsOpen', false);
    };

    // Ctrl+V で背景画像
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return;
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'));
      if (file) {
        e.preventDefault();
        void setBgFrom(() => setBgImageBlob(file));
      }
    };

    // ドラッグ＆ドロップで背景画像
    const acceptsDrop = (e: DragEvent) => {
      const types = Array.from(e.dataTransfer?.types ?? []);
      return types.includes('Files') || types.includes('text/uri-list');
    };
    /** 外部からのリンクのドラッグ（右上の置き場へ追加する） */
    const hasUrl = (e: DragEvent) => {
      const types = Array.from(e.dataTransfer?.types ?? []);
      return !types.includes('Files') && (types.includes('text/uri-list') || types.includes('text/plain'));
    };
    const onDragOver = (e: DragEvent) => {
      // 右上の置き場の上では、背景の設定よりリンクの追加を優先する
      const ct = hasUrl(e) ? cornerTargetAt(e.clientX, e.clientY, 'link') : undefined;
      if (ct !== undefined) {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = ct ? 'copy' : 'none';
        cornerHover(ct);
        if (ui.dragOver) setUi('dragOver', false);
        return;
      }
      cornerHoverEnd();
      if (!acceptsDrop(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (!ui.dragOver) setUi('dragOver', true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) {
        setUi('dragOver', false);
        cornerHoverEnd();
      }
    };
    const onDrop = (e: DragEvent) => {
      setUi('dragOver', false);
      const ct = hasUrl(e) ? cornerTargetAt(e.clientX, e.clientY, 'link') : undefined;
      cornerHoverEnd();
      if (ct !== undefined) {
        e.preventDefault();
        const link = droppedLink(e.dataTransfer!);
        if (ct && link) addCornerLink(link.title, link.url, ct.loc, 'icon');
        return;
      }
      if (!acceptsDrop(e)) return;
      e.preventDefault();
      const dt = e.dataTransfer!;
      const file = Array.from(dt.files).find((f) => f.type.startsWith('image/'));
      if (file) return void setBgFrom(() => setBgImageBlob(file));
      const uri = dt
        .getData('text/uri-list')
        .split(/\r?\n/)
        .find((l) => l && !l.startsWith('#'));
      // 画像の URL のときだけ背景にする（普通のリンクを落としても背景にしない）
      if (uri && /^https?:/i.test(uri) && looksLikeImageUrl(uri)) return void setBgFrom(() => setBgImageUrl(uri));
      toast(t('app.notImage'));
    };

    const onResize = () => closeAllMenus();

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('paste', onPaste);
    document.addEventListener('dragover', onDragOver);
    document.addEventListener('dragleave', onDragLeave);
    document.addEventListener('drop', onDrop);
    window.addEventListener('resize', onResize);
    onCleanup(() => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('dragover', onDragOver);
      document.removeEventListener('dragleave', onDragLeave);
      document.removeEventListener('drop', onDrop);
      window.removeEventListener('resize', onResize);
    });
  });

  return (
    <div class="app">
      <Background />
      <BookmarkBar />
      <NtpMain />
      <Corner />
      <MenuStack />
      <ContextMenus />
      <DragLayer />
      <Show when={ui.settingsOpen}>
        <Settings />
      </Show>
      <div class="fab">
        <button
          class="fab-btn"
          classList={{ on: ui.settingsOpen }}
          title={t('common.settings')}
          onClick={() => setUi('settingsOpen', !ui.settingsOpen)}
        >
          <GearIcon size={20} />
        </button>
      </div>
      <Show when={ui.dragOver}>
        <div class="drop-overlay">{t('app.dropOverlay')}</div>
      </Show>
      <Show when={ui.toast}>
        <div class="toast">{ui.toast}</div>
      </Show>
    </div>
  );
}
