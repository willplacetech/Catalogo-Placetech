import { test } from 'node:test';
import assert from 'node:assert/strict';

let indiceSlideMaisProximo;
let produtosMaisRecentes;
try {
  ({ indiceSlideMaisProximo, produtosMaisRecentes } = await import('../src/utils/catalogoCarrossel.js'));
} catch {
  // Keep the missing implementation as an assertion failure during TDD.
}

test('identifica o slide mais próximo do centro visível do carrossel', () => {
  assert.equal(typeof indiceSlideMaisProximo, 'function');
  assert.equal(indiceSlideMaisProximo(198, [100, 200, 300]), 1);
  assert.equal(indiceSlideMaisProximo(251, [100, 200, 300]), 2);
  assert.equal(indiceSlideMaisProximo(100, []), -1);
});

test('prioriza atualizações confirmadas mais recentes do iFonte', () => {
  const criacaoRecente = {
    _id: '674000000000000000000001',
    ifonteAtualizacao: { updatedAt: null }
  };
  const atualizadoAntigo = {
    _id: '674000000000000000000002',
    ifonteAtualizacao: { updatedAt: '2026-11-20T12:00:00.000Z' }
  };
  const atualizadoRecente = {
    _id: '674000000000000000000003',
    ifonteAtualizacao: { updatedAt: '2026-11-29T12:00:00.000Z' }
  };

  assert.deepEqual(
    produtosMaisRecentes([criacaoRecente, atualizadoAntigo, atualizadoRecente]),
    [atualizadoRecente, atualizadoAntigo, criacaoRecente]
  );
});

test('usa data de criação como desempate quando a atualização não existe', () => {
  const maisNovo = { criadoEm: '2026-11-25T12:00:00.000Z' };
  const maisAntigo = { criadoEm: '2026-11-10T12:00:00.000Z' };

  assert.deepEqual(produtosMaisRecentes([maisAntigo, maisNovo]), [maisNovo, maisAntigo]);
});
