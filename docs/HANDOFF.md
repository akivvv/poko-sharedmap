# 引き継ぎファイル

最終更新: 2026-06-13 / 作業引き継ぎ用

このファイルは、別のセッション・別の担当者がこのプロジェクトを引き継ぐための実務メモです。
全体仕様は [SPEC.md](SPEC.md) を、機能概要は [../README.md](../README.md) を参照。

---

## 1. このプロジェクトは何か

「ぽこあポケモン」(Switchのゲーム)の通信プレイ用 **共有マップツール**。
ゲーム画面のスクショから左下のミニマップを切り抜いてベース地図にし、メンバー全員で
ピン(ポケモンの住処・建物・アイテム)と、**ドット絵(ピクセルアート)** を共有する。

- 公開方法: **GitHub Pages**(静的SPA)+ **Firebase Realtime Database**(同期・保存)
- ログイン: **あいことば方式**(ハッシュをルームキーにする。アカウント不要)
- ビルド不要。`index.html` + `css/` + `js/*.js` の素のWeb。
- フォルダ: `D:\pg\AI\ClaudeCode\pokomap-web`(git管理済み・mainブランチ)

> 旧版 `D:\pg\AI\ClaudeCode\pokomap`(Node サーバー+単一ファイル版)は破棄済み。
> 現行は `pokomap-web` のみ。

---

## 2. 直近の大きな方針転換(重要)

このプロジェクトは仕様が何度も変わってきた。**最新の確定方針**は以下:

1. **AI画像生成は完全に廃止した。**
   当初は「ピン情報をAIプロンプト化 → 外部の画像生成AIでマップ画像を作る」だったが、
   - 安全フィルタ(第三者コンテンツ類似)で警告が出る
   - 生成画像は情報が欠落する・位置がズレる
   という問題から、**生成AIを噛ませず、アプリ内でドット絵を直接編集する**方式に転換。
   → AIプロンプト出力・生成マップ取込・レイヤー切替は**削除済み**。

2. **お絵描き = ピクセルアート直接編集に変更。**
   ベクター(ストローク)方式をやめ、ベース地図を **46×46 のドット格子**(`PK.GRID=46`、
   実測値)として扱い、セルを直接塗る方式にした。
   - データは `PK.state.pixels = { "gx,gy": "#rrggbb" }` の**共有1レイヤー**。
   - ラベル・作者・オブジェクト単位の概念はなし。「みんなで1枚のドット絵を塗る」。
   - 色はカラーピッカーで自由選択。消しゴムはセル消去。
   - 塗った結果がそのまま完成マップ。**PNG出力** が成果物(ベース地図+ドット+任意でピン)。

3. **46×46 の根拠**: 切り抜いたベース地図(484px)の色変化間隔を解析したら
   1ドット≈10.5px・約46ドット四方だった(ユーザーが46×46と確認)。

---

## 3. 現在の状態

**ピクセルアート方式への作り替えは完了し、ブラウザ動作確認済み(2026-06-13)。**
確認済み: スクショ切り抜き(484px正方形)/ セル塗り・消しゴム・カラーピッカー /
PNG合成(ベース+ドット格子整列を目視確認)/ JSON(pixels含む)/ リロード復元(64セル)/
初期viewモードで誤タップしない / スマホ390px幅で全要素が画面内。コンソールエラーなし。
SPEC.md・README.md もピクセル方式に更新済み。

> 残るのは (1) Firebase実接続での同期確認(ローカルお試しモードのみ検証済み)、
> (2) 実機スクショでの切り抜き枠ズレ確認、(3) ユーザー側のFirebase設定+GitHub公開。

### 直前に行った変更(コミット前・作業ツリーにある)
- `js/backend.js` — `drawings`/`genMap` を廃止、`pixels`(savePixels/clearPixels)に置換。
  ログ・日次スナップショットも pixels 対応に更新。
- `js/core.js` — state を pixels 方式に変更、`GRID: 46` 追加、`drawings/genMap/mapLayer` 削除。
- `js/mapview.js` — `currentImage()` を baseImage 固定に、オーバーレイ条件を `showPixels` に。
- `js/draw.js` — **全面書き換え**。ピクセルエディタ(セル塗り・消しゴム・カラーピッカー・
  格子線表示・表示トグル・全消去)。
