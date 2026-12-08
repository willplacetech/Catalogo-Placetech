require('dotenv').config();
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { criarColetorPublico } = require('../services/ifontePublicCrawler');
const {
  normalizarSnapshot,
  compararSnapshots,
  consolidarCobertura,
  validarSnapshot
} = require('../services/ifonteSnapshot');

const MARCAS = ['Apple', 'Xiaomi', 'Garmin'];
const FAILURE_CODES = new Set([
  'RATE_LIMITED',
  'TARGET_BLOCKED',
  'SOURCE_UNAVAILABLE',
  'RESULT_LIMIT',
  'AMBIGUOUS_IDENTITY',
  'INVALID_PRODUCT',
  'COVERAGE_INCOMPLETE',
  'COLLECTION_FAILED'
]);

function resolverEndpoints(valor) {
  let endpoint;
  try {
    endpoint = new URL(valor);
  } catch {
    throw new Error('IFONTE_API_URL deve ser uma URL válida.');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash ||
      !endpoint.pathname.replace(/\/+$/, '').endsWith('/api/ifonte/snapshot')) {
    throw new Error('IFONTE_API_URL deve apontar por HTTPS para /api/ifonte/snapshot.');
  }
  const raiz = endpoint.pathname.replace(/\/+$/, '').slice(0, -'/snapshot'.length);
  return {
    snapshot: new URL(`${raiz}/snapshot`, endpoint.origin),
    diagnostics: new URL(`${raiz}/diagnostics`, endpoint.origin),
    manualPreview: new URL(`${raiz}/manual-preview`, endpoint.origin),
    manualSync: new URL(`${raiz}/manual-sync`, endpoint.origin)
  };
}

function valorResumo(valor) {
  const texto = typeof valor === 'object' && valor !== null
    ? JSON.stringify(valor)
    : String(valor ?? '—');
  return `\`${texto.replace(/[\r\n`]/g, ' ')}\``;
}

function rotuloProduto(produto) {
  return `${valorResumo(produto.nome)} (${valorResumo(produto.sourceProductId)})`;
}

function formatarResumo(diferenca) {
  const linhas = ['## Alterações públicas da iFonte'];
  for (const produto of diferenca.adicionados) {
    linhas.push(`- Adicionado: ${rotuloProduto(produto)}; preço mínimo ${valorResumo(produto.precoMinimo)}.`);
  }
  for (const produto of diferenca.removidos) {
    linhas.push(`- Removido da origem pública: ${rotuloProduto(produto)}; preço mínimo ${valorResumo(produto.precoMinimo)}.`);
  }
  for (const produto of diferenca.alterados) {
    linhas.push(`- Alterado: ${valorResumo(produto.sourceProductId)}.`);
    for (const [campo, alteracao] of Object.entries(produto.alteracoes)) {
      if (campo === 'ofertas') {
        for (const oferta of alteracao) {
          if (oferta.alteracoes) {
            for (const [campoOferta, valores] of Object.entries(oferta.alteracoes)) {
              linhas.push(`  - Oferta ${valorResumo(oferta.identidade)} · ${campoOferta}: ${valorResumo(valores.de)} → ${valorResumo(valores.para)}.`);
            }
          } else {
            linhas.push(`  - Oferta ${valorResumo(oferta.identidade)}: ${valorResumo(oferta.de)} → ${valorResumo(oferta.para)}.`);
          }
        }
      } else {
        linhas.push(`  - ${campo}: ${valorResumo(alteracao.de)} → ${valorResumo(alteracao.para)}.`);
      }
    }
  }
  return `${linhas.join('\n')}\n`;
}

async function lerSnapshotAnterior(caminhoSnapshot) {
  try {
    return JSON.parse(await fs.readFile(caminhoSnapshot, 'utf8'));
  } catch (erro) {
    if (erro.code === 'ENOENT') return { version: 1, products: [] };
    throw new Error(`Não foi possível ler o snapshot anterior: ${erro.message}`);
  }
}

