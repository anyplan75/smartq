import SwiftUI

/// iPhone·iPad 루트 — 현장 제어 / 무대 타이머 / 파트 클라이언트
struct RootTabView: View {
    var body: some View {
        TabView {
            FieldControlScreen()
                .tabItem { Label("현장 제어", systemImage: "hand.tap.fill") }
            StageTimerScreen()
                .tabItem { Label("무대 타이머", systemImage: "timer") }
            PartClientScreen()
                .tabItem { Label("파트 클라이언트", systemImage: "antenna.radiowaves.left.and.right") }
        }
        .tint(SQTheme.green)
    }
}
