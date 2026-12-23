# [0020] App admin Android: compartilhar a imagem do território designado

**Data:** 2026-12-21
**Status:** Concluída
**Escopo:** master
**Responsável:** dalistor
**Contrato:** compartilhar-designacao@1
**Regras:** SHR-01, SHR-02, SHR-04, SHR-05
**Spec mestre:** —
**Specs filhas:** —
**Dependências:** —
**Solicitação original:** “Preciso que tanto no aplicativo mobile e desktop do admin, tenha uma feature para que logo após designar um território para um dirigente, possa compartilhar uma imagem do território juntamente com o seu nome e número para enviar no whatsapp. Pois tem alguns dirigentes que não conseguem usar o app.” Resposta da sessão: a imagem tem o **mapa com contorno e quadras numeradas, o número e o nome do território, o dirigente e a data**.

## Objetivo e demonstração

**Antes:** em campo, o responsável designa pelo app admin, mas não tem como mandar o território a um
dirigente que não usa o app.
**Depois:** ele designa N5 à Ana pela designação rápida (ou pelo painel); aparece **Compartilhar
imagem**; tocar abre a folha de compartilhamento do Android com o PNG de N5 (mapa enquadrado, quadras
numeradas, “5 — Nome”, “Dirigente: Ana”, data de hoje, “© OpenStreetMap”); escolher o WhatsApp abre a
conversa com a imagem anexada. Sem rede, avisa e não abre a folha; a designação continua gravada.

## Impacto previsto

- **Dependência nativa nova** (captura e/ou compartilhamento de arquivo, ex.: `react-native-view-shot`
  + `react-native-share`, ou snapshot do MapLibre 11.3.7 + compartilhamento). O `Share` do React Native
  não anexa arquivo de imagem no Android. **Risco:** esta máquina não tem JDK 17; o build Android e a
  folha real só são verificáveis pelo dev num aparelho.
- **domain/:** cálculo puro do enquadramento (bbox do território com margem) e do texto do cabeçalho
  (número/nome, dirigente, data dd/mm/aaaa), sem React Native.
