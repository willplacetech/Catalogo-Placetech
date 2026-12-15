const { test } = require('node:test');
const assert = require('node:assert/strict');

let criarSincronizador;
let criarAplicadorSnapshot;
let criarAplicadorManualIfonte;
try {
  ({ criarSincronizador, criarAplicadorSnapshot, criarAplicadorManualIfonte } = require('../services/ifonteSync'));
} catch (erro) {
  if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

let classificarMarca;
let validarImagemIfonte;
let extrairCartoesDOM;
let parsePrecoBRL;
try {
  ({
    classificarMarca,
    validarImagemIfonte,
    extrairCartoesDOM,
    parsePrecoBRL
  } = require('../services/ifontePublicCrawler'));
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

function produtoManual(overrides = {}) {
  const nome = overrides.nome || 'iPhone 18 Pro 256GB';
  return {
    sourceProductId: overrides.sourceProductId || 'manual-1',
    nome,
    marca: overrides.marca || 'Apple',
    imagem: overrides.imagem || produtoFonte.imagem,
    precoMinimo: overrides.precoMinimo ?? 7600,
    ofertas: overrides.ofertas || [{
      condicao: 'Novo',
      cor: 'Titânio Natural',
      armazenamento: '256GB',
      preco: 7600
    }]
  };
}

function escopoManual(products, overrides = {}) {
  return {
    query: 'iPhone 18',
    category: 'Celulares',
    condition: 'Novo',
    observedResults: products.length,
    resultLimit: 20,
    ...overrides
  };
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
  assert.deepEqual(resultado.comparativo, [{
    tipo: 'produto_existente',
    marca: 'Apple',
    produto: 'iPhone 17 Pro Max',
    produtoFonte: 'iPhone 17 Pro Max',
    sourceProductId: 'ifonte-1',
    produtoId: 'produto-1',
    variante: { cor: 'Titânio Natural', capacidade: '256GB' },
    custoAtual: 7000,
    custoProposto: 7600,
    precoVendaAtual: 9000,
    precoVendaProposto: 8250, // custo 7600 + margem da regra do iPhone novo (650)
    imagemAtual: null,
    imagemProposta: null
  }]);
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

test('modo parcial atualiza somente produtos validados e mantém falha de produto no histórico', async () => {
  const chamadasDeMarca = [];
  const produtoValido = { ...produtoFonte, precoMinimo: 7600 };
  const dependencias = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        chamadasDeMarca.push(marca);
        const produtos = marca === 'Apple' ? [produtoValido] : [];
        return {
          completa: marca !== 'Apple',
          paginas: 1,
          produtos,
          ...(marca === 'Apple' ? {
            failureCode: 'INVALID_PRODUCT',
            falhas: [{
              brand: 'Apple',
              name: 'AirPods Max 1 USB-C',
              failureCode: 'INVALID_PRODUCT',
              message: 'Imagem pública inválida.'
            }]
          } : {}),
          cobertura: {
            consultaMarcaCompleta: marca !== 'Apple',
            catalogoPublicoCompleto: marca !== 'Apple',
            resultadosBuscaMarca: produtos.length,
            resultadosPublicosDaMarca: produtos.length,
            itensForaDaBuscaMarca: 0,
            itensDaBuscaForaDoCatalogo: 0
          }
        };
      }
    }
  });

  const resultado = await criarSincronizador(dependencias).executar({
    dryRun: false,
    allowPartial: true
  });

  assert.equal(resultado.status, 'partial');
  assert.equal(resultado.brands[0].status, 'partial');
  assert.equal(resultado.brands[0].updated, 1);
  assert.deepEqual(chamadasDeMarca, ['Apple', 'Xiaomi', 'Garmin']);
  assert.deepEqual(resultado.falhas, [{
    marca: 'Apple',
    failureCode: 'INVALID_PRODUCT',
    mensagem: 'Imagem pública inválida.'
  }]);
  assert.equal(dependencias.escritas.length, 1);
  assert.equal(dependencias.escritas[0].tipo, 'rascunhoExistente');
});

