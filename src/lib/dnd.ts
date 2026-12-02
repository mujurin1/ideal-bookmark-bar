// HTML5 ドラッグ＆ドロップの共通部分。
// ページ内の項目（ブックマーク・右上のリンク・お気に入りのタイル）は、URL があればリンクとしてもドラッグされるので、
// タブバー・アドレスバー・他のウィンドウ・他のアプリへも落とせる。
// ページ内のドラッグは独自の MIME（INTERNAL_MIME）とこのモジュールの状態（current）で見分け、
// 外部からのドロップ（背景画像・リンクの追加）としては扱わない。
import { t } from '../i18n';
import { linkDragData, pickDroppedUrl, type Link } from './dndPure';

export type { Link } from './dndPure';

export const INTERNAL_MIME = 'application/x-ideal-bookmark-bar';

export type DropEffect = 'move' | 'copy';

/** ページ内で始めたドラッグ（ドラッグ元ごとの処理） */
export interface InternalDrag {
  /** dragover。落とせる位置なら dropEffect、落とせなければ null（表示の更新もここで行う） */
  over(x: number, y: number): DropEffect | null;
  /** drop。最後の over で決めた位置へ落とす */
  drop(): void;
  /** ポインターがページの外へ出た（挿入線などを消す。ドラッグは続く） */
  leave(): void;
  /** ドラッグの終わり（ページ内への drop・取り消し・ページの外への drop のどれでも 1 回だけ） */
  end(): void;
}

let current: InternalDrag | null = null;

export const isInternalDrag = (e: DragEvent) => !!current && Array.from(e.dataTransfer?.types ?? []).includes(INTERNAL_MIME);

function finish() {
  const d = current;
  if (!d) return;
  current = null;
  window.removeEventListener('pointermove', onPointerAfter, true);
  window.removeEventListener('pointerdown', onPointerAfter, true);
  d.end();
}

// ドラッグ元の要素がドラッグ中に消える（パネルが閉じる）と dragend がここまで届かないことがあるので、
// ドラッグの後の最初のポインター操作（ボタンを押していない移動・押下）でも終わりとみなす
function onPointerAfter(e: PointerEvent) {
  if (e.type === 'pointerdown' || e.buttons === 0) finish();
}

/** ドラッグの見た目（setDragImage 用。ページの外でも見える） */
export interface Ghost {
  /** アイコンの複製元（読み込み済みの img / svg） */
  icon: Element | null;
  title: string;
  /** 2 以上なら件数を出す */
  count?: number;
}

function setGhost(dt: DataTransfer, g: Ghost) {
  const el = document.createElement('div');
  el.className = 'drag-image';
  if (g.icon) {
    const icon = g.icon.cloneNode(true) as Element;
    icon.setAttribute('width', '16');
    icon.setAttribute('height', '16');
    el.append(icon);
  }
  const title = document.createElement('span');
  title.textContent = g.title;
  el.append(title);
  if ((g.count ?? 1) > 1) {
    const c = document.createElement('span');
    c.className = 'drag-count';
    c.textContent = t('drag.count', { n: g.count! });
    el.append(c);
  }
  document.body.append(el);
  // 今までのページ内の札と同じく、カーソルの右下に出す
  dt.setDragImage(el, -14, -10);
  window.setTimeout(() => el.remove(), 0);
}

/**
 * dragstart で呼ぶ。links は外へ渡す URL（無ければページ内だけのドラッグ）。
 * 単体のリンク（<a href>）のドラッグでブラウザがすでに URL を入れていれば、それを残す（名前も付いているため）。
 */
export function startInternalDrag(e: DragEvent, drag: InternalDrag, links: readonly Link[], ghost: Ghost) {
  const dt = e.dataTransfer;
  if (!dt) return;
  if (current) finish();
  dt.setData(INTERNAL_MIME, '1');
  const native = links.length === 1 && dt.types.includes('text/uri-list');
  if (!native) for (const [k, v] of Object.entries(linkDragData(links))) dt.setData(k, v);
  setGhost(dt, ghost);
  current = drag;
  (e.currentTarget as Element | null)?.addEventListener('dragend', finish, { once: true });
  window.addEventListener('pointermove', onPointerAfter, true);
  window.addEventListener('pointerdown', onPointerAfter, true);
}

/** document の dragover から呼ぶ。ページ内のドラッグなら処理して true */
export function internalDragOver(e: DragEvent): boolean {
  if (!isInternalDrag(e)) return false;
  // 落とせない位置でも既定の処理（入力欄への文字の挿入など）はさせない
  e.preventDefault();
  const effect = current!.over(e.clientX, e.clientY);
  if (e.dataTransfer) e.dataTransfer.dropEffect = effect ?? 'none';
  return true;
}

export function internalDrop(e: DragEvent): boolean {
  if (!isInternalDrag(e)) return false;
  e.preventDefault();
  const d = current!;
  d.over(e.clientX, e.clientY);
  d.drop();
  finish();
  return true;
}

/** ページの外へ出た */
export function internalDragLeave(): boolean {
  if (!current) return false;
  current.leave();
  return true;
}

/** ドロップされたリンク（text/uri-list か text/plain の URL。名前は text/html のリンクの文字があれば使う） */
export function droppedLink(dt: DataTransfer): Link | null {
  const url = pickDroppedUrl(dt.getData('text/uri-list'), dt.getData('text/plain'));
  if (!url) return null;
  let title = '';
  const html = dt.getData('text/html');
  if (html) title = new DOMParser().parseFromString(html, 'text/html').querySelector('a')?.textContent?.trim() ?? '';
  return { url, title };
}

/** 外部からのリンクのドラッグか（Windows の Chrome はリンクのドラッグに .url のファイルも付けるので、Files があっても URL を優先する） */
export function hasLink(e: DragEvent): boolean {
  const types = Array.from(e.dataTransfer?.types ?? []);
  return types.includes('text/uri-list') || types.includes('text/plain');
}
