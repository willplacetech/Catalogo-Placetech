const CHAVE_CHECKPOINT_IMAGENS = 'catalogo:imagens-em-lote:v1';
const STATUS_TERMINAIS = new Set(['aplicada', 'sem_candidata', 'falhou']);

function obterStorage(storage) {
  const armazenamento = storage || globalThis.localStorage;
  if (!armazenamento) {
    throw new Error('O armazenamento local não está disponível para salvar o progresso do lote.');
  }
  return armazenamento;
}

function copiar(valor) {
  return JSON.parse(JSON.stringify(valor));
}

function mensagemDoErro(erro) {
  return String(erro?.response?.data?.error || erro?.response?.data?.erro || erro?.message ||
    'Falha ao processar este produto.').slice(0, 300);
}

function statusHttp(erro) {
  return Number(erro?.response?.status) || 0;
}

function erroTemporario(erro) {
  const status = statusHttp(erro);
  if (status) return status === 408 || status === 429 || status >= 500;
  return Boolean(erro?.isAxiosError || erro?.request || erro?.code);
}

function deveInterromper(erro) {
  const status = statusHttp(erro);
  return [401, 403, 404].includes(status) || erroTemporario(erro);
}

function tempoAguardar(erro, tentativa) {
  const retryAfter = erro?.response?.headers?.['retry-after'] ||
    erro?.response?.headers?.get?.('retry-after');
  const segundos = Number(retryAfter);
  if (Number.isFinite(segundos) && segundos > 0) {
    return Math.min(segundos * 1000, 30000);
  }
  const data = Date.parse(retryAfter);
  if (Number.isFinite(data) && data > Date.now()) {
    return Math.min(data - Date.now(), 30000);
  }
  return Math.min(500 * (2 ** (tentativa - 1)), 5000);
}

function salvarCheckpoint(checkpoint, storage) {
  checkpoint.atualizadoEm = new Date().toISOString();
  obterStorage(storage).setItem(CHAVE_CHECKPOINT_IMAGENS, JSON.stringify(checkpoint));
}

function progressoDoCheckpoint(checkpoint, interrompido = false) {
  const itens = checkpoint.itens;
  const falhas = itens
    .filter(item => item.status === 'falhou')
    .map(item => ({ id: item.id, nome: item.nome, mensagem: item.erro }));
  const restantes = itens.filter(item => item.status !== 'aplicada').length;
  return {
    total: itens.length,
    processados: itens.filter(item => STATUS_TERMINAIS.has(item.status)).length,
    aplicadas: itens.filter(item => item.status === 'aplicada').length,
    semCandidatas: itens.filter(item => item.status === 'sem_candidata').length,
    falhas,
    interrompido,
    restantes
  };
}

export function selecionarProdutosPorPrefixoImagem(produtos, prefixo) {
  return produtos.filter(produto =>
    typeof produto.imagem === 'string' && produto.imagem.trim().startsWith(prefixo)
  );
}

export function criarCheckpointImagens(produtos, operacao, storage) {
  const checkpoint = {
    versao: 1,
    operacao,
    criadoEm: new Date().toISOString(),
    atualizadoEm: new Date().toISOString(),
    itens: produtos.map(produto => ({
      id: String(produto._id),
      nome: produto.nome || String(produto._id),
      imagemOriginal: produto.imagem || '',
      imagemSugerida: '',
      status: 'pendente',
      tentativas: 0,
      erro: ''
    }))
  };
  salvarCheckpoint(checkpoint, storage);
  return checkpoint;
}

export function carregarCheckpointImagens(storage) {
  const armazenamento = obterStorage(storage);
  const salvo = armazenamento.getItem(CHAVE_CHECKPOINT_IMAGENS);
  if (!salvo) return null;

  let checkpoint;
  try {
    checkpoint = JSON.parse(salvo);
  } catch {
    throw new Error('O progresso salvo da atualização de imagens está inválido.');
  }
  if (checkpoint?.versao !== 1 || !Array.isArray(checkpoint.itens)) {
    throw new Error('O progresso salvo da atualização de imagens não é compatível.');
  }

  let recuperado = false;
  checkpoint.itens = checkpoint.itens.map(item => {
    if (item.status === 'buscando' || item.status === 'salvando') {
      recuperado = true;
      return { ...item, status: 'pendente' };
    }
    return item;
  });
  if (recuperado) salvarCheckpoint(checkpoint, armazenamento);
  return checkpoint;
}