- `js/clip.js` — 生成マップ取込・レイヤー切替・地図2スロットを削除。ベース地図のみに簡素化。
- `js/export.js` — AIプロンプト削除。JSON(pixels含む)とPNG(完成マップ合成)に。
- `js/main.js` — watch の `drawings/genMap` を `pixels` に、loadMapImage を baseMap 専用に。
- `index.html` — ヘッダーから「🤖 AIプロンプト」ボタン削除。
- `js/pins.js` — 末尾の `PK.draw.renderListItems` 呼び出しを削除(ピクセル方式では不要)。

### まだ直っていない可能性がある箇所(要確認)
- **`index.html` 内のピン編集ダイアログ**は「ピン拡張担当」エージェントが編集した版。
  絵文字欄(`#pinEmoji`)・住民セクション(`#residentsSection` 等)が入っている。pins.js と整合しているはず。
- `docs/SPEC.md` は**まだベクター方式の記述のまま**。ピクセル方式へ書き換えが必要(§6, §10, §11)。
- `README.md` もお絵描き・AI連携の記述が古い。更新が必要。
- `js/pins.js` / `js/dex.js` のヘッダーコメントや TODO にベクター時代の記述が残っている可能性。

---

## 4. 次にやること(順番)

1. **プレビューで動作確認**(最優先)
   - `node dev-server.js`(ポート3001)→ `http://localhost:3001`
   - Firebase未設定なら「ローカルお試しモード」で起動(localStorage、共有なし)。あいことば+名前を入れて入る。
   - 確認項目:
     - スクショ取り込み(`docs/images/input_image.jpg` で切り抜き枠がミニマップに合うか)
     - ✏️モードでセルが塗れるか・格子線が出るか・消しゴム・カラーピッカー・全消去
     - 👁️表示モードで誤タップしないか、📍ピンが従来通り動くか
     - PNG出力でベース+ドット+ピンが合成されるか、JSON出力に pixels が入るか
     - リロードで pixels が復元されるか(localStorage 永続化)
     - スマホ幅(375px)でレイアウト崩れがないか
   - 動作確認は preview_* ツール+`PK` グローバル(`window.PK`)経由のeval で行うとやりやすい。
     core.js 末尾あたりにデバッグ用フックは無いので、`PK.state` を直接読む。
2. **SPEC.md / README.md をピクセル方式に更新**
3. **動作OKを確認したらコミット**(現在 commit 5b2b729「ベクター描き込み版」の1個のみ)
4. (ユーザー作業)**Firebase 設定**(`firebase-config.js`)+ **GitHub push & Pages 有効化**

---

## 5. アーキテクチャ早見

```
index.html  … UI骨格。<script> で js/*.js を順に読み込み(core → backend → mapview
              → pins → dex → draw → clip → export → main)
css/app.css … 全スタイル。スマホは @media(max-width:800px)。
firebase-config.js … window.FIREBASE_CONFIG。null ならローカルお試しモード。
pokemon-list.json  … 図鑑308種 [{no,name,emoji}]。
dev-server.js … ローカル確認用の静的サーバー(本番はGitHub Pagesなので不要)。

js/core.js    … window.PK 名前空間。state(共有状態)、KINDS、GRID=46、pub/sub
                (PK.on/emit)、ユーティリティ(toast, escapeHtml, posWord, sha256hex 等)。
js/backend.js … ストレージ層。makeBackend→firebase版/local版。
                watch(onData) が {pins}|{pixels}|{baseMap} を流す。
                savePin/deletePin/clearPins, savePixels(patch)/clearPixels,
                setBaseMap, appendLog, saveDailySnapshot。
js/mapview.js … canvas描画・ズーム/パン・入力ルーティング。表示/ピン=タップ→
                PK.emit('map:tap',{x,y}画像px)。draw時=1本指ドラッグ→PK.draw.onStroke*。
                ピクセルレイヤーは PK.draw.renderOverlay 経由で描画。
js/pins.js    … ピンCRUD・編集ダイアログ・一覧。pokemonLocOf(no)=住処所在(単独/建物内包横断)。
                PK.kanaNorm(かな正規化)もここで定義。
js/dex.js     … 図鑑タブ。かな検索・内包バッジ。
js/draw.js    … ★ピクセルエディタ。PK.state.pixels を直接編集。
js/clip.js    … スクショ取り込み・切り抜き(#clipDialog)・ベース地図保存/DL。
                切り抜きプリセット CLIP_PRESET = {rx:32/1920, ry:562/1080, rSize:484/1920}。
js/export.js  … JSON出力・PNG出力(完成マップ合成)。
js/main.js    … 起動・あいことばログイン・モード管理(PK.setMode)・共通UI配線
                (メニュー/ボトムシート/タブ)。図鑑読込。
```

