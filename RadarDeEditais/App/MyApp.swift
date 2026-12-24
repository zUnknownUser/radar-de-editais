import SwiftUI

@main struct MyApp: App {
    private var endpoint: String {
        #if DEBUG
        if let value = ProcessInfo.processInfo.environment["RADAR_API_URL"], !value.isEmpty { return value }
        #endif
        return (Bundle.main.object(forInfoDictionaryKey: "RadarAPIURL") as? String ?? "")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some Scene {
        WindowGroup {
            IntroGate { FirebaseCatalogBootstrap(endpoint: endpoint) }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background {
                    // Keep the status bar on the header color during session changes.
                    GeometryReader { proxy in
                        AccessColors.petroleum.frame(height: proxy.safeAreaInsets.top)
                            .offset(y: -proxy.safeAreaInsets.top)
                    }
                }
                .radarFeedbackHost()
        }
    }
}
