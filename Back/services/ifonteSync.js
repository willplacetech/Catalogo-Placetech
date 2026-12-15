const crypto = require('crypto');
const { corresponderOfertaIfonte, identificarProduto } = require('../utils/variantes');
const { classificarMarca, validarImagemIfonte } = require('./ifontePublicCrawler');
const { margemPorRegra } = require('../utils/margemRegras');
const {
  normalizarSnapshot,
  consolidarCobertura,
  validarSnapshot
} = require('./ifonteSnapshot');

const MARCAS = ['Apple', 'Xiaomi', 'Garmin'];

function categoriaDaOferta(marca, nome, condicao) {
  if (/watch|garmin/i.test(`${marca} ${nome}`)) return 'Watch';
  return /cpo|seminovo|recondicionado/i.test(condicao || '') ? 'CPO' : 'Lacrado';
}

function criarRascunho(produto, ofertas, data) {
  const validas = ofertas.filter(oferta => Number.isFinite(Number(oferta.preco)) && Number(oferta.preco) > 0);
  if (!validas.length) return null;
  const imagem = validarImagemIfonte(produto.imagem) ? produto.imagem : '';

  const categoria = categoriaDaOferta(produto.marca, produto.nome, validas[0].condicao);
  const identidade = identificarProduto({
    nome: produto.nome,
    marca: produto.marca,
    categoria
  });
  const variants = validas.map(oferta => {
    const precoCusto = Number(oferta.preco);
    const margem = margemPorRegra({
      nome: produto.nome, categoria, condicao: oferta.condicao, custo: precoCusto
    }) ?? Number((precoCusto * 0.07 + 500).toFixed(2));
    const cor = oferta.cor || identidade.cor || 'Padrão';
    const capacidade = oferta.armazenamento || identidade.capacidade || 'Padrão';
    const chave = `${produto.sourceProductId}|${cor}|${capacidade}`;
    const sku = `IFONTE-${crypto.createHash('sha256').update(chave).digest('hex').slice(0, 20)}`;
    return {
      cor,
      capacidade,
      preco: Number((precoCusto + margem).toFixed(2)),
      precoCusto,
      margem,
      estoque: 0,
      sku,
      imagens: imagem ? [imagem] : [],
      disponivel: false,
      ifonteSync: {
        status: 'pending_review',
        lastAttemptAt: data,
        sourceProductId: produto.sourceProductId,
        offerUrl: urlProduto(produto.sourceProductId),
        message: 'Rascunho criado para revisão administrativa.'
      }
    };
  });
  const variantesUnicas = new Map(variants.map(variant => [`${variant.cor.toLowerCase()}|${variant.capacidade.toLowerCase()}`, variant]));
  const unicas = [...variantesUnicas.values()];
  if (!unicas.length) return null;
  const menorCusto = Math.min(...unicas.map(variant => variant.precoCusto));
  const menorPreco = Math.min(...unicas.map(variant => variant.preco));
  return {
    nome: identidade.nome || produto.nome,
    descricao: '',
    marca: produto.marca,
    categoria,
    imagem,
    preco: menorCusto,
    precoPersonalizado: menorPreco,
    disponivel: false,
    catalogoStatus: 'rascunho',
    ifonteSync: {
      status: 'pending_review',
      lastAttemptAt: data,
      sourceProductId: produto.sourceProductId,
      offerUrl: urlProduto(produto.sourceProductId),
      message: 'Rascunho criado para revisão administrativa.'
    },
    variants: unicas
  };
}

function urlProduto(id) {
  return `https://ifonte.com/#/lojista/produtos/${encodeURIComponent(id)}`;
}

function resumoPorMarca() {
  return MARCAS.map(brand => ({
    brand,
    status: 'complete',
    pages: 0,
    publicProducts: 0,
    processed: 0,
    existing: 0,
    new: 0,
    unchanged: 0,
    updated: 0,
    drafts: 0,
    ambiguous: 0,
    notFound: 0,
    coverage: null,
    falhas: []
  }));
}

function custoAtualDaCorrespondencia(produto, resultado) {
  if (resultado.legado) return Number(produto.preco);
  const variante = (produto.variants || []).find(item => String(item._id) === String(resultado.varianteId));
  return Number(variante?.precoCusto);
}

function validarSnapshotParcial(snapshot) {
  if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.products)) {
    throw new Error('Schema do snapshot parcial inválido.');
  }
  if (!snapshot.products.length) {
    throw new Error('A aplicação parcial exige ao menos um produto validado.');
  }
}

