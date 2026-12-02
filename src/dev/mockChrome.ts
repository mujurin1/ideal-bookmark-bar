// `vite`（dev サーバ）で見た目を確認するための chrome.* モック。
// import.meta.env.DEV のときだけ動的 import されるので本番ビルドには含まれない。

type Raw = { title: string; url?: string; children?: Raw[] };

const link = (title: string, url: string): Raw => ({ title, url });
const folder = (title: string, children: Raw[]): Raw => ({ title, children });

const BAR: Raw[] = [
  link('Gmail', 'https://mail.google.com/'),
  link('Calendar', 'https://calendar.google.com/'),
  folder('Dev', [
    link('GitHub', 'https://github.com/'),
    link('GitLab', 'https://gitlab.com/'),
    link('Stack Overflow', 'https://stackoverflow.com/'),
    link('MDN Web Docs', 'https://developer.mozilla.org/ja/'),
    link('TypeScript', 'https://www.typescriptlang.org/'),
    link('SolidJS', 'https://www.solidjs.com/'),
    link('Vite', 'https://vite.dev/'),
    link('npm', 'https://www.npmjs.com/'),
    link('Can I use', 'https://caniuse.com/'),
    link('Chrome Extensions API', 'https://developer.chrome.com/docs/extensions/reference/api'),
    link('Regex101', 'https://regex101.com/'),
    link('JSON Formatter', 'https://jsonformatter.org/'),
    folder('===== GCP =====', []),
    link('Cloud Console', 'https://console.cloud.google.com/'),
    link('Cloud Run', 'https://console.cloud.google.com/run'),
    link('BigQuery', 'https://console.cloud.google.com/bigquery'),
    link('IAM', 'https://console.cloud.google.com/iam-admin'),
    folder('Docs', [
      link('Cloud Run docs', 'https://cloud.google.com/run/docs'),
      link('BigQuery docs', 'https://cloud.google.com/bigquery/docs'),
      folder('Deeper', [link('Pub/Sub', 'https://cloud.google.com/pubsub/docs'), link('GKE', 'https://cloud.google.com/kubernetes-engine/docs')]),
    ]),
    link('AWS Console', 'https://console.aws.amazon.com/'),
    link('Azure Portal', 'https://portal.azure.com/'),
    link('Cloudflare', 'https://dash.cloudflare.com/'),
    link('Vercel', 'https://vercel.com/dashboard'),
    link('Netlify', 'https://app.netlify.com/'),
  ]),
  folder('News', [
    link('NHK News', 'https://www3.nhk.or.jp/news/'),
    link('Hacker News', 'https://news.ycombinator.com/'),
    link('Hatena Bookmark', 'https://b.hatena.ne.jp/'),
    link('Publickey', 'https://www.publickey1.jp/'),
    link('Zenn', 'https://zenn.dev/'),
    link('Qiita', 'https://qiita.com/'),
  ]),
  folder('Shopping', [link('Amazon', 'https://www.amazon.co.jp/'), link('Rakuten', 'https://www.rakuten.co.jp/'), link('Yodobashi', 'https://www.yodobashi.com/')]),
  link('YouTube', 'https://www.youtube.com/'),
  link('', 'https://www.wikipedia.org/'),
  link('Chrome settings', 'chrome://settings/'),
  folder('Empty folder', []),
  ...Array.from({ length: 14 }, (_, i) => link(`Sample ${i + 1}`, `https://example${i + 1}.com/`)),
];

const OTHER: Raw[] = [link('Read later', 'https://example.org/article'), folder('Archive', [link('Old link', 'https://example.net/')])];

interface MockNode {
  id: string;
  parentId?: string;
  title: string;
  url?: string;
  index?: number;
  children?: MockNode[];
}

function buildTree(): MockNode {
  let next = 100;
  const build = (r: Raw, parentId: string, index: number): MockNode => {
    const id = String(next++);
    const n: MockNode = { id, parentId, index, title: r.title };
    if (r.url !== undefined) n.url = r.url;
    else n.children = (r.children ?? []).map((c, i) => build(c, id, i));
    return n;
  };
  return {
    id: '0',
    title: '',
    children: [
      { id: '1', parentId: '0', index: 0, title: 'Bookmarks bar', children: BAR.map((r, i) => build(r, '1', i)) },
      { id: '2', parentId: '0', index: 1, title: 'Other bookmarks', children: OTHER.map((r, i) => build(r, '2', i)) },
      { id: '3', parentId: '0', index: 2, title: 'Mobile bookmarks', children: [] },
    ],
  };
}

