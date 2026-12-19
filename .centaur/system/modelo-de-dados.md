# Modelo de dados

_Conteúdo movido sem alteração do `AGENTS.md` (schema 5.2.0) em 2026-12-19 pelo `update`._

## Modelo de Dados

Coordenadas sempre em **WGS84 (SRID 4326)**, no par `(latitude, longitude)`.
Nas APIs de mapa e no GeoJSON a ordem é `[longitude, latitude]` — atenção à inversão.

**`GEOMETRY`, não `GEOGRAPHY`.** As regras do projeto são predicados topológicos (`ST_Within`,
`ST_Touches`, `ST_Intersects`) e o PostGIS só os oferece para `geometry` — em `geography` existem
apenas `ST_Intersects`, `ST_Covers` e `ST_DWithin`. Predicado topológico independe de projeção, então
`geometry(4326)` dá o resultado correto. Quando for preciso **área ou distância em metros**, aí sim
converter na hora: `boundary::geography`. Índice GIST em toda coluna geométrica.

Um território é **sempre uma área contígua** — `POLYGON`, nunca `MULTIPOLYGON`. Se a região tiver
partes desconexas, são territórios diferentes.

### Congregation
| Campo | Tipo | Notas |
|-------|------|-------|
| `id` | UUID | PK |
| `name` | str | |
| `city` | str | |
| `password_hash` | str | bcrypt |
| `created_at` | datetime | |

Único composto em `(name, city)`.

### User
O publicador. Criado **pelo admin**, nunca pelo app.

| Campo | Tipo | Notas |
|-------|------|-------|
| `id` | UUID | PK |
| `congregation_id` | UUID | FK → Congregation |
| `name` | str | o nome que o admin digitou no cadastro |
| `access_code` | str? | **único global** enquanto existe, curto (8 caracteres, alfabeto sem `0/O/1/I/L` — a fonte única é `ACCESS_CODE_ALPHABET` em `app/core/security.py`; não reescreva a string em outro lugar). Fica **nulo** depois de usado ou expirado. |
| `access_code_expires_at` | datetime? | `created_at + 24h` |
| `activated_at` | datetime? | nulo enquanto nenhum código foi resgatado; atualizado a cada novo resgate |
| `token_version` | int | começa em 0, `+1` a cada resgate. Invalida o token do aparelho anterior. |
| `is_active` | bool | `false` revoga o acesso sem apagar o histórico |
| `created_at` | datetime | |

O código é individual, então **ele já identifica a congregação** — não existe mais código de
congregação.

O `access_code` é **descartável**: serve uma única vez, vale 24 horas e é apagado da linha assim
que cumpre a função. O que dura é o token do app guardado no aparelho. Índice único parcial em
`access_code WHERE access_code IS NOT NULL`.

### Territory
| Campo | Tipo | Notas |
|-------|------|-------|
| `id` | UUID | PK |
| `congregation_id` | UUID | FK → Congregation |
| `name` | str | único dentro da congregação |
| `boundary` | `GEOMETRY(POLYGON, 4326)` | a demarcação do território |
| `assigned_user_id` | UUID? | FK → User, nullable, `ON DELETE SET NULL`. **Derivado** da designação aberta em `TerritoryAssignment`. |
| `rotation_days` | int? | `INTEGER NULL`. Duração do ciclo de rotação do território, em dias. Nulo = **usa o padrão de 120 dias**. |
| `created_at` | datetime | |

`rotation_days` é a única regra do sistema que o admin configura por território: passado esse
número de dias sem visita, a quadra volta a aparecer como vencida no mapa. **Nulo não é "faltando
preencher"** — é o valor semanticamente correto para quem nunca precisou de outro ritmo, e os dois
clientes o traduzem para os mesmos 120 dias que já aplicavam antes de a coluna existir. Por isso a
migration que a criou (`a1c7e4f92b83`) **não faz backfill** e não define `server_default`: gravar
120 em toda linha diria que alguém escolheu 120, e ninguém escolheu. Faixa aceita quando presente:
1 a 3650 dias (de um dia a dez anos) — zero e negativo são bug de cliente, não configuração.

