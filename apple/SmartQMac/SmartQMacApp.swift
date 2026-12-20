import SwiftUI

@main
struct SmartQMacApp: App {
    var body: some Scene {
        WindowGroup {
            UnifiedHubScreen()
                .preferredColorScheme(.dark)
                .frame(minWidth: 1100, minHeight: 700)
        }
        .defaultSize(width: 1280, height: 800)
        .commands {
            CommandGroup(replacing: .newItem) {}
        }
    }
}
