import Foundation
import Combine

/// 맥·아이패드 관제 공용 — 허브 상태를 주기적으로 동기화하고 GO/PANIC 등을 보냅니다.
@MainActor
final class HubControllerModel: ObservableObject {
    @Published var host: String = AppSettings.hubHost
    @Published var portText: String = String(AppSettings.hubPort)
    @Published var token: String = AppSettings.hubToken
    @Published var hubHealthy = false
    @Published var snapshot = HubSnapshot()
    @Published var logs: [String] = []
    @Published var bannerDraft = ""
    @Published var goLockedUntil: Date = .distantPast
    @Published var busy = false
    @Published var filterPart: String = "ALL"
    @Published var errorText: String?
    /// GO가 나가지 않았을 때 화면에 잠깐 띄우는 안내
    @Published var goNotice: String?

    private let http = HubHTTP()
    private var pollTask: Task<Void, Never>?
    private var tick = Timer.publish(every: 0.2, on: .main, in: .common).autoconnect()
    private var tickBag: AnyCancellable?
    private var goNoticeUntil: Date = .distantPast
    @Published var now = Date()

    var goLocked: Bool { now < goLockedUntil }
    var canGo: Bool { !goLocked && snapshot.nextGoCueId != nil }
    var goTitle: String {
        if goLocked { return String(format: "GO %.1fs", lockRemain) }
        return snapshot.isFinished ? "끝" : "GO"
    }
    var lockRemain: Double { max(0, goLockedUntil.timeIntervalSince(now)) }

    var filteredCues: [HubCue] {
        let tops = snapshot.topCues
        if filterPart == "ALL" { return tops }
        return tops.filter { $0.part == filterPart || $0.part == "ALL" }
    }

    func start() {
        save()
        tickBag = tick.sink { [weak self] d in
            guard let self else { return }
            now = d
            if goNotice != nil, d >= goNoticeUntil { goNotice = nil }
        }
        pollTask?.cancel()
        pollTask = Task { [weak self] in
            while !Task.isCancelled {
                await self?.refresh(silent: true)
                try? await Task.sleep(nanoseconds: 800_000_000)
            }
        }
        Task { await refresh(silent: false) }
    }

    func stop() {
        pollTask?.cancel()
        pollTask = nil
        tickBag?.cancel()
        tickBag = nil
    }

    func save() {
        AppSettings.hubHost = host.trimmingCharacters(in: .whitespacesAndNewlines)
        AppSettings.hubPort = Int(portText) ?? 8080
        AppSettings.hubToken = token
        http.host = AppSettings.hubHost
        http.port = AppSettings.hubPort
        http.token = AppSettings.hubToken
    }

    func refresh(silent: Bool) async {
        save()
        do {
            hubHealthy = try await http.health()
            let st = try await http.status()
            snapshot = HubSnapshot.from(status: st)
            // 다른 기기에서 GO해도 이 화면이 함께 잠깁니다.
            if let remain = snapshot.goLockRemainSec {
                goLockedUntil = Date().addingTimeInterval(remain)
            }
            errorText = nil
            if !silent { append("상태 동기화") }
        } catch {
            hubHealthy = false
            if !silent {
                errorText = error.localizedDescription
                append("상태 실패: \(error.localizedDescription)")
            }
        }
    }

    func go() async {
        guard !goLocked, !busy else { return }
        busy = true
        defer { busy = false }
        save()
        do {
            let r = try await http.go()
            let lock = (r["goLockSec"] as? NSNumber)?.doubleValue ?? snapshot.goLockSec
            goLockedUntil = Date().addingTimeInterval(lock)
            append("GO")
            goNotice = nil
            await refresh(silent: true)
        } catch {
            append("GO 실패: \(error.localizedDescription)")
            goNotice = error.localizedDescription
            goNoticeUntil = Date().addingTimeInterval(3.5)
            await refresh(silent: true)
        }
    }

    func undo() async {
        busy = true
        defer { busy = false }
        do {
            _ = try await http.undo()
            append("UNDO")
            await refresh(silent: true)
        } catch {
            append("UNDO 실패: \(error.localizedDescription)")
        }
    }

    func dismissSuggestion(_ id: String) async {
        do {
            _ = try await http.dismissSuggestion(id)
            append("제안 무시")
            await refresh(silent: true)
        } catch {
            append("제안 무시 실패: \(error.localizedDescription)")
        }
    }

    func panic() async {
        busy = true
        defer { busy = false }
        do {
            _ = try await http.panic(reason: "native-controller")
            append("PANIC")
            await refresh(silent: true)
        } catch {
            append("PANIC 실패: \(error.localizedDescription)")
        }
    }

    func togglePause() async {
        do {
            _ = try await http.setAutoFollowPaused(!snapshot.autoFollowPaused)
            await refresh(silent: true)
        } catch {
            append("일시정지 실패: \(error.localizedDescription)")
        }
    }

    func setMode(_ live: Bool) async {
        do {
            _ = try await http.setMode(live ? "LIVE" : "REHEARSAL")
            append(live ? "LIVE 잠금" : "리허설")
            await refresh(silent: true)
        } catch {
            append("모드 실패: \(error.localizedDescription)")
        }
    }

    func offset(_ minutes: Int) async {
        guard !snapshot.isLive else { return }
        do {
            _ = try await http.offset(minutes: minutes)
            append("보정 \(minutes > 0 ? "+" : "")\(minutes)분")
            await refresh(silent: true)
        } catch {
            append("보정 실패: \(error.localizedDescription)")
        }
    }

    func gotoCue(_ id: String) async {
        do {
            _ = try await http.gotoCue(id)
            append("이동 \(id)")
            await refresh(silent: true)
        } catch {
            append("이동 실패: \(error.localizedDescription)")
        }
    }

    func skipCue(_ cue: HubCue) async {
        guard !snapshot.isLive else { return }
        do {
            _ = try await http.skipCue(cue.id, skipped: !cue.skipped)
            await refresh(silent: true)
        } catch {
            append("SKIP 실패: \(error.localizedDescription)")
        }
    }

    func jumpCue(_ id: String) async {
        guard !snapshot.isLive else { return }
        do {
            _ = try await http.jumpCue(id)
            append("점프 \(id)")
            await refresh(silent: true)
        } catch {
            append("점프 실패: \(error.localizedDescription)")
        }
    }

    func sendBanner() async {
        let text = bannerDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        do {
            _ = try await http.stageBanner(text: text, level: "urgent")
            append("긴급메시지 전송")
            await refresh(silent: true)
        } catch {
            append("배너 실패: \(error.localizedDescription)")
        }
    }

    func clearBanner() async {
        do {
            _ = try await http.stageBanner(text: "", level: "info")
            bannerDraft = ""
            await refresh(silent: true)
        } catch {
            append("배너 지우기 실패: \(error.localizedDescription)")
        }
    }

    private func append(_ line: String) {
        let ts = DateFormatter.localizedString(from: Date(), dateStyle: .none, timeStyle: .medium)
        logs.append("[\(ts)] \(line)")
        if logs.count > 200 { logs.removeFirst(logs.count - 200) }
    }
}
