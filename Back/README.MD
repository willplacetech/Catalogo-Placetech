# Placetech Backend

API da Placetech Lindoia — Sistema de Catálogo e Pedidos

## Tecnologias
- Node.js + Express
- MongoDB
- Mercado Livre / Extração de links

## Variáveis de Ambiente
Crie um arquivo `.env`:

```env
MONGODB_URI=mongodb+srv://...
PORT=5000
ADMIN_USER=admin
ADMIN_PASSWORD=uma-senha-forte
JWT_SECRET=uma-chave-longa-e-aleatoria
```

`ADMIN_PASSWORD` e `JWT_SECRET` não devem ser commitados nem compartilhados. O frontend pode apontar para outra API usando `VITE_API_URL` no ambiente de build.

## Sincronização pública da iFonte

A coleta usa Playwright para navegar pela interface pública da iFonte, sem login, interceptação de respostas ou chamadas a endpoints da iFonte. A cobertura combina categorias, condições e buscas por aliases; qualquer lista que não estabilize ou cuja cobertura não possa ser comprovada interrompe a execução.

```powershell
npm run ifonte:sync
npm run ifonte:sync -- --max-products=1
```

O monitoramento agendado roda pelo GitHub Actions de segunda a sábado às 11h de São Paulo (14h UTC), e também pode ser iniciado manualmente. Configure na API `IFONTE_SYNC_TOKEN`, no GitHub Secret o mesmo nome `IFONTE_SYNC_TOKEN` e no GitHub Variable `IFONTE_API_URL` com a URL HTTPS completa de `POST /api/ifonte/snapshot`.

O workflow envia snapshots completos à API do projeto. Alterações de preço/imagem e novos produtos permanecem indisponíveis como rascunhos até revisão administrativa. `produtos.json` e o resumo do job só refletem diferenças reais; o snapshot só é salvo após confirmação da API. O workflow não recebe `MONGODB_URI` nem credenciais da iFonte.

### Recuperação manual de produtos ausentes

Na aba **Actions**, execute **Monitor iFonte** com `workflow_dispatch` e informe:

- `query`: termo obrigatório para a busca pública;
- `category` e `condition`: valores exatamente como aparecem na interface da iFonte;
- `action`: `preview` (padrão, sem gravações) ou `sync`.

O escopo manual precisa ser completo e retornar menos de 20 resultados; atingir o limite visível bloqueia a operação por segurança. `preview` classifica os itens sem alterar o catálogo. `sync` cria somente rascunhos indisponíveis para produtos realmente ausentes; não atualiza produtos existentes. Nenhuma execução manual altera `produtos.json`, que continua reservado ao monitoramento agendado com cobertura completa.

Falhas de coleta ficam no histórico iFonte do painel administrativo com o escopo, motivo e quantidade observada/limite. O link **Recuperar produtos ausentes** abre o workflow; a prévia é a opção inicial. Configure `IFONTE_API_URL` como variável do repositório e `IFONTE_SYNC_TOKEN` como secret no GitHub Actions e na API. O token não deve ser colocado no frontend nem em logs.

Para executar localmente, use apenas a simulação `npm run ifonte:sync`; não configure credenciais de produção em testes. Uma resposta HTTP 429, cobertura incompleta, falha da API ou resposta parcial interrompe o monitoramento sem substituir o snapshot.

Configure os segredos e variáveis necessários antes de habilitar o workflow. A URI do MongoDB compartilhada anteriormente deve ser rotacionada; ela não faz parte deste workflow e não deve ser colocada no repositório.