# Radar de Editais - mapa do produto

Este mapa separa o que existe na prévia do que ainda precisa ser construído. A base visual da home está em revisão; os exemplos não são editais oficiais.

## Experiência móvel
- **Conta:** existem componentes preliminares de conta para iOS e Android. Cadastro, login, recuperação e sessão ainda exigem validação ponta a ponta com Firebase de desenvolvimento e backend; testes simulados não comprovam autenticação real.
- **Home e catálogo:** busca por cargo/órgão/área, filtros, favoritos e acesso ao edital em foco. Prévia local nas duas plataformas; conteúdo real, estados de carregamento/erro e design refinado ainda pendentes.
- **Edital verticalizado:** disciplinas e tópicos, progresso e retorno ao estudo. A prévia marca tópicos localmente; hierarquia, proveniência e dados reais ainda dependem da ingestão e da API.
- **Favoritos e progresso:** persistência local e componentes preliminares de sincronização e conflitos existem nas duas plataformas. A integração real, comportamento offline, troca de sessão e recuperação precisam de validação em dispositivos.
- **Acessibilidade:** tamanhos dinâmicos, contraste, leitores de tela, alvos de toque e redução de movimento devem ser validados nos dois sistemas, inclusive em telas pequenas.

## Dados e serviços
- **Fontes:** registrar documento original, URL, versão, data de coleta e páginas. Nenhuma informação deve aparecer como oficial sem origem verificável.
- **Pipeline de PDF:** aquisição, extração, estruturação, validação humana e publicação como etapas separadas e idempotentes. Guardar erros e proveniência; não publicar extrações ou datas inferidas automaticamente sem validação.
- **Catálogo/API:** PostgreSQL com migrações e índices de busca; contratos versionados para pesquisa, detalhe, favoritos e progresso. Separar leitura pública de operações autenticadas e validar autorização no servidor.
- **Identidade:** o backend usa verificação de token Firebase na configuração prevista. A configuração operacional e o fluxo real cliente-servidor ainda devem ser validados; mocks não substituem esse teste.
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
iOS, Android e backend Node/PostgreSQL estão em desenvolvimento, não em produção. Há testes locais e componentes experimentais de ingestão, revisão e monitoramento; eles não comprovam operação real. O monitor não está implantado e não publica automaticamente. Faltam fontes autorizadas, conferência editorial, autenticação e sincronização reais, alertas, backup/restauração, acessibilidade e testes ponta a ponta. Veja `backend/EDITORIAL.md` para os limites do fluxo.
