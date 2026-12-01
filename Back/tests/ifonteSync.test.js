const { test } = require('node:test');
const assert = require('node:assert/strict');

let criarSincronizador;
try {
  ({ criarSincronizador } = require('../services/ifonteSync'));
} catch (erro) {
  if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

let classificarMarca;
let parseListaPublica;
let validarImagemIfonte;
let IfontePublicCrawler;
try {
  ({ classificarMarca, parseListaPublica, validarImagemIfonte, IfontePublicCrawler } = require('../services/ifontePublicCrawler'));
} catch (erro) {
  if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

const catalogo = [{
  _id: 'produto-1',
  nome: 'iPhone 17 Pro Max',
  marca: 'Apple',
  categoria: 'Lacrado',
  variants: [{
    _id: 'variante-1',
    cor: 'Titânio Natural',
    capacidade: '256GB',
    preco: 9000,
    precoCusto: 7000
  }]
}];

const produtoFonte = {
  sourceProductId: 'ifonte-1',
  nome: 'iPhone 17 Pro Max',
  marca: 'Apple',
  imagem: 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/catalogo/produtos/phone.jpg',
  offerUrl: 'https://ifonte.com/#/lojista/produtos/ifonte-1'
};

const ofertaFonte = {
  marca: 'Apple',
  nome: 'iPhone 17 Pro Max',
  condicao: 'Novo',
  cor: 'Natural Titanium',
  armazenamento: '256GB',
  preco: 7600,
  offerUrl: produtoFonte.offerUrl
};

function criarDependencias(overrides = {}) {
  const escritas = [];
  const chamadasDeMarca = [];
  const crawler = {
    async listarMarca(marca) {
      chamadasDeMarca.push(marca);
      return {
        completa: true,
        paginas: 1,
        produtos: marca === 'Apple' ? [produtoFonte] : [],
        cobertura: {
          consultaMarcaCompleta: true,
          catalogoPublicoCompleto: true,
          resultadosBuscaMarca: marca === 'Apple' ? 1 : 0,
          resultadosPublicosDaMarca: marca === 'Apple' ? 1 : 0,
          itensForaDaBuscaMarca: 0,
          itensDaBuscaForaDoCatalogo: 0
        }
      };
    },
    async detalharProduto() {
      return { completa: true, encontrado: true, produto: produtoFonte, ofertas: [ofertaFonte] };
    },
    ...overrides.crawler
  };
  const repositorio = {
    async listarCatalogo() { return catalogo; },
    async atualizarCustoVariante(dados) { escritas.push({ tipo: 'custo', dados }); },
    async marcarVariantes(dados) { escritas.push({ tipo: 'status', dados }); },
    async marcarLegados(dados) { escritas.push({ tipo: 'statusLegado', dados }); },
    async criarRascunho(dados) { escritas.push({ tipo: 'rascunho', dados }); },
    async rascunhoExiste() { return false; },
    async registrarExecucao() {},
    ...overrides.repositorio
  };
  return { crawler, repository: repositorio, escritas, chamadasDeMarca };
}

test('simulação confirma correspondência individual sem alterar o catálogo', async () => {
  assert.equal(typeof criarSincronizador, 'function');
  const dependencias = criarDependencias();
  const resultado = await criarSincronizador(dependencias).executar();

  assert.equal(resultado.status, 'dry_run');
  assert.equal(resultado.brands[0].brand, 'Apple');
  assert.equal(resultado.brands[0].updated, 1);
  assert.deepEqual(dependencias.chamadasDeMarca, ['Apple', 'Xiaomi', 'Garmin']);
  assert.deepEqual(dependencias.escritas, []);
});

test('execução confirmada recalcula a venda pela margem fixa e não grava coleta incompleta', async () => {
  assert.equal(typeof criarSincronizador, 'function');
  const completa = criarDependencias();
  await criarSincronizador(completa).executar({ dryRun: false });
  assert.equal(completa.escritas.length, 1);
  assert.equal(completa.escritas[0].tipo, 'custo');
  assert.deepEqual({
    produtoId: completa.escritas[0].dados.produtoId,
    varianteId: completa.escritas[0].dados.varianteId,
    precoCusto: completa.escritas[0].dados.precoCusto,
    margemAtual: completa.escritas[0].dados.margemAtual,
    status: completa.escritas[0].dados.ifonteSync.status,
    sourceProductId: completa.escritas[0].dados.ifonteSync.sourceProductId,
    offerUrl: completa.escritas[0].dados.ifonteSync.offerUrl
  }, {
    produtoId: 'produto-1',
    varianteId: 'variante-1',
    precoCusto: 7600,
    margemAtual: 2000,
    status: 'updated',
    sourceProductId: 'ifonte-1',
    offerUrl: produtoFonte.offerUrl
  });
  assert.ok(completa.escritas[0].dados.ifonteSync.confirmedAt instanceof Date);
  assert.equal('preco' in completa.escritas[0].dados, false);

  const incompleta = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        return marca === 'Apple'
          ? { completa: false, paginas: 1, produtos: [produtoFonte] }
          : { completa: true, paginas: 1, produtos: [] };
      }
    }
  });
  const resultado = await criarSincronizador(incompleta).executar({ dryRun: false });
  assert.equal(resultado.status, 'partial');
  assert.equal(resultado.falhas.some(falha => falha.marca === 'Apple'), true);
  assert.equal(incompleta.escritas.length, 0);
});

