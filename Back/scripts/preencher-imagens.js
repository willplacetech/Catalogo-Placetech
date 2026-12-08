const mongoose = require('mongoose');
const Produto = require('../models/Produto');
const { buscarImagemProduto, validarImagemUrl } = require('../utils/imagemSearch');
require('dotenv').config();

function imagemValida(url) {
  if (!url || typeof url !== 'string') return false;
  const valor = url.trim();
  if (!valor) return false;
  return validarImagemUrl(valor);
}

async function executar() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI não está configurada.');
  await mongoose.connect(process.env.MONGODB_URI);

  const produtos = await Produto.find({})
    .select('_id nome imagem')
    .lean();

  const produtosParaAtualizar = [];

  for (const produto of produtos) {
    const urlValida = await imagemValida(produto.imagem);
    if (!urlValida) {
      produtosParaAtualizar.push(produto);
    }
  }

  console.log(`Produtos com imagem vazia ou inválida: ${produtosParaAtualizar.length}`);

  let encontrados = 0;
  let semResultado = 0;

  for (const produto of produtosParaAtualizar) {
    try {
      const nomeBusca = produto.nome || 'produto';
      const imagem = await Promise.race([
        buscarImagemProduto(nomeBusca, {
          unsplashKey: process.env.UNSPLASH_ACCESS_KEY,
          pixabayKey: process.env.PIXABAY_API_KEY,
          tentarBing: true
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('TIMEOUT')), 20000)
        )
      ]);

      if (imagem) {
        await Produto.updateOne({ _id: produto._id }, { $set: { imagem } });
        encontrados += 1;
        console.log(`✅ ${nomeBusca}`);
      } else {
        console.log(`❌ ${nomeBusca}`);
        semResultado += 1;
      }
    } catch (erro) {
      if (erro.message === 'TIMEOUT') {
        console.log(`⏱️ ${nomeBusca} - tempo esgotado, pulando`);
      } else {
        console.error(`Erro ao processar ${produto.nome || 'produto'}:`, erro.message);
      }
      semResultado += 1;
    }
  }

  console.log(`Imagens preenchidas: ${encontrados}/${produtosParaAtualizar.length}`);
  console.log(`Sem resultado: ${semResultado}`);
}

executar()
  .catch(erro => {
    console.error('Erro ao preencher imagens:', erro.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
