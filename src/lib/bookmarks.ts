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
  setState('nodes', reconcile(nodes));
  setState('loaded', true);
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
