import SwiftUI

/// 0.8초 길게 누르기 또는 짧은 두 번으로 PANIC
struct PanicHoldButton: View {
    var label: String = "PANIC"
    var vertical: Bool = false
    var action: () -> Void

    @State private var armed = false
    @State private var holding = false
    @State private var holdTask: Task<Void, Never>?

    private var displayText: String {
        armed ? (vertical ? "확인" : "한 번 더 / 길게") : label
    }

    var body: some View {
        Button {
            // 탭은 onEnded에서 처리
        } label: {
            Group {
                if vertical {
                    // 좁은 기둥에서 가로 줄바꿈(PANI/C)이 나지 않도록 글자를 세로로 쌓음
                    VStack(spacing: 2) {
                        ForEach(Array(displayText.enumerated()), id: \.offset) { _, ch in
                            Text(String(ch))
                                .font(.system(size: 16, weight: .heavy))
                        }
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .frame(minHeight: 180)
                } else {
                    Text(displayText)
                        .font(.system(size: 16, weight: .heavy))
                        .tracking(1)
                        .lineLimit(1)
                        .minimumScaleFactor(0.85)
                        .frame(maxWidth: .infinity)
                        .frame(minHeight: 52)
                }
            }
            .foregroundStyle(.white)
            .background(armed || holding ? SQTheme.red : SQTheme.red.opacity(0.25))
            .overlay(
                RoundedRectangle(cornerRadius: 12)
                    .stroke(SQTheme.red, lineWidth: 1)
            )
            .clipShape(RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain)
        .simultaneousGesture(
            DragGesture(minimumDistance: 0)
                .onChanged { _ in
                    guard holdTask == nil else { return }
                    holding = true
                    holdTask = Task {
                        try? await Task.sleep(nanoseconds: 800_000_000)
                        guard !Task.isCancelled else { return }
                        await MainActor.run {
                            holding = false
                            armed = false
                            holdTask = nil
                            action()
                        }
                    }
                }
                .onEnded { _ in
                    let wasHolding = holdTask != nil
                    holdTask?.cancel()
                    holdTask = nil
                    holding = false
                    if wasHolding {
                        // 0.8초 미만이면 2회 확인
                        if armed {
                            armed = false
                            action()
                        } else {
                            armed = true
                            Task {
                                try? await Task.sleep(nanoseconds: 3_000_000_000)
                                await MainActor.run { armed = false }
                            }
                        }
                    }
                }
        )
    }
}
