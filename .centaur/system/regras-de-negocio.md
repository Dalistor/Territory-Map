# Regras de negócio

_Conteúdo movido sem alteração do `AGENTS.md` (schema 5.2.0) em 2026-12-19 pelo `update`._

## Regras de Negócio

### Login (admin)
- `POST /auth/login` recebe `name`, `city` e `password`. **Os três são validados juntos** — não
  existe "buscar congregação e depois conferir a senha" exposto ao cliente.
- Falha em qualquer um dos três retorna **a mesma mensagem genérica** ("credenciais inválidas") e o
  mesmo status, sem revelar qual campo errou.
- Sucesso retorna um JWT com expiração e o `congregation_id` no payload.
- Todo endpoint de escrita do admin exige o JWT e opera **apenas** sobre dados da congregação do
  token.

### Cadastro de publicador (User)
- Só o **admin** cria usuário. O app nunca cria — ele só consome um código que já existe.
- O admin informa o **nome**; o servidor gera o `access_code`. O código nunca é escolhido à mão.
- Geração do código: aleatório criptográfico, alfabeto sem caracteres ambíguos (`0/O`, `1/I/l`),
  **único globalmente**, com retry em colisão. É lido em voz alta e digitado à mão — legibilidade
  importa mais que tamanho.
- **O código é de uso único e vale 24 horas.** `POST /app/activate` recebe o código e, se ele
  existir, estiver dentro da validade e ainda não tiver sido resgatado, devolve um **token de app**
  permanente com `user_id` e `congregation_id`. Na mesma transação o servidor grava `activated_at`
  e **apaga o `access_code`** (`NULL`). A partir daí o código não existe mais — nem para quem
  digitou de novo, nem no banco.
- O app guarda o **token** em armazenamento seguro (`react-native-keychain`,
  `app/src/data/session-store.ts`) e nunca guarda o código. O token não expira; só deixa de valer se
  o admin desativar o usuário.
- Código inexistente, expirado e já usado retornam **a mesma resposta genérica**. Não dizer qual
  dos três é — a diferença entregaria a existência de códigos válidos.
- Uma rotina periódica limpa os códigos vencidos e não usados (`access_code = NULL` onde
  `access_code_expires_at < now()`), para que a expiração não dependa só da checagem em tempo de
  resgate. É `app/jobs/expire_codes.py`, agendado de hora em hora por um `BackgroundScheduler` que
  o `lifespan` do FastAPI sobe e desce (`app/core/scheduler.py`), e também executável à mão com
  `python -m app.jobs.expire_codes`. Com vários workers uvicorn cada um sobe o seu scheduler e o job
  roda uma vez por worker — inofensivo, porque a varredura é idempotente e não toma lock.
- O admin pode **gerar um novo código** para um usuário existente a qualquer momento — é o caminho
  para troca de aparelho, reinstalação do app ou código perdido/vencido. Gerar um novo substitui o
  anterior, que deixa de valer na hora.
- **Um usuário, um aparelho ativo.** Cada resgate incrementa `token_version`, e o token carrega essa
  versão; token com versão antiga é recusado. Consequência intencional: ativar no aparelho novo
  desconecta o antigo — que é justamente o que se quer quando o celular foi perdido ou trocado.
- Acesso é **imediato** — quem resgatou o código já usa e já marca quadra. Sem fila de aprovação.
- O admin pode **renomear** um usuário pelo mesmo `PATCH /admin/users/{id}`, que passou a aceitar
  `name` além de `is_active`. Os dois campos são opcionais e **campo ausente não é tocado** — assim
  renomear alguém não é também uma declaração sobre o acesso dele —, mas um corpo com nenhum dos
  dois responde **422**: aceitar seria esconder bug de cliente atrás de um 200.
- **Renomear não reescreve o histórico**, e isso é consequência direta de "O nome na linha, em vez
  da FK": `block_work_logs.user_name` e `territory_assignments.user_name` são cópias feitas quando
  aquelas linhas foram escritas. O trabalho passado continua com o nome que a pessoa tinha no dia,
  que é justamente o que mantém o histórico legível depois de ela ser renomeada ou apagada. Se um
  dia for preciso propagar a correção de um nome digitado errado, isso é uma decisão nova e um
  backfill, não um efeito colateral deste `PATCH`.
