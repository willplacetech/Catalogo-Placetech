const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const {
  IfontePublicCrawler,
  criarColetorPublico,
  classificarMarca,
  motivoBloqueioAlvo,
  extrairCartoesDOM,
  extrairDetalhesDOM,
  parseOfertaIfonte,
  parsePrecoBRL,
  validarImagemIfonte
} = require('../services/ifontePublicCrawler');

const IMAGEM = 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/catalogo/produtos/teste.webp';

function card(nome, preco = 'R$ 1.000,00', imagem = IMAGEM) {
  return { nome, precoTexto: preco, imagem };
}

function detalhe(cartao, sourceProductId) {
  return {
    sourceProductId,
    nome: cartao.nome,
    imagem: cartao.imagem,
    precoMinimo: parsePrecoBRL(cartao.precoTexto),
    marca: classificarMarca(cartao.nome),
    ofertas: [{
      condicao: 'Novo',
      cor: 'Preto',
      armazenamento: '256GB',
      preco: parsePrecoBRL(cartao.precoTexto)
    }]
  };
}

function criarCrawler({ buscar, detalhes, categorias = ['Celulares', 'Smartwatches'] }) {
  const crawler = criarCrawlerInstancia({ chromium: {} });
  crawler._abrirPagina = async () => {};
  crawler._listarCategorias = async () => categorias;
  crawler._listarCondicoes = async () => ['Novo', 'Seminovo', 'CPO'];
  crawler._buscarNaInterface = async (consulta, categoria, condicao) => ({
    completa: true,
    continuacao: false,
    produtos: buscar(consulta, categoria, condicao)
  });
  crawler._detalharCartao = async (produto, index) => detalhes(produto, index);
  return crawler;
}

function criarCrawlerInstancia(opcoes = {}) {
  const crawler = Object.create(IfontePublicCrawler.prototype);
  crawler.chromium = opcoes.chromium;
  crawler.allowProductFailures = opcoes.allowProductFailures || false;
  crawler.pausaBase = Number.isFinite(Number(opcoes.pausaMs)) && Number(opcoes.pausaMs) >= 0
    ? Number(opcoes.pausaMs) : 0;
  crawler.browser = null;
  crawler.context = null;
  crawler.page = null;
  crawler.detalhesPorId = new Map();
  crawler.cartoesPorChave = new Map();
  crawler.cartoesFalhosPorChave = new Map();
  crawler.falhasDeProduto = [];
  crawler.catalogoPublicoPorMarca = null;
  crawler.paginasCatalogo = 0;
  return crawler;
}

function gerarCartoes(prefixo, inicio, quantidade) {
  return Array.from({ length: quantidade }, (_, index) =>
    card(`${prefixo} ${inicio + index}`, `R$ ${String(1000 + inicio + index)},00`));
}

test('extrai cartões públicos e ignora artigos de oferta do DOM', () => {
  const dom = new JSDOM(`
    <main>
      <div class="vn-grade">
        <article class="vn-cartao">
          <span class="vn-foto"><img src="${IMAGEM}" alt=""></span>
          <h3>iPhone 17 Pro</h3>
          <p class="vn-preco">R$&nbsp;5.200,00</p>
        </article>
        <article class="vn-cartao vn-oferta">
          <h3>Oferta de detalhe</h3>
        </article>
      </div>
    </main>
  `);

  const produtos = extrairCartoesDOM([
    ...dom.window.document.querySelectorAll('main .vn-grade > article.vn-cartao:not(.vn-oferta)')
  ]);

  assert.deepEqual(produtos, [{
    nome: 'iPhone 17 Pro',
    imagem: IMAGEM,
    precoTexto: 'R$\u00a05.200,00'
  }]);
});

test('extrai ID, imagem e ofertas renderizadas na página pública de detalhe', () => {
  const dom = new JSDOM(`
    <main>
      <h1>Xiaomi 17 Ultra 16RAM</h1>
      <article class="vn-cartao vn-oferta">
        <span class="vn-foto"><img src="${IMAGEM}" alt=""></span>
        <h3>Xiaomi 17 Ultra 16RAM - 512GB - Preto - Novo</h3>
        <div class="vn-oferta-preco"><b>R$&nbsp;7.400,00</b></div>
      </article>
    </main>
  `);

  assert.deepEqual(extrairDetalhesDOM(dom.window.document.querySelector('main')), {
    nome: 'Xiaomi 17 Ultra 16RAM',
    imagem: IMAGEM,
    ofertas: [{
      descricao: 'Xiaomi 17 Ultra 16RAM - 512GB - Preto - Novo',
      precoTexto: 'R$\u00a07.400,00',
      sourceOfferId: ''
    }]
  });
  assert.deepEqual(parseOfertaIfonte(
    'Xiaomi 17 Ultra 16RAM - 512GB - Preto - Novo',
    'R$\u00a07.400,00',
    'Xiaomi 17 Ultra 16RAM'
  ), {
    condicao: 'Novo',
    cor: 'Preto',
    armazenamento: '512GB',
    preco: 7400
  });
});