function validarIdsProdutos(snapshotProducts) {
  const ids = new Set();
  for (const produto of snapshotProducts) {
    if (ids.has(produto.sourceProductId)) {
      throw new Error(`ID público de produto duplicado: ${produto.sourceProductId}.`);
    }
    ids.add(produto.sourceProductId);
  }
}

function validarFalhasParciais(failures) {
  const codigosValidos = ['INVALID_PRODUCT', 'COVERAGE_INCOMPLETE', 'COLLECTION_FAILED', 'RESULT_LIMIT'];
  for (const failure of failures) {
    if (!failure || !MARCAS.includes(failure.brand) ||
        !codigosValidos.includes(failure.failureCode) ||
        typeof failure.message !== 'string' || !failure.message.trim() ||
        failure.message.length > 500 ||
        (failure.name !== undefined &&
          (typeof failure.name !== 'string' || failure.name.length > 200))) {
      throw new Error('A lista de falhas da aplicação parcial é inválida.');
    }
  }
}

function validarAplicacaoParcial(snapshot, failures) {
  validarSnapshotParcial(snapshot);
  validarIdsProdutos(snapshot.products);
  for (const produto of snapshot.products) {
    const erro = validarProdutoManualIfonte(produto);
    if (erro) throw new Error(`${erro} Produto: ${produto?.sourceProductId || 'sem ID'}.`);
  }
  validarFalhasParciais(failures);
}

