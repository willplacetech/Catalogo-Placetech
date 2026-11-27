const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const Produto = require('../models/Produto');
const rotasProdutos = require('../routes/produtos');

let criarRotasIfonte;
try {
  criarRotasIfonte = require('../routes/ifonte');
} catch (erro) {
  if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

test('histórico iFonte exige admin e limita consulta a 100 execuções', async () => {
  assert.equal(typeof criarRotasIfonte, 'function');
  const segredoAnterior = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  let limiteUsado;
  const execucoes = [{ status: 'completed' }];
  const modelo = {
    find() {
      return {
        sort() { return this; },
        limit(limite) {
          limiteUsado = limite;
          return this;
        },
        lean: async () => execucoes
      };
    }
  };
  const app = express();
  app.use('/api/ifonte', criarRotasIfonte(modelo));
  const server = app.listen(0);

  try {
    const base = `http://127.0.0.1:${server.address().port}/api/ifonte/historico`;
    const semLogin = await fetch(base);
    assert.equal(semLogin.status, 401);

    const tokenUsuario = jwt.sign({ perfil: 'cliente' }, process.env.JWT_SECRET);
    const semAdmin = await fetch(base, { headers: { authorization: `Bearer ${tokenUsuario}` } });
    assert.equal(semAdmin.status, 403);

    const tokenAdmin = jwt.sign({ perfil: 'admin' }, process.env.JWT_SECRET);
    const invalido = await fetch(`${base}?limite=101`, { headers: { authorization: `Bearer ${tokenAdmin}` } });
    assert.equal(invalido.status, 400);

    const autorizado = await fetch(`${base}?limite=100`, { headers: { authorization: `Bearer ${tokenAdmin}` } });
    assert.equal(autorizado.status, 200);
    assert.deepEqual(await autorizado.json(), { execucoes });
    assert.equal(limiteUsado, 100);
  } finally {
    await new Promise(resolve => server.close(resolve));
    if (segredoAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = segredoAnterior;
  }
});

test('publicação de rascunho exige admin e mantém indisponível até revisão da variante', async t => {
  const segredoAnterior = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  const produto = {
    catalogoStatus: 'rascunho',
    disponivel: false,
    variants: [{ preco: 100, estoque: null, disponivel: true }],
    async save() { return this; }
  };
  t.mock.method(Produto, 'findById', async () => produto);
  const app = express();
  app.use('/api/produtos', rotasProdutos);
  const server = app.listen(0);

  try {
    const url = `http://127.0.0.1:${server.address().port}/api/produtos/000000000000000000000001/publicar`;
    const semLogin = await fetch(url, { method: 'POST' });
    assert.equal(semLogin.status, 401);

    const tokenAdmin = jwt.sign({ perfil: 'admin' }, process.env.JWT_SECRET);
    produto.variants[0].disponivel = false;
    const semRevisao = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenAdmin}` }
    });
    assert.equal(semRevisao.status, 400);
    assert.equal(produto.catalogoStatus, 'rascunho');

    produto.variants[0].disponivel = true;
    const publicado = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${tokenAdmin}` }
    });
    assert.equal(publicado.status, 200);
    assert.equal(produto.catalogoStatus, 'publicado');
    assert.equal(produto.disponivel, true);
  } finally {
    await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
    if (segredoAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = segredoAnterior;
  }
});
