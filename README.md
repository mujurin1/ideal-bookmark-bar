# Bookmarker NewTab

新しいタブを上書きして Chrome のブックマークバーを再現し、フォルダを開いたときのパネルのレイアウト
（横に広いパネル、ブロック分け、見出し、個別ブックマークの強調）をカスタマイズできる Chrome 拡張機能（MV3）です。

- ブックマーク本体は `chrome.bookmarks` が唯一の正です。拡張が保存するのはレイアウト情報（区切り・幅・強調）だけです。
- 並び順は常に Chrome のブックマーク順です（並べ替えはブックマークマネージャで行います）。

## 必要なもの

- [Bun](https://bun.sh/) 1.4 以降
- Google Chrome（または Chromium 系ブラウザ）

## ビルドと読み込み

```sh
bun install
bun run build        # 型チェック（TypeScript 7）→ dist/ に出力
```

1. Chrome で `chrome://extensions` を開く
2. 右上の「デベロッパー モード」をオンにする
3. 「パッケージ化されていない拡張機能を読み込む」→ このリポジトリの `dist/` フォルダを選択
4. 新しいタブを開くと「新しいタブページを変更しますか？」と聞かれた場合は「変更を保持」を選ぶ

開発中は次のコマンドで `dist/` を自動再ビルドできます。再ビルド後は新しいタブを開き直すだけで反映されます
（`manifest.json` を変えたときだけ `chrome://extensions` で再読み込みしてください）。

```sh
bun run dev          # vite build --watch
```

### 推奨: 「常にブックマークバーを表示」をオフにする

この拡張はページ内にブックマークバーを描画するので、Chrome 本体のブックマークバーと二重に表示されます。
Chrome のメニュー →「ブックマークとリスト」→「ブックマーク バーを表示」をオフ（`Ctrl+Shift+B`）にしてください。
通常のページでは本体のバーが隠れ、新しいタブではこの拡張のバーが使われます
（拡張で上書きした新しいタブで本体バーがどう表示されるかは Chrome のバージョンにより異なる場合があります）。

## 使い方

- **バー**: フォルダをクリックでパネルを開く。開いている間は他のフォルダにホバーで切り替え。外側クリック / Esc で閉じる。
  入りきらない項目は右端の `»` に、「その他のブックマーク」は右端に表示されます。
- **リンク**: クリックで同じタブ、中クリック / Ctrl+クリックで新しいタブ。
- **サブフォルダ**: 右側にフライアウト表示（ホバー / クリック）。フライアウト内も同じレイアウト設定が効きます。
- **右クリック**: 「ブックマークマネージャで開く」。

### レイアウトの編集（右クリックとドラッグ）

| 操作 | 内容 |
| --- | --- |
| 項目を右クリック → 「リスト / グリッド / アイコン」 | その項目が属するまとまり全体の表示を切り替え（同じ表示・列数で見出しのない隣のまとまりとは合流） |
| パネル内で右ボタンを押したまま 5px 以上動かす | 範囲選択（同じフォルダ内の連続した項目）。離すと範囲のメニュー：表示の切り替えは範囲だけを 1 つのまとまりに、色の丸は範囲内すべてに、「範囲をまとまりにする」。Esc で取り消し |
| 項目を右クリック →「ここで区切る」 | その項目から新しいまとまりを開始（同じ表示） |
| 項目を右クリック →「まとまりを編集…」 | 見出し・表示・列数の変更、「↑ 上と結合 / ↓ 下と結合」（入れた先のまとまりの設定が残る） |
| 項目を右クリック → 色の丸 | 背景色（淡い 7 色、左端の斜線で解除） |
| 見出しをクリック | まとまりの折りたたみ（保存しない。開き直すと展開に戻る） |
| まとまりの余白・見出しを右クリック | まとまりの設定 |
| 項目を右クリック →「名前を変更…」 | その場で名前を変更（Enter / 外側クリックで確定、Esc で取り消し） |
| 選択（右ドラッグで作った範囲）| メニューを閉じても残る。選択中の項目を右クリックで範囲メニュー、左ドラッグで範囲ごと移動（ブロック全体なら表示と見出しも付いてくる）。Esc・選択外のクリック・パネルを閉じると解除 |
| 項目をドラッグ（5px 以上動かす） | 実際のブックマークの並び替え。線の位置に入る。フォルダの中央に重ねるとその中へ、重ねたまま待つとフライアウトが開く。Esc で取り消し |
| バーの項目をドラッグ | バー上の並べ替え、パネル / フライアウトへの移動。バーのフォルダや「その他のブックマーク」の中央に重ねると中へ、重ねたまま待つとそのパネルが開く。» に重ねて待つとはみ出しメニューが開く |
| パネル右端をドラッグ | パネル幅の変更（ダブルクリックで自動幅に戻す） |

### 設定（右下の ⚙ ボタン）

- **背景画像**: ファイル選択、ページへのドラッグ＆ドロップ、`Ctrl+V` で貼り付け、URL 指定。位置・サイズ・繰り返しを変更可能。
  画像は IndexedDB、表示設定は `chrome.storage.local` に保存されます。
- **テーマ**: Chrome テーマ拡張機能のフォルダを選ぶと、NTP 背景画像・アトリビューション画像（左下）・
  配置・繰り返し・色（`theme.colors`）を取り込みます。インストール済みテーマは
  `%LOCALAPPDATA%\Google\Chrome\User Data\Default\Extensions\<テーマID>\<バージョン>` にあり、そのまま選べます。
  選択には `<input webkitdirectory>` を使っています（`showDirectoryPicker` は Chrome の User Data 配下を拒否するため使わない）。
  「ファイルをアップロードしますか？」と確認されますが、送信はされず拡張内で読むだけです。
- **文字**: フォント、パネル / バーの文字サイズ（既定 12px）。
- **レイアウトデータ**: JSON の書き出し / 読み込み（区切り・見出し・幅・強調のみ）。

## データの持ち方

```ts
// chrome.storage.local
layout[folderId] = {
  width?: number,
  breaks: { anchor: string /* ブックマーク ID */, mode: 'iconRow' | 'list' | 'grid', columns?: number, title?: string }[],
  snapshot: string[],   // 前回描画時の直下の子 ID 並び
}
decor[bookmarkId] = { color?: string, bold?: boolean, badge?: string }
bg    = { source, url?, position, size, repeat, fromTheme?, rev }
theme = { name, colors, hasAttribution, rev }
```

区切りは「anchor の項目から次の区切りの直前まで」が 1 ブロックです。フォルダを描画するたびに、
削除された anchor を snapshot をたどって次の現存項目へ付け替える修復を行います（`src/lib/repair.ts`）。

## 開発

```sh
bun run serve        # vite の dev サーバ（chrome.* はモック。ダミーのブックマークで見た目を確認できる）
bun run typecheck    # TypeScript 7 (tsc) で型チェック
bun run test         # 区切り修復・右クリック操作・ドロップのロジックのテスト
```

dev サーバではブラウザのコンソールから `__mockBookmarks.remove(id)` / `move(id, parentId, index)` / `rename(id, title)`
でブックマーク変更イベントを試せます。モックのストレージは `localStorage`（`mock-storage:*`）です。

```
public/manifest.json         MV3 マニフェスト（そのまま dist/ にコピー）
newtab.html                  エントリ
src/main.tsx, App.tsx
src/lib/bookmarks.ts         chrome.bookmarks → Solid store（変更イベントを購読）
src/lib/layout.ts            レイアウト store と保存、エクスポート/インポート
src/lib/repair.ts            データモデルと修復・ブロック分割（純粋関数）
src/lib/background.ts        背景画像（IndexedDB）とテーマ取り込み
src/lib/ui.ts                開いているメニューなどの一時状態
src/lib/chromeApi.ts         favicon URL、特殊 URL を開く処理
src/lib/ops.ts               右クリック操作・ドロップ時の区切りの扱い（純粋関数）
src/lib/drag.ts              パネル内のドラッグ＆ドロップ
src/components/              BookmarkBar, Flyout(パネル/フライアウト), FolderPanel, Block, ContextMenus, DragLayer, Settings など
src/dev/mockChrome.ts        dev サーバ用 chrome.* モック（本番ビルドには含まれない）
```
