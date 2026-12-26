# Pipeline editorial local (em construção)

A ingestão recebe um PDF local e sua URL HTTPS de origem. Ela extrai páginas e grava uma execução por URL, SHA-256 e versão do extrator; não cria nem publica editais. No modo local, confirme manualmente que o arquivo corresponde à URL oficial. Há também aquisição HTTPS restrita, descrita abaixo. O original é arquivado por SHA-256 antes da extração, sem sobrescrever e com verificação de conteúdo. Use um diretório confiável em volume durável e faça backup; o arquivo pode permanecer mesmo se a ingestão falhar. O arquivo e o banco não formam uma transação única, e o hash não prova a origem. Extração pode estar incompleta; páginas vazias são sinalizadas.

```sh
DATABASE_URL=... RADAR_PDF_ARCHIVE=/caminho/duravel node src/ingestion/ingest-cli.js 'https://origem.exemplo/edital.pdf' arquivo.pdf
```

Com o ID da execução completa, prepare um JSON estruturado manualmente. Páginas são números do PDF, começando em 1. Exemplo fictício:

```json
{"title":"Exemplo","organization":"gão fictício","area":"Teste","sourcePage":1,"sections":[{"title":"Disciplina","topics":[{"title":"Tópico","pageStart":1,"pageEnd":2}]}]}
```

`DATABASE_URL=... node src/editorial/editorial-cli.js import RUN_ID CHAVE arquivo.json` cria apenas um rascunho. A mesma chave na mesma execução com o mesmo conteúdo retorna o ID; outro conteúdo causa conflito, sem sobrescrever. Concorre de forma transacional.

`DATABASE_URL=... node src/editorial/editorial-cli.js inspect ID` mostra origem, hash do PDF, data, seções, referências e texto extraído das páginas, além do digest do retrato. Compare com o PDF original, inclusive páginas vazias e erros de extração. O digest não comprova que o conteúdo é correto.

A inspeção, a edição de metadados, a revisão e a publicação conferem o vínculo entre o edital, a importação e a execução de extração. O documento da execução precisa ter o mesmo ID, URL e SHA-256 que a fonte do edital. A transação mantém bloqueados o edital, o vínculo de importação, o documento, a execução e as páginas referenciadas até o fim da operação.

| Erro | Verificação recomendada |
| --- | --- |
| `RUN_NOT_COMPLETE` | Confirme que a extração terminou com estado `complete`. |
| `SOURCE_RUN_MISMATCH` | Compare o arquivo arquivado e o vínculo da importação com a fonte. Para um PDF diferente, faça nova ingestão e importe um novo rascunho associado à execução correta. |
| `PAGE_NOT_EXTRACTED` | Confira se cada página referenciada existe na execução e se está dentro dos limites do PDF. Uma página presente sem texto exige conferência manual. |

Após validação humana, `DATABASE_URL=... node src/editorial/editorial-cli.js review ID ATOR DIGEST` revisa aquele retrato. Alterações invalidam o digest. Depois, em passo distinto, `DATABASE_URL=... node src/editorial/editorial-cli.js publish ID ATOR DIGEST` publica somente o conteúdo revisado. `draft ID STATUS ATOR DIGEST` retira a publicação ou revisão antes de editar. As transições CLI gravam ator, estado e digest; não há publicação automática.

Limitações: somente ferramenta local privilegiada, sem autenticação ou interface editorial remota. O ator é informado pelo operador e não é identidade verificada. A auditoria/digest são garantidos pelo fluxo CLI, não por acesso SQL direto. Antes de produção, separar privilégios de banco, autenticar e autorizar editores, proteger a trilha de auditoria, manter PDF original/versionamento, backups e validar coleta real. Não usar como garantia de segurança em produção.

## Banca, local e inscrições

A partir da migração `008_catalog_filters.sql`, o JSON de importação aceita quatro campos opcionais ao lado de `area`. Preencha cada campo apenas se conseguir confirmá-lo no edital oficial e nas retificações aplicáveis. O operador deve conferir a fonte antes da revisão. A ingestão não deduz esses valores.

