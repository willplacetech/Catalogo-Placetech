const { chromium } = require('playwright');

const URL_BASE = 'https://ifonte.com/';
const HOST_IMAGENS = 'cbtxozpvwesjbbqeefmb.supabase.co';
const MARCAS = ['Apple', 'Xiaomi', 'Garmin'];
const CONSULTAS_MARCA = {
  Apple: ['Apple', 'iPhone', 'iPad', 'MacBook', 'Mac mini', 'Mac Studio', 'iMac', 'Apple Watch', 'AirPods', 'AirTag', 'HomePod'],
  Xiaomi: ['Xiaomi', 'Redmi', 'POCO'],
  Garmin: ['Garmin']
};
const MAX_PAGINAS = 100;
const TIMEOUT_RESPOSTA = 20000;

function classificarMarca(nome) {
  const valor = String(nome || '').trim().toLowerCase();
  if (/^(apple|iphone|ipad|macbook|mac mini|mac studio|imac|airpods|airtag|homepod)\b/.test(valor)) return 'Apple';
  if (/^(xiaomi|redmi|poco)\b/.test(valor)) return 'Xiaomi';
  if (/^(?:gps\s+)?garmin\b/.test(valor)) return 'Garmin';
  return null;
}

function validarImagemIfonte(valor) {
  try {
    const url = new URL(String(valor || ''));
    return url.protocol === 'https:' && url.hostname === HOST_IMAGENS &&
      url.pathname.startsWith('/storage/v1/object/public/produtos/');
  } catch {
    return false;
  }
}

function parseListaPublica(data, marca) {
  const estruturaValida = data && Array.isArray(data.products) &&
    Number.isInteger(data.page) && typeof data.has_next === 'boolean';
  if (!estruturaValida) return { completa: false, pagina: null, temProxima: null, produtos: [] };

  const produtos = [];
  for (const produto of data.products) {
    const nome = String(produto?.name || '').trim();
    const sourceProductId = String(produto?.id || '').trim();
    if (!nome || !sourceProductId) continue;
    const marcaProduto = classificarMarca(nome);
    if (marca && marcaProduto !== marca) continue;
    produtos.push({
      sourceProductId,
      nome,
      marca: marcaProduto,
      imagem: validarImagemIfonte(produto.photo) ? produto.photo : '',
      precoMinimo: Number.isFinite(Number(produto.min_price)) && Number(produto.min_price) > 0
        ? Number(produto.min_price) : null,
      ofertas: (Array.isArray(produto.offers) ? produto.offers : []).map(oferta => ({
        cor: String(oferta?.color || '').trim(),
        armazenamento: String(oferta?.storage || '').trim(),
        condicao: String(oferta?.condition || '').trim(),
        preco: Number.isFinite(Number(oferta?.price)) && Number(oferta.price) > 0
          ? Number(oferta.price) : null,
        atualizadoEm: oferta?.updated_at || null
      }))
    });
  }

  return {
    completa: data.has_next === false,
    pagina: data.page,
    temProxima: data.has_next,
    produtos
  };
}

class IfontePublicCrawler {
  constructor(browser, page) {
    this.browser = browser;
    this.page = page;
    this.respostas = new Map();
    this.aguardas = new Map();
    this.catalogoPublico = null;
    page.on('response', response => { this.capturarResposta(response); });
  }

  chaveLista(consulta, pagina) {
    return `lista:${consulta}:${pagina}`;
  }

  chaveProduto(id) {
    return `produto:${id}`;
  }

  async capturarResposta(response) {
    let url;
    try { url = new URL(response.url()); } catch { return; }
    if (url.hostname !== HOST_IMAGENS || !url.pathname.endsWith('/rpc/ifonte_guest_catalog')) return;

    let requisicao;
    try { requisicao = response.request().postDataJSON(); } catch { return; }
    const chave = requisicao?.p_product
      ? this.chaveProduto(String(requisicao.p_product))
      : Number.isInteger(requisicao?.p_page)
        ? this.chaveLista(String(requisicao.p_query || ''), requisicao.p_page)
        : null;
    if (!chave) return;

    let entrada;
    if (response.status() < 200 || response.status() >= 300) {
      entrada = { erro: `A iFonte respondeu HTTP ${response.status()}.`, status: response.status() };
    } else {
      try { entrada = { data: await response.json() }; }
      catch { entrada = { erro: 'A resposta pública da iFonte não contém dados válidos.' }; }
    }
    this.respostas.set(chave, entrada);
    const aguardas = this.aguardas.get(chave) || [];
    this.aguardas.delete(chave);
    for (const resolver of aguardas) resolver(entrada);
  }

