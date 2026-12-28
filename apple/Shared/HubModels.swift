import Foundation

/// 허브 `/api/status` JSON을 네이티브 UI용으로 풀어 둔 모델
struct HubCue: Identifiable, Hashable {
    let id: String
    let order: Int
    let durationSec: Double
    let part: String
    let memo: String
    let skipped: Bool
    let autoFollow: Bool
    let scheduledAt: String?
    let parentId: String?

    var partLabel: String {
        switch part {
        case "LIGHTING": return "조명"
        case "AUDIO": return "음향"
        case "VIDEO": return "영상"
        case "INTERCOM": return "인터컴"
        case "SUBTITLE": return "자막"
        case "ALL": return "전체"
        default: return part
        }
    }

    static func from(_ dict: [String: Any]) -> HubCue? {
        guard let id = dict["id"] as? String else { return nil }
        return HubCue(
            id: id,
            order: dict["order"] as? Int ?? 0,
            durationSec: (dict["durationSec"] as? NSNumber)?.doubleValue ?? 0,
            part: dict["part"] as? String ?? "ALL",
            memo: dict["memo"] as? String ?? "",
            skipped: dict["skipped"] as? Bool ?? false,
            autoFollow: dict["autoFollow"] as? Bool ?? false,
            scheduledAt: dict["scheduledAt"] as? String,
            parentId: dict["parentId"] as? String
        )
    }
}

/// 감지 신호로 온 제안. 큐를 움직이지 않으며, 진행은 GO 버튼으로만 합니다.
struct HubSuggestion: Equatable {
    let id: String
    let label: String
    let cueId: String
    let remainSec: Int
}

struct HubSnapshot {
    var title: String = "SmartQ"
    var cues: [HubCue] = []
    var currentCueId: String?
    /// 지금 GO를 누르면 나갈 큐. 마지막 큐까지 보냈으면 nil
    var nextGoCueId: String?
    /// 서버가 잰 GO 잠금 남은 시간. 이 값을 주지 않는 예전 허브면 nil
    var goLockRemainSec: Double?
    var currentCueStartedAt: Double?
    var hubTimeMs: Double = 0
    var endDeltaSec: Double?
    var showMode: String = "REHEARSAL"
    var goLockSec: Double = 1.5
    var autoFollowPaused: Bool = false
    var scheduleOffsetSec: Double = 0
    var canUndo: Bool = false
    var stageBannerText: String = ""
    var stageBannerLevel: String = "info"
    var lastPanicAt: Double?
    var suggestion: HubSuggestion?
    var lamps: [String: String] = [:]
    var fetchedAt = Date()

    var isLive: Bool { showMode == "LIVE" }

    var topCues: [HubCue] {
        cues.filter { $0.parentId == nil }.sorted { $0.order < $1.order }
    }

    var current: HubCue? {
        topCues.first { $0.id == (nextGoCueId ?? currentCueId) }
    }

    var next: HubCue? {
        guard let cur = current else { return topCues.first { !$0.skipped } }
        return topCues.first { $0.order > cur.order && !$0.skipped }
    }

    var isFinished: Bool { nextGoCueId == nil && !topCues.isEmpty }

    func remainSec(now: Date = Date()) -> Double {
        guard let cur = current else { return 0 }
        guard let started = currentCueStartedAt else { return cur.durationSec }
        let elapsed = (now.timeIntervalSince1970 * 1000 - started) / 1000
        return max(0, cur.durationSec - elapsed)
    }

    static func from(status: [String: Any]) -> HubSnapshot {
        var snap = HubSnapshot()
        snap.hubTimeMs = (status["hubTimeMs"] as? NSNumber)?.doubleValue ?? 0
        snap.currentCueStartedAt = (status["currentCueStartedAt"] as? NSNumber)?.doubleValue
        snap.endDeltaSec = (status["endDeltaSec"] as? NSNumber)?.doubleValue
        snap.canUndo = status["canUndo"] as? Bool ?? false
        snap.lastPanicAt = (status["lastPanicAt"] as? NSNumber)?.doubleValue

        if let sheet = status["cueSheet"] as? [String: Any] {
            snap.title = sheet["title"] as? String ?? "SmartQ"
            snap.currentCueId = sheet["currentCueId"] as? String
            let rawCues = sheet["cues"] as? [[String: Any]] ?? []
            snap.cues = rawCues.compactMap(HubCue.from)
        }
        // 예전 허브는 이 값을 보내지 않으므로 커서 큐를 대신 씁니다.
        snap.nextGoCueId = status.keys.contains("nextGoCueId")
            ? status["nextGoCueId"] as? String
            : snap.currentCueId
        snap.goLockRemainSec = (status["goLockRemainMs"] as? NSNumber).map { $0.doubleValue / 1000 }

        if let settings = status["settings"] as? [String: Any] {
            snap.showMode = settings["showMode"] as? String ?? "REHEARSAL"
            snap.goLockSec = (settings["goLockSec"] as? NSNumber)?.doubleValue ?? 1.5
            snap.autoFollowPaused = settings["autoFollowPaused"] as? Bool ?? false
            snap.scheduleOffsetSec = (settings["scheduleOffsetSec"] as? NSNumber)?.doubleValue ?? 0
        }

        if let banner = status["stageBanner"] as? [String: Any] {
            snap.stageBannerText = banner["text"] as? String ?? ""
            snap.stageBannerLevel = banner["level"] as? String ?? "info"
        }

        if let raw = status["suggestion"] as? [String: Any],
           let id = raw["id"] as? String,
           let label = raw["label"] as? String,
           let cueId = raw["cueId"] as? String,
           let expiresAt = (raw["expiresAt"] as? NSNumber)?.doubleValue {
            snap.suggestion = HubSuggestion(
                id: id,
                label: label,
                cueId: cueId,
                remainSec: max(0, Int(((expiresAt - snap.hubTimeMs) / 1000).rounded(.up)))
            )
        }

        if let lamps = status["connectionLamps"] as? [String: String] {
            snap.lamps = lamps
        }
        return snap
    }
}

enum SQFormat {
    static func mmss(_ sec: Double) -> String {
        let t = max(0, Int(sec.rounded()))
        return String(format: "%02d:%02d", t / 60, t % 60)
    }

    static func signedMMSS(_ sec: Double?) -> String {
        guard let sec else { return "--:--" }
        let sign = sec >= 0 ? "+" : "-"
        let abs = Int(abs(sec).rounded())
        return String(format: "%@%02d:%02d", sign, abs / 60, abs % 60)
    }

    static func clock(_ date: Date = Date()) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "ko_KR")
        f.dateFormat = "HH:mm:ss"
        return f.string(from: date)
    }
}