| Campo | O que conferir |
| --- | --- |
| `board` | Nome da banca organizadora, até 200 caracteres. Use a mesma grafia em todos os editais da banca. O órgão que oferece a vaga pode ser outro. |
| `uf` | Sigla oficial em maiúsculas, incluindo DF. Use `BR` apenas quando a abrangência nacional constar da fonte. Se houver várias UFs sem uma única sigla aplicável, omita o campo. |
| `registrationStart` | Primeiro dia de inscrição em `AAAA-MM-DD`. |
| `registrationEnd` | Último dia de inscrição em `AAAA-MM-DD`, igual ou posterior ao início, se informado. |

As datas são civis em `America/Sao_Paulo`. Confira horários e exceções no documento. Se só conhecer uma das datas, registre apenas essa data. A API calcula `registrationStatus` a cada consulta. Esse estado não é um campo editorial e não entra no digest. A migração mantém os quatro campos vazios em registros anteriores, preservando o digest de revisão e o hash dos arquivos de importação.

### Completar um rascunho existente

Execute os comandos a partir de `backend/`, com `DATABASE_URL` configurada para a base de teste já migrada. Primeiro, confira a origem, o estado e o digest com `node src/editorial/editorial-cli.js inspect ID`. Caso esteja `reviewed` ou `published`, use `node src/editorial/editorial-cli.js draft ID ESTADO ATOR DIGEST` antes de alterar e consulte `inspect` novamente. Retirar um edital publicado o remove do catálogo até a republicação.

Crie um arquivo `metadados.json` só com as alterações verificadas. Este exemplo usa dados fictícios.

```json
{"board":"Banca de teste","uf":"DF","registrationStart":"2028-02-29","registrationEnd":"2028-03-10"}
```

```sh
node src/editorial/editorial-cli.js metadata ID DIGEST_ATUAL metadados.json
node src/editorial/editorial-cli.js inspect ID
```

Campos omitidos conservam o valor anterior. Use `null` para remover uma informação incorreta. A operação preserva os IDs do edital, das disciplinas e dos tópicos. O arquivo e a chave de importação originais continuam idempotentes. Reimportar a mesma chave com novos valores causa `EDITOR_KEY_CONFLICT`.

Se ocorrer `CONTENT_CONFLICT`, confira as mudanças com `inspect` e revise o arquivo antes de reaplicar. Compare os metadados e o conteúdo do novo retrato com a fonte. Só depois execute `review ID ATOR NOVO_DIGEST` e `publish ID ATOR NOVO_DIGEST` como etapas separadas.

## Aquisição HTTPS restrita (operador)
`DATABASE_URL=... RADAR_PDF_ARCHIVE=/caminho/duravel RADAR_SOURCE_HOST=origem.exemplo node src/ingestion/acquire-cli.js 'https://origem.exemplo/edital.pdf'`

O operador fornece a URL direta e o hostname exato permitido. Exige HTTPS na porta padrão, sem credenciais, consulta ou fragmento; não segue redirecionamentos. Resolve IPv4, rejeita endereços não públicos, fixa o endereço resolvido na conexão TLS e verifica o certificado normalmente. Aceita resposta 200 não comprimida com assinatura PDF, até 20 MiB, com limites de tempo. Arquiva por SHA-256 e executa a extração idempotente; não estrutura nem publica edital algum. URL e hash não provam que a fonte seja oficial ou que o PDF seja correto: conferir fonte e conteúdo antes da revisão.

Esta CLI não agenda nem implementa retries; ainda não há descoberta automática ou autenticação editorial ou suporte a sites que exigem parâmetros, redirecionamentos ou login. Falhas não são ignoradas; arquivo arquivado pode permanecer se o processamento do banco falhar. Não disponibilizar esta CLI como endpoint público; a lista de fontes, privilégios, rede, armazenamento durável, backups e auditoria precisam ser tratados antes de produção.

Validação local: teste de transporte simulado, CLI com PDF sintético e PostgreSQL efêmero, e leitura HTTPS do PDF de demonstração público da W3C (não é um edital). Depois, houve simulação isolada e parcial de um edital real; não houve publicação externa.

## Monitoramento experimental

Cada fonte representa uma URL imutável. Para trocar o endereço, desabilite a fonte antiga e cadastre uma nova após conferência humana; não transfira seu histórico. A migração impede mudanças futuras, mas não corrige histórico já inconsistente.
O worker verifica apenas URLs de PDF previamente cadastradas em `monitored_sources`; não descobre links novos nem prova que uma fonte é oficial. Cadastre e habilite fontes somente após conferência humana; a lista de hosts exatos no ambiente é uma segunda restrição.

