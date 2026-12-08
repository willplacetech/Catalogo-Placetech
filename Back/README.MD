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
GROQ_API_KEY=chave-da-groq
```

`ADMIN_PASSWORD` e `JWT_SECRET` não devem ser commitados nem compartilhados. O frontend pode apontar para outra API usando `VITE_API_URL` no ambiente de build.

No painel administrativo de produtos, **Buscar imagem com IA** pesquisa imagens públicas pelo nome do produto, usa a `GROQ_API_KEY` para ordenar as sugestões e só grava a URL depois que o administrador escolhe uma candidata. Os endpoints de busca e gravação exigem perfil administrador; confirme os direitos de uso da imagem no site de origem antes de publicá-la.

## Sincronização pública da iFonte

> **Desativada permanentemente:** a iFonte removeu o site de origem. O crawler público não pode ser instanciado, a fábrica de coletores falha explicitamente e os comandos, workflows e agendadores de coleta estão desativados. As rotas que iniciariam coleta respondem HTTP 410.

O histórico iFonte, o recebimento de snapshots enviados anteriormente e a aplicação/reprodução manual desses snapshots permanecem disponíveis. Esses caminhos processam apenas dados já coletados e não navegam nem fazem requisições ao site removido. Não reative a coleta sem uma nova origem e uma revisão explícita.