import SwiftUI

/// 맥 제어기 — 허브 HTTP로 GO/PREV/PANIC, ShowClient로 파트 모니터도 가능
struct ControllerScreen: View {
    @StateObject private var model = ControllerViewModel()

    var body: some View {
        NavigationSplitView {
            List {
                Section("허브") {
                    TextField("IP", text: $model.host)
                    TextField("포트", text: $model.portText)
                    SecureField("허브 토큰(선택)", text: $model.token)
                    HStack {
                        Circle()
                            .fill(model.hubHealthy ? Color.green : Color.orange)
                            .frame(width: 8, height: 8)
                        Text(model.hubHealthy ? "허브 응답 OK" : "허브 미확인")
                        Spacer()
                        Button("상태 새로고침") { Task { await model.refresh() } }
                    }
                }
                Section("제어") {
                    Button("GO") { Task { await model.go() } }
                        .keyboardShortcut(.return, modifiers: [])
                    Button("PREV") { Task { await model.prev() } }
                    Button("PANIC", role: .destructive) { Task { await model.panic() } }
                }
                Section("파트 모니터 (ShowClient)") {
                    Picker("역할", selection: $model.role) {
                        Text("조명").tag(ShowClientRole.lighting)
                        Text("인터컴").tag(ShowClientRole.intercom)
                        Text("음향").tag(ShowClientRole.audio)
                        Text("영상").tag(ShowClientRole.video)
                    }
                    HStack {
                        Circle()
                            .fill(model.wsConnected ? Color.green : Color.red)
                            .frame(width: 8, height: 8)
                        Text(model.wsConnected ? "WS 연결" : "WS 끊김")
                        Spacer()
                        if model.wsConnected {
                            Button("끊기") { model.disconnectWS() }
                        } else {
                            Button("연결") { model.connectWS() }
                        }
                    }
                }
            }
            .listStyle(.sidebar)
            .navigationSplitViewColumnWidth(min: 240, ideal: 280)
        } detail: {
            VStack(alignment: .leading, spacing: 16) {
                Text("SmartQ 맥 제어기")
                    .font(.largeTitle.bold())
                Text("현장 허브(Electron/서버)에 HTTP로 명령을 보내고, ShowClient로 파트 이벤트를 감시합니다.")
                    .foregroundStyle(.secondary)
                GroupBox("허브 상태") {
                    Text(model.statusSummary)
                        .font(.body.monospaced())
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(4)
                }
                GroupBox("이벤트") {
                    ScrollView {
                        LazyVStack(alignment: .leading, spacing: 4) {
                            ForEach(model.logs.suffix(40).reversed(), id: \.self) { line in
                                Text(line).font(.caption.monospaced())
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .frame(minHeight: 200)
                }
                Spacer()
            }
            .padding(24)
        }
        .onAppear { Task { await model.refresh() } }
    }
}

@MainActor
final class ControllerViewModel: ObservableObject {
    @Published var host: String = AppSettings.hubHost
    @Published var portText: String = String(AppSettings.hubPort)
    @Published var token: String = AppSettings.hubToken
    @Published var role: ShowClientRole = AppSettings.role
    @Published var hubHealthy = false
    @Published var wsConnected = false
    @Published var statusSummary = "아직 불러오지 않음"
    @Published var logs: [String] = []

    private let http = HubHTTP()
    private var client: ShowClient?

    func refresh() async {
        save()
        http.host = host
        http.port = Int(portText) ?? 8080
        http.token = token
        do {
            hubHealthy = try await http.health()
            let st = try await http.status()
            statusSummary = pretty(st)
            append("상태 갱신")
        } catch {
            hubHealthy = false
            statusSummary = error.localizedDescription
            append("상태 실패: \(error.localizedDescription)")
        }
    }

    func go() async {
        save()
        do {
            let r = try await http.go()
            append("GO → \(pretty(r))")
            await refresh()
        } catch {
            append("GO 실패: \(error.localizedDescription)")
        }
    }

    func prev() async {
        save()
        do {
            let r = try await http.prev()
            append("PREV → \(pretty(r))")
            await refresh()
        } catch {
            append("PREV 실패: \(error.localizedDescription)")
        }
    }

    func panic() async {
        save()
        do {
            let r = try await http.panic(reason: "mac-controller")
            append("PANIC → \(pretty(r))")
            await refresh()
        } catch {
            append("PANIC 실패: \(error.localizedDescription)")
        }
    }

    func connectWS() {
        save()
        client?.disconnect()
        let port = Int(portText) ?? 8080
        let c = ShowClient(hubHost: host, role: role, port: port, name: "MacMonitor")
        c.onConnectionChange = { [weak self] ok in
            DispatchQueue.main.async {
                self?.wsConnected = ok
                self?.append(ok ? "WS 연결" : "WS 끊김")
            }
        }
        c.onStandby = { [weak self] cue, sec in
            DispatchQueue.main.async { self?.append("STANDBY \(cue.part) \(sec)s") }
        }
        c.onGo = { [weak self] cue, meta in
            DispatchQueue.main.async {
                self?.append("GO \(cue.id) err=\(String(format: "%.1f", meta.errorMs))ms")
            }
        }
        c.onPanic = { [weak self] reason in
            DispatchQueue.main.async { self?.append("PANIC \(reason ?? "")") }
        }
        c.onLog = { [weak self] msg in
            DispatchQueue.main.async { self?.append(msg) }
        }
        client = c
        c.connect()
    }

    func disconnectWS() {
        client?.disconnect()
        client = nil
        wsConnected = false
    }

    private func save() {
        AppSettings.hubHost = host.trimmingCharacters(in: .whitespacesAndNewlines)
        AppSettings.hubPort = Int(portText) ?? 8080
        AppSettings.hubToken = token
        AppSettings.role = role
        http.host = AppSettings.hubHost
        http.port = AppSettings.hubPort
        http.token = AppSettings.hubToken
    }

    private func append(_ line: String) {
        let ts = DateFormatter.localizedString(from: Date(), dateStyle: .none, timeStyle: .medium)
        logs.append("[\(ts)] \(line)")
        if logs.count > 300 { logs.removeFirst(logs.count - 300) }
    }

    private func pretty(_ any: Any) -> String {
        guard JSONSerialization.isValidJSONObject(any),
              let data = try? JSONSerialization.data(withJSONObject: any, options: [.prettyPrinted, .sortedKeys]),
              let s = String(data: data, encoding: .utf8) else {
            return String(describing: any)
        }
        return s
    }
}
