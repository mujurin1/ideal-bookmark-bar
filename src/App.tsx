import { createEffect, onCleanup, onMount, Show } from 'solid-js';
import { Background } from './components/Background';
import { BookmarkBar } from './components/BookmarkBar';
import { ContextMenus } from './components/ContextMenus';
import { DragLayer } from './components/DragLayer';
import { MenuStack } from './components/Flyout';
import { GearIcon } from './components/Icons';
import { Settings } from './components/Settings';
import { applyThemeVars, bgState, setBgImageBlob, setBgImageUrl } from './lib/background';
import { closeAllMenus, closeMenusFrom, closePopovers, hasPopover, setUi, toast, ui } from './lib/ui';

const isEditable = (t: EventTarget | null) =>
  t instanceof Element && !!t.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');

async function setBgFrom(fn: () => Promise<void>) {
  try {
    await fn();
    toast('背景画像を設定しました');
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
  }
}

export function App() {
  createEffect(() => applyThemeVars({ ...(bgState.theme?.colors ?? {}) }));

  onMount(() => {
    // 外側クリックで閉じる
    const onPointerDown = (e: PointerEvent) => {
      const t = e.target as Element | null;
      if (!t?.closest) return;
      if (t.closest('.popover, .ctx-menu, .title-input')) return;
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
      if (e.key !== 'Escape') return;
      if (hasPopover()) closePopovers();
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
    const onDragOver = (e: DragEvent) => {
      if (!acceptsDrop(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
      if (!ui.dragOver) setUi('dragOver', true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setUi('dragOver', false);
    };
    const onDrop = (e: DragEvent) => {
      setUi('dragOver', false);
      if (!acceptsDrop(e)) return;
      e.preventDefault();
      const dt = e.dataTransfer!;
      const file = Array.from(dt.files).find((f) => f.type.startsWith('image/'));
      if (file) return void setBgFrom(() => setBgImageBlob(file));
      const uri = dt
        .getData('text/uri-list')
        .split(/\r?\n/)
        .find((l) => l && !l.startsWith('#'));
      if (uri && /^https?:/i.test(uri)) return void setBgFrom(() => setBgImageUrl(uri));
      toast('画像ファイルではありません');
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
          title="設定"
          onClick={() => setUi('settingsOpen', !ui.settingsOpen)}
        >
          <GearIcon size={20} />
        </button>
      </div>
      <Show when={ui.dragOver}>
        <div class="drop-overlay">ドロップして背景画像に設定</div>
      </Show>
      <Show when={ui.toast}>
        <div class="toast">{ui.toast}</div>
      </Show>
    </div>
  );
}
