const fs = require('node:fs/promises');
const { criarColetorPublico } = require('../services/ifontePublicCrawler');
const {
  dadosDiagnostico,
  requisitarEndpoint,
  resolverEndpoints
} = require('./monitor-ifonte-github');

function validarEntradaManual({ query, category, condition, action }) {
  const entrada = {
    query: typeof query === 'string' ? query.trim() : '',
    category: typeof category === 'string' ? category.trim() : '',
    condition: typeof condition === 'string' ? condition.trim() : '',
    action: action || 'preview'
  };
  if (!entrada.query) throw new Error('Informe um termo de busca não vazio.');
  if (!entrada.category) throw new Error('Informe uma categoria da interface pública.');
  if (!entrada.condition) throw new Error('Informe uma condição da interface pública.');
  if (!['preview', 'sync'].includes(entrada.action)) {
    throw new Error('A ação manual deve ser preview ou sync.');
  }
  return entrada;
}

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

function validarResultadoColeta(resultado, entrada) {
  const scope = {
    query: entrada.query,
    category: entrada.category,
    condition: entrada.condition,
    observedResults: Number.isInteger(resultado?.observedResults) ? resultado.observedResults : 0,
    resultLimit: 20
  };
  if (resultado?.query !== entrada.query || resultado?.category !== entrada.category ||
      resultado?.condition !== entrada.condition || !Number.isInteger(resultado.pages) ||
      resultado.pages < 1 || !Array.isArray(resultado.products) ||
      !Number.isInteger(resultado.observedResults) || resultado.observedResults < 0 ||
      resultado.observedResults >= 20 ||
      resultado.products.length !== resultado.observedResults) {
    const erro = new Error('A coleta manual não confirmou integralmente o escopo solicitado.');
    erro.failureCode = resultado?.observedResults >= 20 ? 'RESULT_LIMIT' : 'COVERAGE_INCOMPLETE';
    erro.scope = scope;
    throw erro;
  }
  return scope;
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
  const entrada = validarEntradaManual({ query, category, condition, action });
  if (!coletor || typeof coletor.coletarEscopoManual !== 'function') {
    throw new Error('Coletor público iFonte não oferece coleta manual.');
  }
  if (typeof requisitarApi !== 'function') throw new Error('Cliente da API iFonte é obrigatório.');

  let coleta;
  let scope;
  try {
    coleta = await coletor.coletarEscopoManual({
      query: entrada.query,
      category: entrada.category,
      condition: entrada.condition
    });
    scope = validarResultadoColeta(coleta, entrada);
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
