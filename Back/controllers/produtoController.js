const Produto = require('../models/Produto');
const { buscarImagemProduto } = require('../utils/imagemSearch');
const { normalizarPreco, normalizarMargem, calcularPrecoComMargem, calcularMargem } = require('../utils/precoUtils');
const { agruparProdutos, filtrarProdutos, listarFiltros, resumirProduto, sanitizarProdutoPublico } = require('../utils/variantes');
const { salvarOferta, chaveDoModelo } = require('../utils/salvarOferta');
const mongoose = require('mongoose');

const margemPadrao = custo => Number((Number(custo) * 0.07 + 500).toFixed(2));

function normalizarPrecoValor(valor) {
  return valor !== undefined && valor !== null ? normalizarPreco(valor) : undefined;
}

function obterCusto(variante, atual) {
  if (variante.precoCusto !== undefined) return variante.precoCusto;
  if (atual.precoCusto !== undefined) return atual.precoCusto;
  return undefined;
}

function obterMargem(variante, atual, custo, precoInformado) {
  if (variante.margem !== undefined && variante.margem !== null && variante.margem !== '') {
    return normalizarMargem(variante.margem);
  }
  if (Number.isFinite(atual.margem)) {
    return atual.margem;
  }
  if (Number.isFinite(custo) && custo > 0 && precoInformado > 0) {
    return calcularMargem(precoInformado, custo);
  }
  if (Number.isFinite(custo) && custo > 0) {
    return margemPadrao(custo);
  }
  return undefined;
}

function normalizarVarianteComMargem(variante, atual = {}) {
  const dados = { ...atual, ...variante };
  const custoInformado = obterCusto(variante, atual);
  const precoInformado = normalizarPrecoValor(dados.preco);
  const custo = custoInformado !== undefined ? normalizarPrecoValor(custoInformado) : undefined;

  const margemInformada = obterMargem(variante, atual, custo, precoInformado);

  if (margemInformada !== undefined && (!Number.isFinite(custo) || custo <= 0)) {
    throw new Error('Informe um custo válido para definir a margem da variante.');
  }

  return {
    ...dados,
    ...(Number.isFinite(custo) && custo > 0 ? { precoCusto: custo } : {}),
    ...(margemInformada !== undefined
      ? { margem: margemInformada, preco: calcularPrecoComMargem(custo, margemInformada) }
      : { preco: precoInformado })
  };
}

function margemAtualProduto(produto) {
  if (Number.isFinite(produto.margem)) return produto.margem;
  const venda = Number(produto.precoPersonalizado) > 0
    ? Number(produto.precoPersonalizado) : Number((Number(produto.preco) * 1.07 + 500).toFixed(2));
  return Number(produto.preco) > 0 && Number.isFinite(venda)
    ? calcularMargem(venda, produto.preco) : undefined;
}

const urlImagemDireta = (valor) => {
  try {
    const url = new URL(String(valor || '').trim());
    return ['http:', 'https:'].includes(url.protocol) && /\.(jpg|jpeg|png|webp|gif)(?:$|\?)/i.test(url.pathname + url.search)
      ? url.toString()
      : '';
  } catch {
    return '';
  }
};

const obterImagemProduto = async (nome, informada) => {
  const imagemValida = urlImagemDireta(informada);
  if (imagemValida) return imagemValida;
  return await buscarImagemProduto(nome, {
    unsplashKey: process.env.UNSPLASH_ACCESS_KEY,
    pixabayKey: process.env.PIXABAY_API_KEY,
    // ... rest of the function
  });
};