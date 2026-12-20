import SwiftUI

/// 맥 메인 관제 — 프로 UI 프로토타입과 같은 고대비 레이아웃
struct ControllerScreen: View {
    @StateObject private var model = HubControllerModel()
    @State private var sideTab = 0 // 0 인스펙터 1 카트 2 로그
    @State private var showSettings = false

    private let parts = ["ALL", "LIGHTING", "AUDIO", "VIDEO", "INTERCOM", "SUBTITLE"]

    var body: some View {
        VStack(spacing: 0) {
            if !model.snapshot.stageBannerText.isEmpty {
                Text(model.snapshot.stageBannerText)
                    .font(.headline.weight(.heavy))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .padding(10)
                    .background(SQTheme.red)
            }

            topBar
            Divider().overlay(SQTheme.border)
            HStack(spacing: 0) {
                cueSheet
                    .frame(maxWidth: .infinity)
                Divider().overlay(SQTheme.border)
                rightRail
                    .frame(width: 360)
            }
            Divider().overlay(SQTheme.border)
            transport
        }
        .background(SQTheme.bg)
        .foregroundStyle(Color.white)
        .onAppear { model.start() }
        .onDisappear { model.stop() }
        .sheet(isPresented: $showSettings) { settingsSheet }
    }

    private var topBar: some View {
        HStack(spacing: 16) {
            VStack(alignment: .leading, spacing: 2) {
                Text("SmartQ").font(.title3.bold()).tracking(1)
                Text(model.snapshot.title)
                    .font(.caption)
                    .foregroundStyle(SQTheme.muted)
            }

            clockBlock(label: "현재 시각", value: SQFormat.clock(model.now))
            clockBlock(
                label: "남은 시간",
                value: SQFormat.mmss(model.snapshot.remainSec(now: model.now)),
                color: SQTheme.green
            )
            clockBlock(
                label: "예정 대비",
                value: SQFormat.signedMMSS(model.snapshot.endDeltaSec),
                color: (model.snapshot.endDeltaSec ?? 0) < 0 ? SQTheme.amber : SQTheme.blue
            )

            HStack(spacing: 4) {
                ForEach([-5, -1, 1, 5], id: \.self) { m in
                    Button(m > 0 ? "+\(m)" : "\(m)") {
                        Task { await model.offset(m) }
                    }
                    .buttonStyle(ChipStyle())
                    .disabled(model.snapshot.isLive)
                }
            }

            HStack(spacing: 8) {
                ForEach(["LIGHTING", "AUDIO", "VIDEO", "INTERCOM", "SUBTITLE"], id: \.self) { p in
                    HStack(spacing: 4) {
                        Circle()
                            .fill(lampColor(model.snapshot.lamps[p] ?? "gray"))
                            .frame(width: 8, height: 8)
                        Text(HubCue(id: "", order: 0, durationSec: 0, part: p, memo: "", skipped: false, autoFollow: false, scheduledAt: nil, parentId: nil).partLabel)
                            .font(.caption2)
                            .foregroundStyle(SQTheme.muted)
                    }
                }
            }

            Spacer()

            Button("설정") { showSettings = true }
                .buttonStyle(ChipStyle())

            HStack(spacing: 0) {
                modeBtn("리허설", active: !model.snapshot.isLive) {
                    Task { await model.setMode(false) }
                }
                modeBtn("LIVE", active: model.snapshot.isLive) {
                    Task { await model.setMode(true) }
                }
            }
            .background(SQTheme.panel)
            .clipShape(RoundedRectangle(cornerRadius: 8))
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(SQTheme.border))
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(SQTheme.panel)
    }

