const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lerArgumentos } = require('../scripts/sincronizar-ifonte');

test('CLI mantém prévia estrita como padrão', () => {
  assert.deepEqual(lerArgumentos([]), {
    dryRun: true,
    maxProducts: Infinity,
    allowPartial: false
  });
});

test('CLI exige opção explícita para prévia ou aplicação parcial', () => {
  assert.deepEqual(lerArgumentos(['--allow-partial']), {
    dryRun: true,
    maxProducts: Infinity,
    allowPartial: true
  });
  assert.deepEqual(lerArgumentos(['--apply', '--allow-partial']), {
    dryRun: false,
    maxProducts: Infinity,
    allowPartial: true
  });
});

test('CLI mantém o limite de produtos restrito à simulação', () => {
  assert.deepEqual(lerArgumentos(['--max-products=2', '--allow-partial']), {
    dryRun: true,
    maxProducts: 2,
    allowPartial: true
  });
  assert.throws(() => lerArgumentos(['--apply', '--max-products=2']), /simulação/);
});
