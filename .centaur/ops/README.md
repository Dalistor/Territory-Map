# Operação — Territory Map

Visão operacional dos workflows do GitHub Actions: inventário, decisões, pendências e runbook.
Detalhes de ambiente, VPS e builds locais: [../system/operacao.md](../system/operacao.md) e
`server/README.md`.

_Preparado em 2026-12-19 pela skill `ops`. Situação: **preparação com pendências**. Validado só
localmente (YAML + `actionlint` 1.7.12); nenhum workflow novo rodou no GitHub ainda._

## Inventário

| Área | Antes | Depois | Evidência |
|---|---|---|---|
| Integração (CI) | parcial: só o servidor tinha testes; `main` sem proteção; clientes nunca testados na CI | pronta após a 1ª execução real: PR roda as checagens dos projetos tocados; `CI ok` obrigatório na `main` | `.github/workflows/ci.yml`, `server-checks.yml`, `client-checks.yml` |
| Publicação (deploy) | parcial: imagem `latest`, sem rollback pelo workflow; APK compilado no mesmo job que tinha a chave SSH, sem testes antes | parcial: implanta a imagem pelo SHA testado, com rollback por `image_tag`; APK testado, compilado uma vez e publicado como artefato | `server.yml`, `android-release.yml` |
| Execução | pronta: compose com `restart`, nginx/TLS no host, `/health`, `--proxy-headers` | igual | `docker-compose.yml`, `server/docker-entrypoint.sh` |
| Segredos e acessos | parcial: Environment `production` restrito à `main`; `SSH_USER=root` | parcial: SSH só no job de publicação; actions fixadas por SHA; `persist-credentials: false` | Environment `production` |
| Observação | ausente: nada além do health check do deploy | igual (fora do recorte) | — |
| Recuperação | parcial: `pg_dump` diário local, sem cópia fora do host nem restauração testada | igual (fora do recorte) | `docker/backup.sh` |

## Workflows

| Arquivo | Quando roda | O que faz |
|---|---|---|
| `ci.yml` | todo PR para a `main`; manual | Detecta os projetos tocados (mudança em `.github/workflows/` testa tudo), roda `server-checks` e/ou `client-checks` e termina no job **`CI ok`**, a verificação obrigatória da `main`. |
| `server-checks.yml` | reutilizável | ruff check/format, `alembic upgrade head`, pytest sobre PostGIS real, gate de 100% em `app/services/`. |
| `client-checks.yml` | reutilizável | `npm ci`, lint, checagem de tipos (`typecheck` ou `tsc --noEmit` no `app/`), testes — Node 22. |
| `server.yml` | push na `main` em `server/**`, `docker/**`, `docker-compose.yml` ou nos workflows do servidor; manual | Testa → constrói e publica a imagem `:<sha>` (e `:latest`) → implanta **essa** imagem na VPS e confere que o container roda o SHA esperado e responde `/health`. |
| `android-release.yml` | push na `main` em `app/**`, `admin-app/**` ou nos workflows Android; manual | Planeja quais apps → `client-checks` → compila o APK (artefato) → publica o mesmo APK na VPS com troca atômica. |

**Atenção: push na `main` continua publicando** (servidor e APKs), como antes. A diferença é que
agora a `main` só recebe código por PR com `CI ok` verde, salvo contorno do admin.

## Decisões

- **`main` protegida (escolha do dono, 2026-12-19; aplicada no GitHub no mesmo dia):** PR
  obrigatório com `CI ok` verde, emitido só pelo app GitHub Actions (id 15368); admin pode contornar
  em emergência (`enforce_admins: false`); sem force push nem exclusão da branch. Sem exigência de
  revisão (projeto individual).
- **Checagens num só lugar:** o gate do PR e o pré-deploy chamam os mesmos workflows reutilizáveis.
- **Construir uma vez:** o deploy do servidor usa a tag `:<sha>`, nunca `:latest`; o APK publicado é
  o artefato do job de build.
- **Menor privilégio:** a chave SSH só existe no job `deploy`/`publish`, que não roda `npm`/Gradle.
  O `APP_KEY` vai para o job de build porque é compilado no APK de qualquer forma.
