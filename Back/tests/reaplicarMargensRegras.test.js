const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planejar } = require('../reaplicar_margens_regras');

test('reaplicar: variante coberta ganha margem da regra e preço novo', () => {
  const { mudancas, atualizacoes, resumo } = planejar([
    {
      _id: 'p1', nome: 'iPhone 16', categoria: 'Lacrado', precoPersonalizado: 3900,
      variants: [{ _id: 'v1', cor: 'Preto', capacidade: '128GB', precoCusto: 3100, margem: 800, preco: 3900, nomeLegado: 'iPhone 16 128GB Preto' }]
    },
    {
      _id: 'p2', nome: 'Redmi Note 15', categoria: 'Xiaomi',
      variants: [{ _id: 'v2', precoCusto: 1500, margem: 605, preco: 2105 }]
    },
    {
      _id: 'p3', nome: 'AirPods Pro 3', categoria: 'Lacrado', preco: 1800, margem: 626, precoPersonalizado: 2426,
      variants: []
    }
  ]);

  assert.equal(resumo.variantesCobertas, 2);
  assert.equal(resumo.variantesMudam, 2);
  assert.equal(resumo.descem, 2);
  const iphone = mudancas.find(m => m.produtoId === 'p1');
  assert.equal(iphone.margemNova, 500);
  assert.equal(iphone.precoNovo, 3600);
  const airpods = mudancas.find(m => m.produtoId === 'p3');
  assert.equal(airpods.margemNova, 400);
  assert.equal(airpods.precoNovo, 2200);
  assert.equal(atualizacoes.length, 2);
  assert.equal(atualizacoes[0].campos.precoPersonalizado, 3600);
  assert.equal(atualizacoes[0].campos.variants[0].margem, 500);
});

test('reaplicar: quem já está na regra e CPO seminovo', () => {
  const { mudancas, resumo } = planejar([
    {
      _id: 'p1', nome: 'iPad Air', categoria: 'Lacrado',
      variants: [{ _id: 'v1', precoCusto: 4000, margem: 600, preco: 4600 }]
    },
    {
      _id: 'p2', nome: 'iPhone 15', categoria: 'CPO',
      variants: [{ _id: 'v2', precoCusto: 3000, preco: 3000, nomeLegado: 'iPhone 15 128GB CPO Preto' }]
    },
    {
      _id: 'p3', nome: 'MacBook Air', categoria: 'Lacrado',
      variants: [{ _id: 'v3', preco: 9000 }]
    }
  ]);

  assert.equal(resumo.variantesMudam, 1);
  assert.equal(resumo.semCusto, 1);
  assert.equal(mudancas[0].margemNova, 600);
  assert.equal(mudancas[0].precoNovo, 3600);
});
