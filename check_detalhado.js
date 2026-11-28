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
  
  const statuses = {};
  docs.forEach(p => {
    if (p.variants && p.variants.length > 0) {
      p.variants.forEach(v => {
        const s = v.ifonteSync?.status || 'sem_status';
        statuses[s] = (statuses[s] || 0) + 1;
      });
    } else {
      const s = p.ifonteSync?.status || 'sem_status';
      statuses[s] = (statuses[s] || 0) + 1;
    }
  });

  console.log('Status detalhado por variante/produto:', JSON.stringify(statuses, null, 2));
  await mongoose.connection.close();
}

run().catch(e => console.error(e));
