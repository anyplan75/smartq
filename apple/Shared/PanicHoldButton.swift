import SwiftUI

/// 0.8초 길게 누르기 또는 짧은 두 번으로 PANIC
struct PanicHoldButton: View {
    var label: String = "PANIC"
    var vertical: Bool = false
    var action: () -> Void

    @State private var armed = false
    @State private var holding = false
    @State private var holdTask: Task<Void, Never>?

    var body: some View {
        Button {
            // 탭은 onEnded에서 처리
        } label: {
            Text(armed ? "한 번 더 / 길게" : label)
                .font(.system(size: vertical ? 18 : 16, weight: .heavy))
                .tracking(1)
                .frame(maxWidth: .infinity, maxHeight: vertical ? .infinity : nil)
                .frame(minHeight: vertical ? 180 : 52)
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
