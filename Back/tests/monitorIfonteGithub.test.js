const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  executarMonitoramento,
  requisitarEndpoint,
  requisitarSnapshot
} = require('../scripts/monitor-ifonte-github');
const { normalizarSnapshot } = require('../services/ifonteSnapshot');

const MARCAS = ['Apple', 'Xiaomi', 'Garmin'];

function produto(marca, preco = 1000) {
  const nome = marca === 'Apple' ? 'iPhone 17' : `${marca} produto`;
  return {
    sourceProductId: `${marca}-1`,
    nome,
    marca,
    imagem: 'https://ifonte.com/imagens/migradas/produto.webp',
    precoMinimo: preco,
    ofertas: [{ condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco }]
  };
}

function criarResultados(produtosPorMarca = Object.fromEntries(
  MARCAS.map(marca => [marca, produto(marca)])
)) {
  return Object.fromEntries(MARCAS.map(marca => ({
    [marca]: {
      completa: true,
      paginas: 1,
      produtos: [produtosPorMarca[marca]],
      cobertura: {
        consultaMarcaCompleta: true,
        catalogoPublicoCompleto: true,
        resultadosBuscaMarca: 1,
        resultadosPublicosDaMarca: 1,
        itensForaDaBuscaMarca: 0,
        itensDaBuscaForaDoCatalogo: 0
      }
    }
  })).flatMap(Object.entries));
}

function criarColetor(resultados = criarResultados()) {
  return {
    async listarMarca(marca) {
      return resultados[marca];
    }
  };
}

async function criarDiretorioTemporario(t) {
  const diretorio = fs.mkdtempSync(path.join(os.tmpdir(), 'ifonte-monitor-'));
  t.after(() => fs.rmSync(diretorio, { recursive: true, force: true }));
  return {
    diretorio,
    caminhoSnapshot: path.join(diretorio, 'produtos.json'),
    caminhoEntrega: path.join(diretorio, 'entrega', 'snapshot.json'),
    caminhoResumo: path.join(diretorio, 'summary.md')
  };
}

test('não grava snapshot se alguma marca tiver coleta incompleta', async t => {
  const caminhos = await criarDiretorioTemporario(t);
  const resultados = criarResultados();
  resultados.Xiaomi.completa = false;
  let chamadasApi = 0;
  let diagnostico;

  await assert.rejects(executarMonitoramento({
    coletor: criarColetor(resultados),
    requisitarApi: async () => { chamadasApi++; },
    reportarDiagnostico: async payload => { diagnostico = payload; },
    ...caminhos
  }), /incompleta/i);

  assert.equal(chamadasApi, 0);
  assert.equal(fs.existsSync(caminhos.caminhoSnapshot), false);
  assert.equal(fs.existsSync(caminhos.caminhoEntrega), false);
  assert.equal(diagnostico.failureCode, 'COLLECTION_FAILED');
  assert.equal(diagnostico.scope.category, 'Xiaomi');
  assert.equal('products' in diagnostico, false);
});

test('preserva artefato validado para replay se a API falhar', async t => {
  const caminhos = await criarDiretorioTemporario(t);

  await assert.rejects(executarMonitoramento({
    coletor: criarColetor(),
    requisitarApi: async () => { throw new Error('API indisponível'); },
    ...caminhos
  }), /API indisponível/);

  assert.equal(fs.existsSync(caminhos.caminhoSnapshot), false);
  const entrega = JSON.parse(fs.readFileSync(caminhos.caminhoEntrega, 'utf8'));
  assert.equal(entrega.version, 1);
  assert.equal(entrega.snapshot.products.length, 3);
  assert.deepEqual(Object.keys(entrega.cobertura).sort(), ['Apple', 'Garmin', 'Xiaomi']);
  assert.equal('token' in entrega, false);
});

test('mantém snapshot estável sem diferença comercial', async t => {
  const caminhos = await criarDiretorioTemporario(t);
  const snapshot = normalizarSnapshot(MARCAS.map(marca => produto(marca)));
  const conteudoAnterior = `${JSON.stringify(snapshot, null, 2)}\n`;
  fs.writeFileSync(caminhos.caminhoSnapshot, conteudoAnterior, 'utf8');

  const resultado = await executarMonitoramento({
    coletor: criarColetor(),
    requisitarApi: async () => ({ sucesso: true, execucao: { status: 'completed' } }),
    ...caminhos
  });

  assert.equal(resultado.snapshotChanged, false);
  assert.equal(fs.readFileSync(caminhos.caminhoSnapshot, 'utf8'), conteudoAnterior);
  assert.equal(fs.existsSync(caminhos.caminhoEntrega), false);
  assert.equal(fs.existsSync(caminhos.caminhoResumo), false);
});

