// List all databases/collections
require('dotenv').config();
const mongoose = require('mongoose');

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb+srv://wilquerfigueiredo_db_user:OneVWf6icOuxJsSM@catalogo.sya4fy0.mongodb.net/catalogo';

mongoose.connect(MONGODB_URI)
  .then(async () => {
    console.log('Connected to MongoDB Atlas');
    // List collections in the catalogo database
    const db = mongoose.connection.db;
    const collections = await db.listCollections().toArray();
    console.log('Collections:', collections.map(c => c.name));
    
    // Try to find products in each collection
    for (const col of collections) {
      const count = await db.collection(col.name).countDocuments({});
      if (count > 0) {
        console.log(`\n${col.name}: ${count} documents`);
        const samples = await db.collection(col.name).find({}).limit(2).toArray();
        console.log('Samples:', JSON.stringify(samples, null, 2));
      }
    }
    
    await mongoose.disconnect();
  })
  .catch(e => {
    console.error('Error:', e);
    mongoose.disconnect();
  });