export function descartarCheckpointImagens(storage) {
  obterStorage(storage).removeItem(CHAVE_CHECKPOINT_IMAGENS);
}

export function resumirCheckpointImagens(checkpoint) {
  return progressoDoCheckpoint(checkpoint, false);
}

export async function processarImagensEmLote(produtos, {
  buscarCandidatas,
  aplicarImagem,
  onProgress = () => {},
  onCheckpoint,
  checkpoint: checkpointExistente,
  storage,
  maxTentativas = 3,
  aguardar = ms => new Promise(resolve => setTimeout(resolve, ms))
}) {
  if (typeof buscarCandidatas !== 'function' || typeof aplicarImagem !== 'function') {
    throw new Error('As funções de busca e aplicação de imagem são obrigatórias.');
  }
  if (!Number.isInteger(maxTentativas) || maxTentativas < 1) {
    throw new Error('O número máximo de tentativas precisa ser um inteiro positivo.');
  }

  const armazenamento = obterStorage(storage);
  const checkpoint = checkpointExistente || criarCheckpointImagens(produtos, 'imagens', armazenamento);
  const produtosPorId = new Map(produtos.map(produto => [String(produto._id), produto]));
  let interrompido = false;

  const persistir = () => {
    salvarCheckpoint(checkpoint, armazenamento);
    onCheckpoint?.(copiar(checkpoint));
    onProgress(progressoDoCheckpoint(checkpoint, interrompido));
  };

  const comRetry = async (item, status, operacao) => {
    let ultimoErro;
    for (let tentativa = 1; tentativa <= maxTentativas; tentativa += 1) {
      item.status = status;
      item.tentativas += 1;
      item.erro = '';
      persistir();
      try {
        return await operacao();
      } catch (erro) {
        ultimoErro = erro;
        item.erro = mensagemDoErro(erro);
        persistir();
        if (!erroTemporario(erro) || tentativa === maxTentativas) throw erro;
        await aguardar(tempoAguardar(erro, tentativa));
      }
    }
    throw ultimoErro;
  };

  for (const item of checkpoint.itens) {
    if (item.status === 'aplicada') continue;

    const produto = produtosPorId.get(item.id) || {
      _id: item.id,
      nome: item.nome,
      imagem: item.imagemOriginal
    };

    try {
      if (!item.imagemSugerida) {
        const candidatas = await comRetry(item, 'buscando', () => buscarCandidatas(produto));
        if (!Array.isArray(candidatas)) {
          throw new Error('O servidor retornou uma lista inválida de sugestões de imagem.');
        }
        const imagem = candidatas[0]?.imageUrl;
        if (typeof imagem !== 'string' || !imagem.trim()) {
          item.status = 'sem_candidata';
          item.erro = candidatas.length
            ? 'A primeira sugestão não contém uma URL de imagem válida.'
            : 'Nenhuma candidata foi encontrada; o item poderá ser tentado novamente.';
          persistir();
          continue;
        }
        item.imagemSugerida = imagem.trim();
        item.status = 'pendente';
        persistir();
      }

      await comRetry(item, 'salvando', () => aplicarImagem(produto, item.imagemSugerida));
      item.status = 'aplicada';
      item.erro = '';
      persistir();
    } catch (erro) {
      item.status = 'falhou';
      item.erro = mensagemDoErro(erro);
      persistir();
      if (deveInterromper(erro)) {
        interrompido = true;
        onProgress(progressoDoCheckpoint(checkpoint, true));
        break;
      }
    }
  }

  const resultado = progressoDoCheckpoint(checkpoint, interrompido);
  if (!resultado.restantes) {
    armazenamento.removeItem(CHAVE_CHECKPOINT_IMAGENS);
    onCheckpoint?.(null);
  }
  return resultado;
}