test('gera resumo com os valores anterior e atual antes de salvar mudanças', async t => {
  const caminhos = await criarDiretorioTemporario(t);
  const anterior = normalizarSnapshot(MARCAS.map(marca => produto(marca)));
  fs.writeFileSync(caminhos.caminhoSnapshot, JSON.stringify(anterior), 'utf8');
  const atual = criarResultados();
  atual.Apple.produtos[0] = produto('Apple', 1200);
  let arquivoSalvoDuranteApi = false;

  const resultado = await executarMonitoramento({
    coletor: criarColetor(atual),
    requisitarApi: async () => {
      arquivoSalvoDuranteApi = fs.readFileSync(caminhos.caminhoSnapshot, 'utf8') === JSON.stringify(anterior);
      return { sucesso: true, execucao: { status: 'completed' } };
    },
    ...caminhos
  });

  assert.equal(arquivoSalvoDuranteApi, true);
  assert.equal(resultado.snapshotChanged, true);
  assert.match(fs.readFileSync(caminhos.caminhoResumo, 'utf8'), /`1000` → `1200`/);
});

test('recusa URL da API fora do endpoint HTTPS esperado', async () => {
  const urlAnterior = process.env.IFONTE_API_URL;
  const tokenAnterior = process.env.IFONTE_SYNC_TOKEN;
  process.env.IFONTE_API_URL = 'http://example.test/api/ifonte/snapshot';
  process.env.IFONTE_SYNC_TOKEN = 'token-secreto-de-teste';

  try {
    await assert.rejects(requisitarSnapshot({}), /HTTPS/);
  } finally {
    if (urlAnterior === undefined) delete process.env.IFONTE_API_URL;
    else process.env.IFONTE_API_URL = urlAnterior;
    if (tokenAnterior === undefined) delete process.env.IFONTE_SYNC_TOKEN;
    else process.env.IFONTE_SYNC_TOKEN = tokenAnterior;
  }
});

test('preserva motivo de validação da API do catálogo sem ocultar o status HTTP', async () => {
  await assert.rejects(requisitarEndpoint(
    'https://catalogo.example/api/ifonte/snapshot',
    {},
    {
      token: 'token-de-teste',
      fetchImpl: async () => new Response(
        JSON.stringify({ erro: 'Nome não corresponde à marca para produto-1.' }),
        { status: 400, headers: { 'content-type': 'application/json' } }
      )
    }
  ), erro => {
    assert.match(erro.message, /API do catálogo respondeu HTTP 400/);
    assert.match(erro.message, /Nome não corresponde à marca para produto-1/);
    return true;
  });
});

test('failed automatic collection posts diagnostics without a partial snapshot', async t => {
  const caminhos = await criarDiretorioTemporario(t);
  const resultados = criarResultados();
  resultados.Apple = {
    completa: false,
    paginas: 1,
    produtos: [],
    erro: 'A busca atingiu o limite de resultados.',
    failureCode: 'RESULT_LIMIT',
    scope: {
      query: 'Apple',
      category: 'Fones',
      condition: 'Novo',
      observedResults: 20,
      resultLimit: 20
    }
  };
  let diagnostico;
  let chamadasApi = 0;

  await assert.rejects(executarMonitoramento({
    coletor: criarColetor(resultados),
    requisitarApi: async () => { chamadasApi++; },
    reportarDiagnostico: async payload => { diagnostico = payload; },
    ...caminhos
  }), /limite de resultados/i);

  assert.equal(chamadasApi, 0);
  assert.equal(fs.existsSync(caminhos.caminhoSnapshot), false);
  assert.equal(fs.existsSync(caminhos.caminhoEntrega), false);
  assert.deepEqual(diagnostico.scope, resultados.Apple.scope);
  assert.equal(diagnostico.failureCode, 'RESULT_LIMIT');
  assert.equal('products' in diagnostico, false);
});

test('diagnostic delivery failure preserves the original collection failure', async t => {
  t.mock.method(console, 'error', () => {});
  const caminhos = await criarDiretorioTemporario(t);
  const resultados = criarResultados();
  resultados.Garmin.completa = false;

  await assert.rejects(executarMonitoramento({
    coletor: criarColetor(resultados),
    requisitarApi: async () => assert.fail('não deve enviar snapshot parcial'),
    reportarDiagnostico: async () => { throw new Error('API de diagnóstico indisponível'); },
    ...caminhos
  }), /coleta pública incompleta para Garmin/i);

  assert.equal(fs.existsSync(caminhos.caminhoSnapshot), false);
});