Com migrações aplicadas em banco isolado e diretório absoluto, gravável e durável para os PDFs:

```sh
DATABASE_URL=... RADAR_PDF_ARCHIVE=/caminho/duravel RADAR_MONITOR_HOSTS=origem.exemplo npm run monitor
```

O processo consulta itens vencidos, usa lease transacional e verifica SHA-256. Quando muda, arquiva e extrai; insere uma descoberta pendente de revisão, sem estruturar, publicar ou alertar. Sem mudança, não cria descoberta duplicada. Falhas por fonte são reagendadas com backoff; falhas de infraestrutura também são repetidas com limite. SIGTERM/SIGINT interrompe a espera e aguarda a operação em curso antes de fechar o pool.

Cada verificação bem-sucedida atualiza `last_seen_at` da descoberta correspondente com o mesmo instante de `last_checked_at` da fonte, inclusive quando o PDF permanece idêntico. Se uma versão anterior reaparecer, o monitor preserva a primeira observação, o vínculo com a execução original e o estado de triagem dessa versão. Uma falha ou a perda do lease não registra nova observação.

Códigos de falhas de fonte registrados e retornados pelo monitor pertencem a uma lista fechada; mensagens desconhecidas viram `MONITOR_FAILED` e não são registradas. Outros logs de infraestrutura devem ser protegidos.

Durante download e arquivo, o worker tenta renovar o lease de cinco minutos a cada 60 segundos, sem sobreposição. A renovação bloqueia a fonte e só a estende se token, URL, host, ativação e prazo ainda forem válidos após o lock. Se falhar ou ficar incerta, a operação é abandonada sem gravar falha na fonte; ela poderá ser retomada depois que o lease expirar. Antes da ingestão, o heartbeat é encerrado e aguardado e o lease renovado mais uma vez. Não há renovação durante a ingestão; se ela exceder cinco minutos, a validação final reverte os registros. Event loop, pool ou rede podem atrasar a renovação; ela não garante disponibilidade nem elimina arquivos órfãos.

As verificações de lease entre etapas reduzem trabalho obsoleto. A ingestão e a descoberta são finalizadas na mesma transação PostgreSQL: a fonte é bloqueada e o lease revalidado antes da conclusão; se já foi perdido, as gravações da ingestão são revertidas. Falhas de extração do monitor são reagendadas na fonte, sem criar ingestion_run de falha fora dessa proteção. O arquivo é gravado antes e fora da transação e pode permanecer sem descoberta após perda de lease ou falha; não há coleta implementada.

Limites: não há renovação durante a ingestão, descoberta de novos endereços, suporte a redirects/login, interface editorial autenticada, alerta ao usuário, supervisão, backup ou restauração verificados. Arquivo e banco não são uma transação única. Não disponibilizar como serviço de produção antes de revisar privilégios, rede, fontes, políticas de acesso, armazenamento e observabilidade. A saída não substitui conferência editorial do PDF e das páginas.

### Cadastro local de fontes (experimental)
Com `DATABASE_URL` apontando para o banco isolado já migrado, use a CLI privilegiada abaixo. `example.org` é apenas um exemplo fictício, não uma fonte oficial:
```sh
node src/monitor/monitor-sources-cli.js register https://example.org/edital.pdf example.org 86400
node src/monitor/monitor-sources-cli.js list
node src/monitor/monitor-sources-cli.js enable UUID
node src/monitor/monitor-sources-cli.js disable UUID
```
O cadastro exige HTTPS, host exato em minúsculas e intervalo inteiro de 300 a 604800 segundos; cria a fonte **desabilitada**. A URL é normalizada e não admite credenciais, consulta, fragmento, porta não padrão ou IP literal. Confira a URL retornada, a origem e a permissão de coleta antes de habilitar; a CLI não prova que a fonte é oficial. O worker ainda requer o host na lista `RADAR_MONITOR_HOSTS`.
`enable` agenda para agora; `enable` e `disable` invalidam o lease sob lock, inclusive em chamadas repetidas. Se o worker estiver rodando, habilitar pode iniciar uma requisição. Desabilitar impede a conclusão posterior de um lease invalidado, mas não desfaz uma conclusão anterior nem apaga arquivo já gravado. Troque URLs desabilitando a antiga e criando outra fonte, sem transferir histórico.
A CLI não autentica operadores ou audita mudanças; restrinja acesso ao banco e não exponha como endpoint. Ainda é somente para testes: descoberta, revisão editorial, armazenamento, supervisão, backups e outras limitações acima continuam pendentes antes de produção.

