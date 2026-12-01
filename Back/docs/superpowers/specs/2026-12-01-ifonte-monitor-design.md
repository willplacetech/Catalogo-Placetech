# Monitoramento público de preços iFonte

**Status:** aguardando revisão do usuário
**Data:** 2026-12-01
**Escopo:** API Node.js, sincronização iFonte e GitHub Actions

## Contexto e objetivo

Automatizar a coleta sem login dos produtos Apple, Xiaomi e Garmin expostos pela vitrine pública da iFonte, comparar snapshots estruturados e refletir mudanças de preço e imagem na API como rascunhos para revisão administrativa.

O projeto já tem um sincronizador Node.js, repositório MongoDB, histórico de execuções e uma tela administrativa que lista e publica rascunhos. Hoje, porém, a rotina agendada no Render aplica custos confirmados diretamente nos produtos existentes e só cria rascunhos para produtos novos. O coletor atual também precisa ser ajustado para fornecer uma lista pública completa e normalizada antes de qualquer escrita.

Este desenho substitui as decisões anteriores de agendamento e aplicação automática de custos descritas em [2026-11-27-ifonte-sync-and-storefront-redesign-design.md](./2026-11-27-ifonte-sync-and-storefront-redesign-design.md). O redesign da vitrine pública descrito naquele documento permanece fora deste escopo.

## Decisões aprovadas

- Consultar somente Apple, Xiaomi e Garmin, sem login e sem tentar acessar dados autenticados.
- Usar Node.js, reaproveitando o serviço, modelos e regras atuais do backend.
- Fazer o GitHub Actions substituir o agendamento Cron do Render, mantendo 11h de São Paulo de segunda a sábado (14h UTC).
- Exigir que alterações em produtos existentes e produtos novos permaneçam indisponíveis em `rascunho` até revisão administrativa.
- Usar a URL de imagem pública da iFonte quando validada; a imagem de origem não substitui imagens específicas de variantes.
- Usar somente o resumo do GitHub Actions como canal de alerta; não integrar Telegram ou e-mail.
- Relatar produtos removidos do snapshot público, sem apagar, desativar ou alterar produtos na API por ausência.
- Não guardar URI do MongoDB, credencial de administrador ou credenciais da iFonte no workflow.

## Arquitetura

### Fluxo de execução

1. Um workflow em `.github/workflows/monitor-ifonte.yml` executa às 14h UTC de segunda a sábado e também permite execução manual.
2. O workflow envia `POST /api/ifonte/sincronizar` à API com um token de sincronização dedicado.
3. A API executa a coleta pública e o sincronizador Node.js usando a conexão MongoDB que já pertence ao processo da API. A rota não chama o ponto de entrada CLI que abre e fecha a conexão Mongoose global do servidor.
4. A API valida a cobertura das três marcas, prepara as alterações em memória e só então aplica os produtos confirmados.
5. A resposta contém o resultado da execução e o snapshot público normalizado.
6. O workflow compara o snapshot recebido ao `produtos.json` versionado, grava um resumo de mudanças no job summary e commita/pusha somente quando o snapshot mudou e a execução foi completa.

Uma execução parcial, falha de coleta ou resposta inválida não substitui `produtos.json` e não gera commit. Se a gravação no MongoDB ou o push do snapshot falhar, o erro deve ser visível e a próxima execução deve poder repetir o trabalho sem duplicar rascunhos.

### Autenticação e configuração

- A rota mantém o acesso administrativo atual e aceita, para a automação, um token Bearer dedicado `IFONTE_SYNC_TOKEN`.
- A validação do token é limitada à rota de sincronização, compara o valor sem comparação de strings de tempo variável e nunca registra o valor em logs ou respostas.
- O token é configurado como variável de ambiente da API e como GitHub Actions Secret com o mesmo nome.
- A URL completa da rota é configurada no GitHub Actions Variable `IFONTE_API_URL`.
- O workflow usa o `GITHUB_TOKEN` com permissão `contents: write` apenas para versionar o snapshot.
- `MONGODB_URI` permanece somente no ambiente já usado pela API. O GitHub Actions não recebe acesso direto ao banco.
- O cron de sincronização em `Back/render.yaml` é removido para evitar execuções duplicadas. A configuração do frontend em `render.yaml` na raiz não faz parte da mudança.

