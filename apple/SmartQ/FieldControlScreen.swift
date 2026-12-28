import SwiftUI

/// 아이패드·아이폰 현장 제어 — 엄지 GO · 우측 PANIC 기둥
struct FieldControlScreen: View {
    @StateObject private var model = HubControllerModel()
    @State private var showSettings = false

    var body: some View {
        VStack(spacing: 0) {
            header
            if !model.snapshot.stageBannerText.isEmpty {
                Text(model.snapshot.stageBannerText)
                    .font(.headline.weight(.heavy))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(12)
                    .background(SQTheme.red)
            }
            HStack(spacing: 0) {
                cueColumn
                    .overlay(alignment: .bottom) {
                        VStack(spacing: 0) {
                            GoNoticeBar(text: model.goNotice)
                            suggestionCard
                        }
                    }
                panicRail
                    .frame(width: 84)
            }
            transport
        }
        .background(SQTheme.bg)
        .foregroundStyle(Color.white)
        .onAppear { model.start() }
        .onDisappear { model.stop() }
        .sheet(isPresented: $showSettings) { settings }
    }

    private var header: some View {
        HStack {
            VStack(alignment: .leading) {
                Text("SmartQ").font(.headline.bold())
                Text(model.snapshot.isLive ? "LIVE" : "리허설")
                    .font(.caption.bold())
                    .foregroundStyle(model.snapshot.isLive ? Color.pink : SQTheme.muted)
            }
            Spacer()
            VStack {
                Text("남은").font(.caption2).foregroundStyle(SQTheme.muted)
                Text(SQFormat.mmss(model.snapshot.remainSec(now: model.now)))
                    .font(.system(size: 28, weight: .bold, design: .monospaced))
                    .foregroundStyle(SQTheme.green)
                    .monospacedDigit()
            }
            Spacer()
            Button("설정") { showSettings = true }
                .buttonStyle(ChipStyle())
            Button(model.snapshot.isLive ? "리허설" : "LIVE") {
                Task { await model.setMode(!model.snapshot.isLive) }
            }
            .buttonStyle(ChipStyle())
        }
        .padding(12)
        .background(SQTheme.panel)
    }

    private var cueColumn: some View {
        ScrollView {
            VStack(spacing: 10) {
                card(
                    label: model.snapshot.isFinished ? "마지막 큐까지 보냄 · 다시 보내려면 큐 선택" : "현재",
                    title: model.snapshot.current?.memo ?? "—",
                    meta: model.snapshot.current.map { "\($0.partLabel) · #\($0.order)" } ?? "",
                    border: SQTheme.green
                )
                card(
                    label: "다음",
                    title: model.snapshot.next?.memo ?? "없음",
                    meta: model.snapshot.next.map { "\($0.partLabel) · #\($0.order)" } ?? "",
                    border: SQTheme.blue
                )
                ForEach(model.snapshot.topCues) { cue in
                    Button {
                        Task { await model.gotoCue(cue.id) }
                    } label: {
                        HStack {
                            Text("#\(cue.order)")
                                .font(.system(.body, design: .monospaced))
                                .foregroundStyle(SQTheme.muted)
                            Text(cue.memo)
                            Spacer()
                        }
                        .padding(14)
                        .background(rowBg(cue))
                        .overlay(
                            RoundedRectangle(cornerRadius: 10)
                                .stroke(border(cue), lineWidth: 1)
                        )
                        .clipShape(RoundedRectangle(cornerRadius: 10))
                        .opacity(cue.skipped ? 0.4 : 1)
                    }
                    .buttonStyle(.plain)
                    .disabled(cue.skipped)
                }
            }
            .padding(12)
        }
    }

    /// 카드가 떠도 GO 자리가 밀리지 않도록 큐 목록 위에 겹쳐 띄웁니다. 허브와 끊기면 숨깁니다.
    @ViewBuilder
    private var suggestionCard: some View {
        if model.hubHealthy, let suggestion = model.snapshot.suggestion {
            let cue = model.snapshot.cues.first { $0.id == suggestion.cueId }
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("제안 · \(suggestion.label) 감지 · \(suggestion.remainSec)초")
                        .font(.caption.bold())
                        .foregroundStyle(Color.orange)
                    Text("#\(cue?.order ?? 0) \(cue?.memo ?? "")")
                        .font(.headline)
                        .lineLimit(1)
                    Text("아래 GO를 누르면 이 큐가 나갑니다")
                        .font(.caption)
                        .foregroundStyle(SQTheme.muted)
                }
                Spacer(minLength: 0)
                Button("무시") { Task { await model.dismissSuggestion(suggestion.id) } }
                    .buttonStyle(ChipStyle())
            }
            .padding(12)
            .background(SQTheme.panel)
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.orange, lineWidth: 2))
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .shadow(color: .black.opacity(0.5), radius: 10)
            .padding(10)
        }
    }

    private var panicRail: some View {
        VStack {
            PanicHoldButton(label: "PANIC", vertical: true) {
                Task { await model.panic() }
            }
            Text("길게 0.8초")
                .font(.caption2)
                .foregroundStyle(SQTheme.muted)
                .rotationEffect(.degrees(0))
        }
        .padding(.vertical, 12)
        .padding(.horizontal, 8)
        .background(Color(red: 0.07, green: 0.05, blue: 0.06))
    }

    private var transport: some View {
        HStack(spacing: 10) {
            Button("UNDO") { Task { await model.undo() } }
                .buttonStyle(ChipStyle())
                .disabled(!model.snapshot.canUndo)
            Button {
                Task { await model.go() }
            } label: {
                Text(model.goTitle)
                    .font(.system(size: 28, weight: .heavy))
                    .frame(maxWidth: .infinity)
                    .frame(height: 72)
            }
            .buttonStyle(.plain)
            .foregroundStyle(Color.black)
            .background(model.canGo ? SQTheme.green : Color.gray.opacity(0.4))
            .clipShape(RoundedRectangle(cornerRadius: 16))
            .disabled(!model.canGo)
            Button(model.snapshot.autoFollowPaused ? "일시정지" : "자동") {
                Task { await model.togglePause() }
            }
            .buttonStyle(ChipStyle())
        }
        .padding(12)
        .background(SQTheme.panel)
    }

    private var settings: some View {
        NavigationStack {
            Form {
                TextField("허브 IP", text: $model.host)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.numbersAndPunctuation)
                TextField("포트", text: $model.portText)
                    .keyboardType(.numberPad)
                SecureField("허브 토큰(선택)", text: $model.token)
                Button("저장") {
                    model.save()
                    showSettings = false
                    Task { await model.refresh(silent: false) }
                }
            }
            .navigationTitle("허브 설정")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("닫기") { showSettings = false }
                }
            }
        }
    }

    private func card(label: String, title: String, meta: String, border: Color) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(.caption).foregroundStyle(SQTheme.muted)
            Text(title).font(.title3.bold())
            Text(meta).font(.caption).foregroundStyle(SQTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(SQTheme.panel)
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(border.opacity(0.55)))
        .clipShape(RoundedRectangle(cornerRadius: 12))
    }

    private func rowBg(_ cue: HubCue) -> Color {
        if cue.id == model.snapshot.current?.id { return SQTheme.green.opacity(0.15) }
        if cue.id == model.snapshot.next?.id { return SQTheme.blue.opacity(0.12) }
        return SQTheme.panel
    }

    private func border(_ cue: HubCue) -> Color {
        if cue.id == model.snapshot.current?.id { return SQTheme.green }
        if cue.id == model.snapshot.next?.id { return SQTheme.blue }
        return SQTheme.border
    }
}
