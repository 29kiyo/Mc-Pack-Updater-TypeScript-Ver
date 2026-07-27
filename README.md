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
<td><img src="assets/lightmode.png" alt="ライトモード" width="100%"></td>
<td><img src="assets/darkmode.png" alt="ダークモード" width="100%"></td>
</tr>
<tr>
<td align="center">☀️ ライトモード</td>
<td align="center">🌙 ダークモード</td>
</tr></table>

Minecraft の Mod / ResourcePack / Shader / Plugin を一括アップデートするツール。

オリジナルの Python(Tkinter)版と同じ画面構成・機能を、TypeScript + Electron に移植したものです。
UI のタブ構成・設定項目・ボタン配置・配色（ライト/ダークテーマ）・機能はオリジナル版と同一になるようにしています。

## ダウンロード

→ **[Releases](../../releases)** から最新版をダウンロード

| ファイル | 説明 |
|---|---|
| `MC-Pack-Updater.zip` | 推奨。解凍してフォルダ内の `MC-Pack-Updater.exe` を実行 |
| `MC-Pack-Updater.exe` | 単体（portable）EXE。SmartScreenの警告が出る場合あり |

`main` ブランチに push されるたびに **🔧 最新ビルド（自動）** というリリースが自動更新されます。動作確認用の最新ビルドが常時ここから取得できます。

## 使い方

### Mod / ResourcePack / Shader

1. `MC-Pack-Updater.exe` を起動
2. **⚙ 設定タブ** で起動構成フォルダ or 個別フォルダを指定
3. MCバージョン・Mod Loaderを選択
4. ダウンロードモードを選択
5. **「📂 全て読み込む」** で一覧に表示
6. **📦 一覧タブ** で更新したいものにチェック
7. 必要に応じてバージョンを個別指定（右サイドパネル）
8. **「⬇ アップデート」** または **「🔄 全て一括アップデート」**

> ⚠ 起動構成フォルダを直接読み込んで使えますが、その起動構成がそのまま使えるとは限りません。念のためバックアップを取った後にアップデートしましょう。

### Plugin

1. **🔌 プラグインタブ** を開く
2. **⚙ 設定** で `plugins` フォルダを指定
3. **Plugin Loader** プルダウンでサーバーの種類を選択
4. **「📂 読み込む」** でプラグイン一覧を表示
5. 更新したいプラグインにチェック
6. 必要に応じて右サイドパネルでバージョンを指定
7. **「⬇ ダウンロード」**

> ⚠ プラグインはModrinthからダウンロードします。お使いのMinecraftサーバーのバージョンやPlugin Loader（Spigot / Paper / Purpur / Velocity等）で正常に動作するとは限りません。必ずバックアップを取ってからご使用ください。

> ⚠ Plugin Loaderに「すべて（自動）」を選択した場合、Plugin Loader用（Spigot/Paper等）とプロキシ用（Velocity/BungeeCord等）のプラグインが混在してダウンロードされる場合があります。サーバーの種類に合わせて適切なLoaderを選択することを推奨します。

### Mod検索 / Shader / ResourcePack 検索

Mod名やスラッグIDを直接指定して新規ダウンロードできます。

1. **⛏ MOD タブ → 🔍 Mod検索 → ⚙ 設定** を開く
2. Mod名をカンマ区切りまたは改行で入力（またはファイルから読み込む）
3. 対象タイプ（Mod / ResourcePack / Shader）・バージョン・Loaderを選択
4. 保存先フォルダを指定
5. **「📋 リストに追加」** でリストに追加後、**「⬇ 選択をDL」**

> ℹ 名前が完全一致しない場合は意図しないものがDLされる場合があります。スラッグIDを使うと確実です。

### リスト出力

読み込んだMod / ResourcePack / Shader / Plugin の一覧をテキストファイルに出力できます。ファイル名は `MCバージョン_種別_yyyy-mm-dd_hh-mm-ss.txt`（プラグインはMCバージョンを含めません）で自動生成されます。

1. **📦 一覧タブ**（またはプラグインタブ、Mod検索タブ）で読み込みを完了させる
2. 一覧内の **「📤 リスト出力」** をクリック
3. 保存先を選択

### プラグイン検索

プラグイン名を直接指定してModrinthからダウンロードできます。

1. **🔌 プラグインタブ → 🔍 検索 → ⚙ 設定** を開く
2. プラグイン名を入力（またはファイルから読み込む）
3. 保存先フォルダ・Plugin Loaderを選択
4. **「⬇ 検索してダウンロード」**

プラグインフォルダ内のJARファイルがPlugin Loader用・プロキシ用のどちらに対応しているかをModrinthで確認できます。