  aguardarResposta(chave) {
    const existente = this.respostas.get(chave);
    if (existente) {
      this.respostas.delete(chave);
      return Promise.resolve(existente);
    }
    return new Promise((resolve, reject) => {
      const temporizador = setTimeout(() => {
        const aguardas = this.aguardas.get(chave) || [];
        this.aguardas.set(chave, aguardas.filter(item => item !== receber));
        reject(new Error('Tempo esgotado aguardando resultado público da iFonte.'));
      }, TIMEOUT_RESPOSTA);
      const receber = entrada => {
        clearTimeout(temporizador);
        resolve(entrada);
      };
      const aguardas = this.aguardas.get(chave) || [];
      aguardas.push(receber);
      this.aguardas.set(chave, aguardas);
    });
  }

  cancelarResposta(chave) {
    const aguardas = this.aguardas.get(chave) || [];
    this.aguardas.delete(chave);
    for (const resolver of aguardas) resolver({ erro: 'A navegação pública foi interrompida.' });
  }

  async buscarPagina(consulta, pagina) {
    const chave = this.chaveLista(consulta, pagina);
    this.respostas.delete(chave);
    const aguardando = this.aguardarResposta(chave);
    try {
      if (pagina === 1) {
        const campo = this.page.locator('input[aria-label="Buscar produtos"]');
        await campo.fill(consulta);
        await campo.press('Enter');
      } else {
        await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      }
    } catch (erro) {
      this.cancelarResposta(chave);
      throw erro;
    }
    const resposta = await aguardando;
    if (resposta.erro) {
      const erro = new Error(resposta.erro);
      erro.status = resposta.status;
      throw erro;
    }
    return resposta.data;
  }

  async listarConsulta(consulta) {
    const produtos = new Map();
    let pagina = await this.buscarPagina(consulta, 1);
    let paginas = 0;
    while (true) {
      const parseada = parseListaPublica(pagina);
      if (parseada.pagina !== paginas + 1) {
        return { completa: false, paginas, produtos: [...produtos.values()], erro: 'A paginação pública não avançou em ordem.' };
      }
      paginas = parseada.pagina;
      for (const produto of parseada.produtos) produtos.set(produto.sourceProductId, produto);
      if (parseada.temProxima === false) break;
      if (paginas >= MAX_PAGINAS) {
        return { completa: false, paginas, produtos: [...produtos.values()], erro: 'O limite de páginas públicas foi excedido.' };
      }
      pagina = await this.buscarPagina(consulta, paginas + 1);
    }
    return { completa: true, paginas, produtos: [...produtos.values()], erro: '' };
  }

  async listarMarca(marca) {
    if (!MARCAS.includes(marca)) throw new Error('Marca fora do escopo de sincronização.');
    const buscasMarca = new Map();
    for (const consulta of CONSULTAS_MARCA[marca]) {
      const busca = await this.listarConsulta(consulta);
      if (!busca.completa) {
        return { completa: false, paginas: busca.paginas, produtos: [], erro: busca.erro };
      }
      buscasMarca.set(consulta, busca);
    }

    if (!this.catalogoPublico) this.catalogoPublico = await this.listarConsulta('');
    if (!this.catalogoPublico.completa) {
      return { completa: false, paginas: this.catalogoPublico.paginas, produtos: [], erro: this.catalogoPublico.erro };
    }

    const produtos = this.catalogoPublico.produtos.filter(produto => produto.marca === marca);
    const encontrados = new Map();
    for (const busca of buscasMarca.values()) {
      for (const produto of busca.produtos) {
        if (produto.marca === marca) encontrados.set(produto.sourceProductId, produto);
      }
    }
    const idsDaBusca = new Set(encontrados.keys());
    const idsPublicos = new Set(produtos.map(produto => produto.sourceProductId));
    return {
      completa: true,
      paginas: this.catalogoPublico.paginas,
      produtos,
      cobertura: {
        consultaMarcaCompleta: true,
        catalogoPublicoCompleto: true,
        consultasBuscaMarca: [...buscasMarca].map(([consulta, busca]) => ({
          consulta,
          resultados: busca.produtos.filter(produto => produto.marca === marca).length
        })),
        resultadosBuscaMarca: encontrados.size,
        resultadosPublicosDaMarca: produtos.length,
        itensForaDaBuscaMarca: produtos.filter(produto => !idsDaBusca.has(produto.sourceProductId)).length,
        itensDaBuscaForaDoCatalogo: [...idsDaBusca].filter(id => !idsPublicos.has(id)).length
      },
      erro: ''
    };
  }

