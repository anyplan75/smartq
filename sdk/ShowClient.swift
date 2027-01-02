import Foundation

/// SmartQ 공통 통신 모듈 (순수 Swift, URLSessionWebSocketTask)
///
/// 사용 예:
/// ```swift
/// let client = ShowClient(hubHost: "192.168.0.10", role: .lighting)
/// client.onGo = { cue, meta in /* 장비 제어 */ }
/// client.connect()
/// ```
///
/// REGISTER / HEARTBEAT(2초) / TIME_SYNC / 자동재연결 / GO·PANIC ACK(즉시)는 자동입니다.
/// 개발자는 onStandby / onGo / onPanic / onRestoreState 만 구현하면 됩니다.

public enum ShowClientRole: String, Sendable {
    case lighting = "LIGHTING"
    case intercom = "INTERCOM"
    case audio = "AUDIO"
    case video = "VIDEO"
}

public struct ShowCue: Sendable {
    public let id: String
    public let part: String
    public let memo: String
    public let raw: [String: Any]

    public init(id: String, part: String, memo: String, raw: [String: Any]) {
        self.id = id
        self.part = part
        self.memo = memo
        self.raw = raw
    }
}

public struct ShowGoMeta: Sendable {
    public let executeAt: TimeInterval
    public let localExecuteAt: TimeInterval
    public let firedAt: TimeInterval
    public let errorMs: Double
    public let msgId: String
}

public final class ShowClient: @unchecked Sendable {
    public static let heartbeatIntervalMs: Int = 2000
    public static let ackTimeoutMs: Int = 500

    public let clientId: String
    public let role: ShowClientRole
    public let name: String
    public private(set) var clockOffsetMs: Double = 0
    public private(set) var isConnected: Bool = false

    public var onStandby: ((ShowCue, Int) -> Void)?
    public var onGo: ((ShowCue, ShowGoMeta) -> Void)?
    public var onPanic: ((String?) -> Void)?
    public var onRestoreState: (([String: Any], String) -> Void)?
    public var onConnectionChange: ((Bool) -> Void)?
    public var onLog: ((String) -> Void)?

    private let hubHost: String
    private let port: Int
    private let secure: Bool
    private var task: URLSessionWebSocketTask?
    private var session: URLSession?
    private var heartbeatTimer: Timer?
    private var reconnectWork: DispatchWorkItem?
    private var intentionallyClosed = false
    private let queue = DispatchQueue(label: "smartq.showclient")

    public init(
        hubHost: String,
        role: ShowClientRole,
        port: Int = 43600,
        name: String? = nil,
        clientId: String? = nil,
        secure: Bool = false
    ) {
        self.hubHost = hubHost
        self.role = role
        self.port = port
        self.name = name ?? role.rawValue
        self.clientId = clientId ?? "\(role.rawValue.lowercased())_\(UUID().uuidString.prefix(6))"
        self.secure = secure
    }

    public var wsURL: URL {
        let scheme = secure ? "wss" : "ws"
        return URL(string: "\(scheme)://\(hubHost):\(port)/ws")!
    }

