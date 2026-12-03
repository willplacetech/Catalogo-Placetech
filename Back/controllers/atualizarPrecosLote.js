const { normalizarPreco, normalizarMargem, calcularMargem, calcularPrecoComMargem } = require('../utils/precoUtils');

async function buscarProduto(Produto, regex) {
  let encontrados = await Produto.find({ nome: { $regex: `^${regex}$`, $options: 'i' } }).limit(2);
  if (!encontrados.length) encontrados = await Produto.find({ 'variants.nomeLegado': { $regex: `^${regex}$`, $options: 'i' } }).limit(2);
  return encontrados;
}

async function calcularMargemProduto(margemEntrada, temVenda, precoPersonalizado, preco, margemAtual) {
  let margem;
  if (margemEntrada !== undefined) {
    margem = margemEntrada;
  } else if (temVenda) {
    margem = calcularMargem(precoPersonalizado, preco);
  } else {
    margem = margemAtual;
  }
  return margem === undefined ? undefined : calcularPrecoComMargem(preco, margem);
}

async function processarVariante(Produto, encontrados, variante, margemEntrada, temVenda, preco, precoPersonalizado, nomes, indice, nome, resultados) {
  let margemAtual;
  if (Number.isFinite(variante.margem)) {
    margemAtual = variante.margem;
  } else if (Number.isFinite(Number(variante.precoCusto)) && Number(variante.precoCusto) > 0) {
    margemAtual = calcularMargem(variante.preco, variante.precoCusto);
  } else if (Number.isFinite(Number(variante.preco)) && Number(variante.preco) > 0) {
    margemAtual = calcularMargem(variante.preco, preco);
  } else {
    margemAtual = undefined;
  }

  let margem;
  if (margemEntrada !== undefined) {
    margem = margemEntrada;
  } else if (temVenda) {
    margem = calcularMargem(precoPersonalizado, preco);
  } else {
    margem = margemAtual;
  }
  const precoFinal = await calcularMargemProduto(margemEntrada, temVenda, precoPersonalizado, preco, margem);

  const campos = {
    'variants.$.precoCusto': preco,
    ...(margem !== undefined ? { 'variants.$.margem': margem, 'variants.$.preco': precoFinal } : {})
  };
  const atualizado = await Produto.findOneAndUpdate({ _id: encontrados[0]._id, 'variants._id': variante._id }, { $set: campos }, { new: true, runValidators: true });
  if (!atualizado) throw new Error('Variante não está mais cadastrada.');
  resultados.sucesso.push({ indice, nome, id: atualizado._id, variantId: variante._id, acao: 'atualizado' });
}

async function processarProdutoSimples(Produto, encontrados, margemEntrada, temVenda, preco, precoPersonalizado, nomes, indice, nome, resultados) {
  const precoAtual = encontrados[0].precoPersonalizado || Number((Number(encontrados[0].preco) * 1.07 + 500).toFixed(2));
  const margemAtual = Number.isFinite(encontrados[0].margem)
    ? encontrados[0].margem
    : calcularMargem(precoAtual, encontrados[0].preco);

  const margem = margemEntrada ?? (temVenda ? calcularMargem(precoPersonalizado, preco) : margemAtual);
  const precoFinal = await calcularMargemProduto(margemEntrada, temVenda, precoPersonalizado, preco, margem);

  const campos = { preco, margem, precoPersonalizado: precoFinal };
  const atualizado = await Produto.findByIdAndUpdate(encontrados[0]._id, { $set: campos }, { new: true, runValidators: true });
  if (!atualizado) throw new Error('Produto não está mais cadastrado.');
  resultados.sucesso.push({ indice, nome: atualizado.nome, id: atualizado._id, acao: 'atualizado' });
}

async function processarProduto(Produto, nome, preco, precoPersonalizado, margem, temVenda, margemEntrada, encontrados, indice, nomeLower, nomes, resultados) {
  try {
    const regex = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    encontrados = await buscarProduto(Produto, regex);
    if (!encontrados.length) {
      resultados.ignorados.push({ indice, nome, motivo: 'Produto não cadastrado' });
      return;
    }
    if (encontrados.length > 1) throw new Error('Há mais de um produto com este nome no cadastro.');
    const chave = nomeLower;
    if (nomes.has(chave)) throw new Error('Nome repetido na lista; revise o preço deste item.');
    nomes.add(chave);

    if (encontrados[0].variants?.length) {
      const variantes = encontrados[0].variants.filter(v => v.nomeLegado?.trim().toLowerCase() === chave);
      if (variantes.length !== 1) throw new Error('Informe o nome completo de uma variante (modelo, cor e capacidade).');
      const variante = variantes[0];
      await processarVariante(Produto, encontrados, variante, margemEntrada, temVenda, preco, precoPersonalizado, nomes, indice, nome, resultados);
    } else {
      await processarProdutoSimples(Produto, encontrados, margemEntrada, temVenda, preco, precoPersonalizado, nomes, indice, nome, resultados);
    }
  } catch (erro) {
    resultados.erros.push({ indice, nome, erro: erro.message });
  }
}

module.exports = (Produto) => async (req, res) => {
  const { produtos } = req.body;
  if (!Array.isArray(produtos) || !produtos.length) {
    return res.status(400).json({ error: 'Informe uma lista de produtos.' });
  }
  const resultados = { sucesso: [], ignorados: [], erros: [], total: produtos.length };
  const nomes = new Set();

  for (const [indice, item] of produtos.entries()) {
    const nome = typeof item?.nome === 'string' ? item.nome.trim() : '';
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
    await processarProduto(Produto, nome, preco, precoPersonalizado, margem, temVenda, margemEntrada, encontrados, indice, chave, nomes, resultados);
  }
  return res.json({ sucesso: resultados.erros.length === 0, resultados });
};