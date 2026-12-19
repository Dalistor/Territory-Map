# Visão geral do Territory Map

_Conteúdo movido sem alteração do `AGENTS.md` (schema 5.2.0) em 2026-12-19 pelo `update`._

## Visão Geral

Aplicativo para gerenciar **territórios de pregação das Testemunhas de Jeová**.

O sistema mapeia territórios (áreas geográficas atribuídas a uma congregação) e as quadras
numeradas dentro deles, exibindo tudo sobre um mapa real.

São quatro partes:

| Parte | Público | O que faz |
|-------|---------|-----------|
| **Servidor** | — | API REST, dono das regras de negócio e da validação geométrica |
| **App Android** (React Native) | Publicadores em campo | Abre e já mostra a posição do usuário no mapa, com os territórios e quadras da congregação desenhados por cima. Permite **marcar uma quadra como trabalhada**, sempre dentro de um território designado a quem está usando. |
| **Admin** (Electron desktop) | Responsável pelos territórios na congregação | Desenha as demarcações dos territórios, marca, numera e **apaga** as quadras, cadastra os publicadores e acompanha o que já foi trabalhado. Fala direto com o servidor. Roda em Windows, Linux e macOS. |
| **App Admin** (React Native, Android — specs 0012 e 0013) | O mesmo responsável pelos territórios, agora **em campo** | O subconjunto do admin que faz sentido no celular: ver quem está com cada território (mapa com as demarcações **e as quadras**, numeradas e coloridas pelo status, + lista), abrir o cartão S-13 de um território, **designar**, **marcar como concluído**, **apagar um registro** da designação, **lançar que uma quadra foi trabalhada** (escolhendo o publicador e a data) e **apagar um registro de trabalho** errado. Fala direto com o servidor, com a mesma credencial do desktop. |

**O que o app admin não faz, e continua só no desktop.** É recorte de propósito, não pendência:
desenhar ou editar demarcação de território e de quadra (e apagar qualquer uma das duas); cadastrar,
desativar ou apagar publicador e gerar código de acesso — ele **lê** a lista para poder escolher um
dirigente ou o autor de uma marcação, mas não a gerencia; forçar o `status_override` de uma quadra; criar, editar, designar, concluir ou apagar uma
**campanha** (spec 0017 — ele só as consulta);
a página de Histórico da congregação inteira; e todo o import/export S-13/T em DOCX e XLSX.

**Apagar registro de trabalho deixou de estar nessa lista** (spec 0013). Era o caso mais próximo da
fronteira e caiu para o lado do celular pelo motivo mais simples: é a correção que acompanha o
marcar, e quem lança trabalho errado em campo precisa desfazer em campo, não na volta para casa. As
outras continuam onde estão — desenho pede tela grande, e gerir publicador ou forçar status é
decisão de mesa.

Duas ações do admin merecem destaque porque destroem dado:

- **Apagar uma quadra** leva o histórico de trabalho dela junto — `block_work_logs.block_id` é
  `ON DELETE CASCADE`, então isso é literal, não hipótese. A confirmação na tela diz isso com todas
  as letras antes de perguntar.
- **Sair da congregação** apaga nome, cidade e senha **deste computador** — ou **deste aparelho**, no
  app admin — e devolve o app à tela de configuração inicial. É o caminho para trocar de congregação
  ou corrigir uma senha digitada errado, sem precisar mexer no keystore do sistema operacional. Nada
  é tocado no servidor: os territórios, as quadras e os publicadores continuam lá, e digitar as
  credenciais de novo devolve o acesso.

**Uso pessoal: o admin não tem tela de login no dia a dia.** É uma instalação de uma congregação
só. Na primeira abertura o app pede nome, cidade e senha **uma única vez**, guarda os três
criptografados em disco via `safeStorage` do Electron e autentica sozinho dali em diante; ao receber
401 (o JWT dura 12h), ele refaz o login em silêncio e repete a requisição. Quem usa nunca mais vê a
tela. **O app admin faz exatamente o mesmo no celular**, trocando o `safeStorage` pelo keystore do
Android (`react-native-keychain`, em `admin-app/src/data/credentials-store.ts`) e o
`main/session.ts` pelo `data/session.ts` — mesmo login silencioso, mesma retentativa única no 401,
mesmo `CredentialsRejectedError` devolvendo à configuração inicial quando a senha muda no servidor.

**A congregação continua existindo no servidor, e isso é de propósito.** Ela é a única barreira de
escopo da API: todo dado é filtrado por `congregation_id` derivado do token, e as rotas de escrita
exigem esse token. Removê-la deixaria as rotas de admin protegidas só pelo `X-App-Key` — que viaja
dentro do binário e é extraível — num servidor publicado na internet. Como o mecanismo já está
pronto e testado, mantê-lo custa zero e é o que impede que quem achar o endereço apague tudo.

