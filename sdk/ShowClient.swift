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
///
/// 스마트 스코어의 박에 맞추려면 client.song을 씁니다. 메인 스레드에서만 부릅니다(sdk/README.md).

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
    /// 허브 시각 = 이 기기의 시각 + clockOffsetMs
    public var clockOffsetMs: Double { clock.offsetMs }
    public private(set) var isConnected: Bool = false

    public var onStandby: ((ShowCue, Int) -> Void)?
    public var onGo: ((ShowCue, ShowGoMeta) -> Void)?
    public var onPanic: ((String?) -> Void)?
    public var onRestoreState: (([String: Any], String) -> Void)?
    public var onConnectionChange: ((Bool) -> Void)?
    public var onLog: ((String) -> Void)?
    /// 스마트 스코어의 곡 위치와 박, 예약
    public private(set) lazy var song = SongSync { [clock] in SongSync.localNow() + clock.offsetMs }

    private let hubHost: String
    private let port: Int
    private let secure: Bool
    private var task: URLSessionWebSocketTask?
    private var session: URLSession?
    private let clock = HubClock()
    private var heartbeatTimer: Timer?
    private var syncTimer: Timer?
    private var reconnectWork: DispatchWorkItem?
    private var intentionallyClosed = false

    public init(
        hubHost: String,
        role: ShowClientRole,
        port: Int = 8080,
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
        task?.cancel(with: .goingAway, reason: nil)
        self.session?.finishTasksAndInvalidate()
        let session = URLSession(configuration: .default)
        self.session = session
        let task = session.webSocketTask(with: wsURL)
        self.task = task
        task.resume()
        log("연결 시도 \(wsURL.absoluteString)")
        receiveLoop(task)
        // open 직후 REGISTER (URLSessionWebSocket은 open 콜백이 없어 곧바로 전송 시도)
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [weak self] in
            guard let self, self.task === task else { return }
            self.onSocketReady()
        }
    }

    public func disconnect() {
        intentionallyClosed = true
        reconnectWork?.cancel()
        stopTimers()
        task?.cancel(with: .goingAway, reason: nil)
        task = nil
        session?.finishTasksAndInvalidate()
        setConnected(false)
        DispatchQueue.main.async { self.song.clear() }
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
        requestTimeSync(count: 1)
        startHeartbeat()
    }

    private func startHeartbeat() {
        DispatchQueue.main.async {
            self.heartbeatTimer?.invalidate()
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
            }
        }
    }

    private func stopTimers() {
        DispatchQueue.main.async {
            self.heartbeatTimer?.invalidate()
            self.heartbeatTimer = nil
            self.syncTimer?.invalidate()
            self.syncTimer = nil
        }
    }

    /// 연결되자마자 시계를 맞추려고 0.06초 간격으로 8번 묻고, 그 뒤로는 1초마다 묻습니다.
    private func requestTimeSync(count: Int) {
        let sentAt = nowMs()
        send([
            "type": "TIME_SYNC_REQ",
            "msgId": msgId("ts"),
            "sentAt": sentAt,
            "clientId": clientId,
            "clientTimeMs": sentAt,
        ])
        syncTimer?.invalidate()
        syncTimer = Timer.scheduledTimer(withTimeInterval: count < 8 ? 0.06 : 1, repeats: false) {
            [weak self] _ in self?.requestTimeSync(count: count + 1)
        }
    }

    private func receiveLoop(_ task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            guard let self else { return }
            switch result {
            case .failure:
                self.handleClose(task)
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
                self.receiveLoop(task)
            }
        }
    }

    /// 받기와 보내기가 함께 실패하면 여러 번 불리므로, 지금 연결의 첫 실패에만 다시 연결합니다.
    private func handleClose(_ closed: URLSessionWebSocketTask) {
        DispatchQueue.main.async { [weak self] in
            guard let self, self.task === closed else { return }
            self.task = nil
            self.session?.finishTasksAndInvalidate()
            self.setConnected(false)
            self.stopTimers()
            self.log("연결 종료")
            guard !self.intentionallyClosed else { return }
            let work = DispatchWorkItem { [weak self] in
                self?.log("1초 후 재연결…")
                self?.connect()
            }
            self.reconnectWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 1, execute: work)
        }
    }

    private func handleMessage(_ raw: String) {
        guard let data = raw.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let type = obj["type"] as? String
        else { return }

        switch type {
        case "TIME_SYNC_RES":
            guard let sentAt = (obj["clientTimeMs"] as? NSNumber)?.doubleValue,
                  let hubTime = (obj["hubTimeMs"] as? NSNumber)?.doubleValue
            else { return }
            let before = clockOffsetMs
            let jump = clock.add(sentMs: sentAt, hubMs: hubTime, receivedMs: nowMs())
            if jump != 0 { DispatchQueue.main.async { self.song.shift(jump) } }
            if abs(clockOffsetMs - before) >= 1 {
                log(String(format: "TIME_SYNC offset=%.1fms", clockOffsetMs))
            }

        case "SONG_MAP":
            guard let map = try? JSONDecoder().decode(SongMap.self, from: data) else { return }
            DispatchQueue.main.async { self.song.receive(map) }

        case "SONG_STATE":
            guard let state = try? JSONDecoder().decode(SongState.self, from: data) else { return }
            DispatchQueue.main.async { self.song.receive(state) }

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
        guard let task else { return }
        task.send(.string(text)) { [weak self] error in
            if error != nil {
                self?.handleClose(task)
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
        SongSync.localNow()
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

// MARK: - 스마트 스코어 박자 (sdk/song-sync.ts와 같은 계산)

/// 스코어가 보내는 곡의 박 표
public struct SongMap: Codable, Sendable {
    public struct Beat: Codable, Sendable {
        public let timeSec: Double
        /// 마디 안의 순서. 1이 첫 박
        public let position: Int
    }

    public struct Meter: Codable, Sendable {
        public let timeSec: Double
        public let numerator: Int
        public let denominator: Int
    }

    public struct Section: Codable, Sendable {
        public let id: String
        public let cueId: String?
        public let timeSec: Double
        public let label: String
    }

    public let songId: String
    /// 고칠 때마다 늘어납니다
    public let mapVersion: Int
    public let title: String
    public let durationSec: Double
    public let bpm: Double
    public let beats: [Beat]
    public let meters: [Meter]
    public let sections: [Section]
}

/// 스코어의 재생 상태. 허브 시각이 hubTimeMs일 때 곡의 positionSec초가 들립니다.
public struct SongState: Codable, Sendable {
    public struct Loop: Codable, Sendable {
        public let startSec: Double
        public let endSec: Double
    }

    public struct Meter: Codable, Sendable {
        public let numerator: Int
        public let denominator: Int
    }

    public let songId: String
    public let mapVersion: Int
    public let playing: Bool
    public var hubTimeMs: Double
    public let positionSec: Double
    public let rate: Double
    public let loop: Loop?
    public let bpm: Double
    public let meter: Meter
    public let bar: Int
    public let beat: Int?
}

/// 제품마다 정하는 값
public struct SongTiming: Sendable {
    /// 먼저 움직일 박 수. 정박 제품은 0
    public var leadBeats: Double
    /// 명령을 내린 뒤 실제로 바뀌기까지 걸리는 시간
    public var delayMs: Double

    public init(leadBeats: Double = 0, delayMs: Double = 0) {
        self.leadBeats = leadBeats
        self.delayMs = delayMs
    }
}

/// 이 기기의 시각과 허브 시각의 차이를 잽니다.
public final class HubClock: @unchecked Sendable {
    private struct Sample {
        let offset: Double
        let trip: Double
        let takenAt: Double
    }

    /// 시계는 저마다 빠르기가 조금씩 달라 이보다 오래된 측정은 버립니다.
    private static let keepMs = 40_000.0
    private static let slackMs = 2.0
    /// 허브는 1ms 아래를 버린 값을 주므로 평균만큼 되돌립니다.
    private static let hubRoundingMs = 0.5

    private let lock = NSLock()
    private var samples: [Sample] = []

    public init() {}

    public var offsetMs: Double {
        lock.lock()
        defer { lock.unlock() }
        return best?.offset ?? 0
    }

    /// 허브 시계가 앞의 측정과 맞을 수 없게 바뀌었으면 바뀐 만큼을, 아니면 0을 돌려줍니다.
    public func add(sentMs: Double, hubMs: Double, receivedMs: Double) -> Double {
        lock.lock()
        defer { lock.unlock() }
        let offset = hubMs + Self.hubRoundingMs - (sentMs + receivedMs) / 2
        let trip = max(0, receivedMs - sentMs)
        var jump = 0.0
        if let best, abs(offset - best.offset) > (trip + best.trip) / 2 + Self.slackMs {
            jump = offset - best.offset
            samples = []
        }
        samples = samples.filter { receivedMs - $0.takenAt < Self.keepMs }
        samples.append(Sample(offset: offset, trip: trip, takenAt: receivedMs))
        return jump
    }

    private var best: Sample? {
        samples.reduce(nil as Sample?) { found, sample in
            guard let found, sample.trip > found.trip else { return sample }
            return found
        }
    }
}

/// 곡 위치와 박 계산
public struct SongFollower: Sendable {
    public var map: SongMap?
    public var state: SongState?

    public init() {}

    /// 표와 상태가 같은 곡, 같은 판일 때만 계산합니다.
    public var ready: Bool { current != nil }

    private var current: (map: SongMap, state: SongState)? {
        guard let map, let state, map.beats.count >= 2,
              map.songId == state.songId, map.mapVersion == state.mapVersion
        else { return nil }
        return (map, state)
    }

    /// 허브 시각 hubMs에 울리는 곡의 위치(초)
    public func position(at hubMs: Double) -> Double? {
        guard let state else { return nil }
        guard state.playing else { return state.positionSec }
        let position = state.positionSec + max(0, hubMs - state.hubTimeMs) / 1000 * state.rate
        guard let loop = state.loop, position >= loop.endSec else { return position }
        return loop.startSec
            + (position - loop.startSec).truncatingRemainder(dividingBy: loop.endSec - loop.startSec)
    }

    /// 지금 보여 줄 박의 순서(0부터, 박 사이는 소수). 옮긴 직후에도 이 값으로 바로 맞춥니다.
    public func beat(at hubMs: Double, timing: SongTiming) -> Double? {
        guard let (map, state) = current, let position = position(at: hubMs + timing.delayMs)
        else { return nil }
        let beat = Self.beat(map, position) + timing.leadBeats
        guard let loop = state.loop else { return beat }
        let end = Self.beat(map, loop.endSec)
        return beat < end ? beat : Self.beat(map, loop.startSec) + (beat - end)
    }

    /// 곡의 targetSec에 맞춘 일을 실행할 허브 시각. afterMs 뒤로 그런 때가 없으면 nil.
    /// 재생을 시작하거나 옮긴 자리보다 앞의 일을 빼려면 afterMs에 startMs를 넣습니다.
    public func fireMs(_ targetSec: Double, timing: SongTiming, afterMs: Double) -> Double? {
        guard let (map, state) = current, state.playing else { return nil }
        let lead = Self.beat(map, targetSec) - timing.leadBeats
        var early = timing.leadBeats == 0 ? targetSec : Self.time(map, lead)
        if let loop = state.loop {
            guard targetSec >= loop.startSec, targetSec < loop.endSec else { return nil }
            // 되풀이하는 구간의 처음보다 먼저 움직일 일은 앞 바퀴의 끝에서 합니다.
            if early < loop.startSec {
                early = Self.time(map, Self.beat(map, loop.endSec) - (Self.beat(map, loop.startSec) - lead))
            }
        }
        let at = state.hubTimeMs + (early - state.positionSec) * 1000 / state.rate - timing.delayMs
        if at >= afterMs { return at }
        guard let loop = state.loop else { return nil }
        let lap = (loop.endSec - loop.startSec) * 1000 / state.rate
        return at + ((afterMs - at) / lap).rounded(.up) * lap
    }

    /// 기준점의 곡 위치에 맞춘 일을 실행할 허브 시각
    public func startMs(_ timing: SongTiming) -> Double {
        state.map { $0.hubTimeMs - timing.delayMs } ?? -.infinity
    }

    /// 곡 위치(초)를 박의 순서로 바꿉니다. 양 끝 바깥은 가까운 박의 빠르기로 이어 갑니다.
    private static func beat(_ map: SongMap, _ sec: Double) -> Double {
        let beats = map.beats
        var index = 0
        while index < beats.count - 2, beats[index + 1].timeSec <= sec { index += 1 }
        let from = beats[index].timeSec
        return Double(index) + (sec - from) / (beats[index + 1].timeSec - from)
    }

    private static func time(_ map: SongMap, _ beat: Double) -> Double {
        let beats = map.beats
        let index = Int(min(max(beat.rounded(.down), 0), Double(beats.count - 2)))
        let from = beats[index].timeSec
        return from + (beat - Double(index)) * (beats[index + 1].timeSec - from)
    }
}

public enum SongNews: String, Sendable {
    /// 새 박 표. 곡이 바뀌었거나 박자를 고쳤습니다
    case map
    /// 재생, 멈춤, 이동, 곡 변경. 새 위치의 모습으로 바로 바꿀 때입니다
    case moved
    /// 하던 재생이 그대로 이어집니다
    case state
    /// 6초 동안 소식이 없습니다. 계산과 예약은 곡 끝까지 이어집니다
    case lost
}

/// 실행할 때 알려 주는 값
public struct SongFire: Sendable {
    public let targetSec: Double
    /// 실행하기로 한 허브 시각
    public let hubMs: Double
    /// 실제로 늦은 시간(ms)
    public let lateMs: Double
}

/// 곡 소식을 받아 계산하고, 정한 때에 일을 실행합니다. 허브가 끊겨도 스스로 이어 갑니다.
/// 메인 스레드에서만 부르고, 실행도 메인 스레드에서 합니다.
public final class SongSync: @unchecked Sendable {
    private final class Plan {
        let targets: [Double]
        let timing: SongTiming
        let run: (SongFire) -> Void
        /// 이 허브 시각부터 할 일을 찾습니다
        var from: Double
        var fired: [Double: Double] = [:]
        var timer: DispatchSourceTimer?
        var active = true

        init(targets: [Double], timing: SongTiming, from: Double, run: @escaping (SongFire) -> Void) {
            self.targets = targets
            self.timing = timing
            self.from = from
            self.run = run
        }
    }

    private static let lostSec = 6.0
    /// 새 기준점의 위치가 하던 재생과 이보다 다르면 이동한 것으로 봅니다.
    private static let moveSec = 0.05
    /// 새 기준점은 몇 ms씩 달라집니다. 그 틈에 놓치거나 두 번 하지 않게 하는 여유입니다.
    private static let slipMs = 50.0
    private static let repeatMs = 250.0
    /// 이동 소식이 오는 동안 지나간 일까지는 실행합니다.
    private static let moveGraceMs = 100.0
    private static let longestWaitMs = 500.0

    private static let origin = Date().timeIntervalSince1970 * 1000 - monotonicMs()

    /// 이 기기의 시각(ms). 기기의 시계를 고쳐도 건너뛰지 않습니다.
    public static func localNow() -> Double { origin + monotonicMs() }

    private static func monotonicMs() -> Double {
        Double(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW)) / 1_000_000
    }

    public private(set) var follower = SongFollower()
    /// 소식이 6초 넘게 없음
    public private(set) var lost = false
    public var onNews: ((SongNews) -> Void)?

    private let hubNow: () -> Double
    private var plans: [Plan] = []
    private var lostWork: DispatchWorkItem?
    private var movedAt = -Double.infinity

    public init(hubNow: @escaping () -> Double) {
        self.hubNow = hubNow
    }

    public func receive(_ map: SongMap) {
        heard()
        follower.map = map
        rearm()
        onNews?(.map)
    }

    public func receive(_ state: SongState) {
        heard()
        let news: SongNews = continues(state) ? .state : .moved
        follower.state = state
        if news == .moved {
            movedAt = hubNow()
            for plan in plans {
                plan.from = firstMs(plan.timing)
                plan.fired = [:]
            }
        }
        rearm()
        onNews?(news)
    }

    /// 지금 울리는 곡의 위치(초). 곡 소식이 아직 없으면 nil
    public func position() -> Double? {
        follower.ready ? follower.position(at: hubNow()) : nil
    }

    /// 지금 보여 줄 박의 순서. 곡 소식이 아직 없으면 nil
    public func beat(timing: SongTiming = SongTiming()) -> Double? {
        follower.beat(at: hubNow(), timing: timing)
    }

    /// 곡의 정한 위치(초)마다 run을 부릅니다. 이동해서 건너뛴 위치는 부르지 않습니다.
    /// 돌려받은 함수를 부르면 그만둡니다.
    @discardableResult
    public func schedule(
        _ targets: [Double],
        timing: SongTiming = SongTiming(),
        run: @escaping (SongFire) -> Void
    ) -> () -> Void {
        let plan = Plan(targets: targets, timing: timing, from: firstMs(timing), run: run)
        plans.append(plan)
        arm(plan)
        return { [weak self] in
            plan.active = false
            plan.timer?.cancel()
            self?.plans.removeAll { $0 === plan }
        }
    }

    /// 허브가 다시 켜져 시계가 바뀌었을 때, 하던 재생이 튀지 않게 기준을 옮깁니다.
    func shift(_ jumpMs: Double) {
        follower.state?.hubTimeMs += jumpMs
        for plan in plans {
            plan.from += jumpMs
            plan.fired = plan.fired.mapValues { $0 + jumpMs }
        }
        rearm()
    }

    /// 가진 곡을 잊고 예약을 멈춥니다.
    public func clear() {
        lostWork?.cancel()
        lost = false
        follower = SongFollower()
        rearm()
    }

    private func heard() {
        lost = false
        lostWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            self?.lost = true
            self?.onNews?(.lost)
        }
        lostWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + Self.lostSec, execute: work)
    }

    /// 막 이동했으면 옮긴 자리의 일부터, 아니면 지금부터 찾습니다.
    private func firstMs(_ timing: SongTiming) -> Double {
        let now = hubNow()
        let moving = now - movedAt < Self.moveGraceMs
        return max(moving ? movedAt - Self.moveGraceMs : now, follower.startMs(timing))
    }

    private func continues(_ next: SongState) -> Bool {
        guard let before = follower.state, before.songId == next.songId, before.playing == next.playing,
              let expected = follower.position(at: next.hubTimeMs)
        else { return false }
        var gap = abs(expected - next.positionSec)
        // 반복하는 곳의 끝과 처음은 이어진 자리입니다.
        if let loop = next.loop { gap = min(gap, abs(loop.endSec - loop.startSec - gap)) }
        return gap < Self.moveSec
    }

    private func rearm() {
        for plan in plans { arm(plan) }
    }

    private func arm(_ plan: Plan) {
        plan.timer?.cancel()
        while plan.active, let next = nextFire(plan) {
            let wait = next.hubMs - hubNow()
            if wait > 0 {
                let timer = DispatchSource.makeTimerSource(flags: .strict, queue: .main)
                timer.schedule(
                    deadline: .now() + min(wait, Self.longestWaitMs) / 1000,
                    leeway: .microseconds(500)
                )
                timer.setEventHandler { [weak self, weak plan] in
                    if let plan { self?.arm(plan) }
                }
                timer.resume()
                plan.timer = timer
                return
            }
            plan.from = next.hubMs - Self.slipMs
            plan.fired[next.targetSec] = next.hubMs
            plan.run(SongFire(targetSec: next.targetSec, hubMs: next.hubMs, lateMs: -wait))
        }
    }

    private func nextFire(_ plan: Plan) -> (targetSec: Double, hubMs: Double)? {
        var next: (targetSec: Double, hubMs: Double)?
        for target in plan.targets {
            let after = plan.fired[target].map { $0 + Self.repeatMs } ?? plan.from
            guard let hubMs = follower.fireMs(target, timing: plan.timing, afterMs: after) else { continue }
            if next == nil || hubMs < next!.hubMs { next = (target, hubMs) }
        }
        return next
    }
}
