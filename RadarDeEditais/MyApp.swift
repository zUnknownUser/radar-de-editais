import SwiftUI
@main struct MyApp: App {
    private var endpoint: String {
        #if DEBUG
        if let value = ProcessInfo.processInfo.environment["RADAR_API_URL"], !value.isEmpty { return value }
        #endif
        return (Bundle.main.object(forInfoDictionaryKey: "RadarAPIURL") as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }
    @ViewBuilder private var normalContent: some View {
        if endpoint.isEmpty { ContentView() }
        else if let api = CatalogAPI(raw: endpoint) { FirebaseCatalogBootstrap(api: api, endpoint: endpoint) }
        else { Text("Endere\u{00e7}o do cat\u{00e1}logo inv\u{00e1}lido.").padding() }
    }
    var body: some Scene {
        WindowGroup {
            IntroGate { normalContent }
        }
    }
}
