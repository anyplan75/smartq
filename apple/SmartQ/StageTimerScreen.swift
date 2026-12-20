import SwiftUI

/// 사회자·무대용 초대형 카운트다운
struct StageTimerScreen: View {
    @StateObject private var model = HubControllerModel()
    @State private var showSettings = false

    var body: some View {
        ZStack {
            SQTheme.bg.ignoresSafeArea()
            VStack(spacing: 12) {
                if !model.snapshot.stageBannerText.isEmpty {
                    Text(model.snapshot.stageBannerText)
                        .font(.system(size: 28, weight: .heavy))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)
                        .padding(16)
                        .background(SQTheme.red)
                }

                HStack {
                    Text("SmartQ").font(.title2.bold())
                    Spacer()
                    Text(model.snapshot.isLive ? "LIVE" : "리허설")
                        .font(.caption.bold())
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(model.snapshot.isLive ? SQTheme.red.opacity(0.3) : SQTheme.panel)
                        .clipShape(RoundedRectangle(cornerRadius: 4))
                    Button("설정") { showSettings = true }
                        .font(.caption)
                }
                .padding(.horizontal, 20)

                Spacer()

                Text(SQFormat.mmss(model.snapshot.remainSec(now: model.now)))
                    .font(.system(size: 96, weight: .bold, design: .monospaced))
                    .foregroundStyle(SQTheme.green)
                    .monospacedDigit()
                    .minimumScaleFactor(0.4)
                    .lineLimit(1)
                    .padding(.horizontal, 16)

                Text("현재 큐 남은 시간")
                    .font(.caption)
                    .foregroundStyle(SQTheme.muted)
                    .tracking(2)

                Spacer()

                HStack(spacing: 12) {
                    stageCard(
                        label: "현재",
                        title: model.snapshot.current?.memo ?? "—",
                        meta: model.snapshot.current.map { "\($0.partLabel) · #\($0.order)" } ?? "",
                        accent: SQTheme.green
                    )
                    stageCard(
                        label: "다음 순서",
                        title: model.snapshot.next?.memo ?? "없음",
                        meta: model.snapshot.next.map { "\($0.partLabel) · #\($0.order)" } ?? "",
                        accent: SQTheme.blue
                    )
                }
                .padding(.horizontal, 20)
                .padding(.bottom, 28)
            }
        }
        .foregroundStyle(Color.white)
        .onAppear { model.start() }
        .onDisappear { model.stop() }
        .sheet(isPresented: $showSettings) {
            NavigationStack {
                Form {
                    TextField("허브 IP", text: $model.host)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField("포트", text: $model.portText)
                        .keyboardType(.numberPad)
                    Button("저장") {
                        model.save()
                        showSettings = false
                        Task { await model.refresh(silent: false) }
                    }
                }
                .navigationTitle("허브 설정")
            }
        }
    }

    private func stageCard(label: String, title: String, meta: String, accent: Color) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(label).font(.caption).foregroundStyle(SQTheme.muted)
            Text(title).font(.title3.bold()).lineLimit(2)
            Text(meta).font(.caption).foregroundStyle(SQTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(16)
        .background(SQTheme.panel)
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(accent.opacity(0.5)))
        .clipShape(RoundedRectangle(cornerRadius: 14))
    }
}