`assigned_user_id` é **1:N do lado do publicador, não do território**: um território tem no máximo
um publicador designado por vez, mas um publicador pode ter vários territórios designados ao mesmo
tempo (ex.: quem dirige um grupo). `SET NULL`, não `CASCADE` — apagar ou desativar o publicador
nunca apaga o território, só solta a designação.

**`assigned_user_id` é projeção, não fonte de verdade** — mesmo papel que `Block.last_worked_at`
tem em relação ao `BlockWorkLog`. Quem manda é a designação **aberta** em `TerritoryAssignment`; a
coluna é cache de leitura, recalculado pelo `AssignmentService` a cada designar/concluir/apagar
(`_refresh_assigned_user`). Ela sobrevive porque é o que a regra do app lê numa coluna só
(`WorkLogService`), sem precisar consultar o histórico a cada marcação.

### TerritoryAssignment
Um período em que um publicador foi responsável por um território — uma linha do cartão S-13.

| Campo | Tipo | Notas |
|-------|------|-------|
| `id` | UUID | PK |
| `territory_id` | UUID | FK → Territory, `ON DELETE CASCADE` |
| `user_id` | UUID | **Sem FK.** UUID solto do publicador que dirigiu o território |
| `user_name` | str | `String(120)`, `NOT NULL`. O nome copiado no momento em que a designação foi aberta |
| `started_at` | datetime | quando a designação começou (relógio do servidor, nunca do cliente) |
| `completed_at` | datetime? | **nulo = designação aberta**; preenchido = virou histórico |
| `created_at` | datetime | |

Índices: `ix_territory_assignments_territory_started` em `(territory_id, started_at DESC)` — a
ordem em que o painel e a planilha leem o cartão — e **`uq_territory_assignments_open`**, índice
único **parcial** em `territory_id WHERE completed_at IS NULL`: é o banco, e não só o service,
garantindo **no máximo uma designação aberta por território**, mesmo com duas requisições
simultâneas.

Apagar o território leva o histórico junto (`CASCADE`), pela mesma razão das quadras: o registro só
significa alguma coisa em relação à área que descreve. Já apagar o **publicador** não leva nada:
veja "O nome na linha, em vez da FK" logo abaixo de `BlockWorkLog`.

A migration que criou a tabela (`d3ab774c1b2f`) **zera `territories.assigned_user_id`** e não faz
backfill: as designações que existiam não tinham data de início, e inventar uma poria data errada
no que vira histórico. O admin redesigna pela tela, com a data correta.

### Campaign (spec 0017)
Um grupo de territórios trabalhado por vários publicadores ao mesmo tempo — o caso da campanha
especial, em que a congregação inteira cobre uma região em vez de cada dirigente cuidar do seu.

| Tabela | Campos | Notas |
|--------|--------|-------|
| `campaigns` | `id`, `congregation_id`, `name`, `created_at` | `(congregation_id, name)` único |
| `campaign_territories` | `campaign_id`, `territory_id` | PK composta, as duas FKs `CASCADE` |
| `campaign_designations` | `id`, `campaign_id`, `started_at`, `completed_at` | um **período** da campanha; índice único parcial `uq_campaign_designations_open` (no máximo um aberto por campanha) |
| `campaign_designation_publishers` | `campaign_designation_id`, `user_id` (sem FK), `user_name` | quem está designado no período; nome copiado, como em "O nome na linha, em vez da FK" |

**A linha de campanha mora no cartão S-13.** Designar a campanha conclui (com a data de hoje) a
designação individual aberta de cada território dela e abre, em `territory_assignments`, uma linha
com `campaign_designation_id` preenchido e `user_id`/`user_name` nulos. Foi escolhido assim porque
`uq_territory_assignments_open` já garante **uma designação aberta por território** — então "a
campanha substitui o dirigente", "território em no máximo uma campanha ativa" e "nada de designação
individual durante a campanha" são garantidos pelo banco sem índice novo, e o cartão ganha a linha
sem código de leitura à parte. O preço: `territory_assignments` passou a admitir linha sem autor,
fechada pelo CHECK `ck_territory_assignments_author` (`campaign_designation_id IS NOT NULL OR
(user_id IS NOT NULL AND user_name IS NOT NULL)`). Nenhuma linha antiga violava isso, então a
migration (`f4a9c2d71e36`) não faz backfill. Os DTOs de designação devolvem exatamente um de
`user` e `campaign`, e os clientes escrevem "Campanha: <nome>" onde haveria o dirigente — inclusive
na planilha e no S-13-T.

