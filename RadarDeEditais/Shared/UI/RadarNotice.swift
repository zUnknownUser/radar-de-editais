// One catalog for authentication, study and synchronization. A button requires acknowledgement.
enum RadarNotice: String, CaseIterable {
    enum Tone { case success, info, warning, error }

    struct Copy {
        let tone: Tone
        let title: String
        let message: String
        let button: String?

        init(_ tone: Tone, _ title: String, _ message: String, _ button: String? = nil) {
            self.tone = tone
            self.title = title
            self.message = message
            self.button = button
        }
    }

    case accountCreated
    case signedIn
    case signedOut
    case signOutFailed
    case loginFailed
    case registerFailed
    case googleFailed
    case authNetwork
    case tooManyAttempts
    case weakPassword
    case resetFailed
    case resetSent
    case missingEmail
    case invalidEmail
    case missingPassword
    case shortPassword
    case favoriteSaved
    case favoriteRemoved
    case topicDone
    case topicReopened
    case conflictResolved
    case syncPending
    case syncRestored
    case syncComplete
    case syncAuth
    case syncFailed
    case syncUnavailable
    case syncStorageFailed
    case conflicts
    case catalogUpdated
    case detailRestored
    case catalogFailed
    case moreFailed
    case detailFailed
    case sourceFailed
    case localSaveFailed
    case localLoadFailed
    case accessUnavailable

    var copy: Copy {
        switch self {
        case .accountCreated:
            Copy(.success, "Conta criada", "Seu Radar está pronto para usar.")
        case .signedIn:
            Copy(.success, "Login realizado", "Você já pode consultar seus editais.")
        case .signedOut:
            Copy(.info, "Você saiu da conta", "Entre novamente quando quiser.")
        case .signOutFailed:
            Copy(.error, "Não foi possível sair", "Tente sair da conta novamente.", "Entendi")
        case .loginFailed:
            Copy(.error, "Não foi possível entrar", "Confira seu e-mail e sua senha e tente novamente.", "Entendi")
        case .registerFailed:
            Copy(.error, "Não foi possível criar a conta", "Confira os dados do cadastro e tente novamente.", "Entendi")
        case .googleFailed:
            Copy(.error, "Não foi possível entrar com o Google", "Escolha sua conta do Google e tente novamente.", "Entendi")
        case .authNetwork:
            Copy(.error, "Falha na conexão", "Verifique sua internet e tente novamente.", "Entendi")
        case .tooManyAttempts:
            Copy(.warning, "Muitas tentativas", "Aguarde alguns minutos antes de tentar novamente.", "Entendi")
        case .weakPassword:
            Copy(.warning, "Escolha uma senha mais forte", "Combine letras, números e símbolos e tente novamente.", "Entendi")
        case .resetFailed:
            Copy(.error, "Não foi possível enviar o link", "Confira o e-mail informado e tente novamente.", "Entendi")
        case .resetSent:
            Copy(.success, "Confira seu e-mail", "Se houver uma conta com esse endereço, você receberá um link para criar uma nova senha.", "Voltar para o login")
        case .missingEmail:
            Copy(.warning, "Informe seu e-mail", "Preencha o campo de e-mail para continuar.")
        case .invalidEmail:
            Copy(.warning, "Confira seu e-mail", "Digite o endereço completo, incluindo o @ e o domínio.")
        case .missingPassword:
            Copy(.warning, "Informe sua senha", "Preencha o campo de senha para continuar.")
        case .shortPassword:
            Copy(.warning, "Senha muito curta", "Use pelo menos 6 caracteres.")
        case .favoriteSaved:
            Copy(.success, "Edital salvo", "Em Buscar, toque em Salvos para ver seus favoritos.")
        case .favoriteRemoved:
            Copy(.info, "Edital removido dos favoritos", "Você ainda pode encontrá-lo na busca.")
        case .topicDone:
            Copy(.success, "Tópico concluído", "Seu progresso foi atualizado.")
        case .topicReopened:
            Copy(.info, "Tópico reaberto", "Você pode marcá-lo como concluído quando terminar de estudar.")
        case .conflictResolved:
            Copy(.success, "Conflito resolvido", "A versão escolhida foi salva neste aparelho.")
        case .syncPending:
            Copy(.warning, "Sincronização pendente", "Vamos tentar novamente em instantes.")
        case .syncRestored:
            Copy(.success, "Sincronização retomada", "O Radar voltou a sincronizar seus dados.")
        case .syncComplete:
            Copy(.success, "Tudo sincronizado", "Seus dados estão atualizados.")
        case .syncAuth:
            Copy(.warning, "Entre novamente", "Renove sua sessão para consultar editais e sincronizar os dados.")
        case .syncUnavailable:
            Copy(.warning, "Itens indisponíveis", "As alterações ficaram neste aparelho. Quando o edital voltar ao catálogo, toque em Sincronizar agora na conta.")
        case .syncStorageFailed:
            Copy(.error, "Falha ao gravar a sincronização", "Verifique o espaço disponível no aparelho e toque em Sincronizar agora na conta.", "Entendi")
        case .syncFailed:
            Copy(.warning, "Sincronização pendente", "Não foi possível sincronizar agora. Tente novamente em instantes.")
        case .conflicts:
            Copy(.warning, "Há alterações para revisar", "Abra a conta e escolha qual versão deseja manter.")
        case .catalogUpdated:
            Copy(.success, "Lista atualizada", "A consulta de editais foi concluída.")
        case .detailRestored:
            Copy(.success, "Edital carregado", "Os detalhes já estão disponíveis.")
        case .catalogFailed:
            Copy(.error, "Catálogo indisponível", "Verifique a conexão e tente carregar os editais novamente.")
        case .moreFailed:
            Copy(.error, "Não foi possível carregar mais editais", "Tente novamente no fim da lista.")
        case .detailFailed:
            Copy(.error, "Não foi possível abrir o edital", "Verifique a conexão e tente novamente.")
        case .sourceFailed:
            Copy(.error, "Não foi possível abrir o documento", "Tente abrir a fonte novamente mais tarde.", "Entendi")
        case .localSaveFailed:
            Copy(.error, "Não foi possível salvar", "A alteração não foi gravada no aparelho. Tente novamente.", "Entendi")
        case .localLoadFailed:
            Copy(.error, "Não foi possível ler seus dados", "Verifique o espaço disponível no aparelho e tente novamente.", "Entendi")
        case .accessUnavailable:
            Copy(.error, "Acesso indisponível", "Não foi possível iniciar o Radar. Verifique se há uma atualização disponível para o aplicativo.")
        }
    }
}