test('classifica aliases das três marcas e valida preços/imagens da origem', () => {
  assert.equal(classificarMarca('iPhone 17 Pro'), 'Apple');
  assert.equal(classificarMarca('Magic Keyboard com Teclado Numérico e Touch ID'), 'Apple');
  for (const nome of [
    'Magic Keyboard iPad Air 13"',
    'Magic Keyboard para iPad Pro de 13 polegadas (M5)',
    'Magic Keyboard para iPad Pro de 11 polegadas (M5)',
    'Magic Keyboard iPad Air 11"',
    'Magic Keyboard para iPad A18/A16/Air 3/Pro 3',
    'Magic Keyboard para iPad Pro 12,9 (2021) A2480'
  ]) {
    assert.equal(classificarMarca(nome), 'Apple', nome);
  }
  assert.equal(classificarMarca('Magic Mouse 3 (USB-C)'), 'Apple');
  assert.equal(classificarMarca('Tablet Xiaomi Poco Pad M1 8RAM'), 'Xiaomi');
  assert.equal(classificarMarca('Tablet Xiaomi Poco Pad Wifi 8RAM'), 'Xiaomi');
  assert.equal(classificarMarca('Smart Band Xiaomi 10 Pro'), 'Xiaomi');
  assert.equal(classificarMarca('Smart Band Samsung Xiaomi Case'), null);
  assert.equal(classificarMarca('Magic Trackpad Branco'), 'Apple');
  assert.equal(classificarMarca('Teclado para iPad Air 13 polegadas'), 'Apple');
  assert.equal(classificarMarca('Redmi Note 15'), 'Xiaomi');
  assert.equal(classificarMarca('Garmin Forerunner 265'), 'Garmin');
  assert.equal(classificarMarca('Sonar Striker Cast Garmin'), 'Garmin');
  assert.equal(classificarMarca('Sonar Striker Cast Lowrance'), null);
  assert.equal(parsePrecoBRL('R$\u00a036.500,00'), 36500);
  assert.equal(parsePrecoBRL('texto sem preço'), null);
  assert.equal(validarImagemIfonte(IMAGEM), true);
  assert.equal(validarImagemIfonte('https://ifonte.com/imagens/migradas/phone.png'), true);
  assert.equal(validarImagemIfonte('https://example.com/image.jpg'), false);
});

test('identifica checkpoint de segurança ou domínio estacionado antes de esperar a vitrine', () => {
  assert.match(motivoBloqueioAlvo({ titulo: 'Vercel Security Checkpoint' }), /checkpoint/i);
  assert.match(motivoBloqueioAlvo({
    titulo: 'ifonte.com',
    textoCorpo: 'This Domain Has Expired, To Renew Please Contact Your Provider.'
  }), /expiração|parking/i);
  assert.equal(motivoBloqueioAlvo({ titulo: 'Entrar | Ifonte', textoCorpo: 'iPhone 17 Pro R$ 8.030,00' }), null);
});

test('continua rolando enquanto a vitrine carrega cartões progressivamente', async () => {
  const quantidades = [20, 40, 45, 45, 60, 65, 65, 80, 100, 120, 140, 158, 158, 158];
  const alturas = [2000, 3500, 4200, 4200, 5000, 5600, 5600, 6400, 7900, 9400, 10900, 12400, 12400, 12400];
  let rolagem = 0;
  const locator = {
    selectOption: async () => {},
    fill: async () => {},
    press: async () => {}
  };
  const crawler = criarCrawlerInstancia({ chromium: {} });
  crawler._abrirPagina = async () => {};
  crawler._selecionarCategoria = async () => {};
  crawler._aguardarBusca = async () => {};
  crawler._lerEstadoLista = async () => ({
    consulta: 'iPhone',
    categoria: 'Celulares',
    condicao: 'Todos',
    produtos: Array.from({ length: quantidades[rolagem] }, (_, index) => ({
      nome: `iPhone ${index}`,
      imagem: IMAGEM,
      precoTexto: 'R$ 1.000,00'
    })),
    semResultados: false,
    erro429: false,
    continuacao: []
  });
  crawler.page = {
    locator: () => locator,
    evaluate: async callback => {
      if (callback.toString().includes('window.scrollTo')) {
        rolagem = Math.min(rolagem + 1, quantidades.length - 1);
        return undefined;
      }
      return alturas[rolagem];
    },
    waitForTimeout: async () => {}
  };

  const resultado = await crawler._buscarNaInterface('iPhone', 'Celulares', 'Todos');

  assert.equal(resultado.completa, true);
  assert.equal(resultado.produtos.length, 158);
  assert.equal(rolagem, 13);
});

