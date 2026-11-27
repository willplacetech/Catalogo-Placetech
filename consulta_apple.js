const mongoose = require('mongoose');
const Produto = require('./models/Produto');

async function run() {
  await mongoose.connect('mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net/catalogo');
  const docs = await Produto.find({ 
    $or: [
      { marca: 'Apple' },
      { nome: /iphone|ipad|macbook|apple watch|airpods/i }
    ]
  }).select('nome variants ifonteSync');
  
  const statusCount = {};
  let notFoundCount = 0;
  
  docs.forEach(p => {
    let s = p.ifonteSync?.status || 'sem_status';
    if (p.variants && p.variants.length > 0 && p.variants[0].ifonteSync?.status) {
      s = p.variants[0].ifonteSync.status;
    }
    statusCount[s] = (statusCount[s] || 0) + 1;
    if (s === 'not_found') notFoundCount++;
  });

  console.log('Status de sincronizacao:', JSON.stringify(statusCount));
  console.log('Total produtos Apple:', docs.length);
  console.log('Total not_found:', notFoundCount);
  await mongoose.connection.close();
}

run().catch(e => console.error(e));