const { normalizarPreco, normalizarMargem, calcularMargem, calcularPrecoComMargem } = require('../utils/precoUtils');

module.exports = (Produto) => async (req, res) => {
  const { produtos } = req.body;
  if (!Array.isArray(produtos) || !produtos.length) {
    return res.status(400).json({ error: 'Informe uma lista de produtos.' });
  }
  const resultados = { sucesso: [], ignorados: [], erros: [], total: produtos.length };
  const nomes = new Set();
  for (const [indice, item] of produtos.entries()) {
    const nome = typeof item?.nome === 'string' ? item.nome.trim() : '';
    try {
      const preco = normalizarPreco(item?.preco);
      const temVenda = item?.precoPersonalizado !== undefined && item.precoPersonalizado !== null && item.precoPersonalizado !== '';
      const precoPersonalizado = temVenda ? normalizarPreco(item.precoPersonalizado) : undefined;
      const temMargem = item?.margem !== undefined && item.margem !== null && item.margem !== '';
      const margemEntrada = temMargem ? normalizarMargem(item.margem) : undefined;
      if (!nome || !Number.isFinite(preco) || preco <= 0 || (temVenda && (!Number.isFinite(precoPersonalizado) || precoPersonalizado <= 0))) {
        throw new Error('Nome e preços válidos são obrigatórios.');
      }
      const chave = nome.toLowerCase();
      if (nomes.has(chave)) throw new Error('Nome repetido na lista; revise o preço deste item.');
      nomes.add(chave);
      const regex = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      let encontrados = await Produto.find({ nome: { $regex: `^${regex}$`, $options: 'i' } }).limit(2);
      if (!encontrados.length) encontrados = await Produto.find({ 'variants.nomeLegado': { $regex: `^${regex}$`, $options: 'i' } }).limit(2);
      if (!encontrados.length) {
        resultados.ignorados.push({ indice, nome, motivo: 'Produto não cadastrado' });
        continue;
      }
      if (encontrados.length > 1) throw new Error('Há mais de um produto com este nome no cadastro.');
      if (encontrados[0].variants?.length) {
        const variantes = encontrados[0].variants.filter(v => v.nomeLegado?.trim().toLowerCase() === chave);
        if (variantes.length !== 1) throw new Error('Informe o nome completo de uma variante (modelo, cor e capacidade).');
        const variante = variantes[0];
        const margemAtual = Number.isFinite(variante.margem)
          ? variante.margem
          : Number.isFinite(Number(variante.precoCusto)) && Number(variante.precoCusto) > 0
            ? calcularMargem(variante.preco, variante.precoCusto)
            : Number.isFinite(Number(variante.preco)) && Number(variante.preco) > 0
              ? calcularMargem(variante.preco, preco) : undefined;
        const margem = margemEntrada ?? (temVenda ? calcularMargem(precoPersonalizado, preco) : margemAtual);
        const precoFinal = margem === undefined ? undefined : calcularPrecoComMargem(preco, margem);
        const campos = {
          'variants.$.precoCusto': preco,
          ...(margem !== undefined ? { 'variants.$.margem': margem, 'variants.$.preco': precoFinal } : {})
        };
        const atualizado = await Produto.findOneAndUpdate({ _id: encontrados[0]._id, 'variants._id': variantes[0]._id }, { $set: campos }, { new: true, runValidators: true });
        if (!atualizado) throw new Error('Variante não está mais cadastrada.');
        resultados.sucesso.push({ indice, nome, id: atualizado._id, variantId: variantes[0]._id, acao: 'atualizado' });
        continue;
      }
      const precoAtual = encontrados[0].precoPersonalizado || Number((Number(encontrados[0].preco) * 1.07 + 500).toFixed(2));
      const margemAtual = Number.isFinite(encontrados[0].margem)
        ? encontrados[0].margem
        : calcularMargem(precoAtual, encontrados[0].preco);
      const margem = margemEntrada ?? (temVenda ? calcularMargem(precoPersonalizado, preco) : margemAtual);
      const precoFinal = calcularPrecoComMargem(preco, margem);
      const campos = { preco, margem, precoPersonalizado: precoFinal };
      const atualizado = await Produto.findByIdAndUpdate(encontrados[0]._id, { $set: campos }, { new: true, runValidators: true });
      if (!atualizado) throw new Error('Produto não está mais cadastrado.');
      resultados.sucesso.push({ indice, nome: atualizado.nome, id: atualizado._id, acao: 'atualizado' });
    } catch (erro) {
      resultados.erros.push({ indice, nome, erro: erro.message });
    }
  }
  return res.json({ sucesso: resultados.erros.length === 0, resultados });
};