test('reencontra cartão por identidade quando a lista muda de posição ao recarregar', async () => {
  let rolagens = 0;
  const cartaoEsperado = card('iPhone 16e', 'R$ 3.000,00');
  const cartaoAtual = card('iPhone 16e', 'R$ 3.000,00', IMAGEM.replace('teste', 'atualizada'));
  const cartoesIniciais = Array.from({ length: 20 }, (_, indice) =>
    card(`iPhone ${indice}`, 'R$ 1.000,00'));
  const cartoesRecarregados = [...cartoesIniciais, ...Array.from({ length: 10 }, (_, indice) =>
    card(`iPhone novo ${indice}`, 'R$ 1.000,00'))];
  cartoesRecarregados.splice(25, 0, cartaoAtual);
  const cards = {
    evaluateAll: async callback => callback((rolagens ? cartoesRecarregados : cartoesIniciais)
      .map((produto, indice) => ({
        querySelector(seletor) {
          if (seletor === 'h3') return { textContent: produto.nome };
          if (seletor === '.vn-foto img') {
            return { currentSrc: produto.imagem, src: produto.imagem };
          }
          if (seletor === '.vn-preco') return { textContent: produto.precoTexto };
          return null;
        }
      }))),
    nth: indice => {
      return { indice };
    }
  };
  const crawler = criarCrawlerInstancia({ chromium: {} });
  crawler._lerEstadoLista = async () => ({
    consulta: 'iPhone',
    categoria: 'Celulares',
    condicao: 'Todos',
    erro429: false
  });
  crawler.page = {
    locator: () => cards,
    evaluate: async () => {
      rolagens++;
    },
    waitForTimeout: async () => {}
  };

  const encontrado = await crawler._garantirCartaoCarregado(
    cartaoEsperado,
    'iPhone',
    'Celulares',
    'Todos'
  );

  assert.equal(encontrado.locator.indice, 25);
  assert.equal(encontrado.cartao.imagem, cartaoAtual.imagem);
  assert.equal(rolagens, 1);
});

test('reaplica filtros públicos antes de falhar se o cartão não reaparecer', async () => {
  const cartaoEsperado = card('MacBook Pro M5 Max 16" 48GB', 'R$ 10.000,00');
  let filtrosReaplicados;
  const cards = {
    evaluateAll: async callback => callback((filtrosReaplicados
      ? [cartaoEsperado]
      : []).map((produto, indice) => ({
      querySelector(seletor) {
        if (seletor === 'h3') return { textContent: produto.nome };
        if (seletor === '.vn-foto img') {
          return { currentSrc: produto.imagem, src: produto.imagem };
        }
        if (seletor === '.vn-preco') return { textContent: produto.precoTexto };
        return null;
      }
    }))),
    nth: indice => ({ indice })
  };
  const crawler = criarCrawlerInstancia({ chromium: {} });
  crawler.page = {
    locator: () => cards,
    evaluate: async () => {},
    waitForTimeout: async () => {}
  };
  crawler._lerEstadoLista = async () => ({ erro429: false });
  crawler._buscarNaInterface = async (consulta, categoria, condicao) => {
    filtrosReaplicados = { consulta, categoria, condicao };
    return { completa: true, produtos: [cartaoEsperado] };
  };

  const encontrado = await crawler._garantirCartaoCarregado(
    cartaoEsperado,
    'MacBook Pro',
    'Computadores',
    'Novo'
  );

  assert.deepEqual(filtrosReaplicados, {
    consulta: 'MacBook Pro',
    categoria: 'Computadores',
    condicao: 'Novo'
  });
  assert.equal(encontrado.locator.indice, 0);
});

test('reconcilia preço atualizado pelo nome exato quando há um único cartão', async () => {
  const cartaoEsperado = card('Redmi A7 Pro 4RAM', 'R$ 650,00');
  const cartaoAtual = card('Redmi A7 Pro 4RAM', 'R$ 700,00');
  let filtrosReaplicados = false;
  const cards = {
    evaluateAll: async callback => callback((filtrosReaplicados
      ? [cartaoAtual]
      : []).map((produto, indice) => ({
      querySelector(seletor) {
        if (seletor === 'h3') return { textContent: produto.nome };
        if (seletor === '.vn-foto img') {
          return { currentSrc: produto.imagem, src: produto.imagem };
        }
        if (seletor === '.vn-preco') return { textContent: produto.precoTexto };
        return null;
      }
    }))),
    nth: indice => ({ indice })
  };
  const crawler = criarCrawlerInstancia({ chromium: {} });
  crawler.page = {
    locator: () => cards,
    evaluate: async () => {},
    waitForTimeout: async () => {}
  };
  crawler._lerEstadoLista = async () => ({ erro429: false });
  crawler._buscarNaInterface = async () => {
    filtrosReaplicados = true;
    return { completa: true, produtos: [cartaoAtual] };
  };

  const encontrado = await crawler._garantirCartaoCarregado(
    cartaoEsperado,
    '',
    'Celulares',
    'Todos'
  );

  assert.equal(encontrado.cartao.precoTexto, cartaoAtual.precoTexto);
  assert.equal(encontrado.locator.indice, 0);
});

