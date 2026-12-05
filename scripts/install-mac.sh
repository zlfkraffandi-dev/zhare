#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.cargo/bin:$HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$PROJECT_DIR"

echo "=== 1. Checking Rust & JS toolchains ==="
if ! command -v cargo >/dev/null 2>&1; then
  echo "Installing rustup..."
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
  export PATH="$HOME/.cargo/bin:$PATH"
fi

echo "rustc: $(rustc --version)"
echo "cargo: $(cargo --version)"

if command -v bun >/dev/null 2>&1; then
  echo "Using bun: $(bun --version)"
  bun install
  bun run tauri build --bundles app
else
  echo "bun not found, falling back to npm: $(npm --version)"
  python3 -c '
import json
p = "src-tauri/tauri.conf.json"
d = json.load(open(p))
d["build"]["beforeBuildCommand"] = "npm run build"
d["build"]["beforeDevCommand"] = "npm run dev"
json.dump(d, open(p, "w"), indent=2)
'
  npm install
  npx tauri build --bundles app
fi

echo "=== 2. Installing /Applications/Zhare.app ==="
BUILT_APP="$PROJECT_DIR/src-tauri/target/release/bundle/macos/Zhare.app"
rm -rf /Applications/Zhare.app
ditto "$BUILT_APP" /Applications/Zhare.app
xattr -cr /Applications/Zhare.app
codesign --force --deep --sign - /Applications/Zhare.app

echo "=== 3. Creating Finder Toolbar Shortcut (/Applications/Send with Zhare.app) ==="
TMP_SCPT="/tmp/send_with_zhare.applescript"
cat <<'APPLESCRIPT' > "$TMP_SCPT"
on run
	set selectedPaths to {}
	try
		tell application "Finder"
			set sel to selection as alias list
			repeat with anItem in sel
				set end of selectedPaths to POSIX path of anItem
			end repeat
		end tell
	end try
	my openInZhare(selectedPaths)
end run

on open droppedItems
	set itemPaths to {}
	repeat with anItem in droppedItems
		set end of itemPaths to POSIX path of anItem
	end repeat
	my openInZhare(itemPaths)
end open

on openInZhare(pathList)
	if (count of pathList) is 0 then
		do shell script "/usr/bin/open -a /Applications/Zhare.app"
	else
		set argStr to ""
		repeat with p in pathList
			set argStr to argStr & " " & quoted form of p
		end repeat
		do shell script "/usr/bin/open -a /Applications/Zhare.app" & argStr
	end if
end openInZhare
APPLESCRIPT

TOOLBAR_APP="/Applications/Send with Zhare.app"
rm -rf "$TOOLBAR_APP"
osacompile -o "$TOOLBAR_APP" "$TMP_SCPT"
rm -f "$TMP_SCPT"

# Apply Zhare's custom icon to the Finder Toolbar shortcut app (remove Assets.car so macOS uses our icon!)
ICON_SRC="$PROJECT_DIR/src-tauri/icons/icon.icns"
if [ -f "$ICON_SRC" ]; then
  rm -f "$TOOLBAR_APP/Contents/Resources/Assets.car"
  rm -f "$TOOLBAR_APP/Contents/Resources/applet.icns" "$TOOLBAR_APP/Contents/Resources/droplet.icns"
  cp -f "$ICON_SRC" "$TOOLBAR_APP/Contents/Resources/applet.icns"
  cp -f "$ICON_SRC" "$TOOLBAR_APP/Contents/Resources/droplet.icns"
  /usr/libexec/PlistBuddy -c "Delete :CFBundleIconName" "$TOOLBAR_APP/Contents/Info.plist" 2>/dev/null || true
  /usr/libexec/PlistBuddy -c "Set :CFBundleIconFile applet" "$TOOLBAR_APP/Contents/Info.plist" 2>/dev/null || \
    /usr/libexec/PlistBuddy -c "Add :CFBundleIconFile string applet" "$TOOLBAR_APP/Contents/Info.plist"
fi
touch "$TOOLBAR_APP"
xattr -cr "$TOOLBAR_APP"
codesign --force --deep --sign - "$TOOLBAR_APP"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$TOOLBAR_APP" 2>/dev/null || true

