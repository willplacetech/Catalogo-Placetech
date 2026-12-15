const crypto = require('crypto');
const { normalizarPreco, normalizarMargem, calcularMargem, calcularPrecoComMargem } = require('../utils/precoUtils');
const { identificarProduto, normalizar, CORES } = require('../utils/variantes');
const { margemPorRegra } = require('../utils/margemRegras');

async function buscarProduto(Produto, regex) {
  let encontrados = await Produto.find({ nome: { $regex: `^${regex}$`, $options: 'i' } }).limit(2);
  if (!encontrados.length) encontrados = await Produto.find({ 'variants.nomeLegado': { $regex: `^${regex}$`, $options: 'i' } }).limit(2);
  return encontrados;
}

// Variante pendente de publicação: criada pela importação, ainda sem margem
// definida pelo Wilquer no admin. Reimportar só atualiza o custo dela.
const variantePendenteSemMargem = variante =>
  variante.disponivel === false && !Number.isFinite(variante.margem);

// Precedência na importação: preço de venda explícito do item vence;
// depois a regra fixa de margem (vence a margem genérica da tela);
// depois a margem da tela; por fim a margem atual.
function margemDaImportacao(contexto, margemEntrada, temVenda, preco, precoPersonalizado, margemAtual) {
  if (temVenda) return calcularMargem(precoPersonalizado, preco);
  const regra = margemPorRegra({ ...contexto, custo: preco });
  if (regra !== null) return regra;
  if (margemEntrada !== undefined) return margemEntrada;
  return margemAtual;
}

async function processarVariante(Produto, encontrados, variante, margemEntrada, temVenda, preco, precoPersonalizado, nomes, indice, nome, resultados, item) {
  const produto = encontrados[0];
  const contexto = { nome: `${produto.nome || ''} ${nome || ''}`, categoria: produto.categoria, condicao: item?.condicao };
  const pendente = variante.disponivel === false || produto.catalogoStatus === 'rascunho';
  if (variantePendenteSemMargem(variante) && !temVenda &&
      margemPorRegra({ ...contexto, custo: preco }) === null) {
    const atualizado = await Produto.findOneAndUpdate(
      { _id: encontrados[0]._id, 'variants._id': variante._id },
      { $set: { 'variants.$.precoCusto': preco, 'variants.$.preco': preco } },
      { new: true, runValidators: true }
    );
    if (!atualizado) throw new Error('Variante não está mais cadastrada.');
    resultados.sucesso.push({ indice, nome, id: atualizado._id, variantId: variante._id, acao: 'atualizado_pendente', pendente: true });
    return;
  }

  let margemAtual;
  if (Number.isFinite(variante.margem)) {
    margemAtual = variante.margem;
  } else if (Number.isFinite(Number(variante.precoCusto)) && Number(variante.precoCusto) > 0) {
    margemAtual = calcularMargem(variante.preco, variante.precoCusto);
  } else if (Number.isFinite(Number(variante.preco)) && Number(variante.preco) > 0) {
    margemAtual = calcularMargem(variante.preco, preco);
  } else {
    margemAtual = undefined;
  }

  const margem = margemDaImportacao(contexto, margemEntrada, temVenda, preco, precoPersonalizado, margemAtual);
  const precoFinal = margem === undefined ? undefined : calcularPrecoComMargem(preco, margem);

  const campos = {
    'variants.$.precoCusto': preco,
    ...(margem !== undefined ? { 'variants.$.margem': margem, 'variants.$.preco': precoFinal } : {})
  };
  const atualizado = await Produto.findOneAndUpdate({ _id: encontrados[0]._id, 'variants._id': variante._id }, { $set: campos }, { new: true, runValidators: true });
  if (!atualizado) throw new Error('Variante não está mais cadastrada.');
  resultados.sucesso.push({
    indice, nome, id: atualizado._id, variantId: variante._id,
    acao: pendente ? 'atualizado_pendente' : 'atualizado',
    ...(pendente ? { pendente: true } : {})
  });
}

