# ストア掲載用のメモ

## 画像

`bun run screenshots --theme "<Ninelooks のフォルダ>"` で `store/screenshots/<lang>/` に生成する（手順は [DEVELOPMENT.md](DEVELOPMENT.md)）。

## 掲載文（Store listing）

ストアの管理画面の「説明」にそのまま貼る。短い説明は manifest の `appDesc`（`public/_locales/*/messages.json`）がストアの概要として使われる。

### 日本語

**短い説明**（132 文字以内）

> ブックマークバーのフォルダの中を、グリッドやアイコンの並び、見出し付きのブロックで自由にレイアウトできる新しいタブです。

**詳しい説明**

```
新しいタブを上書きする拡張機能です。
Chrome のブックマークバーは書き換えません。新しいタブの中に、フォルダを開いたときの中身を自由にレイアウトできるブックマークバーを表示します。
ブックマーク自体は Chrome のものをそのまま使うので、ほかの端末との同期もいつもどおりです。

■ フォルダの中を、見やすく並べられます
・リスト / グリッド / アイコンの並びを、ブロックごとに切り替えられます。
・見出しを付けて、ブロックで整理できます。
・よく使うものに背景色を付けて、目立たせられます。

■ 右クリックとドラッグで直感的に操作できます
・右クリックで、表示の切り替え、名前の変更、背景色の設定ができます。
・ドラッグで並べ替えられます。フォルダやバーへの移動もそのままできます。
・右ボタンを押したまま動かすと、まとめて選択して、まとめて移動できます。
・Ctrl+Z で元に戻せます。

■ 新しいタブとしても使えます
・Chrome の既定の検索エンジンで検索できます。
・お気に入り（よく使うサイト、または自分で登録したもの）を並べられます。
・今日の Google ロゴを表示します。
・右上に、自分で並べられるリンクとランチャーを置けます。
・使っている Chrome テーマの背景を、そのまま取り込めます。

■ そのほか
・日本語 / English / 简体中文 / 繁體中文 / 한국어 に対応しています。
・全データをバックアップして、別の PC へ移行できます。

■ プライバシー
・アフィリエイトリンクや広告は一切使用していません。
・ブックマークや閲覧履歴を外部に送信・収集することはありません。
```

### English

**Short description** (132 characters max)

> A new tab page that lets you freely lay out what's inside your bookmarks bar folders — grids, icon rows, and titled blocks.

**Detailed description**

```
This extension replaces your New Tab page.
It does not change Chrome's own bookmarks bar. Instead, the new tab shows a bookmarks bar where you can freely lay out what you see when you open a folder.
It uses Chrome's own bookmarks as they are, so syncing across your devices works just as before.

■ Arrange folder contents the way you like
・Switch each block between list, grid, and icon layouts.
・Add titles to organize bookmarks into blocks.
・Give frequently used bookmarks a background color to make them stand out.

■ Intuitive right-click and drag
・Right-click to change the layout, rename, or set a background color.
・Drag to reorder. Moving into folders or onto the bar works too.
・Hold the right mouse button and drag to select several bookmarks and move them together.
・Undo with Ctrl+Z.

■ A full new tab page, too
・Search with Chrome's default search engine.
・Show shortcuts (your most visited sites, or your own list).
・Show today's Google logo.
・Place your own links and a launcher at the top right.
・Import the background of the Chrome theme you're using.

■ Also
・Available in 日本語 / English / 简体中文 / 繁體中文 / 한국어.
・Back up all your data and move it to another PC.

■ Privacy
・No affiliate links and no ads.
・Your bookmarks and browsing history are never sent or collected.
```

## 謝辞（ストアの説明欄には入れない）

スクリーンショットの背景に Chrome テーマ「Ninelooks」（作者: 2dbonsai）を使っている場合の謝辞。
**ストアの説明欄には書かない**: 2026-12-02、説明欄末尾の謝辞が「キーワード スパム（Yellow Argon）」として却下された。
他のアイテム名・作者名は無関係なキーワードと見なされる。謝辞は README（README.md・README.ja.md の「Acknowledgments / 謝辞」）に置いている。

| 言語 | 文 |
| --- | --- |
| ja | スクリーンショットの背景は Chrome テーマ「Ninelooks」（作者: 2dbonsai）を使用しています。 |
| en | Screenshots use the Chrome theme "Ninelooks" by 2dbonsai. |
| zh_CN | 截图背景使用了 Chrome 主题“Ninelooks”（作者：2dbonsai）。 |
| zh_TW | 螢幕截圖的背景使用 Chrome 主題「Ninelooks」（作者：2dbonsai）。 |
| ko | 스크린샷 배경에는 Chrome 테마 "Ninelooks"(제작자: 2dbonsai)를 사용했습니다. |

## 審査の入力欄の下書き（Privacy practices タブ）

管理画面には英語の欄を貼る。日本語は内容の確認用。

### Single purpose（単一の目的）

**en**

> Ideal Bookmark Bar replaces the New Tab page with a page for opening the user's bookmarks quickly. It shows the Chrome bookmarks bar and lets the user arrange folder panels (list, grid or icons), with a search box and shortcut tiles on the same page. All features serve this one purpose: getting to bookmarked and frequently used sites from the New Tab page.

**ja**

> 新しいタブのページを、ブックマークを素早く開くためのページに置き換えます。Chrome のブックマークバーを表示し、フォルダのパネルの並べ方（リスト・グリッド・アイコン）を利用者が整えられます。同じページに検索欄とショートカットのタイルがあります。どの機能も「新しいタブからブックマークやよく使うサイトへすぐ行く」という一つの目的のためのものです。

