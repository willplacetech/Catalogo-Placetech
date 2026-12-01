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

async function escreverResumo({ texto, caminhoResumo }) {
  if (!caminhoResumo || !texto) return;
  await fs.appendFile(caminhoResumo, texto, 'utf8');
}

async function requisitarSnapshot(payload) {
  const url = process.env.IFONTE_API_URL;
  const token = process.env.IFONTE_SYNC_TOKEN;
  if (!url || !token) {
    throw new Error('Configure IFONTE_API_URL e IFONTE_SYNC_TOKEN para enviar o snapshot.');
  }

  let endpoint;
  try {
    endpoint = new URL(url);
  } catch {
    throw new Error('IFONTE_API_URL deve ser uma URL válida.');
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.search || endpoint.hash ||
      !endpoint.pathname.replace(/\/+$/, '').endsWith('/api/ifonte/snapshot')) {
    throw new Error('IFONTE_API_URL deve apontar por HTTPS para /api/ifonte/snapshot.');
  }

  const resposta = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify(payload),
    redirect: 'error',
    signal: AbortSignal.timeout(60000)
  });
  if (!resposta.ok) throw new Error(`A API iFonte respondeu HTTP ${resposta.status}.`);

  let resultado;
  try {
    resultado = await resposta.json();
  } catch {
    throw new Error('A API iFonte retornou uma resposta que não é JSON válido.');
  }
  if (resultado?.sucesso !== true || resultado.execucao?.status !== 'completed') {
    throw new Error('A API iFonte não confirmou a aplicação completa do snapshot.');
  }
  return resultado;
}

async function executarMonitoramento({
  coletor,
  requisitarApi,
  caminhoSnapshot,
  caminhoResumo = process.env.GITHUB_STEP_SUMMARY
}) {
  if (!coletor || typeof coletor.listarMarca !== 'function') {
    throw new Error('Coletor público iFonte é obrigatório.');
  }
  if (typeof requisitarApi !== 'function') throw new Error('Cliente da API iFonte é obrigatório.');
  if (typeof caminhoSnapshot !== 'string' || !caminhoSnapshot) {
    throw new Error('Caminho do snapshot é obrigatório.');
  }

  const anterior = await lerSnapshotAnterior(caminhoSnapshot);
  const resultadosPorMarca = {};
  const produtos = [];
  for (const marca of MARCAS) {
    const resultado = await coletor.listarMarca(marca);
    if (resultado?.completa !== true || !Array.isArray(resultado.produtos)) {
      throw new Error(`Coleta pública incompleta para ${marca}: ${resultado?.erro || 'cobertura não confirmada'}.`);
    }
    resultadosPorMarca[marca] = resultado;
    produtos.push(...resultado.produtos);
  }

  const cobertura = consolidarCobertura(resultadosPorMarca);
  const snapshot = normalizarSnapshot(produtos);
  validarSnapshot(snapshot, cobertura);
  const diferenca = compararSnapshots(anterior, snapshot);

  const resposta = await requisitarApi({ snapshot, cobertura });
  if (resposta?.sucesso !== true || resposta.execucao?.status !== 'completed') {
    throw new Error('A API iFonte não confirmou a aplicação completa do snapshot.');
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
  if (!process.env.IFONTE_API_URL || !process.env.IFONTE_SYNC_TOKEN) {
    throw new Error('Configure IFONTE_API_URL e IFONTE_SYNC_TOKEN antes da coleta.');
  }

  const coletor = await criarColetorPublico();
  try {
    const resultado = await executarMonitoramento({
      coletor,
      requisitarApi: requisitarSnapshot,
      caminhoSnapshot: path.resolve(__dirname, '../../produtos.json')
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
  requisitarSnapshot,
  salvarSnapshotAtomico
};
