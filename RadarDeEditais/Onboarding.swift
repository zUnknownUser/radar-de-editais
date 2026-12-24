import SwiftUI
import AVFoundation
import UIKit

struct IntroGate<Content: View>: View {
    @AppStorage("radar.intro.seen.v1") private var seen = false
    private let content: Content
    init(@ViewBuilder content: () -> Content) { self.content = content() }
    var body: some View {
        ZStack {
            content.accessibilityHidden(!seen)
            if !seen { RadarIntro { seen = true }.zIndex(1) }
        }
        .preferredColorScheme(seen ? nil : .dark)
    }
}

private struct RadarIntro: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase
    @State private var lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
    @State private var assistiveInput = UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
    let finish: () -> Void
    private let blue = Color(red: 33.0 / 255, green: 27.0 / 255, blue: 173.0 / 255)
    private let lime = Color(red: 223.0 / 255, green: 244.0 / 255, blue: 90.0 / 255)
    var body: some View {
        ZStack {
            blue.ignoresSafeArea()
            VStack(spacing: 12) {
                HStack {
                    Spacer()
                    Button("Pular", action: finish)
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(.white)
                        .frame(minWidth: 60, minHeight: 44)
                }
                Spacer(minLength: 4)
                ZStack {
                    if let path = Bundle.main.path(forResource: "onboarding_radar", ofType: "png"), let fallback = UIImage(contentsOfFile: path) {
                        Image(uiImage: fallback).resizable().aspectRatio(contentMode: .fit)
                    } else {
                        Image(systemName: "clock").resizable().aspectRatio(contentMode: .fit).foregroundStyle(lime).padding(80)
                    }
                    if !reduceMotion && !lowPower && phase == .active,
                       let url = Bundle.main.url(forResource: "onboarding_radar", withExtension: "mp4") {
                        SilentLoop(url: url).aspectRatio(1, contentMode: .fit)
                    }
                }
                .frame(maxWidth: 380)
                .accessibilityHidden(true)
                Text("Radar de Editais")
                    .font(.largeTitle.bold()).foregroundStyle(.white)
                    .multilineTextAlignment(.center)
                Text("Encontre oportunidades e organize seu estudo.")
                    .font(.body).foregroundStyle(.white.opacity(0.9))
                    .multilineTextAlignment(.center)
                Spacer(minLength: 8)
                Button("Come\u{00E7}ar", action: finish)
                    .font(.headline).foregroundStyle(blue)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(lime, in: Capsule())
            }
            .padding(.horizontal, 24).padding(.vertical, 12)
        }
        .task(id: assistiveInput) {
            guard !assistiveInput else { return }
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            if !Task.isCancelled && !UIAccessibility.isVoiceOverRunning && !UIAccessibility.isSwitchControlRunning { finish() }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIAccessibility.voiceOverStatusDidChangeNotification)) { _ in
            assistiveInput = UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
        }
        .onReceive(NotificationCenter.default.publisher(for: UIAccessibility.switchControlStatusDidChangeNotification)) { _ in
            assistiveInput = UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
        }
        .onChange(of: phase) { _, newPhase in
            if newPhase == .background { finish() }
        }
        .onReceive(NotificationCenter.default.publisher(for: .NSProcessInfoPowerStateDidChange)) { _ in
            lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
        }
    }
}

private struct SilentLoop: UIViewRepresentable {
    let url: URL
    func makeUIView(context: Context) -> LoopView {
        let view = LoopView()
        view.start(url)
        return view
    }
    func updateUIView(_ view: LoopView, context: Context) {}
    static func dismantleUIView(_ view: LoopView, coordinator: ()) { view.stop() }
}

private final class LoopView: UIView {
    override class var layerClass: AnyClass { AVPlayerLayer.self }
    private var queue: AVQueuePlayer?
    private var looper: AVPlayerLooper?
    private var displayObservation: NSKeyValueObservation?
    func start(_ url: URL) {
        isUserInteractionEnabled = false
        isOpaque = false
        backgroundColor = .clear
        let player = AVQueuePlayer()
        player.isMuted = true
        player.automaticallyWaitsToMinimizeStalling = false
        let playerLayer = layer as! AVPlayerLayer
        playerLayer.videoGravity = .resizeAspect
        playerLayer.opacity = 0
        playerLayer.player = player
        queue = player
        displayObservation = playerLayer.observe(\.isReadyForDisplay, options: [.initial, .new]) { [weak self] layer, _ in
            let ready = layer.isReadyForDisplay
            DispatchQueue.main.async { [weak self] in
                guard let self, self.queue != nil else { return }
                self.layer.opacity = ready ? 1 : 0
            }
        }
        looper = AVPlayerLooper(player: player, templateItem: AVPlayerItem(url: url))
        player.play()
    }
    func stop() {
        displayObservation?.invalidate()
        displayObservation = nil
        layer.opacity = 0
        queue?.pause()
        looper?.disableLooping()
        queue?.removeAllItems()
        (layer as? AVPlayerLayer)?.player = nil
        looper = nil
        queue = nil
    }
}
