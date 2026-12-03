const { test } = require('node:test');
const assert = require('node:assert/strict');

vi.useFakeTimers();
vi.setSystemTime(new Date('2026-01-15T10:00:00Z'));

const express = require('express');
const jwt = require('jsonwebtoken');
const Produto = require('../models/Produto');
const IfonteSyncExecution = require('../models/IfonteSyncExecution');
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
  const execucoes = [{
    status: 'failed',
    trigger: 'manual_preview',
    scope: { query: 'iPhone', category: 'Celulares', condition: 'Novo' },
    failureCode: 'RESULT_LIMIT'
  }];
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

    const padrao = await fetch(base, { headers: { authorization: `Bearer ${tokenAdmin}` } });
    assert.equal(padrao.status, 200);
    assert.deepEqual(await padrao.json(), { execucoes });
    assert.equal(limiteUsado, 30);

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

function criarAppSnapshot(aplicadorSnapshot, modeloExecucao = {}, aplicadorManual = null, criarColetor) {
  const app = express();
  app.use('/api/ifonte', criarRotasIfonte(modeloExecucao, {
    aplicadorSnapshot,
    aplicadorManual,
    criarColetor
  }));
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

test('diagnostic endpoint requires token and persists bounded scope', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  const registros = [];
  const modelo = { async create(dados) { registros.push(dados); return dados; } };
  const app = criarAppSnapshot(null, modelo);
  const payload = {
    failureCode: 'RESULT_LIMIT',
    message: 'A lista excedeu o limite visível.',
    trigger: 'scheduled',
    scope: {
      query: 'Fones',
      category: 'Fones',
      condition: 'Novo',
      observedResults: 20,
      resultLimit: 20
    }
  };
  try {
    await comServidor(app, async base => {
      for (const authorization of [undefined, 'Bearer inválido']) {
        const resposta = await fetch(`${base}/api/ifonte/diagnostics`, {
          method: 'POST',
          headers: authorization ? { authorization } : {},
          body: JSON.stringify(payload)
        });
        assert.equal(resposta.status, 401);
      }

      const limiteExcedido = await fetch(`${base}/api/ifonte/diagnostics`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          ...payload,
          scope: { ...payload.scope, query: 'q'.repeat(201) }
        })
      });
      assert.equal(limiteExcedido.status, 400);

      const resposta = await fetch(`${base}/api/ifonte/diagnostics`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      assert.equal(resposta.status, 201);
      assert.equal(registros.length, 1);
      assert.equal(registros[0].mode, 'diagnostic');
      assert.equal(registros[0].failureCode, 'RESULT_LIMIT');
      assert.equal(registros[0].scope.observedResults, 20);
      assert.equal(registros[0].falhas[0].mensagem.length <= 500, true);
    });

    const invalida = new IfonteSyncExecution({
      mode: 'diagnostic',
      status: 'failed',
      startedAt: new Date(),
      failureCode: 'x'.repeat(41),
      falhas: [{ mensagem: 'Falha de teste.' }]
    });
    await assert.rejects(invalida.validate());
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('manual preview returns classifications without repository writes', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  const registros = [];
  let previewCalls = 0;
  let syncCalls = 0;
  const app = criarAppSnapshot(null, {
    async create(dados) { registros.push(dados); return dados; }
  }, {
    async preview(input) {
      previewCalls++;
      assert.equal(input.scope.query, 'iPhone 18');
      return {
        scope: input.scope,
        candidates: [{ sourceProductId: 'new-1', status: 'missing' }],
        totals: { missing: 1 }
      };
    },
    async sync() { syncCalls++; assert.fail('preview não pode sincronizar'); }
  });
  const scope = {
    query: 'iPhone 18',
    category: 'Celulares',
    condition: 'Novo',
    observedResults: 1,
    resultLimit: 20
  };
  try {
    await comServidor(app, async base => {
      const resposta = await fetch(`${base}/api/ifonte/manual-preview`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: JSON.stringify({
          scope,
          products: [{
            sourceProductId: 'new-1',
            nome: 'iPhone 18 Pro',
            marca: 'Apple',
            imagem: 'https://ifonte.com/imagens/migradas/iphone.webp',
            precoMinimo: 7600,
            ofertas: [{ condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 7600 }]
          }]
        })
      });
      assert.equal(resposta.status, 200);
      const body = await resposta.json();
      assert.deepEqual(body.candidates, [{ sourceProductId: 'new-1', status: 'missing' }]);
      assert.equal(body.execucao.trigger, 'manual_preview');
    });
    assert.equal(previewCalls, 1);
    assert.equal(syncCalls, 0);
    assert.equal(registros.length, 1);
    assert.equal(registros[0].mode, 'dry_run');
    assert.equal(registros[0].totals.missing, 1);
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('manual sync inserts only missing drafts', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  const registros = [];
  let syncCalls = 0;
  const app = criarAppSnapshot(null, {
    async create(dados) { registros.push(dados); return dados; }
  }, {
    async preview() { assert.fail('sync não deve chamar preview'); },
    async sync(input) {
      syncCalls++;
      return {
        status: 'completed',
        scope: input.scope,
        candidates: [{ sourceProductId: 'new-1', status: 'missing', created: true }],
        totals: { missing: 1, created: 1 }
      };
    }
  });

  const body = {
    scope: {
      query: 'iPhone 18',
      category: 'Celulares',
      condition: 'Novo',
      observedResults: 1,
      resultLimit: 20
    },
    products: [{
      sourceProductId: 'new-1',
      nome: 'iPhone 18 Pro',
      marca: 'Apple',
      imagem: 'https://ifonte.com/imagens/migradas/iphone.webp',
      precoMinimo: 7600,
      ofertas: [{ condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 7600 }]
    }]
  };
  try {
    await comServidor(app, async base => {
      const resposta = await fetch(`${base}/api/ifonte/manual-sync`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      assert.equal(resposta.status, 200);
      const data = await resposta.json();
      assert.equal(data.execucao.trigger, 'manual_sync');
      assert.equal(data.execucao.status, 'completed');
    });
    assert.equal(syncCalls, 1);
    assert.equal(registros[0].mode, 'apply');
    assert.equal(registros[0].trigger, 'manual_sync');
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('manual-run coleta e executa preview/sync diretamente para admins autenticados', async () => {
  const segredoAnterior = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret-manual-run';
  const execucoes = new Map();
  const chamadas = [];
  let navegadoresFechados = 0;
  let proximoId = 1;
  const produto = {
    sourceProductId: 'ifonte-42',
    nome: 'Magic Keyboard iPad Air 13"',
    marca: 'Apple',
    imagem: 'https://ifonte.com/imagens/migradas/keyboard.webp',
    precoMinimo: 3000,
    ofertas: [{ condicao: 'Novo', cor: 'Preto', armazenamento: '', preco: 3000 }]
  };
  const app = criarAppSnapshot(null, {
    async create(dados) {
      const registro = { ...dados, _id: String(proximoId++).padStart(24, '0') };
      execucoes.set(registro._id, registro);
      return registro;
    },
    findByIdAndUpdate(id, atualizacao) {
      Object.assign(execucoes.get(String(id)), atualizacao.$set);
    },
    findById(id) {
      return { lean: async () => execucoes.get(String(id)) };
    }
  }, {
    async preview(input) {
      chamadas.push('preview');
      assert.equal(input.products[0].sourceProductId, 'ifonte-42');
      return {
        scope: input.scope,
        candidates: [{ sourceProductId: 'ifonte-42', name: produto.nome, status: 'missing' }],
        totals: { missing: 1 }
      };
    },
    async sync(input) {
      chamadas.push('sync');
      assert.equal(input.products[0].sourceProductId, 'ifonte-42');
      return {
        scope: input.scope,
        candidates: [{ sourceProductId: 'ifonte-42', name: produto.nome, status: 'missing', created: true }],
        totals: { missing: 1, created: 1 }
      };
    }
  }, async () => ({
    async coletarEscopoManual(entrada) {
      return { ...entrada, pages: 1, observedResults: 1, products: [produto] };
    },
    async fechar() { navegadoresFechados++; }
  }));

  try {
    await comServidor(app, async base => {
      const usuario = jwt.sign({ perfil: 'cliente' }, process.env.JWT_SECRET);
      const semAdmin = await fetch(`${base}/api/ifonte/manual-run`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${usuario}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ query: 'iPad', category: 'Tablets', condition: 'Todos' })
      });
      assert.equal(semAdmin.status, 403);

      const admin = jwt.sign({ perfil: 'admin' }, process.env.JWT_SECRET);
      for (const action of ['preview', 'sync']) {
        const resposta = await fetch(`${base}/api/ifonte/manual-run`, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${admin}`,
            'content-type': 'application/json'
          },
          body: JSON.stringify({ query: 'iPad', category: 'Tablets', condition: 'Todos', action })
        });
        assert.equal(resposta.status, 202);
        const iniciado = await resposta.json();
        assert.equal(iniciado.execucao.trigger, action === 'preview' ? 'manual_preview' : 'manual_sync');
        let body;
        const prazo = Date.now() + 2000;
        do {
          await new Promise(resolve => setTimeout(resolve, 10));
          const consulta = await fetch(`${base}/api/ifonte/manual-run/${iniciado.execucao._id}`, {
            headers: { authorization: `Bearer ${admin}` }
});
        // Use fake timers to advance past the waiting period instead of fixed setTimeout polling
        vi.advanceTimersByTime(2001);
        // Check status once after advancing time
        const consulta = await fetch(`${base}/api/ifonte/manual-run/${iniciado.execucao._id}`, {
          headers: { authorization: `Bearer ${admin}` }
        });
        body = await consulta.json();
        assert.equal(body.execucao.status, 'completed');
        assert.equal(body.candidates[0].sourceProductId, 'ifonte-42');
      }
    });

    assert.deepEqual(chamadas, ['preview', 'sync']);
    assert.equal(navegadoresFechados, 2);
    assert.equal(execucoes.size, 2);
  } finally {
    if (segredoAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = segredoAnterior;
  }
});

test('manual-run registra falhas de coleta no histórico e encerra o navegador', async () => {
  const segredoAnterior = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret-manual-run-failure';
  const execucoes = new Map();
  let navegadorFechado = false;
  const id = '000000000000000000000001';
  const app = criarAppSnapshot(null, {
    async create(dados) {
      const registro = { ...dados, _id: id };
      execucoes.set(id, registro);
      return registro;
    },
    findByIdAndUpdate(execucaoId, atualizacao) {
      Object.assign(execucoes.get(String(execucaoId)), atualizacao.$set);
    },
    findById(execucaoId) {
      return { lean: async () => execucoes.get(String(execucaoId)) };
    }
  }, {
    async preview() { assert.fail('não deve aplicar uma coleta incompleta'); },
    async sync() { assert.fail('não deve aplicar uma coleta incompleta'); }
  }, async () => ({
    async coletarEscopoManual() {
      throw Object.assign(new Error('A vitrine pública sinalizou limite de requisições.'), {
        status: 429,
        failureCode: 'RATE_LIMITED',
        scope: { observedResults: 20 }
      });
    },
    async fechar() { navegadorFechado = true; }
  }));

  try {
    await comServidor(app, async base => {
      const admin = jwt.sign({ perfil: 'admin' }, process.env.JWT_SECRET);
      const iniciado = await fetch(`${base}/api/ifonte/manual-run`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${admin}`,
          'content-type': 'application/json'
        },
        body: JSON.stringify({ query: 'iPad', category: 'Tablets', condition: 'Todos' })
      });
      assert.equal(iniciado.status, 202);

      let resultado;
      const prazo = Date.now() + 2000;
      do {
        await new Promise(resolve => setTimeout(resolve, 10));
        const consulta = await fetch(`${base}/api/ifonte/manual-run/${id}`, {
          headers: { authorization: `Bearer ${admin}` }
        });
        resultado = await consulta.json();
      } while (resultado.execucao.status === 'running' && Date.now() < prazo);

      assert.equal(resultado.execucao.status, 'failed');
      assert.equal(resultado.execucao.mode, 'diagnostic');
      assert.equal(resultado.execucao.failureCode, 'RATE_LIMITED');
      assert.equal(resultado.execucao.scope.observedResults, 20);
    });
    assert.equal(navegadorFechado, true);
  } finally {
    if (segredoAnterior === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = segredoAnterior;
  }
});

test('manual routes reject malformed or oversized payloads without writes', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  let chamadas = 0;
  const app = criarAppSnapshot(null, { async create() { chamadas++; } }, {
    async preview() { chamadas++; return {}; },
    async sync() { chamadas++; return {}; }
  });
  try {
    await comServidor(app, async base => {
      const inválida = await fetch(`${base}/api/ifonte/manual-sync`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: JSON.stringify({ scope: { query: '' }, products: [] })
      });
      assert.equal(inválida.status, 400);

      const grande = await fetch(`${base}/api/ifonte/manual-preview`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer token-de-teste-nao-produção',
          'content-type': 'application/json'
        },
        body: `{"payload":"${'x'.repeat(10 * 1024 * 1024)}"}`
      });
      assert.equal(grande.status, 413);
    });
    assert.equal(chamadas, 0);
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
  }
});