function criarAplicadorSnapshot({ repository, clock = () => new Date() }) {
  if (!repository) throw new Error('Repositório é obrigatório.');
  return {
    async executar({
      snapshot,
      cobertura,
      dryRun = false,
      allowPartial = false,
      failures = []
    }) {
      if (typeof dryRun !== 'boolean') throw new Error('dryRun deve ser booleano.');
      if (typeof allowPartial !== 'boolean') throw new Error('allowPartial deve ser booleano.');
      if (Array.isArray(snapshot?.products)) {
        snapshot = {
          ...snapshot,
          products: snapshot.products.map(produto => produto && typeof produto === 'object'
            ? {
              ...produto,
              imagem: validarImagemIfonte(produto.imagem) ? produto.imagem : ''
            }
            : produto)
        };
      }
      if (allowPartial) validarAplicacaoParcial(snapshot, failures);
      else validarSnapshot(snapshot, cobertura);

      const inicio = clock();
      const catalogo = await repository.listarCatalogo();
      const marcas = resumoPorMarca();
      const resumoPorId = new Map(marcas.map(item => [item.brand, item]));
      if (allowPartial) {
        for (const failure of failures) {
          const resumo = resumoPorId.get(failure.brand);
          resumo.status = 'partial';
          resumo.falhas.push(failure.message);
        }
      }
      const produtosNovos = [];
      const escritas = [];
      const comparativo = [];
      const alvosPorVariante = new Map();
      const alvosDuplicados = new Set();
      const duplicidadesContabilizadas = new Set();
      const fontePorProduto = new Map();
      const produtosComFonteAmbigua = new Set();
      const conflitosDeFonteContabilizados = new Set();
      const fontesComProdutosAmbiguos = new Set();

      for (const produtoFonte of snapshot.products) {
        const resumo = resumoPorId.get(produtoFonte.marca);
        resumo.publicProducts++;
        resumo.processed++;
        const correspondencias = produtoFonte.ofertas
          .filter(oferta => Number.isFinite(oferta.preco) && oferta.preco > 0)
          .map(oferta => ({
            oferta,
            resultado: corresponderOfertaIfonte({
              ...oferta,
              nome: produtoFonte.nome,
              marca: produtoFonte.marca,
              preco: oferta.preco
            }, catalogo)
          }));
        const correspondenciasExatas = correspondencias
          .filter(item => item.resultado.status === 'matched');
        const produtosCandidatos = new Set(correspondencias.flatMap(item =>
          item.resultado.produtoIds || (item.resultado.produtoId ? [item.resultado.produtoId] : [])));
        let mapeamentoAmbiguo = produtosCandidatos.size > 1;
        if (mapeamentoAmbiguo) {
          fontesComProdutosAmbiguos.add(produtoFonte.sourceProductId);
          resumo.ambiguous++;
        }
        for (const produtoId of produtosCandidatos) {
          const fonteAnterior = fontePorProduto.get(produtoId);
          if (fonteAnterior && fonteAnterior.sourceProductId !== produtoFonte.sourceProductId) {
            mapeamentoAmbiguo = true;
            produtosComFonteAmbigua.add(produtoId);
            for (const fonte of [fonteAnterior, { sourceProductId: produtoFonte.sourceProductId, resumo }]) {
              const registro = `${produtoId}|${fonte.sourceProductId}`;
              if (!conflitosDeFonteContabilizados.has(registro)) {
                fonte.resumo.ambiguous++;
                conflitosDeFonteContabilizados.add(registro);
              }
            }
          } else if (!fonteAnterior) {
            fontePorProduto.set(produtoId, { sourceProductId: produtoFonte.sourceProductId, resumo });
          }
        }
        const porProduto = new Map();

        for (const item of correspondenciasExatas) {
          const produto = catalogo.find(candidato => String(candidato._id) === item.resultado.produtoId);
          if (!produto) continue;
          const custoAtual = custoAtualDaCorrespondencia(produto, item.resultado);
          const chave = `${item.resultado.produtoId}|${item.resultado.varianteId}`;
          const donoAnterior = alvosPorVariante.get(chave);
          if (donoAnterior && donoAnterior.sourceProductId !== produtoFonte.sourceProductId) {
            alvosDuplicados.add(chave);
            for (const dono of [donoAnterior, { sourceProductId: produtoFonte.sourceProductId, resumo }]) {
              const registro = `${chave}|${dono.sourceProductId}`;
              if (!duplicidadesContabilizadas.has(registro)) {
                dono.resumo.ambiguous++;
                duplicidadesContabilizadas.add(registro);
              }
            }
            continue;
          }
          if (!donoAnterior) {
            alvosPorVariante.set(chave, { sourceProductId: produtoFonte.sourceProductId, resumo });
          }
          if (Number(custoAtual) === Number(item.resultado.precoCusto)) continue;
          const alvo = {
            tipo: item.resultado.legado ? 'legado' : 'variante',
            chaveCorrespondencia: chave,
            ...(item.resultado.legado ? {
              precoAnterior: item.resultado.precoAnterior,
              precoPersonalizadoAtual: item.resultado.precoPersonalizadoAtual,
              precoVendaAtual: item.resultado.precoVendaAtual
            } : { varianteId: item.resultado.varianteId }),
            precoCusto: item.resultado.precoCusto,
            margemAtual: item.resultado.margemAtual
          };
          if (!porProduto.has(item.resultado.produtoId)) porProduto.set(item.resultado.produtoId, []);
          const alvos = porProduto.get(item.resultado.produtoId);
          const existente = alvos.find(alvoAtual => alvoAtual.tipo === alvo.tipo &&
            String(alvoAtual.varianteId || item.resultado.produtoId) === String(alvo.varianteId || item.resultado.produtoId));
          if (!existente) alvos.push(alvo);
          else if (item.resultado.precoCusto < existente.precoCusto) {
            existente.precoCusto = item.resultado.precoCusto;
          }
        }

        const modelosEncontrados = correspondencias.some(item => item.resultado.modeloEncontrado);
        const matchesNestaFonte = new Set(correspondenciasExatas.map(item => item.resultado.produtoId));
        for (const produtoId of matchesNestaFonte) {
          const alvoCustos = porProduto.get(produtoId) || [];
          if (!alvoCustos.length) continue;
          escritas.push({
            brand: resumo.brand,
            produtoId,
            sourceProductId: produtoFonte.sourceProductId,
            imagem: null,
            custosAtualizados: alvoCustos,
            lastAttemptAt: clock(),
            offerUrl: urlProduto(produtoFonte.sourceProductId)
          });
        }

        const correspondenciasAmbiguas = correspondencias.filter(item => item.resultado.status === 'ambiguous');
        if (correspondenciasAmbiguas.length) resumo.ambiguous += correspondenciasAmbiguas.length;
        const naoEncontradas = correspondencias.filter(item => item.resultado.status === 'not_found');
        if (naoEncontradas.length) resumo.notFound += naoEncontradas.length;

        const existentePorFonte = catalogo.find(produto =>
          produto.ifonteSync?.sourceProductId === produtoFonte.sourceProductId);
        const modelosUnicos = new Set(correspondencias
          .filter(item => item.resultado.modeloEncontrado)
          .flatMap(item => item.resultado.produtoIds || []));
        if (!matchesNestaFonte.size && !modelosEncontrados && !existentePorFonte) {
          const ofertas = produtoFonte.ofertas.map(oferta => ({
            ...oferta,
            preco: oferta.preco
          }));
          const draft = criarRascunho(produtoFonte, ofertas, clock());
          if (draft) produtosNovos.push({ resumo, draft, sourceProductId: produtoFonte.sourceProductId });
        }
        const produtoExistente = matchesNestaFonte.size > 0 || modelosUnicos.size > 0 || Boolean(existentePorFonte);
        if (produtoExistente) {
          resumo.existing++;
          const teveAlteracaoPlanejada = escritas.some(escrita =>
            escrita.sourceProductId === produtoFonte.sourceProductId);
          if (!teveAlteracaoPlanejada && !correspondenciasAmbiguas.length && !mapeamentoAmbiguo) {
            resumo.unchanged++;
          }
        }
      }

      for (const escrita of escritas) {
        if (produtosComFonteAmbigua.has(String(escrita.produtoId)) ||
            fontesComProdutosAmbiguos.has(escrita.sourceProductId)) continue;
        escrita.custosAtualizados = escrita.custosAtualizados
          .filter(custo => !alvosDuplicados.has(custo.chaveCorrespondencia))
          .map(({ chaveCorrespondencia, ...custo }) => custo);
        if (!escrita.custosAtualizados.length) continue;
        const produtoCatalogo = catalogo.find(produto => String(produto._id) === String(escrita.produtoId));
        const produtoFonte = snapshot.products.find(produto =>
          produto.sourceProductId === escrita.sourceProductId);
        for (const custo of escrita.custosAtualizados) {
          const variante = custo.tipo === 'variante'
            ? (produtoCatalogo?.variants || []).find(item => String(item._id) === String(custo.varianteId))
            : null;
          const custoAtual = custo.tipo === 'legado'
            ? custo.precoAnterior : Number(variante?.precoCusto);
          const precoVendaAtual = custo.tipo === 'legado'
            ? custo.precoVendaAtual : Number(variante?.preco);
const margemAtual = margemPorRegra({
  nome: produtoCatalogo?.nome || produtoFonte?.nome,
  categoria: produtoCatalogo?.categoria,
  custo: custo.precoCusto
}) ?? (() => {
  if (!Number.isFinite(custo.margemAtual)) {
    if (!Number.isFinite(precoVendaAtual)) return null;
    return precoVendaAtual - (custoAtual > 0 ? custoAtual : custo.precoCusto);
  }
  return custo.margemAtual;
})();
          comparativo.push({
            tipo: 'produto_existente',
            marca: escrita.brand,
            produto: produtoCatalogo?.nome || produtoFonte?.nome || '',
            produtoFonte: produtoFonte?.nome || '',
            sourceProductId: escrita.sourceProductId,
            produtoId: String(escrita.produtoId),
            variante: variante ? {
              cor: variante.cor || '',
              capacidade: variante.capacidade || ''
            } : null,
            custoAtual,
            custoProposto: custo.precoCusto,
            precoVendaAtual,
            precoVendaProposto: margemAtual === null
              ? null : Number((custo.precoCusto + margemAtual).toFixed(2)),
            imagemAtual: null,
            imagemProposta: null
          });
        }
        if (!dryRun) {
          await repository.atualizarProdutoParaRascunho(escrita);
        }
        const resumo = resumoPorId.get(escrita.brand);
        resumo.updated += escrita.custosAtualizados.length;
        resumo.drafts++;
      }

      for (const item of produtosNovos) {
        const jaExiste = repository.rascunhoExiste
          ? await repository.rascunhoExiste(item.sourceProductId)
          : false;
        if (jaExiste) continue;
        const criado = dryRun ? true : await repository.criarRascunho(item.draft);
        if (criado !== false) {
          item.resumo.drafts++;
          item.resumo.new++;
          for (const variante of item.draft.variants) {
            comparativo.push({
              tipo: 'novo_rascunho',
              marca: item.draft.marca,
              produto: item.draft.nome,
              produtoFonte: item.draft.nome,
              sourceProductId: item.sourceProductId,
              produtoId: null,
              variante: {
                cor: variante.cor,
                capacidade: variante.capacidade
              },
              custoAtual: null,
              custoProposto: variante.precoCusto,
              precoVendaAtual: null,
              precoVendaProposto: variante.preco,
              imagemAtual: null,
              imagemProposta: item.draft.imagem
            });
          }
        }
      }

      const execucao = {
        mode: dryRun ? 'dry_run' : 'apply',
        status: allowPartial ? 'partial' : dryRun ? 'dry_run' : 'completed',
        startedAt: inicio,
        completedAt: clock(),
        brands: marcas,
        totals: marcas.reduce((totais, marca) => {
          for (const campo of ['publicProducts', 'processed', 'existing', 'new', 'unchanged', 'updated', 'drafts', 'ambiguous', 'notFound']) {
            totais[campo] += marca[campo];
          }
          return totais;
        }, { publicProducts: 0, processed: 0, existing: 0, new: 0, unchanged: 0, updated: 0, drafts: 0, ambiguous: 0, notFound: 0 }),
        falhas: allowPartial ? failures.map(failure => ({
          marca: failure.brand,
          failureCode: failure.failureCode,
          mensagem: failure.message
        })) : []
      };
      if (repository.registrarExecucao) await repository.registrarExecucao(execucao);
      return { ...execucao, comparativo };
    }
  };
}

