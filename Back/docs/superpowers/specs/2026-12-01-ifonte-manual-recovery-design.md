# Recuperação manual do monitor iFonte

## Contexto e objetivo

O monitor automático deve continuar exigindo cobertura completa das marcas Apple, Xiaomi e Garmin antes de enviar o snapshot integral. A vitrine pública limita listas a 20 itens; em `Fones/Novo`, a busca sem termo atingiu esse limite. A execução interrompeu corretamente, mas hoje o histórico administrativo não recebe o diagnóstico da coleta incompleta e não oferece uma recuperação escopada.

Esta mudança registra causas observáveis e oferece uma execução manual do GitHub Actions por termo de busca, categoria e condição. Ela nunca transforma uma coleta parcial em snapshot completo.

## Abordagens consideradas

1. **GitHub Actions com execução agendada e manual — escolhida.** Reutiliza o runner que já instala Playwright e mantém o token fora do navegador. O custo é o operador abrir a tela de Actions para preencher os parâmetros.
2. **Executar Playwright dentro da API.** Integra a ação diretamente ao painel, mas transfere navegação longa e dependências de navegador para o serviço HTTP, aumentando risco de timeout e consumo de recursos.
3. **Fila de solicitações no backend consumida pelo workflow.** Permite controle e histórico mais integrados, mas exige uma fila, estados de solicitação e coordenação adicional que não são necessários para esta recuperação pontual.

## UX e fluxo operacional

- O painel de produtos exibe, no histórico iFonte, o motivo verificável da falha: categoria, condição, termo, quantidade observada, limite e código da falha. Não apresenta causas especulativas como fatos.
- Quando a coleta integral falha, o workflow registra esse diagnóstico na API e termina com falha. Nenhum produto nem snapshot é aplicado.
- O painel apresenta uma ação para abrir o workflow do GitHub. A execução manual aceita `query`, `category`, `condition` e `action` (`preview` ou `sync`); `preview` é o padrão para evitar gravações acidentais.
- `preview` coleta o escopo pela interface pública e mostra no resumo do job os produtos, IDs e preços encontrados, além de indicar quais já existem ou estão ambíguos; não grava produtos.
- `sync` repete a mesma coleta e cria somente produtos realmente ausentes como rascunhos indisponíveis. Itens já registrados ou que correspondam a produto existente são reportados e não alterados.
- Execuções manuais não modificam `produtos.json`; somente uma coleta integral concluída pode atualizar esse baseline.

## Arquitetura e dados

1. O crawler continua usando exclusivamente navegação, controles visíveis e DOM da iFonte. A busca manual precisa de termo não vazio e dos filtros de categoria e condição.
2. A execução manual exige que a lista estabilize e contenha menos de 20 resultados. Uma resposta com 20 itens é tratada como potencialmente truncada; 429, identidade ambígua, ID ausente, preço inválido ou imagem inválida também impedem gravações.
3. O workflow envia diagnósticos de falha por `POST /api/ifonte/diagnostics`, autenticado com `IFONTE_SYNC_TOKEN`. O modelo de execução persiste código, filtros e contagem para o histórico administrativo.
4. `POST /api/ifonte/manual-preview` valida o escopo e consulta o catálogo sem gravar; `POST /api/ifonte/manual-sync` valida o mesmo escopo e executa a aplicação aditiva. Ambas as rotas exigem `IFONTE_SYNC_TOKEN` e não exigem nem declaram cobertura integral das três marcas.
5. A sincronização manual é aditiva e idempotente: cria rascunhos indisponíveis para novos produtos elegíveis, não atualiza produtos publicados, não remove produtos e não substitui snapshots completos. IDs já sincronizados e correspondências existentes são informados sem escrita.
6. O workflow agendado continua exigindo igualdade de cobertura por marca e usa `POST /api/ifonte/snapshot`. O passo de commit de `produtos.json` só roda em execução agendada completa.

### Contratos

- As entradas do workflow manual são `query`, `category`, `condition` e `action`. `query` é obrigatório após trim; categoria e condição precisam corresponder às opções atuais da interface. `action` aceita `preview` (padrão) ou `sync`.
- O relatório de falha contém `failureCode`, `message` e `scope` com `query`, `category`, `condition`, `observedResults` e `resultLimit`. Não inclui o snapshot parcial.
- As rotas manuais recebem o escopo e os produtos extraídos. A prévia retorna cada candidato como `missing`, `already_tracked`, `catalog_match`, `ambiguous` ou `invalid`; a sincronização revalida o mesmo conteúdo antes de gravar.
- `missing` significa que não há ID público já registrado nem correspondência única segura no catálogo atual. Só esses candidatos podem virar rascunhos. Os demais resultados são reportados sem mutação.
- O modelo de execução diferencia `scheduled`, `manual_preview` e `manual_sync` e persiste status, escopo, contagens e falhas para consulta pelo painel administrativo.

## Falhas e segurança

- Uma coleta automática incompleta permanece `failed`/`partial`; o relatório é persistido sem payload de produtos.
- Uma execução manual que não comprovar o escopo termina sem gravações e registra a categoria, condição, termo e motivo.
- Se a API falhar ao registrar o diagnóstico, o erro original continua visível no resumo/log do GitHub Actions; a falha de registro também é exibida.
- O token permanece em GitHub Secrets e nunca é enviado ao frontend nem incluído em logs.
- O endpoint integral não aceita cobertura parcial. O endpoint manual não interpreta itens omitidos como remoções nem altera produtos existentes.
- Aplicações parciais da API por falha de banco devem ser identificadas no histórico e podem ser repetidas com segurança pela idempotência.

## Testes e critérios de aceitação

- Coleta integral no limite continua sem aplicar produtos e persiste o diagnóstico exibido no painel.
- A prévia manual mostra itens e correspondências sem gravar; a sincronização manual cria somente itens ausentes como rascunhos indisponíveis.
- Repetir a mesma sincronização manual não cria duplicatas e não altera produtos publicados.
- Termo, categoria ou condição inválidos, resultado com 20 itens, 429, ID duplicado/ausente, preço inválido ou imagem inválida não provocam escrita.
- A execução agendada continua validando cobertura integral, chamando apenas a rota de snapshot e atualizando `produtos.json` somente após sucesso completo.
- Testes de rota verificam autenticação, limite de payload, prévia sem escrita, aplicação aditiva, idempotência e registro explícito de falhas.
- Testes do painel verificam renderização de diagnóstico e link para o workflow de recuperação.
