const { test } = require('node:test');
const assert = require('node:assert/strict');
const { lerArgumentos } = require('../scripts/sincronizar-ifonte');

test('CLI mantém prévia estrita como padrão', () => {
  assert.deepEqual(lerArgumentos([]), {
    dryRun: true,
    maxProducts: Infinity,
    allowPartial: false,
    comparisonPath: null
  });
});

test('CLI exige opção explícita para prévia ou aplicação parcial', () => {
  assert.deepEqual(lerArgumentos(['--allow-partial']), {
    dryRun: true,
    maxProducts: Infinity,
    allowPartial: true,
    comparisonPath: null
  });
  assert.deepEqual(lerArgumentos(['--apply', '--allow-partial']), {
    dryRun: false,
    maxProducts: Infinity,
    allowPartial: true,
    comparisonPath: null
  });
});

test('CLI mantém o limite de produtos restrito à simulação', () => {
  assert.deepEqual(lerArgumentos(['--max-products=2', '--allow-partial']), {
    dryRun: true,
    maxProducts: 2,
    allowPartial: true,
    comparisonPath: null
  });
  assert.throws(() => lerArgumentos(['--apply', '--max-products=2']), /simulação/);
});

test('CLI permite gerar comparativo completo apenas em prévia sem limite', () => {
  assert.deepEqual(lerArgumentos(['--allow-partial', '--comparison=ifonte.json']), {
    dryRun: true,
    maxProducts: Infinity,
    allowPartial: true,
    comparisonPath: 'ifonte.json'
  });
  assert.throws(() => lerArgumentos(['--apply', '--comparison=ifonte.json']), /simulação/);
  assert.throws(() => lerArgumentos(['--max-products=2', '--comparison=ifonte.json']), /limite/);
  assert.throws(() => lerArgumentos(['--comparison=']), /caminho/);
});
