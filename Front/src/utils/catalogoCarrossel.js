export function indiceSlideMaisProximo(centro, centros) {
  if (!Number.isFinite(centro) || !Array.isArray(centros) || centros.length === 0) return -1;

  return centros.reduce((maisProximo, atual, indice) =>
    Math.abs(atual - centro) < Math.abs(centros[maisProximo] - centro) ? indice : maisProximo, 0);
}
