const URL_BASE = 'https://ifonte.com/';
const { criarChromiumIfonte } = require('./ifonteBrowser');
const HOST_IMAGENS = 'cbtxozpvwesjbbqeefmb.supabase.co';
const MARCAS = ['Apple', 'Xiaomi', 'Garmin'];
const CONSULTAS_MARCA = {
  Apple: ['Apple', 'iPhone', 'iPad', 'MacBook', 'Mac mini', 'Mac Studio', 'iMac', 'Apple Watch', 'AirPods', 'AirTag', 'HomePod',
    'Magic Keyboard', 'Magic Mouse', 'Magic Trackpad'],
  Xiaomi: ['Xiaomi', 'Redmi', 'POCO'],
  Garmin: ['Garmin']
};
const LIMITE_RESULTADOS_VITRINE = 20;
const MAX_ROLAGENS = 30;
const TIMEOUT_RESPOSTA = 20000;
const PAUSA_POLITA_BASE_MS = Number(process.env.IFONTE_POLITE_DELAY_MS || 0);

function classificarMarca(nome) {
  const valor = String(nome || '').trim().toLowerCase();
  if (/^(apple|iphone|ipad|macbook|mac mini|mac studio|imac|airpods|airtag|homepod|magic keyboard|magic mouse|magic trackpad)\b/.test(valor) ||
      /^teclado\b.*\bipad\b/.test(valor)) return 'Apple';
  if (/^(?:(?:tablet)\s+)?(?:xiaomi|redmi|poco)\b/.test(valor) ||
      /^smart band\s+xiaomi\b/.test(valor)) return 'Xiaomi';
  if (/^(?:gps\s+)?garmin\b/.test(valor) || /^sonar\b.*\bgarmin\b/.test(valor)) return 'Garmin';
  return null;
}

function validarImagemIfonte(valor) {
  try {
    const url = new URL(String(valor || ''));
    if (url.protocol !== 'https:') return false;
    return (url.hostname === HOST_IMAGENS &&
      url.pathname.startsWith('/storage/v1/object/public/produtos/')) ||
      (url.hostname === 'ifonte.com' && url.pathname.startsWith('/imagens/migradas/'));
  } catch {
    return false;
  }
}

function texto(valor) {
  return typeof valor === 'string' || typeof valor === 'number' ? String(valor).trim() : '';
}

