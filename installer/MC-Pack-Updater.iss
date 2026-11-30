; MC Pack Updater インストーラー（Inno Setup 6）
;
; ビルド方法:
;   npm run dist:installer          （electron-builder で release\win-unpacked を作り、このスクリプトでまとめる）
;   npm run installer               （release\win-unpacked がすでにある場合に、インストーラーだけ作る）
; 手動で実行する場合:
;   ISCC.exe /DMyAppVersion=1.6.0 installer\MC-Pack-Updater.iss
;
; 出力: release\MC-Pack-Updater-Setup.exe

#ifndef MyAppVersion
  #define MyAppVersion "0.0.0"
#endif
#define MyAppName "MC Pack Updater"
#define MyAppExeName "MC-Pack-Updater.exe"
#define MyAppPublisher "29kiyo"
#define MyAppURL "https://github.com/29kiyo/Mc-Pack-Updater-TypeScript-Ver"

[Setup]
; AppId はアップデート時に「同じアプリ」と判断するための固定値（変更しないこと）
AppId={{9995A4FF-CE7F-407D-8022-D841BF80D15F}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}/releases

; 既定では管理者権限なしで、ユーザーごとにインストールする（%LOCALAPPDATA%\Programs\MC-Pack-Updater）。
; 開始時の確認で「すべてのユーザー用」を選ぶと Program Files へインストールできる。
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DefaultDirName={autopf}\MC-Pack-Updater
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible

OutputDir=..\release
OutputBaseFilename=MC-Pack-Updater-Setup
SetupIconFile=..\assets\icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}

Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
; 言語選択ダイアログは、Windows の言語が日本語 / 英語のどちらでもないときだけ表示する
ShowLanguageDialog=auto

; 起動中の MC Pack Updater があれば、上書きインストール前に終了を促す
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "japanese"; MessagesFile: "compiler:Languages\Japanese.isl"
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "..\release\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#MyAppName}}"; Flags: nowait postinstall skipifsilent
