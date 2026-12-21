import SwiftUI
import WebKit

/// 맥 단일 앱: 내장 허브(큐 생성) + GO/모니터 UI(허브 웹 제어기)
struct UnifiedHubScreen: View {
    @StateObject private var hub = EmbeddedHubServer()
    @State private var ready = false
    @State private var statusText = "허브 기동 중…"

    var body: some View {
        ZStack {
            if ready {
                HubWebView(url: hub.hubURL)
                    .ignoresSafeArea()
            } else {
                VStack(spacing: 16) {
                    ProgressView()
                    Text(statusText)
                        .foregroundStyle(.secondary)
                    if let err = hub.lastError {
                        Text(err)
                            .font(.system(.footnote, design: .monospaced))
                            .foregroundStyle(.red)
                            .multilineTextAlignment(.leading)
                            .textSelection(.enabled)
                            .padding()
                            .frame(maxWidth: 640)
                        Button("다시 시도") { boot() }
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color(red: 0.043, green: 0.051, blue: 0.063))
            }
        }
        .onAppear { boot() }
        .onDisappear { hub.stop() }
    }

    private func boot() {
        ready = false
        statusText = "허브 서버 시작 중…"
        hub.start()
        guard hub.lastError == nil else { return }
        Task {
            for _ in 0 ..< 40 {
                if await pingHealth() {
                    statusText = "연결됨"
                    ready = true
                    return
                }
                try? await Task.sleep(nanoseconds: 250_000_000)
            }
            hub.lastError = hub.lastError ?? "허브(/health) 응답이 없습니다"
        }
    }

    private func pingHealth() async -> Bool {
        guard let url = URL(string: "http://127.0.0.1:\(hub.port)/health") else { return false }
        do {
            let (data, resp) = try await URLSession.shared.data(from: url)
            guard let http = resp as? HTTPURLResponse, http.statusCode == 200 else { return false }
            return (try? JSONSerialization.jsonObject(with: data)) != nil
        } catch {
            return false
        }
    }
}

struct HubWebView: NSViewRepresentable {
    let url: URL

    func makeNSView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        let view = WKWebView(frame: .zero, configuration: config)
        view.setValue(false, forKey: "drawsBackground")
        view.load(URLRequest(url: url))
        return view
    }

    func updateNSView(_ nsView: WKWebView, context: Context) {
        if nsView.url != url {
            nsView.load(URLRequest(url: url))
        }
    }
}