test('manual routes return 400 for invalid product classifications', async () => {
  const segredoAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_SYNC_TOKEN = 'token-de-teste-nao-produção';
  const execucoes = [];
  const app = criarAppSnapshot(null, {
    async create(dados) { execucoes.push(dados); }
  }, {
    async preview({ scope }) {
      return {
        status: 'blocked',
        scope,
        candidates: [{ sourceProductId: 'invalid-1', status: 'invalid' }],
        totals: { invalid: 1 }
      };
    },
    async sync({ scope }) {
      return {
        status: 'blocked',
        scope,
        candidates: [{ sourceProductId: 'invalid-1', status: 'invalid' }],
        totals: { invalid: 1 }
      };
    }
  });
  const body = {
    scope: {
      query: 'iPhone',
      category: 'Celulares',
      condition: 'Novo',
      observedResults: 1,
      resultLimit: 20
    },
    products: [{ sourceProductId: 'invalid-1' }]
  };
  try {
    await comServidor(app, async base => {
      for (const route of ['manual-preview', 'manual-sync']) {
        const response = await fetch(`${base}/api/ifonte/${route}`, {
          method: 'POST',
          headers: {
            authorization: 'Bearer token-de-teste-nao-produção',
            'content-type': 'application/json'
          },
          body: JSON.stringify(body)
        });
        assert.equal(response.status, 400);
      }
    });
    assert.equal(execucoes.length, 2);
    assert.ok(execucoes.every(execution => execution.status === 'blocked'));
    assert.ok(execucoes.every(execution => execution.totals.invalid === 1));
  } finally {
    if (segredoAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = segredoAnterior;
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
