import Foundation
import SwiftUI

// The API uses Brasília's civil date, even on devices in a different time zone.
struct CatalogDayRefresh: ViewModifier {
    let refresh: () -> Void
    @Environment(\.scenePhase) private var phase
    @State private var day = CatalogCalendar.day(containing: Date()).start

    func body(content: Content) -> some View {
        content
            .task(id: phase) {
                guard phase == .active else { return }
                while !Task.isCancelled {
                    let now = Date()
                    let interval = CatalogCalendar.day(containing: now)
                    if day != interval.start {
                        day = interval.start
                        refresh()
                    }
                    let delay = max(0.1, interval.end.timeIntervalSince(now))
                    do { try await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000)) }
                    catch { return }
                }
            }
    }
}

private struct CountRequest: Equatable {
    let filters: CatalogFilters
    let revision: Int
}

struct CatalogFilterScreen: View {
    let api: CatalogAPI
    let query: String
    let savedOnly: Bool
    @Binding private var applied: CatalogFilters
    @State private var draft: CatalogFilters
    @State private var facet: CatalogFacet?
    @State private var options: CatalogFilterOptions?
    @State private var optionsFailed = false
    @State private var attempt = 0
    @State private var revision = 0
    @State private var preview: (filters: CatalogFilters, count: Int)?
    @Environment(\.dismiss) private var dismiss
    @Environment(\.colorScheme) private var scheme
    @Environment(\.dynamicTypeSize) private var typeSize

    init(api: CatalogAPI, query: String, savedOnly: Bool, applied: Binding<CatalogFilters>) {
        self.api = api
        self.query = query
        self.savedOnly = savedOnly
        _applied = applied
        _draft = State(initialValue: applied.wrappedValue)
    }

