import Cocoa

extension Notification.Name {
    static let bpcCheckForUpdates = Notification.Name("org.bpc.safari.checkForUpdates")
    static let bpcRunUpdate = Notification.Name("org.bpc.safari.runUpdate")
}

@main
final class AppDelegate: NSObject, NSApplicationDelegate {
    static var pendingAutoUpdate = false
    static var isApplyingUpdate = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let appMenu = NSApp.mainMenu?.items.first?.submenu else { return }
        let updateItem = NSMenuItem(
            title: "Check for Updates…",
            action: #selector(checkForUpdates),
            keyEquivalent: ""
        )
        updateItem.target = self
        appMenu.insertItem(updateItem, at: min(1, appMenu.items.count))
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        !AppDelegate.isApplyingUpdate
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        AppDelegate.isApplyingUpdate ? .terminateCancel : .terminateNow
    }

    func application(_ application: NSApplication, open urls: [URL]) {
        guard urls.contains(where: {
            $0.scheme?.lowercased() == "bpc-safari" && $0.host?.lowercased() == "update"
        }) else {
            return
        }
        AppDelegate.pendingAutoUpdate = true
        NSApp.activate(ignoringOtherApps: true)
        for window in NSApp.windows {
            window.deminiaturize(nil)
            window.makeKeyAndOrderFront(nil)
        }
        NotificationCenter.default.post(name: .bpcRunUpdate, object: nil)
    }

    @objc private func checkForUpdates() {
        NotificationCenter.default.post(name: .bpcCheckForUpdates, object: nil)
    }
}
