# Descoberta experimental de editais

**Protótipo local, desligado por padrão.** O cadastro local tem três fontes municipais, uma página de concurso federal e três portais universitários. Cada worker de descoberta consulta uma fonte. O worker de busca pode reutilizá-las por host. Um achado entra na fila interna. Somente o fluxo editorial, com conferência humana, pode colocar um edital no catálogo. Não há implantação, supervisor, notificações nem cobertura nacional medida.

## Integração com o aplicativo

A [busca por interesse](SEARCH.md) tem rotas autenticadas próprias e entrega privada de documentos não revisados. As migrações 017–020 acrescentam preparação, histórico de reobservação, fila, resultados transitórios, último interesse por usuário e espera progressiva da renovação. O servidor atual exige as 20 migrações. O preflight das rotas internas inclui a 017. A validação da 016 descrita abaixo é histórica. A lista de fontes internas é mais ampla que a de documentos elegíveis no app.

## Escopo das fontes

| ID | Território da fonte | Consulta | Interpretação |
| --- | --- | --- | --- |
| `olimpia-sp` (padrão) | Olímpia/SP | JSON de dados abertos da prefeitura | Os nomes de datas do JSON já divergiram dos rótulos na página. Conferir no documento. |
| `iguape-sp` | Iguape/SP | Ano anterior, atual e seguinte em UTC, em série com pausa mínima de 10 s | O ano identifica uma consulta. Não determina o ano do edital, a atualidade ou a identidade do concurso. |
| `receita-federal-2026` | Federal, ciclo específico | [Concurso da Receita Federal de 2026](https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/concursos-publicos/concurso-publico-2026) | Procura um comunicado de abertura da carreira tributária e aduaneira e confere o anexo. Não pesquisa todo o gov.br nem outros ciclos. |
| `ufopa-pa` | Instituição no Pará | [Concursos da Universidade Federal do Oeste do Pará](https://concursos.ufopa.edu.br/concursos/) | Verifica a abertura em cartões compatíveis do portal. Sem cobertura geral do Pará. |
| `ufsm-rs` | Instituição no Rio Grande do Sul | [Notícias da PROGEP da UFSM](https://www.ufsm.br/pro-reitorias/progep/category/noticias) | Primeira página, concursos para docentes do magistério superior. |
| `ufc-ce` | Instituição no Ceará | [Categoria de substitutos e visitantes da UFC](https://progep.ufc.br/pt/category/editais/editais-de-selecao-para-professor-substituto-e-visitante/) | Primeira página, apenas seleções de professor visitante em Fortaleza no modelo conferido. |
| `jaguariaiva-pr` | Jaguariaíva/PR | [Concursos e processos seletivos](https://jaguariaiva.pr.gov.br/concursos/) | Última seção anual PSS, apenas aberturas com vínculo ao PDF no mesmo domínio. |

Os endereços HTTPS estão fixados em `src/discovery/endpoints.js` e `src/discovery/official/urls.js`. Em Olímpia e Iguape, os lotes anteriores tiveram 49 e 9 retratos distintos, respectivamente. Esses números são históricos. Nenhum link contido no JSON é seguido. Situação, título, data de coleta ou presença no portal não comprovam inscrições abertas.

Para acrescentar uma fonte, conferir quem publica, termos de uso, robots por host e agente, licença, limites, paginação, janelas temporais, anexos e dados pessoais. Reunir casos reais de abertura, retificação, resultado e resposta vazia antes de autorizar um adaptador. Usar um ID estável, território explícito, lock próprio e URL aprovada. Se duas fontes compartilharem um host, coordenar o limite agregado antes de habilitá-las. Não atribuir histórico antigo a um provedor diferente.

## Descoberta de PDFs oficiais

A implementação em `src/discovery/official/` reconhece modelos de página específicos de cada órgão. Lê os links publicados e verifica a cadeia no mesmo host. Não tenta adivinhar a URL pelo número do edital. Não faz pesquisa aberta na web. Não acessa formulários, inscrições, listas de aprovados ou links de atos posteriores.

* **Receita Federal.** Confere o título da página, a seção de comunicados, a manchete, a data de publicação, o [comunicado](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/comunicado-receita-federal-publica-edital-de-concurso-para-a-carreira-tributaria-e-aduaneira), o [visualizador](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/comunicado-receita-federal-publica-edital-de-concurso-para-a-carreira-tributaria-e-aduaneira/edital.pdf/view) e o link real de download. A primeira página do Diário Oficial contém outros atos. Para aceitar o anexo exige o cabeçalho da subsecretaria, número e ano concordantes, ato de abertura e coincidência de vagas de auditor e analista entre o comunicado e o PDF. A contratação da banca não é abertura.
* **UFOPA.** Verifica a contagem dos cartões e o vínculo entre cada título e o grupo “Edital de abertura”. Confere número, ano, data de emissão quando consta no rótulo, data de publicação e modalidade na primeira página. Exige concordância do cargo entre título, capa e cláusula de abertura. Reconhece combinações de cargos e especialidades de vocabulário controlado, mantendo a identidade dos dois modelos docentes antigos. Distingue seleção temporária de concurso público. Os cargos adicionais foram testados com exemplos sintéticos. Se houver outra publicação em destaque, guarda seu horário para alertar o revisor. Uma retificação pode mudar as condições do edital inicial. O coletor não incorpora automaticamente a versão retificada. O recibo do índice distingue `listed_cards` e `supported_cards`. Títulos fora desses modelos ficam fora da seleção. Nenhum cartão compatível, paginação não suportada, mudança estrutural detectada ou vínculo divergente causam falha do lote.
* **UFSM.** O índice de notícias fornece a notícia de abertura. Data, número de vagas, número do edital e URL literal do detalhe têm de concordar. A notícia pode imprimir o endereço sem hiperlink. No quadro de arquivos, segue só o PDF de abertura publicado no Diário Oficial, servido pela própria universidade. Confere o dia da edição da seção 3, número e ano, cláusula da reitoria, cargo e total de vagas na primeira página. Ignora atos alheios antes desse cabeçalho. Áreas vêm de expressões controladas no quadro de vagas. Sinaliza entradas posteriores à notícia. Se detectar retificação, cancelamento ou suspensão na tabela, não oferece o original como resultado desse ciclo.
* **UFC.** Compara a categoria, data publicada, modalidade, número e ano do cartão, detalhe, nome do arquivo e capa. A cláusula e o campus têm de corresponder à seleção. Não segue perfis de candidatos. Não usa a data do processo como emissão. Só cita a primeira linha de coordenação e setor de estudo quando a expressão combinada foi verificada. Essa área não representa as matérias da prova.
* **Escopo das duas páginas recentes.** O recibo do índice informa `index_first_page_only`, cartões listados e aceitos para conferência. Um item rejeitado por divergência semântica da capa ou ato conflitante pode coexistir com outros válidos e torna a busca parcial. Nenhum candidato utilizável, quebra de formato, erro de rede ou de limites falha de forma conservadora nessa fonte. A leitura exige os recibos do mesmo ciclo, em ordem, com vínculo do PDF ao detalhe e à notícia quando aplicável. Não há varredura de todas as páginas, de concursos antigos que saíram dos índices ou de todos os atos posteriores.
* **Jaguariaíva.** O adaptador exige uma única abertura por categoria sem outros atos associados no índice observado. Verifica organização, edição, data do portal, links do detalhe e do PDF, cláusula de contratação temporária e funções reconhecidas na capa. As páginas adicionais precisam repetir o número do processo, edital e paginação. Uma retificação ou outro cartão na mesma categoria impede a entrega do original. O [robots municipal](https://jaguariaiva.pr.gov.br/robots.txt) permitiu os caminhos consultados em 26/12/2026. Não foi confirmada licença geral de retenção ou regra específica de automação. Revalidar antes de operação contínua. O [relato do ensaio](SEARCH.md) separa fontes cadastradas de consultas reais.
* **Belo Horizonte.** Fora do cadastro e das métricas até autorização aplicável. A [política da PBH](https://prefeitura.pbh.gov.br/politica-de-privacidade) exige consentimento formal prévio para uso comercial. A inspeção local não habilitou coleta.
* **Limites de acesso.** Antes de cada lote o worker consulta `/robots.txt` e avalia cada caminho para `RadarDeEditais`. Regras inválidas, recusa, redirects, falha de rede e erro de servidor interrompem a coleta. A única exceção é a resposta 404 para [robots da UFOPA](https://concursos.ufopa.edu.br/robots.txt), tratada como ausência do arquivo conforme [RFC 9309, seção 2.3.1.3](https://www.rfc-editor.org/rfc/rfc9309.html#section-2.3.1.3). A ausência não concede licença. O [robots do gov.br](https://www.gov.br/robots.txt) observado permitia os caminhos usados. A leitura dos [termos do gov.br](https://www.gov.br/pt-br/termos-de-uso) e das páginas públicas não estabelece permissão irrestrita para replicação. Os [robots da UFSM](https://www.ufsm.br/robots.txt) e [da UFC](https://progep.ufc.br/robots.txt) permitiram os caminhos consultados em 26/12/2026. O caminho de PDF da UFSM é `/app/uploads/sites/341/`. A regra contra `/wp-content` desse host segue respeitada. Não foi confirmada uma política específica de automação da UFOPA, da PROGEP da UFSM ou da PROGEP da UFC. Revalidar as condições por host antes de operar continuamente ou reter originais.
* **Volume e tempo.** Requisições em série com pausa mínima de 10 s ou `Crawl-delay` maior. Prazo de 30 s por requisição e 15 minutos por lote, até 64 MiB de corpos aceitos. Tipos estritos de resposta, até 512 KiB de texto para robots, 2 MiB de HTML, 20 MiB por PDF. Nenhum resultado parcial é confirmado ao atingir um limite. Os PDFs precisam de MIME, assinatura de formato, marcador de fim e texto extraível. O leitor de página 1 roda em subprocesso Node 26 com permissões restritas, sem credenciais herdadas, até 15 s, heap antigo de 128 MiB e 100 mil unidades UTF-16. Isso não limita toda a memória nativa. Para produção falta isolamento pelo sistema operacional. PDF digitalizado sem texto, anexos em outros hosts, HTML dinâmico ou outro formato de cabeçalho podem impedir a descoberta.
* **Evidência.** A tentativa bem-sucedida registra caminho, tipo, status, tamanho e SHA-256 por resposta. Para o 404 guarda somente endereço, tipo e status. O retrato inclui o SHA-256 e tamanho do PDF, número, modalidade, datas de emissão e publicação quando observadas e referência à página. O corpo do HTML e o texto bruto da capa não entram no banco. Mudanças no HTML periférico não geram novo candidato. Outra sequência de bytes no mesmo endereço ou um novo ato destacado gera outro retrato pendente. A conferência não valida assinatura digital ou integridade jurídica do edital.
* **Cópia opcional.** Sem `DISCOVERY_PDF_ARCHIVE` o coletor descarta os bytes ao fim do processamento. Se a guarda tiver sido autorizada, informar ao worker um diretório absoluto já existente, privado, fora da área pública e controlado pelo operador. Após verificar todo o lote, salva os originais por SHA-256 usando o arquivo da ingestão. Não sobrescreve cópias divergentes. Banco e arquivos não são atômicos entre si. Falhas podem deixar arquivos órfãos. Validar permissões, retenção, capacidade e conferência humana antes da ingestão.

## Execução e banco

A partir de `backend/`, aplicar as migrações em ordem com `npm run migrate` apenas no banco de destino autorizado. Interromper os binários antigos antes da atualização. A migração 014 requer 013, a 015 depende das tabelas de triagem e editoriais e a 016 é necessária para o catálogo e as CLIs editoriais mesmo com a revisão de descoberta desligada. As migrações 010–013 foram preservadas.

* `node src/discovery/worker.js` exige `DATABASE_URL` e aceita `DISCOVERY_SOURCE`. Um processo por fonte, separado da API. Pode iniciar a coleta imediatamente se não houver estado. Só executar com a política do host conferida e janela autorizada. Nos dois adaptadores municipais a conferência de robots ainda é manual. Nunca trocar de banco para contornar uma janela.
* A sessão PostgreSQL deve ser dedicada e permanecer a mesma até liberar o advisory lock. Não usar pooler em modo transação. O worker valida a leitura das tabelas de coleta antes do primeiro acesso ao portal. O preflight não comprova escrita, privilégios de sequência, índices ou capacidade.
* A rede aceita apenas os caminhos registrados, porta HTTPS padrão, TLS verificado, DNS IPv4 público com endereço fixado e sem reuso de conexão. Não segue redirects. Os dois adaptadores municipais exigem resposta 200, sem compressão, UTF-8 válida, completa e de até 2 MiB. O prazo total de 30 s por requisição inclui DNS. Até 5.000 linhas por resposta, 100 campos escalares por registro e 32.768 unidades UTF-16 por valor textual. Dados incompatíveis rejeitam o lote inteiro. Não há truncamento silencioso.
* `SIGINT` e `SIGTERM` cancelam esperas e coleta em andamento. Uma transação final já iniciada pode concluir. Perda da sessão cancela as próximas consultas. Erros de banco encerram o processo, que requer nova execução com o mesmo estado persistente.

## Reserva e recuperação

O lock é por fonte e permanece durante a espera. A 014 mantém `last_attempt_at` como o instante **do último resultado gravado**, inclusive nos dados antigos. Agora pode ser nulo durante a primeira tentativa ou após uma interrupção sem resultado anterior. `last_success_at`, `last_error_code` e `consecutive_failures` também descrevem somente resultados. Para linhas antigas, a migração calcula `next_attempt_at` com o intervalo anterior e deixa `latest_attempt` nulo. Não cria inícios, evidências nem horários retroativos.

| Estado da última tentativa | Evidência persistida | Próxima oportunidade de coleta |
| --- | --- | --- |
| `started` | Reserva confirmada antes do fetch, com `started_at`. Não prova requisição enviada nem processo vivo. | 24 h após o início |
| `interrupted` | Cancelamento ou reserva ainda sem resultado quando outra sessão adquiriu o lock. `interruption_detected_at` indica detecção. `finished_at` fica nulo. | Mantém a reserva de 24 h desde o início, mesmo se a queda antecedeu o envio |
| `failed` | Erro de transporte ou validação com código sanitizado. Mantém o último sucesso e incrementa as falhas até 100. | 1 h para municípios e 24 h para os dois coletores de PDF, ou mais se indicado por `Retry-After` |
| `succeeded` | Lote completo com retratos, observações, metadados das respostas e resultado na mesma transação. Zera falhas. | 24 h após o resultado |

Sem commit da reserva não há fetch. Não há transação aberta durante a rede. O resultado só pode concluir o ID ainda iniciado daquela fonte. Se o commit for incerto, o processo para sem inventar uma falha. No reinício, o banco distingue resultado persistido de tentativa inconclusiva. A agenda usa o relógio do banco e reavalia esperas longas ao menos a cada 24 h. A resposta 429 recebe o código `DISCOVERY_RATE_LIMIT`. A espera considera segundos decimais ou data HTTP canônica em GMT. Uma duração numérica excessiva suspende a agenda com `infinity` até avaliação operacional. Um relógio incorreto, perda do banco ou dois bancos independentes podem invalidar o intervalo.

O SHA-256 do conteúdo canônico identifica uma versão por fonte. Alterações geram outro candidato pendente, sem transferir a revisão. Repetições preservam a primeira observação e a triagem. Em Iguape, a 013 mantém a primeira e a última observação por ano de consulta. A 014 também registra o ID da última tentativa bem-sucedida que viu o retrato e cada observação. O histórico de tentativas guarda a URL, SHA-256 dos bytes da resposta, tamanho e contagem de retratos distintos por consulta concluída, inclusive a sentinela vazia de Iguape. O lote deduplica os anos entre si. O corpo integral da resposta não é arquivado. Hash de resposta, fingerprint do retrato e hash do PDF têm significados diferentes.

## API interna e triagem

`DISCOVERY_REVIEW_ENABLED=1` habilita leitura e triagem somente após o preflight de coleta, eventos e vínculos da 015. Ausência ou `0` mantém as rotas fora do servidor, demais valores falham. As rotas abaixo têm prefixo `/v1/internal/discovery`, exigem token verificado, UID válido e claim booleana própria `radar_monitor_reviewer: true`. Não conceder claims automaticamente. Respostas usam `no-store`.

| Rota | Semântica |
| --- | --- |
| `GET /sources` | IDs configurados. |
| `GET /coverage` | Uma leitura consistente das fontes e territórios cadastrados, sem parâmetros. |
| `GET /status` | Resultado anterior, próxima janela, última tentativa e contagens por triagem na mesma leitura. Sem histórico, `status` é nulo. |
| `GET /candidates` | Fila por `state=pending\|reviewed\|dismissed`, padrão pendente. Até 50 por página e `nextCursor` até o fim. |
| `GET /candidates/:fingerprint` | Retrato bruto, classificação, observações, `last_collection` com respostas nas quais o candidato apareceu naquele lote, `latest_review_event_id` e `latest_editorial_link` histórico. Dados anteriores podem não ter vínculo ou observações. |
| `POST /candidates/:fingerprint/triage` | Corpo com `requestId`, `from`, `to` e `reason`. Ator derivado do UID. Transições de pendente para revisado ou descartado e reabertura para pendente. Replay idempotente, conflito de estado ou chave retorna 409. |

Usar `?source=jaguariaiva-pr`, `?source=ufsm-rs`, `?source=ufc-ce`, `?source=receita-federal-2026`, `?source=ufopa-pa`, `?source=iguape-sp` ou `?source=olimpia-sp` em status, lista, detalhe e triagem. O cursor pertence à fonte e ao estado. Enviar o valor opaco codificado na URL. Nos municípios a ordenação decrescente por `first_seen_at` e fingerprint usa o índice 012 e preserva microssegundos. Nas duas fontes de PDF a fila prioriza concurso público antes da seleção temporária e depois publicação mais recente, usando os mesmos desempates. A ordenação acontece antes de paginar. Não há teto de dez resultados. A fila pode mudar entre páginas. Reiniciar a leitura para ver recém-descobertos. Exibir conteúdo externo como texto, nunca HTML ativo. Não registrar dados pessoais no motivo.

Nos municípios, `classification` contém versão, tipo e sinais com nome do campo e código. `opening_hint` exige sinais de abertura e de concurso público ou processo seletivo no título. `follow_up` indica ato posterior, `negative` indícios de ausência ou demonstração, `other` outra modalidade e `uncertain` evidência insuficiente ou conflitante. São heurísticas para priorizar conferência humana. Não inferem inscrições, importância, identidade ou data. Não descartam linhas, não alteram o payload nem o fingerprint.

Nas fontes documentais, a lista e o detalhe mostram `document` com URL, SHA-256, tamanho, número, modalidade, datas e página de evidência. A classificação versão 2 usa `opening_hint` para o vínculo conferido e sinaliza `check_later_act` se existe publicação posterior destacada. Se o retrato ou os recibos não conferem, devolve `document: null` e `uncertain`. O detalhe restringe os recibos ao caminho do próprio PDF. O histórico de um documento não prova que ainda está disponível ou vigente. O payload é material de revisão, não uma instrução para buscar links.

A CLI de leitura usa `DATABASE_URL`. `DISCOVERY_SOURCE` seleciona a fonte, exceto no agregado global.

```sh
node src/discovery/discovery-cli.js coverage
node src/discovery/discovery-cli.js status
node src/discovery/discovery-cli.js list pending
node src/discovery/discovery-cli.js inspect FINGERPRINT
```

Para continuar uma página, usar `list ESTADO CURSOR`. A CLI é privilegiada e sua saída pode conter conteúdo sensível.

## Medição e entrega

`coverage` usa o instante do banco, escopo `registered_sources` e janela inclusiva de 24 h. Os sete recortes atuais são três municipais, um federal e três institucionais. O agrupamento usa `scope`, UF e município. `registered_municipalities` e `municipalities_with_successful_collection_in_window` contam só municípios, cada um uma vez, mesmo com várias fontes. Um sucesso pode ser um lote vazio. `distinct_pdf_hashes` conta hashes históricos distintos por fonte documental com URL e hash observados juntos na resposta 200 da tentativa que viu o retrato. Não equivale a total de concursos, inscrições ou vagas. As contagens históricas por estado são strings decimais. `observed_queries` conta aparições por ano, que podem se sobrepor. Não somar esses anos para medir concursos únicos. O território é o do provedor cadastrado. A região das vagas pode ser outra. Mesmo dois sucessos em duas fontes não medem a fração do Brasil coberta.

O próximo passo para medir cobertura nacional é um inventário com denominador territorial versionado, identificadores municipais estáveis, âmbito estadual/federal, fontes elegíveis, lacunas e validação contra amostras editoriais. Medir separadamente recência da coleta, taxa de falhas, atrasos, duplicatas e publicações verificadas. Faltam dados e critérios para classificar “principais” ou calcular média de aprovação por banca.

Consulte [EDITORIAL.md](EDITORIAL.md) para registrar uma associação manual e histórica entre o achado triado e um rascunho com PDF conferido. O monitor continua restrito a URLs previamente aprovadas. O catálogo autenticado só entrega itens publicados. `GET /v1/opportunities?order=upcoming` prioriza as próximas datas editoriais e mantém as demais linhas pagináveis. O detalhe expõe o link original e, quando conferidos, cargo, salário, data de prova e matérias. Não serve o binário arquivado nem extrai esses fatos automaticamente.

## Testes e condições antes de operar

Com Node 26, dependências disponíveis e `TEST_DATABASE_URL` apontando exclusivamente para PostgreSQL descartável, sem dados reais, executar em `backend/`. A primeira linha aplica as migrações somente nessa base. Os testes de descoberta usam fetch falso e identidade simulada.

```sh
DATABASE_URL="${TEST_DATABASE_URL:?defina um banco de teste isolado}" npm run migrate
node --test --test-concurrency=1 test/discovery-*.test.js test/editorial-summary*.test.js
npm test
```

O defeito anterior foi reproduzido antes da correção. Ao perder a sessão durante o fetch falso não restava linha de estado e a segunda execução consultava imediatamente. Os testes em `test/discovery-attempts-db.test.js` encerram subprocessos antes do commit da reserva, antes, durante e após o fetch e nos dois lados do commit final. Conferem o reinício, ausência de nova requisição na janela, rollback, exclusão mútua e preservação do último resultado. A entrada real do processo foi testada com DNS e HTTPS bloqueados, sem a 014 e em espera com SIGTERM. O ensaio em `test/discovery-handoff-db.test.js` usa PDF sintético, Fastify e CLI local.

### UFSM e UFC em 26/12/2026

Com HTTPS e validação normal de TLS, os índices tinham 20 notícias na UFSM e cinco cartões na UFC. Foram conferidos os seguintes vínculos, sem consultar serviços de inscrição, listas nominais ou o host da Imprensa Nacional.

| Portal e página de origem | Publicação no portal | Documento observado | Evidência na página 1 |
| --- | --- | --- | --- |
| [UFSM 282/2026](https://www.ufsm.br/pro-reitorias/progep/editais/282-2026) | 24/12/2026 | [PDF](https://www.ufsm.br/app/uploads/sites/341/2026/12/Edital-N.-282.2026-DOU-de-23.12.2026-s.3-p.71-a-80.pdf) | Professor assistente, áreas como Odontologia e Engenharia Elétrica |
| [UFSM 252/2026](https://www.ufsm.br/pro-reitorias/progep/editais/252-2026) | 03/11/2026 | [PDF](https://www.ufsm.br/app/uploads/sites/341/2026/10/Edital-de-Abertura-N.-252.2026-DOU-03.11.2026-s.-3-p.-58-a-67.pdf) | Professor assistente, áreas como Física e Economia. Há publicação posterior |
| [UFC 70/2026](https://progep.ufc.br/pt/edital-no-70-2026/) | 22/05/2026 | [PDF](https://progep.ufc.br/wp-content/uploads/2026/05/sei-6371128-edital-70-2026-1.pdf) | Professor visitante, Matemática Combinatória |
| [UFC 68/2026](https://progep.ufc.br/pt/edital-no-68-2026/) | 21/05/2026 | [PDF](https://progep.ufc.br/wp-content/uploads/2026/05/sei-6364414-edital-68-2026.pdf) | Professor visitante, Algoritmos e Otimização |
| [UFC 45/2026](https://progep.ufc.br/pt/edital-no-45-2026/) | 23/04/2026 | [PDF](https://progep.ufc.br/wp-content/uploads/2026/04/sei-6298741-edital-45-2026.pdf) | Professor visitante, Infraestrutura de Transportes |

Na tabela de remuneração da página 7 do PDF 282, as parcelas extraídas divergem em dois centavos do total impresso. O campo foi omitido. Datas de prova, matérias e inscrições abertas não foram deduzidas. A data da notícia pode ser posterior à data da edição do Diário Oficial.

O teste integrado reproduziu as 16 respostas locais com as esperas simuladas. Passou pelos coletores, arquivo por hash, extração real, PostgreSQL temporário com as migrações 001–020, worker e rotas Fastify com identidade simulada. “professor” devolveu cinco documentos, “UFSM Odontologia” o 282 e “UFC algoritmos” o 68. Uma consulta sem fonte coberta voltou vazia. A primeira consulta indicou duas fontes verificadas de quatro. As seguintes reutilizaram ambas. A segunda conta recebeu 404 e o catálogo permaneceu vazio. Esses registros eram descartáveis. Não houve ativação de uma rotina de coleta na rede.

### Verificação dos coletores documentais em 26/12/2026

A consulta pontual por HTTPS obteve os documentos abaixo. Para evitar novos acessos, reproduzimos a coleta com as páginas e arquivos reais em memória, transporte e esperas simulados, leitor de PDF real, PostgreSQL 19 temporário, worker e API interna. Não houve ciclo agendado ao vivo. Todos os três retratos ficaram pendentes. Nenhuma ingestão, triagem, publicação ou inclusão no monitor foi feita com esses documentos. Ambos os cartões da UFOPA indicavam publicações posteriores em 23/12. A tabela descreve o que foi observado e pode ficar desatualizada.

| Origem e PDF observado | Emissão | Publicação na página | Bytes | SHA-256 |
| --- | --- | --- | ---: | --- |
| [Receita Federal 1/2026 RFB](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/dezembro/comunicado-receita-federal-publica-edital-de-concurso-para-a-carreira-tributaria-e-aduaneira/edital.pdf/@@download/file) | 17/12/2026 | 18/12/2026 | 1759131 | `cf16979e0032e6b69287de32f53a2ecfd75545bfcd0aff5a4cb30681e1c368cd` |
| [UFOPA 1/2026, efetivo](https://concursos.ufopa.edu.br/concursos/publicacoes/1/download/) | 30/11/2026 | 01/12/2026 | 2884136 | `457cfed88c759e39a52323a83975ae99d2c5e3994f0c83bf83b7620099966372` |
| [UFOPA 3/2026, temporário](https://concursos.ufopa.edu.br/concursos/publicacoes/5/download/) | 18/12/2026 | 18/12/2026 | 413775 | `6b1f450ff1e957f18fd5c8f2285f362be6ef23f2e67d0de435768f3d68127578` |

Os testes reproduzíveis usam dados sintéticos. `test/discovery-official-db.test.js` percorre descoberta, arquivo, triagem HTTP, ingestão, rascunho, vínculo, revisão, publicação e retirada. Exercita substituição na mesma URL, PDF trocado, recusa de lote parcial, recuperação, concorrência, atraso e 55 itens paginados. Com Node 26.7 e PostgreSQL 19 em socket Unix, autenticação do sistema e locale `pt_BR.UTF-8`, as 16 migrações foram aplicadas e reexecutadas sem mudanças. Os 104 testes selecionados passaram. Na suíte completa houve 161 testes, 144 aprovados, 17 pulados e zero falhas. Os testes pulados exigem uma configuração de CI ou conexão administrativa diferente. Identidade simulada, sem ativação em produção.

A [PGE da Bahia](https://www.ba.gov.br/pge/editais) ficou fora do cadastro. Os [termos indicados pelo portal](https://www.ba.gov.br/termos-condicoes) não puderam ser verificados nesta consulta.

### Validação anterior dos adaptadores municipais e do fluxo editorial

Validação local em 26/12/2026 com Node 26.7 e PostgreSQL 19 temporário, somente por socket Unix e autenticação do sistema. Foram aplicadas as 16 migrações e verificada a reexecução sem mudanças. Os 80 testes selecionados passaram. Em cada uma das bases com locale `C` e `pt_BR.UTF-8`, `npm test` registrou 137 testes, 120 aprovados, 17 pulados e zero falhas. Os pulos dependem da configuração de banco específica da CI ou da URL administrativa para testar o migrador. A sessão perdida foi reproduzida também entre dois anos de Iguape. O teste confirmou que nenhuma consulta seguinte saiu e que o reinício manteve a reserva. O arquivo sintético adulterado foi recusado antes da associação. Não houve consulta ao vivo, Firebase real ou implantação. O cluster foi encerrado e o diretório temporário removido.

Antes de qualquer ativação, revalidar condições dos portais e regras por host, identidade Firebase real com revogação e negação de acesso, privilégios mínimos, proteção da auditoria e dos originais, backups e restauração, retenção e minimização de dados, limites de abuso e armazenamento, carga, alertas e operação supervisionada. A validação local não cobre essas condições.

## Outras pistas de pesquisa recebidas, sem integração

Nenhuma dessas amostras é evidência suficiente para cadastrar a fonte ou seguir anexos. Essas pistas permanecem separadas dos ensaios documentais acima.

* Catalão/GO tem documentação de lista e detalhe com indicação de licença CC BY 4.0. A amostra incluiu homologados, divergência de tipo em relação ao artigo e robots em HTML. Não associar automaticamente ao concurso 02/2025.
* CLDF remete a listas de 2018. Careiro da Várzea/AM apresentou restrições por agente, inclusive para GPTBot e resumos de IA. Não automatizar nessas condições.
* Nazaré/TO, São Gabriel da Cachoeira/AM e Entre Rios/BA apresentaram amostras vazias. Em Nazaré, o tamanho de página informado divergiu do solicitado. Não acionar registro de download para teste.
* SEAD/SE teve robots com erro 502. São José dos Ramos/PB exibiu documento de demonstração e situação incoerente. Não tratar como edital.
* Em Alagoas falta um endpoint de concursos validado. A SEPLAG bloqueia coleta em robots. O PDF Fapeal nº 6/2026 era resultado de provas com dados pessoais. Não automatizar o host nem coletar listas nominais para essa finalidade.

## Histórico de validações e pesquisa anteriores à migração 014

Os ensaios abaixo pertencem às versões anteriores do protótipo. As referências a permissões, respostas e robots refletem somente o momento de cada ensaio.

### Verificação
Em PostgreSQL 19 local dedicado e schemas temporarios foram testadas migracoes 010/011/012, deduplicacao, lote, rollback, concorrencia, locks por fonte, idempotencia, leitura e triagem HTTP. Ensaios temporarios dos workers ao vivo registraram 49 candidatos de Olimpia e 9 de Iguape. Autenticacao HTTP foi simulada; Firebase real e operacao de producao nao foram validados. Em 26/12/2026, TEST_DATABASE_URL no banco dedicado e npm test resultaram em 88 testes: 71 passaram, 17 pulados, 0 falhas. Alguns testes requerem configuracao adicional. Nao usar banco de producao ou dados reais para testes.
O teste de paginacao percorreu 120 registros por fonte, com empates e fronteira de microssegundo; exercitou HTTP com identidade simulada e rejeitou cursores usados em outra fonte. Isso nao valida operacao em producao nem cobertura nacional.

### Pesquisa e proximos passos
GDELT e busca de noticias, nao toda a web; consultas reais retornaram limite/429 ou resposta sem artigos. Experimento arquivado em ../archive/backend/gdelt-experiment/, fora do codigo ativo. Nao ativar como fonte comprovada.
Querido Diario busca diarios municipais disponiveis e recomenda baixa taxa (referencia de 60/min); a conexao segura a documentacao/consulta nao foi validada nesta sessao. Nao contornar avisos de seguranca.
DOU dispoe de XML em ZIP para publicacoes federais; XML aberto nao substitui o PDF certificado. Um mes da secao 3 foi inspecionado, mas nao integrado. Busca textual simples trouxe convocacoes e prorrogacoes antigas. Antes de integrar, limitar tamanho e entradas, tratar XML e ZIP de forma segura, classificar, medir cobertura e validar documentos.
Para entregar a visao: ampliar fontes verificadas e agentes respeitando regras e limites, medir cobertura por territorio e recencia, vincular documento confiavel, preparar resumo com proveniencia, revisar editorialmente, integrar ao catalogo e aos clientes, testar autenticacao real, monitorar falhas e operar com supervisor. A meta de cobertura nacional proxima de 100% nao e garantia. Nao inventar salario, cargo, materias ou data ausentes. Metricas futuras por banca e resultados dependem de dados e definicoes validos.

### Pesquisa adicional e teste de timeout (26/12/2026)
Contagem/MG disponibiliza JSON em https://portal.contagem.mg.gov.br/portal/dados-abertos/concursos/{ano}. A amostra de 2026 tinha 34 registros e a de 2025, 28; 2027 retornou a sentinela de nenhum registro. O significado do ano, a identidade e a cobertura nao foram verificados.
O conjunto inclui modalidades culturais e estudantis, nao apenas vagas; situacao Aberto nao comprova inscricoes abertas. Descricoes sao HTML, com ate 135485 caracteres em 2026 e 455200 em 2025. O parser atual limita campos a 32768 e rejeita essas amostras; nao integrar sem politica limitada de armazenamento e detalhe, testes e triagem. Nao truncar silenciosamente.
robots.txt de portal.contagem.mg.gov.br proibe /arquivos/, /editais/ e /portal/download/, entre outros, mas nao o caminho de dados abertos. Nao automatizar rotas proibidas. Fonte nao integrada.
Teste de prazo total do fetch com relogio simulado passou; suite completa mais recente no banco local dedicado: 89 testes, 72 passaram, 17 pulados, 0 falhas. Nao substitui teste de rede lenta real ou autenticacao real.


### Observacoes de consultas de Iguape (26/12/2026)
A migracao 013 registra por fonte, fingerprint e ano de consulta a primeira e a ultima observacao. O worker grava isso na mesma transacao do snapshot, sem incluir o ano no fingerprint. O detalhe interno devolve observacoes e URL fixa da consulta; nao e PDF. Ausencia de observacoes significa desconhecido, inclusive para snapshots anteriores a 013. O ano nao prova ano do edital, cobertura, identidade ou inscricoes abertas. A ultima observacao nao prova presenca atual.
API de revisao habilitada e worker Iguape verificam a tabela 013 antes de operar; o preflight SELECT nao comprova permissao de escrita. Testes PostgreSQL em schemas temporarios cobriram atualizacao, rejeicao de anos duplicados e rollback; HTTP usou identidade simulada. Suite local: 90 testes, 73 passaram, 17 pulados, 0 falhas. Migracao nao aplicada a producao; preflight do worker ainda sem ensaio de processo completo.

### Ensaio operacional local adicional (26/12/2026)
Sem a tabela 013, o worker Iguape encerrou com codigo 1 antes de coletar. No banco local dedicado radar_discovery_test, a 013 foi aplicada; o processo permaneceu ativo aguardando a proxima janela e encerrou com codigo 0 apos SIGTERM. Nao houve nova coleta live nem teste ponta a ponta live de gravacao de observacoes. A migracao nao foi aplicada a producao.

### Amostra de plano de paginacao (26/12/2026)
Em transacao revertida no PostgreSQL local dedicado, 100.000 snapshots sinteticos pequenos (uma fonte, 80% pendentes) usaram o indice discovery_candidates_page para as primeiras 51 linhas e uma fronteira intermediaria. EXPLAIN ANALYZE reportou 0,021 ms e 0,019 ms, buffers shared hit 6 e 7. Resultado pontual com cache quente; nao prova capacidade, carga concorrente, HTTP ou desempenho com dados reais.

### Pesquisa Monte Santo/BA (26/12/2026)
O portal municipal documenta API de documentos JSON/XML paginada em lai.acessoinformacao.com.br, com filtro tipo_documento_slug. robots.txt do host da API apresenta Disallow vazio. Uma consulta limitada concurso-publico retornou um registro cuja descricao diz nao haver concurso nos ultimos cinco anos; seu detalhe nao trouxe link de PDF. O filtro de grupo de concursos documentado retornou lista vazia. Isso nao prova cobertura nem ausencia de editais. Fonte nao integrada; termos, limites e hosts de anexos ainda precisam ser avaliados.
