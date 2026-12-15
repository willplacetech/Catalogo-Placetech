import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseListaPrecos } from '../src/utils/parseListaPrecos.js';

test('preserva a margem equivalente à fórmula anterior ao importar a lista', () => {
  const [produto] = parseListaPrecos('iPhone 15 *R$ 1.000,00*');

  assert.equal(produto.preçoCusto, 1000);
  assert.equal(produto.margem, 570);
  assert.equal(produto.precoFinal, 1570);
});

test('preserva CPO no nome e marca condicao/categoria CPO', () => {
  const [produto] = parseListaPrecos('iPhone 16 128GB CPO Branco *R$ 3.000,00*');

  assert.match(produto.nome, /\bCPO\b/);
  assert.equal(produto.condicao, 'CPO');
  assert.equal(produto.categoria, 'CPO');
});

test('categoria CPO da lista marca o produto e entra no nome', () => {
  const produtos = parseListaPrecos([
    '⬇️ IPHONE CPO',
    '📱 iPhone 16 128GB',
    '⚪ Branco *R$ 3.000,00*'
  ].join('\n'));

  assert.equal(produtos.length, 1);
  assert.match(produtos[0].nome, /\bCPO\b/);
  assert.equal(produtos[0].condicao, 'CPO');
  assert.equal(produtos[0].categoria, 'CPO');
  assert.equal(produtos[0].cor, 'Branco');
});

test('lacrado continua sem CPO e com condicao Lacrado', () => {
  const [produto] = parseListaPrecos('iPhone 16 128GB Branco *R$ 4.000,00*');

  assert.doesNotMatch(produto.nome, /\bCPO\b/);
  assert.equal(produto.condicao, 'Lacrado');
});
