const express = require('express');
const path = require('path');
const mongoose = require('mongoose');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const app = express();
const PORT = 38721;

// Conectar ao banco
const Produto = require(path.join(__dirname, 'models', 'Produto'));
const { criarPublicarSelecionados, criarPublicarPendentes } = require(path.join(__dirname, 'controllers', 'publicarSelecionados'));

app.use(express.json());
app.use(express.static(__dirname));

// Página principal
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'gerenciar-imagens.html'));
});

// Buscar próximo produto pendente
app.get('/api/proximo', async (req, res) => {
  try {
    const produto = await Produto.findOne({
      $or: [
        { imagem: { $in: [null, ''] } },
        { galeria: { $size: 0 } },
        { galeria: { $exists: false } },
      ],
    }).sort('_id');

    if (!produto) {
      return res.json({
        concluido: true,
        mensagem: 'Todos os produtos foram finalizados! 🎉',
      });
    }

    res.json({
      id: produto._id,
      nome: produto.nome,
      marca: produto.marca,
      chaveModelo: produto.chaveModelo,
      imagemAtual: produto.imagem,
    });
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// Salvar imagens selecionadas
app.post('/api/salvar', async (req, res) => {
  try {
    const { id, urls } = req.body;
    if (!urls || urls.length < 1) {
      return res.status(400).json({ erro: 'Selecione pelo menos 1 imagem' });
    }

    await Produto.findByIdAndUpdate(id, {
      imagem: urls[0],
      galeria: urls,
    });

    res.json({ sucesso: true });
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// Pular produto
app.post('/api/pular', async (req, res) => {
  try {
    const { id } = req.body;
    if (!id) {
      return res.status(400).json({ erro: 'ID do produto é obrigatório' });
    }
    await Produto.findByIdAndUpdate(id, { $set: { 'ifonteSync.status': 'not_found' } });
    res.json({ sucesso: true });
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// Publicar nunca publica pendente sem margem definida.
app.post('/api/publicar-pendentes', criarPublicarPendentes(Produto));
app.post('/api/publicar-selecionados', criarPublicarSelecionados(Produto));

// Iniciar servidor
async function iniciar() {
  try {
    await mongoose.connect(process.env.MONGODB_URI, {
      dbName: process.env.MONGODB_DB || 'catalogo',
    });
    console.log('✅ Conectado ao banco de dados');

    app.listen(PORT, () => {
      console.log(`✅ Servidor rodando em http://localhost:${PORT}`);
      console.log(`✅ Abra esse endereço no navegador para começar!\n`);
    });
  } catch (erro) {
    console.error('❌ Erro ao conectar:', erro.message);
    process.exit(1);
  }
}

iniciar();
