# [0019] Admin desktop: copiar ou salvar a imagem do território designado

**Data:** 2026-12-21
**Status:** Concluída
**Escopo:** master
**Responsável:** dalistor
**Contrato:** compartilhar-designacao@1
**Regras:** SHR-01, SHR-02, SHR-03, SHR-05
**Spec mestre:** —
**Specs filhas:** —
**Dependências:** —
**Solicitação original:** “Preciso que tanto no aplicativo mobile e desktop do admin, tenha uma feature para que logo após designar um território para um dirigente, possa compartilhar uma imagem do território juntamente com o seu nome e número para enviar no whatsapp. Pois tem alguns dirigentes que não conseguem usar o app.” Respostas da sessão: a imagem tem o **mapa com contorno e quadras numeradas, o número e o nome do território, o dirigente e a data**; no desktop, **copiar para a área de transferência e oferecer “Salvar imagem…”**.

## Objetivo e demonstração

**Antes:** depois de designar, o responsável precisa tirar print da tela e recortar para mandar ao dirigente.
**Depois:** no detalhe do território N5, ele designa à Ana; aparece **Compartilhar imagem** com
**Copiar imagem** e **Salvar imagem…**. Copiar e colar com Cmd/Ctrl+V no WhatsApp Web anexa um PNG
com o mapa de N5 enquadrado, as quadras numeradas, o cabeçalho “5 — Nome do território”,
“Dirigente: Ana” e a data de hoje, com “© OpenStreetMap”. “Salvar imagem…” sugere `territorio-5.png`.
Sem rede, a ação avisa e não copia nada; a designação continua no cartão S-13.

## Impacto previsto

- **main:** handler IPC que recebe o PNG (bytes) e o põe na área de transferência (`clipboard.writeImage`
  + `nativeImage`); handler de salvar no padrão dos exports existentes (`dialog.showSaveDialog` injetado,
  como em `ipc-handlers.ts` 284–360). Se a composição for no main (janela offscreen), ela também fica aqui.
- **shared/ipc-contract.ts + preload:** canais novos, repassados 1:1.
- **renderer:** composição da imagem (se for no renderer, num módulo próprio em `renderer/map/`, sem
  Geoman) e a ação em `screens/TerritoryDetailDialog.tsx`, logo após `designate` e enquanto houver
  `openIndividual`. Usa `territoryNumber` de `shared/models.ts` e `blockColor.ts` só se colorir as quadras.
- **Sem mudança** no servidor, na API ou nos outros clientes. Compatível com servidor atual.

## Autonomia e decisões

Cláusulas `boundaries` e `autonomy` de `compartilhar-designacao@1`. Decisões de produto fechadas na
sessão de 2026-12-21 (as duas respostas acima). Técnica de composição (canvas com tiles × janela
offscreen + `capturePage`) é escolha do executor; registrar a escolha e o motivo neste README.

## Contexto técnico

- Cada executor lê `_internal/essentials` (resumo de `clean-code`) e confirma as fontes atuais;
  Graphify só sob demanda. Tela segue `DESIGN.md` e `UX-CONTRACT.md`.
- Fontes: `admin/src/renderer/screens/TerritoryDetailDialog.tsx` (`designate`, `openIndividual`,
  `activeCampaign`), `admin/src/main/ipc-handlers.ts` (padrão de save com diálogo injetado),
  `admin/src/shared/ipc-contract.ts`, `admin/src/preload/index.ts`, `admin/src/renderer/map/TerritoryMap.tsx`
  (URL de tile e desenho atual), `admin/src/shared/geo.ts` (`LatLng`; ordem lat/lon).
- Tiles: mesma URL/User-Agent do mapa atual, só o enquadramento (convencoes.md, política OSM).
  Se compor em canvas, confira CORS do tile para não “sujar” o canvas.
- Política de testes: nenhum ponto vital (não toca credencial, dado ou servidor). Modo **direto**.
  Reaproveitar `ipc-handlers.test.ts` (padrão de save com diálogo cancelado) e os testes de
  `TerritoryDetailDialog` existentes; ajustar casos existentes se a tela mudar, sem bateria nova.

## Tasks

### Task 01 — Canais de copiar e salvar PNG no main
**Regras:** SHR-03
**Modo:** direto
**Responsável:** a atribuir (haiku)
**Arquivos:** `admin/src/main/ipc-handlers.ts`, `admin/src/main/ipc-handlers.test.ts`, `admin/src/shared/ipc-contract.ts`, `admin/src/preload/index.ts`, `admin/src/main/index.ts` (só se precisar ligar dependência)
**Depende de:** —
**Verificação:** `npm run typecheck`, `npm run lint`, `npx vitest run src/main/ipc-handlers.test.ts`; um caso de save cancelado no padrão existente, se ainda não coberto pelo helper reaproveitado.
**Instrução para o executor:**
> Spec master/0019 — Task 01: expor ao renderer dois canais: copiar um PNG (bytes) para a área de transferência do sistema e salvar um PNG num caminho escolhido em `dialog.showSaveDialog` com nome sugerido recebido do renderer (filtro PNG). Cancelar não grava nem lança erro. Seguir o padrão de diálogo injetado dos exports em `ipc-handlers.ts`; preload repassa 1:1 com `ipc-contract.ts`; nada de `nodeIntegration`. Contrato `compartilhar-designacao@1` (SHR-03). Não alterar renderer. Reportar canais criados, verificações rodadas e deltas; não escrever estado, índices nem grafo.

