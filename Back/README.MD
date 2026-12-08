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
# Opcional: use uma das alternativas ao cadastro pelo painel
OPENAI_API_KEY=
GEMINI_API_KEY=
# Obrigatória para cadastrar e criptografar chaves no painel
API_KEYS_ENCRYPTION_KEY=
```

`ADMIN_PASSWORD` e `JWT_SECRET` não devem ser commitados nem compartilhados. O frontend pode apontar para outra API usando `VITE_API_URL` no ambiente de build.

### Chaves de provedores de IA

Em **Configurações**, um administrador pode cadastrar e remover chaves da OpenAI, Groq e Google Gemini. As chaves cadastradas são criptografadas no MongoDB com AES-256-GCM; o backend nunca as retorna ao frontend. O navegador envia uma chave somente no cadastro ou substituição e não a inclui nas chamadas de processamento. Uma chave cadastrada tem precedência sobre as variáveis de ambiente correspondentes (`OPENAI_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY` ou `GOOGLE_API_KEY`).

Gere uma chave mestra aleatória de 32 bytes com:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Configure o resultado como `API_KEYS_ENCRYPTION_KEY` no ambiente de produção do backend, sem adicioná-lo ao repositório. O valor deve conter exatamente 64 caracteres hexadecimais. Faça backup seguro e mantenha-o estável: perder ou trocar essa chave sem recriptografar os registros torna as chaves cadastradas ilegíveis. Para trocar a chave mestra, recriptografe os registros com a chave antiga antes de alterar a configuração.

Os endpoints `/api/configuracoes/api-keys` (GET), `/api/configuracoes/api-keys/:provider` (PUT/DELETE) exigem perfil administrador. O payload de cadastro contém `apiKey`; as respostas de status contêm apenas o provedor, se está configurado e a origem (`settings` ou `environment`).

No painel administrativo de produtos, **Buscar imagem com IA** pesquisa imagens públicas pelo nome do produto, usa a `GROQ_API_KEY` para ordenar as sugestões e só grava a URL depois que o administrador escolhe uma candidata. Os endpoints de busca e gravação exigem perfil administrador; confirme os direitos de uso da imagem no site de origem antes de publicá-la.

## Sincronização pública da iFonte

> **Desativada permanentemente:** a iFonte removeu o site de origem. O crawler público não pode ser instanciado, a fábrica de coletores falha explicitamente e os comandos, workflows e agendadores de coleta estão desativados. As rotas que iniciariam coleta respondem HTTP 410.

O histórico iFonte, o recebimento de snapshots enviados anteriormente e a aplicação/reprodução manual desses snapshots permanecem disponíveis. Esses caminhos processam apenas dados já coletados e não navegam nem fazem requisições ao site removido. Não reative a coleta sem uma nova origem e uma revisão explícita.