echo "=== 4. Creating Finder Quick Action (~/Library/Services/Send with Zhare.workflow) ==="
WF_DIR="$HOME/Library/Services/Send with Zhare.workflow"
rm -rf "$WF_DIR"
mkdir -p "$WF_DIR/Contents"

cat <<'PLIST' > "$WF_DIR/Contents/Info.plist"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>NSServices</key>
	<array>
		<dict>
			<key>NSBackgroundColorName</key>
			<string>background</string>
			<key>NSIconName</key>
			<string>NSActionTemplate</string>
			<key>NSMenuItem</key>
			<dict>
				<key>default</key>
				<string>Send with Zhare</string>
			</dict>
			<key>NSMessage</key>
			<string>runWorkflowAsService</string>
			<key>NSRequiredContext</key>
			<dict>
				<key>NSApplicationIdentifier</key>
				<string>com.apple.finder</string>
			</dict>
			<key>NSSendFileTypes</key>
			<array>
				<string>public.item</string>
				<string>public.folder</string>
			</array>
		</dict>
	</array>
</dict>
</plist>
PLIST

cat <<'WFLOW' > "$WF_DIR/Contents/document.wflow"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>AMApplicationBuild</key>
	<string>523</string>
	<key>AMApplicationVersion</key>
	<string>2.10</string>
	<key>AMDocumentVersion</key>
	<string>2</string>
	<key>actions</key>
	<array>
		<dict>
			<key>action</key>
			<dict>
				<key>AMAccepts</key>
				<dict>
					<key>Container</key>
					<string>List</string>
					<key>Optional</key>
					<true/>
					<key>Types</key>
					<array>
						<string>com.apple.cocoa.string</string>
					</array>
				</dict>
				<key>AMActionVersion</key>
				<string>2.0.3</string>
				<key>AMApplication</key>
				<array>
					<string>Automator</string>
				</array>
				<key>AMParameterProperties</key>
				<dict>
					<key>COMMAND_STRING</key>
					<dict/>
					<key>CheckedForUserDefaultShell</key>
					<dict/>
					<key>inputMethod</key>
					<dict/>
					<key>shell</key>
					<dict/>
					<key>source</key>
					<dict/>
				</dict>
				<key>AMProvides</key>
				<dict>
					<key>Container</key>
					<string>List</string>
					<key>Types</key>
					<array>
						<string>com.apple.cocoa.string</string>
					</array>
				</dict>
				<key>ActionBundlePath</key>
				<string>/System/Library/Automator/Run Shell Script.action</string>
				<key>ActionName</key>
				<string>Run Shell Script</string>
				<key>ActionParameters</key>
				<dict>
					<key>COMMAND_STRING</key>
					<string>/usr/bin/open -a /Applications/Zhare.app "$@"</string>
					<key>CheckedForUserDefaultShell</key>
					<true/>
					<key>inputMethod</key>
					<integer>1</integer>
					<key>shell</key>
					<string>/bin/zsh</string>
					<key>source</key>
					<string></string>
				</dict>
				<key>BundleIdentifier</key>
				<string>com.apple.RunShellScript</string>
				<key>CFBundleVersion</key>
				<string>2.0.3</string>
				<key>CanShowSelectedItemsWhenRun</key>
				<false/>
				<key>CanShowWhenRun</key>
				<true/>
				<key>Category</key>
				<array>
					<string>AMCategoryUtilities</string>
				</array>
				<key>Class Name</key>
				<string>RunShellScriptAction</string>
				<key>InputUUID</key>
				<string>11111111-2222-3333-4444-555555555555</string>
				<key>Keywords</key>
				<array>
					<string>Shell</string>
					<string>Script</string>
				</array>
				<key>OutputUUID</key>
				<string>66666666-7777-8888-9999-AAAAAAAAAAAA</string>
				<key>UUID</key>
				<string>BBBBBBBB-CCCC-DDDD-EEEE-FFFFFFFFFFFF</string>
				<key>UnlocalizedApplications</key>
				<array>
					<string>Automator</string>
				</array>
			</dict>
		</dict>
	</array>
	<key>connectors</key>
	<dict/>
	<key>workflowMetaData</key>
	<dict>
		<key>applicationBundleID</key>
		<string>com.apple.finder</string>
		<key>applicationBundleIDsByPath</key>
		<dict>
			<key>/System/Library/CoreServices/Finder.app</key>
			<string>com.apple.finder</string>
		</dict>
		<key>applicationPath</key>
		<string>/System/Library/CoreServices/Finder.app</string>
		<key>applicationPaths</key>
		<array>
			<string>/System/Library/CoreServices/Finder.app</string>
		</array>
		<key>inputTypeIdentifier</key>
		<string>com.apple.Automator.fileSystemObject</string>
		<key>outputTypeIdentifier</key>
		<string>com.apple.Automator.nothing</string>
		<key>presentationMode</key>
		<integer>15</integer>
		<key>processesInput</key>
		<false/>
		<key>serviceApplicationBundleID</key>
		<string>com.apple.finder</string>
		<key>serviceApplicationPath</key>
		<string>/System/Library/CoreServices/Finder.app</string>
		<key>serviceInputTypeIdentifier</key>
		<string>com.apple.Automator.fileSystemObject</string>
		<key>serviceOutputTypeIdentifier</key>
		<string>com.apple.Automator.nothing</string>
		<key>serviceProcessesInput</key>
		<false/>
		<key>systemImageName</key>
		<string>NSActionTemplate</string>
		<key>useAutomaticInputType</key>
		<false/>
		<key>workflowTypeIdentifier</key>
		<string>com.apple.Automator.servicesMenu</string>
	</dict>
