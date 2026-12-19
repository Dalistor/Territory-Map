# Testes

_Conteúdo movido sem alteração do `AGENTS.md` (schema 5.2.0) em 2026-12-19 pelo `update`._

## Testes

| Item | Servidor | App (React Native) | App Admin (React Native) | Admin (Electron) |
|------|----------|---------------------|---------------------------|-------------------|
| Framework | pytest | Jest + `@testing-library/react-native` | Jest + `@testing-library/react-native` | Vitest + React Testing Library |
| Rodar tudo | `cd server && pytest` | `cd app && npm test` | `cd admin-app && npm test` | `cd admin && npm test` |
| Rodar um arquivo | `pytest tests/services/test_territory_service.py` | `npx jest src/presentation/screens/DashboardScreen.test.tsx` | `npx jest src/presentation/screens/BlocksScreen.test.tsx` | `npx vitest run src/renderer/screens/HomeScreen.test.tsx` |
| Cobertura | `pytest --cov=app --cov-report=term-missing` | `npx jest --coverage` | `npx jest --coverage` | `npx vitest run --coverage` |
| Local e nome | `server/tests/**/test_*.py` | `app/src/**/*.test.ts(x)`, co-localizado | `admin-app/src/**/*.test.ts(x)`, co-localizado | `admin/src/**/*.test.ts(x)`, co-localizado |
| Meta | **100% nos services** (regras de negócio), 80% geral | uma tela, um teste; `domain/` e `data/` cobertos por fake de rede/armazenamento (nunca `AsyncStorage`/keychain reais); a view nativa do MapLibre (`presentation/map/TerritoryMapView.tsx`, `presentation/screens/MapScreen.tsx`) é risco assumido sem teste automatizado — mesmo caso do Leaflet-Geoman do admin, verificada rodando `npm run android` num emulador/aparelho | uma tela, um teste; `domain/` e `data/` cobertos por `fetch` injetado e keychain mockado; a view nativa do MapLibre (`presentation/map/AssignmentsMapView.tsx`) é a mesma exceção sem teste automatizado, e por isso todo cálculo dela mora em `domain/territoryMap.ts`, esse sim testado | uma tela, um teste de componente; `main/` coberto por fake das dependências do Electron (`safeStorage`, `fetch`, `ipcMain`) |

**Por que os clientes fogem do `test/` espelhado que o servidor usa.** Arquivo `*.test.ts(x)` ao
lado do código, não numa pasta paralela, é a convenção do próprio ecossistema Vitest/Vite (admin) e
Jest/React Native (`app/` e `admin-app/`) — seguir o padrão da ferramenta em vez de forçar o
espelhamento à moda do servidor economiza atrito com qualquer gerador ou plugin que espere esse
layout.

**TDD é obrigatório em toda regra de negócio do servidor** — validação geométrica, login,
numeração de quadras. Espelhe a estrutura de `app/` dentro de `tests/`.

**`server/tests/integration/` é a exceção ao espelhamento** — não corresponde a nenhuma pasta de
`app/`, porque o que ela testa são os fluxos ponta a ponta (caminho completo, troca de aparelho,
isolamento entre congregações, integridade da demarcação, revogação), não uma camada. Sobem o app
FastAPI real sobre o PostGIS real e criam por HTTP tudo que a API permite criar; a congregação é a
única linha escrita direto no banco, porque não existe endpoint que a crie. O conftest próprio
(`tests/integration/conftest.py`) sobrescreve `get_session` reproduzindo o contrato de produção —
commit no sucesso, rollback na falha —, então cada requisição é uma transação de verdade e um 422
comprovadamente não deixa nada gravado.

**Nome de arquivo de teste é único no servidor inteiro.** As pastas de `tests/` não são pacotes
(não há `__init__.py`), então dois arquivos de mesmo basename em pastas diferentes fazem o pytest
abortar a coleta. Espelhar `app/` no nome, e não só na pasta: `tests/core/test_geo.py` e
`tests/schemas/test_geo_schemas.py`, `tests/services/test_user_service.py`.

`app/src/domain/` e `admin-app/src/domain/` são código puro (sem `react-native`), pelo mesmo motivo
que já valia para `packages/core` quando o app era Flutter: lógica compartilhada (cor e rótulo da
quadra, "é meu território?", filtro do mapa, designação aberta) testável em milissegundos, sem
emulador nem janela. É onde o TDD do lado cliente vale a pena — mesmo padrão de
`admin/src/shared/geo.ts` no admin.

**Como mockar:**
- **Banco**: as regras geométricas dependem do PostGIS de verdade — teste os services contra um
  PostGIS real em container (`docker-compose.dev.yml`), cada teste dentro de uma transação com
  rollback. Não mocke geometria; um fake de `ST_Within` testa o fake, não a regra.
  As fixtures estão em `server/tests/conftest.py`: `session` (transação revertida no fim de cada
  teste), `engine` (banco de teste migrado uma vez por execução) e `make_congregation`. O conftest
  aponta o processo inteiro para `TEST_DATABASE_URL`, então nenhum teste alcança o banco de
  desenvolvimento — basta pedir a fixture `session`.
- **Repositórios**: em teste de service que *não* seja geométrico, use fake in-memory implementando
  a mesma interface — não `MagicMock` solto.
- **Relógio**: injete um provider de tempo; nunca chame `datetime.now()` direto no service.
- **HTTP nos clientes**: cliente da API por trás de interface, com implementação fake nos
  testes — nunca um emulador Android ou uma janela Electron real. No `app/` e no `admin-app/`, o
  cliente (`data/api-client.ts`) é testado com um `fetch` fake injetado; no `admin-app/`, os testes
  de `data/session.ts` recebem fakes do cliente e do store, pelo mesmo desenho.
  No admin desktop, o cliente (`main/api-client.ts`) é local ao projeto, e os testes de
  `session.ts`/`ipc-handlers.ts` recebem um fake dele por injeção.
- **Armazenamento nos apps**: `react-native-keychain` (o token, no `app/`; nome, cidade e senha, no
  `admin-app/`) e `AsyncStorage` (cache do mapa, só no `app/`) são mockados nos testes de `data/` —
  nunca o keystore ou o armazenamento reais do aparelho, e a senha nunca aparece num `console.*`.
