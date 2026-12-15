const mongoose = require('mongoose');
const { produtoPublicavel } = require('../utils/publicavel');

// Publicação em lote nunca publica rascunho sem margem definida:
// pendente da importação só sai depois que a margem é adicionada no admin.
async function publicarProdutos(Produto, produtos) {
  const publicaveis = produtos.filter(produto =>
    produto.catalogoStatus === 'rascunho' && produtoPublicavel(produto));
  const puladosSemMargem = produtos.filter(produto =>
    produto.catalogoStatus === 'rascunho' && !produtoPublicavel(produto)).length;
  let publicados = 0;
  if (publicaveis.length) {
    const resultado = await Produto.updateMany(
      { _id: { $in: publicaveis.map(produto => produto._id) }, catalogoStatus: 'rascunho' },
      { $set: { catalogoStatus: 'publicado', disponivel: true } }
    );
    publicados = resultado.modifiedCount;
  }
  return { publicados, puladosSemMargem };
}

function criarPublicarSelecionados(Produto) {
  return async (req, res) => {
    try {
      const { ids } = req.body || {};
      if (!Array.isArray(ids) || ids.length === 0) {
        return res.status(400).json({ erro: 'IDs dos produtos são obrigatórios' });
      }
      const idsValidos = [...new Set(ids.map(String).filter(id => mongoose.isValidObjectId(id)))];
      const produtos = idsValidos.length
        ? await Produto.find({ _id: { $in: idsValidos } }).lean()
        : [];
      const { publicados, puladosSemMargem } = await publicarProdutos(Produto, produtos);
      const pulados = ids.length - publicados;
      return res.json({
        sucesso: true,
        publicados,
        puladosSemMargem,
        pulados,
        mensagem: `${publicados} produto(s) selecionado(s) publicado(s)!` +
          (puladosSemMargem ? ` ${puladosSemMargem} pulado(s) sem margem definida.` : '')
      });
    } catch (erro) {
      return res.status(500).json({ erro: erro.message });
    }
  };
}

function criarPublicarPendentes(Produto) {
  return async (req, res) => {
    try {
      const rascunhos = await Produto.find({ catalogoStatus: 'rascunho' }).lean();
      const { publicados, puladosSemMargem } = await publicarProdutos(Produto, rascunhos);
      return res.json({
        sucesso: true,
        publicados,
        puladosSemMargem,
        pulados: puladosSemMargem,
        mensagem: `${publicados} produto(s) publicado(s) com sucesso!` +
          (puladosSemMargem ? ` ${puladosSemMargem} pulado(s) sem margem definida.` : '')
      });
    } catch (erro) {
      return res.status(500).json({ erro: erro.message });
    }
  };
}

module.exports = { criarPublicarSelecionados, criarPublicarPendentes, publicarProdutos };
