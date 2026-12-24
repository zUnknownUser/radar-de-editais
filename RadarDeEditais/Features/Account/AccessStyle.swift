import SwiftUI
#if os(iOS)
import UIKit
#endif

struct AccessColors {
    static let petroleumLight = Color(radar: 0x063E44)
    static let avatar = Color(radar: 0xD9F2EA)
    #if os(iOS)
    static let petroleum = Color(uiColor: UIColor { traits in
        let hex: UInt32 = traits.userInterfaceStyle == .dark ? 0x04545B : 0x063E44
        return UIColor(red: CGFloat(hex >> 16) / 255, green: CGFloat((hex >> 8) & 255) / 255,
                       blue: CGFloat(hex & 255) / 255, alpha: 1)
    })
    #else
    static let petroleum = petroleumLight
    #endif
    static let mint = Color(radar: 0x94F5D1)
    static let action = Color(radar: 0x006B62)
    static let scrim = Color(radar: 0x0E191B)

    let dark: Bool
    var link: Color { dark ? Color(radar: 0x66E0BD) : Self.action }
    var surface: Color { catalogCard }
    var input: Color { catalogCanvas }
    var ink: Color { Color(radar: dark ? 0xF5F8FA : 0x142D30) }
    var muted: Color { Color(radar: dark ? 0xC0D3D0 : 0x4B6464) }
    var line: Color { Color(radar: dark ? 0x304648 : 0xDBE8E6) }
    var catalogCanvas: Color { Color(radar: dark ? 0x0E191B : 0xF2F7F6) }
    var catalogCard: Color { dark ? Color(radar: 0x19292B) : .white }
    var catalogTint: Color { dark ? Color(radar: 0x1B433F) : Self.avatar }
    var catalogTrack: Color { Color(radar: dark ? 0x304D49 : 0xDDEFEA) }
    var outline: Color { ink.opacity(dark ? 0.38 : 0.25) }
    var error: Color { dark ? Color(red: 1, green: 0.65, blue: 0.66) : Color(red: 0.70, green: 0.10, blue: 0.17) }
}

struct AccessMark: View {
    var body: some View {
        ZStack {
            Circle().stroke(.white.opacity(0.5), lineWidth: 1.5)
            Circle().inset(by: 5).stroke(.white.opacity(0.9), lineWidth: 1.5)
            Path { path in
                path.move(to: CGPoint(x: 13.5, y: 13.5))
                path.addLine(to: CGPoint(x: 23, y: 4))
            }.stroke(.white, lineWidth: 1.5)
            Circle().fill(AccessColors.mint).frame(width: 6, height: 6)
        }
        .frame(width: 27, height: 27)
        .accessibilityHidden(true)
    }
}

struct AccessBrand: View {
    var body: some View {
        HStack(spacing: 10) {
            AccessMark()
            Text("Radar de Editais").font(.headline)
        }.frame(minHeight: 48)
    }
}
