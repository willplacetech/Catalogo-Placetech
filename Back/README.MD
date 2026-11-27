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

A coleta usa apenas páginas e dados públicos da iFonte, sem login. A simulação não grava custos:

```powershell
npm run ifonte:sync
npm run ifonte:sync -- --max-products=1
```

Após revisar o relatório completo, a gravação de custos exige execução explícita:

```powershell
npm run ifonte:sync:apply
```

O processo verifica a cobertura do catálogo público combinando as buscas por marca e por linha (iPhone, iPad, Mac, Redmi e POCO, por exemplo) e pesquisa individualmente cada produto antes de alterar o custo. Falhas ou resultados incompletos bloqueiam as gravações da marca afetada; uma resposta HTTP 429 interrompe toda a coleta. Novos produtos ficam como rascunhos indisponíveis para revisão administrativa.

Para produtos legados sem variantes, a rotina atualiza o custo legado. Se o preço de venda era calculado a partir desse custo, ela preserva exatamente o valor público atual antes da troca, sem alterar o preço efetivamente exibido.

`render.yaml` descreve uma tarefa Cron para segunda a sábado às 11h de São Paulo (14h UTC). Ela só ficará ativa depois de provisionada no Render, com `MONGODB_URI` configurada e Chromium disponível no ambiente de execução.