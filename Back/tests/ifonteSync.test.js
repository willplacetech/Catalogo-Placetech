const { test } = require('node:test');
const assert = require('node:assert/strict');

let criarSincronizador;
let criarAplicadorSnapshot;
try {
  ({ criarSincronizador, criarAplicadorSnapshot } = require('../services/ifonteSync'));
} catch (erro) {
  if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

let classificarMarca;
let parseListaPublica;
let validarImagemIfonte;
try {
  ({ classificarMarca, parseListaPublica, validarImagemIfonte } = require('../services/ifontePublicCrawler'));
} catch (erro) {
  if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

const catalogo = [{
  _id: 'produto-1',
  nome: 'iPhone 17 Pro Max',
  marca: 'Apple',
  categoria: 'Lacrado',
  imagem: 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/catalogo/produtos/phone.jpg',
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
    async atualizarProdutoParaRascunho(dados) { escritas.push({ tipo: 'rascunhoExistente', dados }); },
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

const imagemAlternativa = 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/catalogo/produtos/phone-new.jpg';

function criarSnapshot(produtos = []) {
  return {
    version: 1,
    products: produtos
  };
}

function coberturaDoSnapshot(snapshot) {
  const quantidades = { Apple: 0, Xiaomi: 0, Garmin: 0 };
  for (const produto of snapshot.products) quantidades[produto.marca]++;
  return Object.fromEntries(Object.entries(quantidades).map(([marca, count]) => [marca, {
    consultaMarcaCompleta: true,
    catalogoPublicoCompleto: true,
    resultadosBuscaMarca: count,
    resultadosPublicosDaMarca: count,
    itensForaDaBuscaMarca: 0,
    itensDaBuscaForaDoCatalogo: 0
  }]));
}

function produtoSnapshot(overrides = {}) {
  return {
    sourceProductId: 'ifonte-1',
    nome: 'iPhone 17 Pro Max',
    marca: 'Apple',
    imagem: produtoFonte.imagem,
    precoMinimo: 7600,
    ofertas: [{
      condicao: 'Novo',
      cor: 'Natural Titanium',
      armazenamento: '256GB',
      preco: 7600,
      sourceOfferId: 'offer-256'
    }],
    ...overrides
  };
}

function produtoCatalogo(overrides = {}) {
  return {
    _id: 'produto-1',
    nome: 'iPhone 17 Pro Max',
    marca: 'Apple',
    categoria: 'Lacrado',
    imagem: produtoFonte.imagem,
    disponivel: true,
    variants: [{
      _id: 'variante-1',
      cor: 'Titânio Natural',
      capacidade: '256GB',
      preco: 9000,
      precoCusto: 7000,
      margem: 2000,
      estoque: 4,
      imagens: ['variant.jpg'],
      disponivel: true
    }],
    ...overrides
  };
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

test('execução confirmada encaminha custo correspondente para revisão e não grava coleta incompleta', async () => {
  assert.equal(typeof criarSincronizador, 'function');
  const completa = criarDependencias();
  await criarSincronizador(completa).executar({ dryRun: false });
  assert.equal(completa.escritas.length, 1);
  assert.equal(completa.escritas[0].tipo, 'rascunhoExistente');
  assert.deepEqual({
    produtoId: completa.escritas[0].dados.produtoId,
    sourceProductId: completa.escritas[0].dados.sourceProductId,
    precoCusto: completa.escritas[0].dados.custosAtualizados[0].precoCusto,
    margemAtual: completa.escritas[0].dados.custosAtualizados[0].margemAtual,
    offerUrl: completa.escritas[0].dados.offerUrl
  }, {
    produtoId: 'produto-1',
    sourceProductId: 'ifonte-1',
    precoCusto: 7600,
    margemAtual: 2000,
    offerUrl: produtoFonte.offerUrl
  });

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
    imagem: produtoFonte.imagem,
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
  assert.equal(dependencias.escritas[0].tipo, 'rascunhoExistente');
  assert.equal(dependencias.escritas[0].dados.produtoId, 'legacy-1');
  assert.deepEqual(dependencias.escritas[0].dados.custosAtualizados[0], {
    tipo: 'legado',
    precoAnterior: 7000,
    precoCusto: 7600,
    precoPersonalizadoAtual: null,
    precoVendaAtual: 7990,
    margemAtual: 990
  });
});

test('resultado ambíguo em legado registra estado sem tocar no custo', async () => {
  const legado = {
    _id: 'legacy-1',
    nome: 'iPhone 17 Pro Max 256GB Titânio Natural',
    categoria: 'iPhones Lacrados',
    imagem: produtoFonte.imagem,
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
  assert.deepEqual(dependencias.escritas, []);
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
  assert.deepEqual(dependencias.escritas, []);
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

test('CLI sincroniza usando resultados completos do coletor simulado', async () => {
  const dependencias = criarDependencias();
  const resultado = await criarSincronizador(dependencias).executar();
  assert.equal(resultado.status, 'dry_run');
  assert.deepEqual(dependencias.chamadasDeMarca, ['Apple', 'Xiaomi', 'Garmin']);
});

test('produto existente só vira rascunho quando custo ou imagem muda', async () => {
  const snapshot = criarSnapshot([produtoSnapshot({ imagem: imagemAlternativa })]);
  const chamadas = [];
  const repository = {
    async listarCatalogo() { return [produtoCatalogo()]; },
    async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); }
  };
  const aplicador = criarAplicadorSnapshot({ repository, clock: () => new Date('2026-12-01T10:00:00Z') });
  const resultado = await aplicador.executar({ snapshot, cobertura: coberturaDoSnapshot(snapshot) });

  assert.equal(resultado.status, 'completed');
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].produtoId, 'produto-1');
  assert.equal(chamadas[0].sourceProductId, 'ifonte-1');
  assert.equal(chamadas[0].imagem, imagemAlternativa);
  assert.deepEqual(chamadas[0].custosAtualizados, [{
    tipo: 'variante',
    varianteId: 'variante-1',
    precoCusto: 7600,
    margemAtual: 2000
  }]);

  const semMudanca = produtoSnapshot();
  const snapshotSemMudanca = criarSnapshot([semMudanca]);
  const catalogoSemMudanca = produtoCatalogo({
    variants: [{
      ...produtoCatalogo().variants[0],
      precoCusto: 7600,
      preco: 9600
    }]
  });
  const aplicadorSemMudanca = criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return [catalogoSemMudanca]; },
      async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); }
    }
  });
  const resultadoSemMudanca = await aplicadorSemMudanca.executar({
    snapshot: snapshotSemMudanca,
    cobertura: coberturaDoSnapshot(snapshotSemMudanca)
  });
  assert.equal(resultadoSemMudanca.brands[0].updated, 0);
  assert.equal(chamadas.length, 1);
});

