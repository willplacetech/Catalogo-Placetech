const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');

// 📥 Importa rotas e modelos
const produtoRoutes = require('./routes/produtos');
const pedidoRoutes = require('./routes/pedidos');
const mlRoutes = require('./routes/mercadolivre');
const authRoutes = require('./routes/auth');
const SessaoProcessamento = require('./models/SessaoProcessamento');
const { requireAdmin } = require('./middleware/auth');
const { validarOpenAI } = require('./utils/openaiLista');
const { obterApiKey, ApiKeyVaultError } = require('./utils/apiKeyVault');
const { processarLoteIa } = require('./utils/processarLoteIa');
const Produto = require('./models/Produto');
const ApiKey = require('./models/ApiKey');
const IfonteSyncExecution = require('./models/IfonteSyncExecution');
const { criarAplicadorSnapshot, criarAplicadorManualIfonte } = require('./services/ifonteSync');
const { criarRepositorioIfonte } = require('./services/ifonteRepository');
const criarRotasIfonte = require('./routes/ifonte');

const app = express();
const repositoryIfonte = criarRepositorioIfonte({ Produto, Execucao: IfonteSyncExecution });
const aplicadorSnapshot = criarAplicadorSnapshot({ repository: repositoryIfonte });
const aplicadorManual = criarAplicadorManualIfonte({ repository: repositoryIfonte });
const rotasIfonte = criarRotasIfonte(IfonteSyncExecution, { aplicadorSnapshot, aplicadorManual });

// 🛡️ Confia no proxy do Render (X-Forwarded-For)
app.set('trust proxy', 1);

// ⚙️ Configurações do Mongoose
mongoose.set('strictQuery', true);

// 🛡️ Middlewares
app.use(cors({
  origin: [
    'http://localhost:5173',
    'https://placetechcatalogo.netlify.app',
    'https://front-eazr.onrender.com'
  ],
  credentials: true
}));
app.use('/api/ifonte', rotasIfonte);
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));

// ✅ CONFIGURAÇÕES DE PROCESSAMENTO
const CONFIG = {
  TAMANHO_LOTE: 15,          // 📦 15 linhas por lote (econômico e rápido)
  TIMEOUT_POR_LOTE: 60000,   // ⏱️ 60 segundos por lote
  MAX_TENTATIVAS: 2,         // 🔄 2 tentativas por lote
  MODELO: 'openai/gpt-oss-120b' // 🤖 Modelo Groq
};

// ✅ DIVIDE EM LOTES PRESERVANDO CATEGORIAS
function dividirListaEmLotes(texto) {
  const linhas = texto.split('\n').filter(l => l.trim().length > 0);
  const lotes = [];
  let blocoAtual = [];
  let contador = 0;
  let ultimaCategoria = '';

  for (const linha of linhas) {
    if (linha.includes('⬇️') || linha.includes('---') || linha.toUpperCase().includes('LINHA')) {
      ultimaCategoria = linha.trim();
    }
    blocoAtual.push(linha);
    contador++;
    if (contador >= CONFIG.TAMANHO_LOTE) {
      lotes.push({ conteudo: blocoAtual.join('\n'), categoriaContexto: ultimaCategoria });
      blocoAtual = [ultimaCategoria];
      contador = 0;
    }
  }
  if (blocoAtual.length > 0) {
    lotes.push({ conteudo: blocoAtual.join('\n'), categoriaContexto: ultimaCategoria });
  }
  return lotes.length ? lotes : [{ conteudo: texto, categoriaContexto: '' }];
}

// ✅ EXTRAI PRODUTOS DO JSON
function extrairProdutos(dadosLote) {
  const produtos = [];
  for (const cat of dadosLote.categorias || []) {
    for (const p of cat.produtos || []) {
      produtos.push({ ...p, _categoria: cat.nomeCategoria });
    }
  }
  return produtos;
}