- O admin pode **desativar** um usuário (`is_active = false`). A partir daí o token é recusado, mas
  os `BlockWorkLog` daquela pessoa permanecem — histórico não se apaga com revogação.
- O admin pode **apagar** um usuário (`DELETE /admin/users/{id}`, 204). A pessoa sai da lista e o
  aparelho dela perde o acesso na hora; o que ela produziu **fica**, com o nome preservado em cada
  linha (ver "O nome na linha, em vez da FK"). Ter histórico — registros de trabalho, designações já
  concluídas — **não** impede a exclusão; é justamente para isso que o nome passou a viver na linha.
- **A única barreira é a designação aberta.** Apagar quem ainda tem território em vigor responde
  **409** (`PublisherHasOpenAssignmentError`), com a mensagem dizendo o que fazer: concluir a
  designação antes. Nada é encerrado por tabela — soltar o território de alguém é decisão do admin,
  não efeito colateral de um clique em "Apagar". Publicador de outra congregação e id inexistente
  respondem o mesmo **404**.
- **Desativar e apagar não são a mesma coisa, e as duas existem de propósito.** Desativar revoga o
  acesso e **mantém a pessoa na lista** — é para quem parou de sair em campo e pode voltar, e para
  quem se quer continuar designando no admin. Apagar **tira a pessoa do sistema** e deixa só o
  rastro dela no histórico — é para o cadastro errado, o duplicado, ou quem saiu da congregação. A
  confirmação na tela diz isso com todas as letras, para o admin não escolher o botão errado por
  medo de perder o histórico.
- O admin nunca vê o código de outra congregação, e um código só serve para a congregação dele.

### Marcar quadra como trabalhada
- `POST /app/blocks/{id}/worked` com o token do app, corpo com `worked_at`. Cria um `BlockWorkLog`
  e atualiza `Block.last_worked_at`.
- O bloco precisa pertencer à congregação do token. Bloco de outra congregação responde **404**,
  não 403 — não confirmar que o recurso existe.
- **O app não desmarca.** Só o admin corrige ou remove um registro, pelo app admin; ao remover,
  `last_worked_at` é recalculado a partir do log restante.
- Marcações repetidas da mesma pessoa no mesmo bloco são registros distintos e legítimos (a quadra
  foi trabalhada de novo). Idempotência é por `id` do log gerado no cliente, para um reenvio não
  duplicar.
- `worked_at` no futuro é rejeitado. Muito antigo (ex.: > 90 dias) também — provável relógio errado
  do aparelho.

### Marcar quadra como trabalhada (pelo admin)
Nem todo trabalho chega pelo celular: o publicador esquece de marcar, entrega o cartão em papel, ou
nem usa o app. `POST /admin/blocks/{block_id}/worked` é o caminho do admin para lançar isso, com
corpo `{"user_id", "worked_at"}` — **o admin escolhe o publicador**, porque `BlockWorkLog.user_id`
continua `NOT NULL` e um log sem autor não serviria para nada. O que sai dali é um `BlockWorkLog`
comum, e `Block.last_worked_at` é recalculado a partir dos logs como sempre.

- **O `log_id` é gerado no servidor.** A idempotência por id do cliente existe por causa do reenvio
  do celular, e o admin não tem fila offline nenhuma — não há reenvio a reconhecer, então também
  não existe aqui o 200-de-reenvio que a rota do app devolve.
- **Não há checagem de designação**, ao contrário da rota do app. Quem registra é o responsável
  pelos territórios, lançando um fato que ele já conhece; exigir que a designação ainda estivesse
  aberta barraria justamente o caso mais comum, que é lançar trabalho de um ciclo já concluído.
- **Não há o piso de 90 dias.** Aquele limite existe para pegar aparelho com relógio errado; aqui a
  data foi digitada de propósito, muitas vezes copiada de um registro antigo em papel. O teto
  continua valendo: `worked_at` no futuro é recusado.
- Quadra e publicador precisam ser da congregação do token; qualquer um dos dois de fora, ou
  inexistente, responde o mesmo **404**. Publicador inativo **pode** ser marcado — desativar revoga
  o acesso ao app, não apaga a pessoa do histórico.
