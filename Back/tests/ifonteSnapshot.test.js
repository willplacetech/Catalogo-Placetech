const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizarSnapshot,
  compararSnapshots,
  consolidarCobertura,
  validarSnapshot
} = require('../services/ifonteSnapshot');

const coberturaCompleta = Object.fromEntries(['Apple', 'Xiaomi', 'Garmin'].map(marca => [marca, {
  consultaMarcaCompleta: true,
  catalogoPublicoCompleto: true,
  resultadosBuscaMarca: marca === 'Apple' ? 1 : 0,
  resultadosPublicosDaMarca: marca === 'Apple' ? 1 : 0,
  itensForaDaBuscaMarca: 0,
  itensDaBuscaForaDoCatalogo: 0
}]));

const produto = (id, changes = {}) => ({
  sourceProductId: id,
  nome: 'iPhone 17',
  marca: 'Apple',
  imagem: '',
  precoMinimo: 100,
  ofertas: [{ condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 100 }],
  ...changes
});

test('normaliza e ordena sem incluir timestamps voláteis', () => {
  const snapshot = normalizarSnapshot([
    produto('z', { atualizadoEm: 'now', updated_at: 'now' }),
    produto('a', { ofertas: [{
      condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 100, updated_at: 'now'
    }] })
  ]);

  assert.deepEqual(snapshot.products.map(item => item.sourceProductId), ['a', 'z']);
  assert.equal('atualizadoEm' in snapshot.products[1], false);
  assert.equal('updated_at' in snapshot.products[1].ofertas[0], false);
});

test('prefere ID público de oferta para identidade estável', () => {
  const snapshot = normalizarSnapshot([produto('a', {
    ofertas: [
      { sourceOfferId: 'offer-z', condicao: 'Novo', cor: 'Azul', armazenamento: '128GB', preco: 20 },
      { condicao: 'Usado', cor: 'Preto', armazenamento: '64GB', preco: 10 },
      { sourceOfferId: 'offer-a', condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 30 }
    ]
  })]);

  assert.deepEqual(snapshot.products[0].ofertas.map(item => item.sourceOfferId || null), [
    'offer-a', 'offer-z', null
  ]);
  const anterior = normalizarSnapshot([produto('a', {
    ofertas: [{ sourceOfferId: 'offer-1', condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 100 }]
  })]);
  const atual = normalizarSnapshot([produto('a', {
    ofertas: [{ sourceOfferId: 'offer-1', condicao: 'Novo', cor: 'Azul', armazenamento: '256GB', preco: 120 }]
  })]);
  const alteracao = compararSnapshots(anterior, atual).alterados[0].alteracoes.ofertas[0];
  assert.equal(alteracao.de, undefined);
  assert.deepEqual(alteracao.alteracoes.cor, { de: 'Preto', para: 'Azul' });
  assert.deepEqual(alteracao.alteracoes.preco, { de: 100, para: 120 });
});