test('modo parcial aplica produtos validados antes de timeout e continua as outras marcas', async () => {
  const chamadasDeMarca = [];
  const produtoValido = { ...produtoFonte, precoMinimo: 7600 };
  const dependencias = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        chamadasDeMarca.push(marca);
        if (marca !== 'Apple') {
          return {
            completa: true,
            paginas: 1,
            produtos: [],
            cobertura: {
              consultaMarcaCompleta: true,
              catalogoPublicoCompleto: true,
              resultadosBuscaMarca: 0,
              resultadosPublicosDaMarca: 0,
              itensForaDaBuscaMarca: 0,
              itensDaBuscaForaDoCatalogo: 0
            }
          };
        }
        return {
          completa: false,
          paginas: 1,
          produtos: [produtoValido],
          failureCode: 'COLLECTION_FAILED',
          scope: { query: '', category: 'Apple', condition: '', observedResults: 1 },
          falhas: [{
            brand: 'Apple',
            failureCode: 'COLLECTION_FAILED',
            message: 'A busca expirou depois de validar um produto.'
          }]
        };
      }
    }
  });

  const resultado = await criarSincronizador(dependencias).executar({
    dryRun: false,
    allowPartial: true
  });

  assert.equal(resultado.status, 'partial');
  assert.equal(resultado.brands[0].status, 'partial');
  assert.deepEqual(chamadasDeMarca, ['Apple', 'Xiaomi', 'Garmin']);
  assert.equal(resultado.brands[0].updated, 1);
  assert.deepEqual(resultado.falhas, [{
    marca: 'Apple',
    failureCode: 'COLLECTION_FAILED',
    mensagem: 'A busca expirou depois de validar um produto.'
  }]);
  assert.equal(dependencias.escritas.length, 1);
  assert.equal(dependencias.escritas[0].tipo, 'rascunhoExistente');
});

test('modo parcial ignora marca sem produtos após timeout e aplica dados validados das seguintes', async () => {
  const chamadasDeMarca = [];
  const produtoXiaomi = {
    sourceProductId: 'xiaomi-new',
    nome: 'Xiaomi Smart Band 10',
    marca: 'Xiaomi',
    imagem: '',
    precoMinimo: 100,
    offerUrl: 'https://ifonte.com/#/lojista/produtos/xiaomi-new'
  };
  const ofertaXiaomi = {
    marca: 'Xiaomi',
    nome: produtoXiaomi.nome,
    condicao: 'Novo',
    cor: 'Preta',
    armazenamento: 'Padrão',
    preco: 100,
    offerUrl: produtoXiaomi.offerUrl
  };
  const dependencias = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        chamadasDeMarca.push(marca);
        if (marca === 'Apple') {
          return {
            completa: false,
            paginas: 0,
            produtos: [],
            failureCode: 'COLLECTION_FAILED',
            falhas: [{
              brand: 'Apple',
              failureCode: 'COLLECTION_FAILED',
              message: 'A busca expirou antes de validar produtos.'
            }]
          };
        }
        return {
          completa: true,
          paginas: 1,
          produtos: marca === 'Xiaomi' ? [produtoXiaomi] : [],
          cobertura: {
            consultaMarcaCompleta: true,
            catalogoPublicoCompleto: true,
            resultadosBuscaMarca: marca === 'Xiaomi' ? 1 : 0,
            resultadosPublicosDaMarca: marca === 'Xiaomi' ? 1 : 0,
            itensForaDaBuscaMarca: 0,
            itensDaBuscaForaDoCatalogo: 0
          }
        };
      },
      async detalharProduto(produto) {
        return {
          completa: true,
          encontrado: true,
          produto,
          ofertas: [ofertaXiaomi]
        };
      }
    }
  });

  const resultado = await criarSincronizador(dependencias).executar({
    dryRun: false,
    allowPartial: true
  });

  assert.equal(resultado.status, 'partial');
  assert.deepEqual(chamadasDeMarca, ['Apple', 'Xiaomi', 'Garmin']);
  assert.equal(resultado.brands[0].status, 'partial');
  assert.equal(resultado.brands[1].drafts, 1);
  assert.deepEqual(resultado.falhas, [{
    marca: 'Apple',
    failureCode: 'COLLECTION_FAILED',
    mensagem: 'A busca expirou antes de validar produtos.'
  }]);
  assert.equal(dependencias.escritas.length, 1);
  assert.equal(dependencias.escritas[0].tipo, 'rascunho');
});

