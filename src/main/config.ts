import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { AppConfig, DEFAULT_CONFIG } from "../shared/constants";

// 旧Python版と同一パス（互換のため引き継ぎ）: ~/.mc_pack_updater_config.json
export const CONFIG_FILE = path.join(os.homedir(), ".mc_pack_updater_config.json");

export function loadConfig(): AppConfig {
  try {
    const raw = fs.readFileSync(CONFIG_FILE, "utf-8");
    return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(data: AppConfig): void {
  try {
    fs.writeFileSync(CONFIG_FILE, JSON.stringify(data, null, 2), "utf-8");
  } catch {
    // 設定保存失敗は起動に影響しないため無視
  }
}
