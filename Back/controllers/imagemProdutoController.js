const mongoose = require('mongoose');
const Produto = require('../models/Produto');
const { ApiKeyVaultError, obterApiKey } = require('../utils/apiKeyVault');
const {
  buscarImagensComIA,
  ImageSearchError,
  validarUrlImagemCandidata
} = require('../utils/imagemSearch');

function responderErroBusca(res, error) {
  if (error instanceof ApiKeyVaultError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  if (error instanceof ImageSearchError && error.code === 'IMAGE_SEARCH_CONFIG') {
    return res.status(503).json({ error: error.message });
  }
  if (error instanceof ImageSearchError && error.code === 'IMAGE_SEARCH_PROVIDER') {
    return res.status(502).json({ error: error.message });
  }
  console.error('Erro ao buscar imagens de produto:', error);
  return res.status(500).json({ error: 'Não foi possível buscar imagens para este produto.' });
}

exports.buscar = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: 'Identificador de produto inválido.' });
  }

  let produto;
  try {
    produto = await Produto.findById(req.params.id);
  } catch (error) {
    console.error('Erro ao carregar produto para buscar imagens:', error);
    return res.status(500).json({ error: 'Não foi possível carregar o produto para buscar imagens.' });
  }
  if (!produto) return res.status(404).json({ error: 'Produto não encontrado.' });

  const query = String(req.body?.query ?? produto.nome).trim();
  if (query.length < 2 || query.length > 180) {
    return res.status(400).json({ error: 'A busca deve ter entre 2 e 180 caracteres.' });
  }

  try {
    const apiKey = await obterApiKey('groq');
    const candidatas = await buscarImagensComIA(query, { apiKey });
    return res.json({ sucesso: true, query, candidatas });
  } catch (error) {
    return responderErroBusca(res, error);
  }
};

exports.aplicar = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ error: 'Identificador de produto inválido.' });
  }

  const imagem = validarUrlImagemCandidata(req.body?.imagem);
  if (!imagem) {
    return res.status(400).json({ error: 'Informe uma URL HTTPS pública válida para a imagem.' });
  }

  try {
    const produto = await Produto.findByIdAndUpdate(
      req.params.id,
      { $set: { imagem } },
      { new: true, runValidators: true }
    );
    if (!produto) return res.status(404).json({ error: 'Produto não encontrado.' });
    return res.json({ sucesso: true, produto: { _id: produto._id, imagem: produto.imagem } });
  } catch (error) {
    console.error('Erro ao salvar imagem de produto:', error);
    return res.status(500).json({ error: 'Não foi possível salvar a imagem do produto.' });
  }
};
