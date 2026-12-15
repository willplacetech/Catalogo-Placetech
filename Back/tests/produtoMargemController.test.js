const { test } = require('node:test');
const assert = require('node:assert/strict');
const Produto = require('../models/Produto');
const controller = require('../controllers/produtoController');

test('criar produto persiste a margem fixa em cada variante', async t => {
  let camposCriados;
  t.mock.method(Produto, 'findOne', async () => null);
  t.mock.method(Produto, 'findOneAndUpdate', async (_, operacao) => {
    camposCriados = operacao.$setOnInsert;
    return { _id: 'p0', variants: camposCriados.variants };
  });
  const resposta = { status() { return this; }, json(dados) { this.dados = dados; } };

  await controller.criar({ body: {
    nome: 'iPad Air',
    preco: 1000,
    margem: 300,
    imagem: 'https://catalogo.example/ipad.jpg'
  } }, resposta);

  assert.equal(camposCriados.variants[0].margem, 300);
  assert.equal(camposCriados.variants[0].preco, 1300);
  assert.equal(resposta.dados.sucesso, true);
});

test('atualizar produto legado calcula preço de venda a partir da margem fixa', async t => {
  const atual = {
    _id: 'p1',
    nome: 'iPad',
    preco: 1000,
    precoPersonalizado: 1200,
    margem: undefined,
    variants: [],
    toObject() { return { ...this }; }
  };
  let atualizacao;
  t.mock.method(Produto, 'findById', async () => atual);
  t.mock.method(Produto, 'findByIdAndUpdate', async (_, dados) => {
    atualizacao = dados;
    return { ...atual, ...dados };
  });
  const resposta = { status() { return this; }, json(dados) { this.dados = dados; } };

  await controller.atualizar({ params: { id: 'p1' }, body: { margem: '300' } }, resposta);

  assert.equal(atualizacao.margem, 300);
  assert.equal(atualizacao.precoPersonalizado, 1300);
  assert.equal(resposta.dados.sucesso, true);
});

test('editar custo legado mantém a margem atual e recalcula a venda', async t => {
  const atual = {
    _id: 'p3',
    nome: 'Produto legado sem regra',
    preco: 1000,
    precoPersonalizado: 1200,
    variants: [],
    toObject() { return { ...this }; }
  };
  let atualizacao;
  t.mock.method(Produto, 'findById', async () => atual);
  t.mock.method(Produto, 'findByIdAndUpdate', async (_, dados) => {
    atualizacao = dados;
    return { ...atual, ...dados };
  });
  const resposta = { status() { return this; }, json(dados) { this.dados = dados; } };

  await controller.atualizar({ params: { id: 'p3' }, body: { preco: 1100 } }, resposta);

  assert.equal(atualizacao.margem, 200);
  assert.equal(atualizacao.precoPersonalizado, 1300);
});

test('aplica a margem informada a todas as variantes atuais do modelo', async t => {
  const atual = {
    _id: 'p2',
    nome: 'iPad',
    marca: 'Apple',
    categoria: 'iPads',
    variants: [
      { _id: 'v1', cor: 'Cinza', capacidade: '128GB', preco: 1100, precoCusto: 1000, margem: 100 },
      { _id: 'v2', cor: 'Azul', capacidade: '256GB', preco: 2250, precoCusto: 2000, margem: 250 }
    ],
    toObject() { return { ...this }; }
  };
  let atualizacao;
  t.mock.method(Produto, 'findById', async () => atual);
  t.mock.method(Produto, 'findByIdAndUpdate', async (_, dados) => {
    atualizacao = dados;
    return { ...atual, ...dados };
  });
  const resposta = { status() { return this; }, json(dados) { this.dados = dados; } };

  await controller.atualizar({ params: { id: 'p2' }, body: { margem: 500 } }, resposta);

  assert.deepEqual(atualizacao.variants.map(v => [v.margem, v.preco]), [[500, 1500], [500, 2500]]);
  assert.equal(atualizacao.preco, 1000);
  assert.equal(atualizacao.precoPersonalizado, 1500);
  assert.equal(resposta.dados.sucesso, true);
});
