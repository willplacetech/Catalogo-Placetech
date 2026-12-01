const URL_BASE = 'https://ifonte.com/';
const HOST_IMAGENS = 'cbtxozpvwesjbbqeefmb.supabase.co';
const URL_RPC = `https://${HOST_IMAGENS}/rest/v1/rpc/ifonte_guest_catalog`;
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

function texto(valor) {
  return typeof valor === 'string' || typeof valor === 'number' ? String(valor).trim() : '';
}

function erroHttp(status, mensagem) {
  const erro = new Error(mensagem || `A iFonte respondeu HTTP ${status}.`);
  erro.status = status;
  return erro;
}

function parseListaPublica(data, marca) {
  if (!data || !Array.isArray(data.products) || !Number.isInteger(data.page) ||
      typeof data.has_next !== 'boolean') {
    return {
      completa: false,
      pagina: null,
      temProxima: null,
      produtos: [],
      erros: ['A resposta pública não contém paginação e produtos válidos.']
    };
  }

  const produtos = [];
  const erros = [];
  const ids = new Set();
  let itensForaDaMarca = 0;

  for (const produto of data.products) {
    const nome = texto(produto?.name);
    const sourceProductId = texto(produto?.id);
    if (!nome || !sourceProductId) {
      erros.push('Um produto público não contém nome ou ID.');
      continue;
    }
    if (ids.has(sourceProductId)) {
      erros.push(`ID de produto duplicado na mesma página: ${sourceProductId}.`);
      continue;
    }
    ids.add(sourceProductId);

    const marcaProduto = classificarMarca(nome);
    if (marca && marcaProduto !== marca) {
      itensForaDaMarca++;
      continue;
    }

    if (produto.photo !== undefined && produto.photo !== null && produto.photo !== '' &&
        typeof produto.photo !== 'string') {
      erros.push(`Imagem pública inválida para o produto ${sourceProductId}.`);
    }
    const foto = texto(produto.photo);
    if (foto && !validarImagemIfonte(foto)) {
      erros.push(`Imagem pública inválida para o produto ${sourceProductId}.`);
    }
    if (produto.offers !== undefined && !Array.isArray(produto.offers)) {
      erros.push(`Ofertas inválidas para o produto ${sourceProductId}.`);
    }

    const ofertas = (Array.isArray(produto.offers) ? produto.offers : []).map(oferta => {
      const resultado = {
        condicao: texto(oferta?.condition),
        cor: texto(oferta?.color),
        armazenamento: texto(oferta?.storage),
        preco: Number.isFinite(Number(oferta?.price)) && Number(oferta.price) > 0
          ? Number(oferta.price) : null,
        atualizadoEm: oferta?.updated_at || null
      };
      const sourceOfferId = texto(oferta?.id);
      if (sourceOfferId) resultado.sourceOfferId = sourceOfferId;
      if (!sourceOfferId && !resultado.condicao && !resultado.cor && !resultado.armazenamento) {
        erros.push(`Oferta sem ID ou atributos para o produto ${sourceProductId}.`);
      }
      return resultado;
    });

    produtos.push({
      sourceProductId,
      nome,
      marca: marcaProduto,
      imagem: foto && validarImagemIfonte(foto) ? foto : '',
      precoMinimo: Number.isFinite(Number(produto.min_price)) && Number(produto.min_price) > 0
        ? Number(produto.min_price) : null,
      ofertas
    });
  }

  return {
    completa: data.has_next === false && erros.length === 0,
    pagina: data.page,
    temProxima: data.has_next,
    produtos,
    erros,
    itensForaDaMarca
  };
}

function coberturaVazia() {
  return {
    consultaMarcaCompleta: false,
    catalogoPublicoCompleto: false,
    resultadosBuscaMarca: 0,
    resultadosPublicosDaMarca: 0,
    itensForaDaBuscaMarca: 0,
    itensDaBuscaForaDoCatalogo: 0
  };
}

class IfontePublicCrawler {
  constructor({ chromium, requestApi } = {}) {
    this.chromium = chromium;
    this.requestApi = requestApi;
    this.browser = null;
    this.context = null;
    this.page = null;
    this.apiRequest = null;
    this.apiKeyPublica = '';
    this.paginaInicial = null;
    this.consultaInicial = null;
    this.erroInicializacao = null;
  }