- **A rota do app não mudou.** O publicador continua só podendo marcar quadra de território
  designado a ele, e continua tomando 403 `territory_not_assigned` fora disso. A frouxidão acima é
  do admin, e só dele.
- **Dois clientes chamam esta rota**: o admin desktop, pela tabela de quadras da página de
  configurações do território, e o app admin (spec 0012), pela `BlocksScreen`. É a mesma rota e a
  mesma regra — o que muda é só o aparelho na mão de quem lança.

### Cor da quadra no mapa
Três cores, nos três clientes: **nunca trabalhada**, **vencida** e **recente**. O que a spec 0009
mudou foi o número que separa as duas últimas — era o literal 120 dias, e passou a ser o
`rotation_days` do território dono da quadra, com 120 sobrando apenas como padrão de quem não
configurou nada (`DEFAULT_ROTATION_DAYS`). A regra é função pura e vive em **três** arquivos
deliberadamente idênticos — `admin/src/renderer/map/blockColor.ts`, `app/src/domain/blockColor.ts` e
`admin-app/src/domain/blockColor.ts` (a terceira cópia chegou com a spec 0012) — e mudar um sem os
outros faz a mesma quadra ter cor diferente na mesa do admin, no celular dele e no celular do
publicador. Exatamente no limiar a quadra ainda é recente; só estritamente acima vira vencida.

**Designar reinicia o ciclo** (2026-10-25, pedido do dono do projeto). Enquanto o território tem
designação aberta — de um dirigente ou de uma campanha —, toda quadra que **não foi trabalhada desde o
dia da designação** fica **vermelha**, e a que foi trabalhada desde então fica **verde até a
designação ser concluída**; o laranja da rotação só vale para território sem designação aberta. A
comparação é por **dia de calendário**, não por instante: o admin lança trabalho por data (meia-noite),
e uma quadra trabalhada no próprio dia da designação não pode ficar vermelha. O que decide é o
`assigned_since` do território — o `started_at` da linha aberta do cartão S-13 —, que as rotas
`/admin/*` já devolviam e que `GET /app/territories` passou a devolver também, porque o app do
publicador pinta o mapa sozinho, a partir do cache. O vermelho agora tem dois sentidos, então os
clientes o chamam de **"A trabalhar"** na legenda e nas listas, guardando "Nunca trabalhada" para a
quadra que nunca teve registro ou que o admin forçou para vermelho. Na confirmação de marcar, o app do
publicador mostra **primeiro a data do último trabalho** — com tudo vermelho depois de designar, a cor
deixou de dizer se alguém já passou por ali.

Acima de tudo isso vem o `status_override` da quadra (spec 0010): os clientes o consultam
**antes** do cálculo por data, então `never` pinta de vermelho e `overdue` de laranja por mais
recente que seja a última visita, e ausente cai na regra de datas de sempre. Só há esses dois
valores — forçar "recente" seria forçar a interface a dizer que houve trabalho onde não houve.
No app admin a mesma categoria aparece **das duas formas**: como cor no mapa desde a spec 0013 (via
`BLOCK_CATEGORY_COLOR`, que repete os mesmos três hexadecimais dos outros clientes de propósito — os
valores são de domínio e por isso não moram em `presentation/theme.ts`), e como **texto** nas listas
e no painel da quadra, por `blockStatusLabel.ts`: "Nunca
trabalhada", "Vencida" e "Em dia", com o sufixo " (forçado)" quando o status veio de um override —
o admin precisa distinguir o que ele mesmo marcou do que o sistema derivou.

**Qualquer registro de trabalho novo limpa o override**, tanto pela rota do app quanto pela do
admin, no mesmo ponto em que `last_worked_at` é recomputado: uma visita recém-registrada é a
evidência mais forte que existe sobre a quadra, e mantê-la vermelha depois disso seria a interface
mentindo para quem acabou de trabalhar ali. **Apagar** um registro, ao contrário, **não** mexe no
override — apagar é o admin corrigindo o histórico, e adivinhar dali a intenção dele sobre a cor
erraria mais do que acertaria. A assimetria é deliberada, e é o que um refactor futuro mais
provavelmente quebra: `server/tests/integration/test_block_status_override_integration.py` existe
para pegar isso. Um reenvio de `log_id` já conhecido também não limpa nada, porque volta antes de
gravar. A interface do admin **diz na tela** que o forçado vale no mapa dele e no celular do
publicador e que o primeiro trabalho novo o desfaz — senão o admin acharia que o sistema desfez a
escolha dele sozinho.

