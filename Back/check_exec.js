const mongoose = require('mongoose');
const IfonteSyncExecution = require('./models/IfonteSyncExecution');

async function run() {
  await mongoose.connect('mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net/catalogo');
  const execs = await IfonteSyncExecution.find({}).sort({ startedAt: -1 }).limit(2).lean();
  execs.forEach(e => {
    const apple = (e.brands || []).find(b => b.brand === 'Apple');
    console.log('Data:', e.startedAt, '| Status:', e.status, '| Apple notFound:', apple?.notFound);
    if (apple?.notFound > 0) {
      // Verificar se há lista de não encontrados
      console.log('  Campos da marca Apple:', Object.keys(apple));
    }
  });
  await mongoose.connection.close();
}

run().catch(e => console.error(e));