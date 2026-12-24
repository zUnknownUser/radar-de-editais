#if os(iOS)
import SwiftUI
import UIKit

private struct TourStep {
    let artwork: String
    let title: String
    let detail: LocalizedStringKey

    static let all = [
        TourStep(
            artwork: "tour_search", title: "Encontre seu edital",
            detail: "Em **Buscar**, pesquise por cargo, área ou órgão. Abra um edital e toque em **Abrir documento** para conferir os prazos."
        ),
        TourStep(
            artwork: "tour_save", title: "Salve seus favoritos",
            detail: "Toque no marcador de um edital. Para ver seus favoritos, abra **Buscar** e selecione **Salvos**."
        ),
        TourStep(
            artwork: "tour_study", title: "Veja seu progresso",
            detail: "Na aba **Edital**, marque os tópicos que já estudou. A barra de progresso mostra quanto você concluiu."
        )
    ]
}

struct AccountTour: View {
    let onFinish: () -> Void
    @State private var index = 0
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.dynamicTypeSize) private var typeSize
    @AccessibilityFocusState private var readingStep: Bool
    @ScaledMetric(relativeTo: .title) private var titleSize: CGFloat = 32

    private var step: TourStep { TourStep.all[index] }
    private var isLast: Bool { index == TourStep.all.count - 1 }
    private var colors: AccessColors { AccessColors(dark: scheme == .dark) }

    var body: some View {
        GeometryReader { proxy in
            let height = proxy.size.height
            let sheetHeight = min(420, max(310, height * 0.47))
            let artHeight = typeSize.isAccessibilitySize ? 140 : max(128, height - sheetHeight - 56)
            ScrollViewReader { reader in
                ScrollView {
                    VStack(spacing: 0) {
                        header.id("tourTop")
                        artwork(size: min(460, proxy.size.width * 0.84, artHeight - 10))
                            .frame(height: artHeight)
                        sheet(minHeight: height - artHeight - 56)
                    }
                    .background(AccessColors.petroleum)
                    .contentShape(Rectangle())
                    .simultaneousGesture(swipe)
                }
                .scrollBounceBehavior(.basedOnSize)
                .onChange(of: index) { _, _ in
                    reader.scrollTo("tourTop", anchor: .top)
                    readingStep = true
                }
            }
            .background {
                VStack(spacing: 0) { AccessColors.petroleum; colors.surface }
                    .ignoresSafeArea()
            }
        }
        .buttonStyle(.plain)
    }

    private var header: some View {
        HStack(spacing: 12) {
            AccessBrand()
            Spacer(minLength: 0)
            if !isLast {
                Button(action: onFinish) {
                    Text("Pular").font(.subheadline.weight(.semibold))
                        .frame(minWidth: 48, minHeight: 48, alignment: .trailing)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("Pular tutorial")
                .layoutPriority(1)
            }
        }
        .foregroundStyle(.white)
        .padding(.horizontal, 24).padding(.top, 8)
        .frame(maxWidth: 520)
    }

    private func artwork(size: CGFloat) -> some View {
        ZStack {
            Circle()
                .fill(RadialGradient(colors: [AccessColors.mint.opacity(0.20), .clear],
                                     center: .center, startRadius: 0, endRadius: size * 0.57))
                .frame(width: size * 1.14, height: size * 1.14)
            Circle().stroke(AccessColors.mint.opacity(0.14), lineWidth: 1)
                .frame(width: size, height: size)
            Image(step.artwork)
                .resizable().scaledToFit()
                .frame(maxWidth: size * 1.22, maxHeight: size)
                .id(index)
                .transition(.opacity.combined(with: .scale(scale: 0.95)))
        }
        .frame(maxWidth: .infinity)
        .accessibilityHidden(true)
    }

    private func sheet(minHeight: CGFloat) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 22) {
                HStack(spacing: 12) {
                    HStack(spacing: 6) {
                        ForEach(TourStep.all.indices, id: \.self) { i in
                            Capsule().fill(i == index ? colors.link : colors.catalogTrack)
                                .frame(width: i == index ? 28 : 8, height: 6)
                        }
                    }.accessibilityHidden(true)
                    Text("\(index + 1) de \(TourStep.all.count)")
                        .font(.subheadline.weight(.medium)).foregroundStyle(colors.muted)
                }
                VStack(alignment: .leading, spacing: 12) {
                    Text("\(step.title)\(Text(".").foregroundStyle(colors.link))")
                        .font(.system(size: titleSize, weight: .bold, design: .rounded))
                        .tracking(-0.8).foregroundStyle(colors.ink)
                    Text(step.detail).font(.body).lineSpacing(4).foregroundStyle(colors.muted)
                }
                .id(index)
                .transition(.opacity)
            }
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            .accessibilityFocused($readingStep)
            Spacer(minLength: 28)
            controls
        }
        .padding(.horizontal, 24).padding(.top, 28).padding(.bottom, 24)
        .frame(maxWidth: 520, minHeight: max(0, minHeight), alignment: .topLeading)
        .frame(maxWidth: .infinity)
        .background(colors.surface, in: UnevenRoundedRectangle(topLeadingRadius: 32, topTrailingRadius: 32))
    }

    private var controls: some View {
        HStack(spacing: 12) {
            if index > 0 {
                Button { move(-1) } label: {
                    Image(systemName: "arrow.left").font(.title3.weight(.semibold))
                        .foregroundStyle(colors.link).frame(width: 56, height: 56)
                        .background(colors.catalogTint, in: RoundedRectangle(cornerRadius: 16))
                }
                .accessibilityLabel("Voltar à etapa anterior")
            }
            Button {
                if isLast { onFinish() } else { move(1) }
            } label: {
                HStack(spacing: 10) {
                    Text(isLast ? "Explorar editais" : "Continuar")
                        .fixedSize(horizontal: false, vertical: true)
                    if !typeSize.isAccessibilitySize {
                        Image(systemName: "arrow.right").accessibilityHidden(true)
                    }
                }
                .font(.headline).foregroundStyle(.white)
                .padding(.horizontal, 12).padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 56)
                .background(AccessColors.action, in: RoundedRectangle(cornerRadius: 16))
            }
        }
    }

    private var swipe: some Gesture {
        DragGesture(minimumDistance: 24).onEnded { gesture in
            let delta = gesture.translation
            guard abs(delta.width) > 44, abs(delta.width) > 1.3 * abs(delta.height) else { return }
            move(delta.width < 0 ? 1 : -1)
        }
    }

    private func move(_ offset: Int) {
        guard TourStep.all.indices.contains(index + offset) else { return }
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.22)) { index += offset }
    }
}
#endif