test('modo parcial continua bloqueando alterações quando a falha não é de produto', async () => {
  const chamadasDeMarca = [];
  const dependencias = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        chamadasDeMarca.push(marca);
        return marca === 'Apple'
          ? {
            completa: false,
            paginas: 1,
            produtos: [produtoFonte],
            failureCode: 'COVERAGE_INCOMPLETE',
            erro: 'Cobertura pública incompleta.',
            falhas: []
          }
          : { completa: true, paginas: 1, produtos: [] };
      }
    }
  });

  const resultado = await criarSincronizador(dependencias).executar({
    dryRun: false,
    allowPartial: true
  });

  assert.equal(resultado.status, 'partial');
  assert.deepEqual(dependencias.escritas, []);
  assert.deepEqual(chamadasDeMarca, ['Apple']);
});

test('modo parcial atualiza a união validada em divergência de cobertura e registra o estado parcial', async () => {
  const chamadasDeMarca = [];
  const produtoValido = { ...produtoFonte, precoMinimo: 7600 };
  const dependencias = criarDependencias({
    crawler: {
      async listarMarca(marca) {
        chamadasDeMarca.push(marca);
        const produtos = marca === 'Apple' ? [produtoValido] : [];
        return marca === 'Apple'
          ? {
            completa: false,
            paginas: 2,
            produtos,
            failureCode: 'COVERAGE_INCOMPLETE',
            erro: 'A busca por aliases encontrou produtos extras.',
            falhas: [{
              brand: 'Apple',
              failureCode: 'COVERAGE_INCOMPLETE',
              message: 'A busca por aliases encontrou produtos extras.'
            }],
            cobertura: {
              consultaMarcaCompleta: true,
              catalogoPublicoCompleto: false,
              resultadosBuscaMarca: 2,
              resultadosPublicosDaMarca: 1,
              itensForaDaBuscaMarca: 0,
              itensDaBuscaForaDoCatalogo: 1
            }
          }
          : {
            completa: true,
            paginas: 1,
            produtos,
            cobertura: {
              consultaMarcaCompleta: true,
              catalogoPublicoCompleto: true,
              resultadosBuscaMarca: 0,
              resultadosPublicosDaMarca: 0,
              itensForaDaBuscaMarca: 0,
              itensDaBuscaForaDoCatalogo: 0
            }
          };
      }
    }
  });

  const resultado = await criarSincronizador(dependencias).executar({
    dryRun: false,
    allowPartial: true
  });

  assert.equal(resultado.status, 'partial');
  assert.equal(resultado.brands[0].status, 'partial');
  assert.deepEqual(chamadasDeMarca, ['Apple', 'Xiaomi', 'Garmin']);
  assert.equal(resultado.brands[0].updated, 1);
  assert.deepEqual(resultado.falhas, [{
    marca: 'Apple',
    failureCode: 'COVERAGE_INCOMPLETE',
    mensagem: 'A busca por aliases encontrou produtos extras.'
  }]);
  assert.equal(dependencias.escritas.length, 1);
  assert.equal(dependencias.escritas[0].tipo, 'rascunhoExistente');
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
  assert.equal(resultado.failureCode, 'RATE_LIMITED');
  assert.equal(resultado.falhas[0].failureCode, 'RATE_LIMITED');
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
  assert.equal(resultado.comparativo[0].tipo, 'novo_rascunho');
  assert.equal(resultado.comparativo[0].custoAtual, null);
  assert.equal(resultado.comparativo[0].custoProposto, 7600);
  assert.equal(dependencias.escritas[0].tipo, 'rascunho');
  assert.equal(dependencias.escritas[0].dados.catalogoStatus, 'rascunho');
  assert.equal(dependencias.escritas[0].dados.disponivel, false);
  assert.equal(dependencias.escritas[0].dados.variants[0].precoCusto, 7600);
  assert.equal(dependencias.escritas[0].dados.variants[0].margem, 650); // regra do iPhone novo
  assert.equal(dependencias.escritas[0].dados.variants[0].preco, 8250);
  assert.equal(dependencias.escritas[0].dados.variants[0].disponivel, false);
});

test('imagem inconsistente gera rascunho novo com aviso sem importar a imagem', async () => {
  const produtoNovo = {
    ...produtoFonte,
    sourceProductId: 'ifonte-sem-imagem',
    nome: 'iPhone 18 Pro',
    imagem: 'https://example.com/imagem-inconsistente.jpg'
  };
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
  assert.equal(dependencias.escritas[0].dados.imagem, '');
  assert.deepEqual(dependencias.escritas[0].dados.variants[0].imagens, []);
  assert.match(resultado.avisosImagem[0].mensagem, /inválida ou ausente/);
  assert.match(resultado.comparativo[0].avisoImagem, /inválida ou ausente/);
});

