# Convenções, restrições e cuidados

_Conteúdo movido sem alteração do `AGENTS.md` (schema 5.2.0) em 2026-12-19 pelo `update`._

## Regras e Convenções

- **Idioma**: código, nomes de arquivo, commits e comentários em **inglês**. Documentação em
  `.centaur/` e conversa em **português**.
- **Naming**: Python `snake_case` (classes `PascalCase`); TypeScript (os três clientes)
  `lowerCamelCase` para variáveis/funções e `PascalCase` para classes/componentes React, arquivos
  `kebab-case.ts` em `admin/src/main/`/`preload/`/`shared/` e em `admin-app/src/data/`, e
  `PascalCase.tsx` para componentes de tela em `admin/src/renderer/`,
  `app/src/presentation/screens/` e `admin-app/src/presentation/screens/`.
- **Um arquivo por entidade** em cada camada — `models/territory.py`, `services/territory_service.py`.
- **Nada de coordenada como float solto**: use o tipo `LatLng` — `admin/src/shared/geo.ts` no admin,
  `app/src/domain/models.ts` no app, `admin-app/src/domain/models.ts` no app admin (`{lat, lng}`
  nomeado, o mesmo formato nos três) — para não trocar latitude com longitude. Cada um é a única
  fonte da conversão para GeoJSON do seu lado.
- **Lógica que serve a mais de um cliente TypeScript não existe hoje.** `admin/`, `app/` e
  `admin-app/` são três projetos independentes, cada um com sua própria pasta de lógica
  compartilhada interna (`admin/src/shared/`, `app/src/domain/`, `admin-app/src/domain/`) — nenhum
  pacote é compartilhado entre eles.
- **Lint**: ESLint com `typescript-eslint` recomendado nos três clientes. Sem warning ignorado em
  nenhum dos quatro projetos.
- **Migrações sempre via Alembic**, nunca DDL manual no banco.
- **Erros de domínio** são exceções próprias (`TerritoryOverlapError`, `BlockOutsideTerritoryError`),
  traduzidas para HTTP só no router.
- Mensagens de erro **voltadas ao admin** devem dizer o que fazer, não só o que falhou
  ("a quadra 12 ficou fora da nova demarcação").

## Restrições e Cuidados

- **Nunca aceitar `congregation_id` do cliente.** Sempre derivar do token (JWT do admin ou token do
  app). É a única barreira entre os dados de congregações diferentes.
- **Senha nunca em SHA simples, nunca em log, nunca de volta na resposta.**
- **`access_code` é credencial, não identificador.** Nunca em URL, nunca em log, nunca em mensagem
  de erro. Aparece na tela do admin enquanto está válido e some depois. Inexistente, expirado e já
  usado respondem igual.
- **As duas rotas públicas têm rate limit por IP** (`slowapi`, em `app/core/rate_limit.py`):
  `POST /app/activate` 10/minuto e `POST /auth/login` 5/minuto, respondendo **429** no formato de erro
  padrão da API. São os únicos endpoints alcançáveis sem token e os únicos em que uma credencial pode
  ser adivinhada por tentativa e erro. Com 8 caracteres, uso único e 24 horas de janela o risco já era
  baixo — o rate limit é o que o mantém baixo se o alfabeto ou o tamanho mudarem depois.
- **Em produção, servir com `--proxy-headers`.** O limite é chaveado por `request.client.host`; atrás
  de um proxy reverso toda requisição chega do proxy, e sem isso (com o proxy setando `X-Forwarded-For`)
  todos os chamadores dividem um balde só — o primeiro que adivinhar tranca a congregação inteira.
  Os contadores são em memória e por processo, então o teto efetivo é o limite × número de workers;
  se um dia precisar de balde compartilhado, apontar o `storage_uri` do limiter para um Redis.
- **Comparação de código em tempo constante** (`secrets.compare_digest`), não `==`.
- **O log de trabalho identifica pessoas.** Guarda quem esteve em qual quadra e quando. Guardar só
  isso — nada de posição GPS, rota ou horário de deslocamento no `BlockWorkLog`.
- **Ordem das coordenadas** é a fonte clássica de bug aqui: PostGIS/GeoJSON usam `(lon, lat)` e o
  Leaflet (admin) e o MapLibre Native (os dois apps) usam `(lat, lon)`. A conversão mora numa única
  função por lado — `admin/src/shared/geo.ts` no admin, `app/src/domain/models.ts` no app,
  `admin-app/src/domain/models.ts` no app admin —, cada uma com teste. Não converter à mão em nenhum
  outro lugar.
- **A regra de cor da quadra está duplicada de propósito, em três arquivos idênticos**:
  `admin/src/renderer/map/blockColor.ts`, `app/src/domain/blockColor.ts` e
  `admin-app/src/domain/blockColor.ts`. É o custo aceito de não haver pacote compartilhado entre os
  clientes: **quem mexer em um precisa mexer nos três**, senão a mesma quadra fica de uma cor na
  mesa do admin e de outra no celular. Cada cópia tem seu próprio teste — o jeito de perceber a
  divergência é os três suítes concordarem.
- **O admin guarda a senha da congregação no desktop**, não só o token — é o preço do login
  automático. Usar o `safeStorage` do Electron (criptografa com o keychain do sistema operacional) e
  nunca gravar as credenciais em texto puro. Nunca logar essas credenciais, nem em modo debug.
- **O app admin guarda a mesma senha no celular**, pela mesma razão e com o mesmo cuidado: nome,
  cidade e senha da congregação vão para o **keystore do Android** via `react-native-keychain`
  (`admin-app/src/data/credentials-store.ts`), num `service` próprio, nunca em `AsyncStorage`, em
  arquivo ou em texto puro. **Nunca logar essas credenciais, nem em modo debug** — nem em teste,
  onde o keychain é mockado. Um aparelho com este APK vale a senha do admin: é por isso que ele não
  é o app do publicador, e é por isso que "Sair da congregação" existe na tela.
- **Binários do admin não são assinados.** Windows SmartScreen e Gatekeeper (macOS) vão reclamar na
  primeira execução. É esperado; instruir o admin em vez de tentar contornar.
- **Uso dos tiles do OSM** tem política própria: sem *bulk download*, com User-Agent identificado.
  Se o volume crescer, migrar para um provedor de tiles ou hospedar os próprios.
- **Localização é dado sensível.** A posição do publicador fica no dispositivo — não enviar ao
  servidor, não logar, não guardar histórico.
- **Polígono grande é payload grande.** Simplificar geometria no envio ao app (`ST_Simplify` com
  tolerância pequena) e paginar por proximidade quando a congregação tiver muitos territórios.
- Os dados são de uso comunitário e de baixo volume — otimizar cedo não vale o custo, exceto no
  índice espacial, que vem de graça com PostGIS.
