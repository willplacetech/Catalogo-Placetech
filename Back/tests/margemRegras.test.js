const { test } = require('node:test');
const assert = require('node:assert/strict');
const { margemPorRegra } = require('../utils/margemRegras');

const iphone = custo => margemPorRegra({ nome: 'iPhone 17 Pro Max 256GB', categoria: 'Lacrado', custo });

test('faixas do iPhone novo e bordas', () => {
  assert.equal(iphone(2999.99), null);
  assert.equal(iphone(3000), 500);
  assert.equal(iphone(3999.99), 500);
  assert.equal(iphone(4000), 550);
  assert.equal(iphone(5999.99), 550);
  assert.equal(iphone(6000), 650);
  assert.equal(iphone(7999.99), 650);
  assert.equal(iphone(8000), 600);
  assert.equal(iphone(9999.99), 600);
  assert.equal(iphone(10000), 1000);
  assert.equal(iphone(12999.99), 1000);
  assert.equal(iphone(13000), 2000);
  assert.equal(iphone(25000), 2000);
});

test('iPhone seminovo/CPO/revisado usa a tabela de seminovos', () => {
  const seminovo = custo => margemPorRegra({ nome: 'iPhone 16 128GB CPO', categoria: 'CPO', custo });
  assert.equal(seminovo(999.99), null);
  assert.equal(seminovo(1000), 500);
  assert.equal(seminovo(2999.99), 500);
  assert.equal(seminovo(3000), 600);
  assert.equal(seminovo(4999.99), 600);
  assert.equal(seminovo(5000), 650);
  assert.equal(margemPorRegra({ nome: 'iPhone 16 128GB', condicao: 'CPO', custo: 3000 }), 600);
  assert.equal(margemPorRegra({ nome: 'iPhone 15 Seminovo', custo: 3500 }), 600);
  assert.equal(margemPorRegra({ nome: 'iPhone 14', categoria: 'Recondicionado', custo: 3500 }), 600);
  assert.equal(margemPorRegra({ nome: 'iPhone 13 Revisado com garantia', custo: 2500 }), 500);
});

test('iPad, Apple Watch, MacBook e iMac', () => {
  const ipad = custo => margemPorRegra({ nome: 'iPad Air M3 256GB', custo });
  assert.equal(ipad(999.99), null);
  assert.equal(ipad(1000), 500);
  assert.equal(ipad(3000), 600);
  assert.equal(ipad(5000), 650);
  assert.equal(ipad(7999.99), 650);
  assert.equal(ipad(8000), 800);

  const watch = custo => margemPorRegra({ nome: 'Apple Watch Series 10 GPS', custo });
  assert.equal(watch(999.99), null);
  assert.equal(watch(1000), 500);
  assert.equal(watch(2999.99), 500);
  assert.equal(watch(3000), 600);
  assert.equal(watch(6000), 600);

  const macbook = custo => margemPorRegra({ nome: 'MacBook Air M4 13', custo });
  assert.equal(macbook(2999.99), null);
  assert.equal(macbook(3000), 1000);
  assert.equal(macbook(7000), 1200);
  assert.equal(macbook(10000), 1500);
  assert.equal(macbook(15000), 2000);
  assert.equal(macbook(19999.99), 2000);
  assert.equal(macbook(20000), 3000);

  assert.equal(margemPorRegra({ nome: 'iMac M4 24', custo: 12000 }), 1000);
  assert.equal(margemPorRegra({ nome: 'iMac M1', custo: 4000 }), 1000);
});

test('Apple Pencil e AirPods têm margem fixa em todos os modelos', () => {
  assert.equal(margemPorRegra({ nome: 'Apple Pencil Pro', custo: 900 }), 350);
  assert.equal(margemPorRegra({ nome: 'apple pencil (USB-C)', custo: 500 }), 350);
  assert.equal(margemPorRegra({ nome: 'AirPods Pro 3', custo: 1500 }), 400);
  assert.equal(margemPorRegra({ nome: 'AIRPODS MAX', custo: 4000 }), 400);
});

test('categoria sem regra e acessório de iPhone retornam null', () => {
  assert.equal(margemPorRegra({ nome: 'Mac mini M4', custo: 6000 }), null);
  assert.equal(margemPorRegra({ nome: 'Magic Keyboard para iPad Pro', custo: 1500 }), null);
  assert.equal(margemPorRegra({ nome: 'Magic Mouse', custo: 600 }), null);
  assert.equal(margemPorRegra({ nome: 'Teclado para iPad Air', custo: 800 }), null);
  assert.equal(margemPorRegra({ nome: 'Capa iPad 11', custo: 200 }), null);
  assert.equal(margemPorRegra({ nome: 'Pulseira Apple Watch 45mm', custo: 300 }), null);
  assert.equal(margemPorRegra({ nome: 'Case MacBook Air 13', custo: 250 }), null);
  assert.equal(margemPorRegra({ nome: 'Garmin Fenix 8', categoria: 'Watch', custo: 5000 }), null);
  assert.equal(margemPorRegra({ nome: 'Xiaomi 15 Pro', custo: 3500 }), null);
  assert.equal(margemPorRegra({ nome: 'Capa iPhone 17 Pro', custo: 100 }), null);
  assert.equal(margemPorRegra({ nome: 'Película para iPhone 16', custo: 50 }), null);
  assert.equal(margemPorRegra({ nome: 'Carregador iPhone 20W', custo: 150 }), null);
});

test('custo inválido retorna null', () => {
  assert.equal(iphone(0), null);
  assert.equal(iphone(-100), null);
  assert.equal(iphone(undefined), null);
  assert.equal(iphone('abc'), null);
  assert.equal(margemPorRegra({ nome: 'AirPods 4', custo: 0 }), null);
  assert.equal(margemPorRegra(), null);
});