// 🔌 ROTA 1: INICIAR NOVA SESSÃO
app.post('/api/produtos/processar-iniciar', requireAdmin, async (req, res) => {
  try {
    const { listaBruta } = req.body || {};
    const { provedorIa = 'groq', modeloIa, nomeInstanciaIa } = req.body || {};
    const modelosPadrao = {
      groq: CONFIG.MODELO,
      openai: 'gpt-4.1-mini',
      google: 'gemini-2.5-flash'
    };
    const modelo = provedorIa === 'groq' ? CONFIG.MODELO : (modeloIa || modelosPadrao[provedorIa]);
    try {
      if (!['groq', 'openai', 'google'].includes(provedorIa)) throw new Error('Provedor de IA inválido.');
      if (req.body?.apiKey !== undefined) {
        throw new Error('Cadastre a chave em Configurações; o processamento não aceita chaves enviadas pelo navegador.');
      }
      if (provedorIa === 'google' && (typeof modelo !== 'string' || !/^[a-zA-Z0-9._:-]{1,150}$/.test(modelo))) {
        throw new Error('Informe um modelo válido do Google Gemini.');
      }
      const apiKey = await obterApiKey(provedorIa);
      if (!apiKey) {
        const nomeProvedor = provedorIa === 'google' ? 'Google Gemini' : provedorIa === 'openai' ? 'OpenAI' : 'Groq';
        return res.status(503).json({
          sucesso: false,
          erro: `Cadastre uma chave de ${nomeProvedor} em Configurações ou configure sua variável de ambiente no backend.`
        });
      }
      if (provedorIa === 'openai') validarOpenAI(apiKey, modelo);
    } catch (erro) {
      const status = erro instanceof ApiKeyVaultError ? erro.statusCode : 400;
      return res.status(status).json({ sucesso: false, erro: erro.message });
    }
    if (typeof listaBruta !== 'string' || listaBruta.trim().length === 0) {
      return res.status(400).json({ sucesso: false, erro: 'Lista vazia' });
    }

    const lotesDados = dividirListaEmLotes(listaBruta);
    const sessao = await SessaoProcessamento.create({
      status: 'iniciada',
      listaBruta,
      provedorIa,
      modeloIa: modelo,
      nomeInstanciaIa: typeof nomeInstanciaIa === 'string' ? nomeInstanciaIa.slice(0, 100) : '',
      totalLotes: lotesDados.length,
      lotes: lotesDados.map((_, i) => ({ indice: i, status: 'pendente' })),
      produtos: [],
      atualizadaEm: Date.now()
    });

    console.log(`🆕 Sessão ${sessao._id} criada com ${lotesDados.length} lotes | Provedor: ${provedorIa}`);
    res.json({ sucesso: true, sessaoId: sessao._id, totalLotes: lotesDados.length });

  } catch (erro) {
    console.error('❌ Erro ao criar sessão:', erro);
    res.status(500).json({ sucesso: false, erro: erro.message });
  }
});