- **presentation/:** componente que desenha a imagem (MapLibre fora da tela ou view capturável) e a ação
  em `QuickDesignateSheet`, `AssignmentPanel` e no detalhe do território enquanto a designação individual
  estiver aberta. **data/** só se a captura/compartilhamento for embrulhada atrás de uma porta.
- Arquivo temporário no diretório de cache do app. Sem mudança no servidor nem na API.
- **Compatibilidade:** APK novo precisa de `npm run android`/release; sem efeito no servidor.

## Autonomia e decisões

Cláusulas `boundaries` e `autonomy` de `compartilhar-designacao@1`. Escolha da biblioteca nativa e da
técnica de captura é do executor (registrar escolha, versão e motivo neste README). Nenhuma decisão de
produto aberta.

## Contexto técnico

- Cada executor lê `_internal/essentials` (resumo de `clean-code`) e confirma as fontes atuais;
  Graphify só sob demanda. Tela segue `DESIGN.md` e `UX-CONTRACT.md`.
- Fontes: `admin-app/src/presentation/screens/QuickDesignateSheet.tsx` (`designate`, `onDesignated`),
  `AssignmentPanel.tsx` (`designate` via `writeThenRefresh`), `TerritoryDetailScreen.tsx`,
  `admin-app/src/presentation/map/AssignmentsMapView.tsx` (estilo raster OSM, desenho de quadras),
  `admin-app/src/domain/models.ts` (`territoryNumber`, `LatLng`), `admin-app/src/domain/territoryMap.ts`.
- Confirmar no `node_modules` instalado a API real de snapshot do MapLibre 11.3.7 antes de usá-la.
- Política de testes: nenhum ponto vital. Modo **direto**. Reaproveitar `QuickDesignateSheet`/
  `AssignmentPanel`/`TerritoryDetailScreen` tests ajustando casos existentes; o módulo nativo entra
  por fake injetado/mock do Jest, nunca chamado de verdade. Views nativas do MapLibre são risco assumido.

## Tasks

### Task 01 — Enquadramento e legenda da imagem no domínio
**Regras:** SHR-02
**Modo:** direto
**Responsável:** a atribuir (haiku)
**Arquivos:** `admin-app/src/domain/` (módulo novo + export em `index.ts`), teste co-localizado só se o executor achar a função não trivial
**Depende de:** —
**Verificação:** `npx jest src/domain`, `npm run typecheck`, `npm run lint`.
**Instrução para o executor:**
> Spec master/0020 — Task 01: criar em `admin-app/src/domain/` funções puras que, dado um território (contorno e quadras) e a designação aberta, devolvem o enquadramento da imagem (limites com margem cobrindo contorno e todas as quadras, em `LatLng`) e as linhas do cabeçalho: número e nome (`territoryNumber`; sem número, só o nome), “Dirigente: <nome>”, data de início em dd/mm/aaaa. Sem React Native, HTTP ou storage. Contrato `compartilhar-designacao@1` (SHR-02). Reportar fontes, verificações e deltas; não escrever estado, índices nem grafo.

### Task 02 — Gerar o PNG e abrir a folha de compartilhamento após designar
**Regras:** SHR-01, SHR-02, SHR-04, SHR-05
**Modo:** direto
**Responsável:** a atribuir (sonnet)
**Arquivos:** `admin-app/package.json`, `package-lock.json`, `admin-app/src/presentation/` (componente de imagem, `QuickDesignateSheet.tsx`, `AssignmentPanel.tsx`, `TerritoryDetailScreen.tsx` e testes existentes), `admin-app/jest.setup*`/mocks se precisar, `admin-app/android/` só se a biblioteca exigir configuração (ex.: `FileProvider`)
**Depende de:** Task 01
**Verificação:** `npm test`, `npm run typecheck`, `npm run lint` em `admin-app/`. Build Android, folha de compartilhamento e envio ao WhatsApp **não verificáveis aqui** (sem JDK 17): declarar como pendência de verificação manual do dev num aparelho.
**Instrução para o executor:**
> Spec master/0020 — Task 02: após `designate` com sucesso em `QuickDesignateSheet` e `AssignmentPanel`, e no detalhe do território enquanto a designação individual estiver aberta (nunca em território livre ou de campanha), oferecer “Compartilhar imagem”. Gerar um PNG (SHR-02) com tiles OSM do enquadramento da Task 01, contorno, quadras com número legível e nenhuma cortada, cabeçalho da Task 01 e “© OpenStreetMap”; gravar no diretório de cache do app e abrir a folha de compartilhamento do Android com o arquivo (SHR-04); fechar a folha sem escolher não é erro. Falha de rede/tiles (SHR-05): mensagem para tentar de novo com conexão, sem abrir a folha; a designação não é afetada. Escolher e adicionar a menor dependência nativa compatível com RN 0.87 e MapLibre 11.3.7 (confirmar API no node_modules), registrando escolha e versão; a tela não importa a biblioteca diretamente se isso quebrar a camada, e testes usam mock/fake. Seguir DESIGN.md/UX-CONTRACT.md. Reportar fontes, verificações, o que não pôde ser verificado e deltas; não escrever estado, índices nem grafo.

## Validação e integração

- Aceite de SHR-01, SHR-02, SHR-04 e SHR-05: lógica e telas por Jest/RNTL; imagem real, folha e
  WhatsApp por verificação manual do dev num aparelho (evidência `manual` com procedimento), pois esta
  máquina não roda Gradle.
- `npm test`, `npm run typecheck`, `npm run lint` verdes em `admin-app/`.
- `validate-lifecycle.py --ready compartilhar-designacao/<regra>` para cada regra antes de integrar.
- Integração na `master` local; publicação do APK (atualização in-app, spec 0016) é separada.

## Diferença entre plano e resultado

- 2026-12-21 (coordenador, dentro da autonomia): **sem dependência npm nova**. O MapLibre 11.3.7
  instalado não expõe snapshot nos tipos, e já existe precedente de módulo nativo próprio
  (`ApkInstallerModule.kt` + `FileProvider` com `cache-path`). Divisão: a Task 01 calcula em `domain/`
  um **plano de desenho** puro (tiles com URL e posição, contorno e quadras em pixels, ponto do rótulo,
  cabeçalho, nome do arquivo), portado do cálculo de `admin/src/renderer/map/territoryImage.ts`
  (duplicado de propósito, sem pacote compartilhado). A Task 02 cria um módulo Kotlin `TerritoryImage`
  que só desenha esse plano no `Canvas` (tiles por `HttpURLConnection` com User-Agent identificado),
  grava o PNG no cache e abre `ACTION_SEND` via `FileProvider`; uma porta em `data/` embrulha o
  `NativeModules`, e as telas recebem a porta por injeção (testes com fake).
- Resultado da Task 02: `TerritoryImageModule.kt`/`TerritoryImagePackage.kt` (registrado em
  `MainApplication.kt`), porta `data/territory-image-sharer.ts` (onde passou a morar `OSM_USER_AGENT`,
  importado pelo `AssignmentsMapView`), componente `presentation/components/ShareImageAction.tsx` usado
  no aviso da designação rápida (`DesignationsScreen`) e no `AssignmentPanel`. Não foi preciso buscar
  detalhe: as duas fontes de território já trazem `blocks`. Contorno vazio vira a mensagem de falha.
  O coordenador trocou `currentActivity` por `reactContext.currentActivity` no Kotlin.
- Verificação: `npm run typecheck`, `npm run lint` e `npm test` (24 suítes, 364 testes) verdes;
  a primeira execução a frio teve timeouts transitórios em 2 suítes, e as reexecuções passaram inteiras.
  Evidências: SHR-01 ev-b05b055f…, SHR-02 ev-0a190484…, SHR-04 ev-fa9aae19…, SHR-05 ev-9dfaba7e….
- **Não verificado (sem JDK 17):** compilação do Kotlin, build do APK, visual da imagem, folha de
  compartilhamento e envio pelo WhatsApp: ficam para o dev num aparelho. Entrega `local`, sem commit.

- 2026-12-23: integrada na `main` (ffc8b7d). O CI compilou o Kotlin e publicou o admin-app 1.1.13 (113). Validador de conclusão ok. Pendente só a verificação manual do dev no aparelho, via atualização automática.

## Checklist de conclusão
- [x] Task 01 — Enquadramento e legenda da imagem no domínio
- [x] Task 02 — Gerar o PNG e abrir a folha de compartilhamento após designar

## Execução
$run master/0020

## Estado
O ciclo normativo define o estado. Checkboxes não concluem a spec: exigir aceite, prova corrente e integração. Publicação só se fizer parte do aceite.
