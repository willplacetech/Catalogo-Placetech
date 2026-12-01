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

function criarSnapshotDeTeste(produtosPorMarca = 1) {
  const marcas = [
    { marca: 'Apple', prefixo: 'iPhone' },
    { marca: 'Xiaomi', prefixo: 'Xiaomi' },
    { marca: 'Garmin', prefixo: 'Garmin' }
  ];
  const products = [];
  const cobertura = {};
  for (const { marca, prefixo } of marcas) {
    for (let indice = 0; indice < produtosPorMarca; indice++) {
      products.push({
        sourceProductId: `${marca}-${indice}`,
        nome: `${prefixo} ${indice}`,
        marca,
        imagem: 'https://ifonte.com/imagens/migradas/produto.webp',
        precoMinimo: 1000,
        ofertas: [{
          condicao: 'Novo',
          cor: 'Preto',
          armazenamento: '256GB',
          preco: 1000
        }]
      });
    }
    cobertura[marca] = {
      consultaMarcaCompleta: true,
      catalogoPublicoCompleto: true,
      resultadosBuscaMarca: produtosPorMarca,
      resultadosPublicosDaMarca: produtosPorMarca,
      itensForaDaBuscaMarca: 0,
      itensDaBuscaForaDoCatalogo: 0
    };
  }
  return { snapshot: { version: 1, products }, cobertura };
}

function criarAppSnapshot(aplicadorSnapshot, modeloExecucao = {}) {
  const app = express();
  app.use('/api/ifonte', criarRotasIfonte(modeloExecucao, { aplicadorSnapshot }));
  app.use(express.json({ limit: '2mb' }));
  return app;
}

async function comServidor(app, executar) {
  const server = app.listen(0);
  try {
    await executar(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}

test('snapshot rejeita token ausente ou inválido sem chamar o aplicador', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  let chamadas = 0;
  const app = criarAppSnapshot({ executar: async () => { chamadas++; } });
  try {
    await comServidor(app, async base => {
      for (const authorization of [undefined, 'Bearer token-incorreto']) {
        const resposta = await fetch(`${base}/api/ifonte/snapshot`, {
          method: 'POST',
          headers: authorization ? { authorization } : {},
          body: JSON.stringify(criarSnapshotDeTeste())
        });
        assert.equal(resposta.status, 401);
      }
    });
    assert.equal(chamadas, 0);
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('payload ou cobertura inválidos não chamam o aplicador', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  let chamadas = 0;
  const app = criarAppSnapshot({ executar: async () => { chamadas++; } });
  try {
    await comServidor(app, async base => {
      for (const body of [
        { snapshot: { version: 1, products: [] }, cobertura: {} },
        { snapshot: { version: 2, products: [] }, cobertura: criarSnapshotDeTeste().cobertura }
      ]) {
        const resposta = await fetch(`${base}/api/ifonte/snapshot`, {
          method: 'POST',
          headers: {
            authorization: 'Bearer token-de-teste-nao-produção',
            'content-type': 'application/json'
          },
          body: JSON.stringify(body)
        });
        assert.equal(resposta.status, 400);
      }
    });
    assert.equal(chamadas, 0);
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('token válido aplica snapshot e retorna resumo', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  const execucao = { mode: 'apply', status: 'completed' };
  let chamada;
  const app = criarAppSnapshot({
    executar: async dados => { chamada = dados; return execucao; }
  });
  try {
    const body = criarSnapshotDeTeste();
    await comServidor(app, async base => {
      const resposta = await fetch(`${base}/api/ifonte/snapshot`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      assert.equal(resposta.status, 200);
      assert.deepEqual(await resposta.json(), { sucesso: true, execucao });
    });
    assert.deepEqual(chamada, body);
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('falha de aplicação retorna erro e registra execução interrompida', async t => {
  t.mock.method(console, 'error', () => {});
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  let execucaoRegistrada;
  const app = criarAppSnapshot({
    executar: async () => { throw new Error('falha simulada de gravação'); }
  }, {
    async create(dados) { execucaoRegistrada = dados; }
  });
  try {
    await comServidor(app, async base => {
      const resposta = await fetch(`${base}/api/ifonte/snapshot`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: JSON.stringify(criarSnapshotDeTeste())
      });
      assert.equal(resposta.status, 500);
    });
    assert.equal(execucaoRegistrada.status, 'failed');
    assert.equal(execucaoRegistrada.falhas.length, 1);
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('snapshot maior que 2 MiB é aceito pelo parser específico de 10 MiB', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  let produtosRecebidos = 0;
  const app = criarAppSnapshot({
    executar: async ({ snapshot }) => {
      produtosRecebidos = snapshot.products.length;
      return { mode: 'apply', status: 'completed' };
    }
  });
  const body = criarSnapshotDeTeste(5000);
  const json = JSON.stringify(body);
  assert.ok(Buffer.byteLength(json) > 2 * 1024 * 1024);
  try {
    await comServidor(app, async base => {
      const resposta = await fetch(`${base}/api/ifonte/snapshot`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: json
      });
      assert.equal(resposta.status, 200);
    });
    assert.equal(produtosRecebidos, 15000);
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('snapshot acima de 10 MiB retorna 413 sem chamar aplicador', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  let chamadas = 0;
  const app = criarAppSnapshot({ executar: async () => { chamadas++; } });
  const json = `{"conteudo":"${'x'.repeat(10 * 1024 * 1024)}"}`;
  try {
    await comServidor(app, async base => {
      const resposta = await fetch(`${base}/api/ifonte/snapshot`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: json
      });
      assert.equal(resposta.status, 413);
    });
    assert.equal(chamadas, 0);
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('endpoint antigo de sincronização retorna 410 sem aplicar', async () => {
  const segredoAnterior = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret';
  let chamadas = 0;
  const app = criarAppSnapshot({ executar: async () => { chamadas++; } });
  const tokenAdmin = jwt.sign({ perfil: 'admin' }, process.env.JWT_SECRET);
  try {
    await comServidor(app, async base => {
      const resposta = await fetch(`${base}/api/ifonte/sincronizar`, {
        method: 'POST',
        headers: { authorization: `Bearer ${tokenAdmin}` }
      });
      assert.equal(resposta.status, 410);
    });
    assert.equal(chamadas, 0);
  } finally {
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