  async _abrirPagina() {
    if (this.page) return;

    try {
      const playwright = this.chromium && this.requestApi
        ? null
        : require('playwright');
      const chromium = this.chromium || playwright.chromium;
      this.requestApi = this.requestApi || playwright.request;
      this.browser = await chromium.launch({ headless: true });
      this.context = await this.browser.newContext({ storageState: undefined });
      this.page = await this.context.newPage();
      this.apiRequest = await this.requestApi.newContext();
      this.page.on('response', response => this.capturarResposta(response));
      await this.page.goto(`${URL_BASE}#/lojista`, {
        waitUntil: 'domcontentloaded',
        timeout: TIMEOUT_RESPOSTA
      });
      await this.page.waitForLoadState('networkidle', { timeout: TIMEOUT_RESPOSTA }).catch(() => {});
      if (this.erroInicializacao) throw this.erroInicializacao;
      if (!this.apiKeyPublica) {
        throw new Error('A vitrine não iniciou uma chamada pública verificável ao catálogo.');
      }
      if (!Number.isInteger(this.paginaInicial) || this.consultaInicial !== '') {
        throw new Error('A chamada pública inicial não demonstrou a primeira página do catálogo.');
      }
    } catch (erro) {
      this.erroInicializacao = erro.status === 429
        ? erro
        : new Error(erro.message || 'Não foi possível iniciar a vitrine pública.');
      await this.fechar();
    }
  }

  capturarResposta(response) {
    let url;
    try { url = new URL(response.url()); } catch { return; }
    if (url.hostname !== HOST_IMAGENS || !url.pathname.endsWith('/rpc/ifonte_guest_catalog')) return;
    if (response.status() === 429) {
      this.erroInicializacao = erroHttp(429, 'A vitrine pública respondeu HTTP 429.');
      return;
    }

    let requisicao;
    let headers;
    try {
      requisicao = response.request().postDataJSON();
      headers = response.request().headers();
    } catch {
      this.erroInicializacao = new Error('A chamada pública não expôs parâmetros verificáveis.');
      return;
    }
    if (Number.isInteger(requisicao?.p_page)) this.paginaInicial = requisicao.p_page;
    if (typeof requisicao?.p_query === 'string') this.consultaInicial = requisicao.p_query;
    const apiKey = headers.apikey || headers['x-api-key'];
    const authorization = headers.authorization || '';
    if (apiKey && (!authorization || authorization === `Bearer ${apiKey}`)) {
      this.apiKeyPublica = apiKey;
    }
    if (response.status() < 200 || response.status() >= 300) {
      this.erroInicializacao = erroHttp(
        response.status(),
        `A vitrine pública respondeu HTTP ${response.status()}.`
      );
      return;
    }

  }

  async _buscarPagina(consulta, pagina, productId) {
    await this._abrirPagina();
    if (this.erroInicializacao) {
      return {
        status: this.erroInicializacao.status || 0,
        erro: this.erroInicializacao.message
      };
    }
    if (!this.apiKeyPublica || !this.apiRequest) {
      return { status: 0, erro: 'Não há transporte público verificável para consultar o catálogo.' };
    }

    const payload = productId ? { p_product: productId } : { p_query: consulta, p_page: pagina };
    try {
      const response = await this.apiRequest.post(URL_RPC, {
        data: payload,
        headers: {
          apikey: this.apiKeyPublica,
          authorization: `Bearer ${this.apiKeyPublica}`,
          'content-type': 'application/json'
        },
        timeout: TIMEOUT_RESPOSTA
      });
      if (!response) return { status: 0, erro: 'A resposta pública da iFonte está ausente.' };
      const status = response.status();
      if (status < 200 || status >= 300) {
        return { status, erro: `A iFonte respondeu HTTP ${status}.` };
      }
      return { status, data: await response.json() };
    } catch (erro) {
      return { status: 0, erro: erro.message || 'Falha ao consultar o catálogo público.' };
    }
  }

  async _listarTodasPaginas(consulta) {
    const produtos = [];
    const ids = new Set();
    await this._abrirPagina();
    if (this.erroInicializacao) {
      if (this.erroInicializacao.status === 429) throw this.erroInicializacao;
      return {
        completa: false,
        produtos: [],
        paginas: 0,
        erro: this.erroInicializacao.message
      };
    }
    if (!Number.isInteger(this.paginaInicial)) {
      return {
        completa: false,
        produtos: [],
        paginas: 0,
        erro: 'A resposta anônima não informou o número da página inicial.'
      };
    }
    let pagina = this.paginaInicial;
    let paginas = 0;

    while (pagina <= MAX_PAGINAS) {
      const resposta = await this._buscarPagina(consulta, pagina);
      if (resposta?.status === 429) {
        throw erroHttp(429, resposta.erro || 'A iFonte respondeu HTTP 429.');
      }
      if (!resposta || resposta.erro) {
        return {
          completa: false,
          produtos: [],
          paginas,
          erro: resposta?.erro || 'A resposta pública da iFonte está ausente.'
        };
      }
      if (resposta.status < 200 || resposta.status >= 300) {
        return {
          completa: false,
          produtos: [],
          paginas,
          erro: `A iFonte respondeu HTTP ${resposta.status}.`
        };
      }

      const parsed = parseListaPublica(resposta.data);
      if (parsed.erros.length > 0 || parsed.pagina !== pagina) {
        return {
          completa: false,
          produtos: [],
          paginas,
          erro: parsed.erros?.[0] || 'A paginação pública não corresponde à página solicitada.'
        };
      }
      for (const produto of parsed.produtos) {
        if (ids.has(produto.sourceProductId)) {
          return {
            completa: false,
            produtos: [],
            paginas,
            erro: `ID de produto repetido entre páginas: ${produto.sourceProductId}.`
          };
        }
        ids.add(produto.sourceProductId);
        produtos.push(produto);
      }
      paginas++;
      if (parsed.temProxima === false) return { completa: true, produtos, paginas, erro: '' };
      pagina++;
    }

    return {
      completa: false,
      produtos: [],
      paginas,
      erro: `A consulta excedeu o limite de ${MAX_PAGINAS} páginas.`
    };
  }