function validarProdutoManualIfonte(produto) {
  if (!produto || typeof produto !== 'object' || Array.isArray(produto)) return 'Produto inválido.';
  if (typeof produto.sourceProductId !== 'string' || !produto.sourceProductId.trim() ||
      produto.sourceProductId !== produto.sourceProductId.trim()) return 'ID público ausente ou não normalizado.';
  if (typeof produto.nome !== 'string' || !produto.nome.trim() ||
      produto.nome !== produto.nome.trim() ||
      !MARCAS.includes(produto.marca) || classificarMarca(produto.nome) !== produto.marca) {
    return 'Identidade ou marca do produto inválida.';
  }
  if (!Number.isFinite(Number(produto.precoMinimo)) || Number(produto.precoMinimo) <= 0) {
    return 'Preço mínimo inválido.';
  }
  if (!Array.isArray(produto.ofertas) || produto.ofertas.length === 0) return 'Ofertas públicas inválidas.';
  const identidadesDasOfertas = new Set();
  for (const oferta of produto.ofertas) {
    if (!oferta || typeof oferta.condicao !== 'string' || !oferta.condicao.trim() ||
        !Number.isFinite(Number(oferta.preco)) || Number(oferta.preco) <= 0 ||
        typeof oferta.cor !== 'string' || typeof oferta.armazenamento !== 'string' ||
        (oferta.sourceOfferId !== undefined &&
          (typeof oferta.sourceOfferId !== 'string' || !oferta.sourceOfferId.trim() ||
            oferta.sourceOfferId !== oferta.sourceOfferId.trim()))) {
      return 'Ofertas públicas inválidas.';
    }
    const identity = oferta.sourceOfferId
      ? `id:${oferta.sourceOfferId}`
      : `attributes:${JSON.stringify([oferta.condicao, oferta.cor, oferta.armazenamento])}`;
    if (identidadesDasOfertas.has(identity)) return 'Oferta pública duplicada.';
    identidadesDasOfertas.add(identity);
  }
  return null;
}

