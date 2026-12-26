# Busca por interesse no Radar

A Home autenticada no iOS e Android recebe o nome do concurso, cargo ou órgão. **Buscar** abre a aba existente com os filtros atuais e envia o termo ao servidor. A edição na aba continua consultando o catálogo com debounce. Só o envio explícito inicia o trabalho em segundo plano. O backend guarda o último termo aceito por conta.

## O que aparece

* **Editais publicados** usam o catálogo existente, com filtros, Salvos, contagem e paginação. O texto também procura o cargo e a banca. A busca com termo prioriza datas futuras conhecidas. O detalhe mostra fonte, matérias e, quando preenchidos, cargo, salário e data da prova com página. A revisão editorial continua obrigatória para publicar.
* **Não revisado** é uma seção transitória da própria busca em Todos, sem filtros. Ela mostra o original na fonte, hash no contrato, órgão, número, trechos curtos com página e alerta de publicação posterior. Não cria itens de estudo, favoritos ou progresso. Os filtros de catálogo ocultam essa seção porque seus metadados não foram confirmados.
* O usuário pode mudar de aba. O servidor continua trabalhando. Na tela ativa, o aplicativo acompanha com mais frequência no primeiro minuto. Em uma fila demorada ou após a expiração, volta a consultar o último pedido da conta com esperas de 60, 120 e até 240 segundos. Ao voltar ou reabrir, recupera o interesse pela sessão atual. A reconciliação usa GET e descarta respostas de uma consulta abandonada. O usuário também pode fazer um novo envio. Editar ou limpar o texto local não remove o interesse salvo no servidor. Não há histórico permanente de várias buscas nem gerenciamento de interesses nesta versão.
* Nenhuma correspondência significa apenas que os dados consultados não retornaram um resultado elegível. Um edital de abertura pode já estar encerrado. A seção provisória não infere prazo de inscrição, disponibilidade ou vigência.

## Escopo do worker

O catálogo pesquisa todos os itens publicados. Os provisórios têm **cinco fontes elegíveis no código**. A Receita Federal cobre apenas seu ciclo de 2026. A UFOPA aceita cartões e capas compatíveis, com vocabulário de cargos e especialidades. A UFSM procura concursos de magistério superior na primeira página de notícias da PROGEP. A UFC procura seleções de professor visitante de Fortaleza na primeira página da categoria de substitutos e visitantes. Limitar a verificação ao índice recente exclui parte do histórico e pode perder atos entre ciclos. Há detalhes dos caminhos e das verificações em [DISCOVERY.md](DISCOVERY.md). Jaguariaíva/PR cobre o grupo anual mais recente de processos seletivos simplificados com o modelo de abertura reconhecido. Os resultados provisórios são ordenados pela publicação mais recente, com a modalidade como desempate. Olímpia e Iguape continuam só na triagem interna. O cadastro não indica atividade de coleta.

O termo não é enviado a um site externo nem convertido em URL. O worker pode atualizar os índices permitidos quando a agenda deixa. Procura o termo no título, órgão, número, cargos e áreas conferidos pelo adaptador. Os termos e dados da conta permanecem no backend. As fontes atuais usam índices comuns, sem API de consulta por nome. Usa a busca de prefixos e acentos do PostgreSQL. Não varre todos os sites, nem pesquisa livremente o texto de todos os PDFs. Um resultado completo significa que os índices previstos foram consultados, inclusive por cópia recente. Não significa que o concurso solicitado esteja coberto.

A preparação da migração 017 confere a cópia arquivada pelo tamanho, URL e SHA-256. Só a tentativa bem-sucedida que contém a observação corrente pode ser associada à preparação. Se o mesmo retrato reaparecer, a preparação anterior fica fora da leitura até a nova validação. O histórico da 018 preserva o vínculo anterior quando a preparação muda de tentativa. A ingestão pode reutilizar a mesma execução para bytes, URL e versão idênticos. Um erro não apaga a evidência anterior nem transforma a preparação antiga em evidência corrente.

O extrator de páginas roda em um processo Node 26 separado com permissões restritas, sem ambiente herdado, prazo de 45 segundos e heap antigo de 256 MiB. Mantém os limites da ingestão de até 20 MiB, 500 páginas, 200 mil caracteres por página e 5 milhões por documento. Não há OCR e o heap não limita toda a memória nativa. O aplicativo não recebe páginas integrais ou dados de triagem. A capa precisa confirmar o ato e o cargo ou as funções. Valores de remuneração, prova objetiva e matérias só entram se o conteúdo apresentar linhas rotuladas nos formatos reconhecidos, sob o mesmo identificador e sem divergência detectada. Com ato posterior sinalizado, os campos adicionais são omitidos. Na UFC, a remuneração é citada apenas em quadro de uma linha Jovem Doutor e cláusula literal reconhecida, com rodapé correspondente; isso não cobre outras categorias nem garante detecção de toda retificação. Com capa confirmada e uma única linha Jovem Doutor, a linha de vagas, categoria e prazo máximo é citada mesmo quando a remuneração não é reconhecida. O período de inscrição é apenas um trecho do anexo quando o setor corresponde à capa; não indica inscrições abertas.

