#!/usr/bin/env node
/**
 * Zhare Universal Auto-Detecting Installer
 * Automatically detects whether you are on Windows PC or macOS (Apple Silicon / Intel)
 * and runs the right build, OS shell integrations, and background service setup.
 */
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const platform = os.platform();
const arch = os.arch();
const args = process.argv.slice(2);
const isUninstall = args.includes("--uninstall") || args.includes("uninstall");

console.log("");
console.log("  ╔══════════════════════════════════════════════════╗");
console.log("  ║            Zhare Smart OS Installer              ║");
console.log("  ╚══════════════════════════════════════════════════╝");
console.log(`  Detected OS   : ${platform} (${arch})`);
console.log(`  Host          : ${os.hostname()}`);
console.log(`  Action        : ${isUninstall ? "Uninstall" : "Build & Install"}`);
console.log("");

function run(cmd, cmdArgs) {
  const res = spawnSync(cmd, cmdArgs, {
    cwd: __dirname,
    stdio: "inherit",
    shell: false,
  });
  if (res.error) {
    console.error(`[zhare] Failed to execute ${cmd}:`, res.error.message);
    process.exit(1);
  }
  process.exit(res.status ?? 0);
}

if (platform === "win32") {
  const script = path.join(
    __dirname,
    "scripts",
    isUninstall ? "uninstall-windows.ps1" : "install-windows.ps1"
  );
  console.log("  -> Windows PC detected! Running Windows installer...");
  console.log("     Includes: Zhare.exe, System Tray auto-start (--hidden),");
  console.log("     Start Menu, SendTo, and Windows 11 App extensions (Send with Zhare).\n");
  run("powershell.exe", [
    "-NoProfile",
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    script,
  ]);
} else if (platform === "darwin") {
  const script = path.join(
    __dirname,
    "scripts",
    isUninstall ? "uninstall-mac.sh" : "install-mac.sh"
  );
  console.log("  -> macOS detected! Running Mac installer...");
  console.log("     Includes: /Applications/Zhare.app, Finder Toolbar shortcut,");
  console.log("     Finder Quick Action, and native SwiftUI ZhareMenu Menu Bar toggle.\n");
  run("bash", [script]);
} else {
  console.log("  -> Linux detected.");
  if (isUninstall) {
    console.log("     Remove the built binary from your PATH / ~/.local/bin/zhare.");
    process.exit(0);
  }
  console.log("     Building Zhare Tauri app for Linux...\n");
  run("npm", ["run", "tauri", "build"]);
}
