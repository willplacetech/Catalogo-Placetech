const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const criarRotasIfonte = require('../routes/ifonte');

test('diagnostic endpoint accepts and persists an unavailable public source', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  const registros = [];
  const modeloExecucao = {
    async create(dados) {
      registros.push(dados);
      return dados;
    }
  };
  const app = express();
  app.use('/api/ifonte', criarRotasIfonte(modeloExecucao));
  const server = app.listen(0);

  try {
    const resposta = await fetch(`http://127.0.0.1:${server.address().port}/api/ifonte/diagnostics`, {
      method: 'POST',
      headers: {
        authorization: 'Bearer token-de-teste-nao-produção',
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        failureCode: 'SOURCE_UNAVAILABLE',
        message: 'A origem respondeu HTTP 404.',
        trigger: 'scheduled',
        scope: {
          query: 'Apple',
          category: 'Todas',
          condition: 'Todos',
          observedResults: 0,
          resultLimit: 20
        }
      })
    });

    assert.equal(resposta.status, 201);
    assert.equal(registros.length, 1);
    assert.equal(registros[0].failureCode, 'SOURCE_UNAVAILABLE');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});
