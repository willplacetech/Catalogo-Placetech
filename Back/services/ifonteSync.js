const crypto = require('crypto');
const { corresponderOfertaIfonte, identificarProduto } = require('../utils/variantes');
const { classificarMarca, validarImagemIfonte } = require('./ifontePublicCrawler');

const MARCAS = ['Apple', 'Xiaomi', 'Garmin'];

function categoriaDaOferta(marca, nome, condicao) {
  if (/watch|garmin/i.test(`${marca} ${nome}`)) return 'Watch';
  return /cpo|seminovo|recondicionado/i.test(condicao || '') ? 'CPO' : 'Lacrado';
}

function criarRascunho(produto, ofertas, data) {
  if (!validarImagemIfonte(produto.imagem)) return null;
  const validas = ofertas.filter(oferta => Number.isFinite(Number(oferta.preco)) && Number(oferta.preco) > 0);
  if (!validas.length) return null;

  const categoria = categoriaDaOferta(produto.marca, produto.nome, validas[0].condicao);
  const identidade = identificarProduto({
    nome: produto.nome,
    marca: produto.marca,
    categoria
  });
  const variants = validas.map(oferta => {
    const precoCusto = Number(oferta.preco);
    const margem = Number((precoCusto * 0.07 + 500).toFixed(2));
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
      imagens: [produto.imagem],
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
    imagem: produto.imagem,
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

function criarSincronizador({ crawler, repository, clock = () => new Date() }) {
  if (!crawler || !repository) throw new Error('Coletor e repositório são obrigatórios.');

  return {
    async executar({ dryRun = true, maxProducts = Infinity } = {}) {
      if (typeof dryRun !== 'boolean') throw new Error('dryRun deve ser booleano.');
      if (maxProducts !== Infinity && (!Number.isInteger(maxProducts) || maxProducts < 1)) {
        throw new Error('maxProducts inválido.');
      }
      const inicio = clock();
      const catalogo = await repository.listarCatalogo();
      const variantesProcessadas = new Set();
      let interromperColeta = false;
      const execucao = {
        mode: dryRun ? 'dry_run' : 'apply',
        status: 'running',
        startedAt: inicio,
        completedAt: null,
        brands: [],
        falhas: []
      };

      for (const marca of MARCAS) {
        const resumo = {
          brand: marca,
          status: 'partial',
          pages: 0,
          publicProducts: 0,
          processed: 0,
          updated: 0,
          drafts: 0,
          ambiguous: 0,
          notFound: 0,
          coverage: null,
          falhas: []
        };
        execucao.brands.push(resumo);

        if (interromperColeta) {
          resumo.status = 'failed';
          resumo.falhas.push('Coleta interrompida após resposta HTTP 429 da iFonte.');
          execucao.falhas.push(...resumo.falhas.map(mensagem => ({ marca, mensagem })));
          continue;
        }

        try {
          const lista = await crawler.listarMarca(marca);
          resumo.pages = Number(lista.paginas) || 0;
          resumo.publicProducts = Array.isArray(lista.produtos) ? lista.produtos.length : 0;
          resumo.coverage = lista.cobertura || null;
          const coberturaVerificada = lista.cobertura?.consultaMarcaCompleta === true &&
            lista.cobertura?.catalogoPublicoCompleto === true &&
            Number.isInteger(lista.cobertura?.resultadosBuscaMarca) &&
            Number.isInteger(lista.cobertura?.resultadosPublicosDaMarca) &&
            lista.cobertura?.resultadosBuscaMarca === lista.cobertura?.resultadosPublicosDaMarca &&
            lista.cobertura?.itensForaDaBuscaMarca === 0 &&
            lista.cobertura?.itensDaBuscaForaDoCatalogo === 0;
          if (!lista.completa || !coberturaVerificada) {
            resumo.falhas.push(lista.erro || 'Paginação ou cobertura da marca não pôde ser confirmada.');
            execucao.falhas.push(...resumo.falhas.map(mensagem => ({ marca, mensagem })));
            continue;
          }

          resumo.status = 'complete';
          const limite = Math.min(resumo.publicProducts, maxProducts);
          for (const produtoFonte of lista.produtos.slice(0, limite)) {
            resumo.processed++;
            let detalhe;
            try {
              detalhe = await crawler.detalharProduto(produtoFonte);
            } catch (erro) {
              if (erro.status === 429) throw erro;
              resumo.falhas.push(`${produtoFonte.nome}: ${erro.message}`);
              continue;
            }
            if (!detalhe?.completa || !detalhe.encontrado || !Array.isArray(detalhe.ofertas)) {
              resumo.falhas.push(`${produtoFonte.nome}: busca individual não confirmada.`);
              continue;
            }

            const correspondencias = detalhe.ofertas.map(oferta => ({
              oferta,
              resultado: corresponderOfertaIfonte({
                ...oferta,
                nome: detalhe.produto?.nome || produtoFonte.nome,
                marca,
                preco: oferta.preco
              }, catalogo)
            }));
            const confirmadas = correspondencias.filter(item => item.resultado.status === 'matched');
            const alvos = new Map();
            const variantesConfirmadas = confirmadas.map(item => item.resultado.varianteId);
            for (const item of confirmadas) {
              const chave = `${item.resultado.produtoId}|${item.resultado.varianteId}`;
              const anterior = alvos.get(chave);
              if (!anterior || item.resultado.precoCusto < anterior.resultado.precoCusto) alvos.set(chave, item);
            }

            if (alvos.size) {
              const quando = clock();
              for (const [chave, item] of alvos) {
                if (variantesProcessadas.has(chave)) {
                  resumo.ambiguous++;
                  resumo.falhas.push(`${produtoFonte.nome}: variante encontrada mais de uma vez na coleta.`);
                  continue;
                }
                variantesProcessadas.add(chave);
                const dados = {
                  produtoId: item.resultado.produtoId,
                  varianteId: item.resultado.varianteId,
                  precoCusto: item.resultado.precoCusto,
                  margemAtual: item.resultado.margemAtual,
                  ifonteSync: {
                    status: 'updated',
                    lastAttemptAt: quando,
                    confirmedAt: quando,
                    sourceProductId: produtoFonte.sourceProductId,
                    offerUrl: urlProduto(produtoFonte.sourceProductId),
                    message: ''
                  }
                };
                if (item.resultado.legado) {
                  Object.assign(dados, {
                    legado: true,
                    precoAnterior: item.resultado.precoAnterior,
                    precoPersonalizadoAtual: item.resultado.precoPersonalizadoAtual,
                    precoVendaAtual: item.resultado.precoVendaAtual
                  });
                }
                if (!dryRun) {
                  if (item.resultado.legado) await repository.atualizarCustoLegado(dados);
                  else await repository.atualizarCustoVariante(dados);
                }
                resumo.updated++;
              }
              for (const item of correspondencias.filter(item => item.resultado.modeloEncontrado && item.resultado.status !== 'matched')) {
                if (!dryRun && repository.marcarVariantes) {
                  await repository.marcarVariantes({
                    produtoIds: item.resultado.produtoVarianteIds || item.resultado.produtoIds,
                    ignorarVarianteIds: variantesConfirmadas,
                    status: item.resultado.status === 'not_found' ? 'not_found' : 'ambiguous',
                    lastAttemptAt: quando,
                    sourceProductId: produtoFonte.sourceProductId,
                    offerUrl: urlProduto(produtoFonte.sourceProductId),
                    message: item.resultado.motivo
                  });
                }
                if (!dryRun && repository.marcarLegados && item.resultado.produtoLegadoIds?.length) {
                  await repository.marcarLegados({
                    produtoIds: item.resultado.produtoLegadoIds,
                    ignorarProdutoIds: variantesConfirmadas,
                    status: item.resultado.status === 'not_found' ? 'not_found' : 'ambiguous',
                    lastAttemptAt: quando,
                    sourceProductId: produtoFonte.sourceProductId,
                    offerUrl: urlProduto(produtoFonte.sourceProductId),
                    message: item.resultado.motivo
                  });
                }
                if (item.resultado.status === 'not_found') resumo.notFound++;
                else resumo.ambiguous++;
              }
              continue;
            }

            for (const item of correspondencias.filter(item => item.resultado.modeloEncontrado)) {
              if (!dryRun && repository.marcarVariantes) {
                await repository.marcarVariantes({
                  produtoIds: item.resultado.produtoVarianteIds || item.resultado.produtoIds,
                  ignorarVarianteIds: [],
                  status: item.resultado.status === 'not_found' ? 'not_found' : 'ambiguous',
                  lastAttemptAt: clock(),
                  sourceProductId: produtoFonte.sourceProductId,
                  offerUrl: urlProduto(produtoFonte.sourceProductId),
                  message: item.resultado.motivo
                });
              }
              if (!dryRun && repository.marcarLegados && item.resultado.produtoLegadoIds?.length) {
                await repository.marcarLegados({
                  produtoIds: item.resultado.produtoLegadoIds,
                  status: item.resultado.status === 'not_found' ? 'not_found' : 'ambiguous',
                  lastAttemptAt: clock(),
                  sourceProductId: produtoFonte.sourceProductId,
                  offerUrl: urlProduto(produtoFonte.sourceProductId),
                  message: item.resultado.motivo
                });
              }
            }
            const modeloInexistente = correspondencias.length > 0 && correspondencias.every(item =>
              item.resultado.status === 'not_found' && item.resultado.modeloEncontrado === false);
            if (modeloInexistente) {
              const quando = clock();
              const rascunho = criarRascunho(produtoFonte, detalhe.ofertas, quando);
              const jaExiste = repository.rascunhoExiste
                ? await repository.rascunhoExiste(produtoFonte.sourceProductId)
                : false;
              if (rascunho && !jaExiste) {
                const criado = dryRun ? true : await repository.criarRascunho(rascunho);
                if (criado !== false) {
                  resumo.drafts++;
                  continue;
                }
              }
            }
            if (correspondencias.some(item => item.resultado.status === 'ambiguous')) resumo.ambiguous++;
            else resumo.notFound++;
          }

          if (limite < resumo.publicProducts) {
            resumo.status = 'partial';
            resumo.falhas.push('A execução foi limitada para simulação; a cobertura da marca não foi concluída.');
          }
          if (resumo.falhas.length) resumo.status = 'partial';
        } catch (erro) {
          resumo.status = 'failed';
          resumo.falhas.push(erro.message);
          if (erro.status === 429) interromperColeta = true;
        }
        execucao.falhas.push(...resumo.falhas.map(mensagem => ({ marca, mensagem })));
      }

      const completa = execucao.brands.every(marca => marca.status === 'complete');
      execucao.completedAt = clock();
      execucao.status = completa
        ? (dryRun ? 'dry_run' : 'completed')
        : 'partial';
      if (repository.registrarExecucao) await repository.registrarExecucao(execucao);
      return execucao;
    }
  };
}

module.exports = { MARCAS, criarSincronizador, criarRascunho };
