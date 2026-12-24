import SwiftUI
#if os(iOS)
import UIKit
#endif

extension View {
    func radarFeedbackHost() -> some View { modifier(RadarFeedbackHost()) }
}

private struct RadarFeedbackHost: ViewModifier {
    @StateObject private var feedback = RadarFeedback()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var phase

    func body(content: Content) -> some View {
        let modal = feedback.current?.isAlert == true
        content
            .environmentObject(feedback)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .disabled(modal)
            .accessibilityHidden(modal)
            .overlay(alignment: .top) {
                ZStack(alignment: .top) {
                    if let item = feedback.current {
                        if item.isAlert {
                            alert(item).transition(.opacity)
                        } else {
                            toast(item)
                                .id(item.id)
                                .transition(reduceMotion ? .opacity : .opacity.combined(with: .offset(y: -12)))
                        }
                    }
                }
                .animation(reduceMotion ? nil : .easeOut(duration: 0.2), value: feedback.current?.id)
            }
    }

    private func alert(_ item: RadarFeedback.Item) -> some View {
        ZStack {
            AccessColors.scrim.opacity(0.54).ignoresSafeArea()
            ScrollView {
                RadarNoticeCard(
                    notice: item.notice,
                    onConfirm: { feedback.dismiss(item) },
                    onAlternate: item.alternate == nil ? nil : { feedback.dismiss(item, alternate: true) }
                )
                .padding(24).frame(maxWidth: .infinity)
            }
            .defaultScrollAnchor(.center)
            .scrollBounceBehavior(.basedOnSize)
        }
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape) { feedback.dismiss(item) }
    }

    private func toast(_ item: RadarFeedback.Item) -> some View {
        let banner = RadarToast(notice: item.notice) { feedback.dismiss(item) }
            .padding(.horizontal, 16).padding(.top, 10)
        return ViewThatFits(in: .vertical) {
            banner.fixedSize(horizontal: false, vertical: true)
            ScrollView { banner }
        }
            .task(id: phase) {
                guard phase == .active else { return }
                let copy = item.notice.copy
                #if os(iOS)
                if UIAccessibility.isVoiceOverRunning {
                    UIAccessibility.post(notification: .announcement, argument: copy.title + ". " + copy.message)
                }
                let assistive = UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
                #else
                let assistive = false
                #endif
                let seconds = assistive ? 12 : (copy.tone == .success || copy.tone == .info ? 3.5 : 5.5)
                do { try await Task.sleep(for: .seconds(seconds)) } catch { return }
                feedback.dismiss(item)
            }
    }
}

private extension AccessColors {
    func badge(_ tone: RadarNotice.Tone) -> (Color, Color) {
        switch tone {
        case .success: (Color(radar: dark ? 0x64E7AF : 0x087756), Color(radar: dark ? 0x183D38 : 0xE2F8ED))
        case .warning: (Color(radar: dark ? 0xFFD26E : 0x915800), Color(radar: dark ? 0x40341F : 0xFFF2CF))
        case .error: (Color(radar: dark ? 0xFF96A5 : 0xBC354D), Color(radar: dark ? 0x492936 : 0xFFE9ED))
        case .info: (link, catalogTint)
        }
    }
}

private struct NoticeBadge: View {
    let tone: RadarNotice.Tone
    let palette: AccessColors
    let compact: Bool

    private var symbol: String {
        switch tone {
        case .success: "checkmark.circle"
        case .warning: "exclamationmark.triangle"
        case .error: "exclamationmark.circle"
        case .info: "info.circle"
        }
    }

    var body: some View {
        let (ink, background) = palette.badge(tone)
        let side: CGFloat = compact ? 44 : 68
        ZStack {
            Circle().fill(background)
            Circle().strokeBorder(ink.opacity(0.2), lineWidth: 1)
            Circle().fill(ink).frame(width: side * 0.105, height: side * 0.105)
                .offset(x: side * 0.34, y: -side * 0.34)
            Image(systemName: symbol).font(.system(size: compact ? 23 : 36, weight: .semibold))
                .foregroundStyle(ink)
        }
        .frame(width: side, height: side)
        .accessibilityHidden(true)
    }
}

struct RadarNoticeCard: View {
    let notice: RadarNotice
    var onConfirm: (() -> Void)? = nil
    var onAlternate: (() -> Void)? = nil
    @Environment(\.colorScheme) private var scheme
    @AccessibilityFocusState private var focused: Bool
    @ScaledMetric(relativeTo: .title2) private var titleSize: CGFloat = 23

    var body: some View {
        let colors = AccessColors(dark: scheme == .dark)
        let copy = notice.copy
        VStack(spacing: 0) {
            NoticeBadge(tone: copy.tone, palette: colors, compact: false)
            VStack(spacing: 8) {
                Text(copy.title).font(.system(size: titleSize, weight: .bold, design: .rounded))
                    .foregroundStyle(colors.ink)
                Text(copy.message).font(.callout).lineSpacing(3).foregroundStyle(colors.muted)
            }
            .padding(.top, 18)
            .accessibilityElement(children: .combine)
            .accessibilityFocused($focused)
            if let action = onConfirm, let button = copy.button {
                Button(action: action) {
                    Text(button).font(.headline).foregroundStyle(.white)
                        .padding(12).frame(maxWidth: .infinity, minHeight: 54)
                        .background(AccessColors.action, in: RoundedRectangle(cornerRadius: 16))
                }
                .padding(.top, 22)
            }
            if let alternate = onAlternate {
                Button(action: alternate) {
                    Text("Usar outro e-mail").font(.subheadline.bold()).foregroundStyle(colors.link)
                        .frame(maxWidth: .infinity, minHeight: 48).contentShape(Rectangle())
                }
            }
        }
        .buttonStyle(.plain).multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .padding(24).frame(maxWidth: 352)
        .background(colors.surface, in: RoundedRectangle(cornerRadius: 28))
        .shadow(color: AccessColors.scrim.opacity(0.14), radius: 22, y: 10)
        .onAppear { focused = true }
    }
}

private struct RadarToast: View {
    let notice: RadarNotice
    let onClose: () -> Void
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let colors = AccessColors(dark: scheme == .dark)
        let copy = notice.copy
        let shape = RoundedRectangle(cornerRadius: 22)
        HStack(spacing: 12) {
            if !typeSize.isAccessibilitySize {
                NoticeBadge(tone: copy.tone, palette: colors, compact: true)
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(copy.title).font(.callout.bold()).foregroundStyle(colors.ink)
                Text(copy.message).font(.subheadline).foregroundStyle(colors.muted)
            }
            .accessibilityElement(children: .combine)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: onClose) {
                Image(systemName: "xmark").font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(colors.muted).frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }.buttonStyle(.plain).accessibilityLabel("Fechar aviso")
        }
        .padding(.leading, 14).padding(.trailing, 6).padding(.vertical, 14)
        .frame(maxWidth: 440)
        .background(colors.surface, in: shape)
        .overlay(shape.strokeBorder(colors.line).allowsHitTesting(false))
        .shadow(color: AccessColors.scrim.opacity(0.17), radius: 14, y: 6)
    }
}
