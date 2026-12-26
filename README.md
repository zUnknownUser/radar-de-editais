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

## Login e catálogo

Os dois aplicativos exigem uma sessão do Firebase para abrir o catálogo. O acesso por e-mail inclui cadastro e recuperação de senha. O botão do Google aparece quando o cliente OAuth está configurado. Sem a configuração necessária para iniciar a conta ou a API, o aplicativo informa a indisponibilidade. O catálogo e os favoritos usam somente editais publicados na API.

A primeira tela autenticada também aceita um concurso de interesse. A [busca em segundo plano](backend/SEARCH.md) usa um worker separado e pode mostrar documentos **não revisados** com PDF e trechos por página, fora do catálogo. O worker renova o último termo aceito de cada conta, mesmo com o aplicativo fechado. A cobertura é limitada. A versão atual do servidor requer migrações até a 020. Para habilitar o processamento local em banco isolado, consultar a configuração do worker antes de executar `npm run search-worker` em `backend/`. O acesso aos portais é optativo.

- iOS usa `RadarDeEditais/GoogleService-Info.plist`, o identificador de pacote registrado no Firebase e o esquema de retorno do Google em `Config/Info.plist`.
- Android usa `android/app/google-services.json` ou as propriedades Gradle definidas em `android/app/build.gradle.kts`. O cliente Web é necessário para a entrada com Google.
- Os arquivos de configuração locais ficam fora do Git. Não adicione credenciais de servidor aos apps.
- Por padrão, ambos usam `https://radar-de-editais-production.up.railway.app`. Para desenvolvimento e testes use um ambiente isolado. No iOS, defina `RADAR_API_URL` no esquema de Debug ou nas configurações de build. A variável do esquema tem precedência em Debug. No Android use `-PradarApiUrl=...`.
- Os clientes enviam o token de identidade em todas as leituras do catálogo. Confira a ordem de atualização dos clientes e da API em [backend/DEPLOY.md](backend/DEPLOY.md).

O [mapa do produto](MAPA.md) descreve a primeira abertura e o acesso por conta. A autenticação real, a sincronização entre aparelhos e as configurações de distribuição ainda precisam de validação. A publicação de editais exige revisão humana das fontes e páginas, conforme [backend/EDITORIAL.md](backend/EDITORIAL.md).

## Teste do executor de migracoes

O teste `backend/test/migrate.test.js` e opcional: sem `MIGRATION_TEST_ADMIN_URL` ele e ignorado. Em um servidor PostgreSQL dedicado e isolado de testes, a URL deve apontar para `127.0.0.1` e para o banco `postgres`, sem parametros, com um usuario que possa criar bancos. Nunca use dados de producao.

O teste cria um banco temporario com nome aleatorio a partir de `template0`, executa migracoes em concorrencia, verifica repeticao, divergencia de hash e rollback de falha e remove esse banco ao terminar. Uma interrupcao abrupta pode deixar o banco temporario para limpeza manual. Em `backend/`, configure a URL no ambiente e execute `node --test test/migrate.test.js`; nao registre credenciais no repositorio.

## Testes locais de clientes
- Android: com o SDK configurado em `ANDROID_HOME`, execute `(cd android && ./gradlew testDebugUnitTest --offline)`. O modo offline requer dependencias ja em cache; sao testes unitarios, nao testes de interface. O catálogo é testado com JSON sintético na JVM usando org.json apenas no teste; isso não valida a rede nem o parser do dispositivo.
- Swift: em macOS com Xcode selecionado, execute `sh Tests/run-swift-smokes.sh`. Ele compila e roda oito verificacoes autonomas de modelo, persistencia, conta, troca de sessao e retry de sincronizacao usando doubles, em arquivos temporarios.
Esses testes nao validam Firebase real, API implantada, interface em simulador/dispositivo ou acessibilidade. Os smokes de integracao que usam API requerem servidor de teste e dados isolados; nunca os aponte para producao.
