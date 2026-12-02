const { test } = require('node:test');
const assert = require('node:assert/strict');
const Produto = require('../models/Produto');
const variantes = require('../utils/variantes');
const { agruparProdutos, identificarProduto, filtrarProdutos, listarFiltros } = variantes;
const { planejarMigracao } = require('../scripts/migrar-variantes');
const { validarItensPedido } = require('../utils/itensPedido');
const { produtosMatriz } = require('./fixtures/variantes');

test('3 cores × 3 capacidades viram 9 variantes em um único documento válido', async () => {
  const legados = produtosMatriz();
  const plano = planejarMigracao(legados);
  assert.equal(plano.length, 1);
  assert.equal(plano[0].removerIds.length, 8);
  const produto = new Produto({ _id: plano[0].id, ...plano[0].campos });
  await produto.validate();
  assert.equal(produto.nome, 'iPhone 17 Pro Max');
  assert.equal(produto.marca, 'Apple');
  assert.equal(produto.categoria, 'Lacrado');
  assert.equal(produto.variants.length, 9);
  assert.equal(new Set(produto.variants.map(v => v.sku)).size, 9);
  assert.ok(produto.variants.every(v => v.estoque === null));
  assert.equal(produto.variants[8].preco, legados[8].precoPersonalizado);
  assert.deepEqual(produto.variants[8].imagens, [legados[8].imagem]);
  assert.equal(planejarMigracao([produto.toObject()]).length, 0);
  produto.set({ specs: { 'câmera': '48 MP' } });
  assert.equal(produto.toObject().specs.camera, '48 MP');
});

test('migração separa condição, preserva preços padrão e indisponibilidade e recusa combinações repetidas', () => {
  const legados = produtosMatriz();
  legados[0].disponivel = false;
  delete legados[1].precoPersonalizado;
  const cpo = { ...legados[2], _id: '000000000000000000000099', categoria: 'iPhones CPO' };
  const plano = planejarMigracao([...legados, cpo]);
  assert.equal(plano.length, 2);
  assert.equal(plano[0].campos.variants[0].estoque, 0);
  assert.equal(plano[0].campos.variants[0].disponivel, false);
  assert.equal(plano[0].campos.variants[1].preco, Number((legados[1].preco * 1.07 + 500).toFixed(2)));
  assert.throws(() => planejarMigracao([...legados, { ...legados[0], _id: '000000000000000000000098' }]), /combinação repetida/);
});

test('nomes reais: cores compostas, condição após a cor, CPO e tamanhos de Watch', () => {
  const exemplos = [
    ['iPhone 17 Air 256GB Light Gold', 'iPhone 17 Air', 'Dourado Claro', '256GB'],
    ['iPhone 17 256GB Verde Sage', 'iPhone 17', 'Verde Sage', '256GB'],
    ['iPhone 15 128GB Preto (Não ativado)', 'iPhone 15', 'Preto', '128GB'],
    ['iPhone 16 Pro Max 256GB CPO Desert Titanium', 'iPhone 16 Pro Max', 'Titânio Deserto', '256GB'],
    ['Apple Watch Series 11 42mm Preto Jateado', 'Apple Watch Series 11', 'Preto Jateado', '42mm'],
    ['iPhone 14 Plus 128GB CPO Meia-Noite', 'iPhone 14 Plus', 'Meia-noite', '128GB']
  ];
  for (const [nome, modelo, cor, capacidade] of exemplos) {
    const identidade = identificarProduto({ nome, categoria: nome.includes('CPO') ? 'iPhones CPO' : 'iPhones Lacrados' });
    assert.equal(identidade.nome, modelo);
    assert.equal(identidade.cor, cor);
    assert.equal(identidade.capacidade, capacidade);
  }
});

