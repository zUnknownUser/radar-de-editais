# Radar de Editais - mapa do produto

Este mapa separa o que existe na prévia do que ainda precisa ser construído. A base visual da home está em revisão; os exemplos não são editais oficiais.

## Experiência móvel
- **Conta:** entrada e saída, sessão persistente e autenticação Google/Firebase em iOS e Android. Pendente de projeto Firebase, configuração dos clientes e validação de tokens no servidor; a prévia não faz login.
- **Home e catálogo:** busca por cargo/órgão/área, filtros, favoritos e acesso ao edital em foco. Prévia local nas duas plataformas; conteúdo real, estados de carregamento/erro e design refinado ainda pendentes.
- **Edital verticalizado:** disciplinas e tópicos, progresso e retorno ao estudo. A prévia marca tópicos localmente; hierarquia, proveniência e dados reais ainda dependem da ingestão e da API.
- **Favoritos e progresso:** operação local primeiro, sincronização quando houver conta e rede. A prévia persiste no dispositivo; sincronização, resolução de conflitos e estados offline ainda não existem.
- **Acessibilidade:** tamanhos dinâmicos, contraste, leitores de tela, alvos de toque e redução de movimento devem ser validados nos dois sistemas, inclusive em telas pequenas.

## Dados e serviços
- **Fontes:** registrar documento original, URL, versão, data de coleta e páginas. Nenhuma informação deve aparecer como oficial sem origem verificável.
- **Pipeline de PDF:** aquisição, extração, estruturação, validação humana e publicação como etapas separadas e idempotentes. Guardar erros e proveniência; não publicar extrações ou datas inferidas automaticamente sem validação.
- **Catálogo/API:** PostgreSQL com migrações e índices de busca; contratos versionados para pesquisa, detalhe, favoritos e progresso. Separar leitura pública de operações autenticadas e validar autorização no servidor.
- **Identidade:** Firebase autentica o cliente; backend verifica o token e associa dados ao usuário. Configuração e credenciais persistentes são uma etapa própria, ainda não criada.
- **Confiabilidade:** testes de contrato e integração, migrações reversíveis quando possível, observabilidade sem dados pessoais desnecessários, backups e política de retenção antes de operar em produção.

## Ordem de dependências
1. Consolidar direção visual e componentes móveis; validar home, busca, detalhe e estados em dispositivos.
2. Definir entidades e contratos de catálogo, fonte, seção, tópico, favorito e progresso; criar migrações e busca.
3. Implementar ingestão modular com rastreabilidade e revisão antes da publicação; conectar catálogo real à API.
4. Integrar autenticação Google/Firebase e validar sessão no backend; depois sincronizar favoritos e progresso local-first.
5. Testar ponta a ponta, acessibilidade, segurança, desempenho e recuperação de falhas antes de liberar dados reais.

## Etapas posteriores
Banco de questões, tutor por IA, provas/gabaritos e monetização ficam para depois da base gratuita útil de consulta e estudo. Qualquer resposta de IA ligada a edital deve indicar fonte e página e ser validada antes de publicação.

## Estado atual
Projetos SwiftUI/Xcode e Kotlin/Compose existem como protótipos. Android compilou e foi testado no emulador; iOS compilou para simulador e a home foi visualizada, mas a validação interativa mobile ainda é limitada. Busca, favoritos e progresso usam dados de exemplo e armazenamento local. Backend, fontes oficiais, autenticação, sincronização e cobrança ainda não existem. A home atual foi rejeitada visualmente e será refeita a partir de uma nova referência.
