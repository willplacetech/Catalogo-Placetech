const mongoose = require('mongoose');
const Produto = require('./models/Produto');
const fs = require('fs');

async function run() {
  await mongoose.connect('mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net/catalogo');
  const docs = await Produto.find({ 
    $or: [
      { marca: 'Apple' },
      { nome: /iphone|ipad|macbook|apple watch|airpods/i }
    ]
  }).select('nome categoria preco variants ifonteSync').lean();
  
  const notFound = [];
  docs.forEach(p => {
    // Verificar produto principal
    if (p.ifonteSync?.status === 'not_found') {
      notFound.push({ nome: p.nome, categoria: p.categoria || '', preco: p.preco || '', nivel: 'produto' });
    }
    // Verificar variantes
    if (p.variants) {
      p.variants.forEach(v => {
        if (v.ifonteSync?.status === 'not_found') {
          notFound.push({ nome: `${p.nome} - ${v.cor || ''} ${v.capacidade || ''}`.trim(), categoria: p.categoria || '', preco: v.preco || p.preco || '', nivel: 'variante' });
        }
      });
    }
  });

  let csv = 'Nome,Categoria,Preco,Nivel\n';
  notFound.forEach(p => {
    csv += `"${p.nome}","${p.categoria}","${p.preco}","${p.nivel}"\n`;
  });
  
  fs.writeFileSync('C:/Users/user/Documents/CatalogoLoja/produtos_apple_nao_encontrados.csv', csv);
  console.log('Total não encontrados:', notFound.length);
  console.log('CSV salvo em: C:/Users/user/Documents/CatalogoLoja/produtos_apple_nao_encontrados.csv');
  
  await mongoose.connection.close();
}

run().catch(e => console.error(e));