### Consulta local da fila (experimental, somente leitura)
Com DATABASE_URL apontando para um banco isolado já migrado:
```sh
node src/monitor/monitor-queue-cli.js list
node src/monitor/monitor-queue-cli.js list CURSOR
node src/monitor/monitor-queue-cli.js show ID
node src/monitor/monitor-queue-cli.js page ID NUMERO
```
`list` retorna até 50 descobertas pendentes em ordem de UUID e um `next_cursor` quando houver mais; repita desde o início para incluir novos itens que possam ordenar antes do cursor. `show` fornece IDs, URLs, hashes, versão do extrator e contagens do documento e das páginas extraídas. Compare a proveniência e confira o PDF arquivado; a extração não comprova a origem oficial nem substitui a leitura humana. `page` mostra somente o texto extraído de uma página, limitado a 16384 caracteres, com indicador `truncated`; consulte o PDF se faltar conteúdo.
Esses comandos não alteram estado, não estruturam, revisam, publicam ou alertam. A CLI não autentica operadores nem impõe privilégios ao banco; use somente em ambiente isolado, sem expô-la como serviço. O fluxo de triagem auditada/autenticada continua pendente.

### Persistência de triagem (experimental, interna)

A migração 007 e `monitor-review.js` registram transições de `pending` para `reviewed` ou `dismissed`, e reabertura para `pending`, com ator, motivo, hash e chave de pedido. A linha da descoberta é bloqueada; estado e hash esperados são conferidos antes de gravar estado e evento na mesma transação. Repetir a mesma chave com os mesmos dados retorna o evento original e o estado atual; reutilizá-la com dados diferentes conflita. `reviewed` aqui é triagem de descoberta, não revisão editorial nem publicação.

A função não autentica quem fornece o ator e o servidor padrão não a expõe. SQL direto pode contornar a trilha; ela não é auditoria protegida contra alteração. Antes de uso real faltam autenticação, autorização de papéis, restrições de banco e trilha protegida. Não registrar dados sensíveis no motivo. Esta migração ainda não foi aplicada ao Railway.

### Rota de triagem (protótipo local, desativado)

O módulo `src/http/monitor-review-routes.js` pode ser registrado apenas por injeção explícita de um store em `createApp`; `server.js` não o registra e não existe flag de ativação. Não habilitar no Railway ou em produção. Os testes usam verificador simulado e banco isolado; não comprovam autenticação Firebase real.

O contrato exige verificador confiável de Firebase ID token com checagem de revogação, claim booleano próprio `radar_monitor_reviewer: true` e UID como ator; corpo não fornece ator. Listagem, detalhes e página são limitados; triagem exige ID de pedido, estado anterior, destino, hash e motivo. Respostas usam `no-store`; conflitos retornam 409. A triagem não publica nem substitui revisão editorial.

Antes de uso real faltam definição e concessão controlada de papéis, revogação operacional de sessões e claims, teste com identidade real, acesso de rede, limites de abuso, privilégios SQL mínimos e trilha protegida. Remover um claim não invalida por si só tokens já emitidos; planejar revogação de sessões. SQL direto pode contornar a trilha. Não registrar informação sensível no motivo.

### Snapshot local do monitor (somente leitura)

Em banco isolado já migrado, `node src/monitor/monitor-status-cli.js` usa `DATABASE_URL` e retorna agregados em um único snapshot. Não exibe URLs, IDs, hashes, tokens ou mensagens de erro do banco. Contagens são strings decimais para evitar perda de precisão. A ferramenta não autentica operadores; restrinja o acesso ao banco e prefira papel somente leitura. Não há endpoint ou coleta periódica automática.

