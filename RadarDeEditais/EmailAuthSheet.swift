#if canImport(FirebaseAuth) && canImport(GoogleSignIn)
import SwiftUI
struct EmailAuthSheet: View {
    @ObservedObject var account: FirebaseAccount
    @Environment(\.dismiss) private var dismiss
    @State private var email = ""
    @State private var password = ""
    @State private var creating = false
    private let ink = Color(red: 0.08, green: 0.10, blue: 0.20)
    private let violet = Color(red: 0.25, green: 0.18, blue: 0.82)
    private let lime = Color(red: 0.80, green: 0.98, blue: 0.30)
    private var hasEmail: Bool { !email.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    var body: some View {
        ZStack {
            LinearGradient(colors: [Color(red: 0.06, green: 0.23, blue: 0.78), violet, Color(red: 0.39, green: 0.26, blue: 0.85)], startPoint: .topLeading, endPoint: .bottomTrailing).ignoresSafeArea()
            ScrollView {
                VStack(spacing: 0) {
                    HStack {
                        Label("Radar de Editais", systemImage: "dot.radiowaves.left.and.right").font(.headline).foregroundStyle(.white)
                        Spacer()
                        Button { password = ""; dismiss() } label: {
                            closeIcon
                        }.accessibilityLabel("Fechar").disabled(account.busy)
                    }.padding(.horizontal, 24).padding(.top, 16)
                    hero.accessibilityHidden(true).padding(.vertical, 12)
                    formCard.padding(.horizontal, 16).padding(.bottom, 28)
                }.frame(maxWidth: 520)
            }
        }
        .onReceive(account.$state) { state in
            if case .user = state { password = ""; dismiss() }
        }
    }
    @ViewBuilder private var closeIcon: some View {
        if #available(iOS 26.0, *) {
            Image(systemName: "xmark").font(.subheadline.bold()).foregroundStyle(.white).frame(width: 44, height: 44).glassEffect(.regular.interactive(), in: Circle())
        } else {
            Image(systemName: "xmark").font(.subheadline.bold()).foregroundStyle(.white).frame(width: 44, height: 44).background(.ultraThinMaterial, in: Circle())
        }
    }
    private var hero: some View {
        ZStack {
            Circle().stroke(.white.opacity(0.18), lineWidth: 1).frame(width: 180, height: 180)
            Circle().stroke(.white.opacity(0.15), lineWidth: 1).frame(width: 138, height: 138)
            Circle().fill(lime).frame(width: 12, height: 12).offset(x: 82, y: 44)
            Circle().fill(Color(red: 0.61, green: 0.91, blue: 0.80)).frame(width: 8, height: 8).offset(x: -77, y: -38)
            VStack(alignment: .leading, spacing: 10) {
                HStack { Image(systemName: "doc.text.fill"); Spacer(); Image(systemName: "sparkle").foregroundStyle(violet) }
                Text("RADAR").font(.caption2.bold()).tracking(2)
                Capsule().fill(violet.opacity(0.28)).frame(width: 82, height: 5)
                Capsule().fill(violet.opacity(0.16)).frame(width: 62, height: 5)
            }.foregroundStyle(ink).padding(18).frame(width: 150, height: 110).background(.white, in: RoundedRectangle(cornerRadius: 22)).rotationEffect(.degrees(-8)).shadow(color: .black.opacity(0.20), radius: 18, y: 12)
        }.frame(height: 180)
    }
    private var formCard: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text(creating ? "Criar conta" : "Entrar no Radar").font(.title2.bold()).foregroundStyle(ink)
            Text(creating ? "Use seu e-mail e crie uma senha." : "Acesse sua conta com e-mail e senha.").font(.subheadline).foregroundStyle(ink.opacity(0.68))
            VStack(alignment: .leading, spacing: 6) {
                Text("E-mail").font(.footnote.bold()).foregroundStyle(ink)
                TextField("seu@email.com", text: $email).accessibilityLabel("E-mail").keyboardType(.emailAddress).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled().padding(14).background(Color.black.opacity(0.05), in: RoundedRectangle(cornerRadius: 14))
            }
            VStack(alignment: .leading, spacing: 6) {
                Text("Senha").font(.footnote.bold()).foregroundStyle(ink)
                SecureField("Sua senha", text: $password).accessibilityLabel("Senha").textContentType(creating ? .newPassword : .password).padding(14).background(Color.black.opacity(0.05), in: RoundedRectangle(cornerRadius: 14))
            }
            if creating { Text("Use uma senha com pelo menos 6 caracteres.").font(.footnote).foregroundStyle(ink.opacity(0.68)) }
            Button {
                Task {
                    if creating { await account.register(email: email, password: password) }
                    else { await account.signIn(email: email, password: password) }
                    password = ""
                }
            } label: {
                HStack { Spacer(); Text(creating ? "Criar conta" : "Entrar").fontWeight(.bold); Image(systemName: "arrow.right"); Spacer() }.padding(15).foregroundStyle(.white).background(violet, in: RoundedRectangle(cornerRadius: 16))
            }.disabled(account.busy || !hasEmail || password.isEmpty).opacity(account.busy || !hasEmail || password.isEmpty ? 0.55 : 1)
            VStack(alignment: .leading, spacing: 0) {
                Button { creating.toggle(); password = ""; account.message = nil } label: {
                    Text(creating ? "Já tenho conta" : "Criar conta").frame(minHeight: 44).contentShape(Rectangle()).foregroundStyle(violet)
                }.disabled(account.busy)
                if !creating {
                    Button { Task { await account.resetPassword(email: email) } } label: {
                        Text("Esqueci minha senha").frame(minHeight: 44).contentShape(Rectangle()).foregroundStyle(violet)
                    }.disabled(account.busy || !hasEmail).opacity(account.busy || !hasEmail ? 0.55 : 1)
                }
            }.font(.footnote.weight(.semibold))
            if account.busy { ProgressView() }
            if let message = account.message { Text(message).font(.footnote).foregroundStyle(ink).fixedSize(horizontal: false, vertical: true) }
        }.foregroundStyle(ink).environment(\.colorScheme, .light).padding(24).frame(maxWidth: .infinity, alignment: .leading).background(.white, in: RoundedRectangle(cornerRadius: 30)).shadow(color: .black.opacity(0.12), radius: 20, y: 10)
    }
}
#endif
