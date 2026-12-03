import { test } from 'node:test';
import assert from 'node:assert/strict';

let produtosMaisRecentes;
({ produtosMaisRecentes } = await import('../src/utils/catalogoDestaques.js'));

test('prioriza atualizações confirmadas mais recentes do iFonte sem alterar a lista original', () => {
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

  const entrada = [criacaoRecente, atualizadoAntigo, atualizadoRecente];
  assert.deepEqual(
    produtosMaisRecentes(entrada),
    [atualizadoRecente, atualizadoAntigo, criacaoRecente]
  );
  assert.deepEqual(entrada, [criacaoRecente, atualizadoAntigo, atualizadoRecente]);
});

test('usa data de criação como desempate quando a atualização não existe', () => {
  const maisNovo = { criadoEm: '2026-11-25T12:00:00.000Z' };
  const maisAntigo = { criadoEm: '2026-11-10T12:00:00.000Z' };

  assert.deepEqual(produtosMaisRecentes([maisAntigo, maisNovo]), [maisNovo, maisAntigo]);
});
