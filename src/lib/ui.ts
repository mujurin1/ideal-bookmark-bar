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
  /** item = パネル内の項目、bar = バー / » メニューの項目、folder = パネル / バーの余白（id はそのフォルダ） */
  kind: 'item' | 'bar' | 'folder' | 'fav' | 'top' | 'corner' | 'cornerBlank';
  /** 対象のブックマーク / フォルダ ID */
  id: string;
  /** 対象が属するフォルダ（folder のときは id と同じ） */
  folderId: string;
  /** お気に入りのタイル（kind が fav / top のとき）の URL */
  url?: string;
  /** 右上の置き場の余白（cornerBlank）で開いたとき、追加する位置 */
  cornerLoc?: { group: string | null; index: number };
  /** 右ドラッグで選んだ範囲（folderId の子の位置。from <= to） */
  range?: { from: number; to: number };
}

/** 右ドラッグで範囲を選択中の状態（位置は folderId の子の並びでの位置） */
export interface RangeSelect {
  folderId: string;
  start: number;
  current: number;
}

/** 右ドラッグで作った選択（メニューを閉じても残る）。ids は並び順の連続した ID */
export interface Selection {
  folderId: string;
  ids: string[];
}

/** 項目が範囲（右ドラッグ中、または選択中）に入っているか */
export function inSelectedRange(folderId: string, index: number, id: string): boolean {
  const r = ui.rangeSel;
  if (r) return r.folderId === folderId && index >= Math.min(r.start, r.current) && index <= Math.max(r.start, r.current);
  return ui.selection?.folderId === folderId && ui.selection.ids.includes(id);
}

export const isSelected = (id: string) => !!ui.selection?.ids.includes(id);
export const clearSelection = () => {
  if (ui.selection) setUi('selection', null);
};

/** 選択全体を対象にした範囲メニューを開く */
export function openSelectionMenu(x: number, y: number, children: readonly string[]) {
  const s = ui.selection;
  if (!s) return;
  const from = children.indexOf(s.ids[0]);
  const to = children.indexOf(s.ids[s.ids.length - 1]);
  if (from < 0 || to < from) return;
  // 1 件だけの選択は、普通の右クリックと同じメニュー
  setUi({
    ctxMenu: { x, y, kind: 'item', id: s.ids[0], folderId: s.folderId, ...(from === to ? {} : { range: { from, to } }) },
    blockEditor: null,
  });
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
  /** ドラッグしている項目（範囲のドラッグなら複数。id は先頭） */
  ids: string[];
}

interface UiState {
  /** [0] = バーから開いたパネル、[1..] = フライアウト */
  menus: MenuEntry[];
  ctxMenu: CtxMenu | null;
  blockEditor: BlockEditor | null;
  /** お気に入りの追加 / 編集ポップオーバー（id が無ければ追加） */
  favEditor: { x: number; y: number; id?: string; target?: 'fav' | 'corner'; loc?: { group: string | null; index: number } } | null;
  /** ブックマークの URL の変更ポップオーバー */
  urlEditor: { x: number; y: number; id: string } | null;
  /** 「ページを追加」のポップオーバー（folderId に、after の後ろ / after が無ければ末尾に作る） */
  pageEditor: { x: number; y: number; folderId: string; after?: string } | null;
  /** 開いている右上のグループのパネル */
  cornerOpen: string | null;
  /** その場で名前を変更中の右上の項目 */
  cornerRenaming: string | null;
  /** 右上の置き場へのドラッグ中の挿入線（fixed 座標） */
  cornerLine: { left: number; top: number; width: number; height: number } | null;
  /** 右上のグループのボタンに重ねている（中へ入れる） */
  cornerInto: string | null;
  /** その場で名前を変更中のブックマーク / フォルダ ID */
  renaming: string | null;
  drag: DragState | null;
  rangeSel: RangeSelect | null;
  selection: Selection | null;
  settingsOpen: boolean;
  toast: string;
}

export const [ui, setUi] = createStore<UiState>({
  menus: [],
  ctxMenu: null,
  blockEditor: null,
  favEditor: null,
  urlEditor: null,
  pageEditor: null,
  cornerOpen: null,
  cornerRenaming: null,
  cornerLine: null,
  cornerInto: null,
  drag: null,
  rangeSel: null,
  selection: null,
  renaming: null,
  settingsOpen: false,
  toast: '',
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
  setUi({ ctxMenu: null, blockEditor: null, favEditor: null, urlEditor: null, pageEditor: null });
}

export const hasPopover = () => !!(ui.ctxMenu || ui.blockEditor || ui.favEditor || ui.urlEditor || ui.pageEditor);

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