function validarEscopoManualIfonte(scope, products) {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope) ||
      typeof scope.query !== 'string' || !scope.query.trim() ||
      typeof scope.category !== 'string' || !scope.category.trim() ||
      typeof scope.condition !== 'string' || !scope.condition.trim() ||
      scope.resultLimit !== 20 || !Number.isInteger(scope.observedResults) ||
      scope.observedResults < 0 || scope.observedResults >= scope.resultLimit ||
      !Array.isArray(products) || products.length !== scope.observedResults) {
    return 'Escopo manual incompleto ou potencialmente truncado.';
  }
  return null;
}

async function classificarProdutosManuais(repository, catalogo, products) {
  const quantidadesPorId = new Map();
  for (const produto of products) {
    const id = typeof produto?.sourceProductId === 'string' ? produto.sourceProductId.trim() : '';
    if (id) quantidadesPorId.set(id, (quantidadesPorId.get(id) || 0) + 1);
  }

  const candidates = [];
  for (const produto of products) {
    const id = typeof produto?.sourceProductId === 'string' ? produto.sourceProductId.trim() : '';
    let reason = validarProdutoManualIfonte(produto);
    if (!reason && quantidadesPorId.get(id) > 1) reason = 'ID público duplicado no escopo.';
    if (reason) {
      candidates.push({ sourceProductId: id || null, name: produto?.nome || null, status: 'invalid', reason });
      continue;
    }

    const trackedInCatalog = catalogo.some(item => item.ifonteSync?.sourceProductId === id);
    const trackedInRepository = repository.rascunhoExiste
      ? await repository.rascunhoExiste(id)
      : trackedInCatalog;
    if (trackedInCatalog || trackedInRepository) {
      candidates.push({ sourceProductId: id, name: produto.nome, status: 'already_tracked' });
      continue;
    }

    const matches = produto.ofertas.map(oferta => corresponderOfertaIfonte({
      ...oferta,
      nome: produto.nome,
      marca: produto.marca
    }, catalogo));
    const ambiguous = matches.find(match => match.status === 'ambiguous');
    if (ambiguous) {
      candidates.push({ sourceProductId: id, name: produto.nome, status: 'ambiguous', reason: ambiguous.motivo });
    } else if (matches.some(match => match.modeloEncontrado)) {
      candidates.push({ sourceProductId: id, name: produto.nome, status: 'catalog_match' });
    } else {
      candidates.push({ sourceProductId: id, name: produto.nome, status: 'missing' });
    }
  }
  return candidates;
}