    private var colors: AccessColors { AccessColors(dark: scheme == .dark) }
    private var countRequest: CountRequest { CountRequest(filters: draft, revision: revision) }
    private var count: Int? { preview?.filters == draft ? preview?.count : nil }
    private var action: String {
        guard let count, count > 0 else { return "Aplicar filtros" }
        return count == 1 ? "Ver 1 edital" : "Ver \(count) editais"
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                FilterToolbar(title: "Filtros", canClear: !draft.isEmpty,
                              back: { dismiss() }, clear: { draft = CatalogFilters() })
                ScrollView {
                    VStack(alignment: .leading, spacing: 26) {
                        facets
                        statusChoices
                        deadlines
                    }
                    .padding(24).frame(maxWidth: 640, alignment: .leading)
                }
                FilterActionBar(colors: colors, title: action,
                                note: count == 0 ? "Nenhum edital com esses filtros." : nil) {
                    applied = draft
                    dismiss()
                }
            }
            .filterPage(colors)
            .navigationDestination(item: $facet) { field in
                FilterOptionList(field: field, colors: colors, choices: options.map { field.options(in: $0) } ?? [],
                                 selected: $draft[dynamicMember: field.selection])
            }
        }
        .tint(colors.link)
        .modifier(CatalogDayRefresh {
            preview = nil
            revision += 1
            optionsFailed = false
            attempt += 1
        })
        .task(id: attempt) {
            do {
                let catalog = try await api.filterOptions()
                guard !Task.isCancelled else { return }
                options = catalog
            } catch CatalogFailure.unauthorized {
                if !Task.isCancelled { dismiss() }
            } catch {
                if !Task.isCancelled { optionsFailed = true }
            }
        }
        .task(id: countRequest) { [request = countRequest] in
            // The count endpoint covers the entire catalog, not this account's saved IDs.
            guard !savedOnly else { return }
            do {
                try await Task.sleep(nanoseconds: 300_000_000)
                let matches = try await api.count(query: query, filters: request.filters)
                guard !Task.isCancelled, countRequest == request else { return }
                preview = (request.filters, matches)
            } catch CatalogFailure.unauthorized {
                if !Task.isCancelled { dismiss() }
            } catch {
                if !Task.isCancelled { preview = nil }
            }
        }
    }

    private var facets: some View {
        VStack(alignment: .leading, spacing: 0) {
            sectionTitle("Edital").padding(.bottom, 6)
            if optionsFailed {
                Text("Não foi possível carregar as opções.").font(.subheadline).foregroundStyle(colors.muted)
                Button("Tentar novamente") { optionsFailed = false; attempt += 1 }
                    .frame(minHeight: 44)
            } else if options == nil {
                ProgressView("Carregando opções…").frame(maxWidth: .infinity).padding(.vertical, 20)
            }
            ForEach(CatalogFacet.allCases) { field in
                let selection = draft[keyPath: field.selection]
                let choices = options.map { field.options(in: $0) }
                let available = choices?.isEmpty == false || !selection.isEmpty
                let empty = !available && choices != nil
                Button { facet = field } label: {
                    HStack(spacing: 12) {
                        Text(field.rawValue).font(.body.weight(.medium)).layoutPriority(1)
                            .foregroundStyle(available ? colors.ink : colors.muted)
                        Spacer(minLength: 0)
                        Text(empty ? "Sem dados no catálogo" : summary(selection, for: field))
                            .font(.subheadline.weight(selection.isEmpty ? .regular : .semibold))
                            .foregroundStyle(selection.isEmpty ? colors.muted : colors.link)
                            .lineLimit(2).multilineTextAlignment(.trailing)
                        if available {
                            Image(systemName: "chevron.right").font(.footnote.bold())
                                .foregroundStyle(colors.muted).accessibilityHidden(true)
                        }
                    }
                    .padding(.vertical, 12).frame(minHeight: 56).contentShape(Rectangle())
                }
                .buttonStyle(.plain).disabled(!available)
                Divider().overlay(colors.line)
            }
        }
    }

    private func summary(_ selected: Set<String>, for field: CatalogFacet) -> String {
        guard let first = selected.sorted().first else { return "Todas" }
        let name = field.label(first)
        return selected.count == 1 ? name : "\(name) +\(selected.count - 1)"
    }

    private func sectionTitle(_ title: String) -> some View {
        Text(title).font(.title3.bold()).accessibilityAddTraits(.isHeader)
    }

    private var columns: [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 10), count: typeSize > .xLarge ? 1 : 2)
    }

    private var statusChoices: some View {
        VStack(alignment: .leading, spacing: 10) {
            sectionTitle("Status das inscrições")
            LazyVGrid(columns: columns, spacing: 8) {
                ForEach(["open", "upcoming", "closed", "unknown"], id: \.self) { status in
                    choice(.status(status), selected: draft.registrationStatus == status) {
                        draft.toggleStatus(status)
                    }
                }
            }
        }
    }

    private var deadlines: some View {
        let closed = draft.registrationStatus == "closed"
        return VStack(alignment: .leading, spacing: 10) {
            sectionTitle("Fim das inscrições")
            LazyVGrid(columns: columns, spacing: 8) {
                ForEach([0, 7, 15, 30], id: \.self) { days in
                    choice(.deadline(days), selected: draft.deadlineDays == days) {
                        draft.deadlineDays = draft.deadlineDays == days ? nil : days
                    }
                }
            }
            .disabled(closed).opacity(closed ? 0.55 : 1)
            Text(closed ? "Retire o status Encerradas para escolher um prazo." : "Prazos pelo horário de Brasília.")
                .font(.footnote).foregroundStyle(colors.muted)
        }
    }

    private func choice(_ token: CatalogFilterToken, selected: Bool, toggle: @escaping () -> Void) -> some View {
        Button(action: toggle) {
            Text(token.label)
                .font(.subheadline.weight(.semibold))
                .foregroundStyle(selected ? (colors.dark ? AccessColors.petroleumLight : .white) : colors.ink)
                .padding(.horizontal, 8).padding(.vertical, 10)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(selected ? colors.link : colors.catalogCard, in: Capsule())
                .overlay(Capsule().strokeBorder(selected ? colors.link : colors.outline))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(selected ? .isSelected : [])
        .accessibilityHint(selected ? "Toque para remover o filtro" : "")
    }
}

private struct FilterOptionList: View {
    let field: CatalogFacet
    let colors: AccessColors
    let choices: [String]
    @Binding var selected: Set<String>
    @Environment(\.dismiss) private var dismiss
    @State private var search = ""
    @FocusState private var typing: Bool

    private var values: [String] {
        let term = search.trimmingCharacters(in: .whitespacesAndNewlines)
        // A value removed from the catalog while the screen was closed can still be deselected.
        let list = selected.subtracting(choices).sorted() + choices
        guard !term.isEmpty else { return list }
        return list.filter {
            $0.localizedStandardContains(term) || field.label($0, full: true).localizedStandardContains(term)
        }
    }

