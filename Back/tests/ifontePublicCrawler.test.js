const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const {
  IfontePublicCrawler,
  classificarMarca,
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
  const crawler = new IfontePublicCrawler({ chromium: {} });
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
  assert.equal(classificarMarca('Redmi Note 15'), 'Xiaomi');
  assert.equal(classificarMarca('Garmin Forerunner 265'), 'Garmin');
  assert.equal(parsePrecoBRL('R$\u00a036.500,00'), 36500);
  assert.equal(parsePrecoBRL('texto sem preço'), null);
  assert.equal(validarImagemIfonte(IMAGEM), true);
  assert.equal(validarImagemIfonte('https://ifonte.com/imagens/migradas/phone.png'), true);
  assert.equal(validarImagemIfonte('https://example.com/image.jpg'), false);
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
  const crawler = new IfontePublicCrawler({ chromium: {} });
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
  const crawler = new IfontePublicCrawler({ chromium: {} });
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
  const crawler = new IfontePublicCrawler({ chromium: {} });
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
  const crawler = new IfontePublicCrawler({ chromium: {} });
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
  const crawler = new IfontePublicCrawler({ chromium: {} });
  crawler.page = { locator: () => cards };

  await assert.rejects(
    crawler._garantirCartaoCarregado(cartaoEsperado, '', 'Celulares', 'Todos'),
    /Mais de um cartão com o nome/
  );
});

test('reutiliza o detalhe de um cartão estável se o preço da listagem divergir entre filtros', async () => {
  const cartaoInicial = card('Redmi A7 Pro 4RAM', 'R$ 650,00');
  const cartaoAtualizado = card('Redmi A7 Pro 4RAM', 'R$ 700,00');
  const crawler = new IfontePublicCrawler({ chromium: {} });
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

test('lista uma marca usando aliases, deduplica cartões repetidos e mantém cobertura validada', async () => {
  const produto = card('iPhone 17 Pro');
  let detalhesSolicitados = 0;
  const crawler = criarCrawler({
    buscar: (consulta, categoria) => {
      if (consulta === '' && categoria === 'Celulares') return [produto];
      return ['Apple', 'iPhone'].includes(consulta) ? [produto] : [];
    },
    detalhes: item => {
      detalhesSolicitados++;
      return detalhe(item, 'apple-1');
    }
  });

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, true);
  assert.equal(resultado.produtos.length, 1);
  assert.equal(resultado.produtos[0].sourceProductId, 'apple-1');
  assert.equal(resultado.cobertura.resultadosBuscaMarca, 1);
  assert.equal(resultado.cobertura.resultadosPublicosDaMarca, 1);
  assert.equal(resultado.cobertura.itensForaDaBuscaMarca, 0);
  assert.equal(resultado.cobertura.itensDaBuscaForaDoCatalogo, 0);
  assert.equal(detalhesSolicitados, 1);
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
  }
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
