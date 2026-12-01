// 画面の一時的な UI 状態（保存しない）
import { createStore, produce } from 'solid-js/store';

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface MenuEntry {
  /** フォルダ ID（OVERFLOW_ID はバーの » メニュー） */
  id: string;
  /** 開いた元の要素の位置 */
  rect: Rect;
}

export const OVERFLOW_ID = '__overflow__';

/** 右クリックメニュー */
export interface CtxMenu {
  x: number;
  y: number;
  /** item = パネル内の項目、bar = バー / » メニューの項目、folder = パネルの余白 */
  kind: 'item' | 'bar' | 'folder';
  /** 対象のブックマーク / フォルダ ID */
  id: string;
  /** 対象が属するフォルダ（folder のときは id と同じ） */
  folderId: string;
}

/** ブロックの設定ポップオーバー（first = ブロックの先頭項目） */
export interface BlockEditor {
  x: number;
  y: number;
  folderId: string;
  first: string;
  /** true なら見出しの入力だけの小さい表示 */
  titleOnly?: boolean;
}

/** ドラッグ中の状態 */
export interface DragState {
  id: string;
  x: number;
  y: number;
  /** 挿入位置の線（fixed 座標） */
  line: { left: number; top: number; width: number; height: number } | null;
  /** 中に落とす対象のフォルダ */
  intoFolder: string | null;
}

interface UiState {
  /** [0] = バーから開いたパネル、[1..] = フライアウト */
  menus: MenuEntry[];
  ctxMenu: CtxMenu | null;
  blockEditor: BlockEditor | null;
  decorEditor: { x: number; y: number; id: string } | null;
  drag: DragState | null;
  settingsOpen: boolean;
  toast: string;
  dragOver: boolean;
}

export const [ui, setUi] = createStore<UiState>({
  menus: [],
  ctxMenu: null,
  blockEditor: null,
  drag: null,
  decorEditor: null,
  settingsOpen: false,
  toast: '',
  dragOver: false,
});

export function rectOf(el: Element): Rect {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
}

/** サブフォルダのフライアウト用の基準位置：横はパネル（.popup）全体の左右端、縦は項目の上下。
 *  グリッドやアイコン列でも、パネルの右端から出て中身に重ならない（Chrome のサブメニューと同じ） */
export function submenuRectOf(el: Element): Rect {
  const r = el.getBoundingClientRect();
  const p = el.closest('.popup')?.getBoundingClientRect() ?? r;
  return { left: p.left, top: r.top, right: p.right, bottom: r.bottom };
}

/** level 番目のメニューとして id を開く（それより深いものは閉じる） */
export function openMenu(level: number, id: string, rect: Rect) {
  setUi(
    'menus',
    produce((m) => {
      if (m[level]?.id === id) m.splice(level + 1);
      else m.splice(level, m.length - level, { id, rect });
    }),
  );
}

export function closeMenusFrom(level: number) {
  if (ui.menus.length > level) setUi('menus', produce((m) => void m.splice(level)));
}

export const closeAllMenus = () => closeMenusFrom(0);

export function closePopovers() {
  setUi({ ctxMenu: null, blockEditor: null, decorEditor: null });
}

export const hasPopover = () => !!(ui.ctxMenu || ui.blockEditor || ui.decorEditor);

// ---- ホバーでフライアウトを開閉するためのタイマー ----
let hoverTimer: number | undefined;
export function scheduleHover(fn: () => void, ms: number) {
  cancelHover();
  hoverTimer = window.setTimeout(() => {
    hoverTimer = undefined;
    fn();
  }, ms);
}
export function cancelHover() {
  if (hoverTimer !== undefined) window.clearTimeout(hoverTimer);
  hoverTimer = undefined;
}

let toastTimer: number | undefined;
export function toast(msg: string) {
  setUi('toast', msg);
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => setUi('toast', ''), 2500);
}
