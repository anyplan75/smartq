import SwiftUI

@main
struct SmartQApp: App {
    var body: some Scene {
        WindowGroup {
            LoginGateView()
                .preferredColorScheme(.dark)
        }
    }
}
