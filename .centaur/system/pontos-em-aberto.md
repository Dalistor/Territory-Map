# Pontos em aberto

_Conteúdo movido sem alteração do `AGENTS.md` (schema 5.2.0) em 2026-12-19 pelo `update`._

## Pontos em Aberto

- Estratégia de **sincronização offline** do app (pull completo vs. delta por timestamp) — hoje é
  pull completo a cada abertura bem-sucedida (`app/src/presentation/App.tsx` recarrega e
  sobrescreve o cache inteiro via `saveTerritories`); delta por timestamp não foi avaliado.
- Se o admin precisa **exportar** territórios (PDF/imagem do mapa) para uso impresso — as
  exportações que existem hoje são todas das **designações**: a planilha por território em `.xlsx`
  (spec 0007) e o formulário oficial **S-13-T** em `.docx` ou `.xlsx`. Nenhuma delas leva o desenho.
- **Nenhuma tela do app admin foi vista rodando.** Falta o JDK 17 nesta máquina, então nem
  `npm run android` nem `assembleRelease` foram executados; o que garante o comportamento até aqui
  são os testes de Jest. O passo manual está anotado em `admin-app/README.md`.
- **Reinstalar o app custa um código novo.** Limpar os dados ou trocar de celular apaga o token, e
  só o admin consegue devolver o acesso. Se isso virar chamado frequente, o remédio é o admin poder
  gerar o código em lote e a tela deixar isso a dois cliques — não afrouxar a regra.
- Se o admin precisa de uma **listagem** de quadras não trabalhadas há mais de N dias — o N deixou
  de ser hipótese e já é o `rotation_days` do território (spec 0009), e a lista **existe por
  território** desde a spec 0010: a página de configurações mostra a tabela das quadras com status e
  última visita, além do contador de vencidas. O que ainda falta é a visão da **congregação
  inteira de uma vez**, para levar no papel a campo; o índice já está preparado para ela.

**Resolvidos, para não voltarem à mesa:** o desfazer do editor de polígono existe — é o controller
próprio `usePolygonEditor` (`admin/src/renderer/map/usePolygonEditor.ts`), com o Leaflet-Geoman só
traduzindo eventos para ele, não mutando estado direto —, o admin já apaga quadra e sai da
congregação pela interface, e o fluxo de **atribuição de território a publicador** existe de ponta a
ponta (spec 0005): o admin designa pela página **Designações** (spec 0006 — antes era pela
`HomeScreen`), o servidor restringe a marcação de quadra ao território designado, e o app do
publicador em React Native já existe. A designação também virou **histórico datado com exportação
para Excel** (spec 0007): designar, concluir e apagar registro estão na interface, e
`assigned_user_id` passou a ser projeção da designação aberta. E o histórico ganhou **página
própria** (spec 0008), com as visões por dirigente e por território, busca por nome e apagar em
cada linha — a planilha exportada, na mesma spec, passou a sair formatada e impressável. Por fim, o
admin já **corrige o registro de trabalho de uma quadra pela interface** e já **força a cor** dela
quando os registros não contam a história toda (spec 0010): adicionar, apagar e forçar status estão
na tabela de quadras da página de configurações do território, e o forçado se desfaz sozinho na
primeira visita nova. E **apagar publicador** deixou de ser impossível (spec 0011): o histórico
passou a guardar o nome em vez de uma FK, então a pessoa some sem levar junto o que ela trabalhou —
só quem tem designação aberta é recusado, até que a designação seja concluída. Por último, **o admin
deixou de depender do computador para designar** (spec 0012): `admin-app/` é um segundo APK, com a
credencial da congregação no keystore do Android, que faz em campo o cartão S-13 e a marcação de
quadra — sem nenhuma rota nova no servidor, e sem trazer junto o que só faz sentido na mesa (desenho,
gestão de publicador, status forçado, página Histórico, import/export S-13/T). E esse app deixou de
ser cego para as quadras (spec 0013): o mapa agora as desenha numeradas e coloridas pelo status,
tocar numa delas abre um painel único com as ações da quadra e, separadas, as do território, apagar
registro de trabalho passou a existir no celular, e o app ganhou a logo e o ícone do produto.