function totaisCandidatosManuais(candidates) {
  return candidates.reduce((totals, candidate) => {
    totals[candidate.status] = (totals[candidate.status] || 0) + 1;
    if (candidate.created) totals.created = (totals.created || 0) + 1;
    return totals;
  }, {});
}

function criarAplicadorManualIfonte({ repository, clock = () => new Date() }) {
  if (!repository || typeof repository.listarCatalogo !== 'function' ||
      typeof repository.criarRascunho !== 'function') {
    throw new Error('Repositório manual incompleto.');
  }

  async function analisar(scope, products) {
    const scopeError = validarEscopoManualIfonte(scope, products);
    if (scopeError) {
      const lista = Array.isArray(products) ? products : [];
      return {
        scope,
        candidates: lista.map(produto => ({
          sourceProductId: produto?.sourceProductId || null,
          name: produto?.nome || null,
          status: 'invalid',
          reason: scopeError
        })),
        totals: { invalid: lista.length },
        blocked: true
      };
    }
    const catalogo = await repository.listarCatalogo();
    const candidates = await classificarProdutosManuais(repository, catalogo, products);
    const blocked = candidates.some(candidate =>
      candidate.status === 'invalid' || candidate.status === 'ambiguous');
    return { scope, candidates, totals: totaisCandidatosManuais(candidates), blocked };
  }

  return {
    async preview({ scope, products } = {}) {
      const resultado = await analisar(scope, products);
      return {
        scope: resultado.scope,
        candidates: resultado.candidates,
        totals: resultado.totals,
        ...(resultado.blocked ? { status: 'blocked' } : {})
      };
    },

    async sync({ scope, products } = {}) {
      const resultado = await analisar(scope, products);
      if (resultado.blocked) {
        return {
          status: 'blocked',
          scope: resultado.scope,
          candidates: resultado.candidates,
          totals: resultado.totals
        };
      }

      for (let index = 0; index < resultado.candidates.length; index++) {
        const candidate = resultado.candidates[index];
        if (candidate.status !== 'missing') continue;

        const catalogoAtual = await repository.listarCatalogo();
        const reavaliado = await classificarProdutosManuais(
          repository,
          catalogoAtual,
          [products[index]]
        );
        if (reavaliado[0].status !== 'missing') {
          resultado.candidates[index] = reavaliado[0];
          if (['invalid', 'ambiguous'].includes(reavaliado[0].status)) {
            return {
              status: index === 0 ? 'blocked' : 'partial',
              scope: resultado.scope,
              candidates: resultado.candidates,
              totals: totaisCandidatosManuais(resultado.candidates)
            };
          }
          continue;
        }

        const draft = criarRascunho(products[index], products[index].ofertas, clock());
        if (!draft) {
          resultado.candidates[index] = {
            ...candidate,
            status: 'invalid',
            reason: 'Não foi possível gerar um rascunho válido.'
          };
          return {
            status: index === 0 ? 'blocked' : 'partial',
            scope: resultado.scope,
            candidates: resultado.candidates,
            totals: totaisCandidatosManuais(resultado.candidates)
          };
        }
        const created = await repository.criarRascunho(draft);
        resultado.candidates[index] = {
          ...candidate,
          ...(created === false ? { status: 'already_tracked' } : { created: true })
        };
      }

      return {
        status: 'completed',
        scope: resultado.scope,
        candidates: resultado.candidates,
        totals: totaisCandidatosManuais(resultado.candidates)
      };
    }
  };
}

