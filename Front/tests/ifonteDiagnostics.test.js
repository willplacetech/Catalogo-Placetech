import assert from 'node:assert/strict';
import test from 'node:test';
import { formatarDiagnosticoIfonte } from '../src/utils/ifonteDiagnostics.js';

test('formats automatic collection failure with filter and result limit', () => {
  const diagnostico = formatarDiagnosticoIfonte({
    trigger: 'scheduled',
    failureCode: 'RESULT_LIMIT',
    scope: {
      query: 'AirPods',
      category: 'Fones',
      condition: 'Novo',
      observedResults: 20,
      resultLimit: 20
    },
    falhas: [{ failureCode: 'RESULT_LIMIT', mensagem: 'A busca atingiu o limite visível.' }]
  });

  assert.match(diagnostico.title, /agendada/i);
  assert.match(diagnostico.scope, /AirPods/);
  assert.match(diagnostico.scope, /Fones/);
  assert.match(diagnostico.scope, /Novo/);
  assert.match(diagnostico.failure, /limite visível/i);
  assert.equal(diagnostico.observed, '20 resultados observados');
  assert.equal(diagnostico.limit, 20);
});

test('labels manual collection failures with a natural action title', () => {
  const diagnostico = formatarDiagnosticoIfonte({
    trigger: 'manual_sync',
    failureCode: 'COLLECTION_FAILED',
    scope: {},
    falhas: [{ failureCode: 'COLLECTION_FAILED', mensagem: 'Falha ao carregar os resultados.' }]
  });

  assert.equal(diagnostico.title, 'Falha na sincronização manual iFonte');
});

test('does not render untrusted diagnostic markup or credentials', () => {
  const mensagem = '<img src=x onerror=alert(1)> falha observada';
  const diagnostico = formatarDiagnosticoIfonte({
    trigger: 'manual_preview',
    failureCode: 'COLLECTION_FAILED',
    scope: {
      query: '<b>iPhone</b>',
      category: 'Celulares',
      condition: 'Novo',
      observedResults: 1,
      resultLimit: 20,
      token: 'secret-scope-token'
    },
    falhas: [{
      mensagem,
      authorization: 'Bearer secret-error-token',
      apiKey: 'secret-api-key'
    }],
    token: 'secret-top-level-token'
  });

  assert.equal(diagnostico.failure.includes(mensagem), true);
  assert.equal(diagnostico.scope.includes('<b>iPhone</b>'), true);
  assert.equal(JSON.stringify(diagnostico).includes('secret-'), false);
  assert.deepEqual(Object.keys(diagnostico).sort(), ['failure', 'limit', 'observed', 'scope', 'title']);
});
