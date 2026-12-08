const fs = require('node:fs/promises');
const { criarColetorPublico } = require('../services/ifontePublicCrawler');
const {
  validarEntradaManual,
  coletarEscopoManual
} = require('../services/ifonteManualRecovery');
const {
  dadosDiagnostico,
  requisitarEndpoint,
  resolverEndpoints
} = require('./monitor-ifonte-github');

function textoResumo(value) {
  return `\`${String(value ?? '—').replace(/[\r\n`|]/g, ' ')}\``;
}

function precoProduto(produto) {
  const precos = (Array.isArray(produto.ofertas) ? produto.ofertas : [])
    .map(oferta => Number(oferta.preco))
    .filter(preco => Number.isFinite(preco) && preco > 0);
  return Number.isFinite(Number(produto.precoMinimo)) && Number(produto.precoMinimo) > 0
    ? Number(produto.precoMinimo)
    : precos.length ? Math.min(...precos) : null;
}

function formatarResumoManual({ action, scope, products, candidates, execucao }) {
  const linhas = [
    `## Recuperação manual iFonte · ${action === 'preview' ? 'prévia' : 'sincronização'}`,
    `- Escopo: termo ${textoResumo(scope.query)}, categoria ${textoResumo(scope.category)}, condição ${textoResumo(scope.condition)}.`,
    `- Resultados observados: ${scope.observedResults}/${scope.resultLimit}.`,
    `- Status: ${textoResumo(execucao?.status || 'desconhecido')}.`
  ];
  const totais = execucao?.totals || {};
  if (Object.keys(totais).length) {
    linhas.push(`- Totais: ${Object.entries(totais).map(([nome, valor]) =>
      `${textoResumo(nome)} ${textoResumo(valor)}`).join(', ')}.`);
  }
  const porId = new Map(products.map(produto => [produto.sourceProductId, produto]));
  for (const candidate of candidates) {
    const produto = porId.get(candidate.sourceProductId);
    linhas.push(`- ${textoResumo(candidate.status)}: ${textoResumo(candidate.name || produto?.nome)} ` +
      `(${textoResumo(candidate.sourceProductId)}); preço ${textoResumo(precoProduto(produto || {}))}.`);
  }
  return `${linhas.join('\n')}\n`;
}

async function escreverResumo(texto, caminhoResumo = process.env.GITHUB_STEP_SUMMARY) {
  if (!caminhoResumo) return;
  await fs.appendFile(caminhoResumo, texto, 'utf8');
}

async function executarRecuperacaoManual({
  coletor,
  query,
  category,
  condition,
  action,
  requisitarApi,
  reportarDiagnostico,
  caminhoResumo = process.env.GITHUB_STEP_SUMMARY
}) {
  throw new Error('Recuperação iFonte desativada porque o site de origem foi removido.');
  const entrada = validarEntradaManual({ query, category, condition, action });
  if (typeof requisitarApi !== 'function') throw new Error('Cliente da API iFonte é obrigatório.');

  let coleta;
  let scope;
  try {
    coleta = await coletarEscopoManual({ coletor, ...entrada });
    scope = coleta.scope;
  } catch (erro) {
    const diagnostico = dadosDiagnostico(erro, {
      query: entrada.query,
      category: entrada.category,
      condition: entrada.condition,
      observedResults: 0
    });
    if (typeof reportarDiagnostico === 'function') {
      try {
        await reportarDiagnostico({ ...diagnostico, trigger: `manual_${entrada.action}` });
      } catch (erroDiagnostico) {
        console.error('Falha ao registrar diagnóstico da coleta manual iFonte:', erroDiagnostico.message);
      }
    }
    throw erro;
  }

  const endpoint = entrada.action === 'preview'
    ? '/api/ifonte/manual-preview'
    : '/api/ifonte/manual-sync';
  const resposta = await requisitarApi(endpoint, { scope, products: coleta.products });
  if (resposta?.sucesso !== true || !Array.isArray(resposta.candidates) ||
      !resposta.execucao || !['completed', 'blocked', 'partial'].includes(resposta.execucao.status)) {
    throw new Error('A API iFonte não confirmou a operação manual.');
  }
  await escreverResumo(formatarResumoManual({
    action: entrada.action,
    scope,
    products: coleta.products,
    candidates: resposta.candidates,
    execucao: resposta.execucao
  }), caminhoResumo);
  return resposta;
}

async function executarManualViaAmbiente({
  env = process.env,
  criarColetor = criarColetorPublico,
  fetchImpl = fetch,
  caminhoResumo = env.GITHUB_STEP_SUMMARY
} = {}) {
  throw new Error('Recuperação iFonte desativada porque o site de origem foi removido.');
  const entrada = validarEntradaManual({
    query: env.IFONTE_QUERY,
    category: env.IFONTE_CATEGORY,
    condition: env.IFONTE_CONDITION,
    action: env.IFONTE_ACTION || 'preview'
  });
  const url = env.IFONTE_API_URL;
  const token = env.IFONTE_SYNC_TOKEN;
  if (!url || !token) throw new Error('Configure IFONTE_API_URL e IFONTE_SYNC_TOKEN.');
  const endpoints = resolverEndpoints(url);

  delete env.IFONTE_SYNC_TOKEN;
  const coletor = await criarColetor();
  try {
    return await executarRecuperacaoManual({
      coletor,
      ...entrada,
      requisitarApi: async (route, payload) => {
        const endpoint = route.endsWith('/manual-preview')
          ? endpoints.manualPreview : endpoints.manualSync;
        const resposta = await requisitarEndpoint(endpoint, payload, { token, fetchImpl });
        if (resposta?.sucesso !== true) throw new Error('A API iFonte recusou a operação manual.');
        return resposta;
      },
      reportarDiagnostico: payload => requisitarEndpoint(
        endpoints.diagnostics,
        payload,
        { token, fetchImpl }
      ),
      caminhoResumo
    });
  } finally {
    if (typeof coletor.fechar === 'function') await coletor.fechar();
  }
}

if (require.main === module) {
  executarManualViaAmbiente().catch(erro => {
    console.error(`Falha na recuperação manual iFonte: ${erro.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  validarEntradaManual,
  formatarResumoManual,
  executarRecuperacaoManual,
  executarManualViaAmbiente
};
