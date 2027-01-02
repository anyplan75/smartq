import Foundation

/// 맥 앱 안에 허브 서버(Node)를 띄워 큐 생성·GO·현장 기기 연결을 한 앱에서 처리합니다.
@MainActor
final class EmbeddedHubServer: ObservableObject {
    @Published private(set) var isRunning = false
    @Published private(set) var port: Int = 43600
    @Published var lastError: String?
    @Published private(set) var hubURL: URL = URL(string: "http://127.0.0.1:43600")!

    private var process: Process?
    private var logPipe: Pipe?
    private var logTail = ""

    /// Resources/HubBundle 레이아웃: node, dist-server/, dist-hub/, package node_modules 일부
    private var bundleRoot: URL? {
        Bundle.main.resourceURL?.appendingPathComponent("HubBundle", isDirectory: true)
    }

    func start() {
        guard process == nil else { return }
        lastError = nil
        logTail = ""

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
        // 샌드박스·홈브류 잔여 경로가 Node를 깨뜨리지 않게 정리
        for key in ["DYLD_LIBRARY_PATH", "DYLD_FALLBACK_LIBRARY_PATH", "DYLD_INSERT_LIBRARIES", "NODE_OPTIONS"] {
            env.removeValue(forKey: key)
        }
        env["SMARTQ_ROOT"] = root.path
        env["SMARTQ_PORT"] = String(port)
        env["SMARTQ_HOST"] = "0.0.0.0"
        env["SMARTQ_DATA_DIR"] = dataDir.path
        env["NODE_ENV"] = "production"
        env["NODE_PATH"] = root.appendingPathComponent("node_modules").path
        env["TMPDIR"] = FileManager.default.temporaryDirectory.path
        env["HOME"] = FileManager.default.homeDirectoryForCurrentUser.path
        // OpenAI 키: 관제 UI가 dataDir/secrets 에 저장 · 또는 AppSettings(UserDefaults)
        let trimmed = AppSettings.openAiApiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            env["SMARTQ_AI_API_KEY"] = trimmed
        }
        proc.environment = env

        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = pipe
        logPipe = pipe
        startLogReader(pipe: pipe)

        proc.terminationHandler = { [weak self] p in
            Task { @MainActor in
                self?.isRunning = false
                self?.flushLog(pipe: pipe)
                if p.terminationStatus != 0 {
                    let reason: String
                    if p.terminationReason == .uncaughtSignal {
                        // SIGABRT == 6 → 화면에 "code 6"으로 보이던 원인
                        reason = "신호 \(p.terminationStatus) (SIGABRT=6이면 샌드박스·Node 서명/JIT 문제)"
                    } else {
                        reason = "종료 코드 \(p.terminationStatus)"
                    }
                    let log = self?.logTail.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                    if log.isEmpty {
                        self?.lastError = "허브 서버가 종료되었습니다 (\(reason))"
                    } else {
                        let clip = String(log.suffix(600))
                        self?.lastError = "허브 서버가 종료되었습니다 (\(reason))\n\(clip)"
                    }
                }
                self?.process = nil
            }
        }

        do {
            try proc.run()
            process = proc
            isRunning = true
            hubURL = URL(string: "http://127.0.0.1:\(port)")!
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

    private func startLogReader(pipe: Pipe) {
        pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let chunk = String(data: data, encoding: .utf8) else { return }
            Task { @MainActor in
                self?.appendLog(chunk)
            }
        }
    }

    private func flushLog(pipe: Pipe) {
        pipe.fileHandleForReading.readabilityHandler = nil
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        if let chunk = String(data: data, encoding: .utf8), !chunk.isEmpty {
            appendLog(chunk)
        }
    }

    private func appendLog(_ chunk: String) {
        logTail += chunk
        if logTail.count > 4000 {
            logTail = String(logTail.suffix(3000))
        }
    }
}
