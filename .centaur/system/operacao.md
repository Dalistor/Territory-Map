# Operação: rodar e fazer deploy

_Conteúdo movido sem alteração do `AGENTS.md` (schema 5.2.0) em 2026-12-19 pelo `update`._

## Como Rodar

O servidor, o admin, o `app/` e o `admin-app/` (React Native) já sobem.

**Banco (necessário para servidor e testes):**
```bash
docker compose -f docker-compose.dev.yml up -d
```
Sobe o PostGIS em `localhost:5432` já com os databases `territory_map` e `territory_map_test`, com
a extensão habilitada nos dois. O script que faz isso é `docker/postgres/init/`, e ele só roda em
volume vazio — se precisar recriar os bancos, `docker compose -f docker-compose.dev.yml down -v`.

**Servidor:**
```bash
cd server && cp .env.example .env && uv sync
uv run alembic upgrade head
uv run uvicorn app.main:app --reload
```
API em `http://localhost:8000`, docs em `/docs`, healthcheck em `/health`.
Lint: `uv run ruff check .` e `uv run ruff format .`.

**Stack completa em container (produção):**
```bash
cp server/.env.example .env    # na raiz; ajuste o host do banco para `db`
docker compose up -d
```
O `docker-compose.yml` **não constrói** a imagem: puxa `ghcr.io/dalistor/territory-map-server:latest`,
publicada pela CI. Defina `API_IMAGE` no `.env` para fixar um SHA ou apontar para outra imagem. O
container roda `alembic upgrade head` no entrypoint antes de subir o uvicorn — não há passo de
migração separado no deploy. Detalhes em `server/README.md`.

**App (Android):**
```bash
cd app && npm install
cp .env.example .env    # preencha API_BASE_URL e APP_KEY
npm run android
```
Exige um emulador Android já em execução ou um aparelho físico com depuração USB habilitada.
Builda e instala o app de debug, e sobe o Metro (o bundler do RN) automaticamente. `.env` é lido em
tempo de **build** via `react-native-config` — editar o arquivo exige parar e rodar `npm run
android` de novo, não há *hot reload* dele. Alvo Android apenas, sem pasta `ios/`. Detalhes em
`app/README.md`.

**App Admin (Android):**
```bash
cd admin-app && npm install
cp .env.example .env    # preencha API_BASE_URL e APP_KEY
npm run android
```
Mesmas condições do `app/`: emulador em execução ou aparelho com depuração USB, `.env` lido em tempo
de **build** pelo `react-native-config`, alvo Android apenas. **Exige JDK 17**, que esta máquina de
desenvolvimento não tem hoje — `npm test`, `npm run lint` e `npm run typecheck` rodam sem ele, mas
nenhum comando de Gradle roda. Detalhes em `admin-app/README.md`.

**Admin (desktop):**
```bash
cd admin && npm install && npm run dev
```
Sobe uma janela Electron de verdade com hot reload: `main`/`preload` recompilam e a janela reinicia
quando esse código muda, e o `renderer` (React) atualiza por HMR do Vite. Antes da primeira vez,
copie `admin/.env.example` para `admin/.env` e preencha `API_BASE_URL` e `APP_KEY` — ver "Chave de
aplicação" mais abaixo para o que `APP_KEY` precisa valer.

## Como Fazer Deploy

**Servidor** — VPS Ubuntu com Docker, deploy automático por **GitHub Actions**
(`.github/workflows/server.yml`).

| Job | Quando | O que faz |
|-----|--------|-----------|
| `test` | `push` e `pull_request` que toquem `server/**` ou o workflow | PostGIS real como service container, `ruff check`, `ruff format --check`, `alembic upgrade head`, `pytest --cov`, e um portão que **falha se `app/services/` sair de 100%** |
| `build-and-deploy` | `push` na `main` ou `workflow_dispatch`, depois do `test` | Buildx com cache de layers, publica no **GHCR** com as tags `latest` e o SHA; sincroniza o compose para a VPS; roda `docker compose pull && up -d && image prune -f`; verifica `127.0.0.1:$API_PORT/health` com 30 tentativas |

