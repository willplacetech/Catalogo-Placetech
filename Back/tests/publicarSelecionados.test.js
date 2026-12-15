const { test } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { criarPublicarSelecionados, criarPublicarPendentes } = require('../controllers/publicarSelecionados');
const { produtoPublicavel } = require('../utils/publicavel');

const id = () => new mongoose.Types.ObjectId().toString();

function mockProduto(produtos) {
  const chamadas = [];
  return {
    chamadas,
    find(query) {
      const lista = query._id
        ? produtos.filter(p => query._id.$in.map(String).includes(String(p._id)))
        : produtos.filter(p => p.catalogoStatus === query.catalogoStatus);
      return { lean: async () => lista };
    },
    async updateMany(filtro, atualizacao) {
      chamadas.push({ filtro, atualizacao });
      return { modifiedCount: filtro._id.$in.length };
    }
  };
}

async function chamar(handler, body = {}) {
  let status = 200;
  let resposta;
  await handler({ body }, {
    status(valor) { status = valor; return this; },
    json(dados) { resposta = dados; }
  });
  return { status, resposta };
}

test('produtoPublicavel exige margem e venda acima do custo', () => {
  assert.equal(produtoPublicavel({ variants: [{ disponivel: true, estoque: null, preco: 3500, precoCusto: 3000, margem: 500 }] }), true);
  assert.equal(produtoPublicavel({ variants: [{ disponivel: false, estoque: 0, preco: 3000, precoCusto: 3000 }] }), false);
  assert.equal(produtoPublicavel({ preco: 3000, precoPersonalizado: 3500, margem: 500 }), true);
  assert.equal(produtoPublicavel({ preco: 3000, precoPersonalizado: null }), false);
});

test('publicar selecionados pula pendente sem margem e só publica rascunho com margem', async () => {
  const comMargem = {
    _id: id(), catalogoStatus: 'rascunho',
    variants: [{ disponivel: true, estoque: null, preco: 3500, precoCusto: 3000, margem: 500 }]
  };
  const semMargem = {
    _id: id(), catalogoStatus: 'rascunho', disponivel: false,
    variants: [{ disponivel: false, estoque: 0, preco: 3000, precoCusto: 3000 }]
  };
  const jaPublicado = { _id: id(), catalogoStatus: 'publicado', preco: 100, precoPersonalizado: 200, margem: 100 };
  const Produto = mockProduto([comMargem, semMargem, jaPublicado]);

  const { status, resposta } = await chamar(
    criarPublicarSelecionados(Produto),
    { ids: [comMargem._id, semMargem._id, jaPublicado._id, 'invalido'] }
  );

  assert.equal(status, 200);
  assert.equal(resposta.publicados, 1);
  assert.equal(resposta.puladosSemMargem, 1);
  assert.equal(resposta.pulados, 3);
  assert.equal(Produto.chamadas.length, 1);
  assert.deepEqual(Produto.chamadas[0].filtro._id.$in, [comMargem._id]);
  assert.deepEqual(Produto.chamadas[0].atualizacao, {
    $set: { catalogoStatus: 'publicado', disponivel: true }
  });
});

test('publicar selecionados sem ids retorna 400 e não escreve', async () => {
  const Produto = mockProduto([]);
  const { status } = await chamar(criarPublicarSelecionados(Produto), { ids: [] });
  assert.equal(status, 400);
  assert.equal(Produto.chamadas.length, 0);
});

test('publicar pendentes pula os sem margem', async () => {
  const Produto = mockProduto([
    { _id: id(), catalogoStatus: 'rascunho', preco: 3000, precoPersonalizado: 3500, margem: 500 },
    { _id: id(), catalogoStatus: 'rascunho', preco: 3000, precoPersonalizado: null }
  ]);
  const { resposta } = await chamar(criarPublicarPendentes(Produto));
  assert.equal(resposta.publicados, 1);
  assert.equal(resposta.puladosSemMargem, 1);
});
