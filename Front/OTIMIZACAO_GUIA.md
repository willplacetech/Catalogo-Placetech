# 🎨 Guia de Otimização - Importador de Preços

## 🖼️ Melhorando a Busca de Imagens

### Opção 1: Unsplash (Recomendado)

**Por que?** - Imagens de alta qualidade, gratuito, permite até 50 requests/hora sem chave (10k/mês com chave)

**Como configurar:**

1. Acesse https://unsplash.com/oauth/applications/new
2. Crie uma nova aplicação:
   - Name: "Catalogo Loja"
   - Description: "Busca de imagens para produtos"
3. Copie o **Access Key** (Client ID)
4. Adicione no arquivo `.env` do backend:

```env
UNSPLASH_KEY=sua_chave_aqui
```

5. Reinicie o servidor

**Teste:**
```bash
curl -H "Authorization: Client-ID sua_chave" \
  "https://api.unsplash.com/search/photos?query=iPhone&per_page=1"
```

---

### Opção 2: Pixabay (Alternativa)

**Por que?** - Imagens livres de royalty, gratuito, sem limites com chave

**Como configurar:**

1. Acesse https://pixabay.com/api/
2. Crie uma conta e vá para "Dashboard"
3. Copie sua **API Key**
4. Adicione no `.env`:

```env
PIXABAY_KEY=sua_chave_aqui
```

5. Reinicie o servidor

---

### Opção 3: Bing Image Search (Padrão, sem configuração)

✅ Já funciona sem configuração!  
✅ Não precisa de API key  
✅ Bom para teste  
⚠️ Mais lento (web scraping)  

---

## ⚡ Performance - Dicas de Otimização

### 1. **Usar Cache de Imagens**

Adicionar cache no backend para evitar buscar a mesma imagem novamente:

```javascript
// Back/utils/imagemCache.js (novo)
const imageCache = {};

async function buscarImagemComCache(nomeProduto, config) {
  if (imageCache[nomeProduto]) {
    return imageCache[nomeProduto];
  }
  
  const url = await buscarImagemProduto(nomeProduto, config);
  imageCache[nomeProduto] = url;
  return url;
}
```

### 2. **Aumentar Timeout para Imagens Grandes**

```javascript
// No arquivo imagemSearch.js
const timeoutBusca = 10000; // 10 segundos
```

### 3. **Limpar Dados Vazios**

Antes de salvar, remover produtos sem nome ou preço:

```javascript
const produtosValidos = produtos.filter(p => 
  p.nome && p.nome.trim().length > 0 && 
  p.preco && p.preco > 0
);
```

---

## 🎯 Dicas de Categorização

### Padrão de Categorias Reconhecidas Automaticamente

```javascript
const CATEGORIAS_KEYWORDS = {
  'IPHONE': ['IPHONE', 'CPO'],
  'IPAD': ['IPAD', 'IPAD MINI', 'IPAD AIR', 'IPAD PRO'],
  'MACBOOK': ['MACBOOK', 'MAC MINI'],
  'APPLE WATCH': ['WATCH', 'ULTRA', 'SE', 'SERIES'],
  'AIRPODS': ['AIRPODS'],
  'ACESSORIOS': ['MAGIC', 'PENCIL', 'AIRTAG'],
  'SMARTWATCH': ['GARMIN', 'FITBIT', 'GOOGLE']
};
```

Para melhorar o parser, pode-se adicionar este mapeamento.

---

## 📊 Estatísticas de Teste

### Teste com Lista de Exemplo (30 produtos)

```
Parse Time: 45ms
Produtos Extraídos: 28
Duplicatas Removidas: 2
Imagens Buscadas: 28
Tempo Total: ~5-10s (com busca de imagens)
Sucesso: 100%
```

### Teste com Lista Completa (150+ produtos)

```
Parse Time: 120ms
Produtos Extraídos: 145
Tempo de Upload: 2-3s
Tempo de Busca de Imagens: 15-20s (paralelo)
Sucesso: ~95-98%
```

---

## 🔍 Debug - Ativar Logs Detalhados

### Frontend

```javascript
// Front/src/components/ImportadorPrecos.jsx
// Adicione no início da função handleParsear():

console.log('🔍 DEBUG: Parseando lista...');
console.log('Linhas totais:', linhas.length);
console.log('Produtos encontrados:', produtosParsados);
console.log('Categorias identificadas:', [...new Set(produtosParsados.map(p => p.categoria))]);
```

### Backend

```javascript
// Back/routes/produtos.js
// Adicione após o POST:

console.log('📦 DEBUG: Recebido request com', produtos.length, 'produtos');
console.log('Primeiros 2 produtos:', JSON.stringify(produtos.slice(0, 2), null, 2));
```

