// Regras fixas de margem do Wilquer (bilhetes fotografados e confirmados
// em 15/12/2026). Margem em R$ sobre o custo:
// - iPhone novo: faixas por custo (abaixo de R$ 3.000 sem regra;
//   a faixa 8–10 mil é menor que a anterior de propósito).
// - iPhone seminovo (inclui CPO/revisado): faixas próprias.
// - iPad, Apple Watch e MacBook: faixas por custo.
// - iMac: R$ 1.000 em todos. Apple Pencil: R$ 350. AirPods: R$ 400.
// - Demais categorias (Mac mini, Magic Keyboard/Mouse etc.): sem regra,
//   retorna null e o comportamento atual fica intacto.
// Acessório que cita o aparelho (capa/teclado para iPad, pulseira de
// Watch, case de MacBook...) não é o aparelho: sem regra.
const normalizar = valor => String(valor || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

const RE_SEMINOVO = /\bcpo\b|seminov|recondicionad|revisad/;
const RE_ACESSORIO = /\b(capa|capinha|case|pelicula|carregador|cabo|suporte|skin|adesivo|protetor|teclado|keyboard|pulseira|mouse|trackpad)\b|compativel/;

// Faixas [custo mínimo, margem], da maior para a menor.
const FAIXAS = {
  iphoneNovo: [[13000, 2000], [10000, 1000], [8000, 600], [6000, 650], [4000, 550], [3000, 500]],
  iphoneSeminovo: [[5000, 650], [3000, 600], [1000, 500]],
  ipad: [[8000, 800], [5000, 650], [3000, 600], [1000, 500]],
  watch: [[3000, 600], [1000, 500]],
  macbook: [[20000, 3000], [15000, 2000], [10000, 1500], [7000, 1200], [3000, 1000]]
};

function margemDaFaixa(faixas, custo) {
  const faixa = faixas.find(([minimo]) => custo >= minimo);
  return faixa ? faixa[1] : null;
}

function margemPorRegra({ nome, categoria, condicao, custo } = {}) {
  const custoNumerico = Number(custo);
  if (!Number.isFinite(custoNumerico) || custoNumerico <= 0) return null;

  const nomeNormalizado = normalizar(nome);
  if (!nomeNormalizado) return null;
  if (RE_ACESSORIO.test(nomeNormalizado)) return null;

  if (/\bpencil\b/.test(nomeNormalizado)) return 350;
  if (/air\s?pods/.test(nomeNormalizado)) return 400;
  if (/\bimac\b/.test(nomeNormalizado)) return 1000;
  if (/\bipad\b/.test(nomeNormalizado)) return margemDaFaixa(FAIXAS.ipad, custoNumerico);
  if (/\bmacbook\b/.test(nomeNormalizado)) return margemDaFaixa(FAIXAS.macbook, custoNumerico);
  if (/\bwatch\b/.test(nomeNormalizado) &&
      !/garmin|fitbit/.test(normalizar(`${categoria || ''} ${nome || ''}`))) {
    return margemDaFaixa(FAIXAS.watch, custoNumerico);
  }
  if (/\biphone\b/.test(nomeNormalizado)) {
    const contexto = normalizar(`${categoria || ''} ${condicao || ''} ${nome || ''}`);
    return RE_SEMINOVO.test(contexto)
      ? margemDaFaixa(FAIXAS.iphoneSeminovo, custoNumerico)
      : margemDaFaixa(FAIXAS.iphoneNovo, custoNumerico);
  }
  return null;
}

module.exports = { margemPorRegra };
