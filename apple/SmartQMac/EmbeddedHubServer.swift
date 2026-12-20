import Foundation

/// 맥 앱 안에 허브 서버(Node)를 띄워 큐 생성·GO·현장 기기 연결을 한 앱에서 처리합니다.
@MainActor
final class EmbeddedHubServer: ObservableObject {
    @Published private(set) var isRunning = false
    @Published private(set) var port: Int = 8080
    @Published var lastError: String?
    @Published private(set) var hubURL: URL = URL(string: "http://127.0.0.1:8080")!

    private var process: Process?
    private var logPipe: Pipe?

    /// Resources/HubBundle 레이아웃: node, dist-server/, dist-hub/, package node_modules 일부
    private var bundleRoot: URL? {
        Bundle.main.resourceURL?.appendingPathComponent("HubBundle", isDirectory: true)
    }

    func start() {
        guard process == nil else { return }
        lastError = nil

        guard let root = bundleRoot,
              FileManager.default.fileExists(atPath: root.path) else {
            lastError = "HubBundle이 없습니다. 빌드 전 scripts/sync-hub-bundle-for-mac.sh 를 실행하세요."
            return
        }

        let nodeURL = root.appendingPathComponent("node")
        let entry = root.appendingPathComponent("dist-server/server/index.js")
        guard FileManager.default.isExecutableFile(atPath: nodeURL.path) else {
            lastError = "HubBundle/node 실행 파일이 없습니다."
            return
        }
        guard FileManager.default.fileExists(atPath: entry.path) else {
            lastError = "HubBundle/dist-server 가 없습니다."
            return
        }

        let dataDir = applicationSupportDataDir()
        try? FileManager.default.createDirectory(at: dataDir, withIntermediateDirectories: true)

        let proc = Process()
        proc.executableURL = nodeURL
        proc.arguments = [entry.path]
        proc.currentDirectoryURL = root

        var env = ProcessInfo.processInfo.environment
        env["SMARTQ_ROOT"] = root.path
        env["SMARTQ_PORT"] = String(port)
        env["SMARTQ_HOST"] = "0.0.0.0"
        env["SMARTQ_DATA_DIR"] = dataDir.path
        env["NODE_PATH"] = root.appendingPathComponent("node_modules").path
        proc.environment = env

        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = pipe
        logPipe = pipe

        proc.terminationHandler = { [weak self] p in
            Task { @MainActor in
                self?.isRunning = false
                if p.terminationStatus != 0 {
                    self?.lastError = "허브 서버가 종료되었습니다 (code \(p.terminationStatus))"
                }
                self?.process = nil
            }
        }

        do {
            try proc.run()
            process = proc
            isRunning = true
            hubURL = URL(string: "http://127.0.0.1:\(port)")!
            // 기동 직후 health 폴링은 화면에서
        } catch {
            lastError = error.localizedDescription
            process = nil
            isRunning = false
        }
    }

    func stop() {
        process?.terminate()
        process = nil
        isRunning = false
    }

    private func applicationSupportDataDir() -> URL {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
            ?? URL(fileURLWithPath: NSTemporaryDirectory())
        return base.appendingPathComponent("SmartQ", isDirectory: true)
            .appendingPathComponent("data", isDirectory: true)
    }
}