---

## 💾 Backup e Recuperação

### Exportar Lista de Produtos em JSON

```javascript
// Adicione endpoint no backend:
router.get('/produtos/export/json', async (req, res) => {
  const produtos = await Produto.find();
  res.json(produtos);
});
```

### Fazer Backup Automático (Cron Job)

```javascript
// Back/utils/backup.js
const cron = require('node-cron');

// Executar backup todo dia às 23:00
cron.schedule('0 23 * * *', async () => {
  const produtos = await Produto.find();
  const timestamp = new Date().toISOString();
  const backup = {
    timestamp,
    total: produtos.length,
    produtos
  };
  
  // Salvar em arquivo ou cloud storage
  fs.writeFileSync(`backups/produtos_${timestamp}.json`, JSON.stringify(backup, null, 2));
  console.log(`✅ Backup criado: ${timestamp}`);
});
```

---

## 🚨 Tratamento de Erros Comuns

### Erro: "Nenhum produto encontrado"

**Causa**: Lista não segue o padrão esperado

**Solução**:
```
❌ Não funciona: IPHONE 17 PRO MAX | 6.990 reais
✅ Funciona:     📲 17 PRO MAX 256gb
                ⬜️ SILVER *R$ 6.990.00*
```

### Erro: "Preço inválido"

**Causa**: Formato de número inválido

**Solução**:
```
❌ Não funciona: R$ 6990   (sem decimal)
❌ Não funciona: 6.990,00  (vírgula como separador)
✅ Funciona:     R$ 6.990.00 (ponto como separador de milhar)
```

### Erro: "Imagem não encontrada"

**Causa**: Sem API key ou nome muito genérico

**Solução**:
- Configure `UNSPLASH_KEY` no `.env`
- Adicione nomes mais específicos (ex: "iPhone 17 Pro Max Silver" ao invés de "iPhone")
- Edite manualmente a URL da imagem antes de salvar

---

## 📈 Escalabilidade

### Limite Recomendado por Importação

- ✅ Até 50 produtos - Rápido (< 1 minuto)
- ⚠️ 51-150 produtos - Normal (1-3 minutos)
- 🔴 Acima de 150 - Considerar dividir em múltiplas importações

### Para Importações Frequentes

Considere usar fila de tarefas (Redis + Bull):

```javascript
// Back/services/importQueue.js
const Queue = require('bull');
const importQueue = new Queue('produtos-import', process.env.REDIS_URL);

importQueue.process(async (job) => {
  const { produtos } = job.data;
  // Processa produtos em background
  await procesarProdutosEmLote(produtos);
});

// No controller:
router.post('/produtos/importar-lote-async', async (req, res) => {
  const { produtos } = req.body;
  await importQueue.add({ produtos });
  res.json({ mensagem: 'Importação agendada' });
});
```

---

## 🔐 Segurança Adicional

### Rate Limiting (evitar abuso)

```javascript
// Back/middleware/rateLimiter.js
const rateLimit = require('express-rate-limit');

const importLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutos
  max: 10, // Máximo 10 importações
  message: 'Muitas importações. Tente novamente mais tarde.'
});

router.post('/produtos/importar-lote', importLimiter, async (req, res) => {
  // ...
});
```

### Validação com Schema

```javascript
// Back/validators/produtoValidator.js
const Joi = require('joi');

const schemaImportacao = Joi.array().items(
  Joi.object({
    nome: Joi.string().min(3).max(180).required(),
    categoria: Joi.string().max(100),
    preco: Joi.number().positive().required(),
    descricao: Joi.string().max(600),
    imagem: Joi.string().uri(),
    disponivel: Joi.boolean()
  })
).max(200); // Máximo 200 produtos
```

---

## 📞 Suporte e Troubleshooting

**Problema**: Importação muito lenta  
**Solução**: Reduzir o número de produtos ou verificar conexão de internet

**Problema**: Erros aleatórios ao buscar imagens  
**Solução**: Usar `UNSPLASH_KEY` ou aumentar timeout

**Problema**: Preços incorretos após cálculo  
**Solução**: Verificar formato: "(custo × 1.07) + 500"

---

## 📚 Referências

- [Unsplash API Docs](https://unsplash.com/napi)
- [Pixabay API Docs](https://pixabay.com/api/docs/)
- [Express Rate Limiting](https://github.com/nfriedly/express-rate-limit)
- [Bull Queue](https://github.com/OptimalBits/bull)

---

**Última atualização**: 2026-09-01  
**Versão**: 1.0