`Territory.assigned_user_id` continua projeção, e fica **nulo** durante a campanha: a permissão de
marcar dos designados vem da linha aberta, não da coluna.

### Block
| Campo | Tipo | Notas |
|-------|------|-------|
| `id` | UUID | PK |
| `territory_id` | UUID | FK → Territory |
| `number` | int | único dentro do território |
| `polygon` | `GEOMETRY(POLYGON, 4326)` | o contorno da quadra |
| `last_worked_at` | datetime? | **derivado** do `BlockWorkLog` mais recente. Nulo = nunca trabalhada. |
| `status_override` | str? | `VARCHAR(16) NULL`, restrito a `overdue` ou `never` por CHECK (`ck_blocks_status_override`). O status que o **admin forçou** para a quadra. Nulo = derive a cor dos registros. |
| `created_at` | datetime | |

`last_worked_at` é cache de leitura, não fonte de verdade: quem manda é o `BlockWorkLog`. Recalcular
sempre que um log for inserido ou removido — nunca escrever nele direto a partir de um endpoint.

`status_override` (spec 0010) é a exceção que o admin liga à mão quando sabe algo que os registros
não contam — a quadra está para ser trabalhada, ou o que está lá não vale mais. **Nulo não é
"faltando preencher"**: é "derive a cor dos registros de trabalho, como sempre", que é exatamente o
comportamento de toda quadra que já existia. Por isso a migration que criou a coluna **não faz
backfill** e não define `server_default` — gravar um status em toda linha diria que alguém escolheu
um, e ninguém escolheu. O CHECK só admite os dois estados que o admin pode forçar: não existe
forçar "recente", porque um registro de trabalho novo já produz isso, e a ausência é o caminho de
volta.

**A coluna não substitui `last_worked_at`, convive com ela.** O `BlockWorkLog` continua sendo a
verdade sobre **quem esteve lá e quando**; o override só diz **como pintar**. São perguntas
diferentes, e é por isso que forçar a cor não inventa visita nenhuma — o caminho alternativo, criar
um registro antigo para deixar a quadra laranja, foi descartado porque exigiria nomear um publicador
que nunca esteve ali, e registro falso é pior que uma coluna a mais.

### BlockWorkLog
Registro de que uma quadra foi trabalhada. Append-only pelo app.

| Campo | Tipo | Notas |
|-------|------|-------|
| `id` | UUID | PK |
| `block_id` | UUID | FK → Block |
| `user_id` | UUID | **Sem FK.** UUID solto de quem trabalhou a quadra |
| `user_name` | str | `String(120)`, `NOT NULL`. O nome copiado no momento em que o registro foi gravado |
| `worked_at` | datetime | quando a quadra foi concluída |
| `created_at` | datetime | quando o registro chegou ao servidor (pode diferir de `worked_at` por causa do offline) |

Índice em `(block_id, worked_at DESC)`.

### O nome na linha, em vez da FK

Vale para as **duas** tabelas de histórico — `BlockWorkLog` e `TerritoryAssignment`. Antes da spec
0011 as duas apontavam para `users` com `ON DELETE RESTRICT`, justamente para que o histórico não
perdesse a pessoa em silêncio; a consequência é que o banco recusava apagar qualquer publicador que
já tivesse trabalhado uma quadra ou aparecido num cartão S-13 — ou seja, todo mundo que importava.

