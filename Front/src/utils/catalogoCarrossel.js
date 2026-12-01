export function produtosMaisRecentes(produtos, limite = 12) {
  const dataMs = data => {
    if (!data) return 0;
    const dataMs = new Date(data).getTime();
    return Number.isFinite(dataMs) ? dataMs : 0;
  };
  const dataCriacao = produto => {
    const valor = produto?.criadoEm || produto?.createdAt || produto?._id;
    if (typeof valor === 'string' && /^[a-f0-9]{24}$/i.test(valor)) {
      return parseInt(valor.slice(0, 8), 16) * 1000;
    }
    return dataMs(valor);
  };

  return [...produtos]
    .sort((a, b) => {
      const atualizadoA = dataMs(a?.ifonteAtualizacao?.updatedAt);
      const atualizadoB = dataMs(b?.ifonteAtualizacao?.updatedAt);
      if (atualizadoA !== atualizadoB) return atualizadoB - atualizadoA;
      return dataCriacao(b) - dataCriacao(a);
    })
    .slice(0, limite);
}

export function indiceSlideMaisProximo(centro, centros) {
  if (!Number.isFinite(centro) || !Array.isArray(centros) || centros.length === 0) return -1;

  return centros.reduce((maisProximo, atual, indice) =>
    Math.abs(atual - centro) < Math.abs(centros[maisProximo] - centro) ? indice : maisProximo, 0);
}
