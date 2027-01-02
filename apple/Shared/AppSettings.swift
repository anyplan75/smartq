import Foundation

/// 허브 주소·역할 등 로컬 설정 (비밀 토큰은 UserDefaults에만, 코드에 하드코딩하지 않음)
enum AppSettings {
    private static let hostKey = "smartq.hubHost"
    private static let portKey = "smartq.hubPort"
    private static let roleKey = "smartq.role"
    private static let tokenKey = "smartq.hubToken"
    private static let nameKey = "smartq.clientName"
    private static let openAiKeyKey = "smartq.openAiApiKey"

    static var hubHost: String {
        get { UserDefaults.standard.string(forKey: hostKey) ?? "127.0.0.1" }
        set { UserDefaults.standard.set(newValue, forKey: hostKey) }
    }

    static var hubPort: Int {
        get {
            let v = UserDefaults.standard.integer(forKey: portKey)
            return v > 0 ? v : 43600
        }
        set { UserDefaults.standard.set(newValue, forKey: portKey) }
    }

    static var role: ShowClientRole {
        get {
            let raw = UserDefaults.standard.string(forKey: roleKey) ?? ShowClientRole.lighting.rawValue
            return ShowClientRole(rawValue: raw) ?? .lighting
        }
        set { UserDefaults.standard.set(newValue.rawValue, forKey: roleKey) }
    }

    static var hubToken: String {
        get { UserDefaults.standard.string(forKey: tokenKey) ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: tokenKey) }
    }

    static var clientName: String {
        get { UserDefaults.standard.string(forKey: nameKey) ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: nameKey) }
    }

    /// OpenAI 키 (코드에 넣지 않음 · UserDefaults 로컬). 맥 내장 허브 기동 시 환경변수로 전달.
    static var openAiApiKey: String {
        get { UserDefaults.standard.string(forKey: openAiKeyKey) ?? "" }
        set { UserDefaults.standard.set(newValue, forKey: openAiKeyKey) }
    }
}
