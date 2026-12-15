const { test } = require('node:test');
const assert = require('node:assert/strict');
const criarHandler = require('../controllers/atualizarPrecosLote');

test('updates prices, creates missing as pending, rejects ambiguous, invalid and repeated entries', async () => {
  const updates = [];
  const Produto = {
    find(query) {
      if (!query.nome) return { limit: async () => [] };
      const pattern = new RegExp(query.nome.$regex, query.nome.$options);
      const catalogo = [{ _id: '1', nome: 'Item (A)', preco: 100 }, { _id: '2', nome: 'Duplicado' }, { _id: '3', nome: 'Duplicado' }];
      return { limit: async () => catalogo.filter(p => pattern.test(p.nome)).slice(0, 2) };
    },
    async findByIdAndUpdate(id, update, options) {
      updates.push({ id, update, options });
      return { _id: id, nome: 'Item (A)' };
    },
    async findOne() { return null; },
    async create(doc) { return { _id: 'novo', ...doc, variants: doc.variants.map(v => ({ _id: 'vn', ...v })) }; }
  };
  let resposta;
  await criarHandler(Produto, { buscarImagens: async () => [] })({ body: { produtos: [
    { nome: ' item (a) ', preco: '1.250,00', categoria: 'Changed', imagem: 'changed', disponivel: false },
    { nome: 'Ausente', preco: 100 },
    { nome: 'Duplicado', preco: 100 },
    { nome: 'Item (A)', preco: 200 },
    { nome: 'Invalido', preco: 100, precoPersonalizado: -1 },
    null
  ] } }, { json(data) { resposta = data; } });
  assert.equal(updates.length, 1);
  assert.deepEqual(updates[0].update, { $set: { preco: 1250, margem: 507, precoPersonalizado: 1757 } });
  assert.equal(updates[0].options.runValidators, true);
  assert.equal(resposta.resultados.sucesso.length, 2);
  assert.equal(resposta.resultados.sucesso[1].acao, 'criado_pendente');
  assert.equal(resposta.resultados.sucesso[1].imagensInsuficientes, true);
  assert.equal(resposta.resultados.ignorados.length, 0);
  assert.equal(resposta.resultados.erros.length, 4);
});

test('updates sale price when provided and rejects empty lists', async () => {
  let update;
  const Produto = {
    find: () => ({ limit: async () => [{ _id: '1', preco: 10, precoPersonalizado: 20 }] }),
    findByIdAndUpdate: async (_, campos) => { update = campos; return { _id: '1', nome: 'A' }; }
  };
  const handler = criarHandler(Produto);
  await handler({ body: { produtos: [{ nome: 'A', preco: 10, precoPersonalizado: 20 }] } }, { json() {} });
  assert.deepEqual(update, { $set: { preco: 10, margem: 10, precoPersonalizado: 20 } });
  let status;
  await handler({ body: { produtos: [] } }, { status(value) { status = value; return this; }, json() {} });
  assert.equal(status, 400);
});

test('importação por margem salva custo, margem e preço final por variante', async () => {
  let operacao;
  const produto = {
    _id: 'p1',
    variants: [{ _id: 'v1', nomeLegado: 'iPhone 15 128GB Preto' }]
  };
  const Produto = {
    find: () => ({ limit: async () => [produto] }),
    findOneAndUpdate: async (_, update) => { operacao = update; return produto; }
  };

  await criarHandler(Produto)({
    body: { produtos: [{ nome: 'iPhone 15 128GB Preto', preco: 3000, margem: 500 }] }
  }, { json() {} });

  assert.deepEqual(operacao, {
    $set: {
      'variants.$.precoCusto': 3000,
      'variants.$.margem': 500,
      'variants.$.preco': 3500
    }
  });
});

test('importação de preços encontra nome legado e altera somente a variante correspondente', async () => {
  const { agruparProdutos } = require('../utils/variantes');
  const { produtosMatriz } = require('./fixtures/variantes');
  const [produto] = agruparProdutos(produtosMatriz());
  const atualizacoes = [];
  const model = {
    find(query) {
      const campo = query.nome ? 'nome' : 'variants.nomeLegado';
      const filtro = query[campo];
      const regex = new RegExp(filtro.$regex, filtro.$options);
      return { limit: async () => (campo === 'nome' ? regex.test(produto.nome) : produto.variants.some(v => regex.test(v.nomeLegado))) ? [produto] : [] };
    },
    async findOneAndUpdate(query, update) { atualizacoes.push({ query, update }); return produto; }
  };
  let resposta;
  await criarHandler(model)({ body: { produtos: [
    { nome: 'iPhone 17 Pro Max 512GB Deep Blue', preco: 6800, precoPersonalizado: 8900 },
    { nome: 'iPhone 17 Pro Max', preco: 200, precoPersonalizado: 300 }
  ] } }, { json(data) { resposta = data; } });
  assert.equal(atualizacoes.length, 1);
  assert.equal(String(atualizacoes[0].query['variants._id']), String(produto.variants[4]._id));
  assert.deepEqual(atualizacoes[0].update, { $set: { 'variants.$.precoCusto': 6800, 'variants.$.margem': 2100, 'variants.$.preco': 8900 } });
  assert.equal(resposta.resultados.erros.length, 1);
});

