#if os(iOS)
import SwiftUI
import UIKit

private enum AccessStep {
    case login, register, recover

    var title: String {
        switch self {
        case .login: "Entrar"
        case .register: "Criar conta"
        case .recover: "Recuperar senha"
        }
    }

    var subtitle: String? {
        switch self {
        case .login: "Acompanhe seus editais e seu progresso."
        case .register: "Salve seus editais e organize seus estudos."
        case .recover: nil
        }
    }

    var action: String {
        switch self {
        case .login, .register: title
        case .recover: "Enviar link"
        }
    }
}

struct AccessUnavailableView: View {
    var body: some View {
        ZStack {
            AccessColors.petroleum.ignoresSafeArea()
            ScrollView {
                RadarNoticeCard(notice: .accessUnavailable)
                    .padding(24).frame(maxWidth: .infinity)
            }.defaultScrollAnchor(.center)
        }
    }
}

private enum AccessField { case email, password }
private enum AccessRequest { case email, google }

struct EmailAuthSheet: View {
    @ObservedObject var account: FirebaseAccount
    @EnvironmentObject private var feedback: RadarFeedback
    @Environment(\.colorScheme) private var scheme
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dynamicTypeSize) private var typeSize
    @FocusState private var focus: AccessField?
    @State private var step: AccessStep = .login
    @State private var email = ""
    @State private var password = ""
    @State private var revealing = false
    @State private var validateEmail = false
    @State private var validatePassword = false
    @State private var request: AccessRequest?

    private var colors: AccessColors { AccessColors(dark: scheme == .dark) }
    private var busy: Bool { account.busy || request != nil }
    private var address: String { email.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var needsPassword: Bool { step == .login || step == .register }

    private var emailError: String? {
        if address.isEmpty { return "Informe seu e-mail." }
        if address.range(of: #"^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$"#, options: .regularExpression) == nil {
            return "Confira o e-mail. Exemplo: nome@exemplo.com."
        }
        return nil
    }

    private var passwordError: String? {
        guard needsPassword else { return nil }
        if password.isEmpty { return "Informe sua senha." }
        if step == .register && password.count < 6 { return "Use pelo menos 6 caracteres." }
        return nil
    }

    var body: some View {
        GeometryReader { proxy in
            ScrollViewReader { scroll in
                ScrollView {
                    VStack(spacing: 0) {
                        AccessHeader(step: step, width: min(520, proxy.size.width))
                            .id("accessTop")
                        VStack(alignment: .leading, spacing: 0) {
                            form
                        }
                        .padding(.horizontal, 24).padding(.vertical, 28)
                        .frame(maxWidth: 520, alignment: .leading)
                        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                        .background(colors.surface, in: UnevenRoundedRectangle(topLeadingRadius: 32, topTrailingRadius: 32))
                    }
                    .frame(minHeight: proxy.size.height, alignment: .top)
                }
                .scrollDismissesKeyboard(.interactively)
                .scrollBounceBehavior(.basedOnSize)
                .onChange(of: step) { _, _ in
                    scroll.scrollTo("accessTop", anchor: .top)
                    UIAccessibility.post(notification: .screenChanged, argument: nil)
                }
            }
            .background {
                VStack(spacing: 0) { AccessColors.petroleum; colors.surface }
                    .ignoresSafeArea()
            }
        }
        .tint(colors.link)
        .foregroundStyle(colors.ink)
        .buttonStyle(.plain)
        .onChange(of: focus) { old, _ in
            if old == .email && !email.isEmpty { validateEmail = true }
            if old == .password && !password.isEmpty { validatePassword = true }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase != .active { revealing = false }
        }
        .onDisappear { password = ""; revealing = false }
    }

    @ViewBuilder private var form: some View {
        if step == .recover {
            Text("Informe o e-mail da sua conta para receber o link de redefinição.")
                .foregroundStyle(colors.muted).padding(.bottom, 24)
        }
        VStack(alignment: .leading, spacing: 8) {
            fieldTitle("E-mail")
            TextField("nome@exemplo.com", text: $email)
                .keyboardType(.emailAddress)
                .textContentType(step == .recover ? .emailAddress : .username)
                .accessibilityLabel("E-mail")
                .focused($focus, equals: .email)
                .submitLabel(needsPassword ? .next : .send)
                .onSubmit { if needsPassword { focus = .password } else { submit() } }
                .onChange(of: email) { _, _ in
                    feedback.dismissIfVisible(.missingEmail)
                    feedback.dismissIfVisible(.invalidEmail)
                }
                .modifier(AccessInput(icon: "envelope", focused: focus == .email,
                                      invalid: validateEmail && emailError != nil, colors: colors))
            if validateEmail, let emailError { issue(emailError) }
        }
        .disabled(busy)
        if needsPassword { passwordField.padding(.top, 16) }
        primaryButton.padding(.top, 24)
        if needsPassword && account.googleAvailable { googleButton }
        switchButton.padding(.top, 16)
    }

    private func fieldTitle(_ text: String) -> some View {
        Text(text).font(.subheadline.weight(.semibold)).accessibilityHidden(true)
    }

    private var passwordField: some View {
        VStack(alignment: .leading, spacing: 8) {
            let layout = typeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
                : AnyLayout(HStackLayout(spacing: 8))
            layout {
                fieldTitle("Senha")
                if step == .login {
                    if !typeSize.isAccessibilitySize { Spacer(minLength: 0) }
                    Button("Esqueci a senha") { changeStep(.recover) }
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(colors.link)
                        .padding(.vertical, 14).contentShape(Rectangle())
                        .padding(.vertical, -10)
                }
            }
            HStack(spacing: 0) {
                Group {
                    if revealing {
                        TextField("Digite sua senha", text: $password)
                    } else {
                        SecureField("Digite sua senha", text: $password)
                    }
                }
                .focused($focus, equals: .password)
                .textContentType(step == .register ? .newPassword : .password)
                .accessibilityLabel("Senha")
                .submitLabel(.go)
                .onSubmit(submit)
                .onChange(of: password) { _, _ in
                    feedback.dismissIfVisible(.missingPassword)
                    feedback.dismissIfVisible(.shortPassword)
                }
                Button {
                    let editing = focus == .password
                    revealing.toggle()
                    if editing { Task { @MainActor in focus = .password } }
                } label: {
                    Image(systemName: revealing ? "eye.slash" : "eye")
                        .foregroundStyle(colors.muted).frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel(revealing ? "Ocultar senha" : "Mostrar senha")
            }
            .modifier(AccessInput(icon: "lock", focused: focus == .password,
                                  invalid: validatePassword && passwordError != nil, colors: colors))
            if validatePassword, let passwordError {
                issue(passwordError)
            } else if step == .register {
                Text("Use pelo menos 6 caracteres.").font(.footnote).foregroundStyle(colors.muted)
            }
        }.disabled(busy)
    }

    private func issue(_ message: String) -> some View {
        Label(message, systemImage: "exclamationmark.circle")
            .font(.footnote.weight(.medium)).foregroundStyle(colors.error)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var primaryButton: some View {
        Button(action: submit) {
            HStack(spacing: 10) {
                if request == .email { ProgressView().tint(.white) }
                Text(request == .email ? workingTitle : step.action)
                if request != .email { Image(systemName: "arrow.right").accessibilityHidden(true) }
            }
            .font(.headline).foregroundStyle(.white)
            .padding(.horizontal, 14).padding(.vertical, 12)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(AccessColors.action, in: RoundedRectangle(cornerRadius: 16))
        }
        .disabled(busy).opacity(request == .google ? 0.55 : 1)
    }

    private var workingTitle: String {
        switch step {
        case .login: "Entrando…"
        case .register: "Criando conta…"
        case .recover: "Enviando…"
        }
    }

    private var googleButton: some View {
        VStack(spacing: 18) {
            HStack(spacing: 14) {
                Rectangle().fill(colors.line).frame(height: 1)
                Text("ou").font(.subheadline).foregroundStyle(colors.muted).fixedSize()
                Rectangle().fill(colors.line).frame(height: 1)
            }
            Button {
                guard !busy else { return }
                focus = nil
                password = ""
                revealing = false
                validatePassword = false
                feedback.clear()
                request = .google
                Task { await account.signIn(); request = nil }
            } label: {
                HStack(spacing: 12) {
                    if request == .google { ProgressView().tint(colors.link) }
                    else if let logo = Self.googleLogo {
                        Image(uiImage: logo).resizable().frame(width: 20, height: 20).accessibilityHidden(true)
                    }
                    Text(request == .google ? "Conectando…" : "Continuar com Google")
                        .font(.body.weight(.semibold))
                }
                .padding(.vertical, 12).padding(.horizontal, 14)
                .frame(maxWidth: .infinity, minHeight: 54)
                .contentShape(Rectangle())
                .overlay(RoundedRectangle(cornerRadius: 16).strokeBorder(colors.outline))
            }.disabled(busy).opacity(request == .email ? 0.55 : 1)
        }.padding(.top, 18)
    }

    // Use the artwork packaged by the Google Sign-In SDK when available.
    private static let googleLogo: UIImage? = {
        guard let url = Bundle.main.url(forResource: "GoogleSignIn_GoogleSignIn", withExtension: "bundle"),
              let bundle = Bundle(url: url) else { return nil }
        return UIImage(named: "google", in: bundle, compatibleWith: nil)
    }()

    private var switchButton: some View {
        Button { changeStep(step == .login ? .register : .login) } label: {
            Group {
                switch step {
                case .login: Text("Ainda não tem conta? \(Text("Criar conta").foregroundStyle(colors.link).bold())")
                case .register: Text("Já tem conta? \(Text("Entrar").foregroundStyle(colors.link).bold())")
                case .recover: Text("Voltar para o login").foregroundStyle(colors.link).bold()
                }
            }
            .font(.subheadline).foregroundStyle(colors.muted)
            .frame(maxWidth: .infinity, minHeight: 48)
            .contentShape(Rectangle())
        }.disabled(busy)
    }

    private func changeStep(_ next: AccessStep) {
        guard !busy else { return }
        feedback.clear()
        focus = nil
        revealing = false
        password = ""
        validatePassword = false
        validateEmail = false
        step = next
    }

    private func submit() {
        guard !busy else { return }
        validateEmail = true
        validatePassword = needsPassword
        if emailError != nil {
            focus = .email
            feedback.show(address.isEmpty ? .missingEmail : .invalidEmail)
            return
        }
        if passwordError != nil {
            focus = .password
            feedback.show(password.isEmpty ? .missingPassword : .shortPassword)
            return
        }
        focus = nil
        revealing = false
        feedback.clear()
        request = .email
        Task {
            switch step {
            case .login: await account.signIn(email: address, password: password)
            case .register: await account.register(email: address, password: password)
            case .recover:
                let sent = await account.resetPassword(email: address)
                if sent && account.state == .signedOut {
                    feedback.show(.resetSent, alternate: {
                        email = ""
                        changeStep(.recover)
                    }, action: { changeStep(.login) })
                }
            }
            request = nil
        }
    }
}

private struct AccessInput: ViewModifier {
    let icon: String
    let focused: Bool
    let invalid: Bool
    let colors: AccessColors

    func body(content: Content) -> some View {
        let shape = RoundedRectangle(cornerRadius: 15)
        HStack(spacing: 12) {
            Image(systemName: icon).font(.body).frame(width: 20)
                .foregroundStyle(focused ? colors.link : colors.muted).accessibilityHidden(true)
            content.textInputAutocapitalization(.never).autocorrectionDisabled().font(.body)
        }
        .padding(.leading, 16).padding(.trailing, 8).padding(.vertical, 6)
        .frame(maxWidth: .infinity, minHeight: 56)
        .background(colors.input, in: shape)
        .overlay(shape.strokeBorder(invalid ? colors.error : focused ? colors.link : colors.line,
                                   lineWidth: focused ? 2 : 1).allowsHitTesting(false))
    }
}

private struct AccessHeader: View {
    let step: AccessStep
    let width: CGFloat
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.verticalSizeClass) private var verticalSize
    @ScaledMetric(relativeTo: .largeTitle) private var titleSize: CGFloat = 36

    var body: some View {
        let compact = typeSize.isAccessibilitySize || verticalSize == .compact || width < 340
        VStack(alignment: .leading, spacing: 0) {
            AccessBrand()
            HStack(spacing: 0) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("\(step.title)\(Text(".").foregroundStyle(AccessColors.mint))")
                        .font(.system(size: titleSize, weight: .bold, design: .rounded))
                        .tracking(-1).accessibilityAddTraits(.isHeader)
                    if let subtitle = step.subtitle {
                        Text(subtitle).font(.subheadline).foregroundStyle(.white.opacity(0.9))
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                if !compact, let radar = UIImage(named: "onboarding_radar.png") {
                    let side = min(188, width * 0.46)
                    Image(uiImage: radar).resizable().scaledToFit()
                        .frame(width: side, height: side)
                        .frame(height: side - 16)
                        .accessibilityHidden(true)
                }
            }
            .padding(.trailing, compact ? 24 : 4)
            .padding(.vertical, compact ? 18 : 0)
        }
        .foregroundStyle(.white)
        .padding(.leading, 24).padding(.top, 8).padding(.bottom, 6)
        .frame(width: width, alignment: .leading)
        .frame(maxWidth: .infinity)
        .background(AccessColors.petroleum)
    }
}
#endif