test('filtros em cascata consideram somente combinações da mesma variante e seu preço', () => {
  const produtos = agruparProdutos(produtosMatriz());
  const matriz = produtos[0];
  matriz.variants[0].estoque = 0;
  const outro = agruparProdutos([{ ...produtosMatriz()[0], _id: '000000000000000000000099', nome: 'Xiaomi 15 128GB Verde', categoria: 'Lacrado' }])[0];
  const filtros = listarFiltros([...produtos, outro], { marca: 'Apple', categoria: 'Lacrado', modelo: matriz.nome, cor: 'Prata' });
  assert.deepEqual(filtros.marcas, ['Apple', 'Xiaomi']);
  assert.deepEqual(filtros.modelos, ['iPhone 17 Pro Max']);
  assert.deepEqual(filtros.cores, ['Cosmic Orange', 'Deep Blue', 'Prata']);
  assert.deepEqual(filtros.capacidades, ['1TB', '512GB']);
  const selecionado = filtrarProdutos(produtos, { cor: 'Deep Blue', capacidade: '512GB' });
  assert.equal(selecionado[0].variants.length, 1);
  assert.equal(selecionado[0].precoAPartir, matriz.variants[4].preco);
  assert.equal(filtrarProdutos(produtos, { cor: 'Prata', capacidade: '256GB' }).length, 0);
});

test('busca e filtro Apple incluem acessórios Apple como Magic Keyboard', () => {
  const [acessorio] = agruparProdutos([{
    _id: '000000000000000000000088',
    nome: 'Magic Keyboard com Teclado Numérico e Touch ID',
    categoria: 'Acessórios',
    preco: 1400,
    disponivel: true
  }]);

  assert.equal(acessorio.marca, 'Apple');
  assert.equal(acessorio.categoria, 'Acessórios');
  assert.equal(filtrarProdutos([acessorio], { busca: 'Magic Keyboard' }).length, 1);
  assert.equal(filtrarProdutos([acessorio], { busca: 'acessórios' }).length, 1);
  assert.equal(filtrarProdutos([acessorio], { marca: 'Apple' }).length, 1);
});

test('pedido preserva variantes separadas, recalcula preço, agrega quantidades e aceita carrinhos antigos', () => {
  const legados = produtosMatriz();
  const [produto] = agruparProdutos(legados);
  const itens = validarItensPedido(legados, [
    { produtoId: produto._id, variantId: produto.variants[0]._id, sku: produto.variants[0].sku, preco: 1, quantidade: 2 },
    { produtoId: produto._id, variantId: produto.variants[4]._id, preco: 1, quantidade: 1 },
    { produtoId: produto._id, variantId: produto.variants[0]._id, quantidade: 1 }
  ]);
  assert.equal(itens.length, 2);
  assert.equal(itens[0].quantidade, 3);
  assert.equal(itens[0].preco, legados[0].precoPersonalizado);
  assert.equal(itens[1].sku, produto.variants[4].sku);
  assert.equal(itens[1].cor, 'Deep Blue');
  const plano = planejarMigracao(legados);
  const migrado = { _id: plano[0].id, ...plano[0].campos };
  const antigo = validarItensPedido([migrado], [{ produtoId: legados[8]._id, quantidade: 5 }]);
  assert.equal(antigo[0].sku, produto.variants[8].sku);
  assert.equal(antigo[0].preco, legados[8].precoPersonalizado);
  assert.equal(String(antigo[0].produtoId), String(migrado._id));
});

test('pedido rejeita SKU forjado, variante de outro modelo, indisponibilidade e estoque insuficiente agregado', () => {
  const plano = planejarMigracao(produtosMatriz());
  const produto = { _id: plano[0].id, ...plano[0].campos };
  const item = { produtoId: produto._id, variantId: produto.variants[0]._id, quantidade: 1 };
  assert.throws(() => validarItensPedido([produto], [{ ...item, sku: 'FORJADO' }]), /SKU/);
  assert.throws(() => validarItensPedido([produto], [{ ...item, variantId: 'outro' }]), /variante/);
  assert.throws(() => validarItensPedido([produto], [{ ...item, quantidade: 1.5 }]), /quantidade/);
  produto.variants[0].estoque = 1;
  assert.throws(() => validarItensPedido([produto], [item, item]), /Quantidade indisponível/);
  produto.variants[0].disponivel = false;
  assert.throws(() => validarItensPedido([produto], [item]), /variante/);
});

