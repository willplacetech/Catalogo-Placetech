# Placetech — Monorepo

Repositório único do sistema de catálogo e pedidos da Placetech Lindoia.

## Estrutura

```
.
├── render.yaml          # Blueprint do Render (serviços back, front e cron iFonte)
├── Back/                # API Node.js + Express + MongoDB
│   ├── server.js
│   ├── controllers/ routes/ models/ services/ utils/ scripts/ tests/
│   └── package.json
└── Front/               # Frontend Vite + React (SPA)
    ├── src/
    ├── public/
    └── package.json
```

| Pasta | Stack | Serviço no Render | URL atual |
|-------|-------|--------------------|-----------|
| `Back/` | Node + Express + Mongoose | web `back` + cron `catalogoloja-ifonte-sync` | https://back-ka2g.onrender.com |
| `Front/` | Vite + React 19 + Tailwind | static `front` (build `npm run build`, publica `./dist`) | https://front-eazr.onrender.com |

O `render.yaml` da raiz usa `rootDir` em cada serviço; **não há build na raiz do repositório**. Era justamente essa a falha: o Render procurava o frontend na raiz, onde não há `package.json`; com `rootDir: Front` o build passa a ocorrer dentro de `Front/`.

## Desenvolvimento local

Terminal 1 — API (porta 5000):

```powershell
cd Back
npm install
# crie Back/.env (ver tabela abaixo)
npm run dev
```

Terminal 2 — Front (porta 5173):

```powershell
cd Front
npm install
npm run dev
```

O frontend em dev usa `http://localhost:5000` automaticamente (`src/services/api.js`).

## Variáveis de ambiente

### Serviço `back` (Back/)

| Variável | Obrigatória | Obs. |
|----------|-------------|------|
| `MONGODB_URI` | sim | String de conexão do MongoDB Atlas; banco `catalogo` |
| `JWT_SECRET` | sim | Chave longa e aleatória para assinar tokens |
| `ADMIN_USER` | recomendada | Usuário admin padrão de login |
| `ADMIN_PASSWORD` | recomendada | Senha admin (nunca commitar) |
| `GROQ_API_KEY` | para IA | Processamento de listas com Groq |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | para trocas | Upload de fotos da troca |
| `UNSPLASH_ACCESS_KEY` / `PIXABAY_API_KEY` | opcionais | Busca automática de imagens de produtos |

`PORT` é injetado pelo Render; não precisa ser configurado.

### Serviço `front` (Front/)

| Variável | Obs. |
|----------|------|
| `VITE_API_URL` | Só se a URL da API mudar. Hoje o fallback em `src/services/api.js` já aponta para `https://back-ka2g.onrender.com` |

### Cron `catalogoloja-ifonte-sync`

- `MONGODB_URI` (obrigatória)
- Agenda: `0 14 * * 1-6` (seg a sáb, 11h de São Paulo / 14h UTC)
- Build: `npm ci && npx playwright install chromium`
- Start: `npm run ifonte:sync:apply`

## Deploy no Render (Blueprint)

1. Render → projeto conectado ao repositório `willplacetech/placetechBack` com o blueprint da raiz.
2. Os nomes `back` e `front` mapeiam nos serviços existentes (preserva `back-ka2g.onrender.com` e `front-eazr.onrender.com`).
3. No serviço `front`: **Root Directory = `Front`**, Build Command = `npm ci && npm run build`, Publish Directory = `./dist`.
4. No serviço `back`: **Root Directory = `Back`**, Build Command = `npm ci`, Start Command = `npm start`.
5. Preencha as variáveis `sync: false` no dashboard (MONGODB_URI, JWT_SECRET, senhas e chaves).
6. O CORS de `Back/server.js` já inclui `https://front-eazr.onrender.com`; se o Render gerar outra URL para o front, adicione a origem exata na lista.

## Saída do Netlify (tarefa pendente de cutover)

- [ ] Confirmar que o `front-eazr.onrender.com` publica o build deste monorepo e substitui o `placetechcatalogo.netlify.app`.
- [ ] Desativar o site no Netlify e arquivar o repo legado `willplacetech/Front`.
- [ ] Remover a origem `https://placetechcatalogo.netlify.app` da lista de CORS em `Back/server.js`.
- [ ] Os arquivos de redirect do Netlify (`public/netlify.toml` e `public/_redirects`) foram removidos deste monorepo; o SPA rewrite fica por conta das `routes` do blueprint.

## Testes

```powershell
cd Back; npm test          # testes node --test em tests/
cd Front; npm test         # testes unitários em tests/
cd Front; npm run build    # compilação de produção (gera Front/dist)
```

Observação: `tests/iniciarServidor.test.js` exige `utils/iniciarServidor.js`, que não existe no histórico atual — é falha pré-existente, não relacionada à migração do Render. Os demais testes do backend passam (53/54).

## Observações técnicas

- `package-lock.json` de `Back/` é versionado: o Render usa `npm ci`, que exige lockfile (foi removido do `.gitignore`).
- Os blueprints aninhados antigos foram excluídos; a fonte da verdade é o `render.yaml` da raiz.
- Detalhes da sincronização iFonte: `Back/README.MD`; documentação funcional em `FAQ.md` e `GUIA_VISUAL.md`.
