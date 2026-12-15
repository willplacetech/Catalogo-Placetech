const { afterEach, beforeEach, mock, test } = require('node:test');
const assert = require('node:assert/strict');

beforeEach(() => {
  mock.timers.enable({ apis: ['Date'], now: new Date('2026-01-15T10:00:00Z') });
});

afterEach(() => {
  mock.timers.reset();
});

let criarRepositorioIfonte;
try {
  ({ criarRepositorioIfonte } = require('../services/ifonteRepository'));
} catch (erro) {
  if (erro.code !== 'MODULE_NOT_FOUND') throw erro;
}

test('atualiza custo, margem, venda e metadados da variante identificada', async () => {
  assert.equal(typeof criarRepositorioIfonte, 'function');
  let operacao;
  const Produto = {
    find: () => ({ lean: async () => [{ _id: 'p1', variants: [] }] }),
    findOne: () => ({ lean: async () => ({
      variants: [{ _id: 'v1', preco: 400, precoCusto: 300 }]
    }) }),
    updateOne: async (...argumentos) => { operacao = argumentos; return { matchedCount: 1 }; },
    updateMany: async (...argumentos) => { operacao = argumentos; return { matchedCount: 1 }; }
  };
  const Execucao = { create: async () => {} };
  const repository = criarRepositorioIfonte({ Produto, Execucao });

  await repository.atualizarCustoVariante({
    produtoId: 'p1',
    varianteId: 'v1',
    precoCusto: 321,
    ifonteSync: { status: 'updated', confirmedAt: new Date() }
  });

  const campos = Object.keys(operacao[1].$set);
  assert.deepEqual(campos.sort(), [
    'variants.$[variant].ifonteSync.confirmedAt',
    'variants.$[variant].ifonteSync.status',
    'variants.$[variant].margem',
    'variants.$[variant].preco',
    'variants.$[variant].precoCusto'
  ].sort());
  assert.equal(operacao[1].$set['variants.$[variant].margem'], 100);
  assert.equal(operacao[1].$set['variants.$[variant].preco'], 421);
  assert.deepEqual(operacao[2].arrayFilters, [{
    'variant._id': 'v1',
    'variant.preco': 400,
    'variant.precoCusto': 300,
    'variant.margem': { $exists: false }
  }]);
  assert.equal('variants.$[variant].estoque' in operacao[1].$set, false);

  await repository.marcarVariantes({
    produtoIds: ['p1'],
    ignorarVarianteIds: ['v2'],
    status: 'ambiguous',
    lastAttemptAt: new Date(),
    sourceProductId: 'source1',
    offerUrl: 'https://ifonte.com/product',
    message: 'Oferta ambígua'
  });
  assert.equal(operacao[1].$set['variants.$[variant].ifonteSync.status'], 'ambiguous');
  assert.deepEqual(operacao[2].arrayFilters, [{ 'variant._id': { $nin: ['v2'] } }]);
});