test('schema rejeita SKU/combinacão repetida, preço negativo e estoque fracionário', async () => {
  const plano = planejarMigracao(produtosMatriz());
  const criar = () => new Produto({ _id: plano[0].id, ...plano[0].campos });
  const preco = criar();
  preco.variants[0].preco = -1;
  await assert.rejects(preco.validate(), erro => Boolean(erro.errors['variants.0.preco']));
  const estoque = criar();
  estoque.variants[1].estoque = 1.5;
  await assert.rejects(estoque.validate(), erro => Boolean(erro.errors['variants.1.estoque']));
  const sku = criar();
  sku.variants[1].sku = sku.variants[0].sku;
  await assert.rejects(sku.validate(), erro => Boolean(erro.errors.variants));
  const combinacao = criar();
  combinacao.variants[1].capacidade = combinacao.variants[0].capacidade;
  await assert.rejects(combinacao.validate(), erro => Boolean(erro.errors.variants));
});

test('resposta pública omite custo e metadados internos e expõe apenas estado agregado', () => {
  const sanitizar = variantes.sanitizarProdutoPublico;
  assert.equal(typeof sanitizar, 'function');

  const seguro = sanitizar({
    _id: 'produto-1',
    margem: 500,
    variants: [
      {
        _id: 'variante-1',
        preco: 9000,
        precoCusto: 7000,
        margem: 2000,
        ifonteSync: {
          status: 'updated',
          confirmedAt: '2026-11-27T14:00:00.000Z',
          lastAttemptAt: '2026-11-27T14:00:00.000Z',
          offerUrl: 'https://ifonte.com/oferta/1',
          message: 'admin only'
        }
      },
      {
        _id: 'variante-2',
        preco: 10000,
        precoCusto: 8000,
        ifonteSync: { status: 'ambiguous', lastAttemptAt: '2026-11-27T14:00:00.000Z' }
      }
    ]
  });

  assert.deepEqual(seguro.ifonteAtualizacao, {
    status: 'partial',
    updatedAt: '2026-11-27T14:00:00.000Z'
  });
  assert.equal(seguro.variants[0].preco, 9000);
  assert.equal('margem' in seguro, false);
  assert.equal('margem' in seguro.variants[0], false);
  assert.equal('precoCusto' in seguro.variants[0], false);
  assert.equal('ifonteSync' in seguro.variants[0], false);
});

test('oferta iFonte só corresponde quando modelo, condição e variante identificam um único custo', () => {
  const corresponder = variantes.corresponderOfertaIfonte;
  assert.equal(typeof corresponder, 'function');

  const catalogo = [{
    _id: 'produto-1',
    nome: 'iPhone 17 Pro Max',
    marca: 'Apple',
    categoria: 'Lacrado',
    variants: [
      { _id: 'variante-1', cor: 'Titânio Natural', capacidade: '256GB', preco: 9000, precoCusto: 7000, margem: 2000 },
      { _id: 'variante-2', cor: 'Titânio Natural', capacidade: '512GB', preco: 10000 }
    ]
  }];
  const oferta = {
    marca: 'Apple',
    nome: 'iPhone 17 Pro Max',
    condicao: 'Novo',
    cor: 'Natural Titanium',
    armazenamento: '256GB',
    preco: 7600
  };

  assert.deepEqual(corresponder(oferta, catalogo), {
    status: 'matched',
    modeloEncontrado: true,
    produtoId: 'produto-1',
    varianteId: 'variante-1',
    precoCusto: 7600,
    margemAtual: 2000
  });
  assert.equal(corresponder({ ...oferta, cor: '' }, catalogo).status, 'ambiguous');
  assert.equal(corresponder({ ...oferta, cor: 'Titânio Natural', armazenamento: '' }, catalogo).status, 'ambiguous');
  assert.equal(corresponder({ ...oferta, nome: 'Modelo novo' }, catalogo).modeloEncontrado, false);
  assert.deepEqual(corresponder({ ...oferta, cor: '' }, catalogo).produtoIds, ['produto-1']);
});

