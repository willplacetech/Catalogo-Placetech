const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const Produto = require('../models/Produto');
const rotasProdutos = require('../routes/produtos');

test('publicação em lote exige admin, publica só rascunhos com margem e informa pulados', async t => {
  const segredoAnterior = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  const atualizacoes = [];
  const varianteComMargem = { disponivel: true, estoque: null, preco: 150, precoCusto: 100, margem: 50 };
  let rascunhos = [
    { _id: 'r1', catalogoStatus: 'rascunho', variants: [varianteComMargem] },
    { _id: 'r2', catalogoStatus: 'rascunho', variants: [varianteComMargem] },
    // Pendente da importação: sem margem, não pode publicar em lote.
    { _id: 'r3', catalogoStatus: 'rascunho', variants: [{ disponivel: false, estoque: 0, preco: 100, precoCusto: 100 }] }
  ];
  t.mock.method(Produto, 'find', () => ({ lean: async () => rascunhos }));
  t.mock.method(Produto, 'updateMany', async (filtro, atualizacao) => {
    atualizacoes.push({ filtro, atualizacao });
    const publicados = rascunhos.filter(r => filtro._id.$in.includes(r._id)).length;
    rascunhos = rascunhos.filter(r => !filtro._id.$in.includes(r._id));
    return { modifiedCount: publicados };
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
    assert.deepEqual(await publicado.json(), { sucesso: true, publicados: 2, puladosSemMargem: 1, pulados: 1 });

    const repetido = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenAdmin}` }
    });
    assert.equal(repetido.status, 200);
    assert.deepEqual(await repetido.json(), { sucesso: true, publicados: 0, puladosSemMargem: 1, pulados: 1 });
    assert.deepEqual(atualizacoes, [
      {
        filtro: { _id: { $in: ['r1', 'r2'] }, catalogoStatus: 'rascunho' },
        atualizacao: { $set: { catalogoStatus: 'publicado', disponivel: true } }
      }
    ]);
  } finally {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    if (segredoAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = segredoAnterior;
  }
});