## Coleta e cobertura

- Preferir os dados públicos/guest consumidos pela própria vitrine. Usar Playwright apenas se necessário para percorrer a página pública e confirmar paginação que a interface efetivamente expõe.
- Não usar cookies, armazenamento de sessão, login nem credenciais da iFonte.
- Para cada marca, confirmar que a lista pública terminou de carregar, que os IDs estão presentes e únicos e que a busca por aliases comerciais corresponde exatamente ao conjunto de IDs daquela marca na lista pública.
- A cobertura se refere exclusivamente ao conjunto público visível naquela execução, nunca ao catálogo autenticado completo.
- Uma marca incompleta, divergência de IDs/contagens, resposta inválida ou HTTP 429 impede qualquer gravação de produtos na execução.
- Antes da primeira escrita, coletar e validar as três marcas e preparar todos os candidatos. Falhas durante as gravações devem marcar a execução como parcial/falha e não avançar o snapshot versionado.

## Snapshot e comparação

`produtos.json` contém somente os dados públicos necessários para comparar e revisar:

```json
{
  "version": 1,
  "products": [
    {
      "sourceProductId": "id-publico",
      "nome": "Nome público",
      "marca": "Apple",
      "imagem": "https://...",
      "precoMinimo": 0,
      "ofertas": [
        {
          "condicao": "Novo",
          "cor": "Natural",
          "armazenamento": "256GB",
          "preco": 0
        }
      ]
    }
  ]
}
```

- Produtos são ordenados por `sourceProductId`; ofertas, por uma identidade estável baseada em condição, cor e armazenamento.
- Se a origem fornecer um ID público estável de oferta, ele é preferido. Ofertas sem esses atributos não autorizam correspondência de variante.
- Campos voláteis como horário de coleta e `updated_at` não entram no snapshot, evitando commits sem alteração comercial.
- A comparação identifica itens adicionados, removidos e campos alterados, exibindo valores anteriores e atuais (`de → para`).
- O resumo do GitHub Actions só detalha mudanças reais. Sem diferença, não há commit do JSON.
- Preços mínimos agregados são registrados como referência pública, mas nunca aplicados automaticamente a todas as variantes.
- Estoque e disponibilidade não são inferidos da vitrine pública.

## Regras de aplicação na API

### Produtos existentes

- Reutilizar o pareamento atual de modelo e variante. Só atualizar um custo quando a oferta individual e os atributos identificarem uma variante de forma inequívoca; manter a regra atual de menor custo confirmado por variante.
- Não alterar variante ambígua, preço ausente/inválido ou produto que não tenha correspondência segura.
- Quando um custo confirmado ou a imagem principal validada realmente mudar, atualizar esses dados e mover o produto para `catalogoStatus: 'rascunho'`, com o produto e suas variantes indisponíveis até revisão.
- Preservar a margem da variante e recalcular o preço de venda pela regra já usada no sincronizador. Como o produto fica em rascunho e indisponível, esse valor não é publicado automaticamente.
- Uma imagem pública nova pode substituir apenas a imagem principal do produto. Não sobrescrever imagens específicas de variantes.
- Se não houver mudança de preço ou imagem, não mover o produto publicado para rascunho.
- Salvar o ID de origem no produto para impedir duplicação em execuções futuras. IDs conflitantes ou correspondências múltiplas são tratados como ambíguos, sem escrita.

### Produtos novos

