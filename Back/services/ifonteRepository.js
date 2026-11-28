const { calcularPrecoComMargem, calcularMargem } = require('../utils/precoUtils');

function criarRepositorioIfonte({ Produto, Execucao }) {
  if (!Produto || !Execucao) throw new Error('Modelos de produto e execução são obrigatórios.');

  return {
    async listarCatalogo() {
      return Produto.find({ catalogoStatus: { $ne: 'rascunho' } }).lean();
    },

    async atualizarCustoVariante({ produtoId, varianteId, precoCusto, ifonteSync }) {
      if (!Number.isFinite(precoCusto) || precoCusto <= 0) throw new Error('Custo confirmado inválido.');
      const produtoAtual = await Produto.findOne({
        _id: produtoId,
        'variants._id': varianteId
      }).lean();
      const varianteAtual = produtoAtual?.variants?.find(variante => String(variante._id) === String(varianteId));
      if (!varianteAtual) throw new Error('Produto ou variante não existe mais no catálogo.');
      const custoAnterior = Number(varianteAtual.precoCusto);
      const margem = Number.isFinite(varianteAtual.margem)
        ? varianteAtual.margem
        : calcularMargem(varianteAtual.preco, custoAnterior > 0 ? custoAnterior : precoCusto);
      const preco = calcularPrecoComMargem(precoCusto, margem);
      const campos = {
        'variants.$[variant].precoCusto': precoCusto,
        'variants.$[variant].margem': margem,
        'variants.$[variant].preco': preco
      };
      for (const campo of ['status', 'lastAttemptAt', 'confirmedAt', 'sourceProductId', 'offerUrl', 'message']) {
        if (ifonteSync[campo] !== undefined) {
          campos[`variants.$[variant].ifonteSync.${campo}`] = ifonteSync[campo];
        }
      }

      const varianteAtualizada = { _id: varianteId, preco: varianteAtual.preco };
      const filtrosVariante = { 'variant._id': varianteId, 'variant.preco': varianteAtual.preco };
      if (varianteAtual.precoCusto !== undefined) {
        varianteAtualizada.precoCusto = varianteAtual.precoCusto;
        filtrosVariante['variant.precoCusto'] = varianteAtual.precoCusto;
      } else {
        filtrosVariante['variant.precoCusto'] = { $exists: false };
      }
      if (varianteAtual.margem !== undefined) {
        varianteAtualizada.margem = varianteAtual.margem;
        filtrosVariante['variant.margem'] = varianteAtual.margem;
      } else {
        filtrosVariante['variant.margem'] = { $exists: false };
      }
      const resultado = await Produto.updateOne(
        { _id: produtoId, variants: { $elemMatch: varianteAtualizada } },
        { $set: campos },
        { arrayFilters: [filtrosVariante] }
      );
      if (resultado.matchedCount !== 1) throw new Error('Produto ou variante mudou durante a atualização de custo.');
    },

    async atualizarCustoLegado({
      produtoId, precoAnterior, precoCusto, precoPersonalizadoAtual, precoVendaAtual, margemAtual, ifonteSync
    }) {
      if (!Number.isFinite(precoCusto) || precoCusto <= 0 ||
        !Number.isFinite(precoAnterior) || precoAnterior <= 0 ||
        !Number.isFinite(precoVendaAtual) || precoVendaAtual <= 0 ||
        (precoPersonalizadoAtual !== null && precoPersonalizadoAtual !== undefined &&
          (!Number.isFinite(precoPersonalizadoAtual) || precoPersonalizadoAtual <= 0))) {
        throw new Error('Custo confirmado ou preço legado inválido.');
      }

      const margem = Number.isFinite(margemAtual) ? margemAtual : calcularMargem(precoVendaAtual, precoAnterior);
      const campos = {
        preco: precoCusto,
        margem,
        precoPersonalizado: calcularPrecoComMargem(precoCusto, margem)
      };
      for (const campo of ['status', 'lastAttemptAt', 'confirmedAt', 'offerUrl', 'message']) {
        if (ifonteSync[campo] !== undefined) campos[`ifonteSync.${campo}`] = ifonteSync[campo];
      }

      const resultado = await Produto.updateOne({
        _id: produtoId,
        preco: precoAnterior,
        precoPersonalizado: precoPersonalizadoAtual ?? null,
        catalogoStatus: { $ne: 'rascunho' },
        $or: [{ variants: { $exists: false } }, { variants: { $size: 0 } }]
      }, { $set: campos });
      if (resultado.matchedCount !== 1) throw new Error('Produto legado mudou ou não existe mais no catálogo.');
    },

    async rascunhoExiste(sourceProductId) {
      return Boolean(await Produto.exists({ 'ifonteSync.sourceProductId': sourceProductId }));
    },

    async marcarVariantes({ produtoIds, ignorarVarianteIds = [], status, lastAttemptAt, sourceProductId, offerUrl, message }) {
      if (!Array.isArray(produtoIds) || !produtoIds.length) return;
      const campos = {
        'variants.$[variant].ifonteSync.status': status,
        'variants.$[variant].ifonteSync.lastAttemptAt': lastAttemptAt,
        'variants.$[variant].ifonteSync.sourceProductId': sourceProductId,
        'variants.$[variant].ifonteSync.offerUrl': offerUrl,
        'variants.$[variant].ifonteSync.message': message
      };
      if (status === 'not_found') campos['variants.$[variant].disponivel'] = false;
      const resultado = await Produto.updateMany(
        { _id: { $in: produtoIds } },
        { $set: campos },
        { arrayFilters: [{ 'variant._id': { $nin: ignorarVarianteIds } }] }
      );
      if (resultado.matchedCount !== produtoIds.length) {
        throw new Error('Um ou mais modelos desapareceram antes da atualização do estado iFonte.');
      }
    },

    async marcarLegados({ produtoIds, ignorarProdutoIds = [], status, lastAttemptAt, sourceProductId, offerUrl, message }) {
      if (!Array.isArray(produtoIds) || !produtoIds.length) return;
      const ignorados = new Set(ignorarProdutoIds.map(String));
      const ids = { $in: produtoIds };
      if (ignorados.size) ids.$nin = ignorarProdutoIds;
      const quantidadeEsperada = produtoIds.filter(id => !ignorados.has(String(id))).length;
      if (!quantidadeEsperada) return;
      const campos = {
        'ifonteSync.status': status,
        'ifonteSync.lastAttemptAt': lastAttemptAt,
        'ifonteSync.offerUrl': offerUrl,
        'ifonteSync.message': message
      };
      if (status === 'not_found') campos.disponivel = false;
      const resultado = await Produto.updateMany({
        _id: ids,
        $or: [{ variants: { $exists: false } }, { variants: { $size: 0 } }]
      }, { $set: campos });
      if (resultado.matchedCount !== quantidadeEsperada) {
        throw new Error('Um ou mais produtos legados mudaram antes da atualização do estado iFonte.');
      }
    },

    async criarRascunho(dados) {
      try {
        await Produto.create(dados);
        return true;
      } catch (erro) {
        const sourceProductId = dados.ifonteSync?.sourceProductId;
        const indiceDaFonte = erro.code === 11000 &&
          erro.keyPattern?.['ifonteSync.sourceProductId'] === 1 &&
          erro.keyValue?.['ifonteSync.sourceProductId'] === sourceProductId;
        if (indiceDaFonte || (erro.code === 11000 && await this.rascunhoExiste(sourceProductId))) return false;
        throw erro;
      }
    },

    async registrarExecucao(dados) {
      return Execucao.create(dados);
    },

    async listarExecucoes(limite) {
      return Execucao.find().sort({ startedAt: -1 }).limit(limite).lean();
    }
  };
}

module.exports = { criarRepositorioIfonte };