test('falha fechado quando mais de um cartão pode corresponder pelo nome', async () => {
  const cartaoEsperado = card('Redmi A7 Pro 4RAM', 'R$ 650,00');
  const candidatos = [
    card('Redmi A7 Pro 4RAM', 'R$ 700,00'),
    card('Redmi A7 Pro 4RAM', 'R$ 800,00')
  ];
  const cards = {
    evaluateAll: async callback => callback(candidatos.map((produto, indice) => ({
      querySelector(seletor) {
        if (seletor === 'h3') return { textContent: produto.nome };
        if (seletor === '.vn-foto img') {
          return { currentSrc: produto.imagem, src: produto.imagem };
        }
        if (seletor === '.vn-preco') return { textContent: produto.precoTexto };
        return null;
      }
    }))),
    nth: indice => ({ indice })
  };
  const crawler = criarCrawlerInstancia({ chromium: {} });
  crawler.page = { locator: () => cards };

  await assert.rejects(
    crawler._garantirCartaoCarregado(cartaoEsperado, '', 'Celulares', 'Todos'),
    /Mais de um cartão com o nome/
  );
});

test('reutiliza o detalhe de um cartão estável se o preço da listagem divergir entre filtros', async () => {
  const cartaoInicial = card('Redmi A7 Pro 4RAM', 'R$ 650,00');
  const cartaoAtualizado = card('Redmi A7 Pro 4RAM', 'R$ 700,00');
  const crawler = criarCrawlerInstancia({ chromium: {} });
  let detalhesSolicitados = 0;
  crawler._detalharCartao = async produto => {
    detalhesSolicitados++;
    return detalhe(produto, 'redmi-public-id');
  };
  const idsPrimeiroFiltro = new Set();
  const idsSegundoFiltro = new Set();

  await crawler._processarCartoes('Xiaomi', 'Redmi', 'Celulares', 'Novo', [cartaoInicial], idsPrimeiroFiltro);
  await crawler._processarCartoes('Xiaomi', 'Redmi', 'Celulares', 'Seminovo', [cartaoAtualizado], idsSegundoFiltro);

  assert.equal(detalhesSolicitados, 1);
  assert.deepEqual([...idsPrimeiroFiltro], ['redmi-public-id']);
  assert.deepEqual([...idsSegundoFiltro], ['redmi-public-id']);
});

test('imagem inválida ou divergente não bloqueia a extração do produto', async () => {
  const imagemDivergente = 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/catalogo/produtos/outra-imagem.webp';
  const crawler = criarCrawlerInstancia({ chromium: {} });
  crawler._detalharCartao = async produto => detalhe(produto, 'apple-image-warning');

  await crawler._processarCartoes('Apple', 'iPhone', 'Celulares', 'Novo', [
    card('iPhone 17 Pro', 'R$ 5.200,00', 'https://example.com/invalida.jpg')
  ]);
  const semImagem = crawler.detalhesPorId.get('apple-image-warning');
  assert.equal(semImagem.imagem, '');
  assert.match(semImagem.avisoImagem, /inválida ou ausente/);
  assert.deepEqual(crawler.falhasDeProduto, []);

  const crawlerDivergente = criarCrawlerInstancia({ chromium: {} });
  crawlerDivergente._detalharCartao = async produto => detalhe(produto, 'apple-image-mismatch');
  await crawlerDivergente._processarCartoes('Apple', 'iPhone', 'Celulares', 'Novo', [
    card('iPhone 17 Pro', 'R$ 5.200,00', IMAGEM),
    card('iPhone 17 Pro', 'R$ 5.200,00', imagemDivergente)
  ]);
  const divergente = crawlerDivergente.detalhesPorId.get('apple-image-mismatch');
  assert.equal(divergente.imagem, '');
  assert.match(divergente.avisoImagem, /divergentes/);
  assert.deepEqual(crawlerDivergente.falhasDeProduto, []);
});

