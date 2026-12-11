const Produto = require('../models/Produto');
const { buscarImagemProduto } = require('../utils/imagemSearch');
const { normalizarPreco, normalizarMargem, calcularPrecoComMargem, calcularMargem } = require('../utils/precoUtils');
const { agruparProdutos, filtrarProdutos, listarFiltros, resumirProduto, sanitizarProdutoPublico } = require('../utils/variantes');
const { salvarOferta, chaveDoModelo } = require('../utils/salvarOferta');
const mongoose = require('mongoose');

const margemPadrao = custo => Number((Number(custo) * 0.07 + 500).toFixed(2));

function normalizarPrecoValor(valor) {
  return valor !== undefined && valor !== null ? normalizarPreco(valor) : undefined;
}

function obterCusto(variante, atual) {
  if (variante.precoCusto !== undefined) return variante.precoCusto;
  if (atual.precoCusto !== undefined) return atual.precoCusto;
  return undefined;
}

function obterMargem(variante, atual, custo, precoInformado) {
  if (variante.margem !== undefined && variante.margem !== null && variante.margem !== '') {
    return normalizarMargem(variante.margem);
  }
  if (Number.isFinite(atual.margem)) {
    return atual.margem;
  }
  if (Number.isFinite(custo) && custo > 0 && precoInformado > 0) {
    return calcularMargem(precoInformado, custo);
  }
  if (Number.isFinite(custo) && custo > 0) {
    return margemPadrao(custo);
  }
  return undefined;
}

function normalizarVarianteComMargem(variante, atual = {}) {
  const dados = { ...atual, ...variante };
  const custoInformado = obterCusto(variante, atual);
  const precoInformado = normalizarPrecoValor(dados.preco);
  const custo = custoInformado !== undefined ? normalizarPrecoValor(custoInformado) : undefined;

  const margemInformada = obterMargem(variante, atual, custo, precoInformado);

  if (margemInformada !== undefined && (!Number.isFinite(custo) || custo <= 0)) {
    throw new Error('Informe um custo válido para definir a margem da variante.');
  }

  return {
    ...dados,
    ...(Number.isFinite(custo) && custo > 0 ? { precoCusto: custo } : {}),
    ...(margemInformada !== undefined
      ? { margem: margemInformada, preco: calcularPrecoComMargem(custo, margemInformada) }
      : { preco: precoInformado })
  };
}

function margemAtualProduto(produto) {
  if (Number.isFinite(produto.margem)) return produto.margem;
  const venda = Number(produto.precoPersonalizado) > 0
    ? Number(produto.precoPersonalizado) : Number((Number(produto.preco) * 1.07 + 500).toFixed(2));
  return Number(produto.preco) > 0 && Number.isFinite(venda)
    ? calcularMargem(venda, produto.preco) : undefined;
}

const urlImagemDireta = (valor) => {
  try {
    const url = new URL(String(valor || '').trim());
    return ['http:', 'https:'].includes(url.protocol) && /\.(jpg|jpeg|png|webp|gif)(?:$|\?)/i.test(url.pathname + url.search)
      ? url.toString()
      : '';
  } catch {
    return '';
  }
};

const obterImagemProduto = async (nome, informada) => {
  const imagemValida = urlImagemDireta(informada);
  if (imagemValida) return imagemValida;
  return await buscarImagemProduto(nome, {
    unsplashKey: process.env.UNSPLASH_ACCESS_KEY,
    pixabayKey: process.env.PIXABAY_API_KEY,
    tentarBing: true
  }) || '';
};

exports.criar = async (req, res) => {
  try {
    const body = req.body;
    const variants = Array.isArray(body.variants) ? body.variants.map(v => normalizarVarianteComMargem(v)) : [];
    const preco = variants.length
      ? Math.min(...variants.map(v => Number(v.precoCusto || v.preco))) : normalizarPreco(body.preco);
    const vendaInformada = body.precoPersonalizado === undefined || body.precoPersonalizado === null || body.precoPersonalizado === ''
      ? undefined : normalizarPreco(body.precoPersonalizado);
    const margem = body.margem !== undefined
      ? normalizarMargem(body.margem)
      : vendaInformada !== undefined ? calcularMargem(vendaInformada, preco) : margemPadrao(preco);
    const precoPersonalizado = variants.length
      ? Math.min(...variants.map(v => Number(v.preco)))
      : calcularPrecoComMargem(preco, margem);

    if (!body.nome || !body.nome.trim() || !Number.isFinite(preco) || preco <= 0) {
      return res.status(400).json({ sucesso: false, error: 'Nome do produto é obrigatório!' });
    }
    if (precoPersonalizado !== undefined && (!Number.isFinite(precoPersonalizado) || precoPersonalizado <= 0)) {
      return res.status(400).json({ sucesso: false, error: 'Preço personalizado inválido' });
    }

    const imagem = await obterImagemProduto(body.nome.trim(), body.imagem || body.variants?.flatMap(v => v.imagens || [])[0]);
    const produto = await salvarOferta({
      nome: body.nome.trim(),
      descricao: body.descricao || '',
      preco,
      precoPersonalizado,
      margem: variants.length ? undefined : margem,
      categoria: body.categoria || '',
      imagem,
      disponivel: body.disponivel !== undefined ? body.disponivel : true,
      marca: body.marca || '',
      cor: body.cor,
      capacidade: body.capacidade,
      estoque: body.estoque,
      sku: body.sku,
      specs: body.specs || {},
      variants
    });

    return res.status(201).json({ sucesso: true, produto });
  } catch (err) {
    console.error('Erro ao criar produto:', err);
    return res.status(400).json({ sucesso: false, error: err.message });
  }
};