  async detalharProduto(produto) {
    const busca = await this.listarConsulta(produto.nome);
    if (!busca.completa) return { completa: false, encontrado: false, erro: busca.erro };
    const candidatos = busca.produtos.filter(item => item.sourceProductId === produto.sourceProductId && item.nome === produto.nome);
    if (candidatos.length !== 1) return { completa: true, encontrado: false, erro: '' };

    const card = this.page.locator('article.vn-cartao');
    const indices = await card.locator('h3').evaluateAll((elementos, nome) =>
      elementos.map((elemento, indice) => elemento.textContent.trim() === nome ? indice : -1).filter(indice => indice >= 0),
    produto.nome);
    if (indices.length !== 1) return { completa: true, encontrado: false, erro: 'O resultado não identifica um único card visível.' };

    const chave = this.chaveProduto(produto.sourceProductId);
    this.respostas.delete(chave);
    const aguardando = this.aguardarResposta(chave);
    let resposta;
    try {
      await card.nth(indices[0]).locator('button.vn-cartao-abrir').click();
      resposta = await aguardando;
    } catch (erro) {
      this.cancelarResposta(chave);
      throw erro;
    }

    try {
      if (resposta.erro) {
        if (resposta.status === 429) {
          const erro = new Error(resposta.erro);
          erro.status = resposta.status;
          throw erro;
        }
        return { completa: false, encontrado: false, erro: resposta.erro };
      }
      const parseada = parseListaPublica(resposta.data, produto.marca);
      const detalhes = parseada.produtos.filter(item => item.sourceProductId === produto.sourceProductId);
      if (detalhes.length !== 1) return { completa: false, encontrado: false, erro: 'O detalhe público não corresponde ao produto pesquisado.' };
      return { completa: true, encontrado: true, produto: detalhes[0], ofertas: detalhes[0].ofertas, erro: '' };
    } finally {
      await this.page.goBack({ waitUntil: 'domcontentloaded', timeout: TIMEOUT_RESPOSTA });
      await this.page.locator('input[aria-label="Buscar produtos"]').waitFor({ timeout: TIMEOUT_RESPOSTA });
    }
  }

  async fechar() {
    await this.browser.close();
  }
}

async function criarColetorPublico() {
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' });
    const page = await context.newPage();
    const coletor = new IfontePublicCrawler(browser, page);
    const navegacao = await page.goto(URL_BASE, { waitUntil: 'domcontentloaded', timeout: TIMEOUT_RESPOSTA });
    if (!navegacao || navegacao.status() < 200 || navegacao.status() >= 300) {
      throw new Error(`A página pública da iFonte respondeu HTTP ${navegacao?.status() || 'sem resposta'}.`);
    }
    await page.locator('article.vn-cartao').first().waitFor({ timeout: TIMEOUT_RESPOSTA });
    const resposta = await coletor.aguardarResposta(coletor.chaveLista('', 1));
    if (resposta.erro) throw new Error(resposta.erro);
    return coletor;
  } catch (erro) {
    await browser.close();
    throw erro;
  }
}

module.exports = {
  classificarMarca, parseListaPublica, validarImagemIfonte, IfontePublicCrawler, criarColetorPublico
};
