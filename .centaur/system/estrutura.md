# Estrutura do projeto

_Conteúdo movido sem alteração do `AGENTS.md` (schema 5.2.0) em 2026-12-19 pelo `update`._

## Estrutura do Projeto

Monorepo. O servidor está completo. O `admin/` está implementado — configuração inicial e, a partir
daí, **navegação por sidebar permanente** (Mapa / Designações / Histórico / Publicadores, com o nome da
congregação no topo e "Sair da congregação" no rodapé): o Mapa é a Home (mapa + lista de
territórios), **Designações** é a página própria da designação de território (mapa só com as
demarcações, sem quadras, o nome do dirigente sobreposto a cada território) ou numa tabela que
mostra em **toda linha** o dirigente e a data de **retirada** (o `assigned_since` que
`GET /admin/territories` devolve, derivado da designação aberta), com filtro por situação e
ordenação por território, retirada e último trabalho. Clicar num território abre um **modal**
(`TerritoryDetailDialog`): no topo, a designação em vigor com "Editar" e "Marcar como concluído"
sempre à mão; abaixo, as abas **Quadras** (`TerritoryBlocksTab` — ordenar por número ou por mais
tempo sem trabalho, e **marcar uma quadra ou várias selecionadas em nome do dirigente atual**, na
data escolhida; lançar em nome de outra pessoa continua no histórico de cada quadra),
**Designações** (designar e o cartão S-13 com editar/apagar em cada registro) e **Mapa** — e um botão **"Exportar para Excel"** gera um `.xlsx` com **uma aba por território**,
no estilo do S-13 (publicador, data de início, data de conclusão); a planilha é montada com
**`exceljs`** no main process (`admin/src/main/excel-export.ts`, que sanea e desduplica o nome da
aba dentro do limite de 31 caracteres do Excel) e sai **formatada** — larguras de coluna que
comportam nome e rótulo de data, título e cabeçalho em negrito (o cabeçalho ainda com fundo cinza),
bordas finas em toda a tabela, cabeçalho congelado e configuração de impressão que ajusta à largura
da página e repete o cabeçalho em cada uma — e é salva pelo `dialog.showSaveDialog` do Electron.
A mesma página tem ainda o **import/export do formulário oficial S-13-T**, que é coisa diferente da
planilha acima: exportar abre um modal onde se escolhe o **ano de serviço** (o padrão vem de
`getServiceYear` em `admin/src/shared/models.ts` — de setembro em diante já conta o ano seguinte) e
o **formato**, `DOCX` (o padrão) ou `XLSX`. O `.docx` é gerado em `admin/src/main/docx-handler.ts`,
que abre o modelo oficial `admin/resources/S-13_T_template.docx` com **`jszip`** e reescreve o
`word/document.xml` célula a célula, preservando o layout do formulário; o `.xlsx` é a segunda
planilha de `excel-export.ts` (`buildS13TWorkbook`), em paisagem, com as dez colunas e os dois
registros por território do S-13-T e o rodapé "S-13-T 01/22". Importar é o caminho de quem já tem o
cartão preenchido em papel digitalizado: `imports.s13tSelectAndPreview` abre um seletor de `.docx`,
`parseS13TDocx` extrai ano, territórios e designações, e o resultado é **casado com os territórios
que já existem** — por número, e por nome quando não há número — e devolvido como *preview* com os
contadores, antes de qualquer escrita. Só quando o admin confirma é que `imports.s13tExecute` grava (as linhas em ordem cronológica, **com as datas do documento** — cada `designate` é seguido de um `updateAssignment` —, pulando a linha que o cartão já tem e reabrindo ao final a designação que estava em vigor):
publicador que não existe é **criado pelo nome**, cada designação vira um `designate` e, se a linha
tiver data de conclusão, um `completeAssignment` em seguida; território sem correspondente é pulado,
e cada falha entra numa lista de erros devolvida ao final em vez de abortar o lote.
**Histórico** (spec 0008) é a página de consulta do histórico inteiro da congregação, numa chamada
só (`GET /admin/assignments`): os mesmos registros em **duas visões alternadas por um seletor** —
"Por dirigente" (cada publicador com as designações dele) e "Por território" (cada território com
quem passou por ele) —, mais um campo de **busca por nome** que filtra pelo nome de quem a visão
atual agrupa, e um botão de **apagar** em cada linha (com confirmação antes). Designar e concluir
continuam só em Designações, onde o mapa dá o contexto.
Publicadores tem busca por nome, contadores por situação e, em cada linha, **renomear**, gerar novo
código, desativar/reativar e **apagar** (spec 0011 — a confirmação avisa que o histórico da pessoa
fica, e uma recusa por designação aberta aparece com a mensagem do próprio servidor). Renomear é um
campo que abre na própria linha já preenchido com o nome atual; salvar sem mudar nada, ou com o
campo vazio, apenas fecha sem chamar o servidor. Cada território tem ainda uma
**página de configurações** (`TerritorySettingsScreen`, spec 0009), aberta pelo menu "⋮" da lista:
nome, **tempo de rotação** em dias (vazio = o padrão de 120, dito na própria interface, porque campo
vazio parece esquecimento), um resumo somente-leitura (quantas quadras, quantas vencidas pela
rotação em vigor, publicador designado, data da última visita), o **apagar território**, com a
mesma confirmação que antes vivia só na Home, e — desde a spec 0010 — a **tabela das quadras** do
território (número, status por extenso e última visita, ordenada por número, dizendo quando o status
é forçado). Clicar numa linha expande ali mesmo, sem sair da página, o `BlockWorkPanel`: o histórico
de trabalho daquela quadra, **adicionar** um registro (publicador + data, pelo `MarkWorkedForm`,
componente extraído da `HomeScreen` para não virar duas cópias), **apagar** um registro e **forçar o
status** para "Vencida", "Nunca trabalhada" ou de volta a "Automático". É de propósito que o painel
abra dentro da página: o admin percorre várias quadras seguidas sem ir e voltar. Ela continua não
desenhando nada — a demarcação é tarefa do `TerritoryEditorScreen`, e editar ou apagar o desenho da
quadra continua no menu dela no mapa da Home, assim como a `BlockHistorySheet`, a tela empurrada que
mostra o histórico de uma quadra a partir do mapa. As duas convivem: a `BlockHistorySheet` é o
caminho de quem já está com a quadra na frente, o `BlockWorkPanel` é o de quem está percorrendo o
território inteiro. Os editores de território e de quadra são telas empurradas
("← Voltar") em **layout lado a lado** (painel compacto à esquerda, mapa grande à direita); o de
quadra ainda sugere o próximo número da sequência após cada salvamento. Quando não há território
desenhado ainda, o mapa não tem onde ancorar: `admin/src/main/geocode.ts` procura um ponto
aproximado para a **cidade da congregação** na busca do **Nominatim** (OSM) e o mapa abre ali, em vez
de no meio do Brasil. Vive no main process pelo mesmo motivo que o `api-client.ts`: a política do
Nominatim pede um User-Agent identificando a aplicação, e um `fetch` de renderer não pode definir
esse header. Falha de qualquer tipo — sem resultado, sem rede, resposta malformada — resolve para
`null` em vez de estourar: é uma gentileza sobre onde o mapa abre, não algo que valha travar o app.
As nove telas são cobertas
por teste (Vitest + React Testing Library), assim como os dois componentes acima, mais o
roteamento/sidebar em `App.test.tsx`. O `app/` (React Native) também está implementado — ativação por código, dashboard,
mapa com MapLibre e localização em tempo real, marcação de quadra restrita ao território designado,
marcação sempre confirmada pelo servidor e cache local de leitura —, com as telas de
`presentation/` e as camadas de `domain/`/`data/`
cobertas por teste (Jest + `@testing-library/react-native`); só o componente que efetivamente
desenha o MapLibre nativo (`presentation/map/TerritoryMapView.tsx` e a tela que o compõe,
`presentation/screens/MapScreen.tsx`) não tem teste automatizado — ver "Testes" mais abaixo para o
porquê, e `app/README.md` para o passo de verificação manual em emulador/aparelho ainda pendente.
O `admin-app/` (spec 0012) é o mais novo dos três clientes, e está completo: configuração inicial
com nome, cidade e senha guardados no keystore, navegação e "Sair da congregação"
(`presentation/App.tsx`), e a **`DesignationsScreen`** como home — resumo de quantos territórios têm
dirigente, o mapa das designações, a lista com nome e dirigente de cada território (ou "Sem
dirigente") e um "Recarregar". Tocar num território, no mapa ou na lista, abre o `AssignmentPanel` —
o cartão S-13, com a designação em vigor, as anteriores, designar, concluir e apagar registro —, e
de cada linha se chega à `BlocksScreen`, as quadras do território ordenadas por número, com status
por extenso, última visita, o histórico de trabalho de cada uma e o formulário de marcar (publicador
+ data). As duas abrem **sobre** a lista, que continua montada por baixo: é o que faz uma designação
nova já estar refletida na linha quando o admin fecha o painel, sem sair e voltar da tela.

O mapa é `presentation/map/AssignmentsMapView.tsx`, e desde a spec 0013 ele **desenha as quadras**:
cada uma sai como polígono pintado pelo status — as mesmas três cores dos outros dois clientes,
`BLOCK_CATEGORY_COLOR` em `admin-app/src/domain/territoryMap.ts`, respeitando o `statusOverride` da
quadra e o `rotationDays` do território **dono** dela — com o número por cima, num `Marker` com
`<Text>` do React Native e não num `symbol` layer, pela mesma razão do app do publicador: o estilo é
raster puro, sem `glyphs`, e um servidor de fontes é o que escolher OSM + MapLibre existe para
evitar. O alvo do toque é o polígono inteiro, não só o número.

**Os rótulos de território ficam sempre visíveis no mapa, mesmo com as quadras à vista** —
decisão revertida em 2026-08-26 depois de um relato de campo: a spec 0013 os escondia quando havia
quadra desenhada (`shouldShowTerritoryLabels`, hoje removida), para o balão do dirigente não sentar
em cima dos números. Com uma congregação de 28 territórios, o efeito colateral pesou mais que o
problema que a regra resolvia — sem o rótulo o admin não sabia a qual território pertencia cada
grupo de quadras no mapa. O balão volta a aparecer sempre; a sobreposição ocasional com um número é
o preço aceito.

**No mapa principal, tocar num território (fora de uma quadra) abre a tela de quadras, não o cartão
S-13** — outra mudança do mesmo relato: no mapa o admin já está olhando as quadras, e a pergunta
natural ali é "o que já foi trabalhado", não "quem é o responsável". Designar continua alcançável
pela linha da lista, que abre o cartão S-13 como sempre, e agora tem também um atalho de "Marcar
como concluído" direto nela, ao lado da contagem de quadras do território. **Tocar numa quadra
continua abrindo o painel combinado** (`presentation/screens/BlockPanel.tsx`), sem mudança nenhuma
aqui: um lugar só com os dois níveis de ação entre os quais aquela quadra está. Em cima, a quadra —
status por extenso, o histórico de trabalho dela com um **apagar em cada registro**, e o formulário
de marcar como trabalhada. Embaixo, numa seção visualmente separada e rotulada com o nome do
território, o cartão S-13 dele: dirigente atual, designar, marcar como concluído e apagar registro
da designação. **A separação não é decoração**, e nem a frase que a acompanha: designar troca o
responsável pelo território **inteiro**, não pela quadra que o admin acabou de tocar — e ele chegou
ali dizendo "vou marcar esta quadra". O painel diz de quem é o escopo antes de oferecer o botão.
Nada é reescrito: a metade de cima é o `BlockWorkSection` que a `BlocksScreen` já usa, agora com a
capacidade de apagar que lá ele não tem, e a de baixo é o próprio `AssignmentPanel`.

A **tela de quadras** (`presentation/screens/BlocksScreen.tsx`) ganhou seu próprio mapa, do mesmo
jeito: um `AssignmentsMapView` recebendo só o território em vista (`[current]`), o que já desenha a
demarcação dele e suas quadras numeradas e coloridas sem nenhum código de mapa novo — o componente já
sabia desenhar o que recebesse. Tocar numa quadra ali abre a mesma seção que tocar na sua linha na
lista abre.

**Designar direto da lista** (2026-11-12): a linha de um território **livre** tem o atalho
"Designar", que abre a `QuickDesignateSheet` — escolher o publicador e confirmar, sem abrir o cartão
S-13. Trocar o dirigente de um território já designado continua no cartão, onde mora o aviso de que a
designação atual é encerrada. A lista também filtra por situação (Todos / Disponíveis / Em campo).

A **lista de territórios** é ordenada por `compareTerritoriesByNumber`
(`admin-app/src/domain/models.ts`), a mesma regra que o admin desktop já usa
(`admin/src/shared/models.ts`) — pelo número que o nome do território carrega por convenção
("Centro - N5"), não pela ordem alfabética do nome, senão "Casarotto -N28" lia antes de "Centro - N5"
só porque "C" vem antes de "C" do jeito errado. Nome sem número vai para o fim, alfabético entre si.

Todo o resto é coberto por
teste (Jest + `@testing-library/react-native`), com a mesma exceção de sempre para a view nativa do
MapLibre — o cálculo que dava para separar dela (centroide, cor, texto do rótulo, quais quadras são
desenháveis, se os rótulos aparecem) foi para
`admin-app/src/domain/territoryMap.ts`, com teste. O app usa a **logo e o ícone do produto**, os
mesmos do app do publicador — o ícone nas cinco densidades e a logo na tela de configuração inicial.
Ver `admin-app/README.md`, inclusive para o
pré-requisito de **JDK 17**, que esta máquina de desenvolvimento não tem: Jest, ESLint e `tsc` rodam
sem ele, nenhum build Android roda.

```
Territory map/
├── AGENTS.md
├── docker-compose.yml          # postgis + api (prod), api vinda do GHCR
├── docker-compose.dev.yml      # só o postgis, para desenvolvimento local
├── docker/
│   └── postgres/init/          # cria territory_map e territory_map_test com postgis
├── .github/
│   └── workflows/server.yml    # CI do servidor + build da imagem + deploy por SSH
├── .centaur/
│   ├── implements/status.md    # histórico de implementações
│   └── specs/index.md          # índice de specs planejadas
├── server/                     # FastAPI
│   ├── README.md               # comandos locais e os secrets a cadastrar no GitHub
│   ├── docker-entrypoint.sh    # alembic upgrade head e depois uvicorn
│   ├── app/
│   │   ├── main.py             # bootstrap da aplicação
│   │   ├── core/               # config, segurança, sessão do banco, rate limit, scheduler
│   │   ├── models/             # entidades SQLAlchemy
│   │   ├── schemas/            # DTOs Pydantic
│   │   ├── repositories/       # acesso a dados
│   │   ├── services/           # regras de negócio
│   │   ├── routers/            # endpoints HTTP
│   │   └── jobs/               # tarefas agendadas, também executáveis com python -m
│   ├── migrations/             # Alembic
│   ├── tests/
│   ├── pyproject.toml
│   └── Dockerfile
├── app/                         # React Native (CLI puro) + TypeScript — Android
│   ├── README.md               # como instalar, configurar o .env, rodar e gerar o .apk
│   ├── .env.example             # API_BASE_URL e APP_KEY, lidos em tempo de build via react-native-config
│   ├── android/                 # projeto nativo Android (único alvo; não há pasta ios/)
│   └── src/
│       ├── domain/              # entidades e funções puras: models.ts, blockColor.ts, assignment.ts
│       ├── data/                # api-client.ts, session-store.ts (react-native-keychain),
│       │                        # territory-cache.ts (AsyncStorage)
│       └── presentation/        # screens/ (ActivationScreen, DashboardScreen, MapScreen), map/
│                                # (TerritoryMapView com MapLibre, territoryFilter.ts), App.tsx
├── admin-app/                   # React Native (CLI puro) + TypeScript — Android, o admin em campo
│   ├── README.md               # como rodar, empacotar, o JDK 17 e o que este app não faz
│   ├── .env.example             # API_BASE_URL e APP_KEY, lidos em tempo de build via react-native-config
│   ├── android/                 # projeto nativo Android (com.territorymapadmin; não há pasta ios/)
│   └── src/
│       ├── domain/              # entidades e funções puras: models.ts, assignment.ts, blockColor.ts,
│       │                        # blockStatusLabel.ts, territoryMap.ts
│       ├── data/                # api-client.ts, credentials-store.ts (react-native-keychain),
│       │                        # session.ts (reautenticação silenciosa no 401)
│       └── presentation/        # screens/ (SetupScreen, AssignmentPanel, BlocksScreen), map/
│                                # (AssignmentsMapView com MapLibre), App.tsx
└── admin/                      # Electron + React + TypeScript — desktop (sem domain/; veja Arquitetura de Camadas)
    ├── README.md               # como rodar, como configurar o .env e o aviso do SmartScreen/Gatekeeper
    ├── electron-builder.yml    # empacotamento local: dmg/zip (mac), nsis (Windows), AppImage/tar.gz (Linux)
    ├── .env.example             # API_BASE_URL e APP_KEY, lidos pelo main process via dotenv
    ├── resources/              # ícone do app e S-13_T_template.docx, o modelo oficial da exportação
    └── src/
        ├── main/                # processo principal: fala com a API (api-client.ts), guarda as
        │                        # credenciais com safeStorage (credentials-store.ts), sessão com
        │                        # reautenticação silenciosa (session.ts), as planilhas (excel-export.ts),
        │                        # o S-13-T em Word (docx-handler.ts), a geocodificação da cidade
        │                        # (geocode.ts) e os handlers de IPC
        ├── preload/             # ponte contextBridge — único lugar que expõe window.api ao renderer
        ├── renderer/            # React: telas (screens/), mapa editável (map/, com Leaflet-Geoman
        │                        # confinado a um único arquivo), providers
        └── shared/              # tipos e regras puras usados por main e renderer: modelos, geometria,
                                  # erros de API, contrato de IPC (ipc-contract.ts)
```
Testes ficam co-localizados dentro de `src/` (`*.test.ts`/`*.test.tsx`), não numa pasta `test/` à
parte — ver "Testes" mais abaixo para o porquê.

`app/`, `admin-app/` e `admin/` são três projetos TypeScript independentes, sem pacote compartilhado
entre eles — cada um tem sua própria cópia da lógica que só ele usa (`app/src/domain/`,
`admin-app/src/domain/` e `admin/src/shared/`). Nenhum dos três depende de `packages/core`, que não
existe mais no monorepo.