### Designação de território
A designação é um **registro datado com histórico** (`TerritoryAssignment`), não um campo que se
sobrescreve — é o cartão S-13 em banco. Só o **admin** escreve nela; o app do publicador nunca.

As rotas vivem todas em `server/app/routers/admin_assignments.py`. Quatro delas ficam sob
`/admin/territories/{territory_id}/assignments`:

| Rota | O que faz |
|------|-----------|
| `GET ""` | o cartão do território: todos os períodos, mais recente primeiro (a aberta no topo) |
| `POST ""` (201) | designa a um publicador (`{"user_id": "<uuid>"}`), com `started_at` = agora |
| `POST "/complete"` | marca como concluído: fecha a designação em vigor e libera o território |
| `DELETE "/{assignment_id}"` (204) | apaga um registro do histórico de vez |

E há uma quinta, fora desse prefixo:

| Rota | O que faz |
|------|-----------|
| `GET /admin/assignments` | o histórico inteiro da congregação, mais recente primeiro, com o território embutido em cada registro (é o que a página **Histórico** do admin lê) |

Um prefixo pertence ao `APIRouter`, não à rota, então essa quinta rota tem um segundo `APIRouter`
(`flat_router`) no **mesmo arquivo** — manter o HTTP da designação num módulo só vale mais do que
uma pasta com um roteador por endereço.

As quatro primeiras têm **dois clientes** desde a spec 0012: a página Designações do admin desktop e
o `AssignmentPanel` do app admin. Nenhuma rota nova foi criada para o celular — mesmas rotas, mesmas
regras, mesma exigência de JWT de admin. A quinta (`GET /admin/assignments`) continua só no desktop,
porque a página Histórico não foi portada.

- **`PATCH /admin/territories/{id}/assignment` não existe mais** — foi removida junto com
  `TerritoryService.assign_to_user`. Designar e desdesignar deixaram de ser o mesmo `PATCH` com
  `null`, porque são eventos diferentes no cartão.
- **Designar grava a data de início.** Se já houver uma designação aberta, ela é **encerrada com a
  data de hoje** em vez de a operação ser recusada: no S-13 existem só duas datas por linha, então
  "devolveu" e "concluiu" são o mesmo evento, e exigir uma conclusão explícita antes custaria ao
  admin o clique único que ele tem para trocar de dirigente. A interface avisa antes de confirmar.
- **"Marcar como concluído" grava a data de conclusão e libera o território.** A projeção
  `assigned_user_id` é zerada na mesma chamada — consequência intencional: o publicador **perde na
  hora** o direito de marcar quadras ali. Território sem nada aberto responde 404.
- **Apagar um registro o remove do histórico de vez** (é o admin desfazendo o que não devia ter
  sido escrito, diferente de concluir, que preserva a linha). A projeção é **recalculada** a partir
  do que sobrou: apagar a designação aberta libera o território, apagar uma concluída não muda
  nada — sem caso especial no código.
- Um território tem **no máximo um publicador por vez** — garantido pelo índice único parcial
  `uq_territory_assignments_open`, não só pelo service.
- Território ou publicador de outra congregação, e id inexistente, respondem **o mesmo 404** — nunca
  403: um 403 confirmaria que o id nomeia algo real em outro lugar.
- Um publicador com `is_active = false` ainda **pode** ser designado: desativação revoga o acesso ao
  app, não o vínculo de responsabilidade registrado no admin.
- **A regra do app não mudou**: ela continua lendo `Territory.assigned_user_id` numa coluna só — o
  que mudou é que essa coluna passou a ser derivada da designação aberta.
- O publicador só pode **marcar uma quadra de um território designado a ele**. Tentar marcar fora
  disso responde **403** com o código `territory_not_assigned` — o bloco existe visivelmente na
  congregação do publicador, então a barreira aqui é de permissão, não de existência (diferente do
  404 de um bloco de outra congregação).
