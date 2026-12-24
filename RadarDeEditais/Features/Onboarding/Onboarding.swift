import SwiftUI
import Combine
import AVFoundation
import UIKit

struct IntroGate<Content: View>: View {
    @AppStorage("radar.intro.seen.v1") private var seen = false
    private let content: Content
    init(@ViewBuilder content: () -> Content) { self.content = content() }
    var body: some View {
        if seen {
            content
        } else {
            RadarIntro { seen = true }
        }
    }
}

private struct RadarIntro: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase
    @State private var lowPower = ProcessInfo.processInfo.isLowPowerModeEnabled
    @State private var assistiveInput = UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
    let finish: () -> Void
    // Match the background encoded in the video in both appearances.
    private let background = AccessColors.petroleumLight
    var body: some View {
        ZStack {
            background.ignoresSafeArea()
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
                        Image(systemName: "dot.radiowaves.left.and.right")
                            .resizable().aspectRatio(contentMode: .fit).foregroundStyle(AccessColors.mint).padding(80)
                    }
                    if !reduceMotion && !lowPower && phase == .active,
                       let url = Bundle.main.url(forResource: "onboarding_radar", withExtension: "mp4") {
                        SilentLoop(url: url)
                            .aspectRatio(1, contentMode: .fit)
                            .mask {
                                GeometryReader { proxy in
                                    let radius = min(proxy.size.width, proxy.size.height) / 2
                                    RadialGradient(colors: [.white, .clear], center: .center,
                                                   startRadius: radius * 0.9, endRadius: radius)
                                }
                            }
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
                Button(action: finish) {
                    Text("Começar").font(.headline).foregroundStyle(background)
                        .frame(maxWidth: .infinity, minHeight: 52)
                        .background(AccessColors.mint, in: Capsule())
                        .contentShape(Capsule())
                }.buttonStyle(.plain)
            }
            .padding(.horizontal, 24).padding(.vertical, 12)
        }
        .task(id: phase == .active && !assistiveInput) {
            guard phase == .active, !assistiveInput else { return }
            try? await Task.sleep(nanoseconds: 2_500_000_000)
            if !Task.isCancelled && !UIAccessibility.isVoiceOverRunning && !UIAccessibility.isSwitchControlRunning { finish() }
        }
        .onReceive(NotificationCenter.default.publisher(for: UIAccessibility.voiceOverStatusDidChangeNotification)) { _ in
            assistiveInput = UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
        }
        .onReceive(NotificationCenter.default.publisher(for: UIAccessibility.switchControlStatusDidChangeNotification)) { _ in
            assistiveInput = UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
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