function mockCriacao() {
  const criados = [];
  const Produto = {
    find: () => ({ limit: async () => [] }),
    findOne: async () => null,
    async create(doc) {
      const produto = { _id: `p${criados.length + 1}`, ...doc, variants: doc.variants.map(v => ({ _id: 'v-nova', ...v })) };
      criados.push(produto);
      return produto;
    }
  };
  return { Produto, criados };
}

test('produto novo CPO vira rascunho pendente com margem de seminovo e 3 imagens fiéis à cor', async () => {
  const { Produto, criados } = mockCriacao();
  const consultas = [];
  const candidatas = [
    { title: 'Apple iPhone 16 Branco', imageUrl: 'https://img.example/a.jpg' },
    { title: 'iPhone 16 White', imageUrl: 'https://img.example/b.jpg' },
    { title: 'iPhone 16 branco de costas', imageUrl: 'https://img.example/c.jpg' },
    { title: 'iPhone 16 Preto', imageUrl: 'https://img.example/preto.jpg' },
    { title: 'Capa iPhone 16 Branco', imageUrl: 'https://img.example/capa.jpg' },
    { title: 'iPhone 16 Branco', imageUrl: 'https://img.example/a.jpg' },
    { title: 'iPhone 15 Branco', imageUrl: 'https://img.example/15.jpg' }
  ];
  let resposta;
  await criarHandler(Produto, {
    buscarImagens: async query => { consultas.push(query); return candidatas; }
  })({
    body: { produtos: [{ nome: 'iPhone 16 128GB CPO Branco', preco: 3000, margem: 999, cor: 'Branco', condicao: 'CPO', categoria: 'CPO' }] }
  }, { json(data) { resposta = data; } });

  assert.deepEqual(consultas, ['iPhone 16 Branco']); // sem CPO, com a cor
  assert.equal(criados.length, 1);
  const [produto] = criados;
  assert.equal(produto.catalogoStatus, 'rascunho');
  assert.equal(produto.disponivel, false);
  assert.equal(produto.categoria, 'CPO');
  assert.equal(produto.preco, 3000);
  assert.equal(produto.precoPersonalizado, 3600); // custo + margem de seminovo
  assert.equal(produto.margem, undefined); // margem da tela não entra
  assert.match(produto.descricao, /CPO — revisado com garantia/);
  assert.deepEqual(produto.galeria, ['https://img.example/a.jpg', 'https://img.example/b.jpg', 'https://img.example/c.jpg']);
  assert.equal(produto.imagem, 'https://img.example/a.jpg');
  const [variante] = produto.variants;
  assert.equal(variante.cor, 'Branco');
  assert.equal(variante.capacidade, '128GB');
  assert.equal(variante.preco, 3600);
  assert.equal(variante.precoCusto, 3000);
  assert.equal(variante.margem, 600); // regra de seminovo, não a margem da tela
  assert.equal(variante.estoque, 0);
  assert.equal(variante.disponivel, false);
  assert.equal(variante.nomeLegado, 'iPhone 16 128GB CPO Branco');
  assert.ok(variante.sku);
  const [resultado] = resposta.resultados.sucesso;
  assert.equal(resultado.acao, 'criado_pendente');
  assert.equal(resultado.imagens.quantidade, 3);
  assert.equal(resultado.imagensInsuficientes, undefined);
});

test('menos de 2 imagens da cor sinaliza e nunca completa com outra cor', async () => {
  const { Produto, criados } = mockCriacao();
  let resposta;
  await criarHandler(Produto, {
    buscarImagens: async () => [
      { title: 'iPhone 16 Branco', imageUrl: 'https://img.example/a.jpg' },
      { title: 'iPhone 16 Preto', imageUrl: 'https://img.example/preto.jpg' }
    ]
  })({
    body: { produtos: [{ nome: 'iPhone 16 128GB Branco', preco: 3000, cor: 'Branco' }] }
  }, { json(data) { resposta = data; } });

  assert.deepEqual(criados[0].galeria, ['https://img.example/a.jpg']);
  assert.equal(resposta.resultados.sucesso[0].imagensInsuficientes, true);
});