test('modo parcial ignora somente o produto inválido e mantém o erro explícito', async () => {
  const crawler = criarCrawlerInstancia({ chromium: {}, allowProductFailures: true });
  const cartaoInvalido = card('AirPods Max 1 USB-C');
  const cartaoNaoReapareceu = card('iPad mini 128GB');
  const cartaoValido = card('iPhone 17 Pro');
  crawler._detalharCartao = async produto => {
    if (produto.nome === cartaoInvalido.nome) {
      throw new Error('Preço público inválido para "AirPods Max 1 USB-C".');
    }
    if (produto.nome === cartaoNaoReapareceu.nome) {
      throw new Error(`O cartão "${produto.nome}" não reapareceu na lista pública após a navegação.`);
    }
    return detalhe(produto, 'apple-valid');
  };
  const ids = new Set();

  await crawler._processarCartoes(
    'Apple', 'Apple', 'Fones', 'Novo', [cartaoInvalido, cartaoNaoReapareceu, cartaoValido], ids
  );

  assert.deepEqual([...ids], ['apple-valid']);
  assert.equal(crawler.detalhesPorId.has('apple-valid'), true);
  assert.deepEqual(crawler.falhasDeProduto, [
    {
      brand: 'Apple',
      name: 'AirPods Max 1 USB-C',
      failureCode: 'INVALID_PRODUCT',
      message: 'Preço público inválido para "AirPods Max 1 USB-C".'
    },
    {
      brand: 'Apple',
      name: 'iPad mini 128GB',
      failureCode: 'INVALID_PRODUCT',
      message: 'O cartão "iPad mini 128GB" não reapareceu na lista pública após a navegação.'
    }
  ]);

  const cartaoDeOutraMarca = card('Xiaomi 15');
  const crawlerIdentidade = criarCrawlerInstancia({ chromium: {}, allowProductFailures: true });
  crawlerIdentidade._detalharCartao = async produto => detalhe(produto, 'apple-valid');
  const idsIdentidade = new Set();
  await crawlerIdentidade._processarCartoes(
    'Apple', 'iPad', 'Celulares', 'Novo', [cartaoDeOutraMarca, cartaoValido], idsIdentidade
  );
  assert.deepEqual([...idsIdentidade], ['apple-valid']);
  assert.deepEqual(crawlerIdentidade.falhasDeProduto.map(falha => ({
    brand: falha.brand,
    name: falha.name,
    failureCode: falha.failureCode
  })), [{
    brand: 'Apple',
    name: 'Xiaomi 15',
    failureCode: 'INVALID_PRODUCT'
  }]);

  const crawlerEstrito = criarCrawlerInstancia({ chromium: {} });
  await assert.rejects(
    crawlerEstrito._processarCartoes('Apple', 'iPad', 'Celulares', 'Novo', [cartaoDeOutraMarca]),
    /sem identidade confirmada/
  );

  const crawler429 = criarCrawlerInstancia({ chromium: {}, allowProductFailures: true });
  crawler429._detalharCartao = async () => {
    throw Object.assign(new Error('A vitrine respondeu HTTP 429.'), { status: 429 });
  };
  await assert.rejects(
    crawler429._processarCartoes('Apple', 'Apple', 'Fones', 'Novo', [cartaoValido]),
    error => error.status === 429
  );

  const crawler404 = criarCrawlerInstancia({ chromium: {}, allowProductFailures: true });
  crawler404._detalharCartao = async () => {
    throw Object.assign(new Error('A vitrine respondeu HTTP 404.'), { status: 404 });
  };
  await assert.rejects(
    crawler404._processarCartoes('Apple', 'Apple', 'Fones', 'Novo', [cartaoValido]),
    error => error.status === 404 && error.failureCode === 'SOURCE_UNAVAILABLE'
  );
});

test('listarMarca informa produtos validados e escopo parcial sem declarar cobertura completa', async () => {
  const produtoValido = detalhe(card('iPhone 17 Pro'), 'apple-valid');
  const crawler = criarCrawlerInstancia({ chromium: {}, allowProductFailures: true });
  crawler._abrirPagina = async () => {};
  crawler._coletarCatalogoPorCategorias = async () => ({
    paginas: 1,
    produtos: {
      Apple: new Map([['apple-valid', produtoValido]]),
      Xiaomi: new Map(),
      Garmin: new Map()
    }
  });
  crawler._listarCategorias = async () => ['Celulares'];
  crawler._listarCondicoes = async () => ['Novo'];
  crawler._coletarConsulta = async (_consulta, _marca, _categorias, _condicoes, ids) => {
    ids.add('apple-valid');
    return 1;
  };
  crawler.falhasDeProduto.push({
    brand: 'Apple',
    name: 'AirPods Max 1 USB-C',
    failureCode: 'INVALID_PRODUCT',
    message: 'Imagem pública inválida.'
  });

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, false);
  assert.equal(resultado.failureCode, 'INVALID_PRODUCT');
  assert.equal(resultado.produtos.length, 1);
  assert.equal(resultado.cobertura.catalogoPublicoCompleto, false);
  assert.equal(resultado.falhas.length, 1);
});

test('lista uma marca usando aliases, deduplica cartões repetidos e mantém cobertura validada', async () => {
  const produto = card('iPhone 17 Pro');
  const acessorio = card('Magic Keyboard com Teclado Numérico e Touch ID');
  let detalhesSolicitados = 0;
  const consultas = [];
  const crawler = criarCrawler({
    buscar: (consulta, categoria) => {
      if (consulta === '' && categoria === 'Celulares') return [produto];
      if (consulta === '' && categoria === 'Acessórios') return [acessorio];
      if (consulta) consultas.push(consulta);
      if (['Apple', 'iPhone'].includes(consulta)) return [produto];
      return consulta === 'Magic Keyboard' ? [acessorio] : [];
    },
    detalhes: item => {
      detalhesSolicitados++;
      return detalhe(item, item === acessorio ? 'apple-keyboard' : 'apple-1');
    },
    categorias: ['Celulares', 'Acessórios']
  });

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, true);
  assert.equal(resultado.produtos.length, 2);
  assert.equal(resultado.produtos[0].sourceProductId, 'apple-1');
  assert.ok(resultado.produtos.some(item => item.sourceProductId === 'apple-keyboard'));
  assert.equal(resultado.cobertura.resultadosBuscaMarca, 2);
  assert.equal(resultado.cobertura.resultadosPublicosDaMarca, 2);
  assert.equal(resultado.cobertura.itensForaDaBuscaMarca, 0);
  assert.equal(resultado.cobertura.itensDaBuscaForaDoCatalogo, 0);
  assert.ok(consultas.includes('Magic Keyboard'));
  assert.equal(detalhesSolicitados, 2);
});

