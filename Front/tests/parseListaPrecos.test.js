import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseListaPrecos } from '../src/utils/parseListaPrecos.js';

test('preserva a margem equivalente à fórmula anterior ao importar a lista', () => {
  const [produto] = parseListaPrecos('iPhone 15 *R$ 1.000,00*');

  assert.equal(produto.preçoCusto, 1000);
  assert.equal(produto.margem, 570);
  assert.equal(produto.precoFinal, 1570);
});