</dict>
</plist>
WFLOW

/System/Library/CoreServices/pbs -flush >/dev/null 2>&1 || true

echo "=== 5. Building Native SwiftUI Menu Bar Toggle (/Applications/ZhareMenu.app) ==="
ARCH="$(uname -m)"
SWIFT_TARGET="${ARCH}-apple-macosx13.0"
MENU_APP="/Applications/ZhareMenu.app"
rm -rf "$MENU_APP"
mkdir -p "$MENU_APP/Contents/MacOS" "$MENU_APP/Contents/Resources"

swiftc -O -parse-as-library -target "$SWIFT_TARGET" \
  "$PROJECT_DIR/mac-menubar/ZhareMenu.swift" \
  -o "$MENU_APP/Contents/MacOS/ZhareMenu"

cat <<'MENUPLIST' > "$MENU_APP/Contents/Info.plist"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleExecutable</key>
	<string>ZhareMenu</string>
	<key>CFBundleIdentifier</key>
	<string>com.zulfikar.zhare.menu</string>
	<key>CFBundleName</key>
	<string>ZhareMenu</string>
	<key>CFBundlePackageType</key>
	<string>APPL</string>
	<key>CFBundleShortVersionString</key>
	<string>1.0.0</string>
	<key>LSMinimumSystemVersion</key>
	<string>13.0</string>
	<key>LSUIElement</key>
	<true/>
</dict>
</plist>
MENUPLIST

xattr -cr "$MENU_APP"
codesign --force --deep --sign - "$MENU_APP"

echo "=== 6. Installing LaunchAgent for Lightweight ZhareMenu Auto-Start ==="
LA_DIR="$HOME/Library/LaunchAgents"
LA_PLIST="$LA_DIR/com.zulfikar.zhare.plist"
mkdir -p "$LA_DIR"
launchctl bootout "gui/$(id -u)" "$LA_PLIST" 2>/dev/null || true
pkill -x ZhareMenu 2>/dev/null || true
pkill -x zhare 2>/dev/null || true
sleep 1

cat <<'LAPLIST' > "$LA_PLIST"
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>Label</key>
	<string>com.zulfikar.zhare</string>
	<key>ProgramArguments</key>
	<array>
		<string>/Applications/ZhareMenu.app/Contents/MacOS/ZhareMenu</string>
	</array>
	<key>RunAtLoad</key>
	<true/>
	<key>KeepAlive</key>
	<dict>
		<key>SuccessfulExit</key>
		<false/>
	</dict>
	<key>ProcessType</key>
	<string>Interactive</string>
</dict>
</plist>
LAPLIST

launchctl bootstrap "gui/$(id -u)" "$LA_PLIST"
sleep 2
pgrep -fl ZhareMenu || true
du -sh /Applications/Zhare.app /Applications/ZhareMenu.app "/Applications/Send with Zhare.app"
echo ""
echo "DONE! Click the Zhare signal icon in your top Menu Bar to toggle Zhare ON/OFF."
echo "Tip: Open /Applications, drag 'Send with Zhare.app' onto the Finder Toolbar while holding Command (⌘)."
