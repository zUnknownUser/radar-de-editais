# Radar de Editais - mapa do produto

## Primeiro acesso e retorno

| Situação | Comportamento no iOS e no Android |
| --- | --- |
| Primeira abertura | Uma introdução mostra o radar, com vídeo ou imagem estática. “Começar” e “Pular” encerram a apresentação. No Android, o botão Voltar também a encerra. |
| Avanço automático | A introdução termina após 2,5 segundos com o app ativo. No iOS, VoiceOver ou Controle Assistivo suspendem o avanço. No Android, o avanço pausa quando o serviço de acessibilidade está ativo. Enviar o app para segundo plano não conclui a introdução. |
| Sem sessão | O login é obrigatório. O usuário pode entrar, criar uma conta ou solicitar um link de redefinição de senha. O acesso pelo Google depende da configuração local. |
| Conta nova | Após o cadastro por e-mail ou a criação de uma conta pelo Google, um guia de três etapas ensina a buscar editais, salvar favoritos e marcar tópicos estudados. |
| Navegação no guia | A pessoa pode deslizar entre etapas ou usar os botões. Não há avanço automático. “Pular” e “Explorar editais” abrem o Radar. No Android, Voltar retorna uma etapa ou encerra o guia na primeira tela. |
| Retorno | Restaurar a sessão ou entrar em uma conta existente abre o Radar sem repetir o guia, inclusive em outro aparelho. Sem sessão, o usuário volta ao login. |
| Saída ou troca de conta | O app fecha o catálogo da conta anterior. Favoritos e progresso ficam separados por usuário. O logout não repete a introdução. |

A abertura com o radar ocorre uma vez por instalação. O app registra essa preferência em `radar.intro.seen.v1` no iOS e em `radar_intro/seen_v1` no Android.

O guia depende do evento de criação da conta no Firebase. O cadastro por e-mail precisa ter sucesso e o login com Google precisa indicar `isNewUser`. O app mantém o guia em memória apenas para o usuário recém-criado. Encerrar o processo durante o guia também encerra a apresentação. Outra conta criada no mesmo aparelho recebe seu próprio guia.

## Experiência móvel

Os dois aplicativos usam petróleo no cabeçalho e menta nos destaques. As cores seguem a aparência do sistema. A abertura usa o fundo fixo do vídeo. A paleta fica em [AccessStyle.swift](RadarDeEditais/Features/Account/AccessStyle.swift) e [AccessTheme.kt](android/app/src/main/java/com/example/radardeeditais/account/AccessTheme.kt).

- **Radar** — O destaque mostra o último edital aberto na sessão. Antes da primeira escolha, prioriza o primeiro salvo disponível e depois o primeiro edital do catálogo. O mostrador exibe a porcentagem de tópicos estudados. Com fontes maiores, a porcentagem aparece em texto. A lista mostra até quatro outros salvos ou editais para explorar. “Ver todos” abre a busca com o filtro correspondente.
- **Buscar** — A pesquisa mantém o termo, as seleções e a aba “Todos” ou “Salvos” enquanto a pessoa navega. Cada filtro ativo pode ser removido diretamente no cabeçalho. “Ver todos” no Radar abre uma nova busca sem termo ou filtros avançados.
- **Edital** — A pessoa pode abrir o documento, consultar a fonte e as páginas e marcar tópicos por disciplina. “Voltar” retorna à aba de origem. Depois de abrir um edital, a aba Buscar oferece o atalho “Retomar estudo”.
- **Conta** — O avatar no alto do Radar abre o painel com identidade, estado da sincronização, resolução de conflitos e saída da conta.
- **Navegação** — No iOS a barra nativa pode recolher durante a rolagem. No Android uma curva acompanha o ícone ativo elevado. As duas barras têm as mesmas três abas.
- **Validação** — Conferir a restauração de sessão, o login por Google e e-mail, a redefinição de senha, o uso offline e a resolução de conflitos em aparelhos de teste. Verificar também telas pequenas, fontes ampliadas, leitores de tela e redução de movimento.

## Filtros da busca

“Filtros” abre uma tela inteira. “Limpar” altera a seleção em edição. Fechar a tela descarta essas alterações. O botão no rodapé aplica a seleção sem apagar o termo digitado. O número do botão “Filtros” na busca representa categorias ativas.

- Banca, UF e área oferecem listas pesquisáveis de valores publicados. É possível selecionar até cinco bancas, cinco áreas e várias UFs. “Nacional” indica um edital cadastrado com abrangência nacional. O app não deduz a UF pelo nome do órgão.
- A busca combina alternativas dentro de cada categoria. Selecionar SP e RJ junto com Saúde inclui editais de Saúde de qualquer um desses dois estados.
- Status se refere à inscrição. O período usa datas inclusivas pelo horário de Brasília. “Em breve” exige início futuro e “Encerradas” exige término passado. “Abertas” exige as duas datas confirmadas. Nos demais casos, o status é “Sem informação”.
- O prazo considera a data final de inscrição, de hoje até o limite escolhido (hoje, 7, 15 ou 30 dias). Selecionar “Encerradas” desmarca e bloqueia o prazo.
- Em “Todos”, o botão mostra a contagem do catálogo completo para a combinação de texto e filtros. Se a contagem falhar, ainda é possível aplicar. “Salvos” consulta os IDs da conta em lotes de até 100 e aplica o mesmo termo e os mesmos filtros. Não depende da página aberta em “Todos”.
- A busca aceita palavras sem acento e prefixos. A seleção “Hoje” e os demais prazos se atualizam na mudança do dia de Brasília, inclusive ao voltar para o app. Reaplicar a seleção também atualiza os resultados.