// 🔌 ROTA 2: PROCESSAR PRÓXIMO LOTE
app.post('/api/produtos/processar-proximo/:sessaoId', requireAdmin, async (req, res) => {
  try {
    const { sessaoId } = req.params;
    let sessao = await SessaoProcessamento.findById(sessaoId);

    if (!sessao) {
      return res.status(404).json({ sucesso: false, erro: 'Sessão não encontrada' });
    }

    const loteIndex = sessao.lotes.findIndex(l => l.status === 'pendente');

    if (loteIndex === -1) {
      sessao.status = sessao.lotes.some(l => l.status === 'falhou') ? 'parcial' : 'concluida';
      sessao.atualizadaEm = Date.now();
      await sessao.save();

      return res.json({
        sucesso: true,
        concluido: true,
        sessao: {
          status: sessao.status,
          totalLotes: sessao.totalLotes,
          lotesConcluidos: sessao.lotesConcluidos,
          lotesFalhos: sessao.lotesFalhos,
          totalProdutos: sessao.totalProdutos
        },
        produtos: sessao.produtos
      });
    }

    let apiKey;
    try {
      if (req.body?.apiKey !== undefined) {
        return res.status(400).json({
          sucesso: false,
          erro: 'Cadastre a chave em Configurações; o processamento não aceita chaves enviadas pelo navegador.'
        });
      }
      apiKey = await obterApiKey(sessao.provedorIa);
      if (!apiKey) {
        const nomeProvedor = sessao.provedorIa === 'google' ? 'Google Gemini' : sessao.provedorIa === 'openai' ? 'OpenAI' : 'Groq';
        return res.status(503).json({
          sucesso: false,
          erro: `Cadastre uma chave de ${nomeProvedor} em Configurações ou configure sua variável de ambiente no backend.`
        });
      }
      if (sessao.provedorIa === 'openai') validarOpenAI(apiKey, sessao.modeloIa);
      if (sessao.provedorIa === 'google' && !/^[a-zA-Z0-9._:-]{1,150}$/.test(sessao.modeloIa || '')) {
        return res.status(400).json({ sucesso: false, erro: 'O modelo configurado para Google Gemini é inválido.' });
      }
    } catch (erro) {
      const status = erro instanceof ApiKeyVaultError ? erro.statusCode : 400;
      return res.status(status).json({ sucesso: false, erro: erro.message });
    }
    const lote = sessao.lotes[loteIndex];
    const lotesDados = dividirListaEmLotes(sessao.listaBruta);
    const dadosLote = lotesDados[loteIndex];

    lote.status = 'processando';
    lote.iniciadoEm = Date.now();
    lote.tentativas += 1;
    sessao.status = 'processando';
    sessao.atualizadaEm = Date.now();
    await sessao.save();

    console.log(`🔄 Sessão ${sessaoId} | Lote ${loteIndex + 1}/${sessao.totalLotes} | Tentativa ${lote.tentativas}`);

    try {
      const resultado = await processarLoteIa({
        loteTexto: dadosLote.conteudo,
        contexto: dadosLote.categoriaContexto,
        sessao,
        apiKey
      });
      const produtosNovos = extrairProdutos(resultado);

      lote.status = 'concluido';
      lote.concluidoEm = Date.now();
      lote.produtos = produtosNovos;
      sessao.lotesConcluidos += 1;
      sessao.totalProdutos += produtosNovos.length;
      sessao.produtos.push(...produtosNovos);
      sessao.atualizadaEm = Date.now();

      const temPendentes = sessao.lotes.some(l => l.status === 'pendente');
      const temFalhos = sessao.lotes.some(l => l.status === 'falhou');
      if (!temPendentes && !temFalhos) sessao.status = 'concluida';
      else if (!temPendentes && temFalhos) sessao.status = 'parcial';

      await sessao.save();

      console.log(`✅ Lote ${loteIndex + 1} OK | +${produtosNovos.length} produtos | Total: ${sessao.totalProdutos}`);

      res.json({
        sucesso: true,
        concluido: false,
        loteProcessado: loteIndex + 1,
        produtosNovos: produtosNovos.length,
        sessao: {
          status: sessao.status,
          totalLotes: sessao.totalLotes,
          lotesConcluidos: sessao.lotesConcluidos,
          lotesFalhos: sessao.lotesFalhos,
          totalProdutos: sessao.totalProdutos
        }
      });

    } catch (erroLote) {
      lote.status = lote.tentativas >= CONFIG.MAX_TENTATIVAS ? 'falhou' : 'pendente';
      lote.erro = erroLote.message;

      if (lote.status === 'falhou') {
        sessao.lotesFalhos += 1;
      }

      sessao.atualizadaEm = Date.now();
      const temPendentes = sessao.lotes.some(l => l.status === 'pendente');
      const temFalhos = sessao.lotes.some(l => l.status === 'falhou');
      if (!temPendentes && !temFalhos) sessao.status = 'concluida';
      else if (!temPendentes && temFalhos) sessao.status = 'parcial';

      await sessao.save();

      console.log(`❌ Lote ${loteIndex + 1} FALHOU: ${erroLote.message} | Tentativa ${lote.tentativas}/${CONFIG.MAX_TENTATIVAS}`);

      res.json({
        sucesso: lote.status === 'pendente',
        concluido: false,
        loteProcessado: loteIndex + 1,
        tentouNovamente: lote.status === 'pendente',
        erro: erroLote.message,
        sessao: {
          status: sessao.status,
          totalLotes: sessao.totalLotes,
          lotesConcluidos: sessao.lotesConcluidos,
          lotesFalhos: sessao.lotesFalhos,
          totalProdutos: sessao.totalProdutos
        }
      });
    }

  } catch (erro) {
    console.error('❌ Erro:', erro);
    res.status(500).json({ sucesso: false, erro: erro.message });
  }
});

// 🔌 ROTA 3: VER STATUS DA SESSÃO
app.get('/api/produtos/processar-status/:sessaoId', requireAdmin, async (req, res) => {
  try {
    const sessao = await SessaoProcessamento.findById(req.params.sessaoId);
    if (!sessao) {
      return res.status(404).json({ sucesso: false, erro: 'Sessão não encontrada' });
    }

    res.json({
      sucesso: true,
      sessao: {
        _id: sessao._id,
        status: sessao.status,
        provedorIa: sessao.provedorIa,
        modeloIa: sessao.modeloIa,
        totalLotes: sessao.totalLotes,
        lotesConcluidos: sessao.lotesConcluidos,
        lotesFalhos: sessao.lotesFalhos,
        totalProdutos: sessao.totalProdutos,
        criadaEm: sessao.criadaEm,
        atualizadaEm: sessao.atualizadaEm,
        lotes: sessao.lotes.map(l => ({
          indice: l.indice, status: l.status, tentativas: l.tentativas, erro: l.erro
        }))
      },
      produtos: sessao.produtos
    });

  } catch (erro) {
    res.status(500).json({ sucesso: false, erro: erro.message });
  }
});