test('compara adições remoções preços e imagens', () => {
  const anterior = normalizarSnapshot([
    produto('keep', { imagem: 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/old.jpg' }),
    produto('remove')
  ]);
  const atual = normalizarSnapshot([
    produto('keep', {
      imagem: 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/new.jpg',
      ofertas: [{ condicao: 'Novo', cor: 'Preto', armazenamento: '256GB', preco: 120 }]
    }),
    produto('add')
  ]);

  const diff = compararSnapshots(anterior, atual);

  assert.equal(diff.mudou, true);
  assert.deepEqual(diff.adicionados.map(item => item.sourceProductId), ['add']);
  assert.deepEqual(diff.removidos.map(item => item.sourceProductId), ['remove']);
  assert.deepEqual(diff.alterados[0].alteracoes.imagem, {
    de: 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/old.jpg',
    para: 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/new.jpg'
  });
  assert.deepEqual(diff.alterados[0].alteracoes.ofertas[0].alteracoes.preco, { de: 100, para: 120 });

  const imagemValida = 'https://cbtxozpvwesjbbqeefmb.supabase.co/storage/v1/object/public/produtos/old.jpg';
  const imagemAusente = normalizarSnapshot([produto('keep', { imagem: 'https://example.com/image.jpg' })]);
  assert.equal(compararSnapshots(
    normalizarSnapshot([produto('keep', { imagem: imagemValida })]),
    imagemAusente
  ).mudou, false);
});

test('rejeita marcas e coberturas inválidas', () => {
  const valid = { version: 1, products: [produto('a')] };

  assert.equal(validarSnapshot(valid, coberturaCompleta), true);
  assert.throws(() => validarSnapshot({ ...valid, version: 2 }, coberturaCompleta));
  assert.throws(() => validarSnapshot(
    { ...valid, products: [produto('a', { marca: 'Samsung' })] },
    coberturaCompleta
  ));
  const incompleta = { ...coberturaCompleta, Garmin: { ...coberturaCompleta.Garmin, catalogoPublicoCompleto: false } };
  assert.throws(() => validarSnapshot(valid, incompleta));
  assert.throws(() => validarSnapshot(
    { ...valid, products: [produto(''), produto('')] },
    coberturaCompleta
  ));
  assert.throws(() => validarSnapshot(
    { ...valid, products: [produto('a'), produto('a')] },
    coberturaCompleta
  ));
  assert.equal(validarSnapshot(
    { ...valid, products: [produto('a', { imagem: 'https://example.com/image.jpg' })] },
    coberturaCompleta
  ), true);
  assert.equal(
    normalizarSnapshot([produto('a', { imagem: 'https://example.com/image.jpg' })]).products[0].imagem,
    ''
  );
  assert.throws(() => validarSnapshot(
    valid,
    { ...coberturaCompleta, Apple: { ...coberturaCompleta.Apple, resultadosPublicosDaMarca: 2 } }
  ));
});

test('valida produtos Xiaomi e Garmin cujo nome público não começa pela marca', () => {
  const marcas = ['Apple', 'Xiaomi', 'Garmin'];
  const cobertura = Object.fromEntries(marcas.map(marca => [marca, {
    consultaMarcaCompleta: true,
    catalogoPublicoCompleto: true,
    resultadosBuscaMarca: 1,
    resultadosPublicosDaMarca: 1,
    itensForaDaBuscaMarca: 0,
    itensDaBuscaForaDoCatalogo: 0
  }]));
  const snapshot = normalizarSnapshot([
    produto('apple-1'),
    produto('xiaomi-1', { nome: 'Smart Band Xiaomi 10 Pro', marca: 'Xiaomi' }),
    produto('garmin-1', { nome: 'Sonar Striker Cast Garmin', marca: 'Garmin' })
  ]);

  assert.equal(validarSnapshot(snapshot, cobertura), true);
});

test('consolida cobertura das três marcas para validar snapshot', () => {
  const resultadosPorMarca = Object.fromEntries(['Apple', 'Xiaomi', 'Garmin'].map(marca => [marca, {
    completa: true,
    cobertura: { ...coberturaCompleta[marca] }
  }]));
  const cobertura = consolidarCobertura(resultadosPorMarca);

  assert.deepEqual(cobertura, coberturaCompleta);
  assert.equal(validarSnapshot({ version: 1, products: [produto('a')] }, cobertura), true);
  assert.throws(() => consolidarCobertura({
    Apple: resultadosPorMarca.Apple,
    Xiaomi: resultadosPorMarca.Xiaomi
  }), /Garmin/);
  assert.throws(() => consolidarCobertura({
    ...resultadosPorMarca,
    Samsung: resultadosPorMarca.Apple
  }), /Samsung/);
  assert.throws(() => consolidarCobertura({
    ...resultadosPorMarca,
    Garmin: { ...resultadosPorMarca.Garmin, completa: false }
  }), /Garmin/);
});
