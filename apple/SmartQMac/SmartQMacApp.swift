import SwiftUI

@main
struct SmartQMacApp: App {
    var body: some Scene {
        WindowGroup {
            ControllerScreen()
                .preferredColorScheme(.dark)
                .frame(minWidth: 1100, minHeight: 700)
        }
        .defaultSize(width: 1280, height: 800)
    }
}