A intenção continua a mesma, o mecanismo é outro: **a linha guarda o nome**, copiado no momento em
que ela é escrita, e o `user_name` é `NOT NULL` pela mesma razão que `user_id` sempre foi
obrigatório — registro sem autor não serve para nada. Assim o histórico não depende mais de a pessoa
continuar existindo para ser legível. `user_id` sobrevive como UUID **sem constraint**: serve para
agrupar "por dirigente" enquanto o publicador existe, e vira um id órfão inofensivo depois que ele é
apagado, porque quem responde "quem foi" é o nome ao lado. As relationships `BlockWorkLog.user` e
`TerritoryAssignment.user` deixaram de existir junto com as FKs — sem chave estrangeira elas seriam
um join que o banco não garante, devolvendo `None` exatamente no caso que a mudança existe para
resolver. Os DTOs continuam com o mesmo `{id, name}` aninhado de sempre, só que montado no router a
partir de `user_id` + `user_name`; nenhuma tela e nem o app perceberam a troca.

Duas consequências foram aceitas de propósito:

- **O nome é uma fotografia.** Renomear um publicador não reescreve o que já foi gravado — o
  histórico fica com o nome que a pessoa tinha no dia. É o preço de desnormalizar, e é exatamente
  o que faz o registro sobreviver à exclusão dela.
- **Dois homônimos ficam indistinguíveis** no histórico depois que um dos dois é apagado. Enquanto
  ambos existirem, o `user_id` sem FK ainda os separa.

A migration (`e7b34c1d5a80`) **faz backfill** a partir de `users` antes de derrubar as FKs. A aplicação
está em uso com dados reais; registros novos preservam o nome no momento da escrita, e os registros
existentes foram preenchidos antes da remoção das constraints. É o oposto do que as migrations de
`d3ab774c1b2f` e `a1c7e4f92b83` fizeram, e pela razão contrária: lá o dado correto não existia para
ser copiado; aqui ele existia.

### "Último trabalho" de um território (2026-11-12)

O que as listas de território mostram como "último trabalho" é **o mais recente entre dois fatos**,
comparados por dia de calendário: o último `BlockWorkLog` do território (`last_work`) e a última
**devolução** do cartão S-13 (`last_completed_at`, a maior `completed_at` de `territory_assignments`,
devolvida pelas rotas `/admin/territories`). Só o registro de quadra subestimava a data: quem devolve
o território sem marcar quadra por quadra — o cartão de papel, a campanha — trabalhou mesmo assim. No
mesmo dia vence o registro de quadra, que diz também quem trabalhou. A regra é a função pura
`territoryLastWorked`, em duas cópias idênticas (`admin/src/shared/models.ts` e
`admin-app/src/domain/models.ts`). **A cor da quadra não muda**: ela continua vindo só dos registros.

### Divergências em relação ao brief inicial (e o porquê)

1. **`TerritoryDemarcationPoint` com `pointParent` foi removida.** Uma lista ligada de pontos para
   ordenar os vértices de um polígono é frágil (permite ciclos, órfãos e listas abertas) e não é
   consultável geometricamente. Em vez disso, a demarcação é uma coluna `POLYGON` do PostGIS. A API
   continua recebendo e devolvendo uma **lista ordenada de pontos** — para o admin, nada muda; muda
   só a persistência, que ganha índice espacial e validação nativa.
2. **`Block.px, py` virou um polígono.** Um par de coordenadas é um ponto, não dá para destacar uma
   quadra no mapa com ele. A quadra é um polígono com no mínimo 3 vértices.
3. **Senha em bcrypt, não SHA.** SHA é rápido por design, o que é exatamente o que não se quer em
   hash de senha — um ataque de dicionário offline testa bilhões de SHA por segundo. bcrypt tem
   custo configurável e salt embutido. Mesmo esforço de implementação (`passlib`), sem downside.
4. **O código de acesso é do `User`, não da `Congregation`.** Como o admin gera um código por
   pessoa, esse código já identifica a congregação — um código de congregação seria redundante e
   impediria saber quem trabalhou cada quadra.
5. **"Última vez trabalhada" virou tabela, não só coluna.** Uma coluna sobrescrita perde o
   histórico e não sobrevive ao offline: dois publicadores podem marcar a mesma quadra sem rede e
   sincronizar depois. Com `BlockWorkLog`, os dois registros coexistem e `last_worked_at` é o
   máximo entre eles — nada se perde e não há conflito para resolver.