function criarSincronizador({ crawler, repository, clock = () => new Date() }) {
  if (!crawler || !repository) throw new Error('Coletor e repositório são obrigatórios.');

  return {
    async executar({ dryRun = true, maxProducts = Infinity, allowPartial = false } = {}) {
      if (typeof dryRun !== 'boolean') throw new Error('dryRun deve ser booleano.');
      if (typeof allowPartial !== 'boolean') throw new Error('allowPartial deve ser booleano.');
      if (maxProducts !== Infinity && (!Number.isInteger(maxProducts) || maxProducts < 1)) {
        throw new Error('maxProducts inválido.');
      }
      const inicio = clock();
      const resultadosPorMarca = {};
      const produtosColetados = [];
      const falhasParciais = [];
      const execucao = {
        mode: dryRun ? 'dry_run' : 'apply',
        status: 'partial',
        startedAt: inicio,
        completedAt: null,
        brands: resumoPorMarca(),
        falhas: []
      };
      const resumos = new Map(execucao.brands.map(item => [item.brand, item]));
      let erroColeta = null;
      let limitarColeta = false;

      for (const marca of MARCAS) {
        const resumo = resumos.get(marca);
        if (erroColeta?.status === 429) {
          resumo.status = 'failed';
          resumo.falhas.push('Coleta interrompida após resposta HTTP 429 da iFonte.');
          continue;
        }
        try {
          const lista = await crawler.listarMarca(marca);
          resumo.pages = Number(lista?.paginas) || 0;
          resumo.publicProducts = Array.isArray(lista?.produtos) ? lista.produtos.length : 0;
          resumo.coverage = lista?.cobertura || null;
          if (lista?.completa !== true || !Array.isArray(lista.produtos)) {
            const falhasParciaisPermitidas =
              ['INVALID_PRODUCT', 'COVERAGE_INCOMPLETE', 'COLLECTION_FAILED', 'RESULT_LIMIT'];
            const falhasValidas = allowPartial &&
              Array.isArray(lista?.falhas) && lista.falhas.length > 0 &&
              lista.falhas.every(falha => falha?.brand === marca &&
                falhasParciaisPermitidas.includes(falha.failureCode) &&
                typeof falha.message === 'string' && falha.message.trim()) &&
              falhasParciaisPermitidas.includes(lista.failureCode) &&
              lista.falhas.some(falha => falha.failureCode === lista.failureCode);
            if (!falhasValidas) {
              const erro = new Error(lista?.erro || 'Paginação ou cobertura da marca não pôde ser confirmada.');
              erro.failureCode = lista?.failureCode;
              throw erro;
            }
            resumo.status = 'partial';
            for (const falha of lista.falhas) {
              resumo.falhas.push(falha.message);
              falhasParciais.push(falha);
            }
          } else {
            resultadosPorMarca[marca] = lista;
          }
          const limiteDisponivel = maxProducts === Infinity
            ? lista.produtos.length
            : Math.min(lista.produtos.length, maxProducts - produtosColetados.length);
          if (limiteDisponivel < lista.produtos.length) limitarColeta = true;
          for (const produtoFonte of lista.produtos.slice(0, Math.max(limiteDisponivel, 0))) {
            resumo.processed++;
            let detalhe;
            try {
              detalhe = await crawler.detalharProduto(produtoFonte);
              if (!detalhe?.completa || !detalhe.encontrado || !Array.isArray(detalhe.ofertas) ||
                  (detalhe.produto?.sourceProductId &&
                    detalhe.produto.sourceProductId !== produtoFonte.sourceProductId)) {
                throw new Error(`${produtoFonte.nome}: busca individual não confirmada.`);
              }
            } catch (erro) {
              if (allowPartial && erro?.failureCode === 'INVALID_PRODUCT') {
                const falha = {
                  brand: marca,
                  name: produtoFonte.nome,
                  failureCode: 'INVALID_PRODUCT',
                  message: erro.message
                };
                resumo.status = 'partial';
                resumo.falhas.push(falha.message);
                falhasParciais.push(falha);
                continue;
              }
              throw erro;
            }
            const imagemFonte = detalhe.produto?.imagem ?? produtoFonte.imagem;
            const imagemValida = validarImagemIfonte(imagemFonte);
            produtosColetados.push({
              ...produtoFonte,
              ...detalhe.produto,
              sourceProductId: produtoFonte.sourceProductId,
              imagem: imagemValida ? imagemFonte : '',
              ...(detalhe.produto?.avisoImagem || !imagemValida ? {
                avisoImagem: detalhe.produto?.avisoImagem ||
                  'Imagem pública inválida ou ausente; produto seguirá sem imagem para revisão.'
              } : {}),
              ofertas: detalhe.ofertas
            });
          }
        } catch (erro) {
          erroColeta = erro;
          resumo.status = 'failed';
          resumo.falhas.push(erro.message);
          const failureCode = erro.failureCode ||
            (erro.status === 429 ? 'RATE_LIMITED' : 'COLLECTION_FAILED');
          execucao.falhas.push({ marca, failureCode, mensagem: erro.message });
          if (erro.status !== 429) {
            for (const marcaPendente of MARCAS.slice(MARCAS.indexOf(marca) + 1)) {
              resumos.get(marcaPendente).status = 'failed';
              resumos.get(marcaPendente).falhas.push('Execução bloqueada por coleta incompleta.');
            }
            break;
          }
        }
      }

      if (!erroColeta && limitarColeta) {
        erroColeta = new Error('A execução foi limitada; a cobertura completa não foi concluída.');
      }
      let cobertura;
      let snapshot;
      if (!erroColeta) {
        try {
          snapshot = normalizarSnapshot(produtosColetados);
          if (falhasParciais.length) {
            validarAplicacaoParcial(snapshot, falhasParciais);
          } else {
            cobertura = consolidarCobertura(resultadosPorMarca);
            validarSnapshot(snapshot, cobertura);
          }
        } catch (erro) {
          erroColeta = erro;
        }
      }

      if (erroColeta) {
        const failureCode = erroColeta.failureCode ||
          (erroColeta.status === 429 ? 'RATE_LIMITED' : 'COLLECTION_FAILED');
        execucao.failureCode = failureCode;
        if (!execucao.falhas.some(falha => falha.mensagem === erroColeta.message)) {
          execucao.falhas.push({
            marca: null,
            failureCode,
            mensagem: erroColeta.message
          });
        }
        for (const resumo of execucao.brands) {
          if (resumo.status === 'complete') resumo.status = erroColeta.status === 429 ? 'failed' : 'partial';
        }
        execucao.status = 'partial';
      } else {
        try {
          const avisosImagem = produtosColetados
            .filter(produto => produto.avisoImagem)
            .map(produto => ({
              sourceProductId: produto.sourceProductId,
              nome: produto.nome,
              marca: produto.marca,
              mensagem: produto.avisoImagem
            }));
          const aplicado = await criarAplicadorSnapshot({ repository, clock }).executar({
            snapshot,
            cobertura,
            dryRun,
            allowPartial: falhasParciais.length > 0,
            failures: falhasParciais
          });
          execucao.status = aplicado.status;
          execucao.brands = aplicado.brands.map((marca, index) => ({
            ...marca,
            status: resumos.get(marca.brand)?.status === 'partial' ? 'partial' : marca.status,
            pages: resumos.get(marca.brand)?.pages || 0,
            publicProducts: resumos.get(marca.brand)?.publicProducts || 0,
            processed: resumos.get(marca.brand)?.processed || 0,
            coverage: resultadosPorMarca[marca.brand]?.cobertura || resumos.get(marca.brand)?.coverage || null,
            falhas: resumos.get(marca.brand)?.falhas || []
          }));
          execucao.completedAt = aplicado.completedAt;
          execucao.falhas = aplicado.falhas;
          execucao.comparativo = aplicado.comparativo;
          execucao.avisosImagem = avisosImagem;
          const avisosPorFonte = new Map(avisosImagem.map(aviso => [aviso.sourceProductId, aviso.mensagem]));
          for (const candidato of execucao.comparativo) {
            const aviso = avisosPorFonte.get(candidato.sourceProductId);
            if (aviso) candidato.avisoImagem = aviso;
          }
          return execucao;
        } catch (erro) {
          execucao.status = 'partial';
          execucao.falhas.push({ marca: null, mensagem: erro.message });
        }
      }
      execucao.completedAt = clock();
      if (repository.registrarExecucao) await repository.registrarExecucao(execucao);
      return execucao;
    }
  };
}

module.exports = {
  MARCAS,
  criarSincronizador,
  criarAplicadorSnapshot,
  criarAplicadorManualIfonte,
  criarRascunho
};