function findByTitle(n: MockNode, title: string): MockNode | undefined {
  if (n.title === title) return n;
  for (const c of n.children ?? []) {
    const f = findByTitle(c, title);
    if (f) return f;
  }
  return undefined;
}

function findByIdIn(n: MockNode, id: string): MockNode | undefined {
  if (n.id === id) return n;
  for (const c of n.children ?? []) {
    const f = findByIdIn(c, id);
    if (f) return f;
  }
  return undefined;
}

type Listener = (...args: unknown[]) => void;
const event = () => {
  const ls: Listener[] = [];
  return {
    addListener: (fn: Listener) => void ls.push(fn),
    removeListener: (fn: Listener) => void ls.splice(ls.indexOf(fn) >>> 0, 1),
    hasListener: (fn: Listener) => ls.includes(fn),
    fire: (...args: unknown[]) => ls.forEach((fn) => fn(...args)),
  };
};

const PREFIX = 'mock-storage:';

export function installMockChrome() {
  const root = buildTree();

  // デモ用のレイアウトを初回だけ入れておく
  if (localStorage.getItem(`${PREFIX}layout`) === null) {
    const dev = findByTitle(root, 'Dev')!;
    const ids = dev.children!.map((c) => c.id);
    const at = (title: string) => dev.children!.find((c) => c.title === title)!.id;
    const layout = {
      [dev.id]: {
        width: 640,
        snapshot: ids,
        breaks: [
          { anchor: ids[0], mode: 'iconRow', title: 'Frequent' },
          { anchor: at('TypeScript'), mode: 'list', columns: 3, title: 'Reference' },
          { anchor: at('===== GCP ====='), mode: 'list', columns: 2, title: 'Cloud' },
          { anchor: at('AWS Console'), mode: 'grid', title: 'Other clouds' },
        ],
      },
    };
    const decor = {
      [at('Cloud Console')]: { color: '#d93025', bold: true, badge: 'PROD' },
      [at('GitHub')]: { badge: 'NEW' },
      [at('BigQuery')]: { color: '#1a73e8' },
    };
    localStorage.setItem(`${PREFIX}layout`, JSON.stringify(layout));
    localStorage.setItem(`${PREFIX}decor`, JSON.stringify(decor));
  }

  const onStorageChanged = event();
  const makeArea = (PREFIX: string, area: 'local' | 'sync') => {
    const read = (k: string): unknown => {
      const v = localStorage.getItem(PREFIX + k);
      return v === null ? undefined : JSON.parse(v);
    };

    return {
      async get(keys?: string | string[] | null) {
        const list =
          keys == null
            ? Object.keys(localStorage)
                .filter((k) => k.startsWith(PREFIX))
                .map((k) => k.slice(PREFIX.length))
            : Array.isArray(keys)
              ? keys
              : [keys];
        const out: Record<string, unknown> = {};
        for (const k of list) {
          const v = read(k);
          if (v !== undefined) out[k] = v;
        }
        return out;
      },
      async set(items: Record<string, unknown>) {
        const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
        for (const [k, v] of Object.entries(items)) {
          changes[k] = { oldValue: read(k), newValue: JSON.parse(JSON.stringify(v)) };
          localStorage.setItem(PREFIX + k, JSON.stringify(v));
        }
        setTimeout(() => onStorageChanged.fire(changes, area));
      },
      async remove(keys: string | string[]) {
        const changes: Record<string, { oldValue?: unknown }> = {};
        for (const k of Array.isArray(keys) ? keys : [keys]) {
          changes[k] = { oldValue: read(k) };
          localStorage.removeItem(PREFIX + k);
        }
        setTimeout(() => onStorageChanged.fire(changes, area));
      },
    };
  };
  const storageLocal = makeArea(PREFIX, 'local');
  const storageSync = makeArea('mock-sync:', 'sync');

  // chrome.bookmarks.move と同じく、同じフォルダ内では「取り除く前の位置」で index を数える
  const moveNode = (id: string, dest: { parentId?: string; index?: number }) => {
    const p = findParent(root, id);
    if (!p) throw new Error(`not found: ${id}`);
    const np = dest.parentId ? findByIdIn(root, dest.parentId) : p;
    if (!np?.children) throw new Error('invalid parent');
    const oldIndex = p.children!.findIndex((c) => c.id === id);
    const node = p.children![oldIndex];
    p.children!.splice(oldIndex, 1);
    let index = dest.index ?? np.children.length;
    if (np === p && index > oldIndex) index--;
    np.children.splice(index, 0, { ...node, parentId: np.id });
    mock.bookmarks.onMoved.fire(id, { parentId: np.id, index, oldParentId: p.id, oldIndex });
    return { ...node, parentId: np.id, index };
  };

  let nextMockId = 10000;
  const removeNode = (id: string) => {
    const p = findParent(root, id);
    if (!p) throw new Error(`not found: ${id}`);
    p.children = p.children!.filter((c) => c.id !== id);
    mock.bookmarks.onRemoved.fire(id, { parentId: p.id });
  };

  const mock = {
    bookmarks: {
      getTree: async () => [structuredClone(root)],
      get: async (ids: string | string[]) =>
        (Array.isArray(ids) ? ids : [ids]).map((id) => {
          const n = findByIdIn(root, id)!;
          const p = findParent(root, id);
          const { children: _c, ...rest } = n;
          return { ...rest, parentId: p?.id, index: p?.children?.findIndex((c) => c.id === id) };
        }),
      update: async (id: string, changes: { title?: string; url?: string }) => {
        const n = findByIdIn(root, id)!;
        if (changes.title !== undefined) n.title = changes.title;
        if (changes.url !== undefined && n.url !== undefined) n.url = changes.url;
        mock.bookmarks.onChanged.fire(id, changes);
        return { ...n };
      },
      getChildren: async (id: string) => structuredClone(findByIdIn(root, id)?.children ?? []).map((c) => {
        delete c.children;
        return c;
      }),
      move: async (id: string, dest: { parentId?: string; index?: number }) => moveNode(id, dest),
      getSubTree: async (id: string) => [structuredClone(findByIdIn(root, id)!)],
      create: async (d: { parentId: string; index?: number; title?: string; url?: string }) => {
        const p = findByIdIn(root, d.parentId);
        if (!p?.children) throw new Error('invalid parent');
        const n: MockNode = { id: String(nextMockId++), parentId: p.id, title: d.title ?? '' };
        if (d.url !== undefined) n.url = d.url;
        else n.children = [];
        p.children.splice(d.index ?? p.children.length, 0, n);
        mock.bookmarks.onCreated.fire(n.id, n);
        return { ...n, index: p.children.indexOf(n) };
      },
      remove: async (id: string) => removeNode(id),
      removeTree: async (id: string) => removeNode(id),
      onCreated: event(),
      onRemoved: event(),
      onChanged: event(),
      onMoved: event(),
      onChildrenReordered: event(),
      onImportBegan: event(),
      onImportEnded: event(),
    },
    storage: { local: storageLocal, sync: storageSync, onChanged: onStorageChanged },
    topSites: {
      get: async () => [
        { url: 'https://www.youtube.com/', title: 'YouTube' },
        { url: 'https://github.com/', title: 'GitHub' },
        { url: 'https://mail.google.com/', title: 'Gmail' },
        { url: 'https://zenn.dev/', title: 'Zenn' },
        { url: 'https://qiita.com/', title: 'Qiita' },
        { url: 'https://www.amazon.co.jp/', title: 'Amazon' },
      ],
    },
    tabs: {
      create: async ({ url }: { url: string }) => void window.open(url, '_blank'),
      update: async ({ url }: { url: string }) => void (location.href = url),
    },
    runtime: { id: undefined, getURL: (p: string) => p },
  };

  // コンソールから変更イベントを試すための操作（例: __mockBookmarks.remove('108')）
  const findParent = (n: MockNode, id: string): MockNode | undefined =>
    n.children?.some((c) => c.id === id) ? n : n.children?.map((c) => findParent(c, id)).find(Boolean);
  (globalThis as unknown as { __mockBookmarks: unknown }).__mockBookmarks = {
    remove(id: string) {
      const p = findParent(root, id);
      if (!p) return;
      p.children = p.children!.filter((c) => c.id !== id);
      mock.bookmarks.onRemoved.fire(id, { parentId: p.id });
    },
    move: (id: string, parentId: string, index: number) => moveNode(id, { parentId, index }),
    rename(id: string, title: string) {
      const n = findByIdIn(root, id);
      if (!n) return;
      n.title = title;
      mock.bookmarks.onChanged.fire(id, { title });
    },
  };

  const g = globalThis as unknown as { chrome?: Record<string, unknown> };
  g.chrome = Object.assign(g.chrome ?? {}, mock);
  console.info('[bookmarker] using chrome.* mock (dev server)');
}
