import Foundation

/// SmartQ 허브 HTTP API 클라이언트 (`/api/*`)
/// 토큰이 설정된 경우 `x-smartq-token` 헤더를 붙입니다. 값은 Keychain/UserDefaults에서만 읽습니다.
public final class HubHTTP: @unchecked Sendable {
    public var host: String
    public var port: Int
    public var token: String

    public init(host: String = "127.0.0.1", port: Int = 8080, token: String = "") {
        self.host = host
        self.port = port
        self.token = token
    }

    private var baseURL: URL {
        URL(string: "http://\(host):\(port)")!
    }

    public func getJSON(path: String) async throws -> Any {
        var req = URLRequest(url: baseURL.appendingPathComponent(path))
        req.httpMethod = "GET"
        applyAuth(&req)
        let (data, resp) = try await URLSession.shared.data(for: req)
        try throwIfBad(resp, data: data)
        return try JSONSerialization.jsonObject(with: data)
    }

    public func postJSON(path: String, body: [String: Any] = [:]) async throws -> Any {
        var req = URLRequest(url: baseURL.appendingPathComponent(path))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        applyAuth(&req)
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, resp) = try await URLSession.shared.data(for: req)
        try throwIfBad(resp, data: data)
        if data.isEmpty { return [:] }
        return try JSONSerialization.jsonObject(with: data)
    }

    public func status() async throws -> [String: Any] {
        let raw = try await getJSON(path: "api/status")
        return raw as? [String: Any] ?? [:]
    }

    public func go(cueId: String? = nil) async throws -> [String: Any] {
        var body: [String: Any] = [:]
        if let cueId { body["cueId"] = cueId }
        let raw = try await postJSON(path: "api/go", body: body)
        return raw as? [String: Any] ?? [:]
    }

    public func prev() async throws -> [String: Any] {
        let raw = try await postJSON(path: "api/prev")
        return raw as? [String: Any] ?? [:]
    }

    public func panic(reason: String? = nil) async throws -> [String: Any] {
        var body: [String: Any] = [:]
        if let reason { body["reason"] = reason }
        let raw = try await postJSON(path: "api/panic", body: body)
        return raw as? [String: Any] ?? [:]
    }

    public func undo() async throws -> [String: Any] {
        let raw = try await postJSON(path: "api/undo")
        return raw as? [String: Any] ?? [:]
    }

    public func dismissSuggestion(_ id: String) async throws -> [String: Any] {
        let raw = try await postJSON(path: "api/suggestions/\(id)/dismiss")
        return raw as? [String: Any] ?? [:]
    }

    public func setMode(_ mode: String) async throws -> [String: Any] {
        let raw = try await postJSON(path: "api/mode", body: ["mode": mode])
        return raw as? [String: Any] ?? [:]
    }

    public func offset(minutes: Int) async throws -> [String: Any] {
        let raw = try await postJSON(path: "api/offset", body: ["minutes": minutes])
        return raw as? [String: Any] ?? [:]
    }

    public func setAutoFollowPaused(_ paused: Bool) async throws -> [String: Any] {
        let raw = try await postJSON(path: "api/auto-follow", body: ["paused": paused])
        return raw as? [String: Any] ?? [:]
    }

    public func gotoCue(_ id: String) async throws -> [String: Any] {
        let raw = try await postJSON(path: "api/goto/\(id)")
        return raw as? [String: Any] ?? [:]
    }

    public func skipCue(_ id: String, skipped: Bool) async throws -> [String: Any] {
        let raw = try await postJSON(path: "api/skip/\(id)", body: ["skipped": skipped])
        return raw as? [String: Any] ?? [:]
    }

    public func jumpCue(_ id: String) async throws -> [String: Any] {
        let raw = try await postJSON(path: "api/jump/\(id)")
        return raw as? [String: Any] ?? [:]
    }

    public func stageBanner(text: String, level: String = "urgent") async throws -> [String: Any] {
        let raw = try await postJSON(
            path: "api/stage-banner",
            body: ["text": text, "level": level]
        )
        return raw as? [String: Any] ?? [:]
    }

    public func health() async throws -> Bool {
        var req = URLRequest(url: baseURL.appendingPathComponent("health"))
        req.httpMethod = "GET"
        let (data, resp) = try await URLSession.shared.data(for: req)
        guard let http = resp as? HTTPURLResponse, http.statusCode == 200 else { return false }
        let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
        return json?["ok"] as? Bool == true
    }

    private func applyAuth(_ req: inout URLRequest) {
        let t = token.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty {
            req.setValue(t, forHTTPHeaderField: "x-smartq-token")
        }
    }

    private func throwIfBad(_ resp: URLResponse, data: Data) throws {
        guard let http = resp as? HTTPURLResponse else {
            throw HubHTTPError.badResponse
        }
        guard (200 ..< 300).contains(http.statusCode) else {
            let msg = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let err = msg?["error"] as? String ?? "HTTP \(http.statusCode)"
            throw HubHTTPError.server(err)
        }
    }
}

public enum HubHTTPError: LocalizedError {
    case badResponse
    case server(String)

    public var errorDescription: String? {
        switch self {
        case .badResponse: return "허브 응답을 읽을 수 없습니다"
        case .server(let m): return m
        }
    }
}