function normalizarBusca(valor) {
  return texto(valor).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function parsePrecoBRL(valor) {
  const textoPreco = texto(valor).replace(/\u00a0/g, ' ');
  const match = textoPreco.match(/-?[\d.]+,\d{2}/);
  if (!match) return null;
  const preco = Number(match[0].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(preco) && preco > 0 ? preco : null;
}

function extrairCartoesDOM(cartoes) {
  return cartoes.map(cartao => {
    const imagem = cartao.querySelector('.vn-foto img');
    return {
      nome: cartao.querySelector('h3')?.textContent?.trim() || '',
      imagem: imagem?.currentSrc || imagem?.src || '',
      precoTexto: cartao.querySelector('.vn-preco')?.textContent?.trim() || ''
    };
  });
}

function extrairEstadoListaDOM(main) {
  const categoriaSelect = main.querySelector('.guest-filters select[aria-label="Categoria"]');
  const condicaoSelect = main.querySelector('.guest-filters select[aria-label="Condição"]');
  const busca = main.querySelector('.vn-busca-campo');
  const textoMain = main.innerText || main.textContent || '';
  const produtos = [...main.querySelectorAll('.vn-grade > article.vn-cartao:not(.vn-oferta)')]
    .map(cartao => {
      const imagem = cartao.querySelector('.vn-foto img');
      return {
        nome: cartao.querySelector('h3')?.textContent?.trim() || '',
        imagem: imagem?.currentSrc || imagem?.src || '',
        precoTexto: cartao.querySelector('.vn-preco')?.textContent?.trim() || ''
      };
    });
  const continuacao = [...main.querySelectorAll('button, a')]
    .filter(elemento => {
      const rotulo = `${elemento.innerText || elemento.textContent || ''} ${elemento.getAttribute('aria-label') || ''}`;
      return elemento.getClientRects().length > 0 &&
        /carregar mais|ver mais resultados|mostrar mais|próxima página|next page|load more/i.test(rotulo);
    })
    .map(elemento => elemento.innerText?.trim() || elemento.getAttribute('aria-label') || '');

  return {
    consulta: busca?.value || '',
    categoria: categoriaSelect?.selectedOptions?.[0]?.textContent?.trim() || '',
    condicao: condicaoSelect?.selectedOptions?.[0]?.textContent?.trim() || '',
    produtos,
    semResultados: /nenhum produto encontrado com estes filtros/i.test(textoMain),
    erro429: /(?:http\s*)?429|muitas solicitações|too many requests/i.test(textoMain),
    continuacao
  };
}

function extrairDetalhesDOM(main) {
  const ofertas = [...main.querySelectorAll('article.vn-cartao.vn-oferta')].map(oferta => ({
    descricao: oferta.querySelector('h3')?.textContent?.trim() || '',
    precoTexto: oferta.querySelector('.vn-oferta-preco b')?.textContent?.trim() || '',
    sourceOfferId: oferta.getAttribute('data-offer-id') || oferta.getAttribute('data-id') || ''
  }));
  const imagem = main.querySelector('.vn-foto img');

  return {
    nome: main.querySelector('h1')?.textContent?.trim() || '',
    imagem: imagem?.currentSrc || imagem?.src || '',
    ofertas
  };
}

function parseOfertaIfonte(descricao, precoTexto, nomeProduto) {
  const textoDescricao = texto(descricao);
  const nome = texto(nomeProduto);
  const restante = normalizarBusca(textoDescricao).startsWith(normalizarBusca(nome))
    ? textoDescricao.slice(nome.length).replace(/^\s*[-–—]\s*/, '')
    : textoDescricao.split(/\s+[-–—]\s+/).slice(1).join(' - ');
  const atributos = restante.split(/\s*[-–—]\s*/).map(item => item.trim()).filter(Boolean);
  const indiceCondicao = atributos.findIndex(item =>
    /^(novo|seminovo|cpo|usado|recondicionado)$/i.test(item));
  const indiceArmazenamento = atributos.findIndex(item =>
    /\b\d+(?:[.,]\d+)?\s?(?:GB|TB)\b|\b\d+\s?RAM\b/i.test(item));
  const cor = atributos.filter((_, indice) =>
    indice !== indiceCondicao && indice !== indiceArmazenamento).join(' - ');

  return {
    condicao: indiceCondicao < 0 ? '' : atributos[indiceCondicao],
    cor,
    armazenamento: indiceArmazenamento < 0 ? '' : atributos[indiceArmazenamento],
    preco: parsePrecoBRL(precoTexto)
  };
}

function erroHttp(status, mensagem) {
  const erro = new Error(mensagem || `A iFonte respondeu HTTP ${status}.`);
  erro.status = status;
  return erro;
}

function motivoBloqueioAlvo({ titulo = '', textoCorpo = '' } = {}) {
  const conjunto = `${titulo}\n${textoCorpo}`;
  if (/vercel security checkpoint|security checkpoint/i.test(conjunto)) {
    return 'A página pública exibiu o checkpoint de segurança da hospedagem; a vitrine não foi carregada.';
  }
  if (/this domain has expired|domain has expired/i.test(conjunto)) {
    return 'O domínio público da iFonte está em expiração/parking; a vitrine não foi carregada.';
  }
  return null;
}

function chaveCartao(produto) {
  return `${normalizarBusca(produto.nome)}|${texto(produto.imagem)}`;
}

function mesclarDetalhesProduto(anterior, atual) {
  const { imagem: imagemAnterior, avisoImagem: avisoAnterior, ...dadosAnteriores } = anterior;
  const { imagem: imagemAtual, avisoImagem: avisoAtual, ...dadosAtuais } = atual;
  if (JSON.stringify(dadosAnteriores) !== JSON.stringify(dadosAtuais)) return null;

  const imagens = [imagemAnterior, imagemAtual].filter(validarImagemIfonte);
  const imagensUnicas = [...new Set(imagens)];
  const avisos = [...new Set([avisoAnterior, avisoAtual].filter(Boolean))];
  if (imagensUnicas.length > 1) {
    avisos.push('Imagens públicas divergentes; imagem omitida para revisão.');
  }
  const imagem = imagensUnicas.length === 1 ? imagensUnicas[0] : '';
  return {
    ...dadosAtuais,
    imagem,
    ...(avisos.length ? { avisoImagem: avisos.join(' ') } : {})
  };
}

function chaveOferta(oferta) {
  return oferta.sourceOfferId
    ? `id:${oferta.sourceOfferId}`
    : `atributos:${JSON.stringify([
      normalizarBusca(oferta.condicao),
      normalizarBusca(oferta.cor),
      normalizarBusca(oferta.armazenamento)
    ])}`;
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

function failureCodeFor(error) {
  if (error?.failureCode) return error.failureCode;
  if (error?.status === 429) return 'RATE_LIMITED';
  if (error?.status === 404) return 'SOURCE_UNAVAILABLE';
  if (/limite|resultado/i.test(error?.message || '')) return 'RESULT_LIMIT';
  if (/ambig|duplicad|identidade|id público/i.test(error?.message || '')) return 'AMBIGUOUS_IDENTITY';
  if (/preço|imagem|incomplet|produto sem marca|cartão .*não reapareceu/i.test(error?.message || '')) {
    return 'INVALID_PRODUCT';
  }
  if (/checkpoint|domain has expired|expirad|parking/i.test(error?.message || '')) return 'TARGET_BLOCKED';
  if (/cobertura|categoria|condição/i.test(error?.message || '')) return 'COVERAGE_INCOMPLETE';
  return 'COLLECTION_FAILED';
}

function anotarErroColeta(error, scope) {
  const erro = error instanceof Error ? error : new Error(String(error));
  erro.failureCode = failureCodeFor(erro);
  erro.scope = {
    query: texto(scope?.query),
    category: texto(scope?.category),
    condition: texto(scope?.condition),
    observedResults: Number.isInteger(scope?.observedResults) && scope.observedResults >= 0
      ? scope.observedResults : 0,
    resultLimit: LIMITE_RESULTADOS_VITRINE
  };
  return erro;
}

class IfontePublicCrawler {
  constructor({ chromium, allowProductFailures = false, pausaMs = PAUSA_POLITA_BASE_MS } = {}) {
    bloquearColetaIfonte();
    this.chromium = chromium;
    this.allowProductFailures = allowProductFailures;
    this.pausaBase = Number.isFinite(Number(pausaMs)) && Number(pausaMs) >= 0
      ? Number(pausaMs) : 0;
    this.browser = null;
    this.context = null;
    this.page = null;
    this.detalhesPorId = new Map();
    this.cartoesPorChave = new Map();
    this.cartoesFalhosPorChave = new Map();
    this.falhasDeProduto = [];
    this.catalogoPublicoPorMarca = null;
    this.paginasCatalogo = 0;
  }

  async _pausar(milisegundos = this.pausaBase) {
    const base = Number.isFinite(Number(milisegundos)) && Number(milisegundos) > 0
      ? Number(milisegundos) : 0;
    if (!base) return;
    const valor = base + Math.floor(Math.random() * 600);
    if (this.page && typeof this.page.waitForTimeout === 'function') {
      await this.page.waitForTimeout(valor);
      return;
    }
    await new Promise(resolver => setTimeout(resolver, valor));
  }

  async _abrirPagina() {
    if (this.page) return;

    try {
      const chromium = this.chromium || criarChromiumIfonte();
      this.browser = await chromium.launch({ headless: true });
      this.context = await this.browser.newContext();
      this.page = await this.context.newPage();
      await this.page.goto(`${URL_BASE}#/lojista`, {
        waitUntil: 'domcontentloaded',
        timeout: TIMEOUT_RESPOSTA
      });

      const consentimento = this.page.getByRole('button', { name: /só o essencial/i });
      if (await consentimento.count() && await consentimento.isVisible()) {
        await consentimento.click();
      }

      const bloqueio = await this._detectarBloqueioFrontal();
      if (bloqueio) {
        const erro = new Error(bloqueio);
        erro.failureCode = 'TARGET_BLOCKED';
        throw erro;
      }

      await this.page.locator('.vn-busca-campo').waitFor({
        state: 'visible',
        timeout: TIMEOUT_RESPOSTA
      }).catch(() => {
        console.warn('Aviso: elemento .vn-busca-campo não encontrado na página iFonte; continuando coleta...');
      });

      await this.page.locator('.guest-filters select[aria-label="Categoria"]').waitFor({
        state: 'visible',
        timeout: TIMEOUT_RESPOSTA
      }).catch(() => {
        console.warn('Aviso: elemento .guest-filters não encontrado na página iFonte; continuando coleta...');
      });
    } catch (erro) {
      throw erro;
    }
  }

  async _detectarBloqueioFrontal() {
    const titulo = await this.page.title().catch(() => '');
    const textoCorpo = await this.page.locator('body')
      .innerText({ timeout: 3000 })
      .catch(() => '');
    return motivoBloqueioAlvo({ titulo, textoCorpo });
  }

  async _listarCategorias() {
    const categorias = await this.page.locator('main button.cat .cat-nome').allTextContents();
    const resultado = categorias.map(texto).filter(Boolean);
    if (!resultado.length) return [];
    return resultado;
  }

  async _listarCondicoes() {
    const condicoes = await this.page
      .locator('.guest-filters select[aria-label="Condição"] option')
      .allTextContents();
    const resultado = condicoes.map(texto).filter(rotulo => rotulo && rotulo !== 'Todos');
    if (!resultado.length) return [];
    return resultado;
  }

  async _selecionarCategoria(categoria) {
    if (categoria === 'Todas') {
      try {
        await this.page.locator('.guest-filters select[aria-label="Categoria"]').selectOption({ label: 'Todas' });
      } catch (e) {
        console.warn('Aviso: não foi possível selecionar categoria "Todas"; prosseguindo sem filtro de categoria.');
      }
      return;
    }

    try {
      const botao = this.page.locator('main button.cat').filter({ hasText: categoria });
      if (await botao.count() !== 1) {
        console.warn(`Aviso: categoria pública "${categoria}" não encontrada; prosseguindo sem filtro específico.`);
        return;
      }
      await botao.click();
    } catch (e) {
      console.warn(`Aviso: não foi possível selecionar categoria "${categoria}"; prosseguindo sem filtro específico.`);
    }
  }

  async _aguardarBusca(consulta, categoria, condicao) {
    await this.page.waitForFunction(({ consultaEsperada, categoriaEsperada, condicaoEsperada }) => {
      const main = document.querySelector('main');
      if (!main) return false;
      const busca = main.querySelector('.vn-busca-campo');
      const categoria = main.querySelector('.guest-filters select[aria-label="Categoria"]');
      const condicao = main.querySelector('.guest-filters select[aria-label="Condição"]');
      const produtos = [...main.querySelectorAll('.vn-grade > article.vn-cartao:not(.vn-oferta)')];
      const textoMain = main.innerText || main.textContent || '';
      const semResultados = /nenhum produto encontrado com estes filtros/i.test(textoMain);
      const correspondeConsulta = produtos.some(produto => {
        const nome = produto.querySelector('h3')?.textContent || '';
        const normalizar = valor => String(valor).normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '').toLowerCase();
        return normalizar(nome).includes(normalizar(consultaEsperada));
      });
      const estadoValido = busca?.value === consultaEsperada &&
        categoria?.selectedOptions?.[0]?.textContent?.trim() === categoriaEsperada &&
        condicao?.selectedOptions?.[0]?.textContent?.trim() === condicaoEsperada &&
        (produtos.length ? (!consultaEsperada || correspondeConsulta) : semResultados);
      if (!estadoValido) return false;

      const assinatura = JSON.stringify({
        consultaEsperada,
        categoriaEsperada,
        condicaoEsperada,
        produtos: produtos.map(produto => produto.querySelector('h3')?.textContent?.trim() || ''),
        semResultados
      });
      const estado = window.__ifonteEstadoBusca || { assinatura: '', estavel: 0 };
      if (estado.assinatura === assinatura) estado.estavel++;
      else {
        estado.assinatura = assinatura;
        estado.estavel = 1;
      }
      window.__ifonteEstadoBusca = estado;
      return estado.estavel >= 2;
    }, {
      consultaEsperada: consulta,
      categoriaEsperada: categoria,
      condicaoEsperada: condicao
    }, { timeout: TIMEOUT_RESPOSTA, polling: 250 });
  }

  async _lerEstadoLista() {
    return this.page.locator('main').evaluate(extrairEstadoListaDOM);
  }

  async _buscarEscopo(consulta, categoria, condicao) {
    try {
      return await this._buscarNaInterface(consulta, categoria, condicao);
    } catch (error) {
      throw anotarErroColeta(error, {
        query: consulta,
        category: categoria,
        condition: condicao,
        observedResults: error?.scope?.observedResults
      });
    }
  }

  async _processarEscopo(marca, consulta, categoria, condicao, cartoes, idsEncontrados = null) {
    try {
      return await this._processarCartoes(marca, consulta, categoria, condicao, cartoes, idsEncontrados);
    } catch (error) {
      throw anotarErroColeta(error, {
        query: consulta,
        category: categoria,
        condition: condicao,
        observedResults: cartoes.length
      });
    }
  }

  async _buscarNaInterface(consulta, categoria = 'Todas', condicao = 'Todos') {
    await this._abrirPagina();
    await this._pausar();
    await this._selecionarCategoria('Todas');
    try {
      await this.page.locator('.guest-filters select[aria-label="Condição"]').selectOption({ label: 'Todos' });
    } catch (e) {
      console.warn('Aviso: não foi possível selecionar condição "Todos"; prosseguindo sem filtro de condição.');
    }
    await this.page.locator('.vn-busca-campo').fill(consulta);
    await this.page.locator('.vn-busca-campo').press('Enter');
    if (categoria !== 'Todas') await this._selecionarCategoria(categoria);
    if (condicao !== 'Todos') {
      try {
        await this.page.locator('.guest-filters select[aria-label="Condição"]').selectOption({ label: condicao });
      } catch (e) {
        console.warn('Aviso: não foi possível selecionar condição "' + condicao + '"; prosseguindo sem filtro de condição.');
      }
    }

    await this._aguardarBusca(consulta, categoria, condicao);
    let estado = await this._lerEstadoLista();
    if (estado.erro429) throw erroHttp(429, 'A vitrine pública sinalizou limite de requisições.');
    let altura = await this.page.evaluate(() => document.body.scrollHeight);
    let rolagensEstaveis = 0;
    for (let tentativa = 0; tentativa < MAX_ROLAGENS; tentativa++) {
      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await this.page.waitForTimeout(350);
      const seguinte = await this._lerEstadoLista();
      if (seguinte.erro429) throw erroHttp(429, 'A vitrine pública sinalizou limite de requisições.');
      const novaAltura = await this.page.evaluate(() => document.body.scrollHeight);
      rolagensEstaveis = seguinte.produtos.length === estado.produtos.length && novaAltura === altura
        ? rolagensEstaveis + 1
        : 0;
      estado = seguinte;
      altura = novaAltura;
      if (rolagensEstaveis >= 2) break;
      if (tentativa === MAX_ROLAGENS - 1) {
        throw new Error('A rolagem da vitrine não estabilizou dentro do limite seguro.');
      }
    }

    if (estado.consulta !== consulta || estado.categoria !== categoria || estado.condicao !== condicao) {
      throw new Error('A interface pública não aplicou os filtros solicitados.');
    }
    if (estado.continuacao.length) {
      throw new Error(`A vitrine indicou continuação não coletada: ${estado.continuacao[0]}.`);
    }
    if (!estado.produtos.length && !estado.semResultados) {
      throw new Error(`A busca "${consulta}" não confirmou resultados nem estado vazio.`);
    }
    if (consulta && estado.produtos.length &&
        !estado.produtos.some(produto => normalizarBusca(produto.nome).includes(normalizarBusca(consulta)))) {
      throw new Error(`A busca "${consulta}" manteve resultados incompatíveis com o filtro.`);
    }

    return { completa: true, produtos: estado.produtos };
  }

  async _detalharCartao(cartao, consulta, categoria, condicao) {
    const seletorCartao = 'main .vn-grade > article.vn-cartao:not(.vn-oferta)';
    let detalhe;
    let erro;

    try {
      await this._pausar();
      const { locator: cartaoLocator, cartao: cartaoAtual } =
        await this._garantirCartaoCarregado(cartao, consulta, categoria, condicao);
      await cartaoLocator.locator('button.vn-cartao-abrir').click();
      await this.page.waitForFunction(() =>
        /^#\/lojista\/produtos\/[^/?#]+/.test(window.location.hash),
      null, { timeout: TIMEOUT_RESPOSTA });
      await this.page.locator('main h1').waitFor({
        state: 'visible',
        timeout: TIMEOUT_RESPOSTA
      });
      await this.page.locator('main article.vn-cartao.vn-oferta').first().waitFor({
        state: 'visible',
        timeout: TIMEOUT_RESPOSTA
      });

      const identificador = new URL(this.page.url()).hash.match(/^#\/lojista\/produtos\/([^/?#]+)/);
      if (!identificador) throw new Error(`ID público ausente para "${cartao.nome}".`);
      const sourceProductId = decodeURIComponent(identificador[1]).trim();
      const dados = await this.page.locator('main').evaluate(extrairDetalhesDOM);
      if (!sourceProductId || !dados.nome || normalizarBusca(dados.nome) !== normalizarBusca(cartao.nome)) {
        throw new Error(`O detalhe público não corresponde ao cartão "${cartao.nome}".`);
      }

      const ofertasPorIdentidade = new Map();
      for (const ofertaFonte of dados.ofertas) {
        const sourceOfferId = texto(ofertaFonte.sourceOfferId);
        const oferta = parseOfertaIfonte(ofertaFonte.descricao, ofertaFonte.precoTexto, dados.nome);
        if (sourceOfferId) oferta.sourceOfferId = sourceOfferId;
        if (!Number.isFinite(oferta.preco) || oferta.preco <= 0) {
          throw new Error(`Preço público inválido para "${dados.nome}".`);
        }
        const identidade = chaveOferta(oferta);
        if (!sourceOfferId && !oferta.condicao && !oferta.cor && !oferta.armazenamento) {
          throw new Error(`Oferta pública sem atributos para "${dados.nome}".`);
        }
        const anterior = ofertasPorIdentidade.get(identidade);
        if (!anterior || oferta.preco < anterior.preco) ofertasPorIdentidade.set(identidade, oferta);
      }
      if (!ofertasPorIdentidade.size) {
        throw new Error(`O detalhe público não apresentou ofertas para "${dados.nome}".`);
      }

      const imagensInformadas = [cartaoAtual.imagem, dados.imagem].map(texto).filter(Boolean);
      const imagensValidas = imagensInformadas.filter(validarImagemIfonte);
      const imagensValidasUnicas = [...new Set(imagensValidas)];
      const imagem = imagensValidasUnicas.length === 1 ? imagensValidasUnicas[0] : '';
      const avisosImagem = [];
      if (imagensValidas.length !== imagensInformadas.length) {
        avisosImagem.push('URL de imagem pública inválida; imagem descartada para revisão.');
      }
      if (imagensValidasUnicas.length > 1) {
        avisosImagem.push('Imagens públicas divergentes; imagem omitida para revisão.');
      }
      if (!imagensInformadas.length) {
        avisosImagem.push('Imagem pública ausente; produto seguirá sem imagem para revisão.');
      }
      const precoMinimo = parsePrecoBRL(cartaoAtual.precoTexto);
      const menorOferta = Math.min(...[...ofertasPorIdentidade.values()].map(oferta => oferta.preco));
      detalhe = {
        sourceProductId,
        nome: dados.nome,
        marca: classificarMarca(dados.nome),
        imagem,
        ...(avisosImagem.length ? { avisoImagem: avisosImagem.join(' ') } : {}),
        precoMinimo: precoMinimo || menorOferta,
        ofertas: [...ofertasPorIdentidade.values()]
          .sort((a, b) => chaveOferta(a).localeCompare(chaveOferta(b)))
      };
    } catch (falha) {
      erro = falha;
    } finally {
      if (/^#\/lojista\/produtos\//.test(new URL(this.page.url()).hash)) {
        await this.page.getByRole('button', { name: 'Voltar', exact: true }).click();
        await this._aguardarBusca(consulta, categoria, condicao);
      }
    }

    if (erro) throw erro;
    return detalhe;
  }

  async _garantirCartaoCarregado(cartaoEsperado, consulta, categoria, condicao) {
    const cartoes = this.page.locator('main .vn-grade > article.vn-cartao:not(.vn-oferta)');
    const chaveEsperada = chaveCartao(cartaoEsperado);
    const nomeEsperado = normalizarBusca(cartaoEsperado.nome);
    const precoEsperado = parsePrecoBRL(cartaoEsperado.precoTexto);

    const encontrar = async () => {
      const cartoesRenderizados = await cartoes.evaluateAll(elementos =>
        elementos.map((elemento, indice) => {
          const imagem = elemento.querySelector('.vn-foto img');
          return {
            indice,
            nome: elemento.querySelector('h3')?.textContent?.trim() || '',
            imagem: imagem?.currentSrc || imagem?.src || '',
            precoTexto: elemento.querySelector('.vn-preco')?.textContent?.trim() || ''
          };
        }));
      const mesmoNome = cartoesRenderizados.filter(atual =>
        normalizarBusca(atual.nome) === nomeEsperado);
      const correspondencias = mesmoNome.filter(atual =>
        parsePrecoBRL(atual.precoTexto) === precoEsperado);
      if (correspondencias.length > 1) {
        const exatas = correspondencias.filter(atual => chaveCartao(atual) === chaveEsperada);
        if (exatas.length !== 1) {
          throw new Error(`Mais de um cartão corresponde a "${cartaoEsperado.nome}" na lista pública.`);
        }
        return exatas[0];
      }
      if (correspondencias.length === 1) return correspondencias[0];
      if (mesmoNome.length === 1) return mesmoNome[0];
      if (mesmoNome.length > 1) {
        throw new Error(`Mais de um cartão com o nome "${cartaoEsperado.nome}" apareceu na lista pública.`);
      }
      return null;
    };

    for (let tentativa = 0; tentativa <= MAX_ROLAGENS; tentativa++) {
      const correspondencia = await encontrar();
      if (correspondencia) {
        return {
          locator: cartoes.nth(correspondencia.indice),
          cartao: correspondencia
        };
      }
      if (tentativa === MAX_ROLAGENS) break;

      await this.page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await this.page.waitForTimeout(350);
      const estado = await this._lerEstadoLista();
      if (estado.erro429) throw erroHttp(429, 'A vitrine pública sinalizou limite de requisições.');
    }

    await this._buscarNaInterface(consulta, categoria, condicao);
    const correspondenciaRecarregada = await encontrar();
    if (correspondenciaRecarregada) {
      return {
        locator: cartoes.nth(correspondenciaRecarregada.indice),
        cartao: correspondenciaRecarregada
      };
    }

    throw new Error(`O cartão "${cartaoEsperado.nome}" não reapareceu na lista pública após a navegação.`);
  }

  async _processarCartoes(marca, consulta, categoria, condicao, cartoes, idsEncontrados = null) {
    for (let indice = 0; indice < cartoes.length; indice++) {
      const cartao = cartoes[indice];
      const marcaCartao = classificarMarca(cartao.nome);
      if (!cartao.nome) {
        throw new Error('A vitrine pública apresentou um cartão sem nome.');
      }
      if (!marca && !MARCAS.includes(marcaCartao)) continue;
      const chave = chaveCartao(cartao);
      if (this.cartoesFalhosPorChave.has(chave)) continue;
      if (marca && marcaCartao !== marca) {
        const mensagem = `A busca "${consulta}" retornou "${cartao.nome}" sem identidade confirmada da marca ${marca}.`;
        if (!this.allowProductFailures) throw new Error(mensagem);
        const falha = {
          brand: marca,
          name: cartao.nome,
          failureCode: 'INVALID_PRODUCT',
          message: mensagem
        };
        this.cartoesFalhosPorChave.set(chave, falha);
        this.falhasDeProduto.push(falha);
        continue;
      }
      const anterior = this.cartoesPorChave.get(chave);
      if (anterior) {
        // O detalhe reúne as ofertas; o preço agregado do cartão pode variar conforme o filtro.
        if (idsEncontrados) idsEncontrados.add(anterior.detalhe.sourceProductId);
        continue;
      }

      let detalhe;
      try {
        detalhe = await this._detalharCartao(cartao, consulta, categoria, condicao);
        if (!detalhe?.sourceProductId || detalhe.marca !== marcaCartao ||
            normalizarBusca(detalhe.nome) !== normalizarBusca(cartao.nome)) {
          throw new Error(`ID ou marca do detalhe público inválido para "${cartao.nome}".`);
        }
        if (typeof detalhe.imagem !== 'string' || !validarImagemIfonte(detalhe.imagem)) {
          detalhe = {
            ...detalhe,
            imagem: '',
            avisoImagem: detalhe.avisoImagem ||
              'Imagem pública inválida ou ausente; produto seguirá sem imagem para revisão.'
          };
        }
        if (parsePrecoBRL(cartao.precoTexto) === null || !Array.isArray(detalhe.ofertas) ||
            !detalhe.ofertas.length || !Number.isFinite(detalhe.precoMinimo) || detalhe.precoMinimo <= 0) {
          throw new Error(`Dados públicos incompletos para "${cartao.nome}".`);
        }
      } catch (error) {
        const erro = anotarErroColeta(error, {
          query: consulta,
          category: categoria,
          condition: condicao,
          observedResults: cartoes.length
        });
        if (!this.allowProductFailures || erro.failureCode !== 'INVALID_PRODUCT') throw erro;
        const falha = {
          brand: marcaCartao,
          name: cartao.nome,
          failureCode: erro.failureCode,
          message: erro.message
        };
        this.cartoesFalhosPorChave.set(chave, falha);
        this.falhasDeProduto.push(falha);
        continue;
      }

      const produtoAnterior = this.detalhesPorId.get(detalhe.sourceProductId);
      if (produtoAnterior) {
        const mesclado = mesclarDetalhesProduto(produtoAnterior, detalhe);
        if (!mesclado) {
          throw new Error(`O ID público ${detalhe.sourceProductId} possui dados divergentes entre filtros.`);
        }
        detalhe = mesclado;
      }
      this.cartoesPorChave.set(chave, { cartao, detalhe });
      this.detalhesPorId.set(detalhe.sourceProductId, detalhe);
      if (idsEncontrados) idsEncontrados.add(detalhe.sourceProductId);
    }
  }

  async _coletarConsulta(consulta, marca, categorias, condicoes, idsEncontrados) {
    const base = await this._buscarEscopo(consulta, 'Todas', 'Todos');
    if (!base.completa) {
      throw anotarErroColeta(new Error(base.erro || `A busca "${consulta}" não foi concluída.`), {
        query: consulta,
        category: 'Todas',
        condition: 'Todos',
        observedResults: base.produtos?.length
      });
    }
    if (base.produtos.length !== LIMITE_RESULTADOS_VITRINE) {
      await this._processarEscopo(marca, consulta, 'Todas', 'Todos', base.produtos, idsEncontrados);
      return 1;
    }

    if (!categorias.length) {
      throw anotarErroColeta(new Error(`A busca "${consulta}" atingiu o limite sem categorias para particionar.`), {
        query: consulta,
        category: 'Todas',
        condition: 'Todos',
        observedResults: base.produtos.length
      });
    }
    const idsDaBusca = new Set(base.produtos.map(chaveCartao));
    const idsPorCategoria = new Set();
    let buscas = 1;

    for (const categoria of categorias) {
      const resultadoCategoria = await this._buscarEscopo(consulta, categoria, 'Todos');
      buscas++;
      if (!resultadoCategoria.completa) {
        throw anotarErroColeta(new Error(`A categoria "${categoria}" não pôde ser validada para a busca "${consulta}".`), {
          query: consulta,
          category: categoria,
          condition: 'Todos',
          observedResults: resultadoCategoria.produtos?.length
        });
      }

      let grupos = [{ produtos: resultadoCategoria.produtos, condicao: 'Todos' }];
      if (resultadoCategoria.produtos.length === LIMITE_RESULTADOS_VITRINE) {
        grupos = [];
        const encontradosPorCondicao = new Set();
        for (const condicao of condicoes) {
          const resultadoCondicao = await this._buscarEscopo(consulta, categoria, condicao);
          buscas++;
          if (!resultadoCondicao.completa ||
              resultadoCondicao.produtos.length === LIMITE_RESULTADOS_VITRINE) {
            throw anotarErroColeta(new Error(`A combinação "${categoria}/${condicao}" continua no limite de resultados.`), {
              query: consulta,
              category: categoria,
              condition: condicao,
              observedResults: resultadoCondicao.produtos?.length
            });
          }
          grupos.push({ produtos: resultadoCondicao.produtos, condicao });
          for (const produto of resultadoCondicao.produtos) encontradosPorCondicao.add(chaveCartao(produto));
        }
        for (const produto of resultadoCategoria.produtos) {
          if (!encontradosPorCondicao.has(chaveCartao(produto))) {
            throw anotarErroColeta(new Error(`As condições não cobriram todos os resultados de "${categoria}".`), {
              query: consulta,
              category: categoria,
              condition: 'Todos',
              observedResults: resultadoCategoria.produtos.length
            });
          }
        }
      }

      for (const grupo of grupos) {
        for (const produto of grupo.produtos) idsPorCategoria.add(chaveCartao(produto));
        await this._processarEscopo(
          marca,
          consulta,
          categoria,
          grupo.condicao,
          grupo.produtos,
          idsEncontrados
        );
      }
    }

    for (const identidade of idsDaBusca) {
      if (!idsPorCategoria.has(identidade)) {
        throw new Error(`As categorias públicas não cobriram todos os resultados de "${consulta}".`);
      }
    }
    return buscas;
  }

  async _coletarCatalogoPorCategorias() {
    if (this.catalogoPublicoPorMarca) {
      return { paginas: this.paginasCatalogo, produtos: this.catalogoPublicoPorMarca };
    }

    const categorias = await this._listarCategorias();
    const condicoes = await this._listarCondicoes();
    let paginas = 0;
    for (const categoria of categorias) {
      const base = await this._buscarEscopo('', categoria, 'Todos');
      paginas++;
      if (!base.completa) {
        throw anotarErroColeta(new Error(`A categoria "${categoria}" não foi coletada completamente.`), {
          query: '',
          category: categoria,
          condition: 'Todos',
          observedResults: base.produtos?.length
        });
      }

      let grupos = [{ produtos: base.produtos, condicao: 'Todos' }];
      if (base.produtos.length === LIMITE_RESULTADOS_VITRINE) {
        grupos = [];
        const encontradosPorCondicao = new Set();
        for (const condicao of condicoes) {
          const resultado = await this._buscarEscopo('', categoria, condicao);
          paginas++;
          if (!resultado.completa || resultado.produtos.length === LIMITE_RESULTADOS_VITRINE) {
            throw anotarErroColeta(new Error(`A combinação "${categoria}/${condicao}" continua no limite de resultados.`), {
              query: '',
              category: categoria,
              condition: condicao,
              observedResults: resultado.produtos?.length
            });
          }
          grupos.push({ produtos: resultado.produtos, condicao });
          for (const produto of resultado.produtos) encontradosPorCondicao.add(chaveCartao(produto));
        }
        for (const produto of base.produtos) {
          if (!encontradosPorCondicao.has(chaveCartao(produto))) {
            throw anotarErroColeta(new Error(`As condições não cobriram todos os resultados de "${categoria}".`), {
              query: '',
              category: categoria,
              condition: 'Todos',
              observedResults: base.produtos.length
            });
          }
        }
      }

      for (const grupo of grupos) {
        await this._processarEscopo(null, '', categoria, grupo.condicao, grupo.produtos);
      }
    }

    this.catalogoPublicoPorMarca = Object.fromEntries(MARCAS.map(marca => [
      marca,
      new Map([...this.detalhesPorId.entries()].filter(([, produto]) => produto.marca === marca))
    ]));
    this.paginasCatalogo = paginas;
    return { paginas, produtos: this.catalogoPublicoPorMarca };
  }

  async coletarEscopoManual({ query, category, condition } = {}) {
    const consulta = typeof query === 'string' ? query.trim() : '';
    const escopo = {
      query: consulta,
      category: texto(category),
      condition: texto(condition),
      observedResults: 0,
      resultLimit: LIMITE_RESULTADOS_VITRINE
    };

    try {
      if (!consulta) throw new Error('A busca manual exige um termo não vazio.');
      await this._abrirPagina();
      const categorias = await this._listarCategorias();
      const condicoes = ['Todos', ...await this._listarCondicoes()];
      if (escopo.category !== 'Todas' && !categorias.includes(escopo.category)) {
        throw new Error(`Categoria pública inválida: "${escopo.category}".`);
      }
      if (!condicoes.includes(escopo.condition)) {
        throw new Error(`Condição pública inválida: "${escopo.condition}".`);
      }

      const resultado = await this._buscarEscopo(consulta, escopo.category, escopo.condition);
      escopo.observedResults = Array.isArray(resultado?.produtos) ? resultado.produtos.length : 0;
      if (resultado?.completa !== true || !Array.isArray(resultado.produtos)) {
        throw anotarErroColeta(new Error(resultado?.erro || 'A lista pública não foi confirmada como completa.'), escopo);
      }
      if (escopo.observedResults >= LIMITE_RESULTADOS_VITRINE) {
        throw anotarErroColeta(new Error('A busca atingiu o limite visível da vitrine pública.'), escopo);
      }

      const ids = new Set();
      for (const cartao of resultado.produtos) {
        const marca = classificarMarca(cartao.nome);
        if (!marca) {
          throw anotarErroColeta(new Error(`Produto sem marca permitida: "${cartao.nome}".`), escopo);
        }
        await this._processarEscopo(marca, consulta, escopo.category, escopo.condition, [cartao]);
        const produto = this.cartoesPorChave.get(chaveCartao(cartao))?.detalhe;
        if (!produto?.sourceProductId || ids.has(produto.sourceProductId)) {
          throw anotarErroColeta(new Error(`ID público ausente ou duplicado para "${cartao.nome}".`), escopo);
        }
        ids.add(produto.sourceProductId);
      }

      return {
        query: consulta,
        category: escopo.category,
        condition: escopo.condition,
        pages: 1,
        observedResults: escopo.observedResults,
        products: [...ids].map(id => this.detalhesPorId.get(id))
      };
    } catch (error) {
      throw anotarErroColeta(error, error?.scope || escopo);
    }
  }

  async listarMarca(marca) {
    if (!MARCAS.includes(marca)) throw new Error('Marca fora do escopo de sincronização.');

    let paginas = 0;
    try {
      await this._pausar();
      await this._abrirPagina();
      const catalogo = await this._coletarCatalogoPorCategorias();
      paginas = catalogo.paginas;
      const categorias = await this._listarCategorias();
      const condicoes = await this._listarCondicoes();
      const idsBusca = new Set();
      for (const consulta of CONSULTAS_MARCA[marca]) {
        paginas += await this._coletarConsulta(consulta, marca, categorias, condicoes, idsBusca);
      }

      const produtosPublicos = catalogo.produtos[marca];
      const idsPublicos = new Set(produtosPublicos.keys());
      const itensForaDaBuscaMarca = [...idsPublicos].filter(id => !idsBusca.has(id)).length;
      const itensDaBuscaForaDoCatalogo = [...idsBusca].filter(id => !idsPublicos.has(id)).length;
      const cobertura = {
        consultaMarcaCompleta: true,
        catalogoPublicoCompleto: true,
        resultadosBuscaMarca: idsBusca.size,
        resultadosPublicosDaMarca: idsPublicos.size,
        itensForaDaBuscaMarca,
        itensDaBuscaForaDoCatalogo
      };
      if (itensForaDaBuscaMarca || itensDaBuscaForaDoCatalogo) {
        const nomesForaDaBusca = [...idsPublicos]
          .filter(id => !idsBusca.has(id))
          .map(id => produtosPublicos.get(id)?.nome)
          .filter(Boolean)
          .slice(0, 3);
        const nomesForaDoCatalogo = [...idsBusca]
          .filter(id => !idsPublicos.has(id))
          .map(id => this.detalhesPorId.get(id)?.nome)
          .filter(Boolean)
          .slice(0, 3);
        const mensagem = (
          `A união das buscas por aliases divergiu do catálogo público filtrado por categorias ` +
          `(ausentes na busca: ${itensForaDaBuscaMarca}; fora do catálogo: ${itensDaBuscaForaDoCatalogo}; ` +
          `exemplos: ${[...nomesForaDaBusca, ...nomesForaDoCatalogo].join(', ') || 'indisponíveis'}).`
        );
        if (this.allowProductFailures) {
          cobertura.catalogoPublicoCompleto = false;
          const produtos = [...this.detalhesPorId.values()]
            .filter(produto => produto.marca === marca)
            .sort((a, b) => a.sourceProductId.localeCompare(b.sourceProductId));
          const falha = { brand: marca, failureCode: 'COVERAGE_INCOMPLETE', message: mensagem };
          const falhas = [
            ...this.falhasDeProduto.filter(item => item.brand === marca),
            falha
          ];
          return {
            completa: false,
            paginas,
            produtos,
            cobertura,
            erro: mensagem,
            failureCode: 'COVERAGE_INCOMPLETE',
            scope: { query: '', category: marca, condition: '', observedResults: produtos.length },
            falhas
          };
        }
        throw new Error(mensagem);
      }

      const produtos = [...produtosPublicos.values()].sort((a, b) =>
        a.sourceProductId.localeCompare(b.sourceProductId));
      const falhas = this.falhasDeProduto.filter(falha => falha.brand === marca);
      if (falhas.length) {
        cobertura.consultaMarcaCompleta = false;
        cobertura.catalogoPublicoCompleto = false;
      }
      return {
        completa: falhas.length === 0,
        paginas,
        produtos,
        cobertura,
        ...(falhas.length ? {
          failureCode: 'INVALID_PRODUCT',
          falhas,
          erro: `${falhas.length} produto(s) público(s) inválido(s) foram ignorados.`
        } : { erro: '' })
      };
    } catch (erro) {
      const erroColeta = anotarErroColeta(erro, erro.scope || {
        query: '',
        category: '',
        condition: '',
        observedResults: 0
      });
      if (erro.status === 429) throw erroColeta;
      const produtosParciais = this.allowProductFailures
        ? [...this.detalhesPorId.values()]
          .filter(produto => produto.marca === marca)
          .sort((a, b) => a.sourceProductId.localeCompare(b.sourceProductId))
        : [];
      const falhas = this.falhasDeProduto.filter(falha => falha.brand === marca);
      if (this.allowProductFailures &&
          ['COVERAGE_INCOMPLETE', 'COLLECTION_FAILED', 'RESULT_LIMIT'].includes(erroColeta.failureCode)) {
        falhas.push({
          brand: marca,
          failureCode: erroColeta.failureCode,
          message: erroColeta.message
        });
      }
      return {
        completa: false,
        paginas,
        produtos: produtosParciais,
        cobertura: coberturaVazia(),
        erro: erro.message || 'Falha ao extrair os produtos da interface pública.',
        failureCode: erroColeta.failureCode,
        scope: erroColeta.scope,
        falhas
      };
    }
  }

  async detalharProduto(produto) {
    const sourceProductId = texto(produto?.sourceProductId);
    const detalhe = this.detalhesPorId.get(sourceProductId);
    if (!detalhe) {
      return {
        completa: false,
        encontrado: false,
        erro: 'O produto não foi extraído da interface pública nesta execução.'
      };
    }
    return {
      completa: true,
      encontrado: true,
      produto: detalhe,
      ofertas: detalhe.ofertas,
      erro: ''
    };
  }

  async fechar() {
    const browser = this.browser;
    this.browser = null;
    this.context = null;
    this.page = null;
    this.detalhesPorId.clear();
    this.cartoesPorChave.clear();
    this.cartoesFalhosPorChave.clear();
    this.falhasDeProduto = [];
    this.catalogoPublicoPorMarca = null;
    this.paginasCatalogo = 0;
    if (browser) await browser.close();
  }
}

async function criarColetorPublico() {
  bloquearColetaIfonte();
}

function bloquearColetaIfonte() {
  throw new Error('Coleta iFonte desativada porque o site de origem foi removido.');
}

module.exports = {
  classificarMarca,
  motivoBloqueioAlvo,
  validarImagemIfonte,
  parsePrecoBRL,
  extrairCartoesDOM,
  extrairEstadoListaDOM,
  extrairDetalhesDOM,
  parseOfertaIfonte,
  IfontePublicCrawler,
  criarColetorPublico
};
