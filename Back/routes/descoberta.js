const express = require('express');
const Produto = require('../models/Produto');
const { agruparProdutos, filtrarProdutos } = require('../utils/variantes');

// Descobribilidade para agentes de IA e buscadores: feed limpo do catálogo
// e sitemap dinâmico, servidos pelo back (a hospedagem estática do front
// devolve o HTML do SPA para caminhos desconhecidos).

const LOJA_URL = process.env.LOJA_URL || 'https://front-eazr.onrender.com';

function slugify(texto) {
  return String(texto || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'produto';
}

function slugProduto(produto) {
  return `${slugify(produto.nome)}-${produto._id}`;
}

function urlProduto(produto) {
  return `${LOJA_URL}/produto/${slugProduto(produto)}`;
}

// Só campos públicos: nada de sku de fornecedor, margem, custo ou sync interno.
function produtoFeed(produto) {
  const imagem = produto.variants?.flatMap(v => v.imagens || [])[0] ||
    produto.imagem || produto.galeria?.[0] || '';
  return {
    id: String(produto._id),
    nome: produto.nome,
    marca: produto.marca || '',
    categoria: produto.categoria || '',
    precoAPartir: produto.precoAPartir,
    moeda: 'BRL',
    disponivel: produto.disponivel !== false,
    sobEncomenda: Boolean(produto.sobEncomenda),
    imagem,
    url: urlProduto(produto)
  };
}

function montarFeed(produtos, agora = new Date()) {
  return {
    loja: 'PlaceTech',
    url: `${LOJA_URL}/`,
    atualizadoEm: agora.toISOString(),
    total: produtos.length,
    produtos: produtos.map(produtoFeed)
  };
}

const escaparXml = texto => String(texto)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function montarSitemap(produtos) {
  const urls = [`  <url><loc>${LOJA_URL}/</loc></url>`];
  for (const produto of produtos) {
    const lastmod = produto.criadoEm && Number.isFinite(new Date(produto.criadoEm).getTime())
      ? `<lastmod>${new Date(produto.criadoEm).toISOString().slice(0, 10)}</lastmod>` : '';
    urls.push(`  <url><loc>${escaparXml(urlProduto(produto))}</loc>${lastmod}</url>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

async function produtosPublicos() {
  const produtos = await Produto.find().sort({ criadoEm: -1 }).lean();
  return filtrarProdutos(agruparProdutos(produtos), {});
}

const router = express.Router();

router.get('/api/catalogo.json', async (req, res) => {
  try {
    const feed = montarFeed(await produtosPublicos());
    res.set('Cache-Control', 'public, max-age=300');
    return res.json(feed);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

router.get('/sitemap.xml', async (req, res) => {
  try {
    const xml = montarSitemap(await produtosPublicos());
    res.set('Cache-Control', 'public, max-age=3600');
    return res.type('application/xml').send(xml);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.slugify = slugify;
module.exports.slugProduto = slugProduto;
module.exports.produtoFeed = produtoFeed;
module.exports.montarFeed = montarFeed;
module.exports.montarSitemap = montarSitemap;
