#!/usr/bin/env bash
set -euo pipefail

LA_PLIST="$HOME/Library/LaunchAgents/com.zulfikar.zhare.plist"
launchctl bootout "gui/$(id -u)" "$LA_PLIST" 2>/dev/null || true
rm -f "$LA_PLIST"

pkill -x ZhareMenu 2>/dev/null || true
pkill -x zhare 2>/dev/null || true

rm -rf /Applications/Zhare.app
rm -rf /Applications/ZhareMenu.app
defaults delete com.zulfikar.zhare.menu 2>/dev/null || true
rm -rf "/Applications/Send with Zhare.app"
rm -rf "$HOME/Library/Services/Send with Zhare.workflow"
/System/Library/CoreServices/pbs -flush >/dev/null 2>&1 || true

echo "Zhare uninstalled from macOS."
