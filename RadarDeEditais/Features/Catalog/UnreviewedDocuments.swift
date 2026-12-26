import SwiftUI

// These records are transient. They never enter the catalog, saved items or study progress.
struct UnreviewedDocuments: View {
    let colors: AccessColors
    let model: DocumentListModel
    let requestPage: () -> Void

    var body: some View {
        Group {
            if !model.items.isEmpty {
                Text("Documentos encontrados").font(.title3.bold())
                    .foregroundStyle(colors.ink).accessibilityAddTraits(.isHeader)
                    .padding(.top, 22)
                Text("Extração automática. Confira as informações no PDF, inclusive os prazos.")
                    .font(.subheadline).foregroundStyle(colors.muted).padding(.top, 6)
            }
            ForEach(model.items) { item in
                UnreviewedCard(colors: colors, item: item).padding(.top, 14)
            }
            if model.loading {
                ProgressView("Carregando documentos…").tint(colors.link).foregroundStyle(colors.muted)
                    .padding(.top, 14)
            } else if let error = model.error {
                Text(error).font(.subheadline).foregroundStyle(colors.error).padding(.top, 14)
                Button("Tentar novamente", action: requestPage).buttonStyle(.bordered).tint(colors.link).padding(.top, 8)
            } else if model.nextOffset != nil {
                Button("Carregar mais documentos", action: requestPage)
                    .buttonStyle(.bordered).tint(colors.link).padding(.top, 14)
            }
        }
    }
}

private struct UnreviewedCard: View {
    let colors: AccessColors
    let item: UnreviewedDocument
    @Environment(\.openURL) private var openURL
    @EnvironmentObject private var feedback: RadarFeedback

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Label("Não revisado", systemImage: "exclamationmark.circle")
                .font(.caption.bold()).foregroundStyle(colors.link)
                .padding(.horizontal, 10).padding(.vertical, 6)
                .background(colors.catalogTint, in: Capsule())
            Text(verbatim: item.title).font(.headline)
            Text("\(item.organization) · \(item.notice)").font(.subheadline).foregroundStyle(colors.muted)
            if let day = item.publishedOn {
                let date = day.split(separator: "-").reversed().joined(separator: "/")
                Text("Publicação no portal em \(date)").font(.footnote).foregroundStyle(colors.muted)
            }
            if let date = item.observationDate {
                let stamp = date.formatted(.dateTime.day(.twoDigits).month(.twoDigits).year()
                    .hour().minute().locale(Locale(identifier: "pt_BR")))
                Text("Fonte consultada em \(stamp)").font(.footnote).foregroundStyle(colors.muted)
            }
            if item.laterPublication {
                Text("Há publicação posterior. Confira as alterações no portal do órgão.")
                    .font(.subheadline.weight(.semibold)).foregroundStyle(colors.error)
            }
            ForEach(item.evidence.indices, id: \.self) { index in
                let excerpt = item.evidence[index]
                VStack(alignment: .leading, spacing: 3) {
                    Text("\(excerpt.label) · pág. \(excerpt.page)").font(.footnote.weight(.semibold))
                        .foregroundStyle(colors.link)
                    Text(verbatim: excerpt.value).font(.subheadline).textSelection(.enabled)
                }
            }
            if let url = item.pdfURL {
                Divider()
                Text("\(url.host ?? "") · PDF, pág. \(item.source.page)").font(.footnote).foregroundStyle(colors.muted)
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 18) { links(pdf: url) }.fixedSize(horizontal: true, vertical: false)
                    VStack(alignment: .leading, spacing: 0) { links(pdf: url) }
                }
            }
        }
        .foregroundStyle(colors.ink)
        .padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colors.catalogCard, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(colors.line))
    }

    @ViewBuilder private func links(pdf: URL) -> some View {
        sourceLink("Abrir PDF", to: pdf)
        if let origin = item.originURL { sourceLink("Página de origem", to: origin) }
    }

    private func sourceLink(_ title: String, to url: URL) -> some View {
        Button {
            openURL(url) { accepted in if !accepted { feedback.show(.sourceFailed) } }
        } label: {
            Label(title, systemImage: "arrow.up.right").font(.subheadline.bold())
                .foregroundStyle(colors.link).frame(minHeight: 44)
        }
        .buttonStyle(.plain).accessibilityAddTraits(.isLink)
    }
}