- Criar somente quando não existir correspondência segura no catálogo e a origem fornecer ID, nome, imagem pública válida e ofertas com preço positivo.
- Criar com `catalogoStatus: 'rascunho'`, produto e variantes indisponíveis e ID de origem persistido.
- Reutilizar a regra de margem aplicada aos rascunhos atuais; não publicar nem marcar estoque como disponível.
- Reexecuções com o mesmo ID não criam rascunhos duplicados.

### Remoções e campos não suportados

- Um item que desapareça da vitrine pública é somente reportado no diff. Não excluir produto, zerar estoque, desativar produto nem marcar como esgotado.
- Nome e disponibilidade da origem podem aparecer no snapshot/diff, mas não sobrescrevem nomes comerciais, estoque ou disponibilidade cadastrados na API.
- Falhas de correspondência permanecem registradas para revisão; não são tratadas como preço zero ou atualização válida.

## Histórico e revisão administrativa

- Preservar o histórico de execuções existente com modo, estado, horários, cobertura por marca, totais, falhas e resultado.
- Rascunhos ficam visíveis na lista administrativa existente e só podem ser publicados após revisão explícita, conforme a validação já presente na API.
- O diff `de → para` fica no resumo do workflow e no histórico Git de `produtos.json`; a tela administrativa continua mostrando o produto atualizado como rascunho.
- Uma execução parcial ou falha não pode ser apresentada como conclusão completa.

## Falhas e idempotência

- A coleta completa e as validações precedem qualquer alteração de produto.
- As escritas são condicionais ao estado atual do documento, preservando proteções contra mudanças concorrentes.
- Repetir uma execução após falha não duplica rascunhos e não rebaixa produtos sem mudança real.
- Erros de autenticação, coleta, validação, MongoDB ou push resultam em execução falha visível; não produzir sucesso falso nem atualizar o snapshot.
- Se a API tiver aplicado mudanças mas o commit do snapshot falhar, a próxima execução deve detectar o snapshot ainda divergente e concluir o versionamento sem duplicar alterações.

## Plano de validação

- Testes do coletor: parsing, classificação das três marcas, IDs duplicados/ausentes, paginação/cobertura incompleta e HTTP 429.
- Testes da normalização e do diff: ordenação estável, adição, remoção, preço e imagem alterados, sem ruído de timestamps.
- Testes do sincronizador: preço mínimo não aplicado a variantes sem correspondência exata; correspondência ambígua sem escrita; mudança real vira rascunho indisponível; nenhum delta não altera o status; produto novo idempotente.
- Testes da rota: acesso administrativo existente, token de automação válido/inválido, limite de requisições e resposta com execução/snapshot sem dados secretos.
- Testes do workflow/script de comparação com fixtures locais, sem credenciais de produção e sem acesso ao MongoDB real.
- Executar a suíte direcionada do backend, `git diff --check` e validação estática do workflow.
- Fazer primeiro uma execução simulada/dry-run e não executar contra a conta de produção nesta implementação.

## Fora de escopo

- Acesso ao catálogo autenticado, armazenamento de cookies ou automação de login.
- Escrita direta do GitHub Actions no MongoDB.
- E-mail, Telegram ou outro serviço externo de notificação.
- Exclusão/indisponibilidade automática por itens removidos da lista pública.
- Atualização de estoque, publicação automática ou alteração da vitrine/frontend.
- Alteração de preço de venda publicado sem revisão administrativa.

## Referências do projeto

- [Sincronizador iFonte](../../../services/ifonteSync.js)
- [Coletor público iFonte](../../../services/ifontePublicCrawler.js)
- [Repositório iFonte](../../../services/ifonteRepository.js)
- [Rotas iFonte](../../../routes/ifonte.js)
- [Modelo de execução](../../../models/IfonteSyncExecution.js)
- [Modelo de produto](../../../models/Produto.js)
- [Painel de produtos](../../../../Front/src/pages/ProdutosCrud.jsx)
