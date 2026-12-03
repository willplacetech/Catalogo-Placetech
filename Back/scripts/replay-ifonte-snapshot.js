require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const {
  compararSnapshots,
  normalizarSnapshot,
  validarSnapshot
} = require('../services/ifonteSnapshot');
const {
  formatarResumo,
  lerSnapshotAnterior,
  requisitarSnapshot,
  salvarSnapshotAtomico,
  escreverResumo
} = require('./monitor-ifonte-github');

async function executarReplaySnapshot({
  caminhoEntrega,
  caminhoSnapshot,
  caminhoResumo = process.env.GITHUB_STEP_SUMMARY,
  sourceRunId,
  requisitarApi = requisitarSnapshot
}) {
  if (typeof caminhoEntrega !== 'string' || !caminhoEntrega ||
      typeof caminhoSnapshot !== 'string' || !caminhoSnapshot) {
    throw new Error('Caminhos do artefato e do snapshot são obrigatórios.');
  }
  if (typeof requisitarApi !== 'function') throw new Error('Cliente da API do catálogo é obrigatório.');

  let entrega;
  try {
    entrega = JSON.parse(await fs.readFile(caminhoEntrega, 'utf8'));
  } catch (erro) {
    throw new Error(`Não foi possível ler o artefato de entrega: ${erro.message}`);
  }

  if (!entrega || entrega.version !== 1 || !entrega.snapshot ||
      !Array.isArray(entrega.snapshot.products) || !entrega.cobertura ||
      (sourceRunId !== undefined &&
        (!/^\d+$/.test(String(sourceRunId)) || entrega.sourceRunId !== String(sourceRunId)))) {
    throw new Error('Artefato de entrega iFonte inválido ou pertencente a outra execução.');
  }

  const snapshot = normalizarSnapshot(entrega.snapshot.products);
  validarSnapshot(snapshot, entrega.cobertura);
  const resposta = await requisitarApi({ snapshot, cobertura: entrega.cobertura });
  if (resposta?.sucesso !== true || resposta.execucao?.status !== 'completed') {
    throw new Error('A API do catálogo não confirmou a aplicação completa do snapshot recuperado.');
  }

  const anterior = await lerSnapshotAnterior(caminhoSnapshot);
  const diferenca = compararSnapshots(anterior, snapshot);
  if (diferenca.mudou) {
    await escreverResumo({ texto: formatarResumo(diferenca), caminhoResumo });
  }
  await salvarSnapshotAtomico(caminhoSnapshot, snapshot);

  return {
    sourceRunId: entrega.sourceRunId || null,
    snapshotChanged: diferenca.mudou,
    diferenca,
    execucao: resposta.execucao
  };
}

async function main() {
  const config = {
    url: process.env.IFONTE_API_URL,
    token: process.env.IFONTE_SYNC_TOKEN
  };
  if (!config.url || !config.token) {
    throw new Error('Configure IFONTE_API_URL e IFONTE_SYNC_TOKEN antes do replay.');
  }
  if (!process.env.IFONTE_DELIVERY_PATH) {
    throw new Error('IFONTE_DELIVERY_PATH não está configurada.');
  }

  const sourceRunId = process.env.IFONTE_SOURCE_RUN_ID;
  if (!sourceRunId || !/^\d+$/.test(sourceRunId)) {
    throw new Error('IFONTE_SOURCE_RUN_ID deve identificar a execução original do GitHub Actions.');
  }

  delete process.env.IFONTE_SYNC_TOKEN;
  const resultado = await executarReplaySnapshot({
    caminhoEntrega: path.resolve(process.env.IFONTE_DELIVERY_PATH),
    caminhoSnapshot: process.env.IFONTE_SNAPSHOT_PATH
      ? path.resolve(process.env.IFONTE_SNAPSHOT_PATH)
      : path.resolve(__dirname, '../../produtos.json'),
    sourceRunId,
    requisitarApi: payload => requisitarSnapshot(payload, config)
  });

  console.log(JSON.stringify({
    sourceRunId: resultado.sourceRunId,
    snapshotChanged: resultado.snapshotChanged,
    added: resultado.diferenca.adicionados.length,
    removed: resultado.diferenca.removidos.length,
    changed: resultado.diferenca.alterados.length,
    status: resultado.execucao.status
  }));
}

if (require.main === module) {
  main().catch(erro => {
    console.error(`Falha ao reenviar snapshot iFonte: ${erro.message}`);
    process.exitCode = 1;
  });
}

module.exports = { executarReplaySnapshot };