Na UFOPA, para o PSS de professor substituto e profissional técnico em língua de sinais, o período de inscrições é citado literalmente do Anexo I apenas com capa e cabeçalho coincidentes, datas válidas e uma linha inequívoca, sem publicação posterior sinalizada. É o prazo no edital de abertura, não uma verificação de inscrições abertas ou de todas as retificações.

A API confere de novo o dono, a tentativa, os recibos e o documento da execução. Uma dispensa na triagem, substituição de versão, publicação ou retirada editorial pode fazer o resultado sair da próxima leitura. Não há atualização por push em uma tela já aberta. O link externo pode mudar depois da coleta.

## Execução local em ambiente autorizado

Na pasta `backend/`, usar Node 26 e um banco isolado com as migrações 001–020. Interromper os processos antigos antes de migrar. Manter a autenticação normal da API. Não usar a URL de produção nos clientes de teste. O [README](../README.md) mostra os ajustes de endereço de Debug.

```sh
npm run migrate
npm start
```

Em outro processo, com o mesmo `DATABASE_URL`, iniciar o consumidor da fila. O comando a seguir não autoriza acesso à rede dos portais e usa apenas as observações válidas já existentes.

```sh
npm run search-worker
```

* Sem `DISCOVERY_PDF_ARCHIVE`, só documentos previamente preparados podem gerar trechos. Para preparar os correspondentes, apontar a variável a uma pasta absoluta já existente, confiável e autorizada, com os originais da descoberta por hash. A busca trabalha na fila mesmo com `DISCOVERY_REVIEW_ENABLED` desligado. O worker de preparação contínua é opcional. Ele usa `DISCOVERY_SOURCE`, `DISCOVERY_PDF_ARCHIVE` e `DATABASE_URL` com `node src/discovery/prepare-worker.js`. Se já tiver a trava, a busca evita duplicar o trabalho e pode retornar parcial.
* Somente após autorização e conferência das regras por operador, `SEARCH_REFRESH_SOURCES` pode enumerar um subconjunto de `receita-federal-2026,ufopa-pa,ufsm-rs,ufc-ce,jaguariaiva-pr` separados por vírgula, sem espaços, no processo `search-worker`. Requer arquivo configurado. A agenda, o lock por fonte, os limites HTTPS, a consulta de robots e o intervalo de 24 horas dos coletores de PDF continuam valendo. Não trocar de banco para contornar o intervalo. A busca não inclui links no monitor nem cria rascunho ou publicação automaticamente.
* Um worker por banco, com conexão dedicada durante o lock. As fontes com hosts diferentes podem ser consultadas em paralelo, mantendo requisições em série por host. A queda não conclui artificialmente o pedido. Outra instância retoma o ID pendente respeitando a reserva de cada fonte. Sem sinal do worker por mais de 45 segundos, novas consultas às fontes ficam indisponíveis. O catálogo segue independente.
* As rotas aceitam o token normal de uma conta autenticada, com `Cache-Control: no-store`. Pedido de outra conta e pedido expirado devolvem 404. Cada conta pode ter duas buscas em andamento e até 12 pedidos novos em 15 minutos, com capacidade global de 100 pendentes. Repetir o envio do mesmo termo ativo retoma o pedido. Não há corte em dez resultados.

| Operação | Contrato |
| --- | --- |
| `POST /v1/searches` | Corpo `{"q":"termo"}`, de 2 a 100 caracteres, sem caracteres de controle e com letra ou número. Retorna ID, estado, contagens e `expiresAt`. |
| `GET /v1/searches/latest` | `interest` e `job` da conta. Ambos podem ser nulos. Termo sem job indica expiração. |
| `GET /v1/searches/:id` | `queued`, `running`, `complete`, `partial` ou `failed`. `sourcesCached` é parte de `sourcesChecked`. Uma falha de preparação pode gerar resultado parcial mesmo com todas as fontes consultadas. |
| `GET /v1/searches/:id/documents?limit=20&offset=0` | `items` e `nextOffset`. Documentos com `reviewStatus=unreviewed`, `evidence` por página, `source` do PDF, `originUrl` da página pública, `publishedOn` da publicação no portal e `observedAt` do fim da coleta em UTC. Até 100 por página. |
| `GET /v1/opportunities` | A lista publicada mantém `q` e os filtros, com `order=upcoming` na busca. A contagem usa os mesmos critérios, sem ordenação. |

## Renovação e privacidade

A migração 019 separa o último interesse por UID dos resultados descartáveis. A 020 persiste o estágio das tentativas e encurta a espera das falhas anteriores. A validade dos resultados termina no primeiro prazo aplicável entre 24 horas da criação, 24 horas da observação mais antiga usada e a nova tentativa. O servidor nega leituras vencidas imediatamente. O worker limpa as buscas vencidas e seus resultados em cascata. Os favoritos, progresso e histórico de descoberta têm ciclos independentes.

