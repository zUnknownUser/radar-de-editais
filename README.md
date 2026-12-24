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
