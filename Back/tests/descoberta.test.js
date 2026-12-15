const { test } = require('node:test');
const assert = require('node:assert');
const { slugify, slugProduto, montarFeed, montarSitemap } = require('../routes/descoberta');

const produto = {
  _id: '0123456789abcdef01234567',
  nome: 'iPhone 16 Pro',
  marca: 'Apple',
  categoria: 'Lacrado',
  precoAPartir: 6499,
  disponivel: true,
  sobEncomenda: false,
  imagem: 'https://exemplo.com/iphone.jpg',
  criadoEm: new Date('2026-12-01T12:00:00Z'),
  // campos internos que nunca podem vazar no feed
  preco: 5000,
  margem: 999,
  variants: [{ sku: 'FORNECEDOR-123', precoCusto: 5000, imagens: ['https://exemplo.com/v.jpg'] }]
};

test('slugify remove acentos e pontuação', () => {
  assert.equal(slugify('Relógio Inteligente (GPS)'), 'relogio-inteligente-gps');
  assert.equal(slugProduto(produto), 'iphone-16-pro-0123456789abcdef01234567');
});

test('feed limpo só com campos públicos', () => {
  const feed = montarFeed([produto], new Date('2026-12-14T12:00:00Z'));
  assert.equal(feed.total, 1);
  const item = feed.produtos[0];
  assert.deepEqual(Object.keys(item).sort(), [
    'categoria', 'disponivel', 'id', 'imagem', 'marca', 'moeda',
    'nome', 'precoAPartir', 'sobEncomenda', 'url'
  ]);
  assert.equal(item.precoAPartir, 6499);
  assert.equal(item.url, 'https://front-eazr.onrender.com/produto/iphone-16-pro-0123456789abcdef01234567');
  const texto = JSON.stringify(feed);
  assert.ok(!texto.includes('FORNECEDOR-123'));
  assert.ok(!texto.includes('margem'));
  assert.ok(!texto.includes('precoCusto'));
});

test('sitemap XML com home e produto em slug', () => {
  const xml = montarSitemap([produto]);
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(xml.includes('<loc>https://front-eazr.onrender.com/</loc>'));
  assert.ok(xml.includes('/produto/iphone-16-pro-0123456789abcdef01234567</loc>'));
  assert.ok(xml.includes('<lastmod>2026-12-01</lastmod>'));
});