test('variante ambígua não altera custo nem disponibilidade', async () => {
  const snapshot = criarSnapshot([produtoSnapshot({ ofertas: [{
    condicao: 'Novo', cor: '', armazenamento: '256GB', preco: 7600
  }] })]);
  const chamadas = [];
  const resultado = await criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return [produtoCatalogo()]; },
      async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); }
    }
  }).executar({ snapshot, cobertura: coberturaDoSnapshot(snapshot) });

  assert.equal(resultado.brands[0].ambiguous, 1);
  assert.deepEqual(chamadas, []);
});

test('snapshot mínimo não é aplicado a todas as variantes', async () => {
  const snapshot = criarSnapshot([produtoSnapshot({
    precoMinimo: 10,
    ofertas: [{ condicao: 'Novo', cor: 'Natural Titanium', armazenamento: '256GB', preco: 7600 }]
  })]);
  const catalogo = produtoCatalogo({
    variants: [
      { ...produtoCatalogo().variants[0], _id: 'v-128', capacidade: '128GB', precoCusto: 6500 },
      produtoCatalogo().variants[0]
    ]
  });
  const chamadas = [];
  await criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return [catalogo]; },
      async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); }
    }
  }).executar({ snapshot, cobertura: coberturaDoSnapshot(snapshot) });

  assert.equal(chamadas.length, 1);
  assert.deepEqual(chamadas[0].custosAtualizados.map(item => item.varianteId), ['variante-1']);
  assert.equal(chamadas[0].custosAtualizados[0].precoCusto, 7600);
});

test('produto legado correspondente recebe custo e vira rascunho', async () => {
  const legado = {
    _id: 'legacy-1',
    nome: 'iPhone 17 Pro Max 256GB Titânio Natural',
    categoria: 'iPhones Lacrados',
    marca: 'Apple',
    imagem: produtoFonte.imagem,
    preco: 7000,
    precoPersonalizado: null,
    disponivel: true
  };
  const snapshot = criarSnapshot([produtoSnapshot()]);
  const chamadas = [];
  await criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return [legado]; },
      async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); }
    }
  }).executar({ snapshot, cobertura: coberturaDoSnapshot(snapshot) });

  assert.deepEqual(chamadas[0].custosAtualizados, [{
    tipo: 'legado',
    precoAnterior: 7000,
    precoCusto: 7600,
    precoPersonalizadoAtual: null,
    precoVendaAtual: 7990,
    margemAtual: 990
  }]);
});