async function processarProdutoSimples(Produto, encontrados, margemEntrada, temVenda, preco, precoPersonalizado, nomes, indice, nome, resultados, item) {
  const produto = encontrados[0];
  const contexto = { nome: `${produto.nome || ''} ${nome || ''}`, categoria: produto.categoria, condicao: item?.condicao };
  // Rascunho sem margem e sem regra (pendente): reimportar só atualiza o custo.
  if (produto.catalogoStatus === 'rascunho' && !Number.isFinite(produto.margem) && !temVenda &&
      margemPorRegra({ ...contexto, custo: preco }) === null) {
    const atualizado = await Produto.findByIdAndUpdate(produto._id, { $set: { preco } }, { new: true, runValidators: true });
    if (!atualizado) throw new Error('Produto não está mais cadastrado.');
    resultados.sucesso.push({ indice, nome: atualizado.nome, id: atualizado._id, acao: 'atualizado_pendente', pendente: true });
    return;
  }

  const precoAtual = produto.precoPersonalizado || Number((Number(produto.preco) * 1.07 + 500).toFixed(2));
  const margemAtual = Number.isFinite(produto.margem)
    ? produto.margem
    : calcularMargem(precoAtual, produto.preco);

  const margem = margemDaImportacao(contexto, margemEntrada, temVenda, preco, precoPersonalizado, margemAtual);
  const precoFinal = margem === undefined ? undefined : calcularPrecoComMargem(preco, margem);

  const campos = { preco, margem, precoPersonalizado: precoFinal };
  const atualizado = await Produto.findByIdAndUpdate(produto._id, { $set: campos }, { new: true, runValidators: true });
  if (!atualizado) throw new Error('Produto não está mais cadastrado.');
  const pendente = produto.catalogoStatus === 'rascunho';
  resultados.sucesso.push({
    indice, nome: atualizado.nome, id: atualizado._id,
    acao: pendente ? 'atualizado_pendente' : 'atualizado',
    ...(pendente ? { pendente: true } : {})
  });
}

// --- Busca automática de imagens fiéis à cor (produto não cadastrado) ---

function canonizarCor(cor) {
  const alvo = normalizar(cor);
  if (!alvo) return 'Padrão';
  const achada = CORES.find(([alias, canonica]) => normalizar(alias) === alvo || normalizar(canonica) === alvo);
  return achada ? achada[1] : String(cor).trim();
}

// Cores (canônicas) citadas num texto, preferindo aliases mais longos
// ("Titânio Branco" não conta como "Branco").
function coresCitadas(texto) {
  const normalizado = ` ${normalizar(texto).replace(/[^a-z0-9]+/g, ' ')} `;
  const aliases = CORES
    .map(([alias, canonica]) => ({ alias: normalizar(alias).replace(/[^a-z0-9]+/g, ' '), canonica }))
    .sort((a, b) => b.alias.length - a.alias.length);
  const encontradas = new Set();
  let restante = normalizado;
  for (const { alias, canonica } of aliases) {
    if (restante.includes(` ${alias} `)) {
      encontradas.add(canonica);
      restante = restante.split(` ${alias} `).join(' ');
    }
  }
  return encontradas;
}

const TERMOS_ACESSORIO = /\b(capa|capinha|case|pelicula|carregador|cabo|suporte|skin|adesivo|protetor|fone compativel|compativel com)\b/;

function filtrarCandidatas(candidatas, identidade) {
  const cor = canonizarCor(identidade.cor);
  const tokensModelo = normalizar(identidade.nome).split(' ').filter(Boolean);
  const produtoEhAcessorio = identidade.categoria === 'Acessórios' ||
    TERMOS_ACESSORIO.test(normalizar(identidade.nome));
  const urls = [];
  const vistas = new Set();

  for (const candidata of candidatas || []) {
    if (urls.length >= 3) break;
    // URL solta (injeção em teste) já vem filtrada por quem buscou.
    if (typeof candidata === 'string') {
      if (!vistas.has(candidata)) { vistas.add(candidata); urls.push(candidata); }
      continue;
    }
    const url = candidata?.imageUrl || candidata?.url || candidata?.imagem;
    if (!url || vistas.has(url)) continue;
    if (Number.isFinite(candidata.aiScore) && candidata.aiScore < 60) continue;

    const titulo = normalizar(candidata.title || candidata.titulo || '');
    const texto = normalizar(`${candidata.title || candidata.titulo || ''} ${candidata.description || candidata.descricao || ''}`);
    const palavras = new Set(texto.replace(/[^a-z0-9]+/g, ' ').split(' '));
    // Modelo exato: todos os tokens do modelo precisam aparecer no texto.
    if (!tokensModelo.every(token => palavras.has(token))) continue;
    if (!produtoEhAcessorio && TERMOS_ACESSORIO.test(texto)) continue;
    if (cor !== 'Padrão') {
      // A cor exata precisa estar evidenciada no título/descrição e nenhuma
      // outra cor pode aparecer no título. Sem evidência, descarta:
      // melhor ficar sem foto do que anexar foto de outra cor.
      if (!coresCitadas(texto).has(cor)) continue;
      const outrasNoTitulo = [...coresCitadas(titulo)].filter(c => c !== cor);
      if (outrasNoTitulo.length) continue;
    }
    vistas.add(url);
    urls.push(url);
  }
  return urls;
}