exports.listar = async (req, res) => {
  try {
    const produtos = await Produto.find().sort({ criadoEm: -1 }).lean();
    return res.json(filtrarProdutos(agruparProdutos(produtos), req.query).map(sanitizarProdutoPublico));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.listarAdministracao = async (req, res) => {
  try {
    const produtos = await Produto.find().sort({ criadoEm: -1 }).lean();
    return res.json(produtos.map(p => p.variants?.length ? {
      ...p,
      variants: p.variants.map(v => ({
        ...v,
        ...(Number.isFinite(v.margem) ? {} : Number(v.precoCusto) > 0
          ? { margem: calcularMargem(v.preco, v.precoCusto) } : {})
      })),
      precoPersonalizado: resumirProduto(p).precoAPartir,
      preco: Math.min(...p.variants.map(v => v.precoCusto || v.preco))
    } : { ...p, ...(margemAtualProduto(p) !== undefined ? { margem: margemAtualProduto(p) } : {}) }));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.filtros = async (req, res) => {
  try {
    return res.json(listarFiltros(agruparProdutos(await Produto.find().lean()), req.query));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.listarDisponiveis = async (req, res) => {
  try {
    const produtos = await Produto.find().sort({ criadoEm: -1 }).lean();
    return res.json(filtrarProdutos(agruparProdutos(produtos), req.query).map(sanitizarProdutoPublico));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.buscarPorId = async (req, res) => {
  try {
    const produtos = agruparProdutos(await Produto.find().lean());
    const produto = produtos.find(p => p.catalogoStatus !== 'rascunho' &&
      (String(p._id) === req.params.id || p.idsOriginais.some(id => String(id) === req.params.id) ||
        p.variants.some(v => String(v.produtoLegadoId) === req.params.id)));
    if (!produto) return res.status(404).json({ sucesso: false, error: 'Produto não encontrado' });
    if (!produto.disponivel) return res.status(404).json({ sucesso: false, error: 'Produto indisponível' });
    return res.json(sanitizarProdutoPublico(produto));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.buscarPorCategoria = async (req, res) => {
  try {
    const produtos = agruparProdutos(await Produto.find().lean());
    return res.json(filtrarProdutos(produtos, { ...req.query, categoria: req.params.categoria })
      .map(sanitizarProdutoPublico));
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
};

exports.atualizar = async (req, res) => {
  try {
    const body = req.body;
    const dadosAtualizar = {};
    const atual = await Produto.findById(req.params.id);
    if (!atual) return res.status(404).json({ sucesso: false, error: 'Produto não encontrado' });
    if (atual.variants.length && !body.variants && body.margem === undefined &&
      (body.preco !== undefined || body.precoPersonalizado !== undefined)) {
      return res.status(400).json({ sucesso: false, error: 'Este modelo tem variantes. Edite o preço de cada variante.' });
    }
    if (body.variants !== undefined) {
      if (!Array.isArray(body.variants) || !body.variants.length) {
        return res.status(400).json({ sucesso: false, error: 'Informe ao menos uma variante.' });
      }
      dadosAtualizar.variants = body.variants.map((variante, indice) => {
        const existente = atual.variants.find(v => String(v._id) === String(variante._id)) || atual.variants[indice] || {};
        return normalizarVarianteComMargem(variante, existente.toObject ? existente.toObject() : existente);
      });
      dadosAtualizar.preco = Math.min(...dadosAtualizar.variants.map(v => Number(v.precoCusto || v.preco)));
      dadosAtualizar.precoPersonalizado = Math.min(...dadosAtualizar.variants.map(v => Number(v.preco)));
    }
    if (body.marca !== undefined) dadosAtualizar.marca = body.marca;
    if (body.specs !== undefined) dadosAtualizar.specs = body.specs;
    if (body.nome !== undefined) {
      if (!body.nome.trim()) return res.status(400).json({ sucesso: false, error: 'Nome inválido' });
      dadosAtualizar.nome = body.nome.trim();
    }
    if (body.descricao !== undefined) dadosAtualizar.descricao = body.descricao;
    if (!atual.variants.length && !body.variants &&
      (body.preco !== undefined || body.precoPersonalizado !== undefined || body.margem !== undefined)) {
      const preco = body.preco === undefined ? Number(atual.preco) : normalizarPreco(body.preco);
      if (!Number.isFinite(preco) || preco <= 0) {
        return res.status(400).json({ sucesso: false, error: 'Preço inválido' });
      }
      dadosAtualizar.preco = preco;
      const margem = body.margem !== undefined
        ? normalizarMargem(body.margem)
        : body.precoPersonalizado !== undefined
          ? body.precoPersonalizado === '' || body.precoPersonalizado === null
            ? margemPadrao(preco) : calcularMargem(normalizarPreco(body.precoPersonalizado), preco)
          : margemAtualProduto(atual);
      const margemEfetiva = margem === undefined ? margemPadrao(preco) : margem;
      dadosAtualizar.margem = margemEfetiva;
      dadosAtualizar.precoPersonalizado = calcularPrecoComMargem(preco, margemEfetiva);
    }
    if (atual.variants.length && !body.variants && body.margem !== undefined) {
      const margem = normalizarMargem(body.margem);
      dadosAtualizar.variants = atual.variants.map(variante => {
        const dados = variante.toObject ? variante.toObject() : variante;
        const custo = Number(dados.precoCusto);
        return { ...dados, margem, preco: calcularPrecoComMargem(custo, margem) };
      });
      dadosAtualizar.preco = Math.min(...dadosAtualizar.variants.map(v => Number(v.precoCusto || v.preco)));
      dadosAtualizar.precoPersonalizado = Math.min(...dadosAtualizar.variants.map(v => Number(v.preco)));
    }
    if (body.categoria !== undefined) dadosAtualizar.categoria = body.categoria;
    if (body.imagem !== undefined) dadosAtualizar.imagem = body.imagem;
    if (body.disponivel !== undefined) dadosAtualizar.disponivel = body.disponivel;
    if (atual.variants.length || body.variants?.length) {
      dadosAtualizar.chaveModelo = chaveDoModelo({ ...atual.toObject(), ...dadosAtualizar });
    }

    const produto = await Produto.findByIdAndUpdate(req.params.id, dadosAtualizar, { new: true, runValidators: true });
    if (!produto) return res.status(404).json({ sucesso: false, error: 'Produto não encontrado' });
    return res.json({ sucesso: true, produto });
  } catch (err) {
    console.error('Erro ao atualizar produto:', err);
    return res.status(400).json({ sucesso: false, error: err.message });
  }
};

exports.atualizarVariante = async (req, res) => {
  try {
    const produto = await Produto.findById(req.params.id);
    const variante = produto?.variants.id(req.params.variantId);
    if (!variante) return res.status(404).json({ sucesso: false, error: 'Variante não encontrada' });
    const custoAnterior = Number(variante.precoCusto);
    const precoAnterior = Number(variante.preco);
    for (const campo of ['cor', 'capacidade', 'preco', 'precoCusto', 'margem', 'estoque', 'sku', 'imagens', 'disponivel']) {
      if (req.body[campo] !== undefined) variante[campo] = req.body[campo];
    }
    if (req.body.margem !== undefined || req.body.precoCusto !== undefined) {
      const custo = Number(variante.precoCusto);
      const margem = req.body.margem !== undefined
        ? normalizarMargem(req.body.margem)
        : Number.isFinite(variante.margem) ? Number(variante.margem)
          : calcularMargem(precoAnterior, custoAnterior > 0 ? custoAnterior : custo);
      variante.margem = margem;
      variante.preco = calcularPrecoComMargem(custo, margem);
    }
    produto.precoPersonalizado = resumirProduto(produto.toObject()).precoAPartir;
    await produto.save();
    return res.json({ sucesso: true, produto });
  } catch (err) {
    return res.status(400).json({ sucesso: false, error: err.message });
  }
};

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

exports.publicarRascunho = async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) {
    return res.status(400).json({ sucesso: false, error: 'Identificador de produto inválido.' });
  }
  try {
    const produto = await Produto.findById(req.params.id);
    if (!produto) return res.status(404).json({ sucesso: false, error: 'Produto não encontrado.' });
    if (produto.catalogoStatus !== 'rascunho') {
      return res.status(409).json({ sucesso: false, error: 'O produto não está aguardando revisão.' });
    }
    if (!produtoPublicavel(produto)) {
      return res.status(400).json({
        sucesso: false,
        error: 'Defina a margem e disponibilize ao menos uma variante antes de publicar.'
      });
    }

    produto.catalogoStatus = 'publicado';
    produto.disponivel = true;
    await produto.save();
    return res.json({ sucesso: true, produto });
  } catch (erro) {
    console.error('Erro ao publicar rascunho:', erro);
    return res.status(500).json({ sucesso: false, error: 'Não foi possível publicar o rascunho.' });
  }
};

exports.publicarRascunhosPendentes = async (req, res) => {
  try {
    const rascunhos = await Produto.find({ catalogoStatus: 'rascunho' }).lean();
    const publicaveis = rascunhos.filter(produtoPublicavel);
    const puladosSemMargem = rascunhos.length - publicaveis.length;
    let publicados = 0;
    if (publicaveis.length) {
      const resultado = await Produto.updateMany(
        { _id: { $in: publicaveis.map(produto => produto._id) }, catalogoStatus: 'rascunho' },
        { $set: { catalogoStatus: 'publicado', disponivel: true } }
      );
      publicados = resultado.modifiedCount;
    }
    return res.json({ sucesso: true, publicados, puladosSemMargem, pulados: puladosSemMargem });
  } catch (erro) {
    console.error('Erro ao publicar rascunhos em lote:', erro);
    return res.status(500).json({ sucesso: false, error: 'Não foi possível publicar os rascunhos.' });
  }
};

exports.excluir = async (req, res) => {
  try {
    const produto = await Produto.findByIdAndDelete(req.params.id);
    if (!produto) return res.status(404).json({ sucesso: false, error: 'Produto não encontrado' });
    return res.json({ sucesso: true, mensagem: 'Produto excluído com sucesso!' });
  } catch (err) {
    console.error('Erro ao excluir produto:', err);
    return res.status(500).json({ sucesso: false, error: err.message });
  }
};

exports.relatorio = async (req, res) => {
  try {
    const produtos = agruparProdutos(await Produto.find().lean());
    const totalProdutos = produtos.length;
    const disponiveis = produtos.filter(p => p.disponivel).length;
    const importadosML = produtos.filter(p => p.mlId || p.variants.some(v => v.mlId)).length;
    return res.json({ totalProdutos, disponiveis, indisponiveis: totalProdutos - disponiveis, importadosML });
  } catch (err) {
    return res.status(500).json({ error: 'Erro ao gerar relatório' });
  }
};

exports.importarLote = async (req, res) => {
  try {
    const { produtos } = req.body;
    if (!Array.isArray(produtos) || produtos.length === 0) {
      return res.status(400).json({ sucesso: false, error: 'Array de produtos é obrigatório' });
    }

    const resultados = { sucesso: [], erros: [], total: produtos.length };
    for (let i = 0; i < produtos.length; i++) {
      try {
        const p = produtos[i];
        const preco = normalizarPreco(p.preco);
        const vendaInformada = p.precoPersonalizado !== undefined && p.precoPersonalizado !== null && p.precoPersonalizado !== ''
          ? normalizarPreco(p.precoPersonalizado) : undefined;
        const margem = p.margem !== undefined && p.margem !== null && p.margem !== ''
          ? normalizarMargem(p.margem)
          : vendaInformada !== undefined ? calcularMargem(vendaInformada, preco) : undefined;
        const precoPersonalizado = margem !== undefined ? calcularPrecoComMargem(preco, margem) : undefined;
        if (!p.nome || !p.nome.trim() || !Number.isFinite(preco) || preco <= 0) {
          resultados.erros.push({
            indice: i,
            nome: p.nome || 'Sem nome',
            erro: 'Nome e preço são obrigatórios'
          });
          continue;
        }

        const produto = await salvarOferta({
          nome: p.nome.trim(),
          descricao: p.descricao || '',
          preco,
          precoPersonalizado,
          margem,
          categoria: p.categoria || 'Importado',
          imagem: p.imagem || '',
          disponivel: p.disponivel !== false
        });
        resultados.sucesso.push({ indice: i, nome: produto.nome, id: produto._id });
      } catch (err) {
        resultados.erros.push({
          indice: i,
          nome: produtos[i].nome || 'Sem nome',
          erro: err.message
        });
      }
    }

    return res.status(201).json({
      sucesso: resultados.erros.length === 0,
      resultados,
      resumo: `${resultados.sucesso.length}/${resultados.total} produtos importados com sucesso`
    });
  } catch (err) {
    console.error('Erro ao importar lote:', err);
    return res.status(400).json({ sucesso: false, error: err.message });
  }
};