import SwiftUI

struct CatalogIdentity {
    let firstName: String?
    let initials: String?

    init(_ displayName: String) {
        let parts = displayName.split(whereSeparator: \.isWhitespace)
        guard !displayName.contains("@"), let first = parts.first else {
            firstName = nil
            initials = nil
            return
        }
        firstName = String(first)
        let last = parts.dropFirst().last.map { String($0.prefix(1)) } ?? ""
        initials = (String(first.prefix(1)) + last).uppercased()
    }
}

#if os(iOS)
struct CatalogResumeAccessory: View {
    let item: Opportunity
    let colors: AccessColors
    let onResume: () -> Void
    @Environment(\.tabViewBottomAccessoryPlacement) private var placement

    var body: some View {
        Button(action: onResume) {
            HStack(spacing: 10) {
                Image(systemName: "book.fill").foregroundStyle(colors.link)
                VStack(alignment: .leading, spacing: 1) {
                    Text("Retomar estudo").font(.subheadline.weight(.semibold))
                    if placement != .inline {
                        Text(item.title).font(.caption).foregroundStyle(colors.muted)
                    }
                }
                .lineLimit(1)
                Spacer(minLength: 0)
                Image(systemName: "arrow.right").font(.subheadline.weight(.semibold)).foregroundStyle(colors.link)
            }
            .foregroundStyle(colors.ink)
            .padding(.horizontal, placement == .inline ? 12 : 18)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Retomar estudo de \(item.title)")
    }
}

#endif

struct CatalogHeading: View {
    let title: String
    @ScaledMetric(relativeTo: .largeTitle) private var size: CGFloat = 32

    var body: some View {
        Text("\(title)\(Text(".").foregroundStyle(AccessColors.mint))")
            .font(.system(size: size, weight: .bold, design: .rounded))
            .tracking(-0.8).foregroundStyle(.white)
            .fixedSize(horizontal: false, vertical: true)
            .accessibilityAddTraits(.isHeader)
    }
}

struct CatalogBookmark: View {
    let item: Opportunity
    let colors: AccessColors
    @Binding var favorites: Set<String>
    let canEdit: Bool
    var onPetroleum = false

    var body: some View {
        let saved = favorites.contains(item.id)
        Button { favorites.formSymmetricDifference([item.id]) } label: {
            Image(systemName: saved ? "bookmark.fill" : "bookmark")
                .font(.title3.weight(.medium))
                .foregroundStyle(onPetroleum ? (saved ? AccessColors.mint : Color.white) : (saved ? colors.link : colors.muted))
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!canEdit)
        .accessibilityLabel(saved ? "Remover dos salvos" : "Salvar edital")
        .accessibilityHint(item.title)
    }
}

struct CatalogRow: View {
    let item: Opportunity
    let colors: AccessColors
    @Binding var favorites: Set<String>
    let canEdit: Bool
    var showSearchDetails = false
    let open: (Opportunity) -> Void

    var body: some View {
        HStack(spacing: 12) {
            Button { open(item) } label: {
                VStack(alignment: .leading, spacing: 4) {
                    Text(showSearchDetails ? item.searchArea : item.area)
                        .font(.footnote.weight(.semibold)).foregroundStyle(colors.link)
                    Text(item.title)
                        .font(.headline).foregroundStyle(colors.ink)
                    Text(showSearchDetails ? item.searchIssuer : item.organization)
                        .font(.subheadline).foregroundStyle(colors.muted)
                    if showSearchDetails, let registration = item.registrationLabel {
                        Text(registration)
                            .font(.footnote.weight(.medium))
                            .foregroundStyle(item.registrationStatus == "open" ? colors.link : colors.muted)
                            .padding(.top, 3)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .padding(.vertical, 17)
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Abrir edital")
            CatalogBookmark(item: item, colors: colors, favorites: $favorites, canEdit: canEdit)
                .padding(.trailing, -8)
        }
    }
}

struct CatalogListFooter: View {
    let model: CatalogListViewModel
    let colors: AccessColors
    let request: () -> Void

    var body: some View {
        VStack(spacing: 6) {
            if model.loading {
                ProgressView(model.items.isEmpty ? "Carregando editais…" : "Carregando mais…")
                    .tint(colors.link).padding(.vertical, 12)
            } else if model.errorMessage != nil || model.nextOffset != nil {
                if let error = model.errorMessage {
                    Text(error).font(.subheadline).multilineTextAlignment(.center)
                }
                Button(action: request) {
                    Text(model.errorMessage == nil ? "Carregar mais" : "Tentar novamente")
                        .foregroundStyle(colors.link).padding(.horizontal, 12)
                        .frame(minHeight: 44).contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .font(.headline).foregroundStyle(colors.muted).tint(colors.link)
        .frame(maxWidth: .infinity)
    }
}