test('recalcula preço de venda após sincronizar custo mantendo margem da variante', async () => {
  const atual = {
    variants: [{ _id: 'v1', preco: 1250, precoCusto: 1000, margem: 250 }]
  };
  let operacao;
  const Produto = {
    findOne: () => ({ lean: async () => atual }),
    updateOne: async (...argumentos) => { operacao = argumentos; return { matchedCount: 1 }; }
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  await repository.atualizarCustoVariante({
    produtoId: 'p1',
    varianteId: 'v1',
    precoCusto: 1100,
    ifonteSync: { status: 'updated' }
  });

  assert.equal(operacao[1].$set['variants.$[variant].precoCusto'], 1100);
  assert.equal(operacao[1].$set['variants.$[variant].margem'], 250);
  assert.equal(operacao[1].$set['variants.$[variant].preco'], 1350);
});

test('preserva venda de variante sem custo anterior e cria margem para próximas sincronizações', async () => {
  const atual = { variants: [{ _id: 'v1', preco: 5000 }] };
  let operacao;
  const Produto = {
    findOne: () => ({ lean: async () => atual }),
    updateOne: async (...argumentos) => { operacao = argumentos; return { matchedCount: 1 }; }
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  await repository.atualizarCustoVariante({
    produtoId: 'p1',
    varianteId: 'v1',
    precoCusto: 4600,
    ifonteSync: { status: 'updated' }
  });

  assert.equal(operacao[1].$set['variants.$[variant].precoCusto'], 4600);
  assert.equal(operacao[1].$set['variants.$[variant].margem'], 400);
  assert.equal(operacao[1].$set['variants.$[variant].preco'], 5000);
});

test('atualiza custo legado recalculando a venda e preservando a margem atual', async () => {
  const operacoes = [];
  const Produto = {
    findOne: () => ({ lean: async () => ({ nome: 'Produto legado', categoria: 'Lacrado' }) }),
    updateOne: async (...argumentos) => {
      operacoes.push(argumentos);
      return { matchedCount: 1 };
    }
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });
  const ifonteSync = {
    status: 'updated',
    confirmedAt: new Date(),
    sourceProductId: 'source-legacy',
    offerUrl: 'https://ifonte.com/product'
  };

  await repository.atualizarCustoLegado({
    produtoId: 'legacy-1',
    precoAnterior: 7000,
    precoCusto: 7600,
    precoPersonalizadoAtual: null,
    precoVendaAtual: 7990,
    ifonteSync
  });
  await repository.atualizarCustoLegado({
    produtoId: 'legacy-2',
    precoAnterior: 7000,
    precoCusto: 7600,
    precoPersonalizadoAtual: 8500,
    precoVendaAtual: 8500,
    ifonteSync
  });

  assert.equal(operacoes[0][1].$set.preco, 7600);
  assert.equal(operacoes[0][1].$set.precoPersonalizado, 8590);
  assert.equal(operacoes[0][1].$set.margem, 990);
  assert.equal('ifonteSync.sourceProductId' in operacoes[0][1].$set, false);
  assert.equal(operacoes[0][0].preco, 7000);
  assert.equal(operacoes[0][0].precoPersonalizado, null);
  assert.deepEqual(operacoes[0][0].$or, [{ variants: { $exists: false } }, { variants: { $size: 0 } }]);
  assert.equal(operacoes[1][1].$set.preco, 7600);
  assert.equal(operacoes[1][1].$set.precoPersonalizado, 9100);
  assert.equal(operacoes[1][1].$set.margem, 1500);
  assert.equal(operacoes[1][0].precoPersonalizado, 8500);
});

test('registra falhas de correspondência no estado legado sem alterar custos', async () => {
  let operacao;
  const Produto = {
    updateMany: async (...argumentos) => { operacao = argumentos; return { matchedCount: 1 }; }
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  await repository.marcarLegados({
    produtoIds: ['legacy-1', 'legacy-2'],
    ignorarProdutoIds: ['legacy-2'],
    status: 'not_found',
    lastAttemptAt: new Date('2026-11-27T14:00:00.000Z'),
    sourceProductId: 'ifonte-1',
    offerUrl: 'https://ifonte.com/product',
    message: 'Variante não cadastrada.'
  });

  assert.deepEqual(operacao[0], {
    _id: { $in: ['legacy-1', 'legacy-2'], $nin: ['legacy-2'] },
    $or: [{ variants: { $exists: false } }, { variants: { $size: 0 } }]
  });
  assert.deepEqual(operacao[1].$set, {
    'ifonteSync.status': 'not_found',
    'ifonteSync.lastAttemptAt': new Date('2026-11-27T14:00:00.000Z'),
    'ifonteSync.offerUrl': 'https://ifonte.com/product',
    'ifonteSync.message': 'Variante não cadastrada.',
    disponivel: false
  });
  assert.equal('preco' in operacao[1].$set, false);
});

test('trata colisão do ID único da iFonte como rascunho já existente', async () => {
  const erro = Object.assign(new Error('duplicate source product'), {
    code: 11000,
    keyPattern: { 'ifonteSync.sourceProductId': 1 },
    keyValue: { 'ifonteSync.sourceProductId': 'source1' }
  });
  const Produto = {
    create: async () => { throw erro; },
    exists: async () => null
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  assert.equal(await repository.criarRascunho({
    ifonteSync: { sourceProductId: 'source1' }
  }), false);
});

test('não engole colisões de outros índices únicos ao criar rascunho', async () => {
  const erro = Object.assign(new Error('duplicate SKU'), {
    code: 11000,
    keyPattern: { sku: 1 },
    keyValue: { sku: 'duplicate-sku' }
  });
  const Produto = {
    create: async () => { throw erro; },
    exists: async () => null
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  await assert.rejects(repository.criarRascunho({
    ifonteSync: { sourceProductId: 'source1' }
  }), erro);
});

test('atualiza imagem e custo de variante com estado rascunho', async () => {
  const produtoAtual = {
    _id: 'p1',
    __v: 4,
    nome: 'Nome preservado',
    imagem: 'old.jpg',
    disponivel: true,
    variants: [
      { _id: 'v1', preco: 400, precoCusto: 300, margem: 100, estoque: 9, imagens: ['variant.jpg'], disponivel: true },
      { _id: 'v2', preco: 600, precoCusto: 500, margem: 100, estoque: 3, disponivel: true }
    ]
  };
  let operacao;
  const Produto = {
    findOne: () => ({ lean: async () => produtoAtual }),
    updateOne: async (...argumentos) => { operacao = argumentos; return { matchedCount: 1 }; }
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  await repository.atualizarProdutoParaRascunho({
    produtoId: 'p1',
    sourceProductId: 'source1',
    imagem: 'new.jpg',
    custosAtualizados: [{ tipo: 'variante', varianteId: 'v1', precoCusto: 350, margemAtual: 100 }],
    lastAttemptAt: new Date('2026-12-01T10:00:00Z'),
    offerUrl: 'https://ifonte.com/#/lojista/produtos/source1'
  });

  assert.equal(operacao[0]._id, 'p1');
  assert.equal(operacao[0].__v, 4);
  assert.deepEqual(operacao[1].$set, {
    imagem: 'new.jpg',
    disponivel: false,
    catalogoStatus: 'rascunho',
    'ifonteSync.status': 'pending_review',
    'ifonteSync.lastAttemptAt': new Date('2026-12-01T10:00:00Z'),
    'ifonteSync.sourceProductId': 'source1',
    'ifonteSync.offerUrl': 'https://ifonte.com/#/lojista/produtos/source1',
    'ifonteSync.message': 'Alterações aguardam revisão administrativa.',
    'variants.$[all].disponivel': false,
    'variants.$[confirmado0].precoCusto': 350,
    'variants.$[confirmado0].margem': 100,
    'variants.$[confirmado0].preco': 450,
    'variants.$[confirmado0].ifonteSync.status': 'pending_review',
    'variants.$[confirmado0].ifonteSync.lastAttemptAt': new Date('2026-12-01T10:00:00Z'),
    'variants.$[confirmado0].ifonteSync.sourceProductId': 'source1',
    'variants.$[confirmado0].ifonteSync.offerUrl': 'https://ifonte.com/#/lojista/produtos/source1',
    'variants.$[confirmado0].ifonteSync.message': 'Alterações aguardam revisão administrativa.'
  });
  assert.equal(operacao[1].$inc.__v, 1);
  assert.equal(operacao[2].arrayFilters.length, 2);
});

test('atualiza custo de produto legado com estado rascunho', async () => {
  let operacao;
  const Produto = {
    findOne: () => ({ lean: async () => ({
      _id: 'legacy',
      preco: 7000,
      precoPersonalizado: null,
      disponivel: true,
      variants: []
    }) }),
    updateOne: async (...argumentos) => { operacao = argumentos; return { matchedCount: 1 }; }
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  await repository.atualizarProdutoParaRascunho({
    produtoId: 'legacy',
    sourceProductId: 'source1',
    imagem: null,
    custosAtualizados: [{
      tipo: 'legado',
      precoAnterior: 7000,
      precoCusto: 7600,
      precoPersonalizadoAtual: null,
      precoVendaAtual: 7990,
      margemAtual: 990
    }],
    lastAttemptAt: new Date(),
    offerUrl: 'https://ifonte.com/product'
  });

  assert.equal(operacao[1].$set.preco, 7600);
  assert.equal(operacao[1].$set.precoPersonalizado, 8590);
  assert.equal(operacao[1].$set.margem, 990);
  assert.equal(operacao[1].$set.catalogoStatus, 'rascunho');
  assert.equal(operacao[1].$set.disponivel, false);
  assert.equal(operacao[1].$set['ifonteSync.sourceProductId'], 'source1');
});

test('não altera nome estoque ou imagens de variante', async () => {
  const atual = {
    _id: 'p1',
    nome: 'Nome original',
    variants: [{
      _id: 'v1',
      preco: 400,
      precoCusto: 300,
      margem: 100,
      estoque: 8,
      imagens: ['variant-original.jpg']
    }]
  };
  let operacao;
  const Produto = {
    findOne: () => ({ lean: async () => atual }),
    updateOne: async (...argumentos) => { operacao = argumentos; return { matchedCount: 1 }; }
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  await repository.atualizarProdutoParaRascunho({
    produtoId: 'p1',
    sourceProductId: 'source1',
    imagem: 'new-root.jpg',
    custosAtualizados: [{ tipo: 'variante', varianteId: 'v1', precoCusto: 350, margemAtual: 100 }],
    lastAttemptAt: new Date(),
    offerUrl: 'https://ifonte.com/product'
  });

  const campos = Object.keys(operacao[1].$set);
  assert.equal(campos.some(campo => /(^|\\.)nome$|estoque|\\.imagens/.test(campo)), false);
  assert.equal(operacao[1].$set.imagem, 'new-root.jpg');
});

test('não atualiza documento alterado concorrentemente', async () => {
  const Produto = {
    findOne: () => ({ lean: async () => ({
      _id: 'p1',
      __v: 3,
      imagem: 'old.jpg',
      variants: [{ _id: 'v1', preco: 400, precoCusto: 300, margem: 100 }]
    }) }),
    updateOne: async () => ({ matchedCount: 0 })
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  await assert.rejects(repository.atualizarProdutoParaRascunho({
    produtoId: 'p1',
    sourceProductId: 'source1',
    imagem: 'new.jpg',
    custosAtualizados: [{ tipo: 'variante', varianteId: 'v1', precoCusto: 350, margemAtual: 100 }],
    lastAttemptAt: new Date(),
    offerUrl: 'https://ifonte.com/product'
  }), /mudou durante/);
});

test('lista rascunhos existentes para reutilização idempotente', async () => {
  let filtro;
  const Produto = {
    find: consulta => {
      filtro = consulta;
      return { lean: async () => [] };
    }
  };
  const repository = criarRepositorioIfonte({ Produto, Execucao: { create: async () => {} } });

  await repository.listarCatalogo();
  assert.deepEqual(filtro, {});
});
