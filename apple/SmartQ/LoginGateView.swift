import SwiftUI

/// 아이폰·아이패드에서 허브에 이름·전화번호·비밀번호로 로그인한다.
struct LoginGateView: View {
    @AppStorage("smartq.loggedIn") private var loggedIn = false
    @State private var host = AppSettings.hubHost
    @State private var portText = String(AppSettings.hubPort)
    @State private var name = ""
    @State private var phone = ""
    @State private var password = ""
    @State private var error = ""
    @State private var busy = false

    var body: some View {
        if loggedIn {
            RootTabView()
        } else {
            NavigationStack {
                Form {
                    Section("허브") {
                        TextField("허브 IP", text: $host)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        TextField("포트", text: $portText)
                            .keyboardType(.numberPad)
                    }
                    Section("로그인") {
                        TextField("이름", text: $name)
                        TextField("전화번호", text: $phone)
                            .keyboardType(.phonePad)
                        SecureField("비밀번호", text: $password)
                    }
                    if !error.isEmpty {
                        Text(error).foregroundStyle(.red)
                    }
                    Button(busy ? "확인 중…" : "로그인") {
                        Task { await login() }
                    }
                    .disabled(busy)
                }
                .navigationTitle("SmartQ 로그인")
            }
        }
    }

    private func login() async {
        busy = true
        error = ""
        defer { busy = false }
        let port = Int(portText) ?? 8080
        let trimmedHost = host.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: "http://\(trimmedHost):\(port)/api/login") else {
            error = "허브 주소를 확인하세요"
            return
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: [
            "name": name,
            "phone": phone,
            "password": password,
        ])
        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            let obj = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
            let ok = (response as? HTTPURLResponse)?.statusCode == 200 && (obj?["ok"] as? Bool == true)
            if !ok {
                error = (obj?["message"] as? String) ?? "이름·전화번호·비밀번호를 확인하세요"
                return
            }
            AppSettings.hubHost = trimmedHost
            AppSettings.hubPort = port
            loggedIn = true
        } catch {
            self.error = "허브에 닿지 않습니다"
        }
    }
}
