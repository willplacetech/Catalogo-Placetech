const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

let executarRecuperacaoManual;
let executarManualViaAmbiente;
try {
  ({ executarRecuperacaoManual, executarManualViaAmbiente } = require('../scripts/monitor-ifonte-manual-github'));
} catch (erro) {
  if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

function produto(sourceProductId = 'public-1') {
  return {
    sourceProductId,
    nome: 'iPhone 18 Pro 256GB',
    marca: 'Apple',
    imagem: 'https://ifonte.com/imagens/migradas/iphone.webp',
    precoMinimo: 7600,
    ofertas: [{ condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 7600 }]
  };
}

function criarColetor(overrides = {}) {
  return {
    async coletarEscopoManual(input) {
      return {
        ...input,
        pages: 1,
        observedResults: 1,
        products: [produto()],
        ...overrides
      };
    },
    async fechar() {}
  };
}

test('manual preview reports candidates and never calls sync', async t => {
  assert.equal(typeof executarRecuperacaoManual, 'function');
  const diretorio = await fs.mkdtemp(path.join(os.tmpdir(), 'ifonte-manual-'));
  t.after(() => fs.rm(diretorio, { recursive: true, force: true }));
  const caminhoResumo = path.join(diretorio, 'summary.md');
  const chamadas = [];
  const resultado = await executarRecuperacaoManual({
    coletor: criarColetor(),
    query: 'iPhone 18',
    category: 'Celulares',
    condition: 'Novo',
    action: 'preview',
    requisitarApi: async (endpoint, payload) => {
      chamadas.push({ endpoint, payload });
      return {
        sucesso: true,
        candidates: [{ sourceProductId: 'public-1', status: 'missing' }],
        execucao: { status: 'completed', totals: { missing: 1 } }
      };
    },
    caminhoResumo
  });

  assert.deepEqual(chamadas.map(chamada => chamada.endpoint), ['/api/ifonte/manual-preview']);
  assert.equal(chamadas[0].payload.products.length, 1);
  assert.equal(resultado.execucao.status, 'completed');
  const resumo = await fs.readFile(caminhoResumo, 'utf8');
  assert.match(resumo, /manual_preview|prévia/i);
  assert.match(resumo, /public-1/);
  assert.match(resumo, /7600/);
});

test('manual sync calls only the scoped sync route', async () => {
  const chamadas = [];
  await executarRecuperacaoManual({
    coletor: criarColetor(),
    query: 'iPhone 18',
    category: 'Celulares',
    condition: 'Novo',
    action: 'sync',
    requisitarApi: async (endpoint, payload) => {
      chamadas.push({ endpoint, payload });
      return { sucesso: true, candidates: [], execucao: { status: 'completed' } };
    },
    caminhoResumo: null
  });
  assert.deepEqual(chamadas.map(chamada => chamada.endpoint), ['/api/ifonte/manual-sync']);
});

test('invalid workflow inputs fail before browser launch', async () => {
  let browserStarts = 0;
  await assert.rejects(executarManualViaAmbiente({
    env: {
      IFONTE_QUERY: '  ',
      IFONTE_CATEGORY: 'Celulares',
      IFONTE_CONDITION: 'Novo',
      IFONTE_ACTION: 'preview',
      IFONTE_API_URL: 'https://example.test/api/ifonte/snapshot',
      IFONTE_SYNC_TOKEN: 'test-secret'
    },
    criarColetor: async () => { browserStarts++; return criarColetor(); },
    fetchImpl: async () => assert.fail('não deve chamar a API')
  }), /termo de busca/i);
  await assert.rejects(executarManualViaAmbiente({
    env: {
      IFONTE_QUERY: 'i'.repeat(201),
      IFONTE_CATEGORY: 'Celulares',
      IFONTE_CONDITION: 'Novo',
      IFONTE_ACTION: 'preview',
      IFONTE_API_URL: 'https://example.test/api/ifonte/snapshot',
      IFONTE_SYNC_TOKEN: 'test-secret'
    },
    criarColetor: async () => { browserStarts++; return criarColetor(); },
    fetchImpl: async () => assert.fail('não deve chamar a API')
  }), /limite permitido/i);
  assert.equal(browserStarts, 0);
});

test('manual runner keeps the API token out of the browser and step summary', async t => {
  const diretorio = await fs.mkdtemp(path.join(os.tmpdir(), 'ifonte-manual-secret-'));
  t.after(() => fs.rm(diretorio, { recursive: true, force: true }));
  const token = 'secret-token-that-must-not-be-printed';
  const env = {
    IFONTE_QUERY: 'iPhone 18',
    IFONTE_CATEGORY: 'Celulares',
    IFONTE_CONDITION: 'Novo',
    IFONTE_ACTION: 'preview',
    IFONTE_API_URL: 'https://api.example.test/api/ifonte/snapshot',
    IFONTE_SYNC_TOKEN: token
  };
  let tokenInBrowserEnvironment = false;
  await executarManualViaAmbiente({
    env,
    caminhoResumo: path.join(diretorio, 'summary.md'),
    criarColetor: async () => {
      tokenInBrowserEnvironment = Boolean(env.IFONTE_SYNC_TOKEN);
      return criarColetor();
    },
    fetchImpl: async (url, options) => {
      assert.equal(String(url), 'https://api.example.test/api/ifonte/manual-preview');
      assert.equal(options.headers.authorization, `Bearer ${token}`);
      return {
        ok: true,
        async json() {
          return {
            sucesso: true,
            candidates: [{ sourceProductId: 'public-1', name: 'iPhone 18', status: 'missing' }],
            execucao: { status: 'completed', totals: { missing: 1 } }
          };
        }
      };
    }
  });
  const summary = await fs.readFile(path.join(diretorio, 'summary.md'), 'utf8');
  assert.equal(tokenInBrowserEnvironment, false);
  assert.equal(summary.includes(token), false);
});

test('manual collection failure posts diagnostics without a partial preview or sync', async () => {
  const chamadas = [];
  const error = Object.assign(new Error('Escopo atingiu limite de resultados.'), {
    failureCode: 'RESULT_LIMIT',
    scope: {
      query: 'AirPods',
      category: 'Fones',
      condition: 'Novo',
      observedResults: 20,
      resultLimit: 20
    }
  });
  await assert.rejects(executarRecuperacaoManual({
    coletor: { async coletarEscopoManual() { throw error; } },
    query: 'AirPods',
    category: 'Fones',
    condition: 'Novo',
    action: 'sync',
    requisitarApi: async (endpoint, payload) => { chamadas.push({ endpoint, payload }); },
    reportarDiagnostico: async payload => { chamadas.push({ endpoint: '/diagnostics', payload }); },
    caminhoResumo: null
  }), /atingiu limite/i);
  assert.deepEqual(chamadas.map(chamada => chamada.endpoint), ['/diagnostics']);
  assert.equal(chamadas[0].payload.failureCode, 'RESULT_LIMIT');
  assert.equal('products' in chamadas[0].payload, false);
});

test('diagnostic delivery failure preserves the original collection failure', async t => {
  t.mock.method(console, 'error', () => {});
  const error = Object.assign(new Error('A coleta falhou por falta de resultados.'), {
    failureCode: 'COLLECTION_FAILED',
    scope: { query: 'Garmin', category: 'Relógios', condition: 'Novo', observedResults: 0, resultLimit: 20 }
  });
  await assert.rejects(executarRecuperacaoManual({
    coletor: { async coletarEscopoManual() { throw error; } },
    query: 'Garmin',
    category: 'Relógios',
    condition: 'Novo',
    action: 'preview',
    requisitarApi: async () => assert.fail('não deve chamar prévia'),
    reportarDiagnostico: async () => { throw new Error('diagnóstico indisponível'); },
    caminhoResumo: null
  }), /coleta falhou por falta de resultados/i);
});