1. **🔌 プラグインタブ → 🔎 検査** を開く
2. フォルダを指定して **「🔍 検査」** を実行
3. 各プラグインの対応Loaderと判定（Plugin Loader / プロキシ / 不明）がログに表示される

### バックアップモード

**🌐 全体設定タブ** でバックアップモードを有効にすると、元のファイルを上書きせず別フォルダへ出力できます。

1. **🌐 全体設定タブ** を開く
2. 「バックアップモードを有効にする」をチェック
3. 「参照」で出力先フォルダを選択
4. 通常通りアップデートを実行

アップデートを実行すると、出力先フォルダに以下の構造でファイルが保存されます。

```
[出力先]/
  # 単体アップデート時（種類ごとに個別実行）
  ├─ v1.21.4_mod_2025-06-03_14-30-25/        ← Mod 単体（直下にJARを出力）
  ├─ v1.21.4_rp_2025-06-03_14-35-00/         ← ResourcePack 単体（直下にZIPを出力）
  ├─ v1.21.4_shader_2025-06-03_14-40-00/     ← Shader 単体（直下にZIPを出力）

  # 一括アップデート時（「全て一括アップデート」実行）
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

設定タブの「取得方法 ↗」ボタンを押すとガイド（PDF）がOS標準のビューアで開きます。または [https://console.curseforge.com/](https://console.curseforge.com/) から取得してください。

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
- Electronでビルドしたexeも、署名なしの場合は同様に警告対象になります

**回避方法**

警告画面で「詳細情報」→「実行」をクリックすることで起動できます。

> 心配な方はソースコードをご確認ください。

## 機能一覧

- 起動構成フォルダを1つ指定で全自動検出
- Mod / ResourcePack / Shader それぞれ個別または一括アップデート
- **🔍 Mod検索タブ**（Mod名 / スラッグIDを直接指定してダウンロード、.txt/.csv/.json 読込対応、ResourcePack / Shader にも対応）
- プラグインの一括アップデート（Modrinth）
- **🔎 プラグイン検索タブ**（プラグイン名指定でModrinthからダウンロード）
- **Plugin Loader選択**（Spigot / Paper / Purpur / Velocity等を個別指定、混在防止）
- **プラグイン検査タブ**（JARがPlugin Loader用・プロキシ用のどちらかをModrinthで確認）
- **リスト出力**（Mod / ResourcePack / Shader / Plugin の一覧を .txt で出力、ファイル名は日時付きで自動生成）
- **バックアップモード**（元ファイルを上書きせず、バージョン・日付・時刻名のフォルダへ出力）
- バージョン個別指定（サイドパネル、選択内容はMod切替後も保持）
- 前提Mod・前提プラグインの自動ダウンロード
- ダウンロード失敗ファイルの自動削除オプション
- **並列処理**（同時実行数を全体設定タブで1〜10の範囲で設定可能）
- **APIリクエストの削減**（重複問い合わせのキャッシュ化、Modrinthのバルクエンドポイントによる一括バージョン解決）
- ダウンロード中止ボタン
- ライト / ダークモード切り替え
- トースト通知（読み込み完了時）
- 設定の自動保存

## 免責事項

本ツールの使用によって生じたいかなる損害についても、作者は一切の責任を負いません。自己責任でご使用ください。本ツールはMinecraftおよび各Modの公式ツールではありません。Mojang Studios、CurseForge、Modrinthとは一切関係ありません。

## 開発について

このツールのコードはすべてAI（Claude）に書いてもらいました。オリジナルの Python(Tkinter) 版をもとに、Claude が TypeScript / Electron へ移植しています。

## 開発（ビルド方法）

```bash
npm install
npm start          # ビルドしてElectronを起動
```

### Windows exe のビルド

```bash
npm run dist:dir       # release/win-unpacked （onedir相当）
npm run dist:portable  # release/MC-Pack-Updater.exe （onefile相当）
npm run dist            # 両方
```

GitHub Actions (`.github/workflows/build.yml`) が `windows-2025-vs2026` ランナー上で同様のビルドを行い、pushのたびに最新ビルドを自動公開します。`workflow_dispatch` を手動実行するとバージョン番号付きの正式リリースも作成できます。

### ディレクトリ構成

```
src/
  main/        Electron メインプロセス（IPC・Modrinth/CurseForge API・JAR解析・ダウンロード・並列処理）
  preload/     contextBridge 経由でレンダラーに安全なAPIを公開
  renderer/    UI（HTML/CSS/TypeScript）
  shared/      定数・型定義（テーマカラー、DLモード等）
assets/        アイコン・APIキー取得ガイド(PDF)
.github/workflows/build.yml
```

## 更新履歴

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
