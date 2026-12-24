# Radar de Editais

Monorepo em desenvolvimento para acompanhar editais e organizar estudos. Nao e uma versao de producao.

## Estrutura

- `RadarDeEditais.xcodeproj` e `RadarDeEditais/`: app iOS em SwiftUI.
- `android/`: app Android em Kotlin e Compose.
- `backend/`: API Node/Fastify, migracoes PostgreSQL, ingestao, revisao editorial e monitoramento em construcao.
- `Tests/` e `backend/test/`: testes; `design/`: fontes visuais.

## Execucao local

- iOS: abra o projeto no Xcode e execute o esquema RadarDeEditais no Simulator.
- Android: abra `android/` no Android Studio ou execute `./gradlew assembleDebug` nessa pasta.
- Backend: em `backend/`, instale dependencias com `npm ci` e execute `npm test`. Testes de banco precisam de PostgreSQL isolado e `TEST_DATABASE_URL`.
- Migracoes: configure `DATABASE_URL` para um banco apropriado e execute `npm run migrate` em `backend/`. Nao aponte testes para dados de producao.

## Configuracao e limites

Configuracoes locais Firebase (`GoogleService-Info.plist` e `google-services.json`), arquivos de ambiente e credenciais nao sao versionados. Obtenha as configuracoes autorizadas separadamente para os apps.

Ainda faltam agendamento, fontes oficiais, revisao editorial de dados reais, integracao e validacao completas de autenticacao/sincronizacao, alertas, deploy, backup e testes finais. Um edital oficial foi simulado apenas em banco de teste com amostra parcial; nao foi publicado. Exemplos locais nao sao conteudo oficial.

Veja `MAPA.md` e `backend/EDITORIAL.md` para contexto e fluxo editorial. Publicacao de conteudo real exige conferencia humana da fonte e das paginas.

## Teste do executor de migracoes

O teste `backend/test/migrate.test.js` e opcional: sem `MIGRATION_TEST_ADMIN_URL` ele e ignorado. Em um servidor PostgreSQL dedicado e isolado de testes, a URL deve apontar para `127.0.0.1` e para o banco `postgres`, sem parametros, com um usuario que possa criar bancos. Nunca use dados de producao.

O teste cria um banco temporario com nome aleatorio a partir de `template0`, executa migracoes em concorrencia, verifica repeticao, divergencia de hash e rollback de falha e remove esse banco ao terminar. Uma interrupcao abrupta pode deixar o banco temporario para limpeza manual. Em `backend/`, configure a URL no ambiente e execute `node --test test/migrate.test.js`; nao registre credenciais no repositorio.

## Testes locais de clientes
- Android: com o SDK configurado em `ANDROID_HOME`, execute `(cd android && ./gradlew testDebugUnitTest --offline)`. O modo offline requer dependencias ja em cache; sao testes unitarios, nao testes de interface. O catálogo é testado com JSON sintético na JVM usando org.json apenas no teste; isso não valida a rede nem o parser do dispositivo.
- Swift: em macOS com Xcode selecionado, execute `sh Tests/run-swift-smokes.sh`. Ele compila e roda seis verificacoes autonomas de modelo, persistencia, conta, troca de sessao e retry de sincronizacao usando doubles, em arquivos temporarios.
Esses testes nao validam Firebase real, API implantada, interface em simulador/dispositivo ou acessibilidade. Os smokes de integracao que usam API requerem servidor de teste e dados isolados; nunca os aponte para producao.
