// chrome.bookmarks を唯一の正として Solid store に写す
import { createStore, reconcile } from 'solid-js/store';

export interface BNode {
  id: string;
  parentId?: string;
  title: string;
  /** フォルダは undefined */
  url?: string;
  /** フォルダの直下の子 ID（ブックマークは undefined） */
  children?: string[];
}

interface BookmarkState {
  nodes: Record<string, BNode>;
  loaded: boolean;
}

const [state, setState] = createStore<BookmarkState>({ nodes: {}, loaded: false });
export const bm = state;

export const BAR_ID = '1';
export const OTHER_ID = '2';

export const isFolder = (n: BNode | undefined): boolean => !!n && n.url === undefined;

async function refresh() {
  setAllNodes(await loadNodes());
}

/** chrome.bookmarks の今の木を読む（store には入れない） */
export async function loadNodes(): Promise<Record<string, BNode>> {
  const tree = await chrome.bookmarks.getTree();
  const nodes: Record<string, BNode> = {};
  const walk = (n: chrome.bookmarks.BookmarkTreeNode) => {
    const node: BNode = { id: n.id, title: n.title ?? '' };
    if (n.parentId !== undefined) node.parentId = n.parentId;
    if (n.url !== undefined) node.url = n.url;
    else node.children = (n.children ?? []).map((c) => c.id);
    nodes[n.id] = node;
    n.children?.forEach(walk);
  };
  tree.forEach(walk);
  return nodes;
}

/** loadNodes で読んだ木を store に入れる（レイアウトと同じ batch で反映したいときに分けて呼ぶ） */
export function setAllNodes(nodes: Record<string, BNode>) {
  setState('nodes', reconcile(nodes));
  setState('loaded', true);
}

/**
 * 楽観的更新：chrome.bookmarks.move の結果を先に store へ反映する。
 * 区切りの付け替えと同じ batch で反映すれば、move 後に届く refresh は同じ並びになるのでちらつかない。
 */
export function applyLocalOrder(folderId: string, children: readonly string[], movedId?: string) {
  if (!state.nodes[folderId]) return;
  setState('nodes', folderId, 'children', [...children]);
  if (movedId && state.nodes[movedId]) setState('nodes', movedId, 'parentId', folderId);
}

/** 楽観的更新：作ったブックマークを先に store へ入れる（並びは applyLocalOrder で） */
export function addLocalNode(node: BNode) {
  if (!state.nodes[node.id]) setState('nodes', node.id, node);
}

/** 楽観的更新が外れたとき（move の失敗など）に、実際の状態へ戻す */
export function refreshBookmarks() {
  scheduleRefresh();
}

let timer: number | undefined;
let importing = false;
function scheduleRefresh() {
  if (importing) return;
  window.clearTimeout(timer);
  // 連続イベント（フォルダ移動など）をまとめて 1 回の getTree にする
  timer = window.setTimeout(() => void refresh().catch(console.error), 50);
}

export async function initBookmarks() {
  const b = chrome.bookmarks;
  b.onCreated.addListener(scheduleRefresh);
  b.onRemoved.addListener(scheduleRefresh);
  b.onChanged.addListener(scheduleRefresh);
  b.onMoved.addListener(scheduleRefresh);
  b.onChildrenReordered.addListener(scheduleRefresh);
  b.onImportBegan?.addListener(() => (importing = true));
  b.onImportEnded?.addListener(() => {
    importing = false;
    scheduleRefresh();
  });
  await refresh();
}