test('execução confirmada atualiza o custo de uma variante legada correspondente', async () => {
  const legado = {
    _id: 'legacy-1',
    nome: 'iPhone 17 Pro Max 256GB Titânio Natural',
    categoria: 'iPhones Lacrados',
    preco: 7000,
    precoPersonalizado: null
  };
  const dependencias = criarDependencias({
    repositorio: {
      async listarCatalogo() { return [legado]; },
      async atualizarCustoLegado(dados) { dependencias.escritas.push({ tipo: 'custoLegado', dados }); }
    }
  });
  const resultado = await criarSincronizador(dependencias).executar({ dryRun: false });

  assert.equal(resultado.brands[0].updated, 1);
  assert.equal(dependencias.escritas[0].tipo, 'custoLegado');
  assert.equal(dependencias.escritas[0].dados.produtoId, 'legacy-1');
  assert.equal(dependencias.escritas[0].dados.varianteId, 'legacy-1');
  assert.equal(dependencias.escritas[0].dados.precoAnterior, 7000);
  assert.equal(dependencias.escritas[0].dados.precoCusto, 7600);
  assert.equal(dependencias.escritas[0].dados.precoVendaAtual, 7990);
  assert.equal(dependencias.escritas[0].dados.margemAtual, 990);
});

test('resultado ambíguo em legado registra estado sem tocar no custo', async () => {
  const legado = {
    _id: 'legacy-1',
    nome: 'iPhone 17 Pro Max 256GB Titânio Natural',
    categoria: 'iPhones Lacrados',
    preco: 7000,
    precoPersonalizado: null
  };
  const dependencias = criarDependencias({
    crawler: {
      async detalharProduto() {
        return { completa: true, encontrado: true, produto: produtoFonte, ofertas: [{ ...ofertaFonte, cor: '' }] };
      }
    },
    repositorio: {
      async listarCatalogo() { return [legado]; }
    }
  });
  const resultado = await criarSincronizador(dependencias).executar({ dryRun: false });

  assert.equal(resultado.brands[0].ambiguous, 1);
  assert.equal(dependencias.escritas.some(escrita => escrita.tipo === 'custoLegado'), false);
  assert.equal(dependencias.escritas.some(escrita => escrita.tipo === 'statusLegado'), true);
});

test('limite de produtos deve ser positivo', async () => {
  const dependencias = criarDependencias();
  await assert.rejects(
    criarSincronizador(dependencias).executar({ maxProducts: 0 }),
    /maxProducts inválido/
  );
  assert.deepEqual(dependencias.escritas, []);
});

test('HTTP 429 interrompe a coleta de todas as marcas sem gravar custos', async () => {
  const erro = Object.assign(new Error('A iFonte respondeu HTTP 429.'), { status: 429 });
  const dependencias = criarDependencias({
    crawler: {
      async detalharProduto() { throw erro; }
    }
  });
  const resultado = await criarSincronizador(dependencias).executar({ dryRun: false });

  assert.equal(resultado.status, 'partial');
  assert.deepEqual(dependencias.chamadasDeMarca, ['Apple']);
  assert.deepEqual(dependencias.escritas, []);
  assert.equal(resultado.brands.every(marca => marca.status === 'failed'), true);
});

