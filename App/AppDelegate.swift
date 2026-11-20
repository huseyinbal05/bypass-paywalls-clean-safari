import Cocoa

extension Notification.Name {
    static let bpcCheckForUpdates = Notification.Name("org.bpc.safari.checkForUpdates")
}

@main
final class AppDelegate: NSObject, NSApplicationDelegate {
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
        true
    }

    @objc private func checkForUpdates() {
        NotificationCenter.default.post(name: .bpcCheckForUpdates, object: nil)
    }
}