`claimable_due` conta fontes habilitadas vencidas sem lease ativo; `active_leases` e `expired_leases` são totais naquele instante, não prova de que o processo está vivo. `failing` conta fontes habilitadas com falhas consecutivas; `never_completed_check` conta fontes habilitadas com ausência de `last_checked_at`, que é atualizado na conclusão, não em falhas. `most_recent_completed_check_at` não comprova saúde atual. Fila pendente inclui reabertas; `oldest_pending_at` usa primeira descoberta, não momento de reabertura. Nenhuma fonte configurada não significa saúde OK.

O snapshot não mede liveness, durabilidade de arquivos, completude ou qualidade editorial; faltam supervisão, alertas, backup/restauração, limites e autorização operacional antes de uso em produção. Consultas agregadas percorrem as tabelas; avaliar custo conforme crescimento.

## Resumo com evidência por página

A migração `016_editorial_summary.sql` é necessária antes de executar a versão atual do servidor, mesmo com a descoberta interna desligada. Atualizar também as CLIs. O banco bloqueia transições para revisão e publicação de registros com resumo por editores antigos que desconhecem esses campos. O sinal de versão da transação é uma proteção de compatibilidade. Não autentica o editor nem impede manipulação por SQL privilegiado.

Na importação de um rascunho, `summary` é opcional. Exemplo inteiramente fictício de um cargo com suas próprias condições e prova.

```json
{
  "title": "Concurso de exemplo",
  "organization": "Órgão fictício",
  "area": "Saúde",
  "sourcePage": 1,
  "summary": {
    "role": { "value": "Técnico", "page": 2 },
    "salary": { "value": "R$ 30,00 por hora, até 20 horas semanais", "page": 2 },
    "examDate": { "value": "2028-02-29", "page": 4 }
  },
  "sections": [
    { "title": "Matemática", "topics": [
      { "title": "Frações", "pageStart": 5, "pageEnd": 6 }
    ] }
  ]
}
```

Omitir cada campo desconhecido. Se nada estiver confirmado, omitir o objeto inteiro. Cargo aceita até 200 caracteres e remuneração até 500. Preservar a unidade, jornada e condições verificadas. A data é civil no formato `AAAA-MM-DD`. Cada valor exige página do PDF, contando a partir de 1. A estrutura de matérias continua em `sections` e `topics` com intervalos de páginas. Havendo vários cargos com condições ou programas diferentes, preparar rascunhos distintos e chaves próprias para as versões verificadas. Não misturar salários, datas ou provas.

A importação e a inspeção exigem páginas existentes no PDF e na execução. O digest inclui o resumo e o conteúdo das páginas citadas. A presença da página não garante a veracidade do texto. Conferir o original e as retificações pessoalmente, inclusive páginas sem texto extraído. Retratos antigos sem resumo conservam os hashes anteriores. A edição `metadata` não altera o resumo. Para corrigir o resumo, preparar um novo rascunho com nova chave e retirar a versão desatualizada antes de publicar a substituta.

## Preparação automática e leitura privada

A [busca por interesse](SEARCH.md) pode reutilizar uma ingestão completa e retornar uma seleção limitada de trechos ao solicitante. Isso não cria um rascunho, uma revisão, um vínculo editorial ou um item do catálogo. Antes de importar, conferir que `preparation.attempt_id` é o mesmo de `last_collection.id`, o estado é `complete` e a execução pertence à mesma URL e ao mesmo SHA-256. A preparação pode ficar temporariamente ausente após reobservação, inclusive quando o arquivo não mudou.

## Associar um achado ao rascunho

O vínculo da migração `015_discovery_editorial_links.sql` é opcional e histórico. A ligação é feita pelo operador local após conferir o documento. Ela não cadastra URLs no monitor, não faz requisições de rede ao portal e não altera o estado de triagem ou do catálogo.

Para as fontes `receita-federal-2026` e `ufopa-pa`, conferir o campo `document`, os recibos da tentativa, a primeira página e todos os atos posteriores antes de vincular. Um sinal `check_later_act` requer conferir a publicação mais recente no portal. Se houver mudança de conteúdo, não apresentar o PDF inicial como versão consolidada. Verificar manualmente cargo, remuneração, matérias, datas e respectivas páginas. Se a descoberta guardou uma cópia autorizada, pode-se usar `<DISCOVERY_PDF_ARCHIVE>/<sha256>.pdf` como entrada local da ingestão após conferência. Manter o arquivo editorial em `RADAR_PDF_ARCHIVE`. Não acionar novo download apenas para repetir o teste.