### データモデル(Firebase RTDB / localStorage 共通)
```
rooms/<sha256("pokomap:"+あいことば)>/
  meta:      { createdAt, createdBy }
  baseMap:   { dataUrl, width, height, name, updatedBy, updatedAt }
  pins/<id>: { x, y, kind('pokemon'|'landmark'|'item'), name, emoji, desc,
               residents?:[no...](建物に内包、最大20), author, authorId, createdAt }
  pixels/"gx,gy": "#rrggbb"           # 46×46ドットレイヤー(セルごと)
  log/<id>:  { ts, who, action, target }              # 追記専用・閲覧UIなし
  snapshots/<YYYY-MM-DD>: { pins, pixels, savedAt }    # 日次・14日保持・地図画像は含めない
```

### UIモード(誤タップ防止)
- `PK.state.mode`: `'view'`(初期・閲覧専用) / `'pin'` / `'draw'`。
- マップ左上のフローティング `#modebar` で切替。`PK.setMode(m)` が `PK.emit('mode', m)`。

---

## 6. 重要な決定事項・ハマりどころ

- **削除はせず非表示** という旧お絵描きの議論は、ピクセル方式化で**消滅**(オブジェクト概念が無くなったため)。
  ドットは消しゴムで普通に消す。全消去は「強制削除モード」ON時のみ(`#drawbar` の全消去ボタン)。
- **ピン重複チェック**: 1ポケモン1住処。単独住処ピンと「建物の内包(residents)」を横断して
  `pokemonLocOf(no)` が判定。建物には最大20匹。
- **ラベル名称**(確定): 「ポケモンの住処」「建物・名所」「アイテム・便利設備」。
- **かな検索**: `PK.kanaNorm` でひらがな→カタカナ正規化。「ぴか」→ピカチュウ。
- **切り抜き精度**: プリセット枠はスクショ1枚(input_image.jpg, 1920×1080)の実測。
  実機の別スクショでズレる可能性あり。ズレたら `clip.js` の `CLIP_PRESET` を調整。
- **Firebaseルール**(README記載): `rooms/$room` のみ read/write 許可、ルート一覧は遮断。
  あいことばのハッシュを知らない人は到達不可。APIキー公開は問題ない種類。
- **dev-server.js の MIME**: `.css` を追加済み(これが無いとCSSが application/octet-stream で当たらない)。
- **プレビューのスクショ**: ビューポートエミュレート時に縮小して写る既知の不具合あり。
  レイアウト確認は DOM 計測(getBoundingClientRect)で行うと確実。

---

## 7. サブエージェント構成(参考・前回の進め方)

大きな機能追加は「フェーズ0: 統合担当(メイン)がモジュール分割と土台 → フェーズ1: 複数エージェントが
ファイル所有制で並列実装 → フェーズ2: 統合担当が結合・検証」で進めた。
ファイルのヘッダーコメントに**API契約**を書いて、エージェント間はそれだけを信用させると衝突しない。
モデルは難所(座標系・入力)を高品質、定型UI/CRUDを Sonnet に割り当てた。

---

## 8. 参照画像(docs/images/)

| ファイル | 用途 |
|---|---|
| input_image.jpg | 想定スクショ(1920×1080)。左下にミニマップ。切り抜きプリセットの基準 |
| map_pattern1_areas.png | (旧AI方式の完成例。エリア枠) ※方式変更で参考のみ |
| map_pattern2_terrain.png | (旧AI方式の完成例。地形描き込み) ※ピクセル方式で再現したい見た目 |
| raster-demo.png | ベクター→ドット変換のデモ出力(検証用) |
