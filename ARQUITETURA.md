# Arquitetura do Radar

Este repositório está em desenvolvimento. Build e testes locais não validam login Firebase, conteúdo publicado, integração ponta a ponta ou operação em produção.

## iOS
- `RadarDeEditais/App`: composição e entrada do aplicativo.
- `Features/Catalog`: interface, API e fluxos VIP de lista e detalhe. A View envia ações ao Interactor e renderiza o modelo do Presenter; o Interactor coordena requisições e descarta respostas obsoletas ou canceladas. O Presenter converte respostas em estado de apresentação. O host cria o cliente do catálogo após identificar a sessão Firebase e associa a obtenção do token àquela sessão.
- `Features/Account` e `Features/Onboarding`: responsabilidades existentes agrupadas por funcionalidade. Ainda não foram migradas integralmente para VIP.
- `Shared/Domain` e `Shared/UI`: tipos de domínio e elementos compartilhados. `Infrastructure/Sync`: persistência, API e sincronização.
- `archive/ios`: rascunhos e backups preservados fora do grupo sincronizado do Xcode.

## Android
- `android/app/src/main/java/com/example/radardeeditais`: arquivos agrupados em `account`, `catalog`, `home`, `model` e `sync`; `MainActivity` compõe a entrada.
- `CatalogListState` coordena busca, debounce, paginação, erro e geração; Compose observa seu estado. `CatalogDetailState` gerencia o detalhe e `RemoteRadar` abre o catálogo por UID após o login. Os diretórios organizam arquivos, mas o package Kotlin existente foi mantido e não impõe fronteiras de compilação.
- `android/archive`: rascunhos preservados.

## Backend
- `src/server.js` configura dependências; `src/app.js` compõe Fastify e registra rotas. `src/http` contém autenticação, schemas e adaptadores HTTP de catálogo, estado e revisão.
- `src/ingestion` reúne aquisição, arquivo, extração e ingestão; `src/editorial` reúne transições editoriais; `src/monitor` reúne worker, fontes, fila e revisão. `src/repository.js` acessa os dados; `migrations` define o esquema.
- `src/discovery` coleta retratos municipais e mantém tentativas, observações e triagem internas. Os adaptadores em `src/discovery/official` conferem os vínculos e a primeira página de PDFs de fontes específicas. O worker roda separado da API. A CLI de vínculo registra a associação conferida com um rascunho, sem publicar. Ver [descoberta](backend/DISCOVERY.md) e [edição](backend/EDITORIAL.md).
- Interfaces HTTP recebem repositório e verificador por injeção. Catálogo, favoritos e progresso exigem um token Firebase verificado de uma conta não anônima. O monitor e a revisão não equivalem a publicação automática de conteúdo.

## Busca por interesse

A tela Radar existente inicia a ação no iOS e no Android. O estado da busca nas fontes tem ciclo de vida separado da lista filtrada e do estudo. O último termo e o ID recuperável pertencem à conta autenticada. A API usa `src/http/search-routes.js` e `src/search/store.js`. O consumidor `src/search/worker.js` reutiliza os locks, a agenda, as evidências e a preparação da descoberta. As rotas de provisórios não concedem acesso à API interna ou a páginas brutas. Consulte [contrato, limites e execução](backend/SEARCH.md).

## Verificações locais
- iOS: `sh Tests/run-swift-smokes.sh` e build do scheme no Xcode para Simulator.
- Android: `./gradlew --offline testDebugUnitTest assembleDebug` em `android`, com SDK configurado.
- Backend: `node --test --test-concurrency=1 test/*.test.js` em `backend`, com banco de teste isolado configurado quando necessário. Consulte `backend/EDITORIAL.md` para CLIs.
- Ainda são necessários testes de UI e validação da integração real; os testes com doubles e banco sintético não substituem essa etapa.
