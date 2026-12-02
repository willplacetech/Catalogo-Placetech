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
  if (entrada.query.length > 200 || entrada.category.length > 120 || entrada.condition.length > 80) {
    throw new Error('O termo, a categoria ou a condição excede o limite permitido.');
  }
  if (!['preview', 'sync'].includes(entrada.action)) {
    throw new Error('A ação manual deve ser preview ou sync.');
  }
  return entrada;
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

async function coletarEscopoManual({ coletor, query, category, condition, action }) {
  const entrada = validarEntradaManual({ query, category, condition, action });
  if (!coletor || typeof coletor.coletarEscopoManual !== 'function') {
    throw new Error('Coletor público iFonte não oferece coleta manual.');
  }
  const resultado = await coletor.coletarEscopoManual({
    query: entrada.query,
    category: entrada.category,
    condition: entrada.condition
  });
  return {
    entrada,
    scope: validarResultadoColeta(resultado, entrada),
    products: resultado.products
  };
}

module.exports = {
  validarEntradaManual,
  validarResultadoColeta,
  coletarEscopoManual
};
