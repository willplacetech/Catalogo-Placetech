const test = require('node:test');
const assert = require('node:assert/strict');
const { IfontePublicCrawler } = require('../services/ifontePublicCrawler');

const produto = (id, name, offers = []) => ({
  id,
  name,
  photo: '',
  min_price: 10,
  offers
});

function criarColetor(responder, initialStatus = 200) {
  let onResponse;
  const page = {
    on: (event, handler) => {
      if (event === 'response') onResponse = handler;
    },
    goto: async () => {
      await onResponse({
        url: () => 'https://cbtxozpvwesjbbqeefmb.supabase.co/rest/v1/rpc/ifonte_guest_catalog',
        request: () => ({
          postDataJSON: () => ({ p_query: '', p_page: 1 }),
          headers: () => ({ apikey: 'public-anon-key', authorization: 'Bearer public-anon-key' })
        }),
        status: () => initialStatus,
        json: async () => ({ page: 1, has_next: false, products: [] })
      });
    },
    waitForLoadState: async () => {},
  };
  const apiRequest = {
    post: async (_url, { data }) => {
      const result = await responder(data.p_query || '', data.p_page, data.p_product);
      if (!result) return null;
      return { status: () => result.status, json: async () => result.data };
    },
    dispose: async () => {}
  };
  const context = {
    newPage: async () => page,
    close: async () => {}
  };
  const browser = {
    newContext: async options => {
      assert.deepEqual(options, { storageState: undefined });
      return context;
    },
    close: async () => {}
  };
  const chromium = { launch: async options => {
    assert.deepEqual(options, { headless: true });
    return browser;
  } };
  const requestApi = { newContext: async () => apiRequest };
  return new IfontePublicCrawler({ chromium, requestApi });
}

function resposta(query, page, products, hasNext = false, status = 200) {
  return { status, data: { page, has_next: hasNext, products } };
}

test('listaMarca percorre todas as páginas e verifica cobertura', async () => {
  const catalogo = [
    produto('apple-1', 'iPhone 17'),
    produto('xiaomi-1', 'Xiaomi 15'),
    produto('garmin-1', 'Garmin Forerunner')
  ];
  const chamadas = [];
  const crawler = criarColetor(async (query, page) => {
    chamadas.push([query, page]);
    if (query === '') {
      return page === 1
        ? resposta(query, page, catalogo.slice(0, 2), true)
        : resposta(query, page, catalogo.slice(2));
    }
    return resposta(query, page, catalogo.filter(item => item.name.toLowerCase().includes(query.toLowerCase())));
  });

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, true);
  assert.equal(resultado.produtos.length, 1);
  assert.equal(resultado.produtos[0].sourceProductId, 'apple-1');
  assert.equal(resultado.paginas, 13);
  assert.deepEqual(resultado.cobertura, {
    consultaMarcaCompleta: true,
    catalogoPublicoCompleto: true,
    resultadosBuscaMarca: 1,
    resultadosPublicosDaMarca: 1,
    itensForaDaBuscaMarca: 0,
    itensDaBuscaForaDoCatalogo: 0
  });
  assert.ok(chamadas.some(([query, page]) => query === '' && page === 2));
  await crawler.fechar();
});

test('429 interrompe a coleta sem declarar cobertura completa', async () => {
  const crawler = criarColetor(async () => ({ status: 429, data: null }));

  await assert.rejects(crawler.listarMarca('Apple'), erro => {
    assert.equal(erro.status, 429);
    return true;
  });

  await crawler.fechar();
});

test('429 no detalhe lança erro estruturado com status 429', async () => {
  const crawler = criarColetor(async (_query, _page, productId) => (
    productId ? { status: 429, data: null } : resposta('', 1, [])
  ));

  await assert.rejects(crawler.detalharProduto({ sourceProductId: 'apple-1' }), erro => {
    assert.equal(erro.status, 429);
    return true;
  });

  await crawler.fechar();
});

test('página final ausente deixa marca incompleta', async () => {
  const crawler = criarColetor(async (query, page) => (
    query === '' && page === 1
      ? resposta(query, page, [produto('apple-1', 'iPhone 17')], true)
      : null
  ));

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, false);
  assert.equal(resultado.cobertura.catalogoPublicoCompleto, false);
  assert.match(resultado.erro, /página|resposta/i);
  await crawler.fechar();
});

test('ids ausentes duplicados ou fora da marca tornam a marca incompleta', async () => {
  const casos = [
    [produto('', 'iPhone 17')],
    [produto('apple-1', 'iPhone 17'), produto('apple-1', 'iPhone 18')],
    [produto('xiaomi-1', 'Xiaomi 15')]
  ];

  for (const produtos of casos) {
    const crawler = criarColetor(async query => resposta(query, 1, produtos));
    const resultado = await crawler.listarMarca('Apple');
    assert.equal(resultado.completa, false);
    assert.equal(resultado.cobertura.consultaMarcaCompleta, false);
    await crawler.fechar();
  }
});

test('divergência entre os conjuntos de busca e catálogo impede cobertura', async () => {
  const catalogo = [produto('apple-1', 'iPhone 17')];
  const fantasma = produto('apple-2', 'iPhone 18');
  const crawler = criarColetor(async (query, page) => {
    if (query === '') return resposta(query, page, catalogo);
    if (query === 'iPhone') return resposta(query, page, [...catalogo, fantasma]);
    return resposta(query, page, catalogo.filter(item => item.name.includes(query)));
  });

  const resultado = await crawler.listarMarca('Apple');

  assert.equal(resultado.completa, false);
  assert.equal(resultado.cobertura.itensDaBuscaForaDoCatalogo, 1);
  assert.equal(resultado.produtos.length, 0);
  await crawler.fechar();
});

test('429 observado ao abrir a vitrine não é contornado por outra chamada', async () => {
  let chamadas = 0;
  const crawler = criarColetor(async () => {
    chamadas++;
    return resposta('', 1, []);
  }, 429);

  await assert.rejects(crawler.listarMarca('Apple'), erro => {
    assert.equal(erro.status, 429);
    return true;
  });
  assert.equal(chamadas, 0);
  await crawler.fechar();
});
