import SwiftUI

@main
struct SmartQMacApp: App {
    var body: some Scene {
        WindowGroup {
            ControllerScreen()
                .frame(minWidth: 720, minHeight: 480)
        }
        .defaultSize(width: 900, height: 640)
    }
}