test('HTTP 429 na listagem interrompe marcas seguintes e impede escritas', async () => {
  const erro429 = Object.assign(new Error('A iFonte respondeu HTTP 429.'), { status: 429 });
  const produtoXiaomi = {
    sourceProductId: 'ifonte-xiaomi',
    nome: 'Xiaomi 15',
    marca: 'Xiaomi',
    imagem: produtoFonte.imagem
  };
  const coberturaVazia = {
    consultaMarcaCompleta: true,
    catalogoPublicoCompleto: true,
    resultadosBuscaMarca: 0,
    resultadosPublicosDaMarca: 0,
    itensForaDaBuscaMarca: 0,
    itensDaBuscaForaDoCatalogo: 0
  };
  const marcasConsultadas = [];
  const dependencias = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        marcasConsultadas.push(marca);
        if (marca === 'Apple') throw erro429;
        if (marca === 'Xiaomi') {
          return {
            completa: true,
            paginas: 1,
            produtos: [produtoXiaomi],
            cobertura: { ...coberturaVazia, resultadosBuscaMarca: 1, resultadosPublicosDaMarca: 1 }
          };
        }
        return { completa: true, paginas: 1, produtos: [], cobertura: coberturaVazia };
      },
      async detalharProduto() {
        return {
          completa: true,
          encontrado: true,
          produto: produtoXiaomi,
          ofertas: [{
            marca: 'Xiaomi',
            nome: 'Xiaomi 15',
            condicao: 'Novo',
            cor: 'Preto',
            armazenamento: '256GB',
            preco: 1200
          }]
        };
      }
    },
    repositorio: {
      async listarCatalogo() {
        return [{
          _id: 'xiaomi-catalogo',
          nome: 'Xiaomi 15',
          marca: 'Xiaomi',
          categoria: 'Lacrado',
          variants: [{
            _id: 'xiaomi-variante',
            cor: 'Preto',
            capacidade: '256GB',
            preco: 2000,
            precoCusto: 1500
          }]
        }];
      }
    }
  });

  const resultado = await criarSincronizador(dependencias).executar({ dryRun: false });

  assert.equal(resultado.status, 'partial');
  assert.deepEqual(marcasConsultadas, ['Apple']);
  assert.equal(resultado.brands.every(marca => marca.status === 'failed'), true);
  assert.deepEqual(dependencias.escritas, []);
});

test('resultado ambíguo individual preserva o custo anterior', async () => {
  const dependencias = criarDependencias({
    crawler: {
      async detalharProduto() {
        return {
          completa: true,
          encontrado: true,
          produto: produtoFonte,
          ofertas: [{ ...ofertaFonte, cor: '' }]
        };
      }
    }
  });
  const resultado = await criarSincronizador(dependencias).executar({ dryRun: false });

  assert.equal(resultado.brands[0].ambiguous, 1);
  assert.equal(dependencias.escritas.some(escrita => escrita.tipo === 'custo'), false);
  assert.equal(dependencias.escritas[0].tipo, 'status');
  assert.equal(dependencias.escritas[0].dados.status, 'ambiguous');
});

test('divergência entre busca de marca e catálogo público impede gravações', async () => {
  const dependencias = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        return marca === 'Apple'
          ? {
            completa: true,
            paginas: 1,
            produtos: [produtoFonte],
            cobertura: {
              consultaMarcaCompleta: true,
              catalogoPublicoCompleto: true,
              resultadosBuscaMarca: 0,
              resultadosPublicosDaMarca: 1,
              itensForaDaBuscaMarca: 1
            }
          }
          : {
            completa: true, paginas: 1, produtos: [],
            cobertura: {
              consultaMarcaCompleta: true,
              catalogoPublicoCompleto: true,
              resultadosBuscaMarca: 0,
              resultadosPublicosDaMarca: 0,
              itensForaDaBuscaMarca: 0
            }
          };
      }
    }
  });
  const resultado = await criarSincronizador(dependencias).executar({ dryRun: false });

  assert.equal(resultado.status, 'partial');
  assert.equal(resultado.brands[0].status, 'partial');
  assert.deepEqual(dependencias.escritas, []);
});

test('resultado de busca sem correspondência exata com o catálogo público impede gravações', async () => {
  const dependencias = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        return {
          completa: true,
          paginas: 1,
          produtos: marca === 'Apple' ? [produtoFonte] : [],
          cobertura: {
            consultaMarcaCompleta: true,
            catalogoPublicoCompleto: true,
            resultadosBuscaMarca: marca === 'Apple' ? 2 : 0,
            resultadosPublicosDaMarca: marca === 'Apple' ? 1 : 0,
            itensForaDaBuscaMarca: 0,
            itensDaBuscaForaDoCatalogo: marca === 'Apple' ? 1 : 0
          }
        };
      }
    }
  });

  const resultado = await criarSincronizador(dependencias).executar({ dryRun: false });

  assert.equal(resultado.brands[0].status, 'partial');
  assert.equal(dependencias.escritas.length, 0);
});