test('coleta escopo manual por query categoria e condição', async () => {
  const cartao = card('iPhone 17 Pro', 'R$ 5.000,00');
  const produtoDetalhado = detalhe(cartao, 'apple-manual-1');
  const crawler = criarCrawlerInstancia({ chromium: {} });
  let filtrosUsados;
  crawler._abrirPagina = async () => {};
  crawler._listarCategorias = async () => ['Celulares', 'Fones'];
  crawler._listarCondicoes = async () => ['Novo', 'Seminovo'];
  crawler._buscarNaInterface = async (...filtros) => {
    filtrosUsados = filtros;
    return { completa: true, produtos: [cartao] };
  };
  crawler._detalharCartao = async () => produtoDetalhado;

  const resultado = await crawler.coletarEscopoManual({
    query: '  iPhone 17 ',
    category: 'Celulares',
    condition: 'Novo'
  });

  assert.deepEqual(filtrosUsados, ['iPhone 17', 'Celulares', 'Novo']);
  assert.deepEqual(resultado, {
    query: 'iPhone 17',
    category: 'Celulares',
    condition: 'Novo',
    pages: 1,
    observedResults: 1,
    products: [produtoDetalhado]
  });
});

test('recusa query vazia e filtros fora da interface', async () => {
  const crawler = criarCrawlerInstancia({ chromium: {} });
  let buscas = 0;
  crawler._abrirPagina = async () => {};
  crawler._listarCategorias = async () => ['Celulares'];
  crawler._listarCondicoes = async () => ['Novo'];
  crawler._buscarNaInterface = async () => {
    buscas++;
    return { completa: true, produtos: [] };
  };

  for (const scope of [
    { query: '  ', category: 'Celulares', condition: 'Novo' },
    { query: 'iPhone', category: 'Fones', condition: 'Novo' },
    { query: 'iPhone', category: 'Celulares', condition: 'Seminovo' }
  ]) {
    await assert.rejects(crawler.coletarEscopoManual(scope), error => {
      assert.equal(typeof error.failureCode, 'string');
      assert.deepEqual(error.scope, {
        query: scope.query.trim(),
        category: scope.category,
        condition: scope.condition,
        observedResults: 0,
        resultLimit: 20
      });
      return true;
    });
  }
  assert.equal(buscas, 0);
});

test('recusa escopo manual no limite de 20 resultados', async () => {
  const crawler = criarCrawlerInstancia({ chromium: {} });
  crawler._abrirPagina = async () => {};
  crawler._listarCategorias = async () => ['Celulares'];
  crawler._listarCondicoes = async () => ['Novo'];
  crawler._buscarNaInterface = async () => ({
    completa: true,
    produtos: Array.from({ length: 20 }, (_, indice) =>
      card(`iPhone modelo ${indice}`, 'R$ 1.000,00'))
  });

  await assert.rejects(
    crawler.coletarEscopoManual({ query: 'iPhone', category: 'Celulares', condition: 'Novo' }),
    error => {
      assert.equal(error.failureCode, 'RESULT_LIMIT');
      assert.deepEqual(error.scope, {
        query: 'iPhone',
        category: 'Celulares',
        condition: 'Novo',
        observedResults: 20,
        resultLimit: 20
      });
      return true;
    }
  );
});

test('interrompe escopo manual em 429 ou dados públicos inválidos', async () => {
  const criarCrawlerManual = () => {
    const crawler = criarCrawlerInstancia({ chromium: {} });
    crawler._abrirPagina = async () => {};
    crawler._listarCategorias = async () => ['Celulares'];
    crawler._listarCondicoes = async () => ['Novo'];
    return crawler;
  };
  const escopo = { query: 'iPhone', category: 'Celulares', condition: 'Novo' };

  const crawler429 = criarCrawlerManual();
  const limite = Object.assign(new Error('HTTP 429'), { status: 429 });
  crawler429._buscarNaInterface = async () => { throw limite; };
  await assert.rejects(crawler429.coletarEscopoManual(escopo), error => {
    assert.equal(error.status, 429);
    assert.equal(error.failureCode, 'RATE_LIMITED');
    assert.deepEqual(error.scope, {
      ...escopo,
      observedResults: 0,
      resultLimit: 20
    });
    return true;
  });

  const crawlerInvalido = criarCrawlerManual();
  crawlerInvalido._buscarNaInterface = async () => ({
    completa: true,
    produtos: [card('Produto sem marca permitida', 'R$ 100,00')]
  });
  await assert.rejects(crawlerInvalido.coletarEscopoManual(escopo), error => {
    assert.equal(error.failureCode, 'INVALID_PRODUCT');
    assert.equal(error.scope.observedResults, 1);
    assert.equal(error.scope.resultLimit, 20);
    return true;
  });
});