    public func connect() {
        intentionallyClosed = false
        reconnectWork?.cancel()
        let session = URLSession(configuration: .default)
        self.session = session
        let task = session.webSocketTask(with: wsURL)
        self.task = task
        task.resume()
        log("연결 시도 \(wsURL.absoluteString)")
        receiveLoop()
        // open 직후 REGISTER (URLSessionWebSocket은 open 콜백이 없어 곧바로 전송 시도)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            self?.onSocketReady()
        }
    }

    public func disconnect() {
        intentionallyClosed = true
        reconnectWork?.cancel()
        stopHeartbeat()
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        setConnected(false)
    }

    // MARK: - Private

    private func onSocketReady() {
        setConnected(true)
        log("연결됨 → REGISTER")
        send([
            "type": "REGISTER",
            "msgId": msgId("reg"),
            "sentAt": nowMs(),
            "clientId": clientId,
            "part": role.rawValue,
            "name": name,
        ])
        requestTimeSync()
        startHeartbeat()
    }

    private func startHeartbeat() {
        stopHeartbeat()
        DispatchQueue.main.async {
            self.heartbeatTimer = Timer.scheduledTimer(
                withTimeInterval: Double(Self.heartbeatIntervalMs) / 1000.0,
                repeats: true
            ) { [weak self] _ in
                guard let self else { return }
                self.send([
                    "type": "HEARTBEAT",
                    "msgId": self.msgId("hb"),
                    "sentAt": self.nowMs(),
                    "clientId": self.clientId,
                ])
                self.requestTimeSync()
            }
        }
    }

    private func stopHeartbeat() {
        DispatchQueue.main.async {
            self.heartbeatTimer?.invalidate()
            self.heartbeatTimer = nil
        }
    }

    private func requestTimeSync() {
        send([
            "type": "TIME_SYNC_REQ",
            "msgId": msgId("ts"),
            "sentAt": nowMs(),
            "clientId": clientId,
            "clientTimeMs": nowMs(),
        ])
    }

    private func receiveLoop() {
        task?.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .failure:
                self.handleClose()
            case .success(let message):
                switch message {
                case .string(let text):
                    self.handleMessage(text)
                case .data(let data):
                    if let text = String(data: data, encoding: .utf8) {
                        self.handleMessage(text)
                    }
                @unknown default:
                    break
                }
                self.receiveLoop()
            }
        }
    }

    private func handleClose() {
        setConnected(false)
        stopHeartbeat()
        log("연결 종료")
        guard !intentionallyClosed else { return }
        let work = DispatchWorkItem { [weak self] in
            self?.log("1초 후 재연결…")
            self?.connect()
        }
        reconnectWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 1, execute: work)
    }

    private func handleMessage(_ raw: String) {
        guard let data = raw.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = obj["type"] as? String
        else { return }

        switch type {
        case "TIME_SYNC_RES":
            if let offset = obj["clockOffsetMs"] as? Double {
                clockOffsetMs = offset
            } else if let offset = obj["clockOffsetMs"] as? Int {
                clockOffsetMs = Double(offset)
            }
            log("TIME_SYNC offset=\(Int(clockOffsetMs))ms")

        case "STANDBY":
            if let cueObj = obj["cue"] as? [String: Any],
               let cue = parseCue(cueObj),
               let seconds = obj["secondsBefore"] as? Int {
                onStandby?(cue, seconds)
                log("STANDBY \(seconds)s \(cue.id)")
            }

        case "GO":
            handleGo(obj)

        case "PANIC":
            let reason = obj["reason"] as? String
            if let mid = obj["msgId"] as? String {
                sendAck(refMsgId: mid, cueId: "__panic__", ok: true)
            }
            onPanic?(reason)
            log("PANIC \(reason ?? "")")

        case "RESTORE_STATE":
            let state = obj["state"] as? [String: Any] ?? [:]
            let target = obj["targetCueId"] as? String ?? ""
            onRestoreState?(state, target)
            log("RESTORE_STATE → \(target)")

        case "ERROR":
            let code = obj["code"] as? String ?? ""
            let message = obj["message"] as? String ?? ""
            log("ERROR \(code): \(message)")

        default:
            break
        }
    }

    private func handleGo(_ obj: [String: Any]) {
        guard let cueObj = obj["cue"] as? [String: Any],
              let cue = parseCue(cueObj),
              let msgId = obj["msgId"] as? String
        else { return }

        if cue.part != "ALL" && cue.part != role.rawValue { return }

        sendAck(refMsgId: msgId, cueId: cue.id, ok: true)

        let executeAt: Double
        if let v = obj["executeAt"] as? Double { executeAt = v }
        else if let v = obj["executeAt"] as? Int { executeAt = Double(v) }
        else { return }

        let localExecuteAt = executeAt - clockOffsetMs
        let delay = max(0, (localExecuteAt - nowMs()) / 1000.0)

        log("GO 예약 \(cue.id) \(Int(delay * 1000))ms 후")
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
            guard let self else { return }
            let firedAt = self.nowMs()
            let errorMs = firedAt - localExecuteAt
            let meta = ShowGoMeta(
                executeAt: executeAt,
                localExecuteAt: localExecuteAt,
                firedAt: firedAt,
                errorMs: errorMs,
                msgId: msgId
            )
            self.onGo?(cue, meta)
            self.log(String(format: "GO 실행 %@ 오차=%.2fs", cue.id, errorMs / 1000.0))
        }
    }

    private func sendAck(refMsgId: String, cueId: String, ok: Bool) {
        send([
            "type": "ACK",
            "msgId": msgId("ack"),
            "sentAt": nowMs(),
            "clientId": clientId,
            "refMsgId": refMsgId,
            "cueId": cueId,
            "ok": ok,
        ])
    }

    private func send(_ dict: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: dict),
              let text = String(data: data, encoding: .utf8)
        else { return }
        task?.send(.string(text)) { [weak self] error in
            if error != nil {
                self?.handleClose()
            }
        }
    }

    private func parseCue(_ obj: [String: Any]) -> ShowCue? {
        guard let id = obj["id"] as? String else { return nil }
        let part = obj["part"] as? String ?? "ALL"
        let memo = obj["memo"] as? String ?? id
        return ShowCue(id: id, part: part, memo: memo, raw: obj)
    }

    private func setConnected(_ value: Bool) {
        isConnected = value
        DispatchQueue.main.async {
            self.onConnectionChange?(value)
        }
    }

    private func nowMs() -> Double {
        Date().timeIntervalSince1970 * 1000.0
    }

    private func msgId(_ prefix: String) -> String {
        "\(prefix)_\(Int(nowMs()))_\(Int.random(in: 1000...9999))"
    }

    private func log(_ line: String) {
        let text = "[\(role.rawValue)] \(line)"
        DispatchQueue.main.async {
            self.onLog?(text)
        }
    }
}
