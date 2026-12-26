import Foundation
import SwiftUI

struct CatalogSearch: View {
    let colors: AccessColors
    let model: CatalogListViewModel
    let api: CatalogAPI
    let status: CatalogInterestStatus?
    let submit: () -> Void
    let documents: DocumentListModel
    let requestDocuments: () -> Void
    @Binding var filters: CatalogFilters
    @Binding var query: String
    @Binding var onlyFavorites: Bool
    @Binding var favorites: Set<String>
    let canEdit: Bool
    let open: (Opportunity) -> Void
    let loadPage: () -> Void
    @FocusState<Bool>.Binding var typing: Bool
    @State private var editingFilters = false

    private var hasTerm: Bool { !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private var showingDocuments: Bool { !onlyFavorites && filters.isEmpty && documents.visible }

    var body: some View {
        let saved = favorites
        let visible = onlyFavorites ? model.items.filter { saved.contains($0.id) } : model.items
        ScrollViewReader { reader in
            ScrollView {
                VStack(spacing: 0) {
                    header.id("searchHeader")
                    LazyVStack(alignment: .leading, spacing: 0) {
                        HStack(spacing: 24) {
                            filter("Todos", savedOnly: false)
                            filter(saved.isEmpty || hasTerm || !filters.isEmpty ? "Salvos" : "Salvos (\(saved.count))", savedOnly: true)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(alignment: .bottom) { colors.line.frame(height: 1) }
                        if !onlyFavorites, let status {
                            activity(status)
                        }
                        if showingDocuments {
                            UnreviewedDocuments(colors: colors, model: documents, requestPage: requestDocuments)
                            if !visible.isEmpty {
                                Text("Editais publicados").font(.title3.bold()).foregroundStyle(colors.ink)
                                    .accessibilityAddTraits(.isHeader).padding(.top, 24)
                            }
                        }
                        if onlyFavorites && model.unavailableCount > 0 {
                            Text(model.unavailableCount == 1
                                 ? "1 salvo indisponível no catálogo."
                                 : "\(model.unavailableCount) salvos indisponíveis no catálogo.")
                                .font(.footnote).foregroundStyle(colors.muted).padding(.top, 12)
                        } else if visible.isEmpty && !model.loading && model.errorMessage == nil && !showingDocuments {
                            emptyState
                        }
                        ForEach(visible) { item in
                            if item.id != visible.first?.id { Divider().overlay(colors.line) }
                            CatalogRow(item: item, colors: colors, favorites: $favorites,
                                       canEdit: canEdit, showSearchDetails: true) {
                                typing = false
                                open($0)
                            }
                        }
                        if !onlyFavorites || !saved.isEmpty {
                            CatalogListFooter(model: model, colors: colors, request: loadPage)
                        }
                    }
                    .padding(.horizontal, 24).padding(.top, 6).padding(.bottom, 20)
                    .frame(maxWidth: 640)
                }
            }
            #if os(iOS)
            .scrollDismissesKeyboard(.interactively)
            .fullScreenCover(isPresented: $editingFilters) { filterScreen }
            #else
            .sheet(isPresented: $editingFilters) { filterScreen }
            #endif
            .onChange(of: query) { _, _ in reader.scrollTo("searchHeader", anchor: .top) }
            .onChange(of: onlyFavorites) { _, _ in reader.scrollTo("searchHeader", anchor: .top) }
            .onChange(of: filters) { _, _ in reader.scrollTo("searchHeader", anchor: .top) }
            .onDisappear { typing = false }
        }
    }

    private var filterScreen: some View {
        CatalogFilterScreen(api: api, query: query, savedOnly: onlyFavorites, applied: $filters)
    }

    private func activity(_ status: CatalogInterestStatus) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 10) {
                if status.busy { ProgressView().tint(colors.link) }
                Text(status.message).foregroundStyle(colors.muted)
            }
            if let retry = status.retry {
                Button(retry, action: submit).buttonStyle(.bordered).tint(colors.link)
            }
            if !filters.isEmpty {
                Text("Os filtros se aplicam aos editais publicados. Para ver documentos não revisados, limpe os filtros.")
                    .font(.footnote).foregroundStyle(colors.muted)
            }
            if filters.isEmpty && documents.empty {
                Text("Nenhum documento não revisado corresponde à busca nas fontes consultadas. Outros portais podem ter editais.")
                    .font(.footnote).foregroundStyle(colors.muted)
            }
        }
        .font(.subheadline).fixedSize(horizontal: false, vertical: true)
        .padding(.top, 14)
    }

    private var emptyState: some View {
        VStack(spacing: 8) {
            if onlyFavorites && favorites.isEmpty {
                Text("Você ainda não salvou nenhum edital.")
                Button("Explorar editais") { onlyFavorites = false }
            } else {
                Text(onlyFavorites ? "Nenhum salvo encontrado" : "Nenhum edital publicado para esta busca")
                    .font(.headline).foregroundStyle(colors.ink)
                if !filters.isEmpty {
                    Text("Experimente retirar um dos filtros.").font(.subheadline)
                    Button("Limpar filtros") { filters = CatalogFilters() }
                } else if hasTerm {
                    Button("Limpar busca") { query = "" }
                }
            }
        }
        .font(.body).foregroundStyle(colors.muted)
        .tint(colors.link).buttonStyle(.bordered).controlSize(.large)
        .frame(maxWidth: .infinity).multilineTextAlignment(.center)
        .padding(.vertical, 32)
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 14) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    CatalogHeading(title: "Buscar").fixedSize()
                    Spacer(minLength: 0)
                    filtersButton.fixedSize()
                }
                VStack(alignment: .leading) {
                    CatalogHeading(title: "Buscar")
                    filtersButton
                }
            }
            CatalogSearchField(colors: colors, prompt: "Concurso, cargo ou órgão", text: $query, typing: $typing,
                               submit: onlyFavorites ? nil : submit, busy: status?.busy == true)
            if !filters.isEmpty {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(filters.tokens, id: \.self) { token in
                            Button {
                                typing = false
                                token.remove(from: &filters)
                            } label: {
                                HStack(spacing: 9) {
                                    Text(token.label).lineLimit(1).truncationMode(.tail).frame(maxWidth: 210)
                                    Image(systemName: "xmark").font(.caption.bold())
                                }
                                .font(.subheadline.weight(.medium))
                                .padding(.horizontal, 14).padding(.vertical, 9)
                                .background(.white.opacity(0.12), in: Capsule())
                                .frame(minHeight: 44).contentShape(Rectangle())
                            }
                            .accessibilityLabel("Remover filtro, \(token.accessibleLabel)")
                        }
                    }
                }
                .buttonStyle(.plain).foregroundStyle(.white).scrollIndicators(.hidden)
            }
        }
        .padding(.horizontal, 24).padding(.top, 14).padding(.bottom, filters.isEmpty ? 22 : 12)
        .frame(maxWidth: 640).frame(maxWidth: .infinity)
        .background(AccessColors.petroleum)
    }

    private var filtersButton: some View {
        Button {
            typing = false
            editingFilters = true
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "slider.horizontal.3")
                Text(filters.isEmpty ? "Filtros" : "Filtros · \(filters.categoryCount)")
            }
            .font(.subheadline.weight(.semibold))
            .foregroundStyle(filters.isEmpty ? .white : AccessColors.petroleumLight)
            .padding(.horizontal, 15).padding(.vertical, 10)
            .background(filters.isEmpty ? Color.white.opacity(0.12) : AccessColors.mint, in: Capsule())
            .frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityLabel("Filtros")
        .accessibilityValue(filters.isEmpty ? "Nenhum filtro" : "\(filters.categoryCount) de 5 categorias ativas")
    }

    private func filter(_ label: String, savedOnly: Bool) -> some View {
        let active = onlyFavorites == savedOnly
        return Button {
            typing = false
            onlyFavorites = savedOnly
        } label: {
            Text(label).font(.callout.weight(.semibold))
                .foregroundStyle(active ? colors.link : colors.muted)
                .frame(minWidth: 48, minHeight: 50)
                .contentShape(Rectangle())
                .overlay(alignment: .bottom) {
                    if active { Capsule().fill(colors.link).frame(height: 3) }
                }
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? .isSelected : [])
    }
}