**Ambiente em produção:** VPS `76.13.160.146`, diretório `/opt/territory-map`. A API é alcançada de
fora em **`https://territorymap.dalistor.com.br`** — é esse o valor de `API_BASE_URL` dos clientes,
e o `GET /health` responde `200 {"status":"ok"}` por lá. O container continua escutando **só em
`127.0.0.1:8000`**; quem termina o TLS e encaminha para essa porta é o nginx do host.

**O que viaja para a VPS:** só o `docker-compose.yml` e o `docker/postgres/init/`. A aplicação chega
como imagem do GHCR — o código-fonte nunca é enviado. O `--delete` do rsync é escopado a `docker/`,
então o `.env` de produção, que mora um nível acima, está fora do alcance dele por construção.

**Migrations** não são aplicadas de fora: quem faz isso é o `server/docker-entrypoint.sh`, dentro do
container, antes do uvicorn. Uma migration destrutiva sobe junto com o deploy, sem confirmação.

**Ensaiar sem tocar na VPS:** Actions → `server` → Run workflow → marcar `dry_run`. Ele simula o
rsync e pula build, rollout e health check.

**Credenciais** — GitHub Environment **`production`**, restrito à branch `main`: secrets
`SSH_PRIVATE_KEY` e `SSH_KNOWN_HOSTS`; variables `SSH_HOST`, `SSH_USER`, `SSH_PORT`, `DEPLOY_PATH`.
Já cadastrados. Host/usuário/porta são variables de propósito, para aparecerem no log e tornarem
falha de conexão legível. Rotação e revogação em `server/README.md`; detalhes em
`.centaur/implements/0023/`.

**Não há rollback automático.** Voltar é reverter o commit, ou fixar
`API_IMAGE=ghcr.io/dalistor/territory-map-server:<sha>` no `.env` da VPS e subir à mão.

**Bootstrap de uma instalação nova.** Não existe rota HTTP que crie congregação — cadastro aberto
deixaria qualquer um criar tenant no servidor alheio. O caminho é um job dentro do container:

```bash
docker compose exec api python -m app.jobs.create_congregation "Nome" "Cidade"
```

A senha é pedida no terminal (nunca como argumento, que ficaria no histórico do shell e na lista de
processos); `CONGREGATION_PASSWORD` no ambiente serve para execução não interativa. Mínimo de 12
caracteres.

**Backup.** `docker/backup.sh` roda por cron do root às 03:00, faz `pg_dump` comprimido em
`/opt/territory-map/backups`, mantém 14 dias e apaga dump vazio em vez de deixá-lo parecendo
backup. Fica **fora** de `docker/`, que o deploy espelha com `--delete`. É cópia local: sobrevive a
migration ruim, tabela derrubada e volume corrompido — não à perda do host. Levar para fora da
máquina é passo separado, ainda não feito.

**Firewall:** `ufw` ativo, só 22, 80 e 443. A porta 8000 do container escuta apenas em `127.0.0.1`,
que é para onde o nginx do host aponta.

**O proxy reverso com TLS existe** — o aviso que este documento trazia sobre "API exposta em HTTP
puro na porta 8000" ficou desatualizado e foi reescrito aqui (spec 0012, Task 14). O tráfego dos
clientes vai criptografado até `territorymap.dalistor.com.br`, e a 8000 nunca esteve aberta no
firewall. **O que continua valendo do aviso antigo:**

⚠️ Atrás de proxy, servir o uvicorn com `--proxy-headers` e apontar `FORWARDED_ALLOW_IPS` para o IP
do proxy. O rate limit é chaveado por `request.client.host`; sem isso, toda requisição parece vir do
nginx e todos os chamadores dividem um balde só — o primeiro que errar a senha tranca a congregação
inteira.

⚠️ **Não há backup do volume `postgis_data` fora da máquina.** O `docker/backup.sh` faz `pg_dump`
local (acima), que sobrevive a migration ruim e tabela derrubada, mas não à perda do host.

