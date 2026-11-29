import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { AppConfig, DEFAULT_CONFIG } from "../shared/constants";

// 旧Python版と同一パス（互換のため引き継ぎ）: ~/.mc_pack_updater_config.json
export const CONFIG_FILE = path.join(os.homedir(), ".mc_pack_updater_config.json");

function readRaw(): AppConfig {
  try {
    const parsed = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function loadConfig(): AppConfig {
  return { ...DEFAULT_CONFIG, ...readRaw() };
}

/**
 * 設定を保存する。
 *  - 一時ファイルに書いてから置き換える（書き込み途中でアプリが落ちても設定ファイルが壊れない）
 *  - 既存の内容にマージする（ウィンドウ位置など renderer が知らない項目を消さない）
 */
export function saveConfig(data: AppConfig): void {
  try {
    const merged = { ...readRaw(), ...data };
    const tmp = `${CONFIG_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(merged, null, 2), "utf-8");
    fs.renameSync(tmp, CONFIG_FILE);
  } catch {
    // 設定保存失敗は動作に影響しないため無視
  }
}
