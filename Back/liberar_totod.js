// listar_imagens_mortas.js — SOMENTE LEITURA, não altera nada no banco.
// Lista todos os produtos cujas imagens apontam para hosts MORTOS
// (Supabase — buckets "produtos"/"imagens" não existem mais, 404 —
// e ifonte.com — imagens migradas retornam 404) ou que não têm imagem nenhuma.
// No card do cliente essas imagens viram o logo da PlaceTech (fallback);
// no carrossel viram imagem quebrada. As fotos que funcionam estão no
// Google Drive (thumbnails) e no Cloudinary.
// Uso: node listar_imagens_mortas.js  (rodar dentro da pasta Back, com o .env do projeto)
// Saída: resumo no console + arquivo imagens-mortas.json com a lista completa
// (nome do produto, marca e as URLs mortas), para montar a rodada 3 de correção.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Produto = require('./models/Produto');

const HOSTS_MORTOS = [/supabase\.co/i, /ifonte/i];

function ehMorta(url) {
  return typeof url === 'string' && HOSTS_MORTOS.some((rx) => rx.test(url));
}

(async () => {
  try {
    if (!process.env.MONGODB_URI) {
      console.error('MONGODB_URI não encontrado no .env');
      process.exit(1);
    }
    await mongoose.connect(process.env.MONGODB_URI, { dbName: 'catalogo' });
    console.log('Conectado ao MongoDB');

    const todos = await Produto.find({}).lean();
    console.log('Total de produtos no banco:', todos.length);

    const comHostMorto = [];
    const semImagem = [];

    for (const p of todos) {
      const urls = [];
      if (p.imagem) urls.push({ campo: 'imagem', url: p.imagem });
      (p.galeria || []).forEach((u, i) =>
        urls.push({ campo: `galeria[${i}]`, url: u })
      );
      (p.variants || []).forEach((v, i) =>
        (v.imagens || []).forEach((u, j) =>
          urls.push({ campo: `variants[${i}].imagens[${j}]`, url: u })
        )
      );

      const mortas = urls.filter((x) => ehMorta(x.url));
      if (mortas.length) {
        comHostMorto.push({
          nome: p.nome,
          marca: p.marca || '',
          urlsMortas: [...new Set(mortas.map((m) => m.url))],
        });
      } else if (!urls.length || urls.every((x) => !x.url)) {
        semImagem.push({ nome: p.nome, marca: p.marca || '' });
      }
    }

    console.log(
      'Produtos com imagem em host morto (Supabase/ifonte):',
      comHostMorto.length
    );
    console.log('Produtos sem imagem nenhuma:', semImagem.length);

    const porMarca = {};
    for (const p of comHostMorto) {
      const m = (p.marca || 'sem marca').trim();
      porMarca[m] = (porMarca[m] || 0) + 1;
    }
    console.log(
      'Com host morto, por marca:',
      JSON.stringify(porMarca, null, 2)
    );

    const relatorio = {
      geradoEm: new Date().toISOString(),
      totalProdutos: todos.length,
      comHostMorto: comHostMorto.length,
      semImagem: semImagem.length,
      produtosComHostMorto: comHostMorto,
      produtosSemImagem: semImagem,
    };
    const caminho = path.join(__dirname, 'imagens-mortas.json');
    fs.writeFileSync(caminho, JSON.stringify(relatorio, null, 2), 'utf-8');
    console.log('Relatório salvo em:', caminho);

    console.log('\n--- Lista (host morto) ---');
    comHostMorto.forEach((p) => console.log('-', p.nome, '|', p.marca));
    console.log('\n--- Lista (sem imagem) ---');
    semImagem.forEach((p) => console.log('-', p.nome, '|', p.marca));

    await mongoose.disconnect();
    process.exit(0);
  } catch (e) {
    console.error('Error:', e);
    process.exit(1);
  }
})();
