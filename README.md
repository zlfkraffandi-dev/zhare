# Zhare

Fast, lightweight local file sharing between **Windows PC**, **macOS**, and **mobile devices** — designed with an **AirDrop × Quick Share** experience and **100% compatible with the LocalSend v2.1 protocol**.

## Features

- **LocalSend v2.1 Compatible:** Transfers directly over local Wi-Fi (UDP Multicast discovery + TLS-encrypted HTTPS on port `53317`), so it works seamlessly with Zhare on Windows/Mac as well as the official LocalSend app on iOS and Android.
- **AirDrop Floating Sheet:** Sending files from Finder Toolbar or Windows Explorer right-click opens a compact, borderless AirDrop-style popup with real photo thumbnails and circular transfer progress rings.
- **Top-Right AirDrop Receiving Banner + Auto-Accept:** Incoming files arrive quietly in the top-right corner (`Receiving a photo` → `Zhare Complete` with real photo thumbnail, **Show in Finder / Show in Explorer**, and **Open**) without opening the main window.
- **Native OS Integrations:**
  - **Windows 11:** Native `IExplorerCommand` Sparse MSIX extension (**Right-click → App extensions → Send with Zhare**), instant loopback IPC, SendTo & Start Menu shortcuts, and silent System Tray auto-start (`--hidden`).
  - **macOS:** Native SwiftUI **Menu Bar ON/OFF toggle (`ZhareMenu.app`)** matching Apple's AirDrop Control Center popover (0 MB RAM for Zhare when toggled OFF!), **Finder Toolbar shortcut (`Send with Zhare.app`)**, and **Finder Quick Action**.

---

## Quick Install (Auto-Detects Windows PC vs macOS)

One universal installer automatically detects whether you are on **Windows PC** or **macOS** (Apple Silicon / Intel) and runs the matching build and OS integration setup:

```bash
git clone https://github.com/zlfkraffandi-dev/zhare.git
cd zhare
node install.mjs
```

*(You can also run `npm run install:app`.)*

### What the Auto-Detector Does

| Detected OS | Installer Script | What Gets Installed |
|---|---|---|
| **Windows PC** (`win32`) | [`scripts/install-windows.ps1`](scripts/install-windows.ps1) | Builds `zhare.exe` → `%LOCALAPPDATA%\Programs\Zhare`, registers Start Menu, SendTo, silent login auto-start (`--hidden`), and compiles + signs the Windows 11 **App extensions** shell extension (`ZhareShellExt.dll` + `ZhareShellExt.msix`). |
| **macOS** (`darwin`) | [`scripts/install-mac.sh`](scripts/install-mac.sh) | Builds `/Applications/Zhare.app`, `/Applications/Send with Zhare.app` (Finder Toolbar shortcut), `~/Library/Services/Send with Zhare.workflow` (Finder Quick Action), native SwiftUI `/Applications/ZhareMenu.app` (Menu Bar ON/OFF toggle), and registers LaunchAgent for `ZhareMenu`. |

---

## Prerequisites

- **Both Windows & macOS:** [Rust (`rustup`)](https://rustup.rs) + [Node.js](https://nodejs.org) (npm is used for the build)
- **Windows PC (extra):** Visual Studio Build Tools 2022 with **Desktop development with C++** (required by Rust) + Windows 10/11 SDK (for the native `ZhareShellExt.dll` & Sparse MSIX; skipped gracefully if missing)
- **macOS (extra):** Xcode Command Line Tools (`xcode-select --install`) for `swiftc` & `osacompile`

---

## Post-Install Tips

### On Windows PC
1. **Firewall + Windows 11 `App extensions` (one-time Admin step):**
   `node install.mjs` asks for Admin once near the end — click **Yes**. If you clicked No, run this later:
   ```powershell
   Start-Process powershell -Verb RunAs -ArgumentList '-ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\Programs\Zhare\register-windows-admin.ps1"'
   ```
2. **Make sure your Wi-Fi / Ethernet profile is set to Private** (otherwise Windows Firewall blocks incoming discovery from Mac/phones):
   ```powershell
   Start-Process powershell -Verb RunAs -ArgumentList '-NoProfile -Command "Set-NetConnectionProfile -InterfaceAlias Wi-Fi,Ethernet -NetworkCategory Private"'
   ```
3. Right-click any photo(s) or folder → **App extensions → Send with Zhare** (you can also pin it via **Customize menu**).

### On macOS
1. **Pin `Send with Zhare` to the Finder Toolbar (next to AirDrop):**
   - Open `/Applications` in Finder (`⌘⇧A`).
   - Start dragging **Send with Zhare**, then hold **`⌘ (Command)`** while hovering over the empty space in the Finder Toolbar until the green **`+`** appears, and drop.
2. **Menu Bar ON/OFF Toggle:**
   - Click the Zhare signal icon in the top Menu Bar to toggle Zhare **ON** (`Everyone` / `Favorites Only`) or **OFF** (fully stops `Zhare.app` so it uses **0 MB RAM** when idle).
3. **Click Right → Quick Actions → Send with Zhare** works automatically on any selected files or folders in Finder.

---

## Uninstall

Auto-detects your OS and removes the app, shell extensions, and startup entries cleanly:

```bash
node install.mjs --uninstall
```

---

## Project Structure

```text
zhare/
├── install.mjs                 # Universal OS-detecting installer (PC / Mac / Linux)
├── src/                        # React + TypeScript + Tailwind + Framer Motion UI
│   ├── components/
│   │   ├── AirDropSheet.tsx    # Compact AirDrop floating send sheet
│   │   ├── AirDropBanner.tsx   # Top-right Receiving & Complete banner
│   │   ├── NearbyDevices.tsx   # Radar & circular avatar dock
│   │   ├── DropZone.tsx        # Quick Share-style dropzone & text share
│   │   └── ...
│   └── stores/useZhareStore.ts # Zustand state & Tauri IPC bridge
├── src-tauri/                  # Rust Tauri v2 backend (LocalSend v2.1 engine)
│   └── src/
│       ├── discovery.rs        # UDP multicast 224.0.0.167:53317 + register
│       ├── server.rs           # Axum HTTPS server + loopback /stage IPC
│       ├── client.rs           # Streaming HTTPS upload + thumbnail generator
│       └── ...
├── win-shell-ext/              # Windows 11 native C++ IExplorerCommand + Sparse MSIX
├── mac-menubar/                # macOS native SwiftUI MenuBarExtra ON/OFF popover
└── scripts/                    # Platform installers & uninstallers
```