    private var cueSheet: some View {
        VStack(spacing: 0) {
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 6) {
                    ForEach(parts, id: \.self) { p in
                        Button(p == "ALL" ? "전체" : HubCue(id: "", order: 0, durationSec: 0, part: p, memo: "", skipped: false, autoFollow: false, scheduledAt: nil, parentId: nil).partLabel) {
                            model.filterPart = p
                        }
                        .buttonStyle(TabChipStyle(active: model.filterPart == p))
                    }
                }
                .padding(8)
            }
            List(model.filteredCues) { cue in
                HStack {
                    Text("#\(cue.order)")
                        .font(.system(.body, design: .monospaced))
                        .foregroundStyle(SQTheme.muted)
                        .frame(width: 44, alignment: .leading)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(cue.memo).fontWeight(.semibold)
                        Text("\(cue.partLabel) · \(SQFormat.mmss(cue.durationSec))\(cue.autoFollow ? " · 자동" : "")")
                            .font(.caption)
                            .foregroundStyle(SQTheme.muted)
                    }
                    Spacer()
                    Button("이동") { Task { await model.gotoCue(cue.id) } }
                        .buttonStyle(ChipStyle())
                        .disabled(cue.skipped)
                    Button("점프") { Task { await model.jumpCue(cue.id) } }
                        .buttonStyle(ChipStyle())
                        .disabled(model.snapshot.isLive)
                    Button(cue.skipped ? "복구" : "SKIP") { Task { await model.skipCue(cue) } }
                        .buttonStyle(ChipStyle())
                        .disabled(model.snapshot.isLive)
                }
                .listRowBackground(rowBg(cue))
                .opacity(cue.skipped ? 0.45 : 1)
            }
            .listStyle(.plain)
            .scrollContentBackground(.hidden)
        }
        .background(SQTheme.bg)
    }

    private var rightRail: some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(spacing: 6) {
                HStack {
                    Text("프로그램 모니터").font(.caption).foregroundStyle(SQTheme.muted)
                    Spacer()
                    Text(model.snapshot.isLive ? "LIVE" : "리허설")
                        .font(.caption.bold())
                        .foregroundStyle(model.snapshot.isLive ? Color.pink : SQTheme.muted)
                }
                Text(model.snapshot.current?.memo ?? "—")
                    .font(.title3.bold())
                Text(SQFormat.mmss(model.snapshot.remainSec(now: model.now)))
                    .font(.system(size: 42, weight: .bold, design: .monospaced))
                    .foregroundStyle(SQTheme.green)
                Text("다음 · \(model.snapshot.next?.memo ?? "없음")")
                    .font(.caption)
                    .foregroundStyle(SQTheme.muted)
            }
            .frame(maxWidth: .infinity)
            .padding(12)
            .background(SQTheme.panel)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(SQTheme.border))

            HStack(spacing: 6) {
                ForEach(["인스펙터", "카트", "로그"].indices, id: \.self) { i in
                    Button(["인스펙터", "카트", "로그"][i]) { sideTab = i }
                        .buttonStyle(TabChipStyle(active: sideTab == i))
                }
            }

            Group {
                if sideTab == 0 {
                    inspector
                } else if sideTab == 1 {
                    cart
                } else {
                    logList
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .padding(10)
            .background(SQTheme.panel)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(SQTheme.border))
        }
        .padding(10)
        .background(SQTheme.bg)
    }

    private var inspector: some View {
        Group {
            if let c = model.snapshot.current {
                VStack(alignment: .leading, spacing: 8) {
                    Text("#\(c.order) \(c.memo)").font(.headline)
                    labeled("파트", c.partLabel)
                    labeled("길이", SQFormat.mmss(c.durationSec))
                    labeled("허브", model.hubHealthy ? "연결 OK" : "끊김")
                }
            } else {
                Text("선택된 큐 없음").foregroundStyle(SQTheme.muted)
            }
        }
    }

    private var cart: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("긴급 메시지 · 무대 타이머 연동")
                .font(.caption)
                .foregroundStyle(SQTheme.muted)
            TextField("사회자 화면에 표시할 문구", text: $model.bannerDraft)
                .textFieldStyle(.roundedBorder)
            HStack {
                Button("전송") { Task { await model.sendBanner() } }
                    .buttonStyle(.borderedProminent)
                    .tint(SQTheme.green)
                Button("지우기") { Task { await model.clearBanner() } }
            }
        }
    }

    private var logList: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 4) {
                ForEach(model.logs.suffix(40).reversed(), id: \.self) { line in
                    Text(line).font(.caption.monospaced())
                }
            }
        }
    }

    private var transport: some View {
        HStack {
            Button("UNDO") { Task { await model.undo() } }
                .buttonStyle(ChipStyle())
                .disabled(!model.snapshot.canUndo)
            Button(model.snapshot.autoFollowPaused ? "일시정지됨 · 수동" : "자동진행 ON") {
                Task { await model.togglePause() }
            }
            .buttonStyle(ChipStyle())

            Spacer()

            Button {
                Task { await model.go() }
            } label: {
                Text(model.goLocked
                      ? String(format: "GO %.1fs", model.lockRemain)
                      : "GO")
                    .font(.system(size: 28, weight: .heavy))
                    .frame(width: 160, height: 64)
            }
            .buttonStyle(.plain)
            .foregroundStyle(Color.black)
            .background(model.goLocked ? Color.gray.opacity(0.4) : SQTheme.green)
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .disabled(model.goLocked || model.busy || model.snapshot.next == nil)

            Spacer()

            VStack(spacing: 4) {
                PanicHoldButton { Task { await model.panic() } }
                    .frame(width: 140)
                Text("0.8초 길게 또는 두 번")
                    .font(.caption2)
                    .foregroundStyle(SQTheme.muted)
            }
        }
        .padding(12)
        .background(SQTheme.panel)
    }

    private var settingsSheet: some View {
        Form {
            TextField("허브 IP", text: $model.host)
            TextField("포트", text: $model.portText)
            SecureField("허브 토큰(선택)", text: $model.token)
            Button("저장·연결") {
                model.save()
                showSettings = false
                Task { await model.refresh(silent: false) }
            }
        }
        .padding(24)
        .frame(width: 360, height: 220)
    }

    private func clockBlock(label: String, value: String, color: Color = .white) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(label).font(.caption2).foregroundStyle(SQTheme.muted)
            Text(value)
                .font(.system(.title3, design: .monospaced).weight(.semibold))
                .foregroundStyle(color)
                .monospacedDigit()
        }
    }

    private func modeBtn(_ title: String, active: Bool, action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(active ? (title == "LIVE" ? SQTheme.red.opacity(0.25) : Color.white.opacity(0.08)) : .clear)
            .foregroundStyle(active ? .white : SQTheme.muted)
    }

    private func labeled(_ k: String, _ v: String) -> some View {
        HStack {
            Text(k).foregroundStyle(SQTheme.muted).frame(width: 48, alignment: .leading)
            Text(v)
        }
        .font(.callout)
    }

    private func rowBg(_ cue: HubCue) -> Color {
        if cue.id == model.snapshot.currentCueId { return SQTheme.green.opacity(0.15) }
        if cue.id == model.snapshot.next?.id { return SQTheme.blue.opacity(0.12) }
        return SQTheme.panel
    }

    private func lampColor(_ raw: String) -> Color {
        switch raw {
        case "green": return SQTheme.green
        case "yellow": return SQTheme.amber
        case "red": return SQTheme.red
        default: return .gray
        }
    }
}

