import { test } from 'node:test';
import assert from 'node:assert/strict';
import { alternarComparacao, itemComparacao, urlCompararCompra } from '../src/utils/compararCards.js';

const produto = (id, variantes) => ({ _id: id, nome: `Aparelho ${id}`, variants: variantes });
const disponivel = id => ({ _id: id, cor: 'Azul', capacidade: '128GB', preco: 1000, estoque: null, imagens: [] });
const esgotada = id => ({ _id: id, cor: 'Rosa', capacidade: '512GB', preco: 2000, estoque: 0, imagens: [] });

test('item de comparação usa a primeira variante disponível', () => {
  const item = itemComparacao(produto('p1', [esgotada('v1z'), disponivel('v1a')]));
  assert.equal(item.produtoId, 'p1');
  assert.equal(item.varianteId, 'v1a');
  assert.equal(itemComparacao(produto('p2', [esgotada('v2z')])), null);
});

test('seleção alterna, limita a 2 com aviso e monta a URL do comparativo de compra', () => {
  let estado = alternarComparacao([], produto('p1', [disponivel('v1a')]));
  assert.equal(estado.selecionados.length, 1);
  estado = alternarComparacao(estado.selecionados, produto('p2', [disponivel('v2a')]));
  assert.equal(estado.selecionados.length, 2);
  assert.equal(
    urlCompararCompra(estado.selecionados),
    '/comparar?modo=compra&passo=comparativo&item=p1%3Av1a&item=p2%3Av2a'
  );
  const terceiro = alternarComparacao(estado.selecionados, produto('p3', [disponivel('v3a')]));
  assert.equal(terceiro.selecionados.length, 2);
  assert.match(terceiro.aviso, /já selecionou 2/);
  const removido = alternarComparacao(estado.selecionados, produto('p1', [disponivel('v1a')]));
  assert.deepEqual(removido.selecionados.map(s => s.produtoId), ['p2']);
});
