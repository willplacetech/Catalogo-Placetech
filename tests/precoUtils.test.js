const { test } = require('node:test');
const assert = require('node:assert/strict');
const { calcularPrecoComMargem, calcularMargem, normalizarMargem } = require('../utils/precoUtils');

test('calcula preço final somando margem fixa ao custo e arredondando centavos', () => {
  assert.equal(calcularPrecoComMargem(1234.56, 500), 1734.56);
  assert.equal(calcularPrecoComMargem(100, -20), 80);
});

test('deriva a margem fixa do preço atual e do custo', () => {
  assert.equal(calcularMargem(1299.9, 1000), 299.9);
});

test('rejeita custo e preço final inválidos ao calcular margem', () => {
  assert.throws(() => calcularPrecoComMargem(0, 100), /Custo/);
  assert.throws(() => calcularPrecoComMargem(100, -100), /preço final/);
});

test('normaliza margem brasileira e rejeita valor sem número', () => {
  assert.equal(normalizarMargem('R$ 1.250,50'), 1250.5);
  assert.equal(normalizarMargem(0), 0);
  assert.throws(() => normalizarMargem('sem margem'), /Margem/);
});