test('HTTP 429 em qualquer marca bloqueia todas as escritas', async () => {
  const erro429 = Object.assign(new Error('HTTP 429'), { status: 429 });
  const apple = { ...produtoFonte, sourceProductId: 'ifonte-apple' };
  const xiaomi = { sourceProductId: 'ifonte-xiaomi', nome: 'Xiaomi 15', marca: 'Xiaomi', imagem: produtoFonte.imagem };
  const escritas = [];
  const chamadasDeMarca = [];
  const crawler = {
    async listarMarca(marca) {
      chamadasDeMarca.push(marca);
      return {
        completa: true,
        paginas: 1,
        produtos: marca === 'Apple' ? [apple] : marca === 'Xiaomi' ? [xiaomi] : [],
        cobertura: {
          consultaMarcaCompleta: true,
          catalogoPublicoCompleto: true,
          resultadosBuscaMarca: marca === 'Apple' || marca === 'Xiaomi' ? 1 : 0,
          resultadosPublicosDaMarca: marca === 'Apple' || marca === 'Xiaomi' ? 1 : 0,
          itensForaDaBuscaMarca: 0,
          itensDaBuscaForaDoCatalogo: 0
        }
      };
    },
    async detalharProduto(produto) {
      if (produto.sourceProductId === 'ifonte-xiaomi') throw erro429;
      return { completa: true, encontrado: true, produto, ofertas: [ofertaFonte] };
    }
  };
  const repository = {
    async listarCatalogo() { return catalogo; },
    async atualizarProdutoParaRascunho(dados) { escritas.push(dados); },
    async criarRascunho(dados) { escritas.push(dados); }
  };
  const resultado = await criarSincronizador({ crawler, repository }).executar({ dryRun: false });

  assert.equal(resultado.status, 'partial');
  assert.deepEqual(chamadasDeMarca, ['Apple', 'Xiaomi']);
  assert.deepEqual(escritas, []);
});

test('rascunho existente é reutilizado em nova execução', async () => {
  const draft = produtoCatalogo({
    catalogoStatus: 'rascunho',
    ifonteSync: { sourceProductId: 'ifonte-1' },
    disponivel: false
  });
  const snapshot = criarSnapshot([produtoSnapshot({ imagem: imagemAlternativa })]);
  const chamadas = [];
  const repository = {
    async listarCatalogo() { return [draft]; },
    async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); },
    async criarRascunho() { assert.fail('não deve criar outro rascunho'); }
  };
  const resultado = await criarAplicadorSnapshot({ repository }).executar({
    snapshot,
    cobertura: coberturaDoSnapshot(snapshot)
  });

  assert.equal(resultado.brands[0].drafts, 1);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].produtoId, 'produto-1');
});

test('produto novo sem imagem ou oferta válida não cria rascunho', async () => {
  for (const produto of [
    produtoSnapshot({ sourceProductId: 'new-no-image', imagem: '' }),
    produtoSnapshot({ sourceProductId: 'new-no-offer', ofertas: [] })
  ]) {
    const snapshot = criarSnapshot([produto]);
    const criados = [];
    const resultado = await criarAplicadorSnapshot({
      repository: {
        async listarCatalogo() { return []; },
        async criarRascunho(dados) { criados.push(dados); }
      }
    }).executar({ snapshot, cobertura: coberturaDoSnapshot(snapshot) });
    assert.equal(resultado.brands[0].drafts, 0);
    assert.deepEqual(criados, []);
  }
});

test('produto removido do snapshot não é apagado nem desativado', async () => {
  const chamadas = [];
  const snapshot = criarSnapshot([]);
  await criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return [produtoCatalogo()]; },
      async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); },
      async excluirProduto() { assert.fail('não deve excluir'); }
    }
  }).executar({ snapshot, cobertura: coberturaDoSnapshot(snapshot) });
  assert.deepEqual(chamadas, []);
});

test('snapshot incompleto não grava produtos', async () => {
  const snapshot = criarSnapshot([produtoSnapshot()]);
  const cobertura = coberturaDoSnapshot(snapshot);
  delete cobertura.Garmin;
  const chamadas = [];
  await assert.rejects(criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return [produtoCatalogo()]; },
      async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); }
    }
  }).executar({ snapshot, cobertura }), /Cobertura/);
  assert.deepEqual(chamadas, []);
});