// Busca padrão: Bing + classificação por IA quando há chave Groq; sem
// chave ou com erro de IA, usa a ordem do Bing. O filtro textual de
// modelo/cor roda depois, nos dois casos.
async function buscarImagensPadrao(query) {
  const { buscarCandidatasBing, classificarCandidatasComIA } = require('../utils/imagemSearch');
  const candidatas = await buscarCandidatasBing(query);
  if (!candidatas.length) return candidatas;
  try {
    const { obterApiKey } = require('../utils/apiKeyVault');
    const apiKey = await obterApiKey('groq');
    if (!apiKey) return candidatas;
    return await classificarCandidatasComIA(query, candidatas, { apiKey });
  } catch {
    return candidatas;
  }
}

async function buscarFotosDaCor(deps, identidade) {
  const cor = canonizarCor(identidade.cor);
  const query = [identidade.nome, cor !== 'Padrão' ? cor : ''].filter(Boolean).join(' ');
  try {
    const candidatas = await deps.buscarImagens(query, identidade);
    return filtrarCandidatas(candidatas, identidade);
  } catch {
    // Falha na busca não impede criar o pendente (sem foto, sinalizado).
    return [];
  }
}

const chaveDoModelo = identidade => [identidade.marca, identidade.categoria, identidade.nome].map(normalizar).join('|');

function montarVariantePendente(deps, identidade, nome, preco, fotos, margemRegra) {
  const slug = normalizar(nome).replace(/[^a-z0-9]+/g, '-').slice(0, 60);
  return {
    cor: canonizarCor(identidade.cor),
    capacidade: identidade.capacidade,
    preco: margemRegra !== null && margemRegra !== undefined ? calcularPrecoComMargem(preco, margemRegra) : preco,
    precoCusto: preco,
    ...(margemRegra !== null && margemRegra !== undefined ? { margem: margemRegra } : {}),
    estoque: 0,
    disponivel: false,
    sku: deps.gerarSku ? deps.gerarSku(slug) : `PT-PEND-${slug}-${crypto.randomUUID().slice(0, 8)}`,
    imagens: fotos,
    nomeLegado: nome
  };
}

function resultadoPendente(resultados, indice, nome, produto, fotos, variantId) {
  resultados.sucesso.push({
    indice,
    nome,
    id: produto._id,
    ...(variantId ? { variantId } : {}),
    acao: 'criado_pendente',
    pendente: true,
    imagens: { quantidade: fotos.length, urls: fotos },
    ...(fotos.length < 2 ? { imagensInsuficientes: true } : {})
  });
}

// Produto não cadastrado: cria pendente de publicação (rascunho) com
// 2-3 imagens da cor, ou adiciona a variante pendente ao modelo já
// existente. Coberto pela regra fixa, já nasce com margem; sem regra,
// nasce sem margem. A margem da tela nunca entra aqui.
async function criarPendente(Produto, deps, item, nome, preco, indice, resultados) {
  const identidade = identificarProduto({
    nome,
    categoria: item?.condicao || item?.categoria,
    cor: item?.cor ? canonizarCor(item.cor) : undefined,
    marca: item?.marca
  });
  identidade.cor = canonizarCor(identidade.cor);
  const chaveModelo = chaveDoModelo(identidade);
  // Coberto pela regra fixa: nasce pendente, mas já com margem e preço
  // de venda. Sem regra: nasce sem margem, como antes. A margem da
  // tela do importador nunca entra no produto novo.
  const margemRegra = margemPorRegra({
    nome, categoria: identidade.categoria, condicao: item?.condicao, custo: preco
  });

  const modeloExistente = typeof Produto.findOne === 'function'
    ? await Produto.findOne({ chaveModelo })
    : null;

  if (modeloExistente) {
    const existente = (modeloExistente.variants || []).find(v =>
      normalizar(v.cor) === normalizar(identidade.cor) &&
      normalizar(v.capacidade) === normalizar(identidade.capacidade));
    if (existente) {
      // Mesma cor/capacidade já existe (nomeLegado diferente): não duplica.
      await processarVariante(Produto, [modeloExistente], existente, undefined, false, preco, undefined, null, indice, nome, resultados, item);
      return;
    }
    const fotos = await buscarFotosDaCor(deps, identidade);
    const variante = montarVariantePendente(deps, identidade, nome, preco, fotos, margemRegra);
    const atualizado = await Produto.findOneAndUpdate(
      { _id: modeloExistente._id },
      { $push: { variants: variante } },
      { new: true, runValidators: true }
    );
    if (!atualizado) throw new Error('Modelo não está mais cadastrado.');
    const criada = (atualizado.variants || []).find(v => v.nomeLegado === nome);
    resultadoPendente(resultados, indice, nome, atualizado, fotos, criada?._id);
    return;
  }

  const fotos = await buscarFotosDaCor(deps, identidade);
  const ehCpo = identidade.categoria === 'CPO';
  const produto = await Produto.create({
    nome: identidade.nome,
    marca: identidade.marca,
    categoria: identidade.categoria,
    categoriaOriginal: item?.categoria || identidade.categoria,
    chaveModelo,
    descricao: margemRegra !== null
      ? `Pendente de publicação: revisar e publicar.${ehCpo ? ' CPO — revisado com garantia.' : ''}`
      : `Pendente de publicação: definir a margem antes de publicar.${ehCpo ? ' CPO — revisado com garantia.' : ''}`,
    preco,
    precoPersonalizado: margemRegra !== null ? calcularPrecoComMargem(preco, margemRegra) : null,
    imagem: fotos[0] || '',
    galeria: fotos,
    disponivel: false,
    catalogoStatus: 'rascunho',
    variants: [montarVariantePendente(deps, identidade, nome, preco, fotos, margemRegra)]
  });
  resultadoPendente(resultados, indice, nome, produto, fotos, produto.variants?.[0]?._id);
}

