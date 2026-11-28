const mongoose = require('mongoose');
const IfonteSyncExecution = require('./models/IfonteSyncExecution');

async function run() {
  await mongoose.connect('mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net/catalogo');
  const lasts = await IfonteSyncExecution.find().sort({ startedAt: -1 }).limit(5);
  console.log(JSON.stringify(lasts, null, 2));
  await mongoose.connection.close();
}

run().catch(e => console.error(e));