    var body: some View {
        let results = values
        VStack(spacing: 0) {
            FilterToolbar(title: field.rawValue, nested: true, canClear: !selected.isEmpty,
                          back: { dismiss() }, clear: { selected.removeAll() })
            CatalogSearchField(colors: colors, prompt: field.searchPrompt,
                               text: $search, typing: $typing)
                .padding(.horizontal, 24).padding(.bottom, 18)
                .frame(maxWidth: 640).frame(maxWidth: .infinity)
                .background(AccessColors.petroleum)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    if choices.count > field.limit {
                        Text("Selecione até \(field.limit) opções · \(selected.count) de \(field.limit)")
                            .font(.subheadline).foregroundStyle(colors.muted).padding(.vertical, 14)
                    }
                    if results.isEmpty {
                        Text("Nenhuma opção encontrada.").foregroundStyle(colors.muted).padding(.top, 24)
                    }
                    ForEach(results, id: \.self) { value in
                        option(value)
                        Divider().overlay(colors.line)
                    }
                }
                .padding(.horizontal, 24).padding(.bottom, 16).frame(maxWidth: 640)
            }
            .id(search)
            .scrollDismissesKeyboard(.interactively)
            if !typing {
                FilterActionBar(colors: colors, title: "Concluir") { dismiss() }
            }
        }
        .filterPage(colors)
    }

    private func option(_ value: String) -> some View {
        let checked = selected.contains(value)
        let atLimit = !checked && selected.count >= field.limit
        return Button {
            typing = false
            selected.formSymmetricDifference([value])
        } label: {
            HStack(spacing: 12) {
                Text(field.label(value, full: true))
                    .font(.body.weight(checked ? .semibold : .regular)).multilineTextAlignment(.leading)
                Spacer(minLength: 0)
                Image(systemName: checked ? "checkmark.square.fill" : "square")
                    .font(.title2).foregroundStyle(checked ? colors.link : colors.muted)
                    .accessibilityHidden(true)
            }
            .padding(.vertical, 12).frame(minHeight: 56).contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(atLimit).opacity(atLimit ? 0.55 : 1)
        .accessibilityAddTraits(checked ? .isSelected : [])
    }
}

private extension View {
    func filterPage(_ colors: AccessColors) -> some View {
        self.frame(maxWidth: .infinity, maxHeight: .infinity)
            .foregroundStyle(colors.ink)
            .background(colors.catalogCanvas, ignoresSafeAreaEdges: [.horizontal, .bottom])
            .background(AccessColors.petroleum.ignoresSafeArea(edges: .top))
            #if os(iOS)
            .toolbar(.hidden, for: .navigationBar)
            #endif
    }
}

private struct FilterToolbar: View {
    let title: String
    var nested = false
    let canClear: Bool
    let back: () -> Void
    let clear: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Button(action: back) {
                Image(systemName: nested ? "chevron.left" : "xmark")
                    .font(.headline).frame(width: 44, height: 44).contentShape(Rectangle())
            }
            .accessibilityLabel(nested ? "Voltar aos filtros" : "Fechar sem aplicar")
            Text(title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            Button(action: clear) {
                Text("Limpar").font(.callout.weight(.semibold))
                    .foregroundStyle(canClear ? AccessColors.mint : Color.white.opacity(0.6))
                    .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
            }
            .disabled(!canClear)
            .accessibilityLabel(nested ? "Limpar seleção" : "Limpar todos os filtros")
        }
        .buttonStyle(.plain).foregroundStyle(.white)
        .padding(.leading, 10).padding(.trailing, 24).padding(.vertical, 10)
        .frame(maxWidth: 640).frame(maxWidth: .infinity)
        .background(AccessColors.petroleum)
    }
}

private struct FilterActionBar: View {
    let colors: AccessColors
    let title: String
    var note: String? = nil
    let action: () -> Void

    var body: some View {
        VStack(spacing: 8) {
            if let note { Text(note).font(.footnote).foregroundStyle(colors.muted) }
            Button(action: action) {
                Text(title).font(.headline)
                    .foregroundStyle(.white)
                    .padding(12).frame(maxWidth: .infinity, minHeight: 54)
                    .background(AccessColors.action, in: RoundedRectangle(cornerRadius: 14))
            }
            .buttonStyle(.plain)
        }
        .padding(.horizontal, 24).padding(.vertical, 14)
        .frame(maxWidth: 640).frame(maxWidth: .infinity)
        .background(colors.catalogCard, ignoresSafeAreaEdges: .bottom)
        .overlay(alignment: .top) { colors.line.frame(height: 1) }
    }
}