async function processarProduto(Produto, deps, item, nome, preco, precoPersonalizado, temVenda, margemEntrada, indice, nomeLower, nomes, resultados) {
  try {
    if (!nome || !Number.isFinite(preco) || preco <= 0 ||
        (temVenda && (!Number.isFinite(precoPersonalizado) || precoPersonalizado <= 0))) {
      throw new Error('Nome e preços válidos são obrigatórios.');
    }

    const chave = nomeLower;
    if (nomes.has(chave)) throw new Error('Nome repetido na lista; revise o preço deste item.');
    nomes.add(chave);

    const regex = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const encontrados = await buscarProduto(Produto, regex);
    if (!encontrados.length) {
      await criarPendente(Produto, deps, item, nome, preco, indice, resultados);
      return;
    }
    if (encontrados.length > 1) throw new Error('Há mais de um produto com este nome no cadastro.');

    if (encontrados[0].variants?.length) {
      const variantes = encontrados[0].variants.filter(v => v.nomeLegado?.trim().toLowerCase() === chave);
      if (variantes.length !== 1) throw new Error('Informe o nome completo de uma variante (modelo, cor e capacidade).');
      const variante = variantes[0];
      await processarVariante(Produto, encontrados, variante, margemEntrada, temVenda, preco, precoPersonalizado, nomes, indice, nome, resultados, item);
    } else {
      await processarProdutoSimples(Produto, encontrados, margemEntrada, temVenda, preco, precoPersonalizado, nomes, indice, nome, resultados, item);
    }
  } catch (erro) {
    resultados.erros.push({ indice, nome, erro: erro.message });
  }
}

function criarHandler(Produto, deps = {}) {
  const dependencias = { buscarImagens: buscarImagensPadrao, ...deps };
  return async (req, res) => {
    const { produtos } = req.body;
    if (!Array.isArray(produtos) || !produtos.length) {
      return res.status(400).json({ error: 'Informe uma lista de produtos.' });
    }
    const resultados = { sucesso: [], ignorados: [], erros: [], total: produtos.length };
    const nomes = new Set();

    for (const [indice, item] of produtos.entries()) {
      const nome = typeof item?.nome === 'string' ? item.nome.trim() : '';
      const preco = normalizarPreco(item?.preco);
      const temVenda = item?.precoPersonalizado !== undefined && item.precoPersonalizado !== null && item.precoPersonalizado !== '';
      const precoPersonalizado = temVenda ? normalizarPreco(item.precoPersonalizado) : undefined;
      const temMargem = item?.margem !== undefined && item.margem !== null && item.margem !== '';
      const margemEntrada = temMargem ? normalizarMargem(item.margem) : undefined;
      const chave = nome.toLowerCase();
      await processarProduto(Produto, dependencias, item, nome, preco, precoPersonalizado, temVenda, margemEntrada, indice, chave, nomes, resultados);
    }
    return res.json({ sucesso: resultados.erros.length === 0, resultados });
  };
}

module.exports = criarHandler;
module.exports.criarHandler = criarHandler;
module.exports.filtrarCandidatas = filtrarCandidatas;
