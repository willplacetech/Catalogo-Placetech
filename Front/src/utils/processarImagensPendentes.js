function mensagemDoErro(erro) {
  return String(erro?.response?.data?.error || erro?.response?.data?.erro || erro?.message ||
    'Falha ao processar este produto.').slice(0, 300);
}

function deveInterromper(erro) {
  const status = erro?.response?.status;
  return !erro?.response || [401, 403, 404, 429].includes(status) || status >= 500;
}

export function selecionarProdutosPorPrefixoImagem(produtos, prefixo) {
  return produtos.filter(produto =>
    typeof produto.imagem === 'string' && produto.imagem.trim().startsWith(prefixo)
  );
}

export async function processarImagensEmLote(produtos, {
  buscarCandidatas,
  aplicarImagem,
  onProgress = () => {}
}) {
  const resultado = {
    total: produtos.length,
    processados: 0,
    aplicadas: 0,
    semCandidatas: 0,
    falhas: [],
    interrompido: false,
    restantes: produtos.length
  };

  for (const produto of produtos) {
    let interromper = false;
    try {
      const candidatas = await buscarCandidatas(produto);
      if (!Array.isArray(candidatas)) {
        throw new Error('O servidor retornou uma lista inválida de sugestões de imagem.');
      }

      if (candidatas.length === 0) {
        resultado.semCandidatas += 1;
      } else {
        const imagem = candidatas[0]?.imageUrl;
        if (typeof imagem !== 'string' || !imagem.trim()) {
          throw new Error('A primeira sugestão não contém uma URL de imagem válida.');
        }
        await aplicarImagem(produto, imagem);
        resultado.aplicadas += 1;
      }
    } catch (erro) {
      resultado.falhas.push({
        id: produto._id,
        nome: produto.nome || produto._id,
        mensagem: mensagemDoErro(erro)
      });
      interromper = deveInterromper(erro);
      if (interromper) resultado.interrompido = true;
    }

    resultado.processados += 1;
    resultado.restantes = resultado.total - resultado.processados;
    onProgress({ ...resultado, falhas: [...resultado.falhas] });
    if (interromper) break;
  }

  return resultado;
}
