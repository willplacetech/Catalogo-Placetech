import { varianteDisponivel } from './variantes.js';

// Comparar direto do card do catálogo: o cliente seleciona até 2 aparelhos
// e cai no comparativo de compra (/comparar?modo=compra) já no passo final,
// com a primeira variante disponível de cada produto. Selecionar um 3º é
// impedido com aviso — a seleção atual nunca é trocada sem o cliente pedir.
export const LIMITE_COMPARAR = 2;

export function itemComparacao(produto) {
  const variante = produto?.variants?.find(varianteDisponivel);
  if (!produto?._id || !variante) return null;
  return {
    produtoId: produto._id,
    varianteId: variante._id,
    nome: produto.nome,
    imagem: variante.imagens?.[0] || produto.imagem || produto.galeria?.[0] || ''
  };
}

export function alternarComparacao(selecionados, produto) {
  const item = itemComparacao(produto);
  if (!item) return { selecionados, aviso: 'Este aparelho não tem variante disponível para comparar.' };
  if (selecionados.some(s => s.produtoId === item.produtoId)) {
    return { selecionados: selecionados.filter(s => s.produtoId !== item.produtoId), aviso: '' };
  }
  if (selecionados.length >= LIMITE_COMPARAR) {
    return { selecionados, aviso: 'Você já selecionou 2 aparelhos. Remova um para trocar.' };
  }
  return { selecionados: [...selecionados, item], aviso: '' };
}

export const urlCompararCompra = selecionados =>
  `/comparar?modo=compra&passo=comparativo&${selecionados
    .map(s => `item=${encodeURIComponent(`${s.produtoId}:${s.varianteId}`)}`).join('&')}`;
