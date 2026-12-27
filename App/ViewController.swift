import Cocoa
import SafariServices
import Security
import WebKit

private let extensionBundleIdentifier = "org.bpc.safari.Bypass-Paywalls-Clean-for-Safari.Extension"
private let installedAppPath = "/Applications/Bypass Paywalls Clean for Safari.app"

private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?

    init(_ target: WKScriptMessageHandler) {
        self.target = target
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

final class ViewController: NSViewController, WKNavigationDelegate, WKScriptMessageHandler, NSWindowDelegate {
    @IBOutlet var webView: WKWebView!

    private enum UpdateMode {
        case unsigned
        case wrongLocation
        case ready
    }

    private var updateMode: UpdateMode = .ready
    private var isBusy = false
    private var isApplyingUpdate = false
    private var updateAvailable = false
    private var availableRemoteVersion: String?
    private var isWebViewLoaded = false
    private var hasAutoChecked = false
    private var autoApplyPending = false
    private var isOpeningPreferences = false
    private let preUpdateBuildKey = "bpcPreUpdateBuild"
    private var didJustUpdate = false
    private var runningProcess: Process?
    private var checkObserver: NSObjectProtocol?
    private var runUpdateObserver: NSObjectProtocol?

    private var installedVersion: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
    }

    private var installedBuild: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1"
    }

    override func viewDidLoad() {
        super.viewDidLoad()

        if let previousBuild = UserDefaults.standard.string(forKey: preUpdateBuildKey) {
            UserDefaults.standard.removeObject(forKey: preUpdateBuildKey)
            didJustUpdate = (previousBuild != installedBuild)
        }

        updateMode = detectUpdateMode()

        webView.navigationDelegate = self
        webView.configuration.userContentController.add(WeakScriptMessageHandler(self), name: "controller")

        if let htmlURL = Bundle.main.url(forResource: "Main", withExtension: "html"),
           let resourceURL = Bundle.main.resourceURL {
            webView.loadFileURL(htmlURL, allowingReadAccessTo: resourceURL)
        }

        checkObserver = NotificationCenter.default.addObserver(
            forName: .bpcCheckForUpdates,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.handleUpdateAction(forceCheck: true)
        }

        runUpdateObserver = NotificationCenter.default.addObserver(
            forName: .bpcRunUpdate,
            object: nil,
            queue: .main
        ) { [weak self] _ in
            self?.handleDeepLinkUpdate()
        }
    }

    override func viewDidAppear() {
        super.viewDidAppear()
        view.window?.delegate = self
    }

    deinit {
        if let checkObserver {
            NotificationCenter.default.removeObserver(checkObserver)
        }
        if let runUpdateObserver {
            NotificationCenter.default.removeObserver(runUpdateObserver)
        }
        if view.window?.delegate === self {
            view.window?.delegate = nil
        }
        if !isApplyingUpdate, let process = runningProcess, process.isRunning {
            process.terminate()
        }
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "controller")
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool {
        !isApplyingUpdate
    }

    func windowWillClose(_ notification: Notification) {
        if !isApplyingUpdate, let process = runningProcess, process.isRunning {
            process.terminate()
        }
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "controller")
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        isWebViewLoaded = true
        sendInitialUpdateState()

        SFSafariExtensionManager.getStateOfSafariExtension(withIdentifier: extensionBundleIdentifier) { state, error in
            guard let state, error == nil else {
                return
            }

            DispatchQueue.main.async {
                if #available(macOS 13, *) {
                    webView.evaluateJavaScript("show(\(state.isEnabled), true)")
                } else {
                    webView.evaluateJavaScript("show(\(state.isEnabled), false)")
                }
            }
        }

        if AppDelegate.pendingAutoUpdate {
            hasAutoChecked = true
            handleDeepLinkUpdate()
        } else if updateMode == .ready && !hasAutoChecked {
            hasAutoChecked = true
            runUpdater(mode: "--check")
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let action = message.body as? String else { return }

        switch action {
        case "open-preferences":
            guard !isApplyingUpdate else { return }
            isOpeningPreferences = true
            if let process = runningProcess, process.isRunning {
                process.terminate()
            }
            SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionBundleIdentifier) { [weak self] error in
                DispatchQueue.main.async {
                    if let error {
                        self?.isOpeningPreferences = false
                        self?.pushUIState([
                            "status": "Could not open Safari Extensions settings: \(error.localizedDescription)",
                            "statusKind": "error"
                        ])
                        return
                    }
                    NSApplication.shared.terminate(nil)
                }
            }
        case "update-action":
            handleUpdateAction()
        default:
            break
        }
    }

    private func detectUpdateMode() -> UpdateMode {
        if isAdhocSigned() {
            return .unsigned
        }
        let currentPath = Bundle.main.bundleURL.standardizedFileURL.resolvingSymlinksInPath().path
        if currentPath != installedAppPath {
            return .wrongLocation
        }
        return .ready
    }

    private func isAdhocSigned() -> Bool {
        var staticCode: SecStaticCode?
        guard SecStaticCodeCreateWithPath(Bundle.main.bundleURL as CFURL, [], &staticCode) == errSecSuccess,
              let staticCode else {
            return true
        }
        var infoCF: CFDictionary?
        guard SecCodeCopySigningInformation(staticCode, [], &infoCF) == errSecSuccess,
              let info = infoCF as? [String: Any],
              let flags = info[kSecCodeInfoFlags as String] as? UInt32 else {
            return true
        }
        return (flags & SecCodeSignatureFlags.adhoc.rawValue) != 0
    }

    private func sendInitialUpdateState() {
        let versionText = "Version \(installedVersion) (Build \(installedBuild))"
        switch updateMode {
        case .unsigned:
            pushUIState([
                "version": versionText,
                "buttonTitle": "Check for Updates…",
                "buttonEnabled": false,
                "status": "Sign with an Apple Development certificate to enable in-app updates.",
                "statusKind": "muted"
            ])
        case .wrongLocation:
            pushUIState([
                "version": versionText,
                "buttonTitle": "Check for Updates…",
                "buttonEnabled": false,
                "status": "Move the app to Applications to update from inside the app.",
                "statusKind": "muted"
            ])
        case .ready:
            pushUIState([
                "version": versionText,
                "buttonTitle": "Check for Updates…",
                "buttonEnabled": true,
                "status": "",
                "statusKind": "muted"
            ])
        }
    }

    private func handleUpdateAction(forceCheck: Bool = false) {
        guard isWebViewLoaded, !isBusy else { return }

        switch updateMode {
        case .unsigned:
            pushUIState([
                "status": "Sign the app with a Personal Team certificate to update it from inside the app.",
                "statusKind": "error"
            ])
            return
        case .wrongLocation:
            pushUIState([
                "status": "Open Bypass Paywalls Clean for Safari from Applications to update it.",
                "statusKind": "error"
            ])
            return
        case .ready:
            break
        }

        if !forceCheck && updateAvailable {
            runUpdater(mode: "--apply")
        } else {
            runUpdater(mode: "--check")
        }
    }

    private func handleDeepLinkUpdate() {
        guard isWebViewLoaded else { return }
        AppDelegate.pendingAutoUpdate = false
        if isBusy {
            if !isApplyingUpdate {
                autoApplyPending = true
            }
            return
        }
        hasAutoChecked = true

        switch updateMode {
        case .unsigned:
            pushUIState([
                "status": "Sign the app with a Personal Team certificate to update it from inside the app.",
                "statusKind": "error"
            ])
            return
        case .wrongLocation:
            pushUIState([
                "status": "Open Bypass Paywalls Clean for Safari from Applications to update it.",
                "statusKind": "error"
            ])
            return
        case .ready:
            break
        }

        if updateAvailable {
            runUpdater(mode: "--apply")
        } else {
            autoApplyPending = true
            runUpdater(mode: "--check")
        }
    }

    private func currentRetryTitle() -> String {
        if updateAvailable, let remote = availableRemoteVersion, remote != installedVersion {
            return "Update to \(remote) & Relaunch"
        }
        if updateAvailable {
            return "Update & Relaunch"
        }
        return "Check for Updates…"
    }

    private func verifyUpdaterScript(completion: @escaping (URL?, String?) -> Void) {
        guard let scriptURL = Bundle.main.resourceURL?
            .appendingPathComponent("SourceUpdater/script/update_from_source.sh"),
            FileManager.default.isExecutableFile(atPath: scriptURL.path) else {
            completion(nil, "The updater script is missing. Reinstall the app from your source checkout.")
            return
        }

        let bundleURL = Bundle.main.bundleURL
        DispatchQueue.global(qos: .userInitiated).async {
            var selfCode: SecCode?
            var staticSelfCode: SecStaticCode?
            var designatedRequirement: SecRequirement?
            if SecCodeCopySelf([], &selfCode) == errSecSuccess, let selfCode,
               SecCodeCopyStaticCode(selfCode, [], &staticSelfCode) == errSecSuccess, let staticSelfCode {
                SecCodeCopyDesignatedRequirement(staticSelfCode, [], &designatedRequirement)
            }
            var signedBundle: SecStaticCode?
            guard let designatedRequirement,
                  SecStaticCodeCreateWithPath(bundleURL as CFURL, [], &signedBundle) == errSecSuccess,
                  let signedBundle,
                  SecStaticCodeCheckValidity(signedBundle, SecCSFlags(rawValue: kSecCSStrictValidate), designatedRequirement) == errSecSuccess else {
                DispatchQueue.main.async {
                    completion(nil, "The app’s signature could not be verified. Reinstall from your source checkout.")
                }
                return
            }

            DispatchQueue.main.async {
                completion(scriptURL, nil)
            }
        }
    }

    private func runUpdater(mode: String) {
        guard !isBusy else { return }

        isBusy = true
        let isApplying = (mode == "--apply")
        isApplyingUpdate = isApplying
        AppDelegate.isApplyingUpdate = isApplying
        pushUIState([
            "buttonTitle": isApplying ? "Updating…" : "Checking…",
            "buttonEnabled": false,
            "preferencesEnabled": !isApplying,
            "status": isApplying ? "Starting update…" : "Checking GitHub for updates…",
            "statusKind": "muted"
        ])

        verifyUpdaterScript { [weak self] scriptURL, errorMessage in
            guard let self else { return }
            guard let scriptURL else {
                self.autoApplyPending = false
                self.isBusy = false
                self.isApplyingUpdate = false
                AppDelegate.isApplyingUpdate = false
                self.pushUIState([
                    "buttonTitle": self.currentRetryTitle(),
                    "buttonEnabled": true,
                    "preferencesEnabled": true,
                    "status": errorMessage ?? "The app’s signature could not be verified.",
                    "statusKind": "error"
                ])
                return
            }
            self.launchUpdaterProcess(scriptURL: scriptURL, mode: mode, isApplying: isApplying)
        }
    }

    private func launchUpdaterProcess(scriptURL: URL, mode: String, isApplying: Bool) {
        var arguments = [scriptURL.path, mode]
        if isApplying {
            arguments.append("--wait-pid")
            arguments.append(String(ProcessInfo.processInfo.processIdentifier))
        }

        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/bin/bash")
        process.arguments = arguments

        var env = ProcessInfo.processInfo.environment
        env["GIT_TERMINAL_PROMPT"] = "0"
        env["PATH"] = "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin"
        process.environment = env

        let stdoutPipe = Pipe()
        let stderrPipe = Pipe()
        process.standardOutput = stdoutPipe
        process.standardError = stderrPipe

        let currentInstalledVersion = self.installedVersion
        let ioQueue = DispatchQueue(label: "org.bpc.safari.updater.io")
        var ioClosed = false
        var stdoutBuffer = Data()
        var stderrBuffer = Data()
        var readyToSwap = false
        var detectedAppUpdate = false
        var checkResult: (available: Bool, installed: String, remote: String)?

        func processStdoutLine(_ line: String) {
            if line.hasPrefix("STATUS:") {
                let message = String(line.dropFirst("STATUS:".count))
                DispatchQueue.main.async { [weak self] in
                    self?.pushUIState([
                        "status": message,
                        "statusKind": "muted"
                    ])
                }
            } else if line.hasPrefix("UP_TO_DATE:") {
                let parts = line.split(separator: ":", omittingEmptySubsequences: false)
                let version = parts.count > 1 ? String(parts[1]) : currentInstalledVersion
                checkResult = (false, version, version)
            } else if line.hasPrefix("UPDATE_AVAILABLE:") {
                let parts = line.split(separator: ":", omittingEmptySubsequences: false)
                let installed = parts.count > 1 ? String(parts[1]) : currentInstalledVersion
                let remote = parts.count > 2 ? String(parts[2]) : currentInstalledVersion
                checkResult = (true, installed, remote)
            } else if line == "APP_UPDATE_AVAILABLE" {
                detectedAppUpdate = true
            } else if line == "READY_TO_SWAP" {
                readyToSwap = true
            }
        }

        stdoutPipe.fileHandleForReading.readabilityHandler = { handle in
            ioQueue.sync {
                guard !ioClosed else { return }
                let chunk = handle.availableData
                guard !chunk.isEmpty else {
                    handle.readabilityHandler = nil
                    return
                }
                stdoutBuffer.append(chunk)
                var lines: [String] = []
                while let nlIndex = stdoutBuffer.firstIndex(of: 0x0A) {
                    let lineData = stdoutBuffer.subdata(in: stdoutBuffer.startIndex..<nlIndex)
                    stdoutBuffer.removeSubrange(stdoutBuffer.startIndex...nlIndex)
                    if let line = String(data: lineData, encoding: .utf8) {
                        lines.append(line.trimmingCharacters(in: .whitespacesAndNewlines))
                    }
                }
                for line in lines where !line.isEmpty {
                    processStdoutLine(line)
                }
            }
        }

        stderrPipe.fileHandleForReading.readabilityHandler = { handle in
            ioQueue.sync {
                guard !ioClosed else { return }
                let chunk = handle.availableData
                guard !chunk.isEmpty else {
                    handle.readabilityHandler = nil
                    return
                }
                stderrBuffer.append(chunk)
            }
        }

        process.terminationHandler = { [weak self] proc in
            var stderrText = ""
            var finalReady = false
            var finalAppUpdate = false
            var finalCheck: (available: Bool, installed: String, remote: String)?

            ioQueue.sync {
                ioClosed = true
                stdoutPipe.fileHandleForReading.readabilityHandler = nil
                stderrPipe.fileHandleForReading.readabilityHandler = nil

                stdoutBuffer.append(stdoutPipe.fileHandleForReading.readDataToEndOfFile())
                stderrBuffer.append(stderrPipe.fileHandleForReading.readDataToEndOfFile())
                try? stdoutPipe.fileHandleForReading.close()
                try? stderrPipe.fileHandleForReading.close()

                let trailingOut = String(data: stdoutBuffer, encoding: .utf8) ?? ""
                stderrText = String(data: stderrBuffer, encoding: .utf8) ?? ""

                for rawLine in trailingOut.split(separator: "\n") {
                    let line = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !line.isEmpty {
                        processStdoutLine(line)
                    }
                }

                finalReady = readyToSwap
                finalAppUpdate = detectedAppUpdate
                finalCheck = checkResult
            }

            DispatchQueue.main.async {
                guard let self else { return }
                self.runningProcess = nil
                self.isBusy = false
                self.isApplyingUpdate = false
                AppDelegate.isApplyingUpdate = false
                if self.isOpeningPreferences {
                    self.autoApplyPending = false
                    return
                }

                if proc.terminationStatus == 0 {
                    if isApplying && finalReady {
                        UserDefaults.standard.set(self.installedBuild, forKey: self.preUpdateBuildKey)
                        self.pushUIState([
                            "status": "Installing update and relaunching…",
                            "statusKind": "success"
                        ])
                        NSApp.terminate(nil)
                        return
                    }

                    if let finalCheck {
                        let shouldAutoApply = self.autoApplyPending
                        self.autoApplyPending = false
                        let appNote = finalAppUpdate
                            ? " Companion app changes are also available — run ./script/build_and_run.sh --install when convenient."
                            : ""
                        if finalCheck.available {
                            self.updateAvailable = true
                            self.availableRemoteVersion = finalCheck.remote
                            let message: String
                            let buttonTitle: String
                            if finalCheck.remote != finalCheck.installed {
                                message = "Update available: \(finalCheck.remote) (installed: \(finalCheck.installed))." + appNote
                                buttonTitle = "Update to \(finalCheck.remote) & Relaunch"
                            } else {
                                message = "Newer extension files are available on GitHub (version \(finalCheck.remote))." + appNote
                                buttonTitle = "Update & Relaunch"
                            }
                            self.pushUIState([
                                "buttonTitle": buttonTitle,
                                "buttonEnabled": true,
                                "preferencesEnabled": true,
                                "status": message,
                                "statusKind": "accent"
                            ])
                            if shouldAutoApply {
                                self.runUpdater(mode: "--apply")
                            }
                        } else {
                            self.updateAvailable = false
                            self.availableRemoteVersion = nil
                            let statusMessage: String
                            if self.didJustUpdate {
                                self.didJustUpdate = false
                                statusMessage = "Updated to version \(finalCheck.installed). Quit and reopen Safari (⌘Q) if it still shows the previous version." + appNote
                            } else {
                                statusMessage = "You’re up to date (version \(finalCheck.installed))." + appNote
                            }
                            self.pushUIState([
                                "buttonTitle": "Check for Updates…",
                                "buttonEnabled": true,
                                "preferencesEnabled": true,
                                "status": statusMessage,
                                "statusKind": "success"
                            ])
                        }
                        return
                    }
                }

                self.autoApplyPending = false

                let errorMessage = Self.extractUserError(from: stderrText)
                    ?? (isApplying ? "Could not complete the update." : "Could not check for updates.")
                self.pushUIState([
                    "buttonTitle": self.currentRetryTitle(),
                    "buttonEnabled": true,
                    "preferencesEnabled": true,
                    "status": errorMessage,
                    "statusKind": "error"
                ])
            }
        }

        do {
            try process.run()
            runningProcess = process
        } catch {
            stdoutPipe.fileHandleForReading.readabilityHandler = nil
            stderrPipe.fileHandleForReading.readabilityHandler = nil
            try? stdoutPipe.fileHandleForReading.close()
            try? stderrPipe.fileHandleForReading.close()
            autoApplyPending = false
            isBusy = false
            isApplyingUpdate = false
            AppDelegate.isApplyingUpdate = false
            pushUIState([
                "buttonTitle": currentRetryTitle(),
                "buttonEnabled": true,
                "preferencesEnabled": true,
                "status": "Could not start the updater: \(error.localizedDescription)",
                "statusKind": "error"
            ])
        }
    }

    private static func extractUserError(from stderr: String) -> String? {
        let lines = stderr
            .split(whereSeparator: \.isNewline)
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
        guard !lines.isEmpty else { return nil }
        if let explicit = lines.last(where: { $0.hasPrefix("ERROR:") }) {
            return String(explicit.dropFirst("ERROR:".count)).trimmingCharacters(in: .whitespaces)
        }
        return lines.last
    }

    private func pushUIState(_ payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let json = String(data: data, encoding: .utf8) else {
            return
        }
        webView.evaluateJavaScript("window.bpcUpdateUI && window.bpcUpdateUI(\(json))")
    }
}