Nessas duas fontes o novo vínculo exige ainda URL e SHA-256 iguais ao PDF da descoberta, com a cadeia de recibos da última coleta bem-sucedida da fonte. Retrato substituído ou ausente nesse lote causa `LINK_SOURCE_CONFLICT`. O replay do pedido original continua sendo confirmação histórica. Uma mudança no portal não retira automaticamente uma publicação existente. A equipe precisa reavaliá-la. A descoberta não cria cadastros no monitor.

1. Inspecionar o candidato na [API interna de descoberta](DISCOVERY.md). Conferir órgão, modalidade, número, atos posteriores e procedência. Registrar a triagem para `reviewed` e guardar o `eventId` retornado como string decimal. Confirmar que ainda é o `latest_review_event_id` do mesmo candidato.
2. Verificar na fonte a URL HTTPS direta e a correspondência do arquivo. Arquivar e ingerir o PDF pelo fluxo documentado acima. Importar um rascunho e usar `inspect` para conferir ID, execução, URL, SHA-256, conteúdo, páginas e digest.
3. Criar um arquivo JSON UTF-8 de até 16 KiB com os campos da tabela. Configurar `DATABASE_URL` e `RADAR_PDF_ARCHIVE` absoluto apontando para o arquivo de originais confiável. Executar `node src/discovery/editorial-link-cli.js vinculo.json`.
4. Conferir o vínculo retornado e o rascunho. As transições editoriais `review` e `publish` exigem conferência humana e comandos separados com o digest do rascunho. Uma reabertura de triagem não retira uma publicação existente. Se houver erro, retirar a publicação no fluxo editorial.

| Campos do pedido | Origem |
| --- | --- |
| `source`, `fingerprint`, `reviewEventId` | ID explícito da fonte registrada, SHA-256 do retrato e ID do último evento de triagem |
| `opportunityId`, `digest` | UUID do rascunho e digest atual devolvidos por `inspect` |
| `url`, `sha256` | URL HTTPS canônica exata do documento sem credenciais, consulta, fragmento, IP literal ou porta não padrão e SHA-256 do PDF original |
| `requestId`, `actor`, `reason` | UUID do pedido, operador declarado (até 128 caracteres) e motivo (até 500), sem segredos nem informações pessoais desnecessárias |

A CLI relê `<sha256>.pdf` no diretório confiável e verifica tipo, tamanho, assinatura e hash, inclusive na repetição do pedido. `LINK_ARCHIVE` exige verificar o original e o diretório. Essa verificação é pontual e anterior à transação. A função de persistência `linkDraft` verifica o banco. As operações sobre arquivos e banco não são atômicas entre si.

Um novo vínculo exige o fingerprint do conteúdo armazenado, triagem ainda válida, rascunho e digest atuais, mesma URL, documento e execução completa com o mesmo hash. `LINK_SNAPSHOT_CONFLICT`, `LINK_REVIEW_CONFLICT`, `LINK_CONTENT_CONFLICT` ou `LINK_SOURCE_CONFLICT` exigem nova inspeção. Repetir a mesma chave com a mesma entrada devolve o registro histórico. Outra entrada com a mesma chave conflita. Uma nova chave para o mesmo evento, rascunho e digest também conflita. Reabertura, nova revisão e edição não reescrevem vínculos anteriores.

## Entrega no catálogo autenticado

`GET /v1/opportunities/:id` mostra apenas editais publicados, com `source.url`, `source.sha256`, `source.page`, matérias e, se informado, `summary`. A URL aponta à origem conferida pelo operador. Não há serviço de download do arquivo local ou garantia de que o host continuará servindo a mesma versão. Dados privados de descoberta e auditoria não vão para o catálogo.

A lista mantém a ordenação padrão por atualização, também disponível com `order=updated`. Usar `GET /v1/opportunities?order=upcoming` para priorizar a data conhecida mais próxima a partir de hoje em `America/Sao_Paulo`, considerando início e fim das inscrições e prova. Empates usam atualização e ID. Registros sem datas futuras continuam acessíveis ao final. A ordenação ocorre antes da paginação. Usar `nextOffset` até o fim, mantendo os filtros. O parâmetro de ordenação vale só para a lista. Prova futura não implica inscrições abertas. `registrationStatus` permanece independente e não é inferido da descoberta.
