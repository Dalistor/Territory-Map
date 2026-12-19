# Territory Map

## Visão Geral
Gestão de territórios de pregação das Testemunhas de Jeová: territórios e quadras numeradas sobre mapa
OpenStreetMap. Monorepo com quatro projetos: `server/` (FastAPI + PostgreSQL/PostGIS, dono das regras),
`admin/` (Electron desktop do responsável), `app/` (React Native Android do publicador) e `admin-app/`
(React Native Android do responsável em campo, recorte do desktop). Visão completa, públicos, stack e
o que cada cliente faz ou não faz: [.centaur/system/visao-geral.md](.centaur/system/visao-geral.md).
Estrutura de pastas e telas: [.centaur/system/estrutura.md](.centaur/system/estrutura.md).

## Comandos essenciais
- Banco (servidor e testes): `docker compose -f docker-compose.dev.yml up -d` — PostGIS com
  `territory_map` e `territory_map_test`; recriar com `down -v`.
- Servidor: `cd server && cp .env.example .env && uv sync && uv run alembic upgrade head && uv run uvicorn app.main:app --reload`
  · testes `uv run pytest` (um arquivo: `uv run pytest tests/services/test_territory_service.py`)
  · lint `uv run ruff check . && uv run ruff format .`
- Admin: `cd admin && npm install && npm run dev` · `npm test` (um: `npx vitest run src/renderer/screens/HomeScreen.test.tsx`)
  · build local `npm run build:mac|build:win|build:linux`.
- App / App Admin: `cd app` ou `cd admin-app` · `npm test` (um: `npx jest <arquivo>`) · `npm run lint`
  · `npm run typecheck` (só `admin-app`; no `app`, `npx tsc --noEmit`) · `npm run android` · release `cd <projeto>/android && ./gradlew assembleRelease`.
- Bootstrap de congregação (não há rota HTTP): `docker compose exec api python -m app.jobs.create_congregation "Nome" "Cidade"`.

Ambiente, deploy (GitHub Actions → GHCR → VPS), backup e builds: [.centaur/system/operacao.md](.centaur/system/operacao.md).

## Armadilhas
- Testes do servidor exigem o PostGIS do `docker-compose.dev.yml` no ar; não mocke geometria.
- Nome de arquivo de teste é único em `server/tests/` inteiro (sem `__init__.py`): basename repetido aborta a coleta.
- `.env` de `app/` e `admin-app/` é lido em tempo de **build** (`react-native-config`): mudou, rode `npm run android` de novo. O `admin/.env` é lido em execução; sem `APP_KEY`, tudo responde 401.
- Esta máquina não tem JDK 17: nenhum comando Gradle roda; Jest, ESLint e `tsc` rodam. Nenhuma tela do `admin-app` foi vista rodando.
- A cor da quadra está duplicada de propósito em `admin/src/renderer/map/blockColor.ts`, `app/src/domain/blockColor.ts` e `admin-app/src/domain/blockColor.ts`: mexeu em um, mexa nos três.
- Ordem de coordenadas: PostGIS/GeoJSON `(lon, lat)`, Leaflet/MapLibre `(lat, lon)`. Converta só pelo tipo `LatLng` (`admin/src/shared/geo.ts`, `app/src/domain/models.ts`, `admin-app/src/domain/models.ts`).
- Migrations sobem sozinhas no entrypoint do container no deploy, sem confirmação; só via Alembic, nunca DDL manual.
- O gate da CI falha se `server/app/services/` sair de 100% de cobertura.

## Recuperação de contexto
Priorize busca e símbolos do editor. Graphify é opcional para relações amplas; consulte `.centaur/graphify/graph.json` pelo adaptador da skill apenas quando útil. Confirme fontes atuais. Não indexe automaticamente após mudanças. Decisões e documentação gerada ficam em `.centaur/`; código e testes comprovam comportamento.

Detalhes sob demanda em `.centaur/system/`: [modelo de dados](.centaur/system/modelo-de-dados.md),
[regras de negócio](.centaur/system/regras-de-negocio.md) (designação, quadras, campanhas, S-13/S-13-T,
`X-App-Key`), [arquitetura e decisões](.centaur/system/arquitetura.md), [testes](.centaur/system/testes.md),
[convenções e cuidados](.centaur/system/convencoes.md), [pontos em aberto](.centaur/system/pontos-em-aberto.md).

## Memória de decisões e mudanças
Backend `files` em `.centaur/workspace.json`: histórico em `.centaur/implements/status.md` e specs em
`.centaur/specs/index.md`. Memória histórica não substitui código, testes, regras ou o estado das specs.

## Contratos e realização
Contratos em `.centaur/contracts/<id>/vNNN.json` definem o comportamento desejado e a autonomia. Estado em `.centaur/state/` e evidências em `.centaur/evidence/` registram a realização; o ciclo normativo de `graphify` define formatos e gates. Contratos aprovados são versionados, não reescritos. Antes de editar, consultar apenas as regras e limites pertinentes. Checklist de spec não comprova comportamento. Consulte specs, fontes e evidências diretamente no terminal. Apresente resultado, validação e próxima ação com links; detalhes ficam nos registros.

