// リンクを落として追加する先の振り分け：右上のリンク置き場 → バー・パネル（ブックマークを作る）→ お気に入り（カスタムのとき）。
// 外からのリンクのドラッグ（App.tsx）と、右上のリンク・お気に入りのタイルを別の場所へ落とすとき（Corner.tsx / NtpMain.tsx）で使う
import { t } from '../i18n';
import { addCornerLink } from './corner';
import { cornerHover, cornerHoverEnd, cornerTargetAt, type CornerTarget } from './cornerDrop';
import type { DropEffect, Link } from './dnd';
import { linkDropOnBookmarks, linkLeaveBookmarks, linkOverBookmarks } from './drag';
import { addFav } from './favorites';
import { favHover, favHoverEnd, favLinkTargetAt } from './favDrop';
import { toast } from './ui';

type Spot = { kind: 'corner'; ct: CornerTarget } | { kind: 'bookmarks' } | { kind: 'fav'; index: number };

let spot: Spot | null = null;

export interface LinkDropScope {
  /** 右上の置き場を対象にするか（置き場の中のドラッグは Corner.tsx が自分で扱う） */
  corner: boolean;
  /** お気に入りを対象にするか（タイルの並べ替えは NtpMain.tsx が自分で扱う） */
  fav: boolean;
}

/**
 * リンクのドラッグの dragover。追加できる場所なら表示を更新して 'copy'、その場所の上だが落とせなければ null、
 * どれの上でもなければ undefined
 */
export function linkOver(x: number, y: number, scope: LinkDropScope): DropEffect | null | undefined {
  if (scope.corner) {
    const ct = cornerTargetAt(x, y, 'link');
    if (ct !== undefined) {
      linkLeaveBookmarks();
      favHoverEnd();
      cornerHover(ct);
      spot = ct ? { kind: 'corner', ct } : null;
      return ct ? 'copy' : null;
    }
    cornerHoverEnd();
  }
  const b = linkOverBookmarks(x, y);
  if (b !== undefined) {
    if (scope.fav) favHoverEnd();
    spot = b ? { kind: 'bookmarks' } : null;
    return b;
  }
  if (scope.fav) {
    const f = favLinkTargetAt(x, y);
    if (f) {
      favHover(f.line);
      spot = { kind: 'fav', index: f.index };
      return 'copy';
    }
    favHoverEnd();
  }
  spot = null;
  return undefined;
}

/** 表示を消す（ページの外へ出た・ドラッグが終わった） */
export function linkLeave(scope: LinkDropScope = { corner: true, fav: true }) {
  spot = null;
  if (scope.corner) cornerHoverEnd();
  linkLeaveBookmarks();
  if (scope.fav) favHoverEnd();
}

/** 最後の linkOver の位置へ追加する */
export function linkDrop(link: Link, scope: LinkDropScope = { corner: true, fav: true }) {
  const s = spot;
  if (s?.kind === 'bookmarks') linkDropOnBookmarks(link);
  linkLeave(scope);
  if (!s || s.kind === 'bookmarks') return;
  const ok = s.kind === 'corner' ? addCornerLink(link.title, link.url, s.ct.loc, 'icon') : addFav(link.title, link.url, s.index);
  if (!ok) toast(t('drop.notLink'));
}