No início e aproximadamente a cada minuto entre trabalhos, o worker admite os interesses sem pedido vigente, em ordem da atualização mais antiga, respeitando os mesmos limites de fila e conta do envio manual. A expiração e a troca do ID salvo são transacionais. Um pedido interrompido ainda válido retoma o mesmo ID. O estágio de falha só é atualizado se a conta, o termo e o ID ainda forem os do pedido concluído. A troca de termo ou o sucesso completo zera o estágio. Uma fila ocupada pode atrasar o ciclo.

Em falha total ou parcial, nova avaliação após 15 minutos, 1 hora, 3 horas e depois a cada 6 horas, ou antes se a evidência vencer. O novo pedido tenta aproveitar coletas válidas. O relógio de cada host continua independente, com bloqueio, reserva durável, mínimo de 24 horas para fontes documentais e eventual espera maior exigida pelo portal. Uma indisponibilidade local não provoca novas requisições externas fora do prazo. Fontes sem observação recente continuam na contagem prevista, mesmo quando o operador opta por atualizar só algumas. A falta de uma fonte gera resultado parcial ou falha se nenhuma puder ser checada.

O acompanhamento depende do processo de busca em execução. Não há notificações push, gestão de vários interesses ou botão para cancelar a retenção do último termo. Mudar o termo e enviá-lo substitui o acompanhamento anterior. O envio manual pode reaproveitar por um minuto um resultado completo ou parcial. O cliente deve consultar `/latest` após expiração ou retomada e conferir a correspondência com o texto e a conta atuais antes de exibir documentos.

## Verificação e limites

Em banco descartável já migrado e com `TEST_DATABASE_URL` apontando apenas para ele, os testes focados podem ser repetidos sem consultas externas.

```sh
node --test --test-concurrency=1 test/interest-search.test.js test/interest-renew.test.js test/search-excerpts.test.js test/discovery-reobserve.test.js test/discovery-official*.test.js test/discovery-coverage.test.js test/discovery-handoff-db.test.js test/discovery-routes.test.js test/discovery-uf*.test.js test/discovery-sources*.test.js
```

Em 26/12/2026, 43 testes focados passaram em PostgreSQL 19 temporário com socket Unix e autenticação local do sistema. A identidade HTTP foi simulada. Foram verificados dois usuários, reaproveitamento, queda, nova tentativa após falha sem recoleta, validade reduzida em resultado parcial e renovação sem POST após reinício. O [ensaio com documentos reais](DISCOVERY.md) usou respostas já obtidas em HTTPS, com transporte local no teste do worker e da API. A conferência em aparelho com Firebase real, supervisão contínua, política de retenção, exclusão do interesse e validação operacional dos hosts continuam pendentes.

### Verificação local de Jaguariaíva em 26/12/2026

O [PSS municipal 001/2026](https://jaguariaiva.pr.gov.br/edital-de-abertura-processo-seletivo-simplificado-n-001-2026/) foi processado com cópias HTTPS locais e autenticação simulada. A API entregou trechos do [edital](https://jaguariaiva.pr.gov.br/wp-content/uploads/2026/12/2026-001-Edital-de-Abertura-das-Inscricoes.pdf) com sete funções na página 1, cronograma na 12, requisitos, jornadas, vagas e valores iniciais na 14 e duas matérias com funções expressas na 22. A extração do programa é parcial. O edital original não confirma vigência ou inscrições abertas.

| Termo | Estado | Fontes verificadas / previstas | Dessas, reaproveitadas | Documentos |
| --- | --- | --- | --- | --- |
| Psicólogo | partial | 1 / 5 | 0 | 1 |
| Eletricista predial | partial | 1 / 5 | 1 | 1 |
| Belo Horizonte | partial | 1 / 5 | 1 | 0 |
| PSS Jaguariaíva | partial | 1 / 5 | 1 | 1 |

Uma única tentativa de Jaguariaíva alimentou essas buscas. A API recusou a leitura por outra conta. O resultado vazio não prova ausência de concursos na cidade pesquisada. A rodada passou em 20 testes focados do backend, incluindo renovação, isolamento, filtros e compatibilidade com UFC e UFOPA. O banco temporário foi desligado e as amostras descartadas.

**PBH desativada e fora do cadastro.** A [política da Prefeitura de Belo Horizonte, item 3](https://prefeitura.pbh.gov.br/politica-de-privacidade) exige consentimento prévio e formal para uso comercial. Não habilitar até obter a autorização aplicável. As páginas inspecionadas não geram registros, documentos ou contagem de cobertura.

### Pesquisa manual em 26/12/2026, sem integração

A página da EsPCEx e o documento de 2026 foram pistas de pesquisa. A cadeia TLS do portal do Exército não pôde ser verificada. Não foi incluída referência especial no app ou no servidor. Os hosts `documento.vunesp.com.br` e `www.in.gov.br` estão fora da coleta por restrição de robots informada na pesquisa. O XML do Diário Oficial mistura atos e não comprova sozinho o vínculo com a versão certificada. Não automatizar esses hosts sem via expressamente autorizada.
