import AppKit
import Darwin
import SwiftUI

private let zhareAppPath = "/Applications/Zhare.app"
private let zhareBinaryPath = "/Applications/Zhare.app/Contents/MacOS/zhare"
private let zhareSettingsURL: URL = {
    let appSupport = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
    return appSupport.appendingPathComponent("zhare/settings.json")
}()

enum ZhareVisibility: String, Sendable {
    case favorites = "favorites"
    case everyone = "everyone"
}

private enum ProcessHelper {
    static func isZhareRunning() -> Bool {
        // proc_listallpids returns a pid COUNT, not a byte count.
        let estimate = proc_listallpids(nil, 0)
        guard estimate > 0 else { return false }
        var pids = [pid_t](repeating: 0, count: Int(estimate) + 64)
        let filled = pids.withUnsafeMutableBufferPointer { buf in
            proc_listallpids(buf.baseAddress, Int32(buf.count * MemoryLayout<pid_t>.size))
        }
        guard filled > 0 else { return false }
        let actualCount = min(Int(filled), pids.count)
        var nameBuf = [CChar](repeating: 0, count: Int(MAXPATHLEN))
        for i in 0..<actualCount {
            let pid = pids[i]
            if pid <= 0 { continue }
            let len = proc_name(pid, &nameBuf, UInt32(nameBuf.count))
            if len > 0 {
                let bytes = nameBuf.prefix(Int(len)).map { UInt8(bitPattern: $0) }
                if String(decoding: bytes, as: UTF8.self) == "zhare" {
                    return true
                }
            }
        }
        return false
    }

    static func terminateZhare() {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/pkill")
        task.arguments = ["-x", "zhare"]
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        try? task.run()
        task.waitUntilExit()
    }

    static func waitForZhareExit(timeoutSeconds: TimeInterval = 2.0) {
        let deadline = Date().addingTimeInterval(timeoutSeconds)
        while Date() < deadline {
            if !isZhareRunning() { return }
            Thread.sleep(forTimeInterval: 0.05)
        }
        let killTask = Process()
        killTask.executableURL = URL(fileURLWithPath: "/usr/bin/pkill")
        killTask.arguments = ["-9", "-x", "zhare"]
        killTask.standardOutput = FileHandle.nullDevice
        killTask.standardError = FileHandle.nullDevice
        try? killTask.run()
        killTask.waitUntilExit()
    }

    static func launchZhareHidden() {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: zhareBinaryPath)
        task.arguments = ["--hidden", "--no-tray"]
        task.standardInput = FileHandle.nullDevice
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        try? task.run()
    }

    static func openZhareWindow() {
        let task = Process()
        task.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        task.arguments = ["-a", zhareAppPath, "--args", "--no-tray"]
        task.standardOutput = FileHandle.nullDevice
        task.standardError = FileHandle.nullDevice
        try? task.run()
    }
}

private enum SettingsHelper {
    static func readVisibility() -> ZhareVisibility {
        guard let data = try? Data(contentsOf: zhareSettingsURL),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let raw = json["visibility"] as? String else {
            return .everyone
        }
        return raw == ZhareVisibility.favorites.rawValue ? .favorites : .everyone
    }

    @discardableResult
    static func writeVisibility(_ visibility: ZhareVisibility) -> Bool {
        var json: [String: Any] = [:]
        if let data = try? Data(contentsOf: zhareSettingsURL),
           let existing = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
            json = existing
        }

        let previous = json["visibility"] as? String
        let changed = previous != visibility.rawValue
        json["visibility"] = visibility.rawValue

        let dir = zhareSettingsURL.deletingLastPathComponent()
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)

        if let outData = try? JSONSerialization.data(
            withJSONObject: json,
            options: [.prettyPrinted, .sortedKeys]
        ) {
            try? outData.write(to: zhareSettingsURL, options: .atomic)
        }
        return changed
    }
}

@MainActor
final class ZhareController: ObservableObject {
    @Published var isOn: Bool = false
    @Published var visibility: ZhareVisibility = .everyone

    private var busyUntil: Date = .distantPast
    private var pollTimer: Timer?
    private static let offKey = "zhareOff"

    init() {
        // Bring the receiver up at login unless the user switched Zhare OFF last time.
        if !UserDefaults.standard.bool(forKey: Self.offKey) {
            DispatchQueue.global(qos: .userInitiated).async {
                if !ProcessHelper.isZhareRunning() {
                    ProcessHelper.launchZhareHidden()
                }
            }
        }
        refresh(force: true)
        let timer = Timer.scheduledTimer(withTimeInterval: 2.0, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                self?.refresh()
            }
        }
        timer.tolerance = 0.5
        pollTimer = timer
    }

    func refresh(force: Bool = false) {
        if !force && Date() < busyUntil { return }
        let running = ProcessHelper.isZhareRunning()
        let vis = SettingsHelper.readVisibility()
        if isOn != running {
            isOn = running
        }
        if visibility != vis {
            visibility = vis
        }
    }

    func setEnabled(_ enabled: Bool) {
        busyUntil = Date().addingTimeInterval(1.2)
        UserDefaults.standard.set(!enabled, forKey: Self.offKey)
        if enabled {
            SettingsHelper.writeVisibility(visibility)
            isOn = true
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                if !ProcessHelper.isZhareRunning() {
                    ProcessHelper.launchZhareHidden()
                }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                    self?.refresh(force: true)
                }
            }
        } else {
            isOn = false
            DispatchQueue.global(qos: .userInitiated).async { [weak self] in
                ProcessHelper.terminateZhare()
                ProcessHelper.waitForZhareExit(timeoutSeconds: 1.5)
                DispatchQueue.main.async { [weak self] in
                    self?.refresh(force: true)
                }
            }
        }
    }

    func selectMode(_ mode: ZhareVisibility) {
        busyUntil = Date().addingTimeInterval(1.5)
        UserDefaults.standard.set(false, forKey: Self.offKey)
        let changed = SettingsHelper.writeVisibility(mode)
        visibility = mode
        let wasRunning = ProcessHelper.isZhareRunning()
        isOn = true

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            if wasRunning {
                if changed {
                    ProcessHelper.terminateZhare()
                    ProcessHelper.waitForZhareExit(timeoutSeconds: 2.0)
                    ProcessHelper.launchZhareHidden()
                }
            } else {
                ProcessHelper.launchZhareHidden()
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                self?.refresh(force: true)
            }
        }
    }

    func openFullApp() {
        busyUntil = Date().addingTimeInterval(1.2)
        SettingsHelper.writeVisibility(visibility)
        isOn = true
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            ProcessHelper.openZhareWindow()
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.8) { [weak self] in
                self?.refresh(force: true)
            }
        }
    }

    func quitAll() {
        ProcessHelper.terminateZhare()
        NSApp.terminate(nil)
    }
}

