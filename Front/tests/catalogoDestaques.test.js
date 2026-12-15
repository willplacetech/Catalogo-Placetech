import { test } from 'node:test';
import assert from 'node:assert/strict';

let produtosMaisRecentes;
({ produtosMaisRecentes } = await import('../src/utils/catalogoDestaques.js'));

test('prioriza produtos criados mais recentemente sem alterar a lista original', () => {
  const antigo = { _id: '674000000000000000000001', criadoEm: '2026-11-10T12:00:00.000Z' };
  const medio = { _id: '674000000000000000000002', criadoEm: '2026-11-20T12:00:00.000Z' };
  const recente = { _id: '674000000000000000000003', criadoEm: '2026-11-29T12:00:00.000Z' };

  const entrada = [antigo, medio, recente];
  assert.deepEqual(produtosMaisRecentes(entrada), [recente, medio, antigo]);
  assert.deepEqual(entrada, [antigo, medio, recente]);
});

test('ordena pela data de criação', () => {
  const maisNovo = { criadoEm: '2026-11-25T12:00:00.000Z' };
  const maisAntigo = { criadoEm: '2026-11-10T12:00:00.000Z' };

  assert.deepEqual(produtosMaisRecentes([maisAntigo, maisNovo]), [maisNovo, maisAntigo]);
});