  async listarMarca(marca) {
    if (!MARCAS.includes(marca)) throw new Error('Marca fora do escopo de sincronização.');

    const catalogo = await this._listarTodasPaginas('');
    if (!catalogo.completa) {
      return {
        completa: false,
        paginas: catalogo.paginas,
        produtos: [],
        cobertura: coberturaVazia(),
        erro: catalogo.erro
      };
    }

    const resultadosBusca = new Map();
    let paginas = catalogo.paginas;
    for (const consulta of CONSULTAS_MARCA[marca]) {
      const busca = await this._listarTodasPaginas(consulta);
      paginas += busca.paginas;
      if (!busca.completa) {
        return {
          completa: false,
          paginas,
          produtos: [],
          cobertura: coberturaVazia(),
          erro: busca.erro
        };
      }
      for (const produto of busca.produtos) {
        if (produto.marca !== marca) {
          return {
            completa: false,
            paginas,
            produtos: [],
            cobertura: coberturaVazia(),
            erro: `A busca "${consulta}" retornou um produto fora da marca ${marca}.`
          };
        }
        resultadosBusca.set(produto.sourceProductId, produto);
      }
    }

    const catalogoDaMarca = catalogo.produtos.filter(produto => produto.marca === marca);
    const idsCatalogo = new Set(catalogoDaMarca.map(produto => produto.sourceProductId));
    const idsBusca = new Set(resultadosBusca.keys());
    const itensForaDaBuscaMarca = [...idsCatalogo].filter(id => !idsBusca.has(id)).length;
    const itensDaBuscaForaDoCatalogo = [...idsBusca].filter(id => !idsCatalogo.has(id)).length;
    const cobertura = {
      consultaMarcaCompleta: true,
      catalogoPublicoCompleto: true,
      resultadosBuscaMarca: idsBusca.size,
      resultadosPublicosDaMarca: idsCatalogo.size,
      itensForaDaBuscaMarca,
      itensDaBuscaForaDoCatalogo
    };
    const completa = cobertura.resultadosBuscaMarca === cobertura.resultadosPublicosDaMarca &&
      itensForaDaBuscaMarca === 0 && itensDaBuscaForaDoCatalogo === 0;

    return {
      completa,
      paginas,
      produtos: completa ? catalogoDaMarca : [],
      cobertura,
      erro: completa ? '' : 'A lista de buscas não corresponde ao conjunto público da marca.'
    };
  }

  async detalharProduto(produto) {
    const sourceProductId = texto(produto?.sourceProductId);
    if (!sourceProductId) return { completa: false, encontrado: false, erro: 'ID público do produto ausente.' };
    const resposta = await this._buscarPagina('', null, sourceProductId);
    if (resposta?.status === 429) {
      throw erroHttp(429, resposta.erro || 'A iFonte respondeu HTTP 429.');
    }
    if (!resposta || resposta.erro || resposta.status < 200 || resposta.status >= 300) {
      return {
        completa: false,
        encontrado: false,
        erro: resposta?.erro || `A iFonte respondeu HTTP ${resposta?.status || 0}.`
      };
    }
    const parsed = parseListaPublica(resposta.data);
    if (!parsed.completa || parsed.produtos.length !== 1 ||
        parsed.produtos[0].sourceProductId !== sourceProductId) {
      return { completa: false, encontrado: false, erro: 'O detalhe público não corresponde ao ID solicitado.' };
    }
    return { completa: true, encontrado: true, produto: parsed.produtos[0], ofertas: parsed.produtos[0].ofertas, erro: '' };
  }

  async fechar() {
    if (this.apiRequest) {
      const apiRequest = this.apiRequest;
      this.apiRequest = null;
      await apiRequest.dispose().catch(() => {});
    }
    if (this.browser) {
      const browser = this.browser;
      this.browser = null;
      this.context = null;
      this.page = null;
      await browser.close().catch(() => {});
    }
  }
}

async function criarColetorPublico() {
  return new IfontePublicCrawler();
}

module.exports = {
  classificarMarca,
  validarImagemIfonte,
  parseListaPublica,
  IfontePublicCrawler,
  criarColetorPublico
};