### Task 02 — Compor a imagem e oferecer a ação após designar
**Regras:** SHR-01, SHR-02, SHR-05
**Modo:** direto
**Responsável:** a atribuir (sonnet)
**Arquivos:** `admin/src/renderer/screens/TerritoryDetailDialog.tsx` (+ teste existente), módulo novo de composição em `admin/src/renderer/map/` (ou no `main/` se escolher janela offscreen), `admin/src/renderer/index.css`
**Depende de:** Task 01
**Verificação:** `npm test`, `npm run typecheck`, `npm run lint`; gerar a imagem de um território real com `npm run dev` (ou script de captura) e abrir com `view_image`, conferindo quadras numeradas, nenhuma cortada, cabeçalho e atribuição; colar no WhatsApp Web fica como verificação manual do dev se não houver sessão.
**Instrução para o executor:**
> Spec master/0019 — Task 02: no `TerritoryDetailDialog`, depois de `designate` com sucesso e enquanto houver designação individual aberta (nunca em território livre ou de campanha), oferecer “Compartilhar imagem” com “Copiar imagem” e “Salvar imagem…”, usando os canais da Task 01. A imagem (SHR-02): PNG com tiles OSM enquadrando o território inteiro com margem, contorno do território, quadras com número legível e nenhuma cortada, cabeçalho com número e nome do território (`territoryNumber`; sem número, só o nome), “Dirigente: <nome>” e data de início da designação aberta em dd/mm/aaaa, e “© OpenStreetMap”. Falha de tile/rede (SHR-05): mensagem que diz para tentar de novo com conexão, sem copiar nem salvar imagem incompleta; a designação não é afetada. Confirmar “Imagem copiada” após copiar. Técnica de composição livre (registrar escolha e motivo); tiles só do enquadramento, mesma URL/User-Agent atuais. Respeitar ordem `LatLng`. Seguir DESIGN.md/UX-CONTRACT.md. Reportar fontes, captura da imagem gerada, verificações e deltas; não escrever estado, índices nem grafo.

## Validação e integração

- Aceite de SHR-01, SHR-02, SHR-03 e SHR-05 demonstrado: imagem gerada vista por captura; colar no
  WhatsApp e salvar conferidos pelo dev (evidência `manual` com procedimento).
- `npm test`, `npm run typecheck`, `npm run lint` verdes em `admin/`.
- `validate-lifecycle.py --ready compartilhar-designacao/<regra>` para cada regra antes de integrar.
- Integração na `master` local; publicação (build/release do admin) é separada e não faz parte do aceite.

## Diferença entre plano e resultado

- 2026-12-21 (coordenador, dentro da autonomia): composição fixada no **renderer**, em canvas com
  tiles carregados por `<img crossOrigin="anonymous">` — a CSP de `renderer/index.html` já libera
  `img-src https://tile.openstreetmap.org`. Assim a Task 01 fica só com main/preload/contrato e a
  Task 02 só com renderer. Interface fixada: `window.api.territoryImage.copy(png: Uint8Array): Promise<void>`
  e `window.api.territoryImage.save(png: Uint8Array, suggestedFileName: string): Promise<string | null>`.
- Task 01 (haiku): área de transferência injetada no main como `ImageClipboard` (opcional nas options,
  como `showOpenDialog`), implementada em `main/index.ts` com `clipboard` + `nativeImage`. Fixtures de
  `window.api` de 7 testes de tela ganharam `territoryImage` (só tipagem).
- Task 02 (sonnet): `renderer/map/territoryImage.ts` (cálculo puro + canvas, 1200×996, zoom inteiro
  máximo com margem de 60 px, rótulo no centróide com halo) e faixa `.share-strip` no
  `TerritoryDetailDialog`, abaixo do resumo, destacada logo após designar. Gerador injetável por prop
  `generateImage` (testes usam `vi.mock`). Teste novo: 1 caso de tela em `DesignationsScreen.test.tsx`
  e 1 unitário pequeno de enquadramento/nome de arquivo — dentro do previsto.
- Impacto real = previsto; sem mudança em servidor, API ou outros clientes.
- Verificação do conjunto integrado (coordenador): `npm run typecheck`, `npm run lint`, `npm test`
  (33 arquivos, 628 testes) verdes; PNG real gerado em Electron oculto com tiles OSM e inspecionado
  (`.centaur/tmp/territorio-exemplo.png`).
- Pendente (verificação manual do dev): ver a faixa rodando no `npm run dev`, colar no WhatsApp
  Web/Desktop e salvar o PNG. Entrega `local` (sem commit): integração depende de autorização de commit.

- 2026-12-23: integrada na `main` (b9ec209). Validador de conclusão ok. Pendente só a verificação manual do dev: colar no WhatsApp e salvar o PNG.

## Checklist de conclusão
- [x] Task 01 — Canais de copiar e salvar PNG no main
- [x] Task 02 — Compor a imagem e oferecer a ação após designar

## Execução
$run master/0019

## Estado
O ciclo normativo define o estado. Checkboxes não concluem a spec: exigir aceite, prova corrente e integração. Publicação só se fizer parte do aceite.
