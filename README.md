# ⛏ MC Pack Updater（TypeScript / Electron 版）

![Downloads](https://img.shields.io/github/downloads/29kiyo/Mc-Pack-Updater-TypeScript-Ver/total?style=flat-square&label=Downloads&color=4c1)
![Latest Release](https://img.shields.io/github/v/release/29kiyo/Mc-Pack-Updater-TypeScript-Ver?style=flat-square&label=Latest)
![License](https://img.shields.io/github/license/29kiyo/Mc-Pack-Updater-TypeScript-Ver?style=flat-square)
![Build](https://img.shields.io/github/actions/workflow/status/29kiyo/Mc-Pack-Updater-TypeScript-Ver/build.yml?style=flat-square&label=Build)
![Last Commit](https://img.shields.io/github/last-commit/29kiyo/Mc-Pack-Updater-TypeScript-Ver?style=flat-square&label=Last+Commit)
![Release Date](https://img.shields.io/github/release-date/29kiyo/Mc-Pack-Updater-TypeScript-Ver?style=flat-square&label=Released)
![Platform](https://img.shields.io/badge/platform-Windows-blue?style=flat-square)
![Electron](https://img.shields.io/badge/electron-30-blue?style=flat-square)
![TypeScript](https://img.shields.io/badge/typescript-5.4-blue?style=flat-square)

[Python版](https://github.com/29kiyo/MC-Pack-Updater)

<table><tr>
<td><img src="assets/lightmode.png" alt="設定画面（ライトモード）" width="100%"></td>
<td><img src="assets/darkmode.png" alt="一覧画面（ダークモード）" width="100%"></td>
</tr>
<tr>
<td align="center">設定画面（ライトモード）</td>
<td align="center">一覧画面（ダークモード）</td>
</tr></table>

Minecraft の Mod / ResourcePack / Shader / Plugin を一括アップデートするツール。

オリジナルの Python(Tkinter) 版の機能を TypeScript + Electron に移植し、そのうえで画面（UI / UX）を作り直しました。
ボタンの配置や操作の流れはオリジナル版と異なります。機能は引き継いだうえで、更新前の確認・結果表・元に戻す・健全性チェックなどを追加しています。

## ダウンロード

→ **[Releases](../../releases)** から最新版をダウンロード

| ファイル | 説明 |
|---|---|
| `MC-Pack-Updater.zip` | 推奨。解凍してフォルダ内の `MC-Pack-Updater.exe` を実行 |
| `MC-Pack-Updater.exe` | 単体（portable）EXE。SmartScreenの警告が出る場合あり |
| `MC-Pack-Updater-Setup.exe` | インストーラー版。スタートメニューへの登録とアンインストールに対応（管理者権限は不要） |

`main` ブランチに push されるたびに **🔧 最新ビルド（自動）** というリリースが自動更新されます。動作確認用の最新ビルドが常時ここから取得できます。

### インストーラー版について

`MC-Pack-Updater-Setup.exe`（[Inno Setup](https://jrsoftware.org/isinfo.php) 製）を実行すると、通常のアプリと同じようにインストールできます。

- 既定では **管理者権限なし** で、ユーザーごとにインストールします（`%LOCALAPPDATA%\Programs\MC-Pack-Updater`）。開始時の確認で「すべてのユーザー用」を選ぶと `Program Files` へインストールできます
- スタートメニューに登録されます。デスクトップのショートカットは、インストール中の選択で作成できます（既定ではオフ）
- 日本語 / 英語に対応しています（Windows の言語に合わせて自動で選ばれます）
- 新しいバージョンのインストーラーをそのまま実行すると、**上書きでアップデート** できます（設定は引き継がれます）
- アンインストールは、Windows の「設定 → アプリ」から行えます。設定ファイル（`.mc_pack_updater_config.json`）と元に戻す履歴は、アンインストールしても削除されません

## 使い方

### Mod / ResourcePack / Shader

1. `MC-Pack-Updater.exe` を起動し、左のメニューで **Mod / パック** を開く
2. **設定タブ** で起動構成フォルダ、または mods / resourcepacks / shaderpacks の各フォルダを指定
   （フォルダはドラッグ＆ドロップでも指定できます。起動構成フォルダを選ぶと、各フォルダが自動で入力されます）
3. 更新先の **Minecraft バージョン** と **Mod Loader**、**ダウンロード元** を選ぶ
4. **「フォルダを読み込む」** で一覧に読み込む
5. **一覧タブ** で更新したいものにチェックを入れる（絞り込み・並べ替えもできます）
6. 必要に応じて、右のパネルでバージョンを個別に指定
7. **「選択を更新」**（種類ごと）または、設定タブの **「選択をすべて更新」**（Mod / ResourcePack / Shader まとめて）
8. 表示される確認画面で、**Minecraft のバージョンとローダーに間違いがないか** を確かめて **「更新する」**
9. 完了すると **結果表** が表示されます。Mod を更新した場合は、続けて **健全性チェック** の結果も表示されます

> ⚠ 起動構成フォルダを直接読み込んで使えますが、その起動構成がそのまま使えるとは限りません。念のためバックアップを取った後にアップデートしましょう（[元に戻せる更新](#元に戻せる更新)の機能もあります）。

### 更新前の確認

「選択を更新」を押すと、ダウンロードを始める前に、設定した更新先を確認する画面が出ます。

<img src="assets/confirm.png" alt="更新前の確認画面" width="60%">

- 更新先の **Minecraft のバージョン** と **Mod Loader**、対象の件数、更新方法（元のファイルを更新 / 別フォルダへ保存）を表示します
- バージョンの選び間違い（例: 1.21.4 のつもりで 1.21.1 を選んだまま）を、更新する前に防げます
- 古いファイルが取り除かれる設定のときは、その旨も表示します

### 結果表

更新やダウンロードが終わると、結果を表で表示します。

<img src="assets/result.png" alt="結果表" width="60%">

- 成功 / 変更なし（既に最新） / 失敗 を一覧にして、変更内容（例: `0.12.2 → 0.12.4`）と失敗の理由を表示します
- 失敗がある場合は、最初に失敗した項目だけを表示します（「失敗した項目だけ表示」で切り替え）
- 行の **「開く」** から、Modrinth / CurseForge のページを開けます。CurseForge で外部ツールからのダウンロードが許可されていない Mod も、ここから手動でダウンロードできます
- **「失敗した○件を再試行」** で、失敗した項目だけをもう一度実行できます

### 元に戻せる更新

アップデートで取り除いた・置き換えた古いファイルは、すぐには削除せず、アプリ専用の退避フォルダ（`%APPDATA%` 配下のアプリ用フォルダ内の `undo`）へ移します。追加したファイルと、同じ名前で上書きしたファイルも記録します。

- 結果表の **「この更新を元に戻す」**、または設定タブの **「更新を元に戻す...」** から取り消せます
- 追加したファイルは削除され、取り除いた・置き換えたファイルは元の場所へ戻ります
- 直近 10 回分の更新を保存します
- 戻す先に同じ名前のファイルがあるときは上書きせず、戻せなかった旨を表示して退避ファイルを残します
- バックアップモードのときは、元のファイルを変更しないため、この機能は使いません

### 健全性チェック

Mod の更新・ダウンロードがすべて終わると、`mods` フォルダを自動で調べ、起動できなくなる主な原因がないかを結果表に表示します。設定タブの **「健全性チェック」** から手動でも実行できます（ファイルは一切変更しません）。

| 検出するもの | 内容 |
|---|---|
| 重複 | 同じ Mod ID のファイルが複数入っている |
| 前提 Mod の不足 | 必須の前提 Mod が入っていない（Fabric API の内蔵モジュールなどは考慮） |
| ローダー違い | 選んだ Mod Loader 用ではない Mod が混ざっている |
| Minecraft バージョン | 対応していない可能性があるバージョン範囲の Mod |
| 読み取り不可 | 壊れた jar、Mod として読めない jar |

### 一覧の絞り込みと並べ替え

- 一覧の上の入力欄（`Ctrl+F` でも移動）に入力すると、名前やバージョンなどで絞り込めます。複数の語は空白区切りで AND 検索です
- 列の見出しをクリックすると並べ替えます（もう一度クリックで逆順）
- 絞り込み中は、**表示されている項目だけ** が選択・更新の対象になります

### ドラッグ＆ドロップ

ウィンドウにフォルダやファイルを落とすと、開いている画面に合わせて設定します。

| 開いている画面 | フォルダ | ファイル |
|---|---|---|
| Mod / パック → 設定 | `mods` / `resourcepacks` / `shaderpacks` という名前のフォルダは各欄へ。それ以外は起動構成フォルダとして扱い、中身を自動検出 | |
| Mod / パック → 名前で検索 | 保存先 | `.txt` `.csv` `.json` → Mod 名として読み込み |
| プラグイン → 設定 | `plugins` フォルダ | |
| プラグイン → 名前で検索 | 保存先 | `.txt` `.csv` `.json` → プラグイン名として読み込み |
| プラグイン → 種類の判定 | 判定するフォルダ | |
| 全体設定 | バックアップの出力先（バックアップモードが有効のとき） | |

### Plugin

1. 左のメニューで **プラグイン** を開く
2. **設定タブ** で `plugins` フォルダを指定
3. **Plugin Loader** でサーバーの種類を選ぶ
4. **「フォルダを読み込む」** でプラグイン一覧を表示
5. **一覧タブ** で更新したいプラグインにチェック（右のパネルでバージョンも指定できます）
6. **「選択を更新」**（または設定タブの **「選択をすべて更新」**）→ 確認画面 → **「更新する」**

> ⚠ プラグインはModrinthからダウンロードします。お使いのMinecraftサーバーのバージョンやPlugin Loader（Spigot / Paper / Purpur / Velocity等）で正常に動作するとは限りません。必ずバックアップを取ってからご使用ください。

> ⚠ Plugin Loaderに「すべて（自動）」を選択した場合、Plugin Loader用（Spigot/Paper等）とプロキシ用（Velocity/BungeeCord等）のプラグインが混在してダウンロードされる場合があります。サーバーの種類に合わせて適切なLoaderを選択することを推奨します。

### 名前で検索（Mod / ResourcePack / Shader）

Mod名やスラッグIDを直接指定して新規ダウンロードできます。

1. **Mod / パック → 名前で検索 → 入力** を開く
2. Mod名をカンマ区切りまたは改行で入力（txt / csv / json の読み込みやドロップも可）
3. 種類（Mod / ResourcePack / Shader）・Minecraft バージョン・Loader・保存先を選ぶ
4. **「一覧に追加」** で一覧に追加し、**「一覧」** タブで内容を確認して **「選択をダウンロード」**
5. Mod をダウンロードした場合は、完了後に健全性チェックが自動で実行されます

> ℹ 名前が完全一致しない場合は意図しないものがDLされる場合があります。スラッグIDを使うと確実です。必ず一覧で内容を確認してからダウンロードしてください。

### リスト出力

読み込んだMod / ResourcePack / Shader / Plugin の一覧をテキストファイルに出力できます。ファイル名は `MCバージョン_種別_yyyy-mm-dd_hh-mm-ss.txt`（プラグインはMCバージョンを含めません）で自動生成されます。

1. **一覧タブ**（またはプラグインタブ、名前で検索の一覧）で読み込みを完了させる
2. 一覧の上の **「リスト出力」** をクリック
3. 保存先を選択

### プラグインの名前で検索

プラグイン名を直接指定してModrinthからダウンロードできます。

1. **プラグイン → 名前で検索 → 入力** を開く
2. プラグイン名を入力（またはファイルから読み込む）
3. Plugin Loader・保存先を選ぶ
4. **「検索してダウンロード」**

### プラグインの種類の判定

プラグインフォルダ内のJARファイルが、Plugin Loader用・プロキシ用のどちらに対応しているかを確認できます。

1. **プラグイン → 種類の判定** を開く
2. フォルダを指定して **「判定する」** を実行
3. 各プラグインの対応Loaderと判定（Plugin Loader / プロキシ / 判定不明）が表示される

### バックアップモード

**全体設定** でバックアップモードを有効にすると、元のファイルを上書きせず別フォルダへ出力できます。

1. 左のメニューで **全体設定** を開く
2. 「バックアップモードを使う」をチェック
3. 「参照...」で出力先フォルダを選択
4. 通常通りアップデートを実行

アップデートを実行すると、出力先フォルダに以下の構造でファイルが保存されます。完了時の結果表には、保存先のフォルダが表示され、「保存先を開く」から開けます。

```
[出力先]/
  # 単体アップデート時（種類ごとに個別実行）
  ├─ v1.21.4_mod_2025-06-03_14-30-25/        ← Mod 単体（直下にJARを出力）
  ├─ v1.21.4_rp_2025-06-03_14-35-00/         ← ResourcePack 単体（直下にZIPを出力）
  ├─ v1.21.4_shader_2025-06-03_14-40-00/     ← Shader 単体（直下にZIPを出力）

  # 一括アップデート時（設定タブの「選択をすべて更新」）
  ├─ v1.21.4_2025-06-03_14-30-25/            ← Mod / ResourcePack / Shader 一括
  │    ├─ mods
  │    ├─ resourcepacks
  │    └─ shaderpacks

  # Plugin（常に直下に出力）
  └─ plugin_2025-06-03_14-30-25/
```

> 親フォルダ名はアップデート実行時の **バージョン・日付・時刻** で自動生成されます。実行のたびに別フォルダが作られるため上書きされません。

## 起動構成フォルダについて

`.minecraft` 内の起動構成フォルダ（例: `C:\Users\owner\AppData\Roaming\.minecraft\fabric\1.21.4`）を指定すると `mods/` `resourcepacks/` `shaderpacks/` を自動検出して一括読み込みできます。

## 対応ダウンロード元

| コンテンツ | サービス | APIキー |
|---|---|---|
| Mod / ResourcePack / Shader | Modrinth | 不要 |
| Mod / ResourcePack / Shader | CurseForge | 必要 |
| Plugin | Modrinth | 不要 |

### CurseForge APIキーの取得

設定タブの「取得方法」ボタンを押すとガイド（PDF）がOS標準のビューアで開きます。または [https://console.curseforge.com/](https://console.curseforge.com/) から取得してください。

## 対応 Mod Loader

| Loader | 最小MCバージョン |
|---|---|
| Fabric | 1.14 |
| Forge | 1.1 |
| NeoForge | 1.20.1 |

## SmartScreen の警告について

初回起動時に「Windows によって PC が保護されました」という警告が表示される場合があります。

これは本ツールが**悪質なソフトウェアであるということではありません**。以下の理由により、無名の配布者が作成したEXEファイルには自動的に警告が表示されます。

**原因**

- WindowsのSmartScreenは、ダウンロード数・配布実績が少ないEXEを「信頼の実績がない」と判断して警告を出す仕組みになっています
- `デジタル署名`を取得・適用していないため、発行元が「不明な発行元」と表示されます
- Electronでビルドしたexeも、署名なしの場合は同様に警告対象になります（インストーラー `MC-Pack-Updater-Setup.exe` も同様です）

**回避方法**

警告画面で「詳細情報」→「実行」をクリックすることで起動できます。

> 心配な方はソースコードをご確認ください。

## 機能一覧

- 起動構成フォルダを1つ指定で全自動検出（ドラッグ＆ドロップにも対応）
- Mod / ResourcePack / Shader それぞれ個別または一括アップデート
- **更新前の確認画面**（更新先の Minecraft バージョンとローダーを、実行の前に確認）
- **結果表**（成功 / 変更なし / 失敗、変更内容と失敗の理由、手動ダウンロード用のページを開く、失敗分の再試行）
- **元に戻せる更新**（古いファイルは削除せず退避し、更新を取り消せる）
- **Mod の健全性チェック**（重複・前提 Mod の不足・ローダー違い・Minecraft バージョン不一致・壊れた jar を、更新後に自動で検査）
- **一覧の絞り込みと並べ替え**
- **名前で検索**（Mod名 / スラッグIDを直接指定してダウンロード、.txt/.csv/.json 読込対応、ResourcePack / Shader にも対応）
- プラグインの一括アップデート（Modrinth）
- **プラグインの名前で検索**（プラグイン名指定でModrinthからダウンロード）
- **Plugin Loader選択**（Spigot / Paper / Purpur / Velocity等を個別指定、混在防止）
- **プラグインの種類の判定**（JARがPlugin Loader用・プロキシ用のどちらかを判定）
- **リスト出力**（Mod / ResourcePack / Shader / Plugin の一覧を .txt で出力、ファイル名は日時付きで自動生成）
- **バックアップモード**（元ファイルを上書きせず、バージョン・日付・時刻名のフォルダへ出力）
- バージョン個別指定（サイドパネル、選択内容はMod切替後も保持）
- 前提Mod・前提プラグインの自動ダウンロード（導入済みの前提 Mod は取得しない）
- 対応バージョンが見つからないファイルを取り除くオプション（元に戻せます）
- **並列処理**（同時実行数を全体設定で1〜10の範囲で設定可能）
- **APIリクエストの削減**（重複問い合わせのキャッシュ化、Modrinthのバルクエンドポイントによる一括バージョン解決）
- 通信エラー時の再試行・タイムアウト、ダウンロード中止ボタン（ダウンロード中でも即座に止まる）
- ライト / ダークモード切り替え
- トースト通知（読み込み完了時）
- 設定の自動保存、ウィンドウの位置とサイズの記憶

## 免責事項

本ツールの使用によって生じたいかなる損害についても、作者は一切の責任を負いません。自己責任でご使用ください。本ツールはMinecraftおよび各Modの公式ツールではありません。Mojang Studios、CurseForge、Modrinthとは一切関係ありません。

## 開発について

このツールのコードはすべてAI（Claude）に書いてもらいました。オリジナルの Python(Tkinter) 版をもとに、Claude が TypeScript / Electron へ移植し、その後の UI / UX の作り直しと機能追加・最適化も Claude が行っています。

## 開発（ビルド方法）

```bash
npm install
npm start          # 起動（ソースが更新されているときだけ自動でビルド）
npm run typecheck  # 型チェック（npm start では行わないため、コード変更後に実行）
npm run build      # 型チェック + バンドル（dist/ へ出力）
npm run bundle     # バンドルのみ（型チェックなし）
```

main / preload / renderer はそれぞれ [esbuild](https://esbuild.github.io/) で 1 ファイルにまとめています（ビルドは 1 秒未満）。

### Windows exe のビルド

```bash
npm run dist:dir       # release/win-unpacked （onedir相当）
npm run dist:portable  # release/MC-Pack-Updater.exe （onefile相当）
npm run dist            # 両方
npm run dist:installer  # release/MC-Pack-Updater-Setup.exe （インストーラー。Inno Setup 6 以降が必要: winget install JRSoftware.InnoSetup）
npm run installer       # release/win-unpacked がすでにあるときに、インストーラーだけ作る
```

GitHub Actions (`.github/workflows/build.yml`) が `windows-2025-vs2026` ランナー上で同様のビルドを行い、pushのたびに最新ビルド（zip / portable exe / インストーラー）を自動公開します。`workflow_dispatch` を手動実行するとバージョン番号付きの正式リリースも作成できます。

### ディレクトリ構成

```
src/
  main/        Electron メインプロセス
    main.ts      ウィンドウ・起動
    ipc.ts       IPC ハンドラ
    api.ts       Modrinth / CurseForge API（再試行・タイムアウト・キャッシュ）
    workers.ts   更新・ダウンロードの並列処理、結果の集計
    download.ts  ダウンロード（一時ファイル経由・中止対応）
    jar.ts       JAR の解析（Mod / Plugin）
    zipfast.ts   軽量な ZIP リーダー（必要なエントリだけを読む）
    health.ts    Mod の健全性チェック
    undo.ts      元に戻せる更新の記録と復元
    config.ts    設定ファイルの読み書き
  preload/     contextBridge 経由でレンダラーに安全なAPIを公開
  renderer/    UI（HTML/CSS/TypeScript）
    ts/ui.ts       タブ・ログ・通知・簡易ダイアログ
    ts/dialogs.ts  確認画面・結果表・元に戻す画面
    ts/filelist.ts 一覧（チェック・絞り込み・並べ替え・詳細パネル）
  shared/      定数・型定義（DLモード等）
scripts/       ビルド用スクリプト（bundle.js / start.js / build-installer.js / copy-assets.js）
installer/     Inno Setup のスクリプト（MC-Pack-Updater.iss）
assets/        アイコン・スクリーンショット・APIキー取得ガイド(PDF)
.github/workflows/build.yml
```

## 更新履歴

### v1.6.0
- **インストーラー版（Inno Setup）を追加**（`MC-Pack-Updater-Setup.exe`。管理者権限なしでインストール、スタートメニュー登録、アンインストール、上書きアップデートに対応）
- **画面（UI / UX）を作り直し**（左メニュー + 上部タブ、操作ボタンを整理、ライト / ダーク両対応）
- **更新前の確認画面を追加**（更新先の Minecraft バージョンとローダーを確認）
- **結果表を追加**（変更内容・失敗の理由・ページを開く・失敗分の再試行）
- **元に戻せる更新を追加**（旧ファイルを削除せず退避。結果表または設定タブから取り消し）
- **Mod の健全性チェックを追加**（更新・ダウンロード後に自動実行。設定タブから手動実行も可）
- **一覧の絞り込みと並べ替えを追加**（`Ctrl+F` で絞り込み欄へ）
- **ドラッグ＆ドロップに対応**（フォルダ・リストファイルを開いている画面に合わせて設定）
- ダウンロード処理を安定化（一時ファイル経由での保存、通信エラー・タイムアウトの再試行、中止の即時反映、同じファイルの同時ダウンロードの衝突を解消）
- 通信エラーや対応版なしの判定で、既存ファイルを誤って削除しないよう修正
- 名前検索で、別の Mod に置き換わってしまう誤マッチを防止（手元のファイルの更新では、名前が近い候補のみ採用）
- Forge の `mods.toml` で依存関係の `modId` / `versionRange` が Mod ID・バージョンに混ざる問題、Quilt 非対応、`plugin.yml` の複数行 `depend` の読み取りを修正
- 導入済みの前提 Mod を重複して取得しないよう修正
- ログが交互に混ざる問題（並列実行時）を修正、1 項目ずつまとめて表示
- 起動の高速化・軽量化（ビルド 1 秒未満、`npm start` はソース更新時のみビルド、jar の読み込みを約 60 倍高速化・メモリ約 1/7、ログ・一覧の描画最適化）
- ウィンドウの位置とサイズを記憶、多重起動の防止、設定ファイルの破損防止（一時ファイル経由で保存）

### v1.5.0
- **リスト出力のファイル名形式を統一**（`MCバージョン_種別_yyyy-mm-dd_hh-mm-ss.txt`。プラグインはMCバージョンを含めない）
- **Mod検索タブに「📤 リスト出力」を追加**
- **並列処理に対応**（同時実行数を全体設定タブで1〜10の範囲で設定可能。並列化してもAPIリクエスト回数自体は増えない）
- **APIリクエストの重複排除・キャッシュ化**
- **Modrinthのバルクエンドポイント（`/version_files/update`）を利用した一括バージョン解決**（Mod一括アップデート時のリクエスト数を大幅削減）
- 一覧のバージョン個別指定が、別Modを選択して戻っても保持されるよう修正
- ログ表示欄が枠からはみ出すバグを修正
- 一覧タブ（Mod/ResourcePack/Shader）の表示崩れ・重複表示バグを修正（CSS詳細度の問題が原因）
- テーマ切替ボタンのサイズを適正化
- GitHub Actionsのビルドをアーティファクト経由ではなく直接リリースする方式に変更、pushのたびに最新ビルドを自動公開するよう改善

### v1.0.0
- Python(Tkinter)版 v1.4.0 相当の機能を TypeScript / Electron へ移植
- MOD / プラグイン / 全体設定のタブ構成、ライト/ダークテーマ、バックアップモード、リスト出力、Mod検索・プラグイン検索・プラグイン検査タブを完全移植
- `electron-builder` によるWindows exe（zip / portable）ビルド、GitHub Actions ワークフローを整備
