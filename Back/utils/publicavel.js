// Pendente de publicação (importação) nasce sem margem: só publica depois
// que o Wilquer definir a margem no admin (preço de venda acima do custo).
function variantePublicavel(variante) {
  const preco = Number(variante.preco);
  const custo = Number(variante.precoCusto);
  return variante.disponivel !== false &&
    Number.isFinite(preco) && preco > 0 &&
    (variante.estoque === null || variante.estoque === undefined || variante.estoque > 0) &&
    Number.isFinite(variante.margem) && variante.margem > 0 &&
    (!Number.isFinite(custo) || custo <= 0 || preco > custo);
}

function produtoPublicavel(produto) {
  if (produto.variants?.length) return produto.variants.some(variantePublicavel);
  const venda = Number(produto.precoPersonalizado);
  const custo = Number(produto.preco);
  return Number.isFinite(produto.margem) && produto.margem > 0 &&
    Number.isFinite(venda) && Number.isFinite(custo) && venda > custo;
}

module.exports = { variantePublicavel, produtoPublicavel };