test('produto novo com imagem pública válida vira rascunho indisponível', async () => {
  const produtoNovo = { ...produtoFonte, sourceProductId: 'ifonte-novo', nome: 'iPhone 18 Pro' };
  const dependencias = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        return {
          completa: true,
          paginas: 1,
          produtos: marca === 'Apple' ? [produtoNovo] : [],
          cobertura: {
            consultaMarcaCompleta: true,
            catalogoPublicoCompleto: true,
            resultadosBuscaMarca: marca === 'Apple' ? 1 : 0,
            resultadosPublicosDaMarca: marca === 'Apple' ? 1 : 0,
            itensForaDaBuscaMarca: 0,
            itensDaBuscaForaDoCatalogo: 0
          }
        };
      },
      async detalharProduto() {
        return { completa: true, encontrado: true, produto: produtoNovo, ofertas: [ofertaFonte] };
      }
    },
    repositorio: {
      async listarCatalogo() { return []; }
    }
  });
  const resultado = await criarSincronizador(dependencias).executar({ dryRun: false });

  assert.equal(resultado.brands[0].drafts, 1);
  assert.equal(dependencias.escritas[0].tipo, 'rascunho');
  assert.equal(dependencias.escritas[0].dados.catalogoStatus, 'rascunho');
  assert.equal(dependencias.escritas[0].dados.disponivel, false);
  assert.equal(dependencias.escritas[0].dados.variants[0].precoCusto, 7600);
  assert.equal(dependencias.escritas[0].dados.variants[0].margem, 1032);
  assert.equal(dependencias.escritas[0].dados.variants[0].preco, 8632);
  assert.equal(dependencias.escritas[0].dados.variants[0].disponivel, false);
});

test('coletor público classifica somente marcas autorizadas e exige paginação verificável', () => {
  assert.equal(typeof classificarMarca, 'function');
  assert.equal(typeof parseListaPublica, 'function');
  assert.equal(typeof validarImagemIfonte, 'function');
  assert.equal(classificarMarca('iPhone 17 Pro Max'), 'Apple');
  assert.equal(classificarMarca('Redmi Note 14'), 'Xiaomi');
  assert.equal(classificarMarca('GPS Garmin Forerunner 970'), 'Garmin');
  assert.equal(classificarMarca('Google Fitbit Versa'), null);

  const pagina = parseListaPublica({
    page: 1,
    has_next: false,
    products: [{
      id: 'public-id-1',
      name: 'iPhone 17 Pro Max',
      photo: 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/catalogo/produtos/phone.jpg',
      min_price: 7600,
      offers: [{ color: 'Natural Titanium', price: 7600, storage: '256GB', condition: 'Novo', supplier_alias: 'omitido' }]
    }]
  }, 'Apple');
  assert.equal(pagina.completa, true);
  assert.equal(pagina.produtos[0].imagem.includes('supabase.co'), true);
  assert.equal('supplier_alias' in pagina.produtos[0].ofertas[0], false);
  assert.equal(parseListaPublica({ page: 1, products: [] }, 'Apple').completa, false);
  assert.equal(validarImagemIfonte(pagina.produtos[0].imagem), true);
  assert.equal(validarImagemIfonte('http://127.0.0.1/private.jpg'), false);
  assert.equal(validarImagemIfonte('https://example.com/image.jpg'), false);
});

test('cobertura por marca combina buscas dos nomes comerciais do catálogo público', async () => {
  const produtos = [
    { sourceProductId: 'iphone', nome: 'iPhone 17 Pro', marca: 'Apple' },
    { sourceProductId: 'macbook', nome: 'MacBook Pro M5', marca: 'Apple' },
    { sourceProductId: 'ipad', nome: 'iPad Air M4', marca: 'Apple' },
    { sourceProductId: 'redmi', nome: 'Redmi Note 15', marca: 'Xiaomi' }
  ];
  const crawler = Object.create(IfontePublicCrawler.prototype);
  crawler.catalogoPublico = { completa: true, paginas: 1, produtos };
  crawler.listarConsulta = async consulta => {
    const encontrados = produtos.filter(produto => produto.marca === consulta);
    if (consulta === 'Apple') encontrados.push({ sourceProductId: 'apple-vision', nome: 'Apple Vision Pro', marca: 'Apple' });
    return { completa: true, paginas: 1, produtos: encontrados };
  };

  const resultado = await crawler.listarMarca('Apple');
  assert.equal(resultado.completa, true);
  assert.equal(resultado.cobertura.resultadosBuscaMarca, 4);
  assert.equal(resultado.cobertura.itensForaDaBuscaMarca, 0);
  assert.equal(resultado.cobertura.itensDaBuscaForaDoCatalogo, 1);
});