test('coletor público classifica marcas e extrai dados da interface DOM', () => {
  assert.equal(typeof classificarMarca, 'function');
  assert.equal(typeof validarImagemIfonte, 'function');
  assert.equal(typeof extrairCartoesDOM, 'function');
  assert.equal(typeof parsePrecoBRL, 'function');
  assert.equal(classificarMarca('iPhone 17 Pro Max'), 'Apple');
  assert.equal(classificarMarca('Redmi Note 14'), 'Xiaomi');
  assert.equal(classificarMarca('GPS Garmin Forerunner 970'), 'Garmin');
  assert.equal(classificarMarca('Google Fitbit Versa'), null);
  assert.equal(parsePrecoBRL('R$\u00a07.600,00'), 7600);
  assert.equal(validarImagemIfonte(
    'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/catalogo/produtos/phone.jpg'
  ), true);
  assert.equal(validarImagemIfonte('http://127.0.0.1/private.jpg'), false);
  assert.equal(validarImagemIfonte('https://example.com/image.jpg'), false);
});

test('CLI sincroniza usando resultados completos do coletor simulado', async () => {
  const dependencias = criarDependencias();
  const resultado = await criarSincronizador(dependencias).executar();
  assert.equal(resultado.status, 'dry_run');
  assert.deepEqual(dependencias.chamadasDeMarca, ['Apple', 'Xiaomi', 'Garmin']);
});

test('produto existente atualiza somente o preço e preserva a imagem do catálogo', async () => {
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
  assert.equal(chamadas[0].imagem, null);
  assert.deepEqual(chamadas[0].custosAtualizados, [{
    tipo: 'variante',
    varianteId: 'variante-1',
    precoCusto: 7600,
    margemAtual: 2000
  }]);

  const semMudanca = produtoSnapshot({ imagem: imagemAlternativa });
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

test('produto novo sem imagem confiável vira rascunho sem sobrescrever imagem', async () => {
  const criados = [];
  const snapshot = criarSnapshot([
    produtoSnapshot({ sourceProductId: 'new-no-image', imagem: '' })
  ]);
  const resultado = await criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return []; },
      async criarRascunho(dados) { criados.push(dados); }
    }
  }).executar({ snapshot, cobertura: coberturaDoSnapshot(snapshot) });

  assert.equal(resultado.brands[0].drafts, 1);
  assert.equal(criados.length, 1);
  assert.equal(criados[0].imagem, '');
  assert.deepEqual(criados[0].variants[0].imagens, []);

  const snapshotSemOferta = criarSnapshot([
    produtoSnapshot({ sourceProductId: 'new-no-offer', ofertas: [] })
  ]);
  const semOferta = await criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return []; },
      async criarRascunho() { assert.fail('não deve criar rascunho sem oferta'); }
    }
  }).executar({ snapshot: snapshotSemOferta, cobertura: coberturaDoSnapshot(snapshotSemOferta) });
  assert.equal(semOferta.brands[0].drafts, 0);
});

test('produto existente atualiza preço mesmo com imagem pública inválida e mantém a imagem atual', async () => {
  const chamadas = [];
  const snapshot = criarSnapshot([
    produtoSnapshot({ imagem: 'https://example.com/imagem-inconsistente.jpg' })
  ]);
  const resultado = await criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return [produtoCatalogo()]; },
      async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); }
    }
  }).executar({ snapshot, cobertura: coberturaDoSnapshot(snapshot) });

  assert.equal(resultado.brands[0].updated, 1);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].imagem, null);
  assert.equal(chamadas[0].custosAtualizados[0].precoCusto, 7600);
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