## Arquitetura de Camadas
- **Servidor:** `router → service → repository → model` (jobs na posição do router). Regra de negócio
  só em `services/`; service não conhece HTTP (exceção de domínio, traduzida no router); DTOs só nas
  bordas; relógio só no router/job, injetado no service por `now_provider`.
- **app/ e admin-app/:** `presentation → domain ← data`. `domain/` puro, sem React Native/HTTP/storage;
  tela não chama HTTP nem keychain. `admin-app` sem cache offline, de propósito.
- **admin/ (Electron):** só o `main/` fala com a API e guarda credenciais; `preload/` repassa 1:1 com
  `shared/ipc-contract.ts`; `renderer/` só conhece `window.api`. `contextIsolation`, sem `nodeIntegration`, `sandbox`.
  Leaflet-Geoman confinado a `admin/src/renderer/map/PolygonEditorLayers.tsx`.
- Regras geométricas vivem no servidor (PostGIS); o cliente nunca é a única validação.

Tabelas e justificativas: [.centaur/system/arquitetura.md](.centaur/system/arquitetura.md).

## Testes
pytest no servidor (`server/tests/`, espelhando `app/`; `tests/integration/` ponta a ponta sobre PostGIS
real); Vitest + RTL no `admin/`; Jest + RNTL em `app/` e `admin-app/`, co-localizados como `*.test.ts(x)`.
TDD obrigatório em regra de negócio do servidor; meta 100% em `services/` (gate da CI). Pontos vitais:
isolamento por `congregation_id`, validação geométrica (sobreposição, quadra dentro do território),
autenticação/revogação de token e código de acesso, designação e marcação de quadra, cascata ao apagar
quadra. Nos clientes, rede e armazenamento por fake injetado (nunca keychain/AsyncStorage reais); views
nativas do MapLibre são risco assumido sem teste, com o cálculo em `domain/`. Reutilize testes
existentes; teste novo só para falha concreta em ponto vital sem proteção; baixo impacto, verificação
proporcional. Detalhes: [.centaur/system/testes.md](.centaur/system/testes.md).

## Vocabulário e Idioma do Código
Código, arquivos, commits e comentários em **inglês**; documentação em `.centaur/` e conversa em
**português**. Python `snake_case`; TS `lowerCamelCase`/`PascalCase`, arquivos `kebab-case.ts` em
`main/`, `preload/`, `shared/`, `data/` e `PascalCase.tsx` para telas. Termos: território (*territory*),
quadra (*block*, unidade de trabalho), publicador (*user*), designação (*assignment*, com dirigente),
registro de trabalho (*block work log*), campanha (*campaign*), congregação (*congregation*, o tenant),
S-13/S-13-T (cartão e formulário oficiais de designação). Glossário completo nas
[regras de negócio](.centaur/system/regras-de-negocio.md) e no [modelo de dados](.centaur/system/modelo-de-dados.md).

## Regras e Restrições
- **Nunca aceitar `congregation_id` do cliente**: sempre derivado do token. Rotas `/admin/*` (JWT) e `/app/*` (token do app) com dependências distintas.
- Senha só com bcrypt, nunca em log ou resposta. `access_code` é credencial: nunca em URL, log ou erro; comparação com `secrets.compare_digest`; inexistente, expirado e usado respondem igual.
- Credenciais da congregação só em `safeStorage` (desktop) ou keystore Android via `react-native-keychain` (`admin-app`), nunca em texto puro, `AsyncStorage` ou log — nem em teste.
- Localização do publicador fica no dispositivo; `BlockWorkLog` guarda só quem, qual quadra e quando.
- Rotas públicas (`/app/activate`, `/auth/login`) com rate limit por IP; em produção, uvicorn com `--proxy-headers`.
- Erros de domínio são exceções próprias; mensagens ao admin dizem o que fazer. Um arquivo por entidade em cada camada. ESLint sem warning ignorado.
- Apagar quadra apaga o histórico dela (`ON DELETE CASCADE`): a confirmação deve dizer isso.

Demais convenções e cuidados (tiles do OSM, binários sem assinatura, payload de polígono):
[.centaur/system/convencoes.md](.centaur/system/convencoes.md).

Carregue `clean-code` e as referências pertinentes ao planejar, implementar ou revisar código. Preserve o modo TDD/direto e validação proporcional definidos pelo Centaur. As instruções do usuário e deste projeto prevalecem. Consulte `.clean/` se existir, sem escrevê-lo nestes fluxos.

## Módulos e Equipe
Modo individual (dalistor), escopo único `master`.
Consulte `.centaur/workspace.json` para escopos, caminhos e responsáveis. Specs ficam nos diretórios configurados; implementações seguem o backend de memória, preservando os diretórios legados; leia seus índices sob demanda e confirme status nos READMEs canônicos. Use IDs qualificados para specs. Várias specs independentes podem coexistir no mesmo escopo; antes de editar, reserve a spec e registre a posse dos arquivos conforme o contrato de equipe da skill. Consolide índices e estado compartilhado serialmente.

## Implementações
Atualizado automaticamente pelas skills `/tdd` e `/implement`.
Veja `.centaur/implements/status.md` para o histórico completo e `.centaur/specs/index.md` para as
specs planejadas.

---
_Documentação centaur — schema `5.3.0`, atualizada em `2026-12-19`. Atualize com `/update`._