A API filtra antes da paginação. As [migrações 008 e 009 e as rotas de catálogo](backend/DEPLOY.md) precisam estar disponíveis antes dos novos clientes. Consulte o [fluxo editorial](backend/EDITORIAL.md) para registrar dados verificados dos editais antigos.

## Avisos no iOS e no Android

- Um aviso breve no topo confirma a entrada, a saída, as edições, a paginação e as novas tentativas. Pode ser fechado pelo botão “Fechar aviso”. Editar vários tópicos em sequência atualiza o aviso sem acumular uma fila.
- O alerta central fica aberto até a pessoa responder. Aparece na recuperação de senha, nas falhas de autenticação, na abertura da fonte e em erros de armazenamento. Erros de preenchimento mantêm a indicação junto ao campo.
- Favoritos e tópicos respondem ao toque imediatamente. O aviso de sucesso depende da gravação local. Se ela falhar, o app restaura o estado salvo. Sincronização pendente, recuperação da conexão, sessão expirada e conflitos têm avisos próprios. A restauração da sessão e as repetições automáticas da mesma falha ficam silenciosas.
- As mensagens ficam em [RadarNotice no iOS](RadarDeEditais/Shared/UI/RadarNotice.swift) e [RadarNotice no Android](android/app/src/main/java/com/example/radardeeditais/feedback/RadarNotice.kt). O componente `RadarFeedbackHost` controla a apresentação em cada plataforma. Uma troca de conta descarta os avisos anteriores.

## Dados e serviços
- **Fontes:** registrar documento original, URL, versão, data de coleta e páginas. Nenhuma informação deve aparecer como oficial sem origem verificável.
- **Pipeline de PDF:** aquisição, extração, estruturação, validação humana e publicação como etapas separadas e idempotentes. Guardar erros e proveniência; não publicar extrações ou datas inferidas automaticamente sem validação.
- **Catálogo/API:** PostgreSQL com migrações e índices de busca; contratos versionados para pesquisa, detalhe, favoritos e progresso. Validar o token no servidor para ler o catálogo e acessar o estado da conta.
- **Identidade:** o backend usa verificação de token Firebase na configuração prevista. A configuração operacional e o fluxo real cliente-servidor ainda devem ser validados; mocks não substituem esse teste.
- **Confiabilidade:** testes de contrato e integração, migrações reversíveis quando possível, observabilidade sem dados pessoais desnecessários, backups e política de retenção antes de operar em produção.

## Sincronização e recuperação

- Se um edital sair do ar, o app guarda a alteração local e continua enviando as demais. Uma edição nova, uma sincronização manual ou uma sessão nova permitem tentar de novo.
- Quando o valor local coincide com o da conta, o app resolve o conflito e adota a versão do servidor. Novas edições guardam o título localmente para que seja possível identificar o item em outra tela.
- A API valida os tipos recebidos antes da gravação. Uma indisponibilidade temporária do verificador gera HTTP 503. O app renova o token uma vez após HTTP 401.
- A continuação de uma página só existe quando há mais registros. O catálogo e o progresso aceitam a próxima página depois da posição 10.000.

## Pontos de correção antes de publicar

1. **Versão do PDF.** Uma URL pode passar a servir outro documento após a revisão. Os apps mostram as páginas e a identificação da versão revisada, mas abrem a URL atual. Sinalizar divergências de versão e oferecer a cópia revisada quando disponível.
2. **Distribuição.** Confirmar os identificadores registrados no Firebase, os esquemas de retorno do Google e as assinaturas dos dois aplicativos antes de gerar pacotes de distribuição. O pacote Android ainda usa o prefixo `com.example` e o identificador iOS usa `devplaceholder`. A alteração exige atualizar os respectivos registros de autenticação.

## Etapas posteriores
Banco de questões, tutor por IA, provas/gabaritos e monetização ficam para depois da base gratuita útil de consulta e estudo. Qualquer resposta de IA ligada a edital deve indicar fonte e página e ser validada antes de publicação.

## Estado atual
Os aplicativos estão em desenvolvimento. A API está no ambiente de produção do Railway. A rota `/health` verifica o processo, e `/ready` verifica o banco e os componentes da busca. A publicação dos editais exige revisão editorial. O monitor não está implantado e não publica automaticamente. Faltam fontes autorizadas, conferência editorial, validação de autenticação e sincronização reais, alertas, backup/restauração, acessibilidade e testes ponta a ponta. Veja `backend/EDITORIAL.md` para os limites do fluxo.
