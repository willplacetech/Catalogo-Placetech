import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filtrarProdutosPorPublicacao } from '../src/utils/filtrarProdutosPorPublicacao.js';

test('filtra somente rascunhos pendentes de publicação', () => {
  const produtos = [
    { _id: '1', catalogoStatus: 'rascunho' },
    { _id: '2', catalogoStatus: 'publicado' },
    { _id: '3' }
  ];

  assert.deepEqual(filtrarProdutosPorPublicacao(produtos, 'pendentes'), [produtos[0]]);
  assert.deepEqual(filtrarProdutosPorPublicacao(produtos, 'todos'), produtos);
});