struct CatalogSearchField: View {
    let colors: AccessColors
    let prompt: String
    @Binding var text: String
    @FocusState<Bool>.Binding var typing: Bool
    var submit: (() -> Void)? = nil
    var busy = false
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: 10)) : AnyLayout(HStackLayout(spacing: 10))
        layout {
            field
            if submit != nil {
                Button(action: send) {
                    Text("Buscar").font(.callout.bold()).fixedSize()
                        .foregroundStyle(AccessColors.petroleumLight)
                        .padding(.horizontal, 15)
                        .frame(maxWidth: typeSize.isAccessibilitySize ? .infinity : nil, minHeight: 54)
                        .background(AccessColors.mint, in: RoundedRectangle(cornerRadius: 14))
                }
                .buttonStyle(.plain).disabled(busy)
                .opacity(busy ? 0.65 : 1)
                .accessibilityLabel("Buscar nas fontes cadastradas")
            }
        }
    }

    private func send() {
        typing = false
        if !busy { submit?() }
    }

    private var field: some View {
        HStack(spacing: 12) {
            if submit == nil {
                Image(systemName: "magnifyingglass").font(.headline)
                    .foregroundStyle(colors.link).accessibilityHidden(true)
            }
            TextField(prompt, text: $text, prompt: Text(prompt).foregroundStyle(colors.muted))
                .textFieldStyle(.plain).focused($typing)
                .submitLabel(.search).onSubmit(send)
                .accessibilityLabel(prompt)
                .autocorrectionDisabled()
            if !text.isEmpty {
                Button { text = "" } label: {
                    Image(systemName: "xmark.circle.fill").font(.title3)
                        .foregroundStyle(colors.muted)
                        .frame(width: 44, height: 44).contentShape(Circle())
                }
                .buttonStyle(.plain).accessibilityLabel("Limpar busca")
            }
        }
        .padding(.leading, 16).padding(.trailing, 6).padding(.vertical, 5)
        .frame(minHeight: 54)
        .foregroundStyle(colors.ink).tint(colors.link)
        .background(colors.catalogCard, in: RoundedRectangle(cornerRadius: 14))
    }
}