### Permission justification（権限ごとの理由）

| 権限 | en | ja |
| --- | --- | --- |
| `bookmarks` | Reads the user's bookmarks to show the bookmarks bar and folder panels, and moves or renames bookmarks when the user drags them or edits a name. | ブックマークバーとフォルダのパネルを表示するために読み、利用者がドラッグや名前の変更をしたときにブックマークを移動・変更する。 |
| `favicon` | Shows site icons next to bookmarks and shortcut tiles, using Chrome's local favicon cache (`_favicon`). No external icon service is used. | ブックマークとタイルの横にサイトのアイコンを出す。Chrome 内のアイコンのキャッシュ（`_favicon`）を使い、外部のアイコンのサービスは使わない。 |
| `storage` | Saves the user's settings (panel layout, colors, background, shortcut tiles, top-right links, language, font). The shortcut tiles and top-right links use `storage.sync` so they follow the user's Chrome sync. | 設定（パネルの配置・色・背景・ショートカット・右上のリンク・言語・フォント）を保存する。ショートカットと右上のリンクは `storage.sync` で Chrome の同期に乗る。 |
| `search` | The search box on the New Tab page sends the query to the user's default search engine through `chrome.search.query`, the same as Chrome's own New Tab page. The extension does not read or store the query. | 新しいタブの検索欄の語を `chrome.search.query` で既定の検索エンジンに渡す（Chrome 本来の新しいタブと同じ動作）。語を読み取ったり保存したりしない。 |
| `topSites` | Shows the user's most visited sites as shortcut tiles when the user chooses "Most visited sites". The list is only displayed on the page. Only the URLs the user chooses to hide are saved (in `storage.sync`) so that they stay hidden; nothing is sent to the developer. | ショートカットで「よく使うサイト」を選んだとき、その一覧をタイルとして表示する。表示するだけで、保存するのは利用者が「非表示」にした URL だけ（`storage.sync`）。開発者へは送らない。 |
| host `https://www.google.com/*` | Fetches today's Google Doodle (the logo above the search box) from `https://www.google.com/async/ddljson`. The request is a plain GET without cookies and contains no user data. | 検索欄の上に出す今日の Google ロゴ（Doodle）の情報を `https://www.google.com/async/ddljson` から取得する。Cookie を付けない GET で、利用者のデータは含まない。 |

### Remote code（リモートコード）

**en**

> No, I am not using remote code. All JavaScript is bundled in the package. The extension does not load external scripts and does not use eval() or new Function(). The only network response it processes is JSON metadata for the Google Doodle, which is parsed as data and never executed.

**ja**

> リモートコードは使っていない。JavaScript はすべてパッケージに含めてあり、外部のスクリプトを読み込まず、eval() や new Function() も使わない。通信で受け取るのは Doodle の情報（JSON）だけで、データとして読むだけで実行しない。

### Data usage（データの使用の申告）

収集するデータの種類のチェックは **すべて付けない**。理由: 開発者や第三者のサーバへ利用者のデータを送らないため（下の説明を参照）。その下の 3 つの宣誓（第三者への販売・譲渡をしない／単一の目的と無関係な用途に使わない／信用力の判断や融資に使わない）にはチェックを付ける。

説明（掲載ページやプライバシーポリシーと内容を揃える）:

**en**

> Ideal Bookmark Bar does not collect, sell or share user data. It has no analytics, no tracking and no server of its own.
>
> - Bookmarks, most visited sites and favicons are read through Chrome's APIs and are only displayed on the New Tab page.
> - Settings are saved with `chrome.storage`. The shortcut tiles (including the list of hidden sites) and the top-right links use `chrome.storage.sync`, so Chrome syncs them across the user's own devices when Chrome sync is on. This data goes through Chrome sync only; the developer cannot access it.
> - The background image is stored locally in the browser (IndexedDB).
> - Network requests: (1) about once a day, a GET request without cookies to `https://www.google.com/async/ddljson` to get today's Google Doodle, followed by loading the Doodle image from Google; (2) if the user sets a background image by URL, the image is loaded from that URL; (3) searches from the search box go to the user's default search engine through Chrome. No personal data is added to these requests.
> - Export and import of settings use a local file chosen by the user.

**ja**

> 利用者のデータを収集・販売・共有しない。分析やトラッキングは入れておらず、独自のサーバも無い。
>
> - ブックマーク・よく使うサイト・アイコンは Chrome の API で読み、新しいタブに表示するだけ。
> - 設定は `chrome.storage` に保存する。ショートカット（非表示にしたサイトの一覧を含む）と右上のリンクは `chrome.storage.sync` を使うので、Chrome の同期がオンなら利用者自身の端末の間で同期される。Chrome の同期を通るだけで、開発者は見られない。
> - 背景の画像はブラウザ内（IndexedDB）に保存する。
> - 通信: (1) 1 日 1 回程度、今日の Google ロゴのために `https://www.google.com/async/ddljson` へ Cookie なしの GET を送り、ロゴの画像を Google から読み込む。(2) 背景の画像を URL で指定した場合は、その URL から読み込む。(3) 検索欄の検索は Chrome を通して既定の検索エンジンへ送られる。どれにも個人の情報は付け足さない。
> - 設定の書き出し・読み込みは、利用者が選んだローカルのファイルで行う。

### Privacy policy URL

管理画面にはこの URL を入れる:

https://github.com/mujurin1/ideal-bookmark-bar/blob/main/docs/PRIVACY.md

（日本語版: https://github.com/mujurin1/ideal-bookmark-bar/blob/main/docs/PRIVACY.ja.md）
