# Arquitetura

_Conteúdo movido sem alteração do `AGENTS.md` (schema 5.2.0) em 2026-12-19 pelo `update`._

## Arquitetura e Decisões Técnicas

- **Servidor é a única fonte de verdade das regras geométricas.** O admin pode dar feedback visual
  otimista enquanto o usuário desenha, mas nenhuma validação vive só no cliente.
- **PostGIS em vez de validar tudo em Python.** As regras do projeto são todas geoespaciais
  (dentro-de, sobrepõe, próximo-de). PostGIS resolve isso com índice espacial; Shapely fica para
  pré-validações baratas antes de tocar o banco.
- **SQLAlchemy síncrono, não async.** O volume é de dezenas de requisições por dia e as regras são
  transacionais e sequenciais. Async traria complexidade de driver com PostGIS sem ganho algum
  aqui, e deixaria os testes mais difíceis. FastAPI roda endpoint `def` em threadpool sem problema.
- **OpenStreetMap em vez de Google Maps.** Gratuito, sem chave nem conta de billing, e cobre
  polígonos, marcadores e rótulos numerados — tudo que o caso de uso pede. Respeitar a
  [política de uso dos tiles](https://operations.osmfoundation.org/policies/tiles/) do OSM:
  definir um User-Agent identificando o app e não fazer *bulk download*.
- **MapLibre Native (`@maplibre/maplibre-react-native`) nos dois apps, não `react-native-maps`.**
  Mesma decisão de fundo do Leaflet no admin: `react-native-maps` é feito para o Google Maps SDK
  (chave de API, billing, dependência de Google Play Services), o oposto do que o projeto escolheu.
  MapLibre Native desenha tiles raster crus (a mesma URL de tile do OSM que o admin usa) sem depender
  de nenhum provedor comercial.
- **Monorepo.** Os quatro projetos compartilham o contrato da API; versionar junto evita que os três
  clientes fiquem fora de sincronia com o servidor.
- **Electron no admin, não mais Flutter.** Decisão revertida em 2026-08-08 (ver a nota no início da
  Stack Técnica): esta máquina de desenvolvimento não compila `flutter build macos` sem o Xcode
  completo, e o dono do projeto já tinha um caminho de build local em Electron validado em outro
  projeto próprio. O argumento original a favor do Flutter (uma linguagem só, pacote compartilhado,
  sem a superfície de segurança do Electron) parou de valer quando o build passou a ser local e sem
  CI — o preço do `contextIsolation`/preload/IPC deixou de ser opcional.
- **React Native no app, não mais Flutter.** Decisão da spec 0005 (2026-08-17, ver a nota no início
  da Stack Técnica) — escolha do dono do projeto, não uma limitação técnica como no caso do admin.
  `packages/core`, o pacote Dart que só o app Flutter usava, foi removido em consequência: o app em
  TypeScript não tem com quem compartilhar código Dart, e sua lógica própria fica em
  `app/src/domain/` sem pacote separado, mesma decisão já tomada para `admin/src/shared/`.
- **Risco assumido na lib de edição de mapa.** Leaflet-Geoman é a lib de terceiro para
  desenhar/editar o polígono (arrastar vértice, arrastar ponto intermediário para inserir, remover
  vértice). O editor está confinado a `admin/src/renderer/map/PolygonEditorLayers.tsx`, o único
  arquivo do projeto que a importa — mesmo princípio de isolamento que o Flutter antigo aplicava a
  `flutter_map_line_editor`/`flutter_map_dragmarker`, para o caso de precisar trocar a lib depois.
- **O undo do editor não depende da biblioteca de mapa.** `admin/src/renderer/map/usePolygonEditor.ts`
  é um controller puro (sem Leaflet/Geoman) que tira um snapshot **antes** de cada mutação —
  adicionar ponto, mover ponto, remover ponto, limpar —, não só ao adicionar; é o que faz desfazer
  depois de um arraste restaurar o estado de antes do arraste, e não de antes do último ponto
  adicionado. A camada visual (`PolygonEditorLayers.tsx`) só traduz eventos do Geoman em chamadas ao
  controller, nunca muta o estado direto. Não mexa nisso sem rodar
  `admin/src/renderer/map/usePolygonEditor.test.ts`. *Snapping* continua não existindo.
- **Multi-tenant por congregação.** Todo dado é escopado por `congregation_id`, sempre derivado do
  token — nunca aceito como parâmetro vindo do cliente.
- **Dois tipos de token, com poderes bem diferentes.** O JWT do admin expira rápido e pode tudo
  dentro da congregação; o token do app não expira e só pode ler e registrar trabalho. Rotas
  separadas (`/admin/*` e `/app/*`) com dependências de autenticação distintas, para que um token
  de app nunca alcance um endpoint de escrita do admin por descuido de roteamento.
- **O token do app não é stateless.** Como ele vale para sempre, cada requisição precisa conferir
  no banco que o usuário está ativo e que o `token_version` do payload bate com o da linha. É uma
  consulta por request — no volume deste projeto, irrelevante, e é o que permite revogar acesso e
  trocar de aparelho de verdade. Um token sem essa checagem seria irrevogável.
- **O código de acesso é efêmero por design.** Uso único, 24 horas, apagado da linha ao ser
  resgatado. Credencial que não persiste não vaza depois: um dump do banco não devolve acesso a
  ninguém, e a janela de ataque é de um dia.
- **Trabalho registrado é log, não estado.** `Block.last_worked_at` é projeção; a verdade é a
  sequência de eventos. Isso é o que torna a sincronização offline trivial — eventos concorrentes
  se somam em vez de conflitar.

## Arquitetura de Camadas

### Servidor (FastAPI) — camada obrigatória

| Camada | Pasta | Responsabilidade | Proibido |
|--------|-------|------------------|----------|
| Models | `server/app/models/` | Entidades SQLAlchemy, colunas, relacionamentos | Regra de negócio, query, HTTP |
| Schemas (DTOs) | `server/app/schemas/` | Contratos de entrada/saída, validação de forma (tipos, tamanho, formato) | Regra de negócio, acesso a banco |
| Repositories | `server/app/repositories/` | Queries, ORM, chamadas PostGIS | Regra de negócio, HTTP, autorização |
| Services | `server/app/services/` | Regras de negócio e orquestração | SQL cru fora do repositório, `Request`/`Response`, `HTTPException` |
| Routers | `server/app/routers/` | Receber requisição, autenticar, chamar service, devolver resposta | Regra de negócio, query direta |
| Jobs | `server/app/jobs/` | Tarefa agendada ou de linha de comando: abrir sessão, chamar service, comitar, logar | Regra de negócio, query direta, HTTP |
| Core | `server/app/core/` | Config, sessão do banco, segurança, dependências, rate limit, scheduler | Regra de negócio de domínio |

**Direção da dependência:** `router → service → repository → model`. Nunca o inverso.
Um job é um router sem HTTP: mesma posição na cadeia (`job → service → repository → model`), mesma
regra de só orquestrar. É também um dos dois lugares — o outro é o router — onde ler o relógio é
permitido; o service recebe a leitura por `now_provider`.
DTOs só nas bordas (router ↔ service); repositório trabalha com models.
Serviço não conhece HTTP: sinaliza erro com exceção de domínio, e o router traduz para status code.

### App (React Native)

| Camada | Pasta | Responsabilidade | Proibido |
|--------|-------|------------------|----------|
| Presentation | `app/src/presentation/` | Telas, navegação (React Navigation), o componente de mapa (MapLibre) | Chamada HTTP direta, regra de negócio |
| Domain | `app/src/domain/` | Entidades e funções puras (cor da quadra, "é meu território?", filtro do mapa) | Dependência de React Native, HTTP ou armazenamento |
| Data | `app/src/data/` | Cliente HTTP (`api-client.ts`), `react-native-keychain` (token, `session-store.ts`), `AsyncStorage` (cache do mapa `territory-cache.ts`) | Widget, lógica de apresentação |

**Direção:** `presentation → domain ← data`. O domínio não depende de ninguém — mesma direção já
documentada quando o app era Flutter; a troca de stack na spec 0005 não mudou essa decisão, só a
linguagem. Sem gerenciador de estado externo (Redux/Zustand): o volume de telas é pequeno e o estado
é quase todo "o que o servidor respondeu", então hooks + Context bastam.

### App Admin (React Native)

As mesmas três camadas de `app/`, com um acréscimo em `data/`: aqui mora também a sessão que guarda
a credencial e refaz o login sozinha — o papel que no desktop é do `main/`.

| Camada | Pasta | Responsabilidade | Proibido |
|--------|-------|------------------|----------|
| Presentation | `admin-app/src/presentation/` | Telas, navegação (React Navigation), o mapa das designações (MapLibre) | Chamada HTTP direta, `react-native-keychain`, regra de negócio |
| Domain | `admin-app/src/domain/` | Entidades e funções puras (cor e rótulo da quadra, designação aberta, centroide/rótulo do mapa) | Dependência de React Native, HTTP ou armazenamento |
| Data | `admin-app/src/data/` | Cliente HTTP (`api-client.ts`), credenciais no keystore (`credentials-store.ts`), sessão com reautenticação silenciosa no 401 (`session.ts`) | JSX, lógica de apresentação |

**Direção:** `presentation → domain ← data`, a mesma de `app/`. A `session` é a única coisa que a
presentation chama para escrever, e nenhuma tela conhece token, senha ou `fetch` — mesma promessa
que o renderer do Electron tem ao só falar com `window.api`. **Sem cache offline, de propósito:** o
app do publicador cacheia leitura porque trabalha sem sinal em campo, mas o admin escreve o tempo
todo (designar, concluir, marcar), e um cache de escrita seria a fila offline que o dono do projeto
já rejeitou em 2026-08-18. Sem rede, o app avisa e não faz nada.

### Admin (Electron)

Quatro camadas, ainda sem `domain/` — é a mesma decisão de antes, adaptada ao processo duplo do
Electron em vez de reaberta.

| Camada | Pasta | Responsabilidade | Proibido |
|--------|-------|------------------|----------|
| Main | `admin/src/main/` | Fala com a API (`api-client.ts`), guarda as credenciais com `safeStorage` (`credentials-store.ts`), a `session` com reautenticação silenciosa no 401 (`session.ts`), registra os handlers de IPC | JSX/React, conhecer o DOM |
| Preload | `admin/src/preload/` | Expõe `window.api` via `contextBridge`, um método por canal, 1:1 com `shared/ipc-contract.ts` | Qualquer lógica além de repassar para `ipcRenderer.invoke` |
| Renderer | `admin/src/renderer/` | Telas, mapa editável (Leaflet-Geoman confinado a um arquivo), providers/estado React | Chamada HTTP direta, `ipcRenderer` direto, conhecer `api-client`, `session` ou `safeStorage` — só fala com `window.api` |
| Shared | `admin/src/shared/` | Tipos e regras puras usados por Main e Renderer: modelos, geometria (`geo.ts`), erros de API, contrato de IPC | Módulo `electron`, DOM, chamada de rede |

**Por que não existe `domain/` aqui.** Toda a regra de negócio continua vivendo no servidor —
validação geométrica, sobreposição, numeração de quadra, geração de código — isso não mudou com a
troca de stack. O que mudou é quem desempenha o papel do antigo `data/`: é o **Main**, que fala com
a API e só repassa o resultado pelo IPC, sem decidir nada de negócio no caminho. O **Renderer** é
Presentation pura — não sabe que existe HTTP, token ou arquivo de credenciais, só conhece
`window.api`. Um caso de uso no admin ainda seria um repasse de uma linha sobre o cliente da API,
uma camada que só custaria arquivo; a camada que paga o próprio custo continua sendo a que fala com
a API de verdade (agora Main, antes `data/`), porque é a interface que os testes substituem por um
fake, sem HTTP nem uma janela Electron real. Se algum dia aparecer regra que seja de fato do
cliente, aí sim cabe reabrir `domain/`.

A reautenticação vive em `main/session.ts`, não na tela: nenhuma tela deve saber que o token
expira. O caminho é `ApiErrorException.isUnauthorized` → refaz o login com as credenciais guardadas
→ repete a ação **uma vez**. Falhando de novo, lança `CredentialsRejectedException`, que o IPC
serializa para o renderer poder distinguir do resto e voltar à tela de configuração inicial —
provavelmente a senha mudou no servidor.
