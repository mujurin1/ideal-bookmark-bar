# 開発メモ

利用者向けの説明は [README.md](../README.md)（英語）/ [README.ja.md](../README.ja.md)（日本語）を参照。ここは開発者向け。

## 必要なもの

- [Bun](https://bun.sh/) 1.4 以降
- Google Chrome（または Chromium 系ブラウザ）

## コマンド

```sh
bun install
bun run build        # 型チェック（TypeScript 7）→ dist/ に出力
bun run dev          # vite build --watch（dist/ を自動で再ビルド）
bun run serve        # vite の dev サーバ（chrome.* はモック。ダミーのブックマークで見た目を確認できる）
bun run typecheck    # tsc --noEmit（src と tests）
bun run test         # 純粋関数のテスト（tests/*.test.ts を bun で実行）
bun run package      # ビルド → ストア提出用の zip（下記）
```

## ストア提出用の zip

`bun run package` でビルドしてから、`dist/` の中身を `store/ideal-bookmark-bar-<version>.zip` に固める（`manifest.json` が zip のルートに来る）。

- version は `public/manifest.json` の `version`。公開済みのものと同じ番号では再提出できないので、提出前に上げる
- `.map`・ドットファイル・`Thumbs.db` などは入れない（入れたファイルの一覧と除外したものが表示される）
- 依存は増やさず、`node:zlib` で zip を書いている（Windows でもそのまま動く）
- ビルド済みなら `bun run package --skip-build`
- 審査の入力欄の下書きは [STORE.md](STORE.md)、ストアの詳しい説明は [store/](store/)（`<lang>.txt`）、プライバシーポリシーは [PRIVACY.md](PRIVACY.md) / [PRIVACY.ja.md](PRIVACY.ja.md)

## ストアの更新（画像の撮影 → ダッシュボード）

ストア作業はスクリプト 2 本。どの言語にどの画像セット（`demo`：デモデータ / `mine`：本人のブックマーク）を使うか、
デモをテーマ付きで撮る言語、全言語向けに使う言語は `scripts/store-config.ts` の 1 か所で決める（今は ja だけ mine・テーマ付き、全言語向けは en のデモ）。

```sh
bun run screenshots          # ストアに出す画像を全部撮る（全言語のデモ ＋ ja の --mine）。下記「ストア用の画像」
bun run store --dry-run      # ダッシュボードを読むだけで、何をするかを表示
bun run store                # zip を作る → アップロード → 説明と画像の差し替え → 下書き保存
bun run store --submit       # ↑のあと、変更の要約を出して y/N を聞き、y なら「審査のため送信」まで
```

`bun run store` は、ログイン済みの Chrome（`--remote-debugging-port=9222 --user-data-dir=C:\Users\R\.chrome-store-profile`、閉じていれば起動する）を操作する。

1. `bun run package` で zip を作る（`--skip-build` でビルドを省く。`--dry-run` では作らない）→ 下書きのバージョンが違えばアップロード
2. ダッシュボードに登録済みの各言語: `docs/store/<lang>.txt` があれば説明を置き換え（無い言語は触らない）、
   ローカライズ版スクリーンショットを `store-config.ts` の画像セット（`store/screenshots/<lang>/` か `store/screenshots-mine/<lang>/`）の 5 枚に置き換える（未登録なら追加）
3. 全言語向けスクリーンショットを en のデモに置き換える。プロモーション タイル（小）・マーキーは登録済みのときだけ置き換える
4. 「下書きとして保存する」→ 読み直して言語ごとの状態（説明・画像が手元と同じか）を表示

- `--only package|listing`、`--lang ja,en`（掲載情報の言語を絞る）、`--global-lang en`（全言語向けに使う言語）
- 説明が同じ欄・画素まで同じ画像の欄はスキップするので、何度走らせてもよい。画面は `tmp/store/run-*.png` に残る
- 「審査のため送信」は `--submit` を付けてターミナルで `y` と答えたときだけ押す（確認のダイアログの「自動で公開する」などのチェックは変えず、表示だけする）。
  公開設定・販売地域・プライバシーなどには触らない

## 拡張機能として読み込む

1. `bun run build`（または `bun run dev`）
2. `chrome://extensions` で「デベロッパー モード」をオンにする
3. 「パッケージ化されていない拡張機能を読み込む」→ `dist/` を選ぶ
4. 新しいタブを開き、「新しいタブページを変更しますか？」には「変更を保持」

`bun run dev` 中は、再ビルド後に新しいタブを開き直すだけで反映される。
`manifest.json` や `_locales` を変えたとき、権限を増やしたときは `chrome://extensions` で再読み込みが必要。

## 見た目の確認は実際の拡張で行う

- Chrome は拡張機能のページに `body { font-size: 75%; font-family: system-ui }` を自動で注入する。
  `styles.css` の `body { font-family: inherit; font-size: inherit; }` で打ち消しているが、
  モックの dev サーバ（`bun run serve`）ではこれが再現しないので、文字の見た目は `dist` を読み込んだ Chromium で確認する。
- Playwright なら `chromium.launchPersistentContext('', { channel: 'chromium', args: ['--disable-extensions-except=<dist>', '--load-extension=<dist>'] })`
  で読み込み、`chrome://newtab/` を開く（headless でも動く）。テスト用のブックマークは `chrome.bookmarks.create` で作れる。
  言語の確認は `--lang=en-US` / `--lang=zh-CN` などで起動する。ユーザー本人のプロファイルは使わない。
- dev サーバではブラウザのコンソールから `__mockBookmarks.remove(id)` / `move(id, parentId, index)` / `rename(id, title)` で
  ブックマークの変更イベントを試せる。モックのストレージは `localStorage`（`mock-storage:*` / `mock-sync:*`）。

## ClearType（文字がにじまない条件）

Windows の Chrome は、文字の下が合成レイヤーで半透明になっていると ClearType を切ってグレースケールで描く（細く薄く見える）。
パネル・メニュー・ポップオーバーなど文字を載せる要素では次を守る。

- `backdrop-filter`、`opacity < 1`、`transform`（アニメーション含む）、`will-change` を文字の親に使わない
- 位置は整数 px に丸める（小数位置だと切れることがある）
- 背景は不透明色、またはテーマ色を白に混ぜた不透明の混色（`color-mix`）。rgba の背景色そのものは同じレイヤーに描かれるので問題ない
- ドラッグ中のプレビューと挿入線は例外として半透明でよい

## 多言語対応

- 文字列は `src/i18n/en.ts` が基準。キーを追加したら `ja.ts` / `zh_CN.ts` / `zh_TW.ts` / `ko.ts` にも足す（足りないと型エラー）。
- 使うときは `t('key', { n })`。言語は `chrome.i18n.getUILanguage()` から自動で決め、設定で上書きできる（storage.local の `lang`）。
- 拡張の名前と説明は `public/_locales/<lang>/messages.json`（`__MSG_appName__` / `__MSG_appDesc__`）。説明は 132 文字以内。
- `tests/i18n.test.ts` で全言語のキーと `{…}` の名前がそろっていることを確認している。

## データの持ち方

```ts
// chrome.storage.local
layout[folderId] = {
  width?: number,
  breaks: { anchor: string /* ブックマーク ID */, mode: 'iconRow' | 'list' | 'grid', columns?: number, title?: string }[],
  snapshot: string[],   // 前回描画時の直下の子 ID 並び
}
decor[bookmarkId] = { bg?: 'red' | 'orange' | 'yellow' | 'green' | 'blue' | 'purple' | 'gray' }
bg    = { source, url?, position, size, repeat, fromTheme?, rev }   // 画像は IndexedDB
theme = { name, colors, hasAttribution, rev }                       // attribution 画像は IndexedDB
font  = { family /* '' = 言語ごとの既定 */, panelSize, barSize }
ntp   = { search, fav, logo, settingsTab }
lang  = 'en' | 'ja' | 'zh_CN' | 'zh_TW' | 'ko'                     // 無ければ自動
doodle = { date, fetchedAt, doodle }                               // 今日のロゴのキャッシュ（書き出しには含めない）
// chrome.storage.sync
favorites = { v, n }, favorites_0..n-1 = JSON 文字列の断片            // 自分のお気に入りと非表示リスト
corner    = { v, n }, corner_0..n-1                                   // 右上のリンク置き場（link / group）
```

区切りは「anchor の項目から次の区切りの直前まで」が 1 ブロック。フォルダを描画するたびに、
削除された anchor を snapshot をたどって次の現存項目へ付け替える修復を行う（`src/lib/repair.ts`）。

## 拡張 ID が変わるときのデータ移行（ストア公開時など）

データは拡張 ID ごとに保存されるので、manifest の `key` を入れて ID が変わると、これまでのデータは見えなくなる。次の手順で移す。

1. 今の拡張で、設定 →「データ」→「書き出し」（`ideal-bookmark-bar-YYYYMMDD.json`）
2. Chrome Web Store の公開鍵を `public/manifest.json` の `"key"` に入れて `bun run build`
3. `chrome://extensions` で再読み込み（ID が変わる。ブックマーク自体は Chrome のものなので変わらない）
4. 新しい ID の拡張で、設定 →「データ」→「読み込み…」で 1 のファイルを選ぶ

ブックマークの ID は同じプロファイルなら変わらないので、レイアウトもそのまま戻る。

`public/manifest.json` には公開鍵（`key`）が入っていて、開発版の ID はストア版と同じ `cknankliclmdfhemgldjmkcapgffodhc` になる。ストアは `key` を受け付けないので、`bun run package` は zip の manifest.json から `key` を外す。

## ファイル構成

```
public/manifest.json         MV3 マニフェスト（そのまま dist/ にコピー）
public/_locales/             拡張の名前と説明（en / ja / zh_CN / zh_TW / ko）
newtab.html                  エントリ
src/main.tsx, App.tsx
src/i18n/                    辞書（en が基準）と t()
src/lib/bookmarks.ts         chrome.bookmarks → Solid store（変更イベントを購読）
src/lib/layout.ts            レイアウト store と保存
src/lib/repair.ts            データモデルと修復・ブロック分割（純粋関数）
src/lib/ops.ts               右クリック操作・ドロップ時の区切りの扱い（純粋関数）
src/lib/dnd.ts               HTML5 ドラッグ＆ドロップの共通部分（ページ内のドラッグの識別・リンクとしてのデータ・setDragImage。dndPure.ts が純粋関数）
src/lib/drag.ts              バー・パネルの項目のドラッグと、リンクを落としたときのブックマークの作成
src/lib/linkDrop.ts          リンクを落としたときの振り分け（右上 → バー・パネル → お気に入り）。favDrop.ts がお気に入りのドロップ先の判定
src/lib/rangeSelect.ts       右ドラッグでの範囲選択
src/lib/history.ts           元に戻す / やり直す（undoPlan.ts が純粋関数）
src/lib/background.ts        背景画像（IndexedDB）とテーマ取り込み
src/lib/favorites.ts         お気に入り（favPure.ts が純粋関数）
src/lib/corner.ts            右上のリンク置き場（cornerPure.ts が純粋関数、cornerDrop.ts がドロップ先の判定）
src/lib/doodle.ts            今日のロゴ（doodlePure.ts が純粋関数）
src/lib/backup.ts            全データの書き出し / 読み込み（backupPure.ts が純粋関数）
src/lib/font.ts, ntp.ts      文字・表示の設定
src/lib/ui.ts                開いているメニューなどの一時状態
src/components/              画面の部品
src/dev/mockChrome.ts        dev サーバ用 chrome.* モック（本番ビルドには含まれない）
scripts/package.ts           ストア提出用の zip
scripts/store.ts             ストアのダッシュボードの更新（CDP で操作）
scripts/store-config.ts      ストアの言語ごとの画像セット（demo / mine）・テーマ・全言語向けの言語・説明のファイル（screenshots と store で共通）
scripts/screenshots.ts       ストア用画像の撮影（引数の処理と全体の流れ）
scripts/screenshots/         config.ts（パス・言語・オプション）/ demoData.ts（言語ごとのデモデータ）/
                             assets.ts（自作の背景・アイコン・プロモーションタイル）/ browser.ts（起動・ファビコンのキャッシュ・撮影の共通処理）/
                             scenes.ts（範囲選択のドラッグ・右上へのドラッグの場面と、重ならない位置探し）/
                             demo.ts（デモデータで撮る）/ mine.ts・mineLib.ts（--mine：本人のデータで撮る）
tests/                       純粋関数のテスト（fixtures/ に Doodle の実際の応答）
docs/STORE.md                ストアの審査の入力欄の下書き（単一の目的・権限・データの使用など）
docs/store/<lang>.txt        ストアの詳しい説明（そのまま貼れる本文。bun run store が使う）
```

## ストア用の画像（スクリーンショット・プロモーションタイル・アイコン）

```sh
bun run screenshots                       # ストアに出す画像を全部（全言語のデモ ＋ ja の --mine。store-config.ts の割り当て）
bun run screenshots ja en                 # デモだけ、言語を絞る
bun run screenshots --skip-build          # ビルドを省く
bun run screenshots --theme "<Chrome テーマのフォルダ>"   # デモを全言語そのテーマの背景と色で撮る（環境変数 IBB_THEME でも可）
```

### 自分のブックマークとデータで撮る（--mine）

```sh
bun run screenshots --mine                                # 既定（下記）で ja を撮る → store/screenshots-mine/ja/
bun run screenshots --mine en --open "ゲーム/ゲームサイト"   # 言語や開くフォルダを指定
```

- `--bookmarks`（既定: `%LOCALAPPDATA%\Google\Chrome\User Data\Default\Bookmarks`）を読み、一時プロファイルに同じブックマークの木を作る。
  本人のプロファイルは読むだけ（Chrome が起動中でもよい）。
- `--data`（既定: ダウンロードフォルダで一番新しい `ideal-bookmark-bar-*.json`）を、ブックマークの ID を付け替えてから
  拡張の「読み込み」と同じ経路で入れる。無ければ止まるので、先に設定の「データ」タブで書き出しておく。
- `--theme`（既定: Preferences の `extensions.theme.pack`）は、書き出しにテーマも背景画像も無いときだけ使う。
- `--open`（既定: `ゲーム/ゲームサイト`）はバーのフォルダ名 / サブフォルダ名のパス。見つからなければ候補のフォルダ名を出して止まる。
- 撮る場面: 1 パスを開いた状態 / 2 一番深いパネルの右クリックメニュー / 3 フライアウトの 3 件を範囲選択し、親のパネルのアイコン列（グリッド / リスト）の末尾へドラッグ中 / 4 バーのフォルダのパネルから右上のグループのパネルへドラッグ中（`--corner-folder` でフォルダを指定。既定は「ゲーム」、無い・重なる場合は左から自動。ドラッグするのはパネルの一番上の URL の項目）/ 5 設定。
- ファビコンは、写る可能性のある URL（パスのフォルダの中身・バー直下・お気に入り・右上のリンク）だけ事前に開く。ログには件数だけを出し、名前や URL は出さない。
- 出力には本人のデータが写るので共有しないこと（store/ は .gitignore 済み）。一時的に作る読み込み用のファイルは撮影後に消す。

- 初回は Playwright のブラウザが必要: `bunx playwright install chromium`
- 出力: `store/screenshots/<lang>/`
  - `1-panel.png` / `2-context-menu.png` / `3-range-drag.png` / `4-corner-drag.png` / `5-settings.png`（1280×800）
  - `promo-small-440x280.png`、`promo-marquee-1400x560.png`
  - `store/` は生成物（テーマの画像が写る）なので .gitignore 済み。コミットしない
- アイコン: `public/icons/icon{16,32,48,128}.png` も同じスクリプトが SVG から書き出す（manifest の `icons`。128 は絵 96×96 ＋余白 16px）
- 言語は拡張の設定では固定せず（「自動」のまま）、Chromium の `--lang` だけで切り替える。
- 仕組み: dist を `--load-extension` した Chromium（一時プロファイル）で、`chrome.bookmarks.create` と storage にデモデータを入れて撮る。
  ファビコンを出すため、最初にデモのサイトを一度開いてキャッシュさせる（ネットワークが必要）。
  ドラッグの場面は HTML5 のドラッグを `page.mouse` で行う。Playwright（Chromium）は要素の境目をまたぐ移動で dragover を送らないことがあり、
  止まっている間も dragover が繰り返し来ないので、`scenes.ts` の `dragMove` で最後に 1px 動かして戻し、その位置の dragover を出す（右上のグループに重ねて待つと開くのもこれで動く）。
  今日のロゴ（Doodle）は拡張の通常の取得で表示し、画像の読み込みを待ってから撮る（取得できなければ「ロゴが無い日」と同じく Google のロゴ）。
  ロゴを隠したいときは `--no-doodle`。
- 背景: `--theme` が無ければ、スクリプトが SVG で自作した背景画像（`store/.tmp/background.png`）を使う。
  `--theme` を使う場合、テーマのファイルは読むだけで、リポジトリにはコピーしない。謝辞は README（ストアの説明欄には書かない。[STORE.md](STORE.md) 参照）。
- 公式の規格: <https://developer.chrome.com/docs/webstore/images>
  （スクリーンショット 1280×800 または 640×400・最大 5 枚・角は四角でフチなし、小さいタイル 440×280、マーキー 1400×560、アイコン 128×128）