- **Reenvio de uma marcação já aceita não é reavaliado contra a designação.** Um `log_id` que já
  existe é confirmado direto (mesmo raciocínio já aplicado à checagem de relógio): a visita já é um
  fato aceito antes, e uma designação removida ou trocada depois não pode fazer o aparelho ficar
  retentando para sempre uma marcação que o servidor já gravou.

### Campanhas (spec 0017)
Só o **admin desktop** cria, edita, designa, conclui e apaga campanha (`/admin/campaigns`, em
`server/app/routers/admin_campaigns.py`). O app admin **consulta** (lista, territórios, publicadores,
períodos) e mostra "Campanha: <nome>" no lugar do dirigente; o app do publicador só lê e marca.

- **Designar** exige ao menos um publicador e abre um período com `started_at` do servidor. A
  designação individual aberta de cada território é concluída hoje — a interface lista antes quem
  será substituído. Território que já está em **outra** campanha ativa responde 409
  `territory_in_campaign`, nomeando território e campanha.
- **Trocar publicadores** do período aberto vale na próxima requisição do app.
- **Alterar os territórios** de uma campanha ativa tem efeito na hora: o que entra é substituído
  como acima; o que sai tem a linha da campanha concluída hoje e fica sem dirigente.
- **Concluir** fecha o período e todas as linhas abertas dos territórios com a mesma data; os
  territórios ficam sem dirigente e os publicadores perdem a marcação ali na hora. Concluída, a
  campanha pode ser designada de novo — abre outro período.
- **Apagar** campanha ativa responde 409 `campaign_active`. Apagar uma não ativa leva junto as linhas
  dela nos cartões S-13 (`CASCADE`); o trabalho das quadras (`BlockWorkLog`) fica.
- **Pelo cartão**, a linha de campanha não se edita, não se conclui e não se apaga (409
  `campaign_assignment`), e designar individualmente um território de campanha ativa responde 409
  `territory_in_campaign` — tudo isso se faz pela campanha.
- **Marcar quadra pelo app**: além do dirigente individual, todo publicador do período aberto da
  campanha que segura o território pode marcar qualquer quadra dele (`campaign_line_admits` em
  `repositories/territory_assignment.py`). Fora disso continua o 403 `territory_not_assigned`; o
  reenvio de `log_id` já aceito continua confirmado sem reavaliar campanha.
- **No app do publicador** a tela inicial tem a aba **Campanhas** (`GET /app/campaigns`: as
  campanhas ativas em que ele está), cacheada como os territórios; abrir uma leva o mapa ao modo
  campanha, com todos os territórios dela enquadrados e as quadras marcáveis.

### Demarcação de território
- O polígono precisa ser **válido e simples** (`ST_IsValid`, `ST_IsSimple`) — sem auto-interseção.
- Mínimo de 3 vértices distintos.
- **Territórios da mesma congregação não podem se sobrepor.** Encostar na divisa é permitido;
  invadir a área do vizinho não. Na prática: rejeitar quando
  `ST_Intersects(a, b) AND NOT ST_Touches(a, b)`.
- Territórios de congregações diferentes não são comparados entre si.

### Demarcação de quadra (block)
- Só é possível criar uma quadra **depois** que o território existe e tem demarcação.
- A quadra precisa estar **inteiramente dentro** da demarcação do território:
  `ST_Within(block.polygon, territory.boundary)`. Um vértice fora já invalida.
- Quadras do mesmo território não podem se sobrepor (mesma regra de `ST_Touches` acima).
- **Numeração**: o servidor sugere o próximo inteiro livre do território, e o admin pode
  sobrescrever. O número é único dentro do território.
- Alterar a demarcação de um território que já tem quadras precisa revalidar todas as quadras: se
  alguma ficar fora, a alteração é rejeitada com a lista das quadras afetadas.
- **Forçar o status** da quadra entra pelo `PATCH /admin/blocks/{block_id}` que já existia, no campo
  `status_override`, junto de `number` e `polygon` — não ganhou rota própria porque é mais um
  atributo da quadra, não outro recurso. Vale aqui a mesma distinção que `rotation_days` tem no
  `PATCH` do território: **campo ausente não toca a coluna** (um PATCH que só renumera não pode
  apagar o status que o admin forçou) e **campo nulo devolve a quadra ao automático**. Quem traduz
  as duas intenções é o router, por `model_fields_set`, para um sentinela que o service entende.

