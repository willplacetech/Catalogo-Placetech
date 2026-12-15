const { calcularPrecoComMargem, calcularMargem } = require('../utils/precoUtils');
const { margemPorRegra } = require('../utils/margemRegras');

function criarRepositorioIfonte({ Produto, Execucao }) {
  if (!Produto || !Execucao) throw new Error('Modelos de produto e execução são obrigatórios.');

  return {
    async listarCatalogo() {
      return Produto.find({}).lean();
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
      const margem = margemPorRegra({
        nome: produtoAtual.nome, categoria: produtoAtual.categoria, custo: precoCusto
      }) ?? (Number.isFinite(varianteAtual.margem)
        ? varianteAtual.margem
        : calcularMargem(varianteAtual.preco, custoAnterior > 0 ? custoAnterior : precoCusto));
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

      const produtoAtual = await Produto.findOne({ _id: produtoId }).lean();
      const margem = margemPorRegra({
        nome: produtoAtual?.nome, categoria: produtoAtual?.categoria, custo: precoCusto
      }) ?? (Number.isFinite(margemAtual) ? margemAtual : calcularMargem(precoVendaAtual, precoAnterior));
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

    async atualizarProdutoParaRascunho({
      produtoId,
      sourceProductId,
      imagem,
      custosAtualizados = [],
      lastAttemptAt,
      offerUrl
    }) {
      if (!produtoId || !sourceProductId || !Array.isArray(custosAtualizados) ||
          !(lastAttemptAt instanceof Date) || !Number.isFinite(lastAttemptAt.getTime()) ||
          typeof offerUrl !== 'string' || !offerUrl) {
        throw new Error('Dados insuficientes para atualizar produto como rascunho.');
      }

      const atual = await Produto.findOne({ _id: produtoId }).lean();
      if (!atual) throw new Error('Produto não existe mais no catálogo.');
      const filtro = { _id: produtoId };
      if (Number.isInteger(atual.__v)) filtro.__v = atual.__v;
      const campos = {
        disponivel: false,
        catalogoStatus: 'rascunho',
        'ifonteSync.status': 'pending_review',
        'ifonteSync.lastAttemptAt': lastAttemptAt,
        'ifonteSync.sourceProductId': sourceProductId,
        'ifonteSync.offerUrl': offerUrl,
        'ifonteSync.message': 'Alterações aguardam revisão administrativa.',
        'variants.$[all].disponivel': false
      };
      const arrayFilters = [{ 'all._id': { $exists: true } }];
      if (typeof imagem === 'string' && imagem && imagem !== atual.imagem) {
        filtro.imagem = atual.imagem;
        campos.imagem = imagem;
      }

      for (let index = 0; index < custosAtualizados.length; index++) {
        const custo = custosAtualizados[index];
        if (!custo || !Number.isFinite(custo.precoCusto) || custo.precoCusto <= 0) {
          throw new Error('Custo confirmado inválido para rascunho.');
        }
        const identificador = `confirmado${index}`;
        if (custo.tipo === 'variante') {
          const variante = (atual.variants || []).find(item => String(item._id) === String(custo.varianteId));
          if (!variante) throw new Error('Produto ou variante não existe mais no catálogo.');
          const margem = margemPorRegra({
            nome: atual.nome, categoria: atual.categoria, custo: custo.precoCusto
          }) ?? (Number.isFinite(custo.margemAtual) ? custo.margemAtual
            : Number.isFinite(variante.margem) ? variante.margem
              : calcularMargem(variante.preco, Number(variante.precoCusto) > 0 ? variante.precoCusto : custo.precoCusto));
          const filtroVariante = { [`${identificador}._id`]: variante._id };
          for (const campo of ['preco', 'precoCusto', 'margem']) {
            if (variante[campo] === undefined) filtroVariante[`${identificador}.${campo}`] = { $exists: false };
            else filtroVariante[`${identificador}.${campo}`] = variante[campo];
          }
          arrayFilters.push(filtroVariante);
          campos[`variants.$[${identificador}].precoCusto`] = custo.precoCusto;
          campos[`variants.$[${identificador}].margem`] = margem;
          campos[`variants.$[${identificador}].preco`] = calcularPrecoComMargem(custo.precoCusto, margem);
          for (const [campo, valor] of Object.entries({
            status: 'pending_review',
            lastAttemptAt,
            sourceProductId,
            offerUrl,
            message: 'Alterações aguardam revisão administrativa.'
          })) {
            campos[`variants.$[${identificador}].ifonteSync.${campo}`] = valor;
          }
        } else if (custo.tipo === 'legado') {
          if ((atual.variants || []).length ||
              Number(custo.precoAnterior) !== Number(atual.preco) ||
              (custo.precoPersonalizadoAtual ?? null) !== (atual.precoPersonalizado ?? null)) {
            throw new Error('Produto legado mudou ou não existe mais no catálogo.');
          }
          const margem = margemPorRegra({
            nome: atual.nome, categoria: atual.categoria, custo: custo.precoCusto
          }) ?? (Number.isFinite(custo.margemAtual) ? custo.margemAtual
            : calcularMargem(custo.precoVendaAtual, custo.precoAnterior));
          filtro.preco = atual.preco;
          filtro.precoPersonalizado = atual.precoPersonalizado ?? null;
          filtro.$or = [{ variants: { $exists: false } }, { variants: { $size: 0 } }];
          campos.preco = custo.precoCusto;
          campos.margem = margem;
          campos.precoPersonalizado = calcularPrecoComMargem(custo.precoCusto, margem);
        } else {
          throw new Error('Tipo de custo confirmado inválido.');
        }
      }

      const atualizacao = { $set: campos };
      if (Number.isInteger(atual.__v)) atualizacao.$inc = { __v: 1 };
      const resultado = await Produto.updateOne(filtro, atualizacao, { arrayFilters });
      if (resultado.matchedCount !== 1) {
        throw new Error('Produto mudou durante a atualização para rascunho.');
      }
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