// 🔌 ROTA 4: RETENTAR LOTES FALHOS
app.post('/api/produtos/processar-retentar/:sessaoId', requireAdmin, async (req, res) => {
  try {
    const sessao = await SessaoProcessamento.findById(req.params.sessaoId);
    if (!sessao) {
      return res.status(404).json({ sucesso: false, erro: 'Sessão não encontrada' });
    }

    let retentados = 0;
    sessao.lotes.forEach(l => {
      if (l.status === 'falhou') {
        l.status = 'pendente';
        l.erro = undefined;
        retentados++;
      }
    });

    sessao.lotesFalhos = 0;
    sessao.status = 'processando';
    sessao.atualizadaEm = Date.now();
    await sessao.save();

    console.log(`🔁 Sessão ${sessao._id}: ${retentados} lote(s) marcados para nova tentativa`);

    res.json({
      sucesso: true,
      mensagem: `${retentados} lote(s) marcados para nova tentativa`,
      sessaoId: sessao._id
    });

  } catch (erro) {
    res.status(500).json({ sucesso: false, erro: erro.message });
  }
});

// 🛣️ Rotas existentes mantidas
app.use('/api/auth', authRoutes);
app.use('/api/produtos', produtoRoutes);
app.use('/api/filtros', require('./routes/filtros'));
app.use('/api/pedidos', pedidoRoutes);
app.use('/api/ml', mlRoutes);
app.use('/api/troca', require('./routes/tradein'));
app.use('/api/configuracoes/api-keys', require('./routes/apiKeys'));

// 🧪 Rota de teste
app.get('/api', (req, res) => {
  res.json({
    mensagem: 'API da Loja rodando! 🚀',
    processador: {
      provedor: 'Groq',
      modelo: CONFIG.MODELO,
      tamanhoLote: CONFIG.TAMANHO_LOTE,
      timeoutPorLote: `${CONFIG.TIMEOUT_POR_LOTE / 1000}s`,
      maxTentativas: CONFIG.MAX_TENTATIVAS
    }
  });
});

// 🔗 Conectar MongoDB, garantir índices e só então aceitar pedidos
const { iniciarServidor } = require('./utils/iniciarServidor');
const Pedido = require('./models/Pedido');
const TradeIn = require('./models/TradeIn');
const User = require('./models/User');
const ConfiguracaoTroca = require('./models/ConfiguracaoTroca');

async function prepararIndices() {
  await Promise.all([
    Produto.syncIndexes(),
    Pedido.syncIndexes(),
    TradeIn.syncIndexes(),
    User.syncIndexes(),
    ConfiguracaoTroca.syncIndexes(),
    ApiKey.syncIndexes(),
    IfonteSyncExecution.syncIndexes()
  ]);
});

app.post('/api/publicar-selecionados', async (req, res) => {
  try {
    const { ids } = req.body;
    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ erro: 'IDs dos produtos são obrigatórios' });
    }

    const resultado = await Produto.updateMany(
      { _id: { $in: ids } },
      { $set: { catalogoStatus: 'publicado' } }
    );

    res.json({ 
      sucesso: true, 
      publicados: resultado.modifiedCount,
      mensagem: `${resultado.modifiedCount} produto(s) selecionado(s) publicado(s)!` 
    });
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

const PORT = process.env.PORT || 5000;

iniciarServidor({
  conectar: () => mongoose.connect(process.env.MONGODB_URI, { dbName: 'catalogo' })
    .then(() => console.log('✅ MongoDB Atlas CONECTADO com sucesso!')),
  prepararIndices,
  iniciar: () => new Promise((resolve, reject) => {
    const servidor = app.listen(PORT, err => {
      if (err) return reject(err);
      console.log(`\n🚀 Servidor rodando em: http://localhost:${PORT}`);
      console.log(`📚 API disponível em: http://localhost:${PORT}/api`);
      console.log(`🤖 Processador: GROQ | Modelo: ${CONFIG.MODELO}`);
      console.log(`📦 Lotes: ${CONFIG.TAMANHO_LOTE} linhas | ⏱️ Timeout: ${CONFIG.TIMEOUT_POR_LOTE / 1000}s | 🔄 Retry: ${CONFIG.MAX_TENTATIVAS}x`);
      resolve(servidor);
    });
  })
}).catch(erro => {
  console.error('❌ Não foi possível iniciar o servidor:', erro.message);
  process.exit(1);
});
