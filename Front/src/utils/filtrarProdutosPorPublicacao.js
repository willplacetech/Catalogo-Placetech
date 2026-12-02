export function filtrarProdutosPorPublicacao(produtos, filtroPublicacao) {
  if (filtroPublicacao === 'pendentes') {
    return produtos.filter(produto => produto.catalogoStatus === 'rascunho');
  }

  return produtos;
}