async function salvarSnapshotAtomico(caminhoSnapshot, snapshot) {
  const temporario = `${caminhoSnapshot}.${process.pid}.${randomUUID()}.tmp`;
  let salvo = false;
  try {
    await fs.writeFile(temporario, `${JSON.stringify(snapshot, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx'
    });
    await fs.rename(temporario, caminhoSnapshot);
    salvo = true;
  } finally {
    if (!salvo) {
      try {
        await fs.unlink(temporario);
      } catch (erro) {
        if (erro.code !== 'ENOENT') throw erro;
      }
    }
  }
}

async function salvarEntregaAtomica(caminhoEntrega, entrega) {
  const diretorio = path.dirname(caminhoEntrega);
  const temporario = `${caminhoEntrega}.${process.pid}.${randomUUID()}.tmp`;
  let salvo = false;
  await fs.mkdir(diretorio, { recursive: true });
  try {
    await fs.writeFile(temporario, `${JSON.stringify(entrega, null, 2)}\n`, {
      encoding: 'utf8',
      flag: 'wx'
    });
    await fs.rename(temporario, caminhoEntrega);
    salvo = true;
  } finally {
    if (!salvo) {
      try {
        await fs.unlink(temporario);
      } catch (erro) {
        if (erro.code !== 'ENOENT') throw erro;
      }
    }
  }
}

async function escreverResumo({ texto, caminhoResumo }) {
  if (!caminhoResumo || !texto) return;
  await fs.appendFile(caminhoResumo, texto, 'utf8');
}

async function requisitarEndpoint(endpoint, payload, { token, fetchImpl = fetch } = {}) {
  if (!endpoint || !token) throw new Error('Endpoint e token da API iFonte são obrigatórios.');

  const resposta = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(120000)
  });
  if (!resposta.ok) {
    let detalhe = '';
    if ((resposta.headers.get('content-type') || '').includes('application/json')) {
      const corpo = await resposta.json();
      if (typeof corpo?.erro === 'string') detalhe = `: ${corpo.erro.slice(0, 300)}`;
    }
    throw new Error(`A API do catálogo respondeu HTTP ${resposta.status}${detalhe}.`);
  }

  let resultado;
  try {
    resultado = await resposta.json();
  } catch {
    throw new Error('A API iFonte retornou uma resposta que não é JSON válido.');
  }
  return resultado;
}

async function requisitarSnapshot(payload, config = {}) {
  const url = config.url || process.env.IFONTE_API_URL;
  const token = config.token || process.env.IFONTE_SYNC_TOKEN;
  if (!url || !token) {
    throw new Error('Configure IFONTE_API_URL e IFONTE_SYNC_TOKEN para enviar o snapshot.');
  }
  const endpoint = resolverEndpoints(url).snapshot;
  const resultado = await requisitarEndpoint(endpoint, payload, { token, fetchImpl: config.fetchImpl });
  if (resultado?.sucesso !== true || resultado.execucao?.status !== 'completed') {
    throw new Error('A API iFonte não confirmou a aplicação completa do snapshot.');
  }
  return resultado;
}

async function requisitarDiagnostico(payload, config = {}) {
  const url = config.url || process.env.IFONTE_API_URL;
  const token = config.token || process.env.IFONTE_SYNC_TOKEN;
  if (!url || !token) {
    throw new Error('Configure IFONTE_API_URL e IFONTE_SYNC_TOKEN para enviar o diagnóstico.');
  }
  const endpoint = resolverEndpoints(url).diagnostics;
  const resultado = await requisitarEndpoint(endpoint, payload, { token, fetchImpl: config.fetchImpl });
  if (resultado?.sucesso !== true) throw new Error('A API iFonte não confirmou o diagnóstico.');
  return resultado;
}

function dadosDiagnostico(erro, scopeFallback = {}) {
  const scope = erro?.scope || scopeFallback;
  const failureCode = FAILURE_CODES.has(erro?.failureCode)
    ? erro.failureCode
    : erro?.status === 429 ? 'RATE_LIMITED' : 'COLLECTION_FAILED';
  return {
    failureCode,
    message: String(erro?.message || 'Falha ao validar a coleta pública.').slice(0, 500),
    scope: {
      query: String(scope.query || '').slice(0, 200),
      category: String(scope.category || '').slice(0, 120),
      condition: String(scope.condition || '').slice(0, 80),
      observedResults: Number.isInteger(scope.observedResults) && scope.observedResults >= 0
        ? Math.min(scope.observedResults, 20) : 0,
      resultLimit: 20
    }
  };
}

async function executarMonitoramento({
  coletor,
  requisitarApi,
  reportarDiagnostico,
  caminhoSnapshot,
  caminhoEntrega,
  caminhoResumo = process.env.GITHUB_STEP_SUMMARY
}) {
  if (!coletor || typeof coletor.listarMarca !== 'function') {
    throw new Error('Coletor público iFonte é obrigatório.');
  }
  if (typeof requisitarApi !== 'function') throw new Error('Cliente da API iFonte é obrigatório.');
  if (typeof caminhoSnapshot !== 'string' || !caminhoSnapshot) {
    throw new Error('Caminho do snapshot é obrigatório.');
  }
  if (caminhoEntrega !== undefined && (typeof caminhoEntrega !== 'string' || !caminhoEntrega)) {
    throw new Error('Caminho do artefato de entrega inválido.');
  }

  const anterior = await lerSnapshotAnterior(caminhoSnapshot);
  const resultadosPorMarca = {};
  const produtos = [];
  let escopoAtual = { query: '', category: '', condition: '', observedResults: 0 };
  let cobertura;
  let snapshot;
  try {
    for (const marca of MARCAS) {
      escopoAtual = { query: '', category: marca, condition: '', observedResults: 0 };
      const resultado = await coletor.listarMarca(marca);
      if (resultado?.completa !== true || !Array.isArray(resultado.produtos)) {
        const erro = new Error(`Coleta pública incompleta para ${marca}: ${resultado?.erro || 'cobertura não confirmada'}.`);
        erro.failureCode = resultado?.failureCode;
        erro.scope = resultado?.scope || {
          ...escopoAtual,
          observedResults: Array.isArray(resultado?.produtos) ? resultado.produtos.length : 0
        };
        throw erro;
      }
      resultadosPorMarca[marca] = resultado;
      produtos.push(...resultado.produtos);
    }

    try {
      cobertura = consolidarCobertura(resultadosPorMarca);
    } catch (erro) {
      erro.failureCode = 'COVERAGE_INCOMPLETE';
      throw erro;
    }
    try {
      snapshot = normalizarSnapshot(produtos);
      validarSnapshot(snapshot, cobertura);
    } catch (erro) {
      erro.failureCode = 'INVALID_PRODUCT';
      throw erro;
    }
  } catch (erro) {
    if (typeof reportarDiagnostico === 'function') {
      try {
        await reportarDiagnostico(dadosDiagnostico(erro, escopoAtual));
      } catch (erroDiagnostico) {
        console.error('Falha ao registrar diagnóstico da coleta iFonte:', erroDiagnostico.message);
      }
    }
    throw erro;
  }

  const diferenca = compararSnapshots(anterior, snapshot);
  let resposta;
  try {
    resposta = await requisitarApi({ snapshot, cobertura });
    if (resposta?.sucesso !== true || resposta.execucao?.status !== 'completed') {
      throw new Error('A API do catálogo não confirmou a aplicação completa do snapshot.');
    }
  } catch (erroEntrega) {
    if (caminhoEntrega) {
      try {
        await salvarEntregaAtomica(caminhoEntrega, {
          version: 1,
          createdAt: new Date().toISOString(),
          ...(process.env.GITHUB_RUN_ID ? { sourceRunId: process.env.GITHUB_RUN_ID } : {}),
          snapshot,
          cobertura
        });
      } catch (erroArtefato) {
        throw new Error(
          `${erroEntrega.message}; não foi possível preservar snapshot para replay: ${erroArtefato.message}`,
          { cause: erroEntrega }
        );
      }
    }
    throw erroEntrega;
  }

  if (diferenca.mudou) {
    await escreverResumo({ texto: formatarResumo(diferenca), caminhoResumo });
    await salvarSnapshotAtomico(caminhoSnapshot, snapshot);
  }

  return {
    snapshotChanged: diferenca.mudou,
    diferenca,
    execucao: resposta.execucao
  };
}

async function main() {
  throw new Error('Monitoramento iFonte desativado porque o site de origem foi removido.');
  const config = {
    url: process.env.IFONTE_API_URL,
    token: process.env.IFONTE_SYNC_TOKEN
  };
  if (!config.url || !config.token) {
    throw new Error('Configure IFONTE_API_URL e IFONTE_SYNC_TOKEN antes da coleta.');
  }
  resolverEndpoints(config.url);

  delete process.env.IFONTE_SYNC_TOKEN;
  const coletor = await criarColetorPublico();
  try {
    const resultado = await executarMonitoramento({
      coletor,
      requisitarApi: payload => requisitarSnapshot(payload, config),
      reportarDiagnostico: payload => requisitarDiagnostico({
        ...payload,
        trigger: 'scheduled'
      }, config),
      caminhoSnapshot: process.env.IFONTE_SNAPSHOT_PATH
        ? path.resolve(process.env.IFONTE_SNAPSHOT_PATH)
        : path.resolve(__dirname, '../../produtos.json'),
      ...(process.env.IFONTE_DELIVERY_PATH
        ? { caminhoEntrega: path.resolve(process.env.IFONTE_DELIVERY_PATH) }
        : {})
    });
    console.log(JSON.stringify({
      snapshotChanged: resultado.snapshotChanged,
      added: resultado.diferenca.adicionados.length,
      removed: resultado.diferenca.removidos.length,
      changed: resultado.diferenca.alterados.length,
      status: resultado.execucao.status
    }));
  } finally {
    await coletor.fechar();
  }
}

if (require.main === module) {
  main().catch(erro => {
    console.error(`Falha no monitoramento público iFonte: ${erro.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  executarMonitoramento,
  formatarResumo,
  resolverEndpoints,
  requisitarEndpoint,
  requisitarSnapshot,
  requisitarDiagnostico,
  dadosDiagnostico,
  lerSnapshotAnterior,
  escreverResumo,
  salvarSnapshotAtomico,
  salvarEntregaAtomica
};