test('relógio iFonte usa o tamanho publicado no nome quando armazenamento não se aplica', () => {
  const corresponder = variantes.corresponderOfertaIfonte;
  const resultado = corresponder({
    marca: 'Garmin',
    nome: 'Garmin Forerunner 970 47 mm',
    condicao: 'Novo',
    cor: 'Titânio Amarelo',
    armazenamento: '',
    preco: 4000
  }, [{
    _id: 'garmin-1',
    nome: 'Garmin Forerunner 970',
    marca: 'Garmin',
    categoria: 'Watch',
    variants: [{ _id: 'garmin-variant-1', cor: 'Titânio Amarelo', capacidade: '47mm', preco: 5000 }]
  }]);

  assert.deepEqual(resultado, {
    status: 'matched',
    modeloEncontrado: true,
    produtoId: 'garmin-1',
    varianteId: 'garmin-variant-1',
    precoCusto: 4000
  });
});

test('corresponde legado sem variantes e preserva o preço de venda calculado', () => {
  const resultado = variantes.corresponderOfertaIfonte({
    marca: 'Apple',
    nome: 'iPhone 17 Pro Max',
    condicao: 'Novo',
    cor: 'Natural Titanium',
    armazenamento: '256GB',
    preco: 7600
  }, [{
    _id: 'legacy-1',
    nome: 'iPhone 17 Pro Max 256GB Titânio Natural',
    categoria: 'iPhones Lacrados',
    preco: 7000,
    precoPersonalizado: null
  }]);

  assert.equal(resultado.status, 'matched');
  assert.equal(resultado.produtoId, 'legacy-1');
  assert.equal(resultado.varianteId, 'legacy-1');
  assert.equal(resultado.legado, true);
  assert.equal(resultado.precoCusto, 7600);
  assert.equal(resultado.precoAnterior, 7000);
  assert.equal(resultado.precoPersonalizadoAtual, null);
  assert.equal(resultado.precoVendaAtual, 7990);
  assert.equal(resultado.margemAtual, 990);
});

test('rascunhos e estado de sincronização persistem sem ocultar produtos legados', async () => {
  const legado = new Produto({ nome: 'Produto legado', preco: 100 });
  assert.equal(legado.catalogoStatus, 'publicado');
  assert.equal(legado.ifonteSync.status, 'not_checked');

  const rascunho = new Produto({
    nome: 'Novo iPhone',
    preco: 7600,
    catalogoStatus: 'rascunho',
    ifonteSync: { status: 'pending_review', sourceProductId: 'public-id-1' },
    variants: [{
      cor: 'Titânio Natural',
      capacidade: '256GB',
      preco: 9000,
      precoCusto: 7600,
      sku: 'DRAFT-1',
      ifonteSync: { status: 'updated', confirmedAt: '2026-11-27T14:00:00.000Z' }
    }]
  });
  await rascunho.validate();
  assert.equal(rascunho.catalogoStatus, 'rascunho');
  assert.equal(rascunho.ifonteSync.sourceProductId, 'public-id-1');
  assert.equal(rascunho.variants[0].ifonteSync.status, 'updated');
});

test('produto em rascunho não aparece nos filtros públicos mesmo quando disponível', () => {
  const produto = {
    _id: 'draft-1',
    nome: 'Produto novo',
    marca: 'Apple',
    categoria: 'Lacrado',
    disponivel: true,
    catalogoStatus: 'rascunho',
    variants: [{ cor: 'Preto', capacidade: '256GB', preco: 9000, disponivel: true, estoque: null }]
  };
  assert.deepEqual(filtrarProdutos([produto]), []);
});