**Admin** — sem CI. `.github/workflows/admin-release.yml` foi removido junto com o admin em Flutter
que ele compilava, e não ganhou substituto: o build é sempre **local**, com
[`electron-builder`](https://www.electron.build/) (configurado em `admin/electron-builder.yml`),
documentado em `admin/README.md`:

```bash
npm run build:mac    # gera .dmg e .zip em admin/dist/
npm run build:win    # gera o instalador NSIS em admin/dist/
npm run build:linux  # gera .AppImage e .tar.gz em admin/dist/
```

Cada comando roda o build do `electron-vite` (que inclui `tsc --noEmit`) e depois empacota para o
alvo.

**A configuração não é mais compilada junto com o binário.** `API_BASE_URL` e `APP_KEY` (mesmo
propósito dos antigos `--dart-define`) chegam pelo `admin/.env`, lido em tempo de execução pelo
main process via `dotenv` — preencher os dois em `admin/.env` (a partir de `admin/.env.example`) é
passo manual antes de rodar ou empacotar. Um app sem `APP_KEY` sobe normalmente e toma 401 em toda
requisição, o mesmo risco que o passo de build do Flutter falhava de propósito para evitar; aqui
quem evita é o operador, na hora de preencher o `.env`.

**Compilar Windows/Linux a partir do macOS pode não funcionar sem ferramentas extra.** O
`electron-builder` cross-compila a maioria dos alvos a partir de qualquer SO, mas o instalador NSIS
do Windows depende do Wine para rodar fora do Windows. Se `build:win`/`build:linux` falharem por
isso, o caminho é compilar Windows num Windows e Linux num Linux — não há CI cobrindo isso, então é
`npm install` e o comando de build correspondente na máquina de destino. `build:mac` só funciona
num macOS de qualquer forma.

Sem assinatura de código — os binários não são assinados, então o Windows SmartScreen e o
Gatekeeper do macOS vão exibir aviso de desenvolvedor não identificado na primeira execução.
Documentar o "abrir mesmo assim" para o admin. Assinar exige certificado pago.

Build verde só prova que compila — ninguém clica num binário. Quem valida comportamento são os
testes (Vitest + React Testing Library), que existem e cobrem as nove telas (configuração inicial,
`HomeScreen` e as cores do mapa, Designações com o painel de histórico, Histórico, publicadores, os
dois editores, as configurações do território com a tabela de quadras e o histórico da quadra), os
componentes `BlockWorkPanel` e `MarkWorkedForm`, mais o roteamento com a
sidebar (`App.test.tsx`), o main
process (incluindo a montagem e a formatação da planilha em `excel-export.test.ts`, o S-13-T em Word
em `docx-handler.test.ts` e a geocodificação em `geocode.test.ts`) e o que se abre com `npm run dev`
durante o desenvolvimento.

**App Android** — sem CI, mesmo caminho do admin: build sempre **local**.

```bash
cd app/android && ./gradlew assembleRelease
```

Gera o `.apk` em `app/android/app/build/outputs/apk/release/`, distribuído fora da Play Store por
enquanto. Sem assinatura de código configurada — mesmo aviso do admin: o Android vai reclamar de
"fonte desconhecida" ao instalar fora da Play Store, e isso é esperado. `API_BASE_URL`/`APP_KEY`
vêm de `app/.env` (via `react-native-config`), lido em tempo de **build**, não de execução — editar
o `.env` exige gerar o `.apk` de novo. Detalhes em `app/README.md`.

**App Admin Android** — sem CI também, e o comando é o mesmo, um diretório ao lado:

```bash
cd admin-app/android && ./gradlew assembleRelease
```

Gera o `.apk` em `admin-app/android/app/build/outputs/apk/release/`. Valem os mesmos avisos — sem
assinatura, "fonte desconhecida" na instalação, `.env` lido em tempo de build — mais dois próprios:
**exige JDK 17**, que esta máquina de desenvolvimento não tem hoje (Jest, ESLint e `tsc` rodam sem
ele; nenhum comando de Gradle roda), e o `applicationId` é `com.territorymapadmin`, diferente do
`com.territorymapapp` do publicador, então os dois `.apk` **convivem no mesmo aparelho** sem um
substituir o outro. Este é o APK de quem tem a senha da congregação: instalar só no aparelho do
responsável pelos territórios. Detalhes em `admin-app/README.md`.
