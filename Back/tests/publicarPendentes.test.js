const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const Produto = require('../models/Produto');
const rotasProdutos = require('../routes/produtos');

test('publicação em lote exige admin, altera apenas rascunhos e é idempotente', async t => {
  const segredoAnterior = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  const atualizacoes = [];
  t.mock.method(Produto, 'updateMany', async (filtro, atualizacao) => {
    atualizacoes.push({ filtro, atualizacao });
    return { modifiedCount: atualizacoes.length === 1 ? 2 : 0 };
  });

  const app = express();
  app.use('/api/produtos', rotasProdutos);
  const server = app.listen(0, '127.0.0.1');

  try {
    await new Promise(resolve => server.once('listening', resolve));
    const url = `http://127.0.0.1:${server.address().port}/api/produtos/publicar-pendentes`;
    const semLogin = await fetch(url, { method: 'POST' });
    assert.equal(semLogin.status, 401);

    const tokenUsuario = jwt.sign({ perfil: 'usuario' }, process.env.JWT_SECRET);
    const semPermissao = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenUsuario}` }
    });
    assert.equal(semPermissao.status, 403);
    assert.equal(atualizacoes.length, 0);

    const tokenAdmin = jwt.sign({ perfil: 'admin' }, process.env.JWT_SECRET);
    const publicado = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenAdmin}` }
    });
    assert.equal(publicado.status, 200);
    assert.deepEqual(await publicado.json(), { sucesso: true, publicados: 2 });

    const repetido = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenAdmin}` }
    });
    assert.equal(repetido.status, 200);
    assert.deepEqual(await repetido.json(), { sucesso: true, publicados: 0 });
    assert.deepEqual(atualizacoes, [
      {
        filtro: { catalogoStatus: 'rascunho' },
        atualizacao: { $set: { catalogoStatus: 'publicado', disponivel: true } }
      },
      {
        filtro: { catalogoStatus: 'rascunho' },
        atualizacao: { $set: { catalogoStatus: 'publicado', disponivel: true } }
      }
    ]);
  } finally {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    if (segredoAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = segredoAnterior;
  }
});
