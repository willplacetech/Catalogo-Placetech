import { test } from 'node:test';
import assert from 'node:assert/strict';

let indiceSlideMaisProximo;
try {
  ({ indiceSlideMaisProximo } = await import('../src/utils/catalogoCarrossel.js'));
} catch {
  // Keep the missing implementation as an assertion failure during TDD.
}

test('identifica o slide mais próximo do centro visível do carrossel', () => {
  assert.equal(typeof indiceSlideMaisProximo, 'function');
  assert.equal(indiceSlideMaisProximo(198, [100, 200, 300]), 1);
  assert.equal(indiceSlideMaisProximo(251, [100, 200, 300]), 2);
  assert.equal(indiceSlideMaisProximo(100, []), -1);
});