test('listarMarca preserva escopo estruturado quando a coleta automática falha', async () => {
  const crawler = criarCrawlerInstancia({ chromium: {} });
  crawler._abrirPagina = async () => {};
  const erro = Object.assign(new Error('A combinação Fones/Novo atingiu o limite.'), {
    failureCode: 'RESULT_LIMIT',
    scope: {
      query: '',
      category: 'Fones',
      condition: 'Novo',
      observedResults: 20,
      resultLimit: 20
    }
  });
  crawler._coletarCatalogoPorCategorias = async () => { throw erro; };

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, false);
  assert.equal(resultado.failureCode, 'RESULT_LIMIT');
  assert.deepEqual(resultado.scope, erro.scope);
  assert.equal(resultado.erro, erro.message);
});

test('exige igualdade entre o catálogo por categorias e a união das buscas por aliases', async () => {
  const produtoCatalogo = card('iPhone 17 Pro');
  const produtoFora = card('iPhone 17 Pro Max', 'R$ 6.000,00', IMAGEM.replace('teste', 'outro'));
  const casos = [
    { busca: () => [], esperado: /divergiu/i },
    {
      busca: consulta => consulta === 'iPhone' ? [produtoFora] : [],
      esperado: /divergiu/i
    }
  ];

  for (const caso of casos) {
    const crawler = criarCrawler({
      categorias: ['Celulares'],
      buscar: (consulta, categoria) => {
        if (consulta === '' && categoria === 'Celulares') return [produtoCatalogo];
        return caso.busca(consulta);
      },
      detalhes: item => detalhe(item, `apple-${item.nome}`)
    });

    const resultado = await crawler.listarMarca('Apple');

    assert.equal(resultado.completa, false);
    assert.equal(resultado.produtos.length, 0);
    assert.match(resultado.erro, caso.esperado);
    if (caso.busca().length === 0) {
      assert.match(resultado.erro, /iPhone 17 Pro/);
    }
  }
});

test('modo parcial preserva produtos validados quando buscas completas divergem por aliases', async () => {
  const produtoCatalogo = card('iPhone 17 Pro');
  const produtoBusca = card('Apple Watch SE 2 40mm (WIFI)');
  const crawler = criarCrawlerInstancia({ chromium: {}, allowProductFailures: true });
  crawler._abrirPagina = async () => {};
  crawler._coletarCatalogoPorCategorias = async () => ({
    paginas: 1,
    produtos: {
      Apple: new Map([['apple-catalog', detalhe(produtoCatalogo, 'apple-catalog')]]),
      Xiaomi: new Map(),
      Garmin: new Map()
    }
  });
  crawler._listarCategorias = async () => ['Celulares'];
  crawler._listarCondicoes = async () => ['Novo'];
  crawler.detalhesPorId.set('apple-catalog', detalhe(produtoCatalogo, 'apple-catalog'));
  crawler.detalhesPorId.set('apple-watch', detalhe(produtoBusca, 'apple-watch'));
  crawler._coletarConsulta = async (_consulta, _marca, _categorias, _condicoes, ids) => {
    ids.add('apple-catalog');
    ids.add('apple-watch');
    return 1;
  };

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, false);
  assert.equal(resultado.failureCode, 'COVERAGE_INCOMPLETE');
  assert.equal(resultado.cobertura.catalogoPublicoCompleto, false);
  assert.deepEqual(resultado.produtos.map(item => item.sourceProductId), ['apple-catalog', 'apple-watch']);
  assert.equal(resultado.falhas[0].failureCode, 'COVERAGE_INCOMPLETE');
  assert.match(resultado.erro, /Apple Watch SE 2 40mm/);
});

test('modo parcial preserva produtos já validados antes de timeout de coleta', async () => {
  const cartao = card('iPhone 17 Pro');
  const produto = detalhe(cartao, 'apple-validated');
  const crawler = criarCrawlerInstancia({ chromium: {}, allowProductFailures: true });
  crawler._abrirPagina = async () => {};
  crawler._coletarCatalogoPorCategorias = async () => {
    crawler.detalhesPorId.set(produto.sourceProductId, produto);
    throw new Error('page.waitForFunction: Timeout 20000ms exceeded.');
  };

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, false);
  assert.equal(resultado.failureCode, 'COLLECTION_FAILED');
  assert.deepEqual(resultado.produtos.map(item => item.sourceProductId), ['apple-validated']);
  assert.equal(resultado.falhas[0].failureCode, 'COLLECTION_FAILED');
});