test('manual preview classifies missing tracked matching ambiguous and invalid products', async () => {
  assert.equal(typeof criarAplicadorManualIfonte, 'function');
  const produtos = [
    produtoManual({ sourceProductId: 'missing' }),
    produtoManual({ sourceProductId: 'tracked', nome: 'iPhone 17 Pro Max 256GB' }),
    produtoManual({ sourceProductId: 'match', nome: 'Redmi Note 14 256GB', marca: 'Xiaomi' }),
    produtoManual({
      sourceProductId: 'ambiguous',
      nome: 'iPhone 17 Pro Max 256GB',
      ofertas: [
        { condicao: 'Novo', cor: 'Titânio Natural', armazenamento: '256GB', preco: 7600 }
      ]
    }),
    produtoManual({ sourceProductId: 'invalid', precoMinimo: 0 })
  ];
  const catalogoManual = [
    catalogo[0],
    {
      _id: 'xiaomi-product',
      nome: 'Redmi Note 14',
      marca: 'Xiaomi',
      categoria: 'Lacrado',
      variants: [{
        _id: 'xiaomi-variant',
        cor: 'Titânio Natural',
        capacidade: '256GB',
        preco: 1000
      }]
    },
    {
      ...catalogo[0],
      _id: 'produto-ambiguous',
      variants: [
        { _id: 'variant-a', cor: 'Titânio Natural', capacidade: '256GB', preco: 9000 },
        { _id: 'variant-b', cor: 'Titânio Natural', capacidade: '256GB', preco: 9100 }
      ]
    }
  ];
  const escritas = [];
  const resultado = await criarAplicadorManualIfonte({
    repository: {
      async listarCatalogo() { return catalogoManual; },
      async rascunhoExiste(id) { return id === 'tracked'; },
      async criarRascunho(draft) { escritas.push(draft); }
    }
  }).preview({ scope: escopoManual(produtos), products: produtos });

  assert.deepEqual(resultado.candidates.map(item => item.status), [
    'missing', 'already_tracked', 'catalog_match', 'ambiguous', 'invalid'
  ]);
  assert.deepEqual(escritas, []);
});

test('manual sync inserts only missing products as unavailable drafts', async () => {
  const produto = produtoManual({ sourceProductId: 'new-product' });
  const escritas = [];
  const resultado = await criarAplicadorManualIfonte({
    repository: {
      async listarCatalogo() { return []; },
      async rascunhoExiste() { return false; },
      async criarRascunho(draft) { escritas.push(draft); return true; },
      async atualizarProdutoParaRascunho() { assert.fail('não deve alterar produto existente'); },
      async atualizarCustoVariante() { assert.fail('não deve alterar custo existente'); },
      async atualizarCustoLegado() { assert.fail('não deve alterar custo legado'); }
    }
  }).sync({ scope: escopoManual([produto]), products: [produto] });

  assert.equal(resultado.status, 'completed');
  assert.deepEqual(resultado.candidates.map(item => item.status), ['missing']);
  assert.equal(resultado.candidates[0].created, true);
  assert.equal(escritas.length, 1);
  assert.equal(escritas[0].ifonteSync.sourceProductId, 'new-product');
  assert.equal(escritas[0].catalogoStatus, 'rascunho');
  assert.equal(escritas[0].disponivel, false);
  assert.equal(escritas[0].variants[0].estoque, 0);
  assert.equal(escritas[0].variants[0].disponivel, false);
});

test('manual sync is idempotent for a tracked source ID', async () => {
  const produto = produtoManual({ sourceProductId: 'already-synced' });
  let tentativasDeCriacao = 0;
  const resultado = await criarAplicadorManualIfonte({
    repository: {
      async listarCatalogo() { return []; },
      async rascunhoExiste() { return true; },
      async criarRascunho() { tentativasDeCriacao++; }
    }
  }).sync({ scope: escopoManual([produto]), products: [produto] });

  assert.equal(tentativasDeCriacao, 0);
  assert.equal(resultado.status, 'completed');
  assert.deepEqual(resultado.candidates.map(item => item.status), ['already_tracked']);
});

test('manual sync writes nothing for an incomplete or ambiguous scope', async () => {
  const produto = produtoManual({ sourceProductId: 'candidate' });
  for (const caso of [
    {
      scope: escopoManual([produto], { observedResults: 20 }),
      catalog: []
    },
    {
      scope: escopoManual([produto]),
      catalog: [{
        ...catalogo[0],
        variants: [
          { _id: 'variant-a', cor: 'Titânio Natural', capacidade: '256GB', preco: 9000 },
          { _id: 'variant-b', cor: 'Titânio Natural', capacidade: '256GB', preco: 9100 }
        ]
      }],
      product: produtoManual({ sourceProductId: 'candidate', nome: 'iPhone 17 Pro Max 256GB' })
    },
    {
      scope: escopoManual([produto, produto]),
      catalog: []
    }
  ]) {
    const escritas = [];
    const products = caso.product ? [caso.product] : caso.scope.observedResults === 20
      ? [produto] : caso.scope.observedResults === 2 ? [produto, produto] : [produto];
    const resultado = await criarAplicadorManualIfonte({
      repository: {
        async listarCatalogo() { return caso.catalog; },
        async rascunhoExiste() { return false; },
        async criarRascunho(draft) { escritas.push(draft); }
      }
    }).sync({ scope: caso.scope, products });
    assert.notEqual(resultado.status, 'completed');
    assert.deepEqual(escritas, []);
  }
});

