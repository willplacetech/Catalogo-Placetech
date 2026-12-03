const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { executarReplaySnapshot } = require('../scripts/replay-ifonte-snapshot');
const { normalizarSnapshot } = require('../services/ifonteSnapshot');

const marcas = ['Apple', 'Xiaomi', 'Garmin'];

function produtos() {
  return marcas.map(marca => ({
    sourceProductId: `${marca}-1`,
    nome: marca === 'Apple' ? 'iPhone 17' : `${marca} produto`,
    marca,
    imagem: '',
    precoMinimo: 1000,
    ofertas: [{ condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 1000 }]
  }));
}

function cobertura() {
  return Object.fromEntries(marcas.map(marca => [marca, {
    consultaMarcaCompleta: true,
    catalogoPublicoCompleto: true,
    resultadosBuscaMarca: 1,
    resultadosPublicosDaMarca: 1,
    itensForaDaBuscaMarca: 0,
    itensDaBuscaForaDoCatalogo: 0
  }]));
}

async function criarArquivosTemporarios(t) {
  const diretorio = await fs.mkdtemp(path.join(os.tmpdir(), 'ifonte-replay-'));
  t.after(() => fs.rm(diretorio, { recursive: true, force: true }));
  const caminhoEntrega = path.join(diretorio, 'entrega.json');
  const caminhoSnapshot = path.join(diretorio, 'produtos.json');
  const snapshot = normalizarSnapshot(produtos());
  await fs.writeFile(caminhoEntrega, JSON.stringify({
    version: 1,
    sourceRunId: '12345',
    snapshot,
    cobertura: cobertura()
  }), 'utf8');
  await fs.writeFile(caminhoSnapshot, JSON.stringify(normalizarSnapshot([])), 'utf8');
  return { caminhoEntrega, caminhoSnapshot, snapshot };
}

test('replay envia snapshot validado e só salva o estado local após confirmação completa', async t => {
  const arquivos = await criarArquivosTemporarios(t);
  let payloadEnviado;

  const resultado = await executarReplaySnapshot({
    ...arquivos,
    sourceRunId: '12345',
    caminhoResumo: null,
    requisitarApi: async payload => {
      payloadEnviado = payload;
      return { sucesso: true, execucao: { status: 'completed' } };
    }
  });

  assert.deepEqual(payloadEnviado.snapshot, arquivos.snapshot);
  assert.equal(resultado.sourceRunId, '12345');
  assert.equal(resultado.snapshotChanged, true);
  assert.deepEqual(
    JSON.parse(await fs.readFile(arquivos.caminhoSnapshot, 'utf8')),
    arquivos.snapshot
  );
});

test('replay deixa snapshot local intacto se Render não confirmar a aplicação', async t => {
  const arquivos = await criarArquivosTemporarios(t);
  const anterior = await fs.readFile(arquivos.caminhoSnapshot, 'utf8');

  await assert.rejects(executarReplaySnapshot({
    ...arquivos,
    sourceRunId: '12345',
    requisitarApi: async () => { throw new Error('Render indisponível'); }
  }), /Render indisponível/);

  assert.equal(await fs.readFile(arquivos.caminhoSnapshot, 'utf8'), anterior);
});

test('replay rejeita artefato de outra execução antes de chamar a API', async t => {
  const arquivos = await criarArquivosTemporarios(t);
  let chamadasApi = 0;

  await assert.rejects(executarReplaySnapshot({
    ...arquivos,
    sourceRunId: '54321',
    requisitarApi: async () => {
      chamadasApi++;
      return { sucesso: true, execucao: { status: 'completed' } };
    }
  }), /ou pertencente a outra execução/);

  assert.equal(chamadasApi, 0);
});