test('modo parcial registra timeout mesmo quando a marca ainda não tem produtos validados', async () => {
  const crawler = criarCrawlerInstancia({ chromium: {}, allowProductFailures: true });
  crawler._abrirPagina = async () => {};
  crawler._coletarCatalogoPorCategorias = async () => {
    throw new Error('page.waitForFunction: Timeout 20000ms exceeded.');
  };

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, false);
  assert.equal(resultado.failureCode, 'COLLECTION_FAILED');
  assert.deepEqual(resultado.produtos, []);
  assert.equal(resultado.falhas[0].failureCode, 'COLLECTION_FAILED');
});

test('particiona por todas as categorias quando a busca atinge o limite visível', async () => {
  const publicos = gerarCartoes('Garmin Forerunner', 1, 20);
  const categorias = ['Smartwatches', 'Outros'];
  const chamadasCategoria = [];
  const crawler = criarCrawler({
    categorias,
    buscar: (consulta, categoria) => {
      if (consulta === '' || consulta === 'Garmin') {
        if (categoria === 'Todas') return publicos;
        if (consulta === 'Garmin') chamadasCategoria.push(categoria);
        return categoria === 'Smartwatches' ? publicos.slice(0, 12) : publicos.slice(12);
      }
      return [];
    },
    detalhes: item => detalhe(item, `garmin-${item.nome}`)
  });

  const resultado = await crawler.listarMarca('Garmin');

  assert.equal(resultado.completa, true);
  assert.equal(resultado.produtos.length, 20);
  assert.deepEqual(chamadasCategoria, categorias);
  assert.equal(resultado.cobertura.resultadosBuscaMarca, 20);
});

test('particiona uma categoria limitada por condição antes de declarar cobertura', async () => {
  const publicos = gerarCartoes('Garmin Forerunner', 1, 20);
  const crawler = criarCrawler({
    categorias: ['Smartwatches', 'Outros'],
    buscar: (consulta, categoria, condicao) => {
      if (consulta !== '' && consulta !== 'Garmin') return [];
      if (categoria === 'Todas' || categoria === 'Smartwatches' && condicao === 'Todos') return publicos;
      if (categoria === 'Outros') return [];
      if (condicao === 'Novo') return publicos.slice(0, 12);
      if (condicao === 'Seminovo') return publicos.slice(12);
      return [];
    },
    detalhes: item => detalhe(item, `garmin-${item.nome}`)
  });

  const resultado = await crawler.listarMarca('Garmin');

  assert.equal(resultado.completa, true);
  assert.equal(resultado.produtos.length, 20);
});

test('falha fechado se uma categoria e suas condições continuarem no limite', async () => {
  const publicos = gerarCartoes('Garmin Forerunner', 1, 20);
  const crawler = criarCrawler({
    categorias: ['Smartwatches'],
    buscar: (consulta, categoria, condicao) => {
      if (consulta !== '' && consulta !== 'Garmin') return [];
      if (categoria === 'Todas' ||
          categoria === 'Smartwatches' && condicao === 'Todos' ||
          condicao === 'Novo') return publicos;
      return [];
    },
    detalhes: item => detalhe(item, 'garmin-1')
  });

  const resultado = await crawler.listarMarca('Garmin');

  assert.equal(resultado.completa, false);
  assert.equal(resultado.produtos.length, 0);
  assert.match(resultado.erro, /limite|completa|categoria/i);
});

test('IDs públicos conflitantes ou detalhe sem ID impedem cobertura', async () => {
  const crawlerComConflito = criarCrawler({
    buscar: (consulta, categoria) => consulta === '' && categoria === 'Celulares'
      ? [card('iPhone 17 Pro'), card('iPhone 17 Pro Max', 'R$ 6.000,00', IMAGEM.replace('teste', 'outro'))]
      : consulta === 'iPhone'
        ? [card('iPhone 17 Pro'), card('iPhone 17 Pro Max', 'R$ 6.000,00', IMAGEM.replace('teste', 'outro'))]
        : [],
    detalhes: item => detalhe(item, 'apple-duplicate')
  });
  const conflito = await crawlerComConflito.listarMarca('Apple');
  assert.equal(conflito.completa, false);
  assert.equal(conflito.produtos.length, 0);

  const crawlerSemId = criarCrawler({
    buscar: (consulta, categoria) => (consulta === '' && categoria === 'Celulares') ||
      consulta === 'iPhone' ? [card('iPhone 17 Pro')] : [],
    detalhes: produto => ({ ...detalhe(produto, ''), sourceProductId: '' })
  });
  const semId = await crawlerSemId.listarMarca('Apple');
  assert.equal(semId.completa, false);
  assert.equal(semId.produtos.length, 0);
});

test('crawler não captura respostas nem faz chamadas diretas a endpoints da iFonte', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '../services/ifontePublicCrawler.js'),
    'utf8'
  );
  assert.doesNotMatch(source, /\.on\(['"]response/);
  assert.doesNotMatch(source, /requestApi|apiRequest|\/rpc\/|\.post\(/i);
});

test('fábrica de crawler falha explicitamente após desativação da origem', async () => {
  assert.throws(() => new IfontePublicCrawler({ chromium: {} }), /Coleta iFonte desativada/);
  await assert.rejects(criarColetorPublico(), /Coleta iFonte desativada/);
});
