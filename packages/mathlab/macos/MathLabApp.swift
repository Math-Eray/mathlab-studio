// MathLab Studio — native macOS shell.
// Owns the local research engine (embedded Node + bundle), shows a Dock icon and a menu,
// opens the UI as a normal tab in Microsoft Edge (falls back to the default browser),
// and stops the engine on ⌘Q / Dock → Quit. The engine listens on 127.0.0.1 only.
import Cocoa

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var engine: Process?
    private let port = ProcessInfo.processInfo.environment["MATHLAB_PORT"] ?? "4747"
    private var url: URL { URL(string: "http://127.0.0.1:\(port)/")! }
    private let res = Bundle.main.resourceURL!
    private let logURL = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".mathlab/logs/server.log")

    func applicationDidFinishLaunching(_ note: Notification) {
        buildMenu()
        if healthy() { openUI(); return }          // already running (e.g. from the CLI): just open it
        startEngine()
        DispatchQueue.global().async {
            for _ in 0..<60 { if self.healthy() { break }; Thread.sleep(forTimeInterval: 0.25) }
            DispatchQueue.main.async {
                if self.healthy() { self.openUI() } else { self.fail("The engine did not start. Log: \(self.logURL.path)") }
            }
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool { openUI(); return false }
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
    func applicationWillTerminate(_ note: Notification) {
        guard let p = engine, p.isRunning else { return }
        p.terminate()                               // SIGTERM; the engine releases its research leases
        let deadline = Date().addingTimeInterval(4)
        while p.isRunning && Date() < deadline { Thread.sleep(forTimeInterval: 0.1) }
        if p.isRunning { kill(p.processIdentifier, SIGKILL) }
    }

    // MARK: engine
    private func startEngine() {
        try? FileManager.default.createDirectory(at: logURL.deletingLastPathComponent(), withIntermediateDirectories: true)
        if !FileManager.default.fileExists(atPath: logURL.path) { FileManager.default.createFile(atPath: logURL.path, contents: nil) }
        let log = try? FileHandle(forWritingTo: logURL); log?.seekToEndOfFile()
        let p = Process()
        p.executableURL = res.appendingPathComponent("node")
        p.arguments = ["--no-warnings", res.appendingPathComponent("app/dist/mathlab.mjs").path, "serve", "--port", port]
        var env = ProcessInfo.processInfo.environment
        env["PATH"] = userPath()
        env["MATHLAB_WEB_DIR"] = res.appendingPathComponent("web").path
        p.environment = env
        p.standardOutput = log; p.standardError = log
        p.terminationHandler = { proc in
            DispatchQueue.main.async { if proc.terminationReason == .uncaughtSignal || proc.terminationStatus != 0 { NSLog("MathLab engine exited (\(proc.terminationStatus))") } }
        }
        do { try p.run(); engine = p } catch { fail("Cannot start the engine: \(error.localizedDescription)") }
    }

    /// GUI apps get a minimal PATH; ask the login shell (5 s max) and add the usual CLI locations.
    private func userPath() -> String {
        let home = FileManager.default.homeDirectoryForCurrentUser.path
        var parts: [String] = []
        let sh = Process(); sh.executableURL = URL(fileURLWithPath: "/bin/zsh"); sh.arguments = ["-ilc", "printf %s \"$PATH\""]
        let pipe = Pipe(); sh.standardOutput = pipe; sh.standardError = FileHandle.nullDevice
        if (try? sh.run()) != nil {
            let deadline = Date().addingTimeInterval(5)
            while sh.isRunning && Date() < deadline { Thread.sleep(forTimeInterval: 0.05) }
            if sh.isRunning { sh.terminate() } else if let s = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8), !s.isEmpty { parts.append(s) }
        }
        if let nvm = try? FileManager.default.contentsOfDirectory(atPath: "\(home)/.nvm/versions/node") { parts += nvm.sorted().reversed().map { "\(home)/.nvm/versions/node/\($0)/bin" } }
        parts += ["\(home)/.local/bin", "\(home)/.claude/local", "\(home)/.elan/bin", "/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]
        return parts.joined(separator: ":")
    }

    private func healthy() -> Bool {
        var req = URLRequest(url: url.appendingPathComponent("api/v1/health")); req.timeoutInterval = 1
        let sem = DispatchSemaphore(value: 0); var ok = false
        URLSession.shared.dataTask(with: req) { _, resp, _ in ok = (resp as? HTTPURLResponse)?.statusCode == 200; sem.signal() }.resume()
        _ = sem.wait(timeout: .now() + 1.5)
        return ok
    }

    // MARK: UI
    @objc func openUI() {
        let edge = URL(fileURLWithPath: "/Applications/Microsoft Edge.app")
        if FileManager.default.fileExists(atPath: edge.path) {
            NSWorkspace.shared.open([url], withApplicationAt: edge, configuration: NSWorkspace.OpenConfiguration()) { _, err in
                if err != nil { NSWorkspace.shared.open(self.url) }
            }
        } else { NSWorkspace.shared.open(url) }
    }
    @objc func openLog() { NSWorkspace.shared.open(logURL) }
    @objc func openData() { NSWorkspace.shared.open(FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".mathlab")) }

    private func buildMenu() {
        let main = NSMenu()
        let appItem = NSMenuItem(); main.addItem(appItem)
        let m = NSMenu(title: "MathLab Studio")
        m.addItem(withTitle: "Open MathLab in Edge", action: #selector(openUI), keyEquivalent: "o")
        m.addItem(withTitle: "Open data folder", action: #selector(openData), keyEquivalent: "")
        m.addItem(withTitle: "Show engine log", action: #selector(openLog), keyEquivalent: "l")
        m.addItem(.separator())
        m.addItem(withTitle: "Quit MathLab Studio (stops the engine)", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appItem.submenu = m
        NSApp.mainMenu = main
    }
    func applicationDockMenu(_ sender: NSApplication) -> NSMenu? {
        let m = NSMenu()
        m.addItem(withTitle: "Open MathLab in Edge", action: #selector(openUI), keyEquivalent: "")
        m.addItem(withTitle: "Show engine log", action: #selector(openLog), keyEquivalent: "")
        return m
    }
    private func fail(_ msg: String) {
        let a = NSAlert(); a.messageText = "MathLab Studio"; a.informativeText = msg; a.addButton(withTitle: "Show log"); a.addButton(withTitle: "OK")
        if a.runModal() == .alertFirstButtonReturn { openLog() }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
// Treat SIGTERM (logout, shutdown, kill) like ⌘Q so the engine is always stopped cleanly.
signal(SIGTERM, SIG_IGN)
let sigterm = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
sigterm.setEventHandler { NSApp.terminate(nil) }
sigterm.resume()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