test('busca de imagens falhando ainda cria o pendente', async () => {
  const { Produto, criados } = mockCriacao();
  let resposta;
  await criarHandler(Produto, {
    buscarImagens: async () => { throw new Error('Bing fora do ar'); }
  })({
    body: { produtos: [{ nome: 'iPhone 16 128GB Branco', preco: 3000, cor: 'Branco' }] }
  }, { json(data) { resposta = data; } });

  assert.equal(criados.length, 1);
  assert.equal(criados[0].catalogoStatus, 'rascunho');
  assert.deepEqual(criados[0].galeria, []);
  assert.equal(resposta.resultados.sucesso[0].acao, 'criado_pendente');
  assert.equal(resposta.resultados.sucesso[0].imagensInsuficientes, true);
});

test('modelo existente ganha só a variante pendente, sem mudar o produto publicado', async () => {
  const modelo = {
    _id: 'm1', nome: 'iPhone 16', catalogoStatus: 'publicado', disponivel: true,
    variants: [{ _id: 'v1', cor: 'Preto', capacidade: '128GB', nomeLegado: 'iPhone 16 128GB Preto', margem: 500, disponivel: true, preco: 3500, precoCusto: 3000 }]
  };
  let operacao;
  const Produto = {
    find: () => ({ limit: async () => [] }),
    findOne: async query => (query.chaveModelo === 'apple|lacrado|iphone 16' ? modelo : null),
    findOneAndUpdate: async (query, update) => {
      operacao = { query, update };
      return { ...modelo, variants: [...modelo.variants, { _id: 'v2', ...update.$push.variants }] };
    },
    create: async () => { throw new Error('não deveria criar produto novo'); }
  };
  let resposta;
  await criarHandler(Produto, {
    buscarImagens: async () => [
      { title: 'iPhone 16 Branco', imageUrl: 'https://img.example/a.jpg' },
      { title: 'iPhone 16 White', imageUrl: 'https://img.example/b.jpg' }
    ]
  })({
    body: { produtos: [{ nome: 'iPhone 16 128GB Branco', preco: 3100, margem: 999, cor: 'Branco' }] }
  }, { json(data) { resposta = data; } });

  const variante = operacao.update.$push.variants;
  assert.equal(variante.cor, 'Branco');
  assert.equal(variante.disponivel, false);
  assert.equal(variante.estoque, 0);
  assert.equal(variante.margem, 500); // regra do iPhone novo, não a margem da tela
  assert.equal(variante.preco, 3600);
  assert.equal(variante.precoCusto, 3100);
  assert.equal(operacao.update.$set, undefined); // não toca status/disponivel do modelo
  assert.equal(resposta.resultados.sucesso[0].acao, 'criado_pendente');
  assert.equal(resposta.resultados.sucesso[0].id, 'm1');
});

test('reimportação não duplica, não publica e recalcula a margem de seminovo do pendente', async () => {
  const documentos = [];
  const Produto = {
    find(query) {
      const campo = query.nome ? 'nome' : 'variants.nomeLegado';
      const regex = new RegExp(query[campo].$regex, query[campo].$options);
      const achados = documentos.filter(doc => campo === 'nome'
        ? regex.test(doc.nome)
        : doc.variants.some(v => regex.test(v.nomeLegado)));
      return { limit: async () => achados.slice(0, 2) };
    },
    findOne: async query => documentos.find(doc => doc.chaveModelo === query.chaveModelo) || null,
    async create(doc) {
      const produto = { _id: 'p1', ...doc, variants: doc.variants.map(v => ({ _id: 'v1', ...v })) };
      documentos.push(produto);
      return produto;
    },
    async findOneAndUpdate(query, update) {
      const doc = documentos.find(d => d._id === query._id);
      const variante = doc.variants.find(v => v._id === query['variants._id']);
      variante.precoCusto = update.$set['variants.$.precoCusto'];
      variante.preco = update.$set['variants.$.preco'];
      variante.margem = update.$set['variants.$.margem'];
      return doc;
    }
  };
  const handler = criarHandler(Produto, { buscarImagens: async () => [] });
  const item = preco => ({ nome: 'iPhone 16 128GB CPO Branco', preco, margem: 999, cor: 'Branco', condicao: 'CPO' });

  let primeira;
  await handler({ body: { produtos: [item(3000)] } }, { json(data) { primeira = data; } });
  let segunda;
  await handler({ body: { produtos: [item(3200)] } }, { json(data) { segunda = data; } });

  assert.equal(primeira.resultados.sucesso[0].acao, 'criado_pendente');
  assert.equal(documentos.length, 1);
  assert.equal(documentos[0].variants.length, 1);
  assert.equal(documentos[0].catalogoStatus, 'rascunho');
  assert.equal(documentos[0].disponivel, false);
  assert.equal(documentos[0].variants[0].precoCusto, 3200);
  assert.equal(documentos[0].variants[0].preco, 3800);
  assert.equal(documentos[0].variants[0].margem, 600); // regra de seminovo, não a da tela
  assert.equal(segunda.resultados.sucesso[0].acao, 'atualizado_pendente');
});