### Chave de aplicação (`X-App-Key`)
- Toda requisição precisa trazer o header `X-App-Key` com o valor de `APP_SECRET`. **Os três
  clientes mandam em toda chamada** — cada cliente HTTP (`admin/src/main/api-client.ts`,
  `app/src/data/api-client.ts`, `admin-app/src/data/api-client.ts`) injeta o header sozinho, e
  nenhuma tela ou caso de uso precisa saber disso.
- **`GET /health` é isento**, por rota e não por fallback: o healthcheck do deploy e o runtime do
  container chamam sem chave e precisam funcionar antes de qualquer cliente existir.
- Header ausente e header errado recebem **a mesma** resposta 401. Comparação com
  `secrets.compare_digest`.
- `APP_SECRET` vazio **desliga** o gate — é o que mantém os testes e o desenvolvimento local sem
  header — e o app emite WARNING no startup.
- **Isto não é autenticação.** A chave é estática e viaja dentro dos dois APKs e do binário desktop;
  quem tem qualquer um dos três extrai o valor — o TLS de produção protege o valor **em trânsito**,
  não dentro do pacote instalado. Serve para o servidor parar de responder a varredura automática, e
  só. Autorização continua sendo o JWT do admin e o token de app.

### App Android (do publicador)
Vale para `app/` e para as rotas `/app/*`. O **app admin** (`admin-app/`) é outro binário, usa as
rotas `/admin/*` com o JWT da congregação, e nada desta seção se aplica a ele.

- A **única** escrita permitida ao app é marcar quadra como trabalhada. Nada de território, quadra,
  usuário ou congregação é criado, editado ou apagado pelo app.
- Vincula-se pelo `access_code` individual; sem código válido e ativo, não há dados.
- Faz cache local dos territórios e quadras para funcionar sem sinal em campo. Os *tiles* do mapa
  ficam limitados ao que já foi carregado — isso é uma limitação conhecida, não um bug.
- **Marcar quadra exige o servidor.** A confirmação só vale quando `POST /app/blocks/{id}/worked`
  é aceito; sem rede, o app avisa e **não** marca nada. Não há fila local de marcações — decisão do
  dono do projeto em 2026-08-18, revertendo a fila offline original: uma quadra verde que existe só
  no aparelho é pior que um erro honesto, porque quem marcou acredita que o trabalho foi registrado.
  O `id` do log continua sendo gerado no cliente e enviado na requisição, como chave de idempotência.
- O cache local **de leitura** continua: territórios e quadras já baixados abrem sem rede.

### Atualização Automática dos Aplicativos Android (In-App Auto-Update)
Implementada na spec 0016 para ambos os apps Android (`app/` e `admin-app/`):

- **Verificação ao abrir:** Ao iniciar, o app consulta `GET /updates/latest?app=app|admin-app` em segundo plano com o header `X-App-Key`. A requisição não bloqueia a interface nem atrasa a abertura caso a rede esteja instável ou offline.
- **Detecção de nova versão:** Se o servidor reportar `version_code` estritamente superior ao do app instalado (`versionCode` do Android), um modal (`UpdateModal`) é exibido informando a versão e o `changelog`.
- **Atualização obrigatória vs. opcional:** Se o `versionCode` local for menor que `min_version_code` informado no manifesto, a atualização é obrigatória — o modal não exibe o botão de fechar/depois e impede o uso do app até que o pacote seja instalado. Se for maior ou igual, a atualização é opcional ("Depois" fecha o modal).
- **Download e instalação nativa via FileProvider:** O download do APK é realizado pelo módulo nativo Kotlin `ApkInstallerModule` em thread de fundo com relatório de porcentagem de progresso em tempo real (`onApkDownloadProgress`). Ao finalizar o download no cache privado do aplicativo, o instalador do Android é disparado diretamente via `Intent.ACTION_VIEW` com URI segura provida por `androidx.core.content.FileProvider`.
- **Servidor:** O diretório de releases é montado via volume Docker (`./releases:/app/releases`). Não requer banco de dados ou infraestrutura externa pesada; novos APKs e manifestos `version.json` enviados via SCP ficam disponíveis imediatamente.
