import SwiftUI

/// 아이폰·아이패드 공통 — 파트 클라이언트 (ShowClient 연동)
struct PartClientScreen: View {
    @StateObject private var model = PartClientViewModel()

    var body: some View {
        NavigationStack {
            Form {
                Section("허브 연결") {
                    TextField("허브 IP", text: $model.host)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .keyboardType(.numbersAndPunctuation)
                    TextField("포트", text: $model.portText)
                        .keyboardType(.numberPad)
                    Picker("역할", selection: $model.role) {
                        Text("조명").tag(ShowClientRole.lighting)
                        Text("인터컴").tag(ShowClientRole.intercom)
                        Text("음향").tag(ShowClientRole.audio)
                        Text("영상").tag(ShowClientRole.video)
                    }
                    TextField("표시 이름(선택)", text: $model.clientName)
                    HStack {
                        Circle()
                            .fill(model.isConnected ? Color.green : Color.red)
                            .frame(width: 10, height: 10)
                        Text(model.isConnected ? "연결됨" : "끊김")
                        Spacer()
                        if model.isConnected {
                            Button("끊기") { model.disconnect() }
                        } else {
                            Button("연결") { model.connect() }
                                .buttonStyle(.borderedProminent)
                        }
                    }
                }

                Section("큐 상태") {
                    LabeledContent("STANDBY") {
                        Text(model.standbyText).foregroundStyle(.secondary)
                    }
                    LabeledContent("마지막 GO") {
                        Text(model.lastGoText).foregroundStyle(.secondary)
                    }
                    LabeledContent("시계 오차") {
                        Text(String(format: "%.1f ms", model.clockOffsetMs))
                    }
                    if !model.panicText.isEmpty {
                        Text(model.panicText)
                            .foregroundStyle(.red)
                    }
                }

                Section("로그") {
                    ForEach(model.logs.suffix(30).reversed(), id: \.self) { line in
                        Text(line)
                            .font(.caption.monospaced())
                    }
                }
            }
            .navigationTitle("SmartQ")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}

@MainActor
final class PartClientViewModel: ObservableObject {
    @Published var host: String = AppSettings.hubHost
    @Published var portText: String = String(AppSettings.hubPort)
    @Published var role: ShowClientRole = AppSettings.role
    @Published var clientName: String = AppSettings.clientName
    @Published var isConnected = false
    @Published var standbyText = "—"
    @Published var lastGoText = "—"
    @Published var panicText = ""
    @Published var clockOffsetMs: Double = 0
    @Published var logs: [String] = []

    private var client: ShowClient?

    func connect() {
        saveSettings()
        client?.disconnect()
        let port = Int(portText) ?? 43600
        let name = clientName.trimmingCharacters(in: .whitespacesAndNewlines)
        let c = ShowClient(
            hubHost: host.trimmingCharacters(in: .whitespacesAndNewlines),
            role: role,
            port: port,
            name: name.isEmpty ? nil : name
        )
        c.onConnectionChange = { [weak self] ok in
            DispatchQueue.main.async {
                self?.isConnected = ok
                self?.append(ok ? "연결됨" : "끊김")
            }
        }
        c.onStandby = { [weak self] cue, sec in
            DispatchQueue.main.async {
                self?.standbyText = "\(cue.part) · \(cue.memo) · \(sec)s"
                self?.append("STANDBY \(cue.id) \(sec)s")
            }
        }
        c.onGo = { [weak self] cue, meta in
            DispatchQueue.main.async {
                self?.lastGoText = "\(cue.part) · 오차 \(String(format: "%.1f", meta.errorMs))ms"
                self?.clockOffsetMs = self?.client?.clockOffsetMs ?? 0
                self?.panicText = ""
                self?.append("GO \(cue.id) err=\(String(format: "%.1f", meta.errorMs))ms")
            }
        }
        c.onPanic = { [weak self] reason in
            DispatchQueue.main.async {
                self?.panicText = "PANIC \(reason ?? "")"
                self?.append("PANIC \(reason ?? "")")
            }
        }
        c.onRestoreState = { [weak self] _, cueId in
            DispatchQueue.main.async {
                self?.append("RESTORE → \(cueId)")
            }
        }
        c.onLog = { [weak self] msg in
            DispatchQueue.main.async { self?.append(msg) }
        }
        client = c
        c.connect()
    }

    func disconnect() {
        client?.disconnect()
        client = nil
        isConnected = false
    }

    private func saveSettings() {
        AppSettings.hubHost = host.trimmingCharacters(in: .whitespacesAndNewlines)
        AppSettings.hubPort = Int(portText) ?? 43600
        AppSettings.role = role
        AppSettings.clientName = clientName
    }

    private func append(_ line: String) {
        let ts = DateFormatter.localizedString(from: Date(), dateStyle: .none, timeStyle: .medium)
        logs.append("[\(ts)] \(line)")
        if logs.count > 200 { logs.removeFirst(logs.count - 200) }
        clockOffsetMs = client?.clockOffsetMs ?? clockOffsetMs
    }
}