test('manual sync creates drafts without importing inconsistent source images', async () => {
  const products = [
    produtoManual({ sourceProductId: 'valid-first' }),
    produtoManual({ sourceProductId: 'invalid-second', imagem: 'https://example.com/image.jpg' })
  ];
  const escritas = [];
  const resultado = await criarAplicadorManualIfonte({
    repository: {
      async listarCatalogo() { return []; },
      async rascunhoExiste() { return false; },
      async criarRascunho(draft) { escritas.push(draft); }
    }
  }).sync({ scope: escopoManual(products), products });

  assert.equal(resultado.status, 'completed');
  assert.deepEqual(resultado.candidates.map(item => item.status), ['missing', 'missing']);
  assert.equal(escritas.length, 2);
  assert.equal(escritas[1].imagem, '');
  assert.deepEqual(escritas[1].variants[0].imagens, []);
});

test('manual sync blocks missing IDs invalid prices and invalid offers', async () => {
  const invalidProducts = [
    { ...produtoManual({ sourceProductId: 'ignored' }), sourceProductId: '' },
    produtoManual({ sourceProductId: 'invalid-minimum', precoMinimo: 0 }),
    produtoManual({ sourceProductId: 'invalid-offer', ofertas: [] }),
    produtoManual({
      sourceProductId: 'invalid-offer-price',
      ofertas: [{ condicao: 'Novo', cor: 'Natural', armazenamento: '256GB', preco: 0 }]
    })
  ];
  for (const product of invalidProducts) {
    const escritas = [];
    const resultado = await criarAplicadorManualIfonte({
      repository: {
        async listarCatalogo() { return []; },
        async rascunhoExiste() { return false; },
        async criarRascunho(draft) { escritas.push(draft); }
      }
    }).sync({ scope: escopoManual([product]), products: [product] });
    assert.equal(resultado.status, 'blocked');
    assert.equal(resultado.candidates[0].status, 'invalid');
    assert.deepEqual(escritas, []);
  }
});

test('manual sync rejects duplicate public offers before creating a draft', async () => {
  const product = produtoManual({
    sourceProductId: 'duplicate-offers',
    ofertas: [
      { condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 7600 },
      { condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 7700 }
    ]
  });
  const escritas = [];
  const resultado = await criarAplicadorManualIfonte({
    repository: {
      async listarCatalogo() { return []; },
      async rascunhoExiste() { return false; },
      async criarRascunho(draft) { escritas.push(draft); }
    }
  }).sync({ scope: escopoManual([product]), products: [product] });

  assert.equal(resultado.status, 'blocked');
  assert.equal(resultado.candidates[0].status, 'invalid');
  assert.deepEqual(escritas, []);
});

test('manual sync reclassifies a candidate immediately before insertion', async () => {
  const product = produtoManual({
    sourceProductId: 'catalog-race',
    nome: 'iPhone 17 Pro Max 256GB'
  });
  let catalogReads = 0;
  let createCalls = 0;
  const resultado = await criarAplicadorManualIfonte({
    repository: {
      async listarCatalogo() {
        catalogReads++;
        return catalogReads === 1 ? [] : [catalogo[0]];
      },
      async rascunhoExiste() { return false; },
      async criarRascunho() { createCalls++; }
    }
  }).sync({ scope: escopoManual([product]), products: [product] });

  assert.equal(resultado.status, 'completed');
  assert.equal(resultado.candidates[0].status, 'catalog_match');
  assert.equal(createCalls, 0);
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

test('imagem inválida não bloqueia a validação de produto na aplicação parcial', async () => {
  const snapshot = criarSnapshot([
    produtoSnapshot({ imagem: 'https://example.com/untrusted.jpg' })
  ]);
  const chamadas = [];

  const resultado = await criarAplicadorSnapshot({
    repository: {
      async listarCatalogo() { return [produtoCatalogo()]; },
      async atualizarProdutoParaRascunho(dados) { chamadas.push(dados); }
    }
  }).executar({
    snapshot,
    allowPartial: true,
    failures: [{
      brand: 'Apple',
      failureCode: 'INVALID_PRODUCT',
      message: 'Outro produto não pôde ser validado.'
    }]
  });

  assert.equal(resultado.brands[0].updated, 1);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].imagem, null);
});