private struct ModeRowView: View {
    let title: String
    let symbolName: String
    let isActive: Bool
    let isServiceRunning: Bool
    let action: () -> Void

    @State private var isHovering = false

    private let appleBlue = Color(red: 10.0 / 255.0, green: 132.0 / 255.0, blue: 255.0 / 255.0)

    var body: some View {
        Button(action: action) {
            HStack(spacing: 11) {
                ZStack {
                    Circle()
                        .fill(isActive ? Color.white : Color.white.opacity(0.16))
                        .frame(width: 28, height: 28)

                    Image(systemName: symbolName)
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(
                            isActive
                                ? appleBlue
                                : Color.white.opacity(isServiceRunning ? 0.92 : 0.68)
                        )
                }

                Text(title)
                    .font(.system(size: 13, weight: isActive ? .medium : .regular))
                    .foregroundStyle(
                        isActive
                            ? Color.white
                            : Color.white.opacity(isServiceRunning ? 0.88 : 0.62)
                    )

                Spacer()
            }
            .padding(.horizontal, 6)
            .padding(.vertical, 6)
            .background(
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(Color.white.opacity(isHovering ? 0.11 : 0.0))
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering in
            isHovering = hovering
        }
    }
}

private struct FooterButton: View {
    let title: String
    let action: () -> Void

    @State private var isHovering = false

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 12, weight: .regular))
                .foregroundStyle(
                    isHovering
                        ? Color.white
                        : Color.white.opacity(0.75)
                )
                .padding(.horizontal, 6)
                .padding(.vertical, 4)
                .background(
                    RoundedRectangle(cornerRadius: 6, style: .continuous)
                        .fill(Color.white.opacity(isHovering ? 0.11 : 0.0))
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hovering in
            isHovering = hovering
        }
    }
}

struct ZharePopoverView: View {
    @ObservedObject var controller: ZhareController
    @Environment(\.dismiss) private var dismiss

    private let appleBlue = Color(red: 10.0 / 255.0, green: 132.0 / 255.0, blue: 255.0 / 255.0)

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center) {
                Text("Zhare")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(Color.white)

                Spacer()

                Toggle("", isOn: Binding(
                    get: { controller.isOn },
                    set: { controller.setEnabled($0) }
                ))
                .toggleStyle(.switch)
                .labelsHidden()
                .controlSize(.small)
                .tint(appleBlue)
            }
            .padding(.horizontal, 14)
            .padding(.top, 14)
            .padding(.bottom, 10)

            Divider()
                .padding(.horizontal, 14)

            VStack(spacing: 2) {
                ModeRowView(
                    title: "Favorites Only",
                    symbolName: "person.fill",
                    isActive: controller.isOn && controller.visibility == .favorites,
                    isServiceRunning: controller.isOn
                ) {
                    controller.selectMode(.favorites)
                }

                ModeRowView(
                    title: "Everyone",
                    symbolName: "person.2.fill",
                    isActive: controller.isOn && controller.visibility == .everyone,
                    isServiceRunning: controller.isOn
                ) {
                    controller.selectMode(.everyone)
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 6)

            Divider()
                .padding(.horizontal, 14)

            HStack {
                FooterButton(title: "Open Zhare") {
                    dismiss()
                    controller.openFullApp()
                }

                Spacer()

                FooterButton(title: "Quit") {
                    controller.quitAll()
                }
            }
            .padding(.horizontal, 8)
            .padding(.top, 6)
            .padding(.bottom, 10)
        }
        .frame(width: 260)
        .preferredColorScheme(.dark)
        .onAppear {
            controller.refresh(force: true)
        }
    }
}

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        if let bundleId = Bundle.main.bundleIdentifier {
            let running = NSRunningApplication.runningApplications(withBundleIdentifier: bundleId)
            if running.count > 1 {
                NSApp.terminate(nil)
                return
            }
        }
        NSApp.setActivationPolicy(.accessory)
    }
}

@main
struct ZhareMenuApp: App {
    @NSApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate
    @StateObject private var controller = ZhareController()

    var body: some Scene {
        MenuBarExtra {
            ZharePopoverView(controller: controller)
        } label: {
            Image(systemName: "antenna.radiowaves.left.and.right")
                .opacity(controller.isOn ? 1.0 : 0.45)
        }
        .menuBarExtraStyle(.window)
    }
}
