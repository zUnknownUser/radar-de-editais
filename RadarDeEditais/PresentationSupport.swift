import SwiftUI
enum Palette {
    static let ink = Color(red: 0.07, green: 0.10, blue: 0.18)
    static let muted = Color(red: 0.40, green: 0.44, blue: 0.55)
    static let teal = Color(red: 0.22, green: 0.29, blue: 0.85)
    static let canvas = Color(red: 0.97, green: 0.98, blue: 1.0)
    static let mint = Color(red: 0.91, green: 0.93, blue: 1.0)
    static let lime = Color(red: 0.84, green: 0.97, blue: 0.41)
}
enum StoredIDs {
    static func decode(_ raw: String) -> Set<String> {
        Set((try? JSONDecoder().decode([String].self, from: Data(raw.utf8))) ?? [])
    }
    static func toggling(_ id: String, in raw: String) -> String {
        var ids = decode(raw)
        if ids.contains(id) { ids.remove(id) } else { ids.insert(id) }
        let data = (try? JSONEncoder().encode(ids.sorted())) ?? Data("[]".utf8)
        return String(decoding: data, as: UTF8.self)
    }
}
extension View {
    func radarCard() -> some View {
        self.background(.white, in: RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(Palette.ink.opacity(0.08), lineWidth: 1))
            .shadow(color: Palette.ink.opacity(0.035), radius: 12, y: 4)
    }
}