- **Build da imagem só a partir da `main`:** um disparo manual de outra branch não publica `latest`.
- **Dependabot só para actions:** atualizar npm/uv em React Native e Electron não é automático.

## Runbook

### Publicar
- Servidor: merge de um PR que toque o servidor, ou Actions → `server` → Run workflow (na `main`).
  `gh workflow run server.yml -R Dalistor/Territory-Map --ref main`
- Ensaio sem tocar na VPS: o mesmo, com `dry_run` marcado (roda os testes e o rsync `--dry-run`).
- APKs: merge de um PR que toque `app/` ou `admin-app/`, ou
  `gh workflow run android-release.yml -R Dalistor/Territory-Map --ref main -f apps=both -f changelog="..."`.
- Acompanhar: `gh run list -R Dalistor/Territory-Map -L 5` e `gh run watch <id> -R Dalistor/Territory-Map`.

### Verificar
- `curl -fsS https://territorymap.dalistor.com.br/health` → `{"status":"ok"}`.
- O resumo do job `deploy` mostra a imagem anterior e a nova.
- APK: `GET /updates/latest?app=app` (ou `app=admin-app`) mostra o `version_name` publicado; exige o
  cabeçalho `X-App-Key`, então confira pelo próprio app ou na VPS com
  `cat /opt/territory-map/releases/<app>/version.json`.

### Reverter o servidor
1. Ache o SHA anterior no resumo do último deploy ("Previous image") ou em `gh run list`.
2. **Confira as migrations.** Cada imagem roda `alembic upgrade head` ao subir. Uma imagem mais
   antiga que a última migration aplicada não encontra a revisão e não sobe. Se o deploy a reverter
   trouxe migration, primeiro desça o banco **com a imagem nova ainda no ar**, sabendo que um
   `downgrade` destrutivo perde dados:
   `ssh root@76.13.160.146 "cd /opt/territory-map && docker compose exec api alembic downgrade <revisão>"`.
   Faça um `pg_dump` antes (ver `docker/backup.sh`).
3. `gh workflow run server.yml -R Dalistor/Territory-Map --ref main -f image_tag=<sha completo>` —
   pula teste e build e implanta a imagem existente, com health check.
4. Limite: o `latest` continua apontando para o build mais novo. Um `docker compose up -d` manual na
   VPS voltaria para ele; para segurar a versão revertida, fixe `API_IMAGE=...:<sha>` no `.env` da VPS
   (e remova depois do conserto).

### Reverter um APK
Rode `android-release` na `main` a partir de um commit corrigido (o `version_code` só sobe). Não há
como "despublicar" uma versão já baixada pelos aparelhos.

### Desfazer esta preparação
- Workflows: `git revert` do commit que os trouxe.
- Proteção da `main`: `gh api -X DELETE repos/Dalistor/Territory-Map/branches/main/protection`.

### Quem acionar
dalistor (dono e único operador).

## Pendências (na ordem recomendada)

1. **Primeira execução real:** abrir um PR com estes workflows e ver `CI ok` verde; depois do merge,
   acompanhar `server` e `android-release`. Até lá, é só validação local.
2. **Instabilidade nos testes dos clientes:** com as três suítes rodando juntas na máquina,
   `admin/HistoryScreen.test.tsx` e 7 suítes do `admin-app` falharam por tempo; isoladas, passaram
   (8/8 e 357/357). No runner, cada projeto roda sozinho, mas se o `CI ok` oscilar, o caminho é
   aumentar os timeouts de `findBy*`/`waitFor` nesses testes.
3. **Usuário de deploy dedicado** em vez de `root` (`SSH_USER`), com acesso só ao Docker e a
   `/opt/territory-map`.
4. **Backup fora do host** e um ensaio de restauração.
5. **Alerta:** monitor externo do `/health` (ex.: UptimeRobot) avisando o dono.
6. **Troca sem interrupção:** hoje o `docker compose up -d` recria o container da API (alguns
   segundos fora). Zero downtime exigiria dois slots atrás do nginx.
7. **Assinatura dos APKs:** o release usa o `debug.keystore`; trocar exige um keystore próprio em
   secret e reinstalar os apps uma vez.
8. Dependabot para npm/uv, se o dono quiser PRs semanais de dependências.