**Sem cadastro feito pelo publicador.** Quem cadastra é o admin, e só pelo **desktop**: ali ele
preenche o **nome da pessoa**, o sistema gera um **código de acesso individual**, e ele entrega esse
código àquela pessoa. Na primeira abertura o publicador informa só o código — sem nome, sem senha, sem conta — e
o app guarda o vínculo no dispositivo. Como o código é individual, o admin sempre sabe quem é cada
usuário e quem trabalhou cada quadra. Só o admin tem senha.

## Stack Técnica

| Camada | Tecnologia |
|--------|-----------|
| Servidor | Python 3.12+, FastAPI, SQLAlchemy 2.x **síncrono** + psycopg 3, Pydantic v2, Alembic, uv |
| Banco | PostgreSQL 16 + **PostGIS** |
| Geometria (Python) | Shapely / GeoAlchemy2 |
| Auth | JWT (`python-jose`) + hash de senha com **bcrypt** (`passlib`) |
| Mapas | **OpenStreetMap** — `@maplibre/maplibre-react-native` (MapLibre Native) nos dois apps Android; `react-leaflet`/Leaflet no admin desktop. Sem chave de API, sem billing. |
| App (Android) | **React Native (CLI puro, sem Expo) + TypeScript**, React Navigation para navegação, `react-native-keychain` (token) e `AsyncStorage` (cache de mapa) |
| App Admin (Android) | **React Native (CLI puro, sem Expo) + TypeScript**, React Navigation, `react-native-keychain` (nome, cidade e senha da congregação), `@react-native-community/datetimepicker` (a data da marcação). Sem `AsyncStorage`: não há cache offline. |
| Admin (desktop) | **Electron + React + TypeScript**, Leaflet + **Leaflet-Geoman** para desenhar/editar polígono, `safeStorage` (Electron) para as credenciais, **`exceljs`** (no main process) para as planilhas `.xlsx` e **`jszip`** para ler e escrever o `.docx` do S-13-T |
| Infra | Docker + Docker Compose em um Ubuntu |
| CI/CD | GitHub Actions → deploy do servidor por SSH. Os três clientes não têm CI: os builds (`electron-builder`, `./gradlew assembleRelease` nos dois apps) são sempre locais |

> O admin trocou de Flutter para Electron em 2026-08-08 porque esta máquina não compila
> `flutter build macos` sem o Xcode completo, e o build local em Electron já era um caminho
> validado em outro projeto do autor. **Arquitetura de processo do admin:** o processo **main**
> é o único que fala com a API e guarda credenciais; o **renderer** (React) nunca vê senha nem
> token — só chama `window.api.*`, exposto pelo **preload** via `contextBridge`, com
> `contextIsolation: true`, `nodeIntegration: false` e `sandbox: true`.

> **O app trocou de Flutter para React Native na spec 0005 (2026-08-17), por escolha do dono do
> projeto** — não por uma limitação técnica encontrada, como no caso do admin. Consequência direta:
> `packages/core`, o pacote Dart compartilhado que só o app Flutter usava, perdeu o único cliente e
> foi removido do monorepo na mesma spec (Task 12), junto com `.github/workflows/core.yml`. O app em
> TypeScript não tem com quem compartilhar código Dart; sua lógica própria vive em
> `app/src/domain/` e `app/src/data/`, sem pacote separado — mesma decisão de fundo já tomada para o
> admin (`admin/src/shared/` em vez de depender de `packages/core`), agora estendida ao segundo
> cliente.

> **`admin-app/` é projeto novo, não uma tela a mais dentro de `app/` (spec 0012, 2026-08-23).** O
> app do publicador se autentica por código descartável e não tem senha nenhuma; pôr a senha da
> congregação dentro do binário que o publicador instala inverteria a separação que o próprio
> servidor faz entre `/app/*` e `/admin/*`. São dois APKs, dois `applicationId`
> (`com.territorymapapp` e `com.territorymapadmin`) e dois públicos — e, como os ids diferem, os
> dois convivem instalados no mesmo aparelho, que é o caso de quem cuida dos territórios e também
> sai em campo. Também **sem pacote compartilhado** com `app/` ou `admin/`, pela terceira vez pela
> mesma razão: `admin-app/` tem sua própria `src/domain/`.

## Contexto Extra

- **Território** é a área atribuída a um grupo de publicadores; **quadra** (*block*) é o quarteirão
  numerado dentro dele, que é a unidade real de trabalho em campo. A numeração das quadras
  frequentemente já existe em papel — por isso ela é editável, e não gerada de forma imutável.
- O admin é uma pessoa só por congregação, sem perfil técnico. A interface de desenho precisa ser
  tolerante: desfazer, arrastar vértice, e mensagem clara quando a regra bloqueia.
- Territórios são trabalhados em **ciclos**: a ideia é cobrir todos e recomeçar. Por isso "última
  vez trabalhada" é a informação mais útil do sistema no dia a dia — é o que diz para onde ir hoje.
  Vale destacar visualmente no mapa a quadra que está há mais tempo sem visita.
- Volume esperado é pequeno: dezenas de territórios e centenas de quadras por congregação.
