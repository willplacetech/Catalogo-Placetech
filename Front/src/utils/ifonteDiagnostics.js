const TRIGGERS = {
  scheduled: 'coleta agendada',
  manual_preview: 'prévia manual',
  manual_sync: 'sincronização manual'
};

const REASONS = {
  RATE_LIMITED: 'A iFonte limitou a coleta.',
  RESULT_LIMIT: 'A busca atingiu o limite visível de resultados.',
  AMBIGUOUS_IDENTITY: 'A identidade de um produto ficou ambígua.',
  INVALID_PRODUCT: 'Os dados públicos de um produto são inválidos.',
  COVERAGE_INCOMPLETE: 'A cobertura do escopo não pôde ser confirmada.',
  COLLECTION_FAILED: 'A coleta pública falhou.'
};

function textoSeguro(valor, limite) {
  const texto = Array.from(String(valor ?? ''), caractere => {
    const codigo = caractere.charCodeAt(0);
    return codigo <= 0x1f || codigo === 0x7f ? ' ' : caractere;
  }).join('');

  return texto
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, limite);
}

function formatarDiagnosticoIfonte(execucao) {
  const trigger = TRIGGERS[execucao?.trigger] || TRIGGERS.scheduled;
  const scope = execucao?.scope || {};
  const failureCode = execucao?.failureCode || execucao?.falhas?.[0]?.failureCode;
  const falha = execucao?.falhas?.find(item => item?.failureCode === failureCode) || execucao?.falhas?.[0];
  const reason = REASONS[failureCode] || 'Falha na coleta pública da iFonte.';
  const message = textoSeguro(falha?.mensagem, 500);
  const parts = [
    scope.query ? `Busca: ${textoSeguro(scope.query, 120)}` : '',
    scope.category ? `Categoria: ${textoSeguro(scope.category, 80)}` : '',
    scope.condition ? `Condição: ${textoSeguro(scope.condition, 60)}` : ''
  ].filter(Boolean);
  const observedResults = Number.isInteger(scope.observedResults) &&
    scope.observedResults >= 0 && scope.observedResults <= 20
    ? scope.observedResults : null;
  const limit = Number.isInteger(scope.resultLimit) && scope.resultLimit > 0 && scope.resultLimit <= 20
    ? scope.resultLimit : 20;

  return {
    title: `Falha na ${trigger} iFonte`,
    scope: parts.length ? parts.join(' · ') : 'Escopo não informado',
    failure: message ? `${reason} ${message}`.slice(0, 650) : reason,
    observed: observedResults === null ? 'Quantidade não informada' : `${observedResults} resultados observados`,
    limit
  };
}

export { formatarDiagnosticoIfonte